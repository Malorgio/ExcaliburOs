//! Mosaico: referências visuais (estilo Pinterest). Coleções e pins com miniatura local (JPEG pequeno no SQLite),
//! endereço da imagem e da página de origem. A imagem original NÃO é baixada para os arquivos do usuário;
//! a miniatura é buscada uma única vez, quando o usuário fixa. Ver ECOSSISTEMA.md §4.1.
//!
//! Na Avalon, "Fixar no Mosaico" liga um modo de seleção na aba: o usuário clica numa imagem e a página avisa o app
//! pela ponte `excalibur-bridge://pin/<código>`. Como a página poderia imitar esse aviso, o Rust só aceita imagens
//! http(s) de endereços públicos (nada de rede local), até 15 MB, que decodifiquem como imagem.
use crate::db::with;
use crate::state::{now_secs, AppState};
use base64::Engine;
use once_cell::sync::Lazy;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Url};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS mosaic_collections(id INTEGER PRIMARY KEY, name TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mosaic_pins(id INTEGER PRIMARY KEY, collection INTEGER NOT NULL REFERENCES mosaic_collections(id) ON DELETE CASCADE,
  src TEXT NOT NULL DEFAULT '', page TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '',
  w INTEGER NOT NULL DEFAULT 0, h INTEGER NOT NULL DEFAULT 0, thumb BLOB, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS mosaic_pins_col ON mosaic_pins(collection, ts);
";

const MAX_BYTES: usize = 15 * 1024 * 1024;
const THUMB_W: u32 = 480;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub count: i64,
}

#[derive(Serialize, Debug, Clone)]
pub struct Pin {
    pub id: i64,
    pub collection: i64,
    pub src: String,
    pub page: String,
    pub title: String,
    pub note: String,
    pub tags: String,
    pub w: i64,
    pub h: i64,
    /// miniatura local como data URL (vazia se ainda não existir)
    pub thumb: String,
    pub ts: i64,
}

#[derive(Deserialize, Default)]
pub struct PinPatch {
    pub title: Option<String>,
    pub note: Option<String>,
    pub tags: Option<String>,
    pub collection: Option<i64>,
}

// ---------------------------------------------------------------- segurança e miniaturas (puras)

/// Endereço remoto aceito para buscar imagem: http(s), sem credenciais, host público (não local/privado).
pub(crate) fn public_url(s: &str) -> Result<Url, String> {
    let u = Url::parse(s.trim()).map_err(|_| "Endereço inválido.".to_string())?;
    if !matches!(u.scheme(), "http" | "https") || !u.username().is_empty() || u.password().is_some() {
        return Err("Só imagens http(s) públicas.".into());
    }
    let host = u.host_str().ok_or("Endereço sem servidor.")?.trim_end_matches('.').to_ascii_lowercase();
    if host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") || host.ends_with(".internal") || !host.contains('.') && host.parse::<IpAddr>().is_err() {
        return Err("Endereços da rede local não são aceitos.".into());
    }
    if let Ok(ip) = host.trim_matches(|c| c == '[' || c == ']').parse::<IpAddr>() {
        if !is_public(ip) {
            return Err("Endereços da rede local não são aceitos.".into());
        }
    }
    Ok(u)
}

pub(crate) fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => !(v.is_private() || v.is_loopback() || v.is_link_local() || v.is_unspecified() || v.is_broadcast() || v.is_documentation() || v.octets()[0] == 100 && (64..128).contains(&v.octets()[1]) || v.octets()[0] == 0),
        IpAddr::V6(v) => !(v.is_loopback() || v.is_unspecified() || (v.segments()[0] & 0xfe00) == 0xfc00 || (v.segments()[0] & 0xffc0) == 0xfe80 || v.to_ipv4_mapped().is_some_and(|m| !is_public(IpAddr::V4(m)))),
    }
}

