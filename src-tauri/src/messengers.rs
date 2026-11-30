//! Mensageiros dentro do Morse: WhatsApp Web e Telegram Web, cada um no seu WebView nativo preso à janela do Morse.
//! O usuário entra uma vez (QR code) e a sessão fica guardada num armazenamento de dados **só daquele serviço**
//! (`data_store_identifier`, macOS 14+), separado das abas da Avalon e do outro mensageiro. As mensagens são as do
//! próprio serviço: o Excalibur não lê, não copia e não guarda nada delas.
//!
//! Regras: só https; navegação presa aos domínios do serviço; links para fora vão para a Avalon (evento
//! `messenger-link`); janelas novas recusadas; microfone/câmera só no domínio do serviço (áudio e chamadas que o
//! usuário inicia); nenhuma capability do Tauri. O número de não lidas vem do título da página (evento
//! `messenger-unread`). Signal não tem versão web: o Morse abre o Signal Desktop oficial (morse.rs).

use crate::state::Rect;
use once_cell::sync::Lazy;
use serde::Serialize;
use std::sync::Mutex;
use tauri::webview::{NewWindowResponse, PermissionKind, PermissionResponse, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl};

const SAFARI_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";

pub struct Service {
    pub id: &'static str,
    pub home: &'static str,
    pub domains: &'static [&'static str],
    /// armazenamento próprio e fixo (a sessão sobrevive entre aberturas)
    pub store: [u8; 16],
}

pub const SERVICES: &[Service] = &[
    Service { id: "whatsapp", home: "https://web.whatsapp.com/", domains: &["web.whatsapp.com", "whatsapp.com", "whatsapp.net"], store: *b"exc-msg-whatsapp" },
    Service { id: "telegram", home: "https://web.telegram.org/a/", domains: &["web.telegram.org", "telegram.org"], store: *b"exc-msg-telegram" },
];

fn service(id: &str) -> Result<&'static Service, String> {
    SERVICES.iter().find(|s| s.id == id).ok_or_else(|| "Mensageiro desconhecido.".to_string())
}

fn label(s: &Service) -> String {
    format!("msg-{}", s.id)
}

fn in_domain(host: &str, d: &str) -> bool {
    host == d || host.strip_suffix(d).is_some_and(|p| p.ends_with('.'))
}

/// O endereço fica dentro do serviço?
pub fn allowed(s: &Service, u: &Url) -> bool {
    match u.scheme() {
        "https" => u.host_str().is_some_and(|h| s.domains.iter().any(|d| in_domain(h, d))),
        "about" | "blob" | "data" => true,
        _ => false,
    }
}

/// Telefone em E.164 só com dígitos (o Morse já guarda assim: +5511…).
fn digits(phone: &str) -> Option<String> {
    let d: String = phone.chars().filter(char::is_ascii_digit).collect();
    (8..=15).contains(&d.len()).then_some(d)
}

/// Endereço que abre a conversa com o número dentro do cliente web.
pub fn chat_url(s: &Service, phone: &str, text: Option<&str>) -> Result<Url, String> {
    let d = digits(phone).ok_or("Telefone inválido.")?;
    let raw = match s.id {
        "whatsapp" => format!("https://web.whatsapp.com/send?phone={d}"),
        _ => format!("https://web.telegram.org/a/#?tgaddr=tg%3A%2F%2Fresolve%3Fphone%3D{d}"),
    };
    let mut u = Url::parse(&raw).map_err(|e| e.to_string())?;
    // texto pré-escrito (só o WhatsApp aceita); o usuário confere e aperta Enviar
    if let Some(t) = text.filter(|t| !t.trim().is_empty() && s.id == "whatsapp") {
        u.query_pairs_mut().append_pair("text", &t.chars().take(4000).collect::<String>());
    }
    Ok(u)
}

/// "(3) WhatsApp" → 3; títulos sem contador → 0.
pub fn unread_from_title(t: &str) -> u32 {
    let t = t.trim();
    t.strip_prefix('(').and_then(|r| r.split_once(')')).and_then(|(n, _)| n.trim().parse().ok()).unwrap_or(0)
}

