//! Cliente IMAP/SMTP leve: sincronização sob demanda e bloqueio de pixels rastreadores.
//! A senha de aplicativo fica no Cofre (segredo `mail_<email>`), nunca em texto puro.
#![cfg_attr(not(feature = "mail"), allow(dead_code))]

use crate::state::AppState;
use crate::vault;
use once_cell::sync::Lazy;
use regex::Regex;
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
pub struct Preset {
    pub id: &'static str,
    pub name: &'static str,
    pub imap_host: &'static str,
    pub imap_port: u16,
    pub smtp_host: &'static str,
    pub smtp_port: u16,
}

pub const PRESETS: &[Preset] = &[
    Preset { id: "gmail", name: "Gmail", imap_host: "imap.gmail.com", imap_port: 993, smtp_host: "smtp.gmail.com", smtp_port: 465 },
    Preset { id: "outlook", name: "Outlook", imap_host: "outlook.office365.com", imap_port: 993, smtp_host: "smtp.office365.com", smtp_port: 587 },
    Preset { id: "icloud", name: "iCloud", imap_host: "imap.mail.me.com", imap_port: 993, smtp_host: "smtp.mail.me.com", smtp_port: 587 },
    Preset { id: "yahoo", name: "Yahoo", imap_host: "imap.mail.yahoo.com", imap_port: 993, smtp_host: "smtp.mail.yahoo.com", smtp_port: 465 },
];

#[derive(Serialize)]
pub struct Header {
    pub uid: u32,
    pub from: String,
    pub subject: String,
    pub date: String,
}

#[derive(Serialize)]
pub struct Body {
    pub html: String,
    pub blocked_remote: usize,
}

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn preset(id: &str) -> Result<&'static Preset, String> {
    PRESETS.iter().find(|p| p.id == id).ok_or_else(|| "Provedor desconhecido".to_string())
}

static RE_ACTIVE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?is)<script.*?</script>|<iframe.*?</iframe>|<object.*?</object>|<embed[^>]*>|<link[^>]*>|\son\w+\s*=\s*(?:\x22[^\x22]*\x22|'[^']*')")
        .expect("regex válida")
});
static RE_IMG: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?is)<img\b[^>]*>").expect("regex válida"));

/// Remove conteúdo ativo e TODAS as imagens remotas (pixels de rastreio inclusos).
/// Imagens `data:`/`cid:` embutidas são preservadas. Retorna (html, qtd bloqueada).
pub fn sanitize_html(html: &str) -> (String, usize) {
    let stripped = RE_ACTIVE.replace_all(html, "");
    let mut blocked = 0usize;
    let out = RE_IMG.replace_all(&stripped, |c: &regex::Captures| {
        let tag = &c[0];
        let lower = tag.to_ascii_lowercase();
        let remote = lower.contains("src=\"http") || lower.contains("src='http") || lower.contains("src=http") || lower.contains("src=\"//");
        if remote {
            blocked += 1;
            "<span class=\"blocked-img\">[imagem remota bloqueada]</span>".to_string()
        } else {
            tag.to_string()
        }
    });
    (out.into_owned(), blocked)
}

/// CSP própria da mensagem (segunda barreira além do iframe sandbox e da CSP do app):
/// nada remoto carrega, nem por CSS (`url()`), `srcset`, `poster` ou fontes.
pub const MAIL_CSP: &str = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: cid:; style-src 'unsafe-inline'; font-src data:\">";

pub fn render_html(html: &str) -> (String, usize) {
    let (clean, blocked) = sanitize_html(html);
    (format!("{MAIL_CSP}{clean}"), blocked)
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

#[tauri::command]
pub fn mail_presets() -> &'static [Preset] {
    PRESETS
}

/// Salva a senha de aplicativo no Cofre (precisa estar desbloqueado).
#[tauri::command]
pub fn mail_save_credentials(state: State<'_, AppState>, email: String, password: String) -> Result<(), String> {
    vault::set_secret(&state, &format!("mail_{email}"), &password)
}