/// Decodifica a imagem e gera uma miniatura JPEG de até 480 px de largura. Devolve (jpeg, largura, altura originais).
pub(crate) fn thumbnail(bytes: &[u8]) -> Result<(Vec<u8>, u32, u32), String> {
    let img = image::load_from_memory(bytes).map_err(|_| "O arquivo não é uma imagem que o Mosaico entenda (JPEG, PNG, GIF, WebP).".to_string())?;
    let (w, h) = (img.width(), img.height());
    let small = if w > THUMB_W { img.resize(THUMB_W, (h as f64 * THUMB_W as f64 / w as f64).ceil() as u32, image::imageops::FilterType::Triangle) } else { img };
    let mut out = Vec::new();
    let rgb = small.to_rgb8();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 82).encode_image(&rgb).map_err(|e| e.to_string())?;
    Ok((out, w, h))
}

fn data_url(thumb: Option<Vec<u8>>) -> String {
    thumb.filter(|t| !t.is_empty()).map(|t| format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(t))).unwrap_or_default()
}

fn clean(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control() || *c == '\n').take(max).collect::<String>().trim().to_string()
}

/// Busca a imagem (uma vez), respeitando o Tor se ligado; confere cada IP resolvido.
async fn fetch(state: &AppState, url: &Url, referer: &str) -> Result<Vec<u8>, String> {
    if url.scheme() == "data" {
        return Err("Endereço inválido.".into());
    }
    let tor = state.tor_on.load(Ordering::Relaxed);
    if !tor {
        let host = url.host_str().unwrap_or("");
        let port = url.port_or_known_default().unwrap_or(443);
        let addrs = tokio::net::lookup_host((host, port)).await.map_err(|_| "Não foi possível encontrar o servidor da imagem.".to_string())?;
        for a in addrs {
            if !is_public(a.ip()) {
                return Err("Endereços da rede local não são aceitos.".into());
            }
        }
    }
    let mut cb = reqwest::Client::builder().timeout(std::time::Duration::from_secs(20)).redirect(reqwest::redirect::Policy::custom(|a| {
        if a.previous().len() > 4 || public_url(a.url().as_str()).is_err() { a.stop() } else { a.follow() }
    }));
    if tor {
        cb = cb.proxy(reqwest::Proxy::all(crate::tor::SOCKS_REMOTE_DNS).map_err(|e| e.to_string())?);
    }
    let mut req = cb.build().map_err(|e| e.to_string())?.get(url.clone()).header("Accept", "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8");
    if public_url(referer).is_ok() {
        req = req.header("Referer", referer); // muitos sites recusam imagens sem a página de origem
    }
    let resp = req.send().await.map_err(|e| format!("Falha ao buscar a imagem: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("O site recusou a imagem ({}).", resp.status().as_u16()));
    }
    if resp.content_length().is_some_and(|n| n as usize > MAX_BYTES) {
        return Err("Imagem grande demais (limite de 15 MB).".into());
    }
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() > MAX_BYTES {
        return Err("Imagem grande demais (limite de 15 MB).".into());
    }
    Ok(bytes.to_vec())
}

fn decode_data_url(s: &str) -> Option<Vec<u8>> {
    let rest = s.strip_prefix("data:image/")?;
    let (_, b64) = rest.split_once(";base64,")?;
    if b64.len() > MAX_BYTES * 4 / 3 {
        return None;
    }
    base64::engine::general_purpose::STANDARD.decode(b64).ok()
}

// ---------------------------------------------------------------- banco

fn first_collection(c: &rusqlite::Connection) -> rusqlite::Result<i64> {
    if let Some(id) = c.query_row("SELECT id FROM mosaic_collections ORDER BY id LIMIT 1", [], |r| r.get(0)).optional()? {
        return Ok(id);
    }
    c.execute("INSERT INTO mosaic_collections(name, ts) VALUES('Referências', ?1)", [now_secs() as i64])?;
    Ok(c.last_insert_rowid())
}

#[allow(clippy::too_many_arguments)]
fn insert(app: &AppHandle, collection: i64, src: &str, page: &str, title: &str, thumb: &[u8], w: u32, h: u32) -> Result<i64, String> {
    with(app, |c| {
        let col = if c.query_row("SELECT 1 FROM mosaic_collections WHERE id=?1", [collection], |_| Ok(())).optional()?.is_some() { collection } else { first_collection(c)? };
        c.execute(
            "INSERT INTO mosaic_pins(collection, src, page, title, w, h, thumb, ts) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
            params![col, src, page, clean(title, 200), w, h, thumb, now_secs() as i64],
        )?;
        Ok(c.last_insert_rowid())
    })
}

/// Fixa uma imagem remota (ou data:) com miniatura local.
pub async fn pin_remote(app: &AppHandle, collection: i64, src: &str, page: &str, title: &str) -> Result<i64, String> {
    let page = if public_url(page).is_ok() { page.to_string() } else { String::new() };
    let bytes = if src.starts_with("data:image/") {
        decode_data_url(src).ok_or("Imagem embutida inválida.")?
    } else {
        let u = public_url(src)?;
        let state = app.state::<AppState>();
        fetch(&state, &u, &page).await?
    };
    let (thumb, w, h) = tauri::async_runtime::spawn_blocking(move || thumbnail(&bytes)).await.map_err(|e| e.to_string())??;
    let keep_src = if src.starts_with("data:") { String::new() } else { src.to_string() };
    insert(app, collection, &keep_src, &page, title, &thumb, w, h)
}

// ---------------------------------------------------------------- modo de seleção na Avalon

/// Por aba: (código de uso, coleção, expira em).
type PickModes = HashMap<String, (String, i64, u64)>;
static PICK: Lazy<Mutex<PickModes>> = Lazy::new(|| Mutex::new(HashMap::new()));

const PICK_JS: &str = r#"(function(N){
  if (window.__excPick) { window.__excPick.code = N; return; }
  var st = document.createElement('style');
  st.textContent = '.__exc-pick-hover{outline:3px solid #e60023!important;outline-offset:-3px!important;cursor:copy!important}'
    + '#__exc-pick-bar{position:fixed;z-index:2147483647;left:50%;top:12px;transform:translateX(-50%);background:#111;color:#fff;font:600 13px/1 -apple-system,Helvetica,sans-serif;padding:10px 14px;border-radius:999px;box-shadow:0 6px 24px rgba(0,0,0,.35);display:flex;gap:10px;align-items:center}'
    + '#__exc-pick-bar button{all:unset;cursor:pointer;background:#333;border-radius:999px;padding:4px 10px}';
  document.documentElement.appendChild(st);
  var bar = document.createElement('div'); bar.id = '__exc-pick-bar';
  bar.textContent = 'Clique numa imagem para fixar no Mosaico';
  var x = document.createElement('button'); x.textContent = 'Concluir'; bar.appendChild(x);
  document.documentElement.appendChild(bar);
  var cur = null;
  function img(t){ while (t && t !== document) { if (t.tagName === 'IMG' && (t.naturalWidth >= 80 || t.width >= 80)) return t; t = t.parentNode; } return null; }
  function over(e){ var i = img(e.target); if (cur && cur !== i) cur.classList.remove('__exc-pick-hover'); cur = i; if (i) i.classList.add('__exc-pick-hover'); }
  function click(e){ var i = img(e.target); if (!i) return; e.preventDefault(); e.stopPropagation();
    var d = { src: i.currentSrc || i.src, page: location.href, title: i.alt || i.title || document.title, w: i.naturalWidth, h: i.naturalHeight };
    bar.firstChild.textContent = 'Fixando…';
    location.href = 'excalibur-bridge://pin/' + window.__excPick.code + '#' + encodeURIComponent(JSON.stringify(d));
    setTimeout(function(){ bar.firstChild.textContent = 'Fixado. Clique em outra imagem ou em Concluir'; }, 400); }
  function key(e){ if (e.key === 'Escape') stop(); }
  function stop(){ document.removeEventListener('mouseover', over, true); document.removeEventListener('click', click, true); document.removeEventListener('keydown', key, true);
    if (cur) cur.classList.remove('__exc-pick-hover'); bar.remove(); st.remove(); window.__excPick = null; }
  x.onclick = function(e){ e.stopPropagation(); stop(); location.href = 'excalibur-bridge://pin/' + window.__excPick_last + '#fim'; };
  document.addEventListener('mouseover', over, true); document.addEventListener('click', click, true); document.addEventListener('keydown', key, true);
  window.__excPick = { code: N }; window.__excPick_last = N;
})"#;