#[derive(Default)]
struct Layout {
    rect: Rect,
    visible: bool,
    active: String,
}
static LAYOUT: Lazy<Mutex<Layout>> = Lazy::new(|| Mutex::new(Layout::default()));

fn layout(app: &AppHandle) {
    let Ok(l) = LAYOUT.lock() else { return };
    for s in SERVICES {
        let Some(wv) = app.get_webview(&label(s)) else { continue };
        if l.visible && l.active == s.id && l.rect.w > 2.0 && l.rect.h > 2.0 {
            let _ = wv.set_position(LogicalPosition::new(l.rect.x, l.rect.y));
            let _ = wv.set_size(LogicalSize::new(l.rect.w, l.rect.h));
            let _ = wv.show();
        } else {
            let _ = wv.hide();
        }
    }
}

#[derive(Serialize, Clone)]
struct Unread {
    service: &'static str,
    count: u32,
}

#[derive(Serialize, Clone)]
struct Link {
    url: String,
}

/// Mostra o mensageiro (criando o WebView na primeira vez). Com `phone`, abre a conversa com esse número.
#[tauri::command]
pub fn messenger_open(app: AppHandle, service: String, phone: Option<String>, text: Option<String>) -> Result<(), String> {
    let s = service_ref(&service)?;
    let target = match phone.as_deref().filter(|p| !p.trim().is_empty()) {
        Some(p) => chat_url(s, p, text.as_deref())?,
        None => Url::parse(s.home).map_err(|e| e.to_string())?,
    };
    if let Ok(mut l) = LAYOUT.lock() {
        l.active = s.id.to_string();
    }
    if let Some(wv) = app.get_webview(&label(s)) {
        if phone.is_some() {
            wv.navigate(target).map_err(|e| e.to_string())?;
        }
        layout(&app);
        return Ok(());
    }
    let window = app.get_window("main").ok_or("janela principal ausente")?;
    let r = LAYOUT.lock().map(|l| l.rect).unwrap_or_default();
    let (a_nav, a_win, a_title) = (app.clone(), app.clone(), app.clone());
    let b = WebviewBuilder::new(label(s), WebviewUrl::External(target))
        .user_agent(SAFARI_UA)
        .data_store_identifier(s.store)
        .on_navigation(move |u| {
            if allowed(s, u) {
                return true;
            }
            if u.scheme() == "https" || u.scheme() == "http" {
                let _ = a_nav.emit_to("ui", "messenger-link", Link { url: u.to_string() });
            }
            false
        })
        .on_new_window(move |u, _| {
            // links "abrir em nova aba" dos chats: vão para a Avalon, nunca viram janela solta
            if u.scheme() == "https" || u.scheme() == "http" {
                let _ = a_win.emit_to("ui", "messenger-link", Link { url: u.to_string() });
            }
            NewWindowResponse::Deny
        })
        .on_document_title_changed(move |_, title| {
            let _ = a_title.emit_to("ui", "messenger-unread", Unread { service: s.id, count: unread_from_title(&title) });
        })
        .on_permission_request(move |wv, kind| {
            let ok = wv.url().ok().is_some_and(|u| u.scheme() == "https" && allowed(s, &u));
            match kind {
                PermissionKind::Camera | PermissionKind::Microphone if ok => PermissionResponse::Allow,
                _ => PermissionResponse::Deny,
            }
        });
    let wv = window.add_child(b, LogicalPosition::new(r.x, r.y), LogicalSize::new(r.w.max(1.0), r.h.max(1.0))).map_err(|e| e.to_string())?;
    let _ = wv.hide();
    layout(&app);
    Ok(())
}

fn service_ref(id: &str) -> Result<&'static Service, String> {
    service(id)
}

/// Posição da área do Morse onde o mensageiro aparece; `visible=false` esconde (outro app na frente, outra aba…).
#[tauri::command]
pub fn messenger_set_rect(app: AppHandle, x: f64, y: f64, w: f64, h: f64, visible: bool) -> Result<(), String> {
    if let Ok(mut l) = LAYOUT.lock() {
        l.rect = Rect { x, y, w, h };
        l.visible = visible;
    }
    layout(&app);
    Ok(())
}

