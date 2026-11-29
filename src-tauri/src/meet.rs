//! Chamada de vídeo como app próprio: a sala (vdo.ninja ou Jitsi) roda num WebView nativo dedicado
//! ("meet"), preso à janela da Chamada — não passa pela Avalon.
//!
//! Regras: só https em hosts de chamada conhecidos; navegação presa a esses hosts; sem armazenamento
//! persistente; sem capability do Tauri; câmera/microfone concedidos só a esses hosts (o usuário entrou
//! na chamada de propósito); todo o resto negado. Mesmas proteções contra WebView órfão das abas.

use crate::state::Rect;
use once_cell::sync::Lazy;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::webview::{PermissionKind, PermissionResponse, WebviewBuilder};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl};

const LABEL: &str = "meet";
/// Serviços de chamada aceitos (o host da URL precisa ser exatamente um destes).
pub const HOSTS: &[&str] = &["vdo.ninja", "meet.jit.si"];

static OPEN: AtomicBool = AtomicBool::new(false);
static VISIBLE: AtomicBool = AtomicBool::new(false);
static RECT: Lazy<Mutex<Rect>> = Lazy::new(|| Mutex::new(Rect::default()));

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// URL de sala válida: https e host conhecido.
pub fn room_url(s: &str) -> Result<Url, String> {
    let u = Url::parse(s.trim()).map_err(|_| "Link inválido.".to_string())?;
    if u.scheme() != "https" || !u.host_str().map(|h| HOSTS.contains(&h)).unwrap_or(false) {
        return Err(format!("Só são aceitos links https de {}.", HOSTS.join(" ou ")));
    }
    Ok(u)
}

/// Navegação dentro do WebView da chamada: só os mesmos hosts (e esquemas internos do navegador).
pub fn allowed_nav(u: &Url) -> bool {
    match u.scheme() {
        "https" => u.host_str().map(|h| HOSTS.contains(&h)).unwrap_or(false),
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
    fn only_call_hosts() {
        assert!(room_url("https://vdo.ninja/?room=x&password=y").is_ok());
        assert!(room_url("https://meet.jit.si/sala#config.x=1").is_ok());
        assert!(room_url("http://vdo.ninja/?room=x").is_err(), "sem https");
        assert!(room_url("https://vdo.ninja.evil.com/").is_err(), "subdomínio de outro dono");
        assert!(room_url("https://evil.com/?https://vdo.ninja").is_err());
        assert!(room_url("javascript:alert(1)").is_err());
        let u = |s: &str| Url::parse(s).unwrap();
        assert!(allowed_nav(&u("https://meet.jit.si/outra")));
        assert!(!allowed_nav(&u("https://google.com/")), "a chamada não vira navegador");
        assert!(allowed_nav(&u("about:blank")));
    }
}