/// Chamado pela ponte da Avalon (`excalibur-bridge://pin/<código>#<json>`).
pub fn on_bridge(app: &AppHandle, tab_id: &str, key: &str, payload: &str) {
    let col = {
        let Ok(mut m) = PICK.lock() else { return };
        match m.get(tab_id) {
            Some((code, col, exp)) if code == key && now_secs() <= *exp => {
                let col = *col;
                if payload == "fim" {
                    m.remove(tab_id);
                    let _ = app.emit("mosaico-pinned", serde_json::json!({ "done": true }));
                    return;
                }
                col
            }
            _ => return,
        }
    };
    #[derive(Deserialize)]
    struct Pick {
        src: String,
        page: String,
        title: String,
    }
    let Ok(p) = serde_json::from_str::<Pick>(payload) else { return };
    if p.src.len() > MAX_BYTES * 4 / 3 {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let r = pin_remote(&app, col, &p.src, &p.page, &p.title).await;
        let _ = app.emit("mosaico-pinned", serde_json::json!({ "ok": r.is_ok(), "error": r.err(), "title": clean(&p.title, 80) }));
    });
}

// ---------------------------------------------------------------- comandos

#[tauri::command]
pub fn mosaic_collections(app: AppHandle) -> Result<Vec<Collection>, String> {
    with(&app, |c| {
        first_collection(c)?;
        c.prepare("SELECT k.id, k.name, (SELECT COUNT(*) FROM mosaic_pins p WHERE p.collection = k.id) FROM mosaic_collections k ORDER BY k.name COLLATE NOCASE")?
            .query_map([], |r| Ok(Collection { id: r.get(0)?, name: r.get(1)?, count: r.get(2)? }))?
            .collect()
    })
}