/// Fecha os WebViews dos mensageiros (janela do Morse fechada). A sessão continua guardada.
#[tauri::command]
pub fn messenger_close_all(app: AppHandle) {
    if let Ok(mut l) = LAYOUT.lock() {
        l.visible = false;
        l.active.clear();
    }
    for s in SERVICES {
        if let Some(wv) = app.get_webview(&label(s)) {
            let _ = wv.close();
        }
    }
}

/// Sai da conta neste computador: apaga os dados guardados desse mensageiro (o QR code será pedido de novo).
#[tauri::command]
pub fn messenger_logout(app: AppHandle, service: String) -> Result<(), String> {
    let s = service_ref(&service)?;
    if let Some(wv) = app.get_webview(&label(s)) {
        wv.clear_all_browsing_data().map_err(|e| e.to_string())?;
        let _ = wv.close();
    }
    Ok(())
}

/// Signal não tem versão web: abre o Signal Desktop oficial (o app precisa estar instalado e vinculado ao celular).
#[tauri::command]
pub fn messenger_native(app: AppHandle, service: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = match service.as_str() {
        "signal" => "sgnl://",
        "whatsapp" => "whatsapp://",
        "telegram" => "tg://",
        _ => return Err("Mensageiro desconhecido.".into()),
    };
    app.opener().open_url(url, None::<&str>).map_err(|_| "O app não está instalado neste Mac.".to_string())
}

#[derive(Serialize)]
pub struct MessengerState {
    pub open: Vec<String>,
    pub active: String,
    pub visible: bool,
    pub url: Option<String>,
}

#[tauri::command]
pub fn messenger_state(app: AppHandle) -> MessengerState {
    let l = LAYOUT.lock();
    let (active, visible) = l.map(|l| (l.active.clone(), l.visible)).unwrap_or_default();
    let open = SERVICES.iter().filter(|s| app.get_webview(&label(s)).is_some()).map(|s| s.id.to_string()).collect();
    let url = SERVICES.iter().find(|s| s.id == active).and_then(|s| app.get_webview(&label(s))).and_then(|w| w.url().ok()).map(|u| format!("{}://{}{}", u.scheme(), u.host_str().unwrap_or(""), u.path()));
    MessengerState { open, active, visible, url }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dominios_e_links() {
        let wa = service("whatsapp").unwrap();
        let tg = service("telegram").unwrap();
        let u = |s: &str| Url::parse(s).unwrap();
        assert!(allowed(wa, &u("https://web.whatsapp.com/")));
        assert!(allowed(wa, &u("https://static.whatsapp.net/x.js")));
        assert!(!allowed(wa, &u("https://evilwhatsapp.com/")));
        assert!(!allowed(wa, &u("https://web.telegram.org/")), "um serviço não navega no outro");
        assert!(!allowed(tg, &u("http://web.telegram.org/")), "sem https");
        assert_eq!(chat_url(wa, "+55 (11) 98765-4321", None).unwrap().as_str(), "https://web.whatsapp.com/send?phone=5511987654321");
        assert_eq!(chat_url(wa, "+5511987654321", Some("Oi, tudo bem?")).unwrap().as_str(), "https://web.whatsapp.com/send?phone=5511987654321&text=Oi%2C+tudo+bem%3F");
        assert!(chat_url(tg, "+5511987654321", Some("x")).unwrap().as_str().contains("phone%3D5511987654321"));
        assert!(chat_url(wa, "abc", None).is_err());
        assert!(service("signal").is_err(), "Signal não tem versão web");
        assert_ne!(wa.store, tg.store);
    }

    #[test]
    fn nao_lidas_do_titulo() {
        assert_eq!(unread_from_title("(3) WhatsApp"), 3);
        assert_eq!(unread_from_title("WhatsApp"), 0);
        assert_eq!(unread_from_title("(12) Telegram Web"), 12);
        assert_eq!(unread_from_title("(x) Teste"), 0);
    }
}
