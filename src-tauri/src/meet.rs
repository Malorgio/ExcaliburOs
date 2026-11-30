//! Tavola: reuniões de **outros serviços** (Microsoft Teams, Google Meet, Zoom) quando o usuário cola ou
//! recebe um link. O cliente web do serviço roda num WebView nativo dedicado ("meet"), preso à janela da
//! Tavola — não passa pela Avalon. As chamadas da própria Tavola não usam isto (WebRTC direto, ver tavola-rtc.js).
//!
//! Regras: só https; link de entrada de um dos três serviços; navegação presa aos domínios deles (inclui o
//! login da Microsoft/Google); sem armazenamento persistente; sem capability do Tauri; câmera/microfone só
//! nesses domínios (o usuário entrou na reunião de propósito); todo o resto negado.

use crate::state::Rect;
use once_cell::sync::Lazy;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::webview::{PermissionKind, PermissionResponse, WebviewBuilder};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl};

const LABEL: &str = "meet";
/// Mesmo motor (WebKit) do Safari; só o nome que os serviços procuram.
const SAFARI_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";
/// Domínios (e subdomínios) por onde o cliente web de cada serviço navega, login incluso.
const FAMILIES: &[&str] = &[
    // Microsoft Teams
    "teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft", "microsoft.com", "microsoftonline.com", "live.com",
    "office.com", "office.net", "skype.com", "msauth.net", "msftauth.net", "cloud.microsoft",
    // Google Meet
    "meet.google.com", "google.com", "gstatic.com", "googleusercontent.com",
    // Zoom
    "zoom.us", "zoom.com",
];

fn in_domain(host: &str, d: &str) -> bool {
    host == d || host.strip_suffix(d).is_some_and(|p| p.ends_with('.'))
}

/// Qual serviço o link de entrada abre: "teams" | "meet" | "zoom".
pub fn provider(u: &Url) -> Option<&'static str> {
    let h = u.host_str()?;
    if ["teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft"].iter().any(|d| in_domain(h, d)) {
        Some("teams")
    } else if h == "meet.google.com" {
        Some("meet")
    } else if in_domain(h, "zoom.us") || in_domain(h, "zoom.com") {
        Some("zoom")
    } else {
        None
    }
}

static OPEN: AtomicBool = AtomicBool::new(false);
static VISIBLE: AtomicBool = AtomicBool::new(false);
static RECT: Lazy<Mutex<Rect>> = Lazy::new(|| Mutex::new(Rect::default()));

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Link de reunião válido (https de Teams, Meet ou Zoom). No Zoom, `/j/<id>` vira o cliente web
/// (`/wc/join/<id>`), que entra pelo navegador em vez de pedir o app do Zoom.
pub fn room_url(s: &str) -> Result<Url, String> {
    let mut u = Url::parse(s.trim()).map_err(|_| "Link inválido.".to_string())?;
    if u.scheme() != "https" || provider(&u).is_none() {
        return Err("Só são aceitos links https do Microsoft Teams, Google Meet ou Zoom.".into());
    }
    if provider(&u) == Some("zoom") {
        let path = u.path().to_string();
        if let Some(id) = path.strip_prefix("/j/") {
            let id: String = id.chars().take_while(|c| c.is_ascii_digit()).collect();
            if !id.is_empty() {
                u.set_path(&format!("/wc/join/{id}"));
            }
        }
    }
    Ok(u)
}

/// Navegação dentro do WebView da reunião: só os domínios dos três serviços (e esquemas internos).
pub fn allowed_nav(u: &Url) -> bool {
    match u.scheme() {
        "https" => u.host_str().map(|h| FAMILIES.iter().any(|d| in_domain(h, d))).unwrap_or(false),
        "about" | "blob" | "data" => true,
        _ => false,
    }
}

fn layout(app: &AppHandle) {
    let Some(wv) = app.get_webview(LABEL) else { return };
    let r = RECT.lock().map(|r| *r).unwrap_or_default();
    let _ = wv.set_position(LogicalPosition::new(r.x, r.y));
    let _ = wv.set_size(LogicalSize::new(r.w.max(1.0), r.h.max(1.0)));
    if VISIBLE.load(Ordering::Relaxed) && r.w > 2.0 && r.h > 2.0 {
        let _ = wv.show();
    } else {
        let _ = wv.hide();
    }
}

#[derive(Serialize)]
pub struct MeetState {
    pub open: bool,
    pub visible: bool,
    pub url: Option<String>,
}

