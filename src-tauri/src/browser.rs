//! Excalibur Browser: cada aba é um WebView filho posicionado no retângulo da *janela* do
//! navegador (a UI informa o retângulo e a visibilidade). Hibernação, Tor e Modo Limpo.

use crate::state::*;
use crate::{adblock, db, scripts, settings, tor};
use once_cell::sync::Lazy;
use rand::{distributions::Alphanumeric, Rng};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use tauri::webview::{PageLoadEvent, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, Url, WebviewUrl};

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn ui_window(app: &AppHandle) -> Result<tauri::Window, String> {
    app.get_window("main").ok_or_else(|| "janela principal ausente".to_string())
}

// ---------------------------------------------------------------- layout

/// Rótulos das abas que receberam `show()` por último (diagnóstico do autoteste).
pub static SHOWN: Lazy<Mutex<std::collections::HashSet<String>>> = Lazy::new(|| Mutex::new(std::collections::HashSet::new()));

/// Mostra somente a aba ativa, no retângulo da janela do navegador, e só se a janela estiver visível.
pub fn apply_layout(app: &AppHandle) -> Result<(), String> {
    let st = app.state::<AppState>();
    let r = *st.rect.lock().map_err(es)?;
    let visible = st.visible.load(Ordering::Relaxed) && r.w > 2.0 && r.h > 2.0;
    let active = st.active.lock().map_err(es)?.clone();
    for (label, wv) in app.webviews() {
        if let Some(id) = label.strip_prefix("tab-") {
            let _ = wv.set_position(LogicalPosition::new(r.x, r.y));
            let _ = wv.set_size(LogicalSize::new(r.w.max(1.0), r.h.max(1.0)));
            if visible && Some(id.to_string()) == active {
                let _ = wv.show();
                if let Ok(mut s) = SHOWN.lock() { s.insert(label.clone()); }
            } else {
                let _ = wv.hide();
                if let Ok(mut s) = SHOWN.lock() { s.remove(&label); }
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn browser_set_rect(app: AppHandle, state: State<'_, AppState>, x: f64, y: f64, w: f64, h: f64, visible: bool) -> Result<(), String> {
    *state.rect.lock().map_err(es)? = Rect { x, y, w, h };
    state.browser_open.store(true, Ordering::Relaxed);
    state.visible.store(visible, Ordering::Relaxed);
    apply_layout(&app)
}

// ---------------------------------------------------------------- ponte segura (nonce de uso único)

static BRIDGE: Lazy<Mutex<HashMap<String, (String, u64)>>> = Lazy::new(|| Mutex::new(HashMap::new()));
/// token por aba para sinais de mídia (tocando / pausado)
static MEDIA_TOKENS: Lazy<Mutex<HashMap<String, String>>> = Lazy::new(|| Mutex::new(HashMap::new()));

fn random(n: usize) -> String {
    rand::thread_rng().sample_iter(&Alphanumeric).take(n).map(char::from).collect()
}

fn new_bridge(kind: &str) -> String {
    let nonce = random(24);
    if let Ok(mut b) = BRIDGE.lock() {
        b.retain(|_, (_, ts)| now_secs().saturating_sub(*ts) < 30);
        b.insert(nonce.clone(), (kind.to_string(), now_secs()));
    }
    nonce
}

fn handle_bridge(app: &AppHandle, tab_id: &str, u: &Url) {
    let kind = u.host_str().unwrap_or("").to_string();
    let key = u.path().trim_start_matches('/').to_string();
    let payload = percent_encoding::percent_decode_str(u.fragment().unwrap_or("")).decode_utf8_lossy().to_string();
    let da_aba = || MEDIA_TOKENS.lock().ok().and_then(|m| m.get(tab_id).cloned()).is_some_and(|t| t == key);
    match kind.as_str() {
        // botões sobre a imagem: só da aba que está à vista
        "img" => {
            let st = app.state::<AppState>();
            let a_vista = st.visible.load(Ordering::Relaxed) && st.active.lock().map(|a| a.as_deref() == Some(tab_id)).unwrap_or(false);
            if da_aba() && (a_vista || cfg!(feature = "selftest")) {
                crate::mosaico::on_image(app, &payload);
            }
        }
        "media" => {
            if da_aba() {
                let st = app.state::<AppState>();
                if let Ok(mut tabs) = st.tabs.lock() {
                    if let Some(t) = tabs.iter_mut().find(|t| t.id == tab_id) {
                        t.playing = payload == "1";
                    }
                };
            }
        }
        #[cfg(feature = "selftest")]
        "selftest" => {
            let _ = app.emit("selftest-probe", serde_json::json!({"tab": tab_id, "result": key, "detail": payload}));
        }
        // Mosaico: imagem escolhida no modo "Fixar no Mosaico" (código por aba, validado em mosaico.rs)
        "pin" => crate::mosaico::on_bridge(app, tab_id, &key, &payload),
        // título e favicon da página (decisão #141): nonce de uso único, preso a esta aba
        "meta" => {
            let valid = BRIDGE.lock().ok().and_then(|mut b| b.remove(&key)).map(|(k, ts)| k == format!("meta:{tab_id}") && now_secs().saturating_sub(ts) <= 30).unwrap_or(false);
            if valid {
                if let Some((titulo, icone)) = meta_da_pagina(&payload) {
                    let st = app.state::<AppState>();
                    if let Ok(mut tabs) = st.tabs.lock() {
                        if let Some(t) = tabs.iter_mut().find(|t| t.id == tab_id) {
                            if !titulo.is_empty() { t.title = titulo; }
                            t.icon = icone;
                        }
                    }
                    emit_tabs(app);
                }
            }
        }
        "pagetext" => {
            let valid = BRIDGE.lock().ok().and_then(|mut b| b.remove(&key)).map(|(k, ts)| k == "pagetext" && now_secs().saturating_sub(ts) <= 30).unwrap_or(false);
            if valid && payload.len() <= 2_000_000 {
                let _ = app.emit("page-text", serde_json::json!({"tab": tab_id, "text": payload}));
            }
        }
        _ => {}
    }
}

/// Script que a própria página roda ao terminar de carregar: título real e o favicon que o site declara (ou
/// /favicon.ico), baixado pela página — mesmo caminho de rede dela, Tor incluído — e reduzido a PNG 32×32.
/// Ícone de outra origem sem CORS não é lido: a aba fica sem ícone (nada de ícone genérico).
fn meta_script(nonce: &str) -> String {
    format!(r#"(async function(){{
  var N={nonce:?}, t=(document.title||'').trim().slice(0,200), ico='';
  try {{
    var ls=[].slice.call(document.querySelectorAll('link[rel~="icon"],link[rel="shortcut icon"],link[rel="apple-touch-icon"]'));
    var nota=function(l){{ var m=(l.getAttribute('sizes')||'').match(/(\d+)/); var n=m?+m[1]:(/svg/.test(l.type||l.href)?64:16); return (n>=32&&n<=192?0:1000)+Math.abs(n-32); }};
    ls.sort(function(a,b){{ return nota(a)-nota(b); }});
    var href=ls.length?ls[0].href:(location.origin+'/favicon.ico');
    if (/^https?:/.test(href)) {{
      var r=await fetch(href,{{credentials:'omit'}});
      var b=r.ok?await r.blob():null;
      if (b && b.size>0 && b.size<300000) {{
        var u=URL.createObjectURL(b), img=new Image();
        await new Promise(function(ok,no){{ img.onload=ok; img.onerror=no; img.src=u; }});
        var c=document.createElement('canvas'); c.width=c.height=32;
        c.getContext('2d').drawImage(img,0,0,32,32); ico=c.toDataURL('image/png'); URL.revokeObjectURL(u);
      }}
    }}
  }} catch(e) {{ ico=''; }}
  location.href='excalibur-bridge://meta/'+N+'#'+encodeURIComponent(JSON.stringify({{t:t,i:ico}}));
}})();"#)
}

/// Valida o que a página mandou: título sem controles (até 200 caracteres) e ícone só se for PNG em base64 pequeno.
fn meta_da_pagina(json: &str) -> Option<(String, Option<String>)> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let titulo: String = v.get("t")?.as_str()?.chars().filter(|c| !c.is_control()).take(200).collect::<String>().trim().to_string();
    let icone = v.get("i").and_then(|i| i.as_str()).and_then(|i| {
        let b64 = i.strip_prefix("data:image/png;base64,")?;
        (b64.len() > 40 && b64.len() <= 24_000 && b64.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'+' || c == b'/' || c == b'=')).then(|| i.to_string())
    });
    Some((titulo, icone))
}

