//! Autoteste de ponta a ponta dentro do app real (feature `selftest`, desligada por padrão).
//! Rodar SEMPRE com um HOME temporário, para não tocar nos dados do usuário:
//!   HOME=$(mktemp -d) cargo run --features selftest
//! O WebView `ui` carrega `js/dev/selftest.js`, chama os comandos de verdade pela ponte IPC
//! e envia o relatório para `selftest_report`, que imprime no stdout e encerra o app.

use tauri::AppHandle;
#[cfg(feature = "selftest")]
use tauri::Manager;

#[cfg(feature = "selftest")]
/// Script injetado no WebView `ui` só quando a feature está ligada.
pub const FLAG_SCRIPT: &str = "window.__EXC_SELFTEST__ = true;";

/// Script de inicialização do autoteste. `EXC_SELFTEST_SO=<trecho>` no ambiente roda só as etapas cujo nome contém o
/// trecho (para iterar rápido numa parte; a rodada completa continua sendo a que vale). `EXC_DUAS=a|b` roda, no lugar
/// dele, um dos dois papéis do teste do Fluxo em duas instâncias (tools/fluxo-duas-instancias.sh).
#[cfg(feature = "selftest")]
pub fn script() -> String {
    let so = std::env::var("EXC_SELFTEST_SO").unwrap_or_default();
    let duas = std::env::var("EXC_DUAS").ok().filter(|p| p == "a" || p == "b").unwrap_or_default();
    format!("{FLAG_SCRIPT} window.__EXC_SELFTEST_SO__ = {}; window.__EXC_DUAS__ = \"{duas}\";", serde_json::Value::String(so))
}

/// O autoteste roda enquanto a pessoa usa o Mac: com a janela dele coberta, o WebKit pausaria vídeo, timers e desenho.
/// Desliga a detecção de janela coberta só aqui (seletor interno do WebKit, conferido antes de chamar; nunca no produto).
#[cfg(all(feature = "selftest", target_os = "macos"))]
pub fn ignorar_janela_coberta(ui: &tauri::Webview) {
    use objc2::{msg_send, runtime::AnyObject, sel};
    let _ = ui.with_webview(|pw| {
        let wk = pw.inner() as *mut AnyObject;
        if let Some(w) = unsafe { wk.as_ref() } {
            let s = sel!(_setWindowOcclusionDetectionEnabled:);
            let tem: bool = unsafe { msg_send![w, respondsToSelector: s] };
            if tem {
                let _: () = unsafe { msg_send![w, _setWindowOcclusionDetectionEnabled: false] };
            }
        }
    });
}

#[derive(serde::Deserialize, serde::Serialize)]
pub struct CaseResult {
    pub name: String,
    pub ok: bool,
    pub detail: String,
}

#[tauri::command]
pub fn selftest_report(app: AppHandle, results: Vec<CaseResult>) -> Result<(), String> {
    #[cfg(feature = "selftest")]
    {
        let failed = results.iter().filter(|r| !r.ok).count();
        for r in &results {
            println!("SELFTEST {} {} — {}", if r.ok { "OK   " } else { "FALHA" }, r.name, r.detail);
        }
        println!("SELFTEST RESUMO {} ok, {} falha(s)", results.len() - failed, failed);
        app.exit(if failed == 0 { 0 } else { 1 });
        Ok(())
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, results);
        Err("Autoteste indisponível neste build.".into())
    }
}

/// Executa, DENTRO de uma aba web, uma tentativa de chamar um comando do app.
/// O resultado volta pela ponte `excalibur-bridge://selftest/<resultado>` (ver browser.rs).
#[tauri::command]
pub fn selftest_probe_tab(app: AppHandle, id: String) -> Result<(), String> {
    #[cfg(feature = "selftest")]
    {
        let wv = app.get_webview(&format!("tab-{id}")).ok_or("aba sem WebView")?;
        let js = r#"(function(){
  var go = function(r, d){ location.href = 'excalibur-bridge://selftest/' + r + '#' + encodeURIComponent(d || ''); };
  var I = window.__TAURI_INTERNALS__;
  if (!I || !I.invoke) return go('absent', 'sem __TAURI_INTERNALS__');
  try { I.invoke('bainha_status').then(function(v){ go('allowed', JSON.stringify(v)); }, function(e){ go('denied', String(e)); }); }
  catch (e) { go('denied', String(e)); }
})();"#;
        wv.eval(js).map_err(|e| e.to_string())
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, id);
        Err("Autoteste indisponível neste build.".into())
    }
}

/// Mosaico: põe uma imagem na página de teste e clica nela como o usuário faria (só no build de autoteste).
#[tauri::command]
pub fn selftest_pin_click(app: AppHandle, id: String) -> Result<(), String> {
    #[cfg(feature = "selftest")]
    {
        let wv = app.get_webview(&format!("tab-{id}")).ok_or("aba sem WebView")?;
        // PNG 2×2 vermelho embutido; o clique segue o mesmo caminho do mouse (evento click no documento)
        let js = r#"(function(){
  var i = document.createElement('img'); i.alt = 'Quadrado de teste'; i.width = 200; i.height = 200;
  i.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';
  document.body.appendChild(i);
  setTimeout(function(){ i.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }, 300);
})();"#;
        wv.eval(js).map_err(|e| e.to_string())
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, id);
        Err("Autoteste indisponível neste build.".into())
    }
}