#[tauri::command]
pub fn mosaic_collection_save(app: AppHandle, id: Option<i64>, name: String) -> Result<i64, String> {
    let name = clean(&name, 80);
    if name.is_empty() {
        return Err("Dê um nome à coleção.".into());
    }
    with(&app, |c| match id {
        Some(id) => c.execute("UPDATE mosaic_collections SET name=?2 WHERE id=?1", params![id, name]).map(|_| id),
        None => c.execute("INSERT INTO mosaic_collections(name, ts) VALUES(?1, ?2)", params![name, now_secs() as i64]).map(|_| c.last_insert_rowid()),
    })
}

#[tauri::command]
pub fn mosaic_collection_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM mosaic_collections WHERE id=?1", [id]).map(|_| ()))
}

#[tauri::command]
pub fn mosaic_pins(app: AppHandle, collection: Option<i64>, query: Option<String>) -> Result<Vec<Pin>, String> {
    let q = format!("%{}%", query.unwrap_or_default().trim().replace('%', ""));
    with(&app, |c| {
        let mut st = c.prepare(
            "SELECT id, collection, src, page, title, note, tags, w, h, thumb, ts FROM mosaic_pins
             WHERE (?1 IS NULL OR collection = ?1) AND (title LIKE ?2 OR note LIKE ?2 OR tags LIKE ?2 OR page LIKE ?2) ORDER BY ts DESC, id DESC LIMIT 2000",
        )?;
        let rows = st.query_map(params![collection, q], |r| {
            Ok(Pin { id: r.get(0)?, collection: r.get(1)?, src: r.get(2)?, page: r.get(3)?, title: r.get(4)?, note: r.get(5)?, tags: r.get(6)?, w: r.get(7)?, h: r.get(8)?, thumb: data_url(r.get(9)?), ts: r.get(10)? })
        })?;
        rows.collect()
    })
}

#[tauri::command]
pub fn mosaic_pin_update(app: AppHandle, id: i64, patch: PinPatch) -> Result<(), String> {
    with(&app, |c| {
        if let Some(t) = &patch.title {
            c.execute("UPDATE mosaic_pins SET title=?2 WHERE id=?1", params![id, clean(t, 200)])?;
        }
        if let Some(n) = &patch.note {
            c.execute("UPDATE mosaic_pins SET note=?2 WHERE id=?1", params![id, clean(n, 4000)])?;
        }
        if let Some(t) = &patch.tags {
            c.execute("UPDATE mosaic_pins SET tags=?2 WHERE id=?1", params![id, clean(t, 400)])?;
        }
        if let Some(k) = patch.collection {
            c.execute("UPDATE mosaic_pins SET collection=?2 WHERE id=?1 AND EXISTS(SELECT 1 FROM mosaic_collections WHERE id=?2)", params![id, k])?;
        }
        Ok(())
    })
}