// ---------------------------------------------------------------- criação de WebViews

fn build_tab_webview(app: &AppHandle, tab_id: &str, url: &str) -> Result<(), String> {
    let w = ui_window(app)?;
    let st = app.state::<AppState>();
    // janela do navegador fechada: a aba fica hibernada (sem WebView) até o navegador abrir de novo
    if !st.browser_open.load(Ordering::Relaxed) {
        if let Ok(mut tabs) = st.tabs.lock() {
            if let Some(t) = tabs.iter_mut().find(|t| t.id == tab_id) { t.hibernated = true; }
        }
        return Ok(());
    }
    let r = *st.rect.lock().map_err(es)?;
    let parsed: Url = url.parse().map_err(|e| format!("URL inválida: {e}"))?;
    let token = random(20);
    if let Ok(mut m) = MEDIA_TOKENS.lock() {
        m.insert(tab_id.to_string(), token.clone());
    }
    let (app_nav, app_load) = (app.clone(), app.clone());
    let (id_nav, id_load) = (tab_id.to_string(), tab_id.to_string());

    let mut b = WebviewBuilder::new(format!("tab-{tab_id}"), WebviewUrl::External(parsed))
        .initialization_script(scripts::privacy_script(&token))
        .initialization_script(scripts::image_script(&token))
        // Sem armazenamento persistente: cookies/cache somem quando o WebView é fechado.
        .incognito(true)
        .on_navigation(move |u: &Url| match u.scheme() {
            "excalibur-bridge" => {
                handle_bridge(&app_nav, &id_nav, u);
                false
            }
            "http" | "https" => {
                if adblock::is_blocked_url(u) {
                    app_nav.state::<AppState>().blocked.fetch_add(1, Ordering::Relaxed);
                    false
                } else {
                    crate::bainha::preencher::ao_navegar(&app_nav, &id_nav); // login digitado na página que está saindo
                    true
                }
            }
            "about" | "blob" | "data" => true,
            _ => false,
        })
        // sem isto o wry concede câmera/microfone a qualquer página automaticamente
        .on_permission_request({
            let app_perm = app.clone();
            move |wv, kind| crate::permissions::handle(&app_perm, &wv, kind)
        })
        .on_download({
            let app_dl = app.clone();
            move |_wv, event| match event {
                tauri::webview::DownloadEvent::Requested { url, destination } => crate::downloads::on_requested(&app_dl, &url, destination),
                tauri::webview::DownloadEvent::Finished { url, success, .. } => {
                    crate::downloads::on_finished(&app_dl, &url, success);
                    true
                }
                _ => true,
            }
        })
        .on_page_load(move |wv, payload| {
            if let PageLoadEvent::Finished = payload.event() {
                let url = payload.url().to_string();
                let host = payload.url().host_str().unwrap_or("").to_string();
                let st = app_load.state::<AppState>();
                if let Ok(mut tabs) = st.tabs.lock() {
                    if let Some(t) = tabs.iter_mut().find(|t| t.id == id_load) {
                        t.url = url.clone();
                        t.title = if host.is_empty() { "Nova aba".into() } else { host.clone() };
                        t.icon = None; // o da página nova chega pela ponte `meta`
                    }
                }
                if st.clean_mode.load(Ordering::Relaxed) {
                    let _ = wv.eval(scripts::clean_mode_script());
                }
                let _ = wv.eval(meta_script(&new_bridge(&format!("meta:{id_load}"))));
                db::history_add(&app_load, &url, &host);
                emit_tabs(&app_load);
                let _ = app_load.emit_to("ui", "tab-carregada", &id_load); // o Cofre procura o formulário de login (#217)
            }
        });

    if st.tor_on.load(Ordering::Relaxed) {
        b = b.proxy_url(tor::SOCKS_URL.parse().map_err(es)?);
    }
    let wv = w.add_child(b, LogicalPosition::new(r.x, r.y), LogicalSize::new(r.w.max(1.0), r.h.max(1.0))).map_err(es)?;
    // O navegador pode ter sido fechado enquanto o WebView nascia (a criação é assíncrona): não deixar órfão.
    if !st.browser_open.load(Ordering::Relaxed) {
        let _ = wv.close();
        if let Ok(mut tabs) = st.tabs.lock() {
            if let Some(t) = tabs.iter_mut().find(|t| t.id == tab_id) { t.hibernated = true; }
        }
        return Ok(());
    }
    // Um WebView nasce visível: esconde já se não for a aba que deve aparecer agora (evita "vazar" sobre outras janelas).
    let show_now = st.visible.load(Ordering::Relaxed) && st.active.lock().map(|a| a.as_deref() == Some(tab_id)).unwrap_or(false);
    if show_now {
        if let Ok(mut s) = SHOWN.lock() { s.insert(format!("tab-{tab_id}")); }
    } else {
        let _ = wv.hide();
    }
    Ok(())
}