/// Avalon: passa o mouse numa imagem de teste e clica num dos botões dela (0 = baixar, 1 = fixar). Só no build de autoteste.
#[tauri::command]
pub fn selftest_image_button(app: AppHandle, id: String, botao: u8) -> Result<(), String> {
    #[cfg(feature = "selftest")]
    {
        let wv = app.get_webview(&format!("tab-{id}")).ok_or("aba sem WebView")?;
        let js = r#"(function(n){
  window.__excPick = null; // sobra do passo anterior (clique para fixar)
  var i = document.createElement('img'); i.alt = 'Foto de teste'; i.style.cssText = 'position:fixed;left:20px;top:20px;width:200px;height:200px;z-index:99';
  i.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';
  document.body.appendChild(i);
  setTimeout(function(){
    i.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 120, clientY: 120 }));
    window.__excImagemHost.shadowRoot.querySelectorAll('button')[n].click(); i.remove();
  }, 300);
})"#;
        wv.eval(format!("{js}({botao});")).map_err(|e| e.to_string())
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, id, botao);
        Err("Autoteste indisponível neste build.".into())
    }
}

/// Dispara, DENTRO de uma aba web, um download de um arquivo gerado na página (link `download` + blob).
#[tauri::command]
pub fn selftest_download_in_tab(app: AppHandle, id: String) -> Result<(), String> {
    #[cfg(feature = "selftest")]
    {
        let wv = app.get_webview(&format!("tab-{id}")).ok_or("aba sem WebView")?;
        let js = r#"(function(){
  var b = new Blob(['conteúdo de teste do Excalibur'], { type: 'application/octet-stream' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = 'teste ação.bin';
  document.body.appendChild(a); a.click();
})();"#;
        wv.eval(js).map_err(|e| e.to_string())
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, id);
        Err("Autoteste indisponível neste build.".into())
    }
}

/// Estado das abas nativas: quais WebViews existem e quais receberam `show()` por último.
#[tauri::command]
pub fn selftest_tab_state(app: AppHandle) -> Result<serde_json::Value, String> {
    #[cfg(feature = "selftest")]
    {
        let st = app.state::<crate::state::AppState>();
        let mut existing: Vec<String> = app.webviews().into_keys().filter(|l| l.starts_with("tab-")).collect();
        existing.sort();
        let mut shown: Vec<String> = crate::browser::SHOWN.lock().map(|s| s.iter().cloned().collect()).unwrap_or_default();
        shown.sort();
        Ok(serde_json::json!({
            "existing": existing,
            "shown": shown,
            "visible": st.visible.load(std::sync::atomic::Ordering::Relaxed),
            "active": st.active.lock().ok().and_then(|a| a.clone()),
        }))
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = app;
        Err("Autoteste indisponível neste build.".into())
    }
}


/// Gera um WAV de teste (tom de 440 Hz, 8 kHz, 16 bits, mono) para o autoteste do Taliesin. Só no build de autoteste.
#[tauri::command]
pub fn selftest_make_wav(path: String, secs: f64) -> Result<(), String> {
    #[cfg(feature = "selftest")]
    {
        let p = crate::files::scoped_gravar(&path)?;
        let n = (8000.0 * secs.clamp(0.2, 10.0)) as u32;
        let mut b: Vec<u8> = Vec::with_capacity(44 + n as usize * 2);
        let dados = n * 2;
        b.extend_from_slice(b"RIFF");
        b.extend_from_slice(&(36 + dados).to_le_bytes());
        b.extend_from_slice(b"WAVEfmt ");
        b.extend_from_slice(&16u32.to_le_bytes());
        b.extend_from_slice(&1u16.to_le_bytes());
        b.extend_from_slice(&1u16.to_le_bytes());
        b.extend_from_slice(&8000u32.to_le_bytes());
        b.extend_from_slice(&16000u32.to_le_bytes());
        b.extend_from_slice(&2u16.to_le_bytes());
        b.extend_from_slice(&16u16.to_le_bytes());
        b.extend_from_slice(b"data");
        b.extend_from_slice(&dados.to_le_bytes());
        for i in 0..n {
            let v = ((i as f64 * 440.0 * std::f64::consts::TAU / 8000.0).sin() * 6000.0) as i16;
            b.extend_from_slice(&v.to_le_bytes());
        }
        std::fs::write(p, b).map_err(|e| e.to_string())
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (path, secs);
        Err("Autoteste indisponível neste build.".into())
    }
}

/// Autoteste do miniplayer: clica num botão dele pelo nome acessível, minimiza ou restaura o Excalibur e diz como estão as
/// duas janelas. Só no build de autoteste.
#[tauri::command]
pub async fn selftest_mini(app: AppHandle, clicar: Option<String>, minimizar: Option<bool>) -> Result<serde_json::Value, String> {
    #[cfg(feature = "selftest")]
    {
        let es = |e: tauri::Error| e.to_string();
        let main = app.get_window("main").ok_or("sem janela principal")?;
        match minimizar {
            Some(true) => main.minimize().map_err(es)?,
            Some(false) => main.unminimize().map_err(es)?,
            None => {}
        }
        let mini = app.get_webview_window("mini");
        if let (Some(j), Some(b)) = (&mini, &clicar) {
            let nome = serde_json::to_string(b).map_err(|e| e.to_string())?;
            j.eval(format!("[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === {nome}).click()")).map_err(es)?;
        }
        let topo = mini.as_ref().map(|j| j.is_always_on_top().unwrap_or(false) && j.is_visible().unwrap_or(false));
        Ok(serde_json::json!({ "aberto": mini.is_some(), "topo": topo, "minimizada": main.is_minimized().map_err(es)? }))
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, clicar, minimizar);
        Err("indisponível fora do build de autoteste".into())
    }
}