#[cfg(feature = "mail")]
mod imp {
    use super::*;
    use async_imap::Client;
    use futures::TryStreamExt;
    use lettre::message::Mailbox;
    use lettre::transport::smtp::authentication::Credentials;
    use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};

    async fn login(state: &AppState, email: &str, preset_id: &str) -> Result<async_imap::Session<async_native_tls::TlsStream<tokio::net::TcpStream>>, String> {
        let p = preset(preset_id)?;
        let pass = vault::get_secret(state, &format!("mail_{email}"))?
            .ok_or("Credenciais não encontradas no Cofre (desbloqueie e salve a senha de app)")?;
        let tcp = tokio::net::TcpStream::connect((p.imap_host, p.imap_port)).await.map_err(es)?;
        let tls = async_native_tls::TlsConnector::new().connect(p.imap_host, tcp).await.map_err(es)?;
        Client::new(tls).login(email, pass).await.map_err(|(e, _)| es(e))
    }

    pub async fn fetch_inbox(state: &AppState, email: &str, preset_id: &str, limit: u32) -> Result<Vec<Header>, String> {
        let mut session = login(state, email, preset_id).await?;
        let mbox = session.select("INBOX").await.map_err(es)?;
        if mbox.exists == 0 {
            let _ = session.logout().await;
            return Ok(vec![]);
        }
        let start = mbox.exists.saturating_sub(limit.saturating_sub(1)).max(1);
        let range = format!("{start}:{}", mbox.exists);
        let fetched: Vec<_> = session
            .fetch(range, "(UID ENVELOPE)")
            .await
            .map_err(es)?
            .try_collect()
            .await
            .map_err(es)?;
        let text = |b: &Option<std::borrow::Cow<'_, [u8]>>| b.as_ref().map(|v| String::from_utf8_lossy(v).to_string()).unwrap_or_default();
        let mut out: Vec<Header> = fetched
            .iter()
            .filter_map(|f| {
                let env = f.envelope()?;
                let from = env
                    .from
                    .as_ref()
                    .and_then(|v| v.first())
                    .map(|a| format!("{}@{}", text(&a.mailbox), text(&a.host)))
                    .unwrap_or_default();
                Some(Header { uid: f.uid.unwrap_or(0), from, subject: text(&env.subject), date: text(&env.date) })
            })
            .collect();
        let _ = session.logout().await;
        out.reverse(); // mais recentes primeiro
        Ok(out)
    }

    pub async fn read_message(state: &AppState, email: &str, preset_id: &str, uid: u32) -> Result<Body, String> {
        let mut session = login(state, email, preset_id).await?;
        session.select("INBOX").await.map_err(es)?;
        let fetched: Vec<_> = session
            .uid_fetch(uid.to_string(), "BODY.PEEK[]")
            .await
            .map_err(es)?
            .try_collect()
            .await
            .map_err(es)?;
        let _ = session.logout().await;
        let raw = fetched.iter().find_map(|f| f.body()).ok_or("Mensagem vazia")?;
        let parsed = mail_parser::MessageParser::default().parse(raw).ok_or("Falha ao interpretar a mensagem")?;
        if let Some(html) = parsed.body_html(0) {
            let (clean, blocked) = render_html(&html);
            return Ok(Body { html: clean, blocked_remote: blocked });
        }
        let text = parsed.body_text(0).map(|t| t.to_string()).unwrap_or_default();
        Ok(Body { html: format!("<pre>{}</pre>", escape(&text)), blocked_remote: 0 })
    }

    pub async fn send(state: &AppState, email: &str, preset_id: &str, to: &str, subject: &str, body: &str) -> Result<(), String> {
        let p = preset(preset_id)?;
        let pass = vault::get_secret(state, &format!("mail_{email}"))?.ok_or("Credenciais não encontradas no Cofre")?;
        let msg = Message::builder()
            .from(email.parse::<Mailbox>().map_err(es)?)
            .to(to.parse::<Mailbox>().map_err(es)?)
            .subject(subject)
            .body(body.to_string())
            .map_err(es)?;
        let relay = if p.smtp_port == 465 {
            AsyncSmtpTransport::<Tokio1Executor>::relay(p.smtp_host)
        } else {
            AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(p.smtp_host)
        }
        .map_err(es)?;
        relay.credentials(Credentials::new(email.to_string(), pass)).build().send(msg).await.map_err(es)?;
        Ok(())
    }
}

#[tauri::command]
pub async fn mail_inbox(state: State<'_, AppState>, email: String, preset: String, limit: Option<u32>) -> Result<Vec<Header>, String> {
    #[cfg(feature = "mail")]
    {
        imp::fetch_inbox(&state, &email, &preset, limit.unwrap_or(30).min(100)).await
    }
    #[cfg(not(feature = "mail"))]
    {
        let _ = (&state, email, preset, limit);
        Err("Compilado sem a feature `mail`.".into())
    }
}

#[tauri::command]
pub async fn mail_read(state: State<'_, AppState>, email: String, preset: String, uid: u32) -> Result<Body, String> {
    #[cfg(feature = "mail")]
    {
        imp::read_message(&state, &email, &preset, uid).await
    }
    #[cfg(not(feature = "mail"))]
    {
        let _ = (&state, email, preset, uid);
        Err("Compilado sem a feature `mail`.".into())
    }
}

#[tauri::command]
pub async fn mail_send(state: State<'_, AppState>, email: String, preset: String, to: String, subject: String, body: String) -> Result<(), String> {
    #[cfg(feature = "mail")]
    {
        imp::send(&state, &email, &preset, &to, &subject, &body).await
    }
    #[cfg(not(feature = "mail"))]
    {
        let _ = (&state, email, preset, to, subject, body);
        Err("Compilado sem a feature `mail`.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_remote_and_keeps_inline() {
        let html = r#"<p>oi</p><img src="https://t.example/p.gif" width="1" height="1"><img src="data:image/png;base64,AAAA"><script>x()</script>"#;
        let (out, n) = sanitize_html(html);
        assert_eq!(n, 1);
        assert!(!out.contains("t.example"));
        assert!(out.contains("data:image/png"));
        assert!(!out.contains("<script"));
    }

    #[test]
    fn rendered_mail_carries_restrictive_csp() {
        let (out, _) = render_html(r#"<div style="background:url(https://t.example/p.gif)">x</div>"#);
        assert!(out.starts_with(MAIL_CSP));
        assert!(MAIL_CSP.contains("default-src 'none'"));
        assert!(!MAIL_CSP.contains("https:") && !MAIL_CSP.contains("http:"));
    }
}