// ---------------------------------------------------------------- estado das abas

#[derive(Serialize, Clone)]
pub struct TabsSnapshot {
    pub tabs: Vec<TabInfo>,
    pub active: Option<String>,
    pub tor: bool,
    pub clean: bool,
}

fn snapshot(st: &AppState) -> TabsSnapshot {
    TabsSnapshot {
        tabs: st.tabs.lock().map(|t| t.clone()).unwrap_or_default(),
        active: st.active.lock().ok().and_then(|a| a.clone()),
        tor: st.tor_on.load(Ordering::Relaxed),
        clean: st.clean_mode.load(Ordering::Relaxed),
    }
}

fn emit_tabs(app: &AppHandle) {
    let st = app.state::<AppState>();
    let snap = snapshot(&st);
    let _ = app.emit("tabs-changed", &snap);
    if let Ok(dir) = crate::contas::cache_app(app) {
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(json) = serde_json::to_vec(&snap.tabs) {
            let _ = std::fs::write(dir.join("tabs.json"), json);
        }
    }
}

fn new_tab_info(st: &AppState, input: &str) -> TabInfo {
    let mut url = adblock::resolve_input(input);
    if url.starts_with("excalibur://") {
        url = crate::busca::atual().inicio.into();
    }
    if let Ok(u) = Url::parse(&url) {
        if let Some(c) = adblock::clean_url(&u) {
            url = c.to_string();
        }
    }
    TabInfo { id: st.seq.fetch_add(1, Ordering::Relaxed).to_string(), url, title: "Carregando…".into(), hibernated: false, playing: false, last_active: now_secs(), icon: None }
}