/// Abre (ou troca) a sala no WebView da Chamada.
#[tauri::command]
pub fn meet_open(app: AppHandle, url: String) -> Result<(), String> {
    let u = room_url(&url)?;
    OPEN.store(true, Ordering::Relaxed);
    if let Some(wv) = app.get_webview(LABEL) {
        wv.navigate(u).map_err(es)?;
        layout(&app);
        return Ok(());
    }
    let window = app.get_window("main").ok_or("janela principal ausente")?;
    let r = RECT.lock().map(|r| *r).unwrap_or_default();
    let b = WebviewBuilder::new(LABEL, WebviewUrl::External(u))
        .incognito(true)
        // o WKWebView não se apresenta como Safari, e Meet/Teams/Zoom recusam "navegador não suportado"
        .user_agent(SAFARI_UA)
        .on_navigation(allowed_nav)
        .on_permission_request(|wv, kind| {
            let host_ok = wv.url().ok().map(|u| u.scheme() == "https" && allowed_nav(&u)).unwrap_or(false);
            match kind {
                PermissionKind::Camera | PermissionKind::Microphone if host_ok => PermissionResponse::Allow,
                _ => PermissionResponse::Deny,
            }
        });
    let wv = window.add_child(b, LogicalPosition::new(r.x, r.y), LogicalSize::new(r.w.max(1.0), r.h.max(1.0))).map_err(es)?;
    // a janela da Chamada pode ter fechado enquanto o WebView nascia
    if !OPEN.load(Ordering::Relaxed) {
        let _ = wv.close();
        return Ok(());
    }
    // nasce visível: esconde já se a janela da Chamada não estiver na frente
    if !VISIBLE.load(Ordering::Relaxed) {
        let _ = wv.hide();
    }
    Ok(())
}

/// A interface informa onde desenhar a chamada e se ela pode aparecer.
#[tauri::command]
pub fn meet_set_rect(app: AppHandle, x: f64, y: f64, w: f64, h: f64, visible: bool) -> Result<(), String> {
    *RECT.lock().map_err(es)? = Rect { x, y, w, h };
    VISIBLE.store(visible, Ordering::Relaxed);
    layout(&app);
    Ok(())
}

/// Sai da chamada: fecha o WebView (câmera e microfone são liberados com ele).
#[tauri::command]
pub fn meet_close(app: AppHandle) {
    OPEN.store(false, Ordering::Relaxed);
    VISIBLE.store(false, Ordering::Relaxed);
    if let Some(wv) = app.get_webview(LABEL) {
        let _ = wv.close();
    }
}

#[tauri::command]
pub fn meet_state(app: AppHandle) -> MeetState {
    let url = app.get_webview(LABEL).and_then(|w| w.url().ok()).map(|u| format!("{}://{}{}", u.scheme(), u.host_str().unwrap_or(""), u.path()));
    let open = app.get_webview(LABEL).is_some();
    MeetState { open, visible: open && VISIBLE.load(Ordering::Relaxed), url }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn so_teams_meet_e_zoom() {
        assert!(room_url("https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%7d").is_ok());
        assert!(room_url("https://teams.live.com/meet/9381234567890?p=abc").is_ok());
        assert!(room_url("https://meet.google.com/abc-defg-hij").is_ok());
        assert_eq!(room_url("https://us02web.zoom.us/j/81234567890?pwd=xyz").unwrap().as_str(), "https://us02web.zoom.us/wc/join/81234567890?pwd=xyz");
        assert!(room_url("http://meet.google.com/abc").is_err(), "sem https");
        assert!(room_url("https://meet.jit.si/sala").is_err(), "Jitsi saiu");
        assert!(room_url("https://zoom.us.evil.com/j/1").is_err(), "subdomínio de outro dono");
        assert!(room_url("https://evilzoom.us/j/1").is_err());
        assert!(room_url("https://google.com/").is_err(), "só a página de entrada do Meet");
        assert!(room_url("javascript:alert(1)").is_err());
        let u = |s: &str| Url::parse(s).unwrap();
        assert!(allowed_nav(&u("https://login.microsoftonline.com/x")), "login da Microsoft");
        assert!(allowed_nav(&u("https://accounts.google.com/")), "login do Google");
        assert!(!allowed_nav(&u("https://example.com/")), "a reunião não vira navegador");
        assert!(allowed_nav(&u("about:blank")));
    }
}