#[tauri::command]
pub fn mosaic_pin_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM mosaic_pins WHERE id=?1", [id]).map(|_| ()))
}

/// Adicionar por link de imagem (o usuário colou o endereço).
#[tauri::command]
pub async fn mosaic_add_url(app: AppHandle, collection: i64, src: String, page: Option<String>, title: Option<String>) -> Result<i64, String> {
    pin_remote(&app, collection, &src, page.as_deref().unwrap_or(""), title.as_deref().unwrap_or("")).await
}

/// Adicionar uma imagem do computador (via files::scoped); o arquivo continua onde está.
#[tauri::command]
pub async fn mosaic_add_file(app: AppHandle, collection: i64, path: String) -> Result<i64, String> {
    let p = crate::files::scoped(&path)?;
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    if meta.len() as usize > MAX_BYTES {
        return Err("Imagem grande demais (limite de 15 MB).".into());
    }
    let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
    let (thumb, w, h) = tauri::async_runtime::spawn_blocking(move || thumbnail(&bytes)).await.map_err(|e| e.to_string())??;
    let title = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    insert(&app, collection, &p.to_string_lossy(), "", &title, &thumb, w, h)
}

/// Liga o modo "clique para fixar" na aba (a coleção escolhida recebe os pins por 10 minutos).
#[tauri::command]
pub fn mosaic_pick_mode(app: AppHandle, tab: String, collection: i64) -> Result<(), String> {
    let wv = app.get_webview(&format!("tab-{tab}")).ok_or("A aba está hibernada: ative-a primeiro.")?;
    let code: String = { use rand::{distributions::Alphanumeric, Rng}; rand::thread_rng().sample_iter(&Alphanumeric).take(24).map(char::from).collect() };
    PICK.lock().map_err(|e| e.to_string())?.insert(tab, (code.clone(), collection, now_secs() + 600));
    wv.eval(format!("{PICK_JS}({});", serde_json::to_string(&code).unwrap_or_default())).map_err(|e| e.to_string())
}

/// Baixa a imagem original para ~/Downloads/Excalibur (ação explícita do usuário).
#[tauri::command]
pub async fn mosaic_download(app: AppHandle, id: i64) -> Result<String, String> {
    let (src, page, title): (String, String, String) = with(&app, |c| c.query_row("SELECT src, page, title FROM mosaic_pins WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))))?;
    let u = public_url(&src)?;
    let state = app.state::<AppState>();
    let bytes = fetch(&state, &u, &page).await?;
    let ext = match image::guess_format(&bytes) {
        Ok(image::ImageFormat::Png) => "png",
        Ok(image::ImageFormat::Gif) => "gif",
        Ok(image::ImageFormat::WebP) => "webp",
        _ => "jpg",
    };
    let name: String = clean(&title, 60).chars().map(|c| if "/\\:*?\"<>|".contains(c) { ' ' } else { c }).collect();
    crate::downloads::save_bytes(&format!("{}.{ext}", if name.trim().is_empty() { "imagem" } else { name.trim() }), &bytes).map(|p| p.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn so_enderecos_publicos() {
        assert!(public_url("https://images.exemplo.com/a.jpg").is_ok());
        for bad in ["http://localhost/a.png", "http://127.0.0.1/a.png", "http://192.168.0.10/x.jpg", "http://10.0.0.1/x", "http://[::1]/x", "http://169.254.169.254/latest", "http://impressora.local/x", "file:///etc/passwd", "javascript:alert(1)", "https://user:pw@exemplo.com/x", "http://intranet/x", "http://100.64.1.1/x"] {
            assert!(public_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn miniatura_jpeg() {
        let mut img = image::RgbImage::new(1200, 600);
        img.put_pixel(10, 10, image::Rgb([255, 0, 0]));
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(img).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        let (jpg, w, h) = thumbnail(&png).unwrap();
        assert_eq!((w, h), (1200, 600));
        let t = image::load_from_memory(&jpg).unwrap();
        assert_eq!((t.width(), t.height()), (480, 240));
        assert!(thumbnail(b"nao sou imagem").is_err());
        let data = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png));
        assert_eq!(decode_data_url(&data).unwrap(), png);
    }
}