fn close_webview(app: &AppHandle, tab_id: &str) {
    if let Ok(mut s) = SHOWN.lock() { s.remove(&format!("tab-{tab_id}")); }
    if let Some(wv) = app.get_webview(&format!("tab-{tab_id}")) {
        let _ = wv.close();
    }
    if let Ok(mut m) = MEDIA_TOKENS.lock() {
        m.remove(tab_id);
    }
}

// ---------------------------------------------------------------- comandos

#[tauri::command]
pub async fn tab_new(app: AppHandle, state: State<'_, AppState>, url: Option<String>) -> Result<TabsSnapshot, String> {
    let tab = new_tab_info(&state, url.as_deref().unwrap_or(""));
    build_tab_webview(&app, &tab.id, &tab.url)?;
    state.tabs.lock().map_err(es)?.push(tab.clone());
    *state.active.lock().map_err(es)? = Some(tab.id);
    apply_layout(&app)?;
    emit_tabs(&app);
    Ok(snapshot(&state))
}

#[tauri::command]
pub async fn tab_activate(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<TabsSnapshot, String> {
    let (wake, url) = {
        let mut tabs = state.tabs.lock().map_err(es)?;
        let t = tabs.iter_mut().find(|t| t.id == id).ok_or("aba inexistente")?;
        t.last_active = now_secs();
        let wake = t.hibernated;
        t.hibernated = false;
        (wake, t.url.clone())
    };
    if wake {
        build_tab_webview(&app, &id, &url)?;
    }
    *state.active.lock().map_err(es)? = Some(id);
    apply_layout(&app)?;
    emit_tabs(&app);
    Ok(snapshot(&state))
}

#[tauri::command]
pub async fn tab_close(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<TabsSnapshot, String> {
    close_webview(&app, &id);
    let next = {
        let mut tabs = state.tabs.lock().map_err(es)?;
        let idx = tabs.iter().position(|t| t.id == id);
        if let Some(i) = idx {
            tabs.remove(i);
            if tabs.is_empty() { None } else { Some(tabs[i.min(tabs.len() - 1)].id.clone()) }
        } else {
            None
        }
    };
    let was_active = state.active.lock().map_err(es)?.as_deref() == Some(id.as_str());
    if was_active {
        match next {
            Some(n) => return tab_activate(app, state, n).await,
            None => *state.active.lock().map_err(es)? = None,
        }
    }
    apply_layout(&app)?;
    emit_tabs(&app);
    Ok(snapshot(&state))
}

#[tauri::command]
pub async fn tab_navigate(app: AppHandle, state: State<'_, AppState>, id: String, input: String) -> Result<TabsSnapshot, String> {
    let fresh = new_tab_info(&state, &input);
    match app.get_webview(&format!("tab-{id}")) {
        Some(wv) => wv.navigate(fresh.url.parse().map_err(es)?).map_err(es)?,
        None => build_tab_webview(&app, &id, &fresh.url)?,
    }
    if let Some(t) = state.tabs.lock().map_err(es)?.iter_mut().find(|t| t.id == id) {
        t.url = fresh.url;
        t.title = fresh.title;
        t.hibernated = false;
        t.last_active = now_secs();
    }
    apply_layout(&app)?;
    emit_tabs(&app);
    Ok(snapshot(&state))
}

/// Volta para a tela inicial da Avalon: nenhuma aba ativa (as abas continuam abertas na barra).
#[tauri::command]
pub fn tab_home(app: AppHandle, state: State<'_, AppState>) -> Result<TabsSnapshot, String> {
    *state.active.lock().map_err(es)? = None;
    apply_layout(&app)?;
    emit_tabs(&app);
    Ok(snapshot(&state))
}

#[tauri::command]
pub fn tab_history(app: AppHandle, id: String, action: String) -> Result<(), String> {
    let wv = app.get_webview(&format!("tab-{id}")).ok_or("aba sem WebView (hibernada?)")?;
    let js = match action.as_str() {
        "back" => "history.back()",
        "forward" => "history.forward()",
        "reload" => "location.reload()",
        _ => return Err("ação inválida".into()),
    };
    wv.eval(js).map_err(es)
}

/// Retorna as abas; se o navegador acabou de abrir, restaura a sessão anterior (abas hibernadas).
#[tauri::command]
pub fn tabs_snapshot(app: AppHandle, state: State<'_, AppState>, restore: Option<bool>) -> TabsSnapshot {
    // `restore: true` só vem da montagem da janela do navegador (antes de qualquer tab_new)
    if restore.unwrap_or(false) {
        state.browser_open.store(true, Ordering::Relaxed);
    }
    if restore.unwrap_or(false) && state.tabs.lock().map(|t| t.is_empty()).unwrap_or(false) {
        if let Ok(dir) = crate::contas::cache_app(&app) {
            if let Some(mut saved) = std::fs::read(dir.join("tabs.json")).ok().and_then(|b| serde_json::from_slice::<Vec<TabInfo>>(&b).ok()) {
                saved.truncate(20);
                for t in saved.iter_mut() {
                    t.hibernated = true;
                    t.playing = false;
                    t.id = state.seq.fetch_add(1, Ordering::Relaxed).to_string();
                }
                if let Ok(mut tabs) = state.tabs.lock() {
                    *tabs = saved;
                }
                // nenhuma aba ativa: a janela abre na Avalon e nada é carregado até o usuário escolher uma aba
                if let Ok(mut a) = state.active.lock() {
                    *a = None;
                }
            }
        }
    }
    snapshot(&state)
}

#[derive(Serialize)]
pub struct Stats {
    pub blocked: u64,
    pub tor: bool,
    /// De onde vem o Tor: "embutido" (dentro do app, decisão #210), "sistema" ou "ausente".
    pub tor_origem: &'static str,
}

#[tauri::command]
pub fn get_stats(state: State<'_, AppState>) -> Stats {
    Stats { blocked: state.blocked.load(Ordering::Relaxed), tor: state.tor_on.load(Ordering::Relaxed), tor_origem: crate::tor::origem() }
}

/// Limpa tudo que o navegador guarda: histórico e sessão (os WebViews são não persistentes).
#[tauri::command]
pub async fn privacy_wipe(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    db::history_clear(app.clone())?;
    let ids: Vec<(String, String)> = state.tabs.lock().map_err(es)?.iter().filter(|t| !t.hibernated).map(|t| (t.id.clone(), t.url.clone())).collect();
    for (id, url) in ids {
        close_webview(&app, &id);
        build_tab_webview(&app, &id, &url)?; // novo WebView não persistente = cookies/cache zerados
    }
    apply_layout(&app)
}

/// Fecha todos os WebViews de abas (ao fechar a janela do navegador). As abas permanecem
/// registradas como hibernadas (URL/título) e voltam quando o navegador for reaberto.
#[tauri::command]
pub fn browser_suspend(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.browser_open.store(false, Ordering::Relaxed);
    // ao reabrir, a janela mostra a Avalon e nenhuma aba é carregada sozinha
    *state.active.lock().map_err(es)? = None;
    let ids: Vec<String> = {
        let mut tabs = state.tabs.lock().map_err(es)?;
        tabs.iter_mut().map(|t| { t.hibernated = true; t.playing = false; t.id.clone() }).collect()
    };
    for id in ids {
        close_webview(&app, &id);
    }
    // qualquer WebView de aba que tenha escapado do estado (órfão) também é fechado
    for (label, wv) in app.webviews() {
        if label.starts_with("tab-") {
            let _ = wv.close();
            if let Ok(mut s) = SHOWN.lock() { s.remove(&label); }
        }
    }
    state.visible.store(false, Ordering::Relaxed);
    emit_tabs(&app);
    Ok(())
}

// ---------------------------------------------------------------- hibernação

pub fn spawn_hibernator(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(15)).await;
            let after = settings::load(&app).hibernate_secs;
            let st = app.state::<AppState>();
            let active = st.active.lock().ok().and_then(|a| a.clone());
            let now = now_secs();
            let mut slept = Vec::new();
            if let Ok(mut tabs) = st.tabs.lock() {
                for t in tabs.iter_mut() {
                    // nunca hibernar aba ativa, com mídia tocando ou já hibernada
                    if t.hibernated || t.playing || Some(&t.id) == active.as_ref() {
                        continue;
                    }
                    if now.saturating_sub(t.last_active) >= after {
                        t.hibernated = true;
                        slept.push(t.id.clone());
                    }
                }
            }
            if !slept.is_empty() {
                for id in &slept {
                    close_webview(&app, id);
                }
                emit_tabs(&app);
            }
        }
    });
}

// ---------------------------------------------------------------- Tor e Modo Limpo

async fn rebuild_all(app: &AppHandle) -> Result<(), String> {
    let st = app.state::<AppState>();
    let live: Vec<(String, String)> = st.tabs.lock().map_err(es)?.iter().filter(|t| !t.hibernated).map(|t| (t.id.clone(), t.url.clone())).collect();
    for (id, url) in live {
        close_webview(app, &id);
        build_tab_webview(app, &id, &url)?;
    }
    apply_layout(app)
}

#[tauri::command]
pub async fn toggle_tor(app: AppHandle, state: State<'_, AppState>, enable: bool) -> Result<bool, String> {
    if enable {
        let child = tauri::async_runtime::spawn_blocking(tor::ensure_running).await.map_err(es)??;
        if child.is_some() {
            *state.tor_child.lock().map_err(es)? = child;
        }
        state.tor_on.store(true, Ordering::Relaxed);
    } else {
        state.tor_on.store(false, Ordering::Relaxed);
        let mut guard = state.tor_child.lock().map_err(es)?;
        tor::stop(&mut guard);
        drop(guard);
    }
    rebuild_all(&app).await?;
    emit_tabs(&app);
    Ok(state.tor_on.load(Ordering::Relaxed))
}

/// Verifica de verdade se o tráfego sai pela rede Tor (consulta check.torproject.org via SOCKS5).
#[tauri::command]
pub async fn tor_verify(state: State<'_, AppState>) -> Result<tor::TorCheck, String> {
    Ok(tor::verify(state.tor_on.load(Ordering::Relaxed)).await)
}

#[tauri::command]
pub fn toggle_clean_mode(app: AppHandle, state: State<'_, AppState>, enable: bool) -> Result<bool, String> {
    state.clean_mode.store(enable, Ordering::Relaxed);
    let active = state.active.lock().map_err(es)?.clone();
    if let Some(wv) = active.and_then(|id| app.get_webview(&format!("tab-{id}"))) {
        let _ = wv.eval(if enable { scripts::clean_mode_script() } else { scripts::CLEAN_MODE_OFF });
    }
    emit_tabs(&app);
    Ok(enable)
}

#[tauri::command]
pub fn apply_dark_reader(app: AppHandle, id: String) -> Result<(), String> {
    app.get_webview(&format!("tab-{id}")).ok_or("aba sem WebView")?.eval(scripts::DARK_READER).map_err(es)
}

/// Pede o texto da página; a resposta chega pelo evento `page-text` (ponte com nonce de uso único).
#[tauri::command]
pub fn request_page_text(app: AppHandle, id: String) -> Result<(), String> {
    let wv = app.get_webview(&format!("tab-{id}")).ok_or("A aba está hibernada: ative-a primeiro.")?;
    let nonce = new_bridge("pagetext");
    let js = format!("(function(){{var t=(document.body?document.body.innerText:'').slice(0,60000);location.href='excalibur-bridge://pagetext/{nonce}#'+encodeURIComponent(t);}})();");
    wv.eval(&js).map_err(es)
}

/// Sugestões do buscador escolhido, pedidas pelo Rust (sem CORS; respeita o Tor se ativo).
#[tauri::command]
pub async fn suggest(state: State<'_, AppState>, q: String) -> Result<Vec<String>, String> {
    if q.trim().is_empty() {
        return Ok(vec![]);
    }
    let Some(base) = crate::busca::atual().sugestoes else { return Ok(vec![]) };
    let mut cb = reqwest::Client::builder().timeout(std::time::Duration::from_secs(4));
    if state.tor_on.load(Ordering::Relaxed) {
        cb = cb.proxy(reqwest::Proxy::all(tor::SOCKS_REMOTE_DNS).map_err(es)?);
    }
    let v: serde_json::Value = cb.build().map_err(es)?.get(format!("{base}{}", crate::busca::codificar(&q))).send().await.map_err(es)?.json().await.map_err(es)?;
    Ok(v.get(1).and_then(|a| a.as_array()).map(|a| a.iter().filter_map(|s| s.as_str().map(String::from)).take(6).collect()).unwrap_or_default())
}

#[cfg(test)]
mod meta_testes {
    use super::meta_da_pagina;

    #[test]
    fn aceita_titulo_e_png_pequeno() {
        let png = format!("data:image/png;base64,{}", "A".repeat(100));
        let (t, i) = meta_da_pagina(&serde_json::json!({"t": "  GitHub\u{0007} ", "i": png}).to_string()).unwrap();
        assert_eq!(t, "GitHub");
        assert_eq!(i.as_deref(), Some(png.as_str()));
    }

    #[test]
    fn recusa_icone_que_nao_e_png_base64() {
        for ruim in ["", "data:image/svg+xml;base64,AAAA", "https://x.com/favicon.ico", "data:image/png;base64,<script>"] {
            let (_, i) = meta_da_pagina(&serde_json::json!({"t": "x", "i": ruim}).to_string()).unwrap();
            assert!(i.is_none(), "{ruim}");
        }
        let grande = format!("data:image/png;base64,{}", "A".repeat(30_000));
        assert!(meta_da_pagina(&serde_json::json!({"t": "x", "i": grande}).to_string()).unwrap().1.is_none());
        assert!(meta_da_pagina("não é json").is_none());
    }
}
