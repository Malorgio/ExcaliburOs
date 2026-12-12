//! Cliente IMAP/SMTP leve: sincronização sob demanda e bloqueio de pixels rastreadores.
//! A senha de aplicativo fica no Cofre (segredo `mail_<email>`), nunca em texto puro.
#![cfg_attr(not(feature = "mail"), allow(dead_code))]

use crate::state::AppState;
use crate::bainha::comandos as segredos;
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
    pub attachments: Vec<AttachmentInfo>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct AttachmentInfo {
    pub index: usize,
    pub name: String,
    pub size: usize,
    pub mime: String,
}

/// Limite total de anexos ao enviar (a maioria dos provedores recusa acima de ~25 MB).
pub const MAX_ATTACH_TOTAL: usize = 25 * 1024 * 1024;

/// Tipo MIME pela extensão (o suficiente para o destinatário abrir; o resto vai como octet-stream).
pub fn mime_for(name: &str) -> &'static str {
    match name.rsplit('.').next().map(str::to_ascii_lowercase).as_deref() {
        Some("pdf") => "application/pdf",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("txt" | "md") => "text/plain; charset=utf-8",
        Some("csv") => "text/csv; charset=utf-8",
        Some("html" | "htm") => "text/html; charset=utf-8",
        Some("zip") => "application/zip",
        Some("json") => "application/json",
        Some("doc") => "application/msword",
        Some("docx") => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        Some("xlsx") => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        _ => "application/octet-stream",
    }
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

/// Senha de app como o servidor espera: Google e Apple mostram em blocos ("abcd efgh ijkl mnop"), que são só para ler.
pub fn limpar_senha(preset: &str, senha: &str) -> String {
    let s = senha.trim();
    let so_letras: String = s.chars().filter(|c| !c.is_whitespace()).collect();
    if preset == "gmail" && so_letras.len() == 16 && so_letras.chars().all(|c| c.is_ascii_alphabetic()) { so_letras } else { s.to_string() }
}

/// O erro do provedor numa frase que diz o que fazer.
pub fn explicar(preset: &str, e: &str) -> String {
    let l = e.to_lowercase();
    let tem = |v: &[&str]| v.iter().any(|x| l.contains(x));
    if tem(&["cofre bloqueado"]) {
        return "Cofre bloqueado".into();
    }
    if tem(&["authenticationfailed", "invalid credentials", "application-specific password", "authentication failed", "login failed", "username and password not accepted", "web login required"]) {
        return match preset {
            "gmail" => "O Gmail recusou a senha. Ele só aceita uma senha de app (16 letras), não a senha da sua conta Google.",
            "icloud" => "O iCloud recusou a senha. Ele só aceita uma senha específica de app, criada em account.apple.com.",
            _ => "O provedor recusou a senha. Use uma senha de app, não a senha da sua conta.",
        }
        .into();
    }
    if tem(&["basic authentication is disabled", "logindisabled"]) {
        return "Esse provedor não aceita mais entrar com senha em apps de e-mail.".into();
    }
    if tem(&["not enabled for imap", "imap access is disabled", "imap is disabled"]) {
        return "O acesso IMAP está desligado nessa conta. Ligue-o nas configurações do seu e-mail.".into();
    }
    if tem(&["too many", "rate limit", "overquota", "throttl"]) {
        return "O provedor bloqueou por excesso de tentativas. Espere alguns minutos e tente de novo.".into();
    }
    if tem(&["dns", "lookup", "nodename", "unreachable", "timed out", "timeout", "refused", "connection lost", "reset by peer", "network is down"]) {
        return "Não consegui falar com o servidor de e-mail. Confira a internet e tente de novo.".into();
    }
    e.to_string()
}

/// Testa a conta no provedor e só então guarda a senha de app no Cofre: conta errada não fica salva.
#[tauri::command]
pub async fn mail_conectar(state: State<'_, AppState>, email: String, preset: String, password: String) -> Result<(), String> {
    #[cfg(feature = "mail")]
    {
        let email = email.trim().to_string();
        if !email.contains('@') || email.contains(['"', '\\', '\r', '\n', ' ']) {
            return Err("Confira o endereço de e-mail.".into());
        }
        let nome = format!("mail_{email}");
        segredos::segredo(&state, &nome)?; // "Cofre bloqueado" antes de ir à rede
        let senha = limpar_senha(&preset, &password);
        if senha.is_empty() {
            return Err("Digite a senha de app.".into());
        }
        let mut s = tokio::time::timeout(std::time::Duration::from_secs(25), imp::entrar(&email, &preset, &senha)).await.map_err(|_| explicar(&preset, "timeout"))??;
        let _ = s.logout().await;
        segredos::definir_segredo(&state, &nome, &senha)
    }
    #[cfg(not(feature = "mail"))]
    {
        let _ = (state, email, preset, password);
        Err(OFF.into())
    }
}

/// Abre no navegador do sistema (onde a pessoa já está conectada) a página do provedor que cria a senha de app.
#[tauri::command]
pub fn mail_abrir_senha_de_app(app: tauri::AppHandle, preset: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = match preset.as_str() {
        "gmail" => "https://myaccount.google.com/apppasswords",
        "icloud" => "https://account.apple.com/account/manage",
        "yahoo" => "https://login.yahoo.com/myaccount/security/app-password",
        _ => return Err("Provedor desconhecido".into()),
    };
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Sair da conta: a senha de app sai do Cofre.
#[tauri::command]
pub fn mail_esquecer(state: State<'_, AppState>, email: String) -> Result<(), String> {
    segredos::definir_segredo(&state, &format!("mail_{email}"), "")
}


// ------------------------------------------------------------------ pastas, cabeçalhos e rascunhos (puro, testável)

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Folder {
    /// Nome bruto no servidor (usar nos comandos).
    pub name: String,
    /// Nome para a interface, em pt-BR.
    pub label: String,
    /// "inbox" | "drafts" | "sent" | "archive" | "junk" | "trash" | "all" | ""
    pub role: String,
}

#[derive(Serialize)]
pub struct Draft {
    pub to: String,
    pub subject: String,
    pub body: String,
}

/// Nomes de pasta IMAP usam UTF-7 modificado (RFC 3501 5.1.3): "Lixo Eletr&APQ-nico" -> "Lixo Eletrônico".
pub fn decode_mutf7(s: &str) -> String {
    use base64::Engine;
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let after = &rest[i + 1..];
        let Some(j) = after.find('-') else { out.push_str(&rest[i..]); return out };
        let chunk = &after[..j];
        if chunk.is_empty() {
            out.push('&');
        } else {
            let b64 = chunk.replace(',', "/");
            let bytes = base64::engine::general_purpose::STANDARD_NO_PAD.decode(b64.trim_end_matches('=')).unwrap_or_default();
            let units: Vec<u16> = bytes.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
            out.push_str(&String::from_utf16_lossy(&units));
        }
        rest = &after[j + 1..];
    }
    out.push_str(rest);
    out
}

/// Decodifica "encoded-words" (RFC 2047) de cabeçalhos: =?UTF-8?B?...?= e =?ISO-8859-1?Q?...?=.
pub fn decode_rfc2047(s: &str) -> String {
    use base64::Engine;
    static WORD: Lazy<Regex> = Lazy::new(|| Regex::new(r"=\?([^?]+)\?([BbQq])\?([^?]*)\?=").expect("regex válida"));
    // espaços entre duas encoded-words adjacentes são ignorados (RFC 2047 §6.2)
    static GAP: Lazy<Regex> = Lazy::new(|| Regex::new(r"\?=\s+=\?").expect("regex válida"));
    let joined = GAP.replace_all(s, "?==?");
    WORD.replace_all(&joined, |c: &regex::Captures| {
        let charset = c[1].to_ascii_lowercase();
        let bytes: Vec<u8> = if c[2].eq_ignore_ascii_case("b") {
            base64::engine::general_purpose::STANDARD.decode(&c[3]).unwrap_or_default()
        } else {
            let q = c[3].replace('_', " ");
            let qb = q.as_bytes();
            let mut v = Vec::with_capacity(qb.len());
            let mut i = 0;
            while i < qb.len() {
                if qb[i] == b'=' && i + 2 < qb.len() {
                    let hex = std::str::from_utf8(&qb[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok());
                    if let Some(b) = hex { v.push(b); i += 3; continue; }
                }
                v.push(qb[i]);
                i += 1;
            }
            v
        };
        if charset.contains("utf-8") || charset.contains("utf8") {
            String::from_utf8_lossy(&bytes).into_owned()
        } else {
            // iso-8859-1 / windows-1252 / ascii: cada byte é um ponto de código Latin-1
            bytes.iter().map(|&b| b as char).collect()
        }
    })
    .into_owned()
}

/// Papel da pasta pelos atributos SPECIAL-USE (RFC 6154) ou, na falta deles, pelo nome.
pub fn folder_role(attrs: &[&str], name: &str) -> &'static str {
    let has = |a: &str| attrs.iter().any(|x| x.eq_ignore_ascii_case(a));
    if name.eq_ignore_ascii_case("INBOX") { return "inbox"; }
    for (attr, role) in [("\\Drafts", "drafts"), ("\\Sent", "sent"), ("\\Trash", "trash"), ("\\Junk", "junk"), ("\\Archive", "archive"), ("\\All", "all")] {
        if has(attr) { return role; }
    }
    let leaf = decode_mutf7(name).rsplit(['/', '.']).next().unwrap_or("").to_lowercase();
    match leaf.as_str() {
        "drafts" | "rascunhos" => "drafts",
        "sent" | "sent items" | "sent mail" | "enviados" | "itens enviados" | "mensagens enviadas" => "sent",
        "trash" | "deleted items" | "lixeira" | "itens excluídos" => "trash",
        "junk" | "spam" | "lixo eletrônico" | "junk e-mail" => "junk",
        "archive" | "arquivo" | "arquivados" => "archive",
        _ => "",
    }
}

pub fn folder_label(role: &str, name: &str) -> String {
    match role {
        "inbox" => "Caixa de entrada".into(),
        "drafts" => "Rascunhos".into(),
        "sent" => "Enviados".into(),
        "trash" => "Lixeira".into(),
        "junk" => "Spam".into(),
        "archive" => "Arquivados".into(),
        "all" => "Todos os e-mails".into(),
        _ => decode_mutf7(name),
    }
}

/// Ordem fixa das pastas especiais; as demais em ordem alfabética.
pub fn sort_folders(v: &mut [Folder]) {
    let rank = |r: &str| ["inbox", "drafts", "sent", "archive", "all", "junk", "trash"].iter().position(|x| *x == r).unwrap_or(99);
    v.sort_by(|a, b| rank(&a.role).cmp(&rank(&b.role)).then_with(|| a.label.to_lowercase().cmp(&b.label.to_lowercase())));
}

/// Nome de pasta vindo da UI: sem quebra de linha, aspas ou barra invertida (vai entre aspas no comando IMAP).
pub fn valid_folder(name: &str) -> Result<&str, String> {
    if name.is_empty() || name.len() > 200 || name.chars().any(|c| c.is_control() || c == '"' || c == '\\') {
        return Err("Nome de pasta inválido.".into());
    }
    Ok(name)
}

fn encode_word(s: &str) -> String {
    use base64::Engine;
    if s.is_ascii() { s.to_string() } else { format!("=?UTF-8?B?{}?=", base64::engine::general_purpose::STANDARD.encode(s)) }
}

/// Data RFC 2822 em UTC a partir de segundos Unix (sem dependência de chrono).
pub fn rfc2822(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    // civil_from_days (Howard Hinnant)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    let wd = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"][days.rem_euclid(7) as usize];
    let mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][(m - 1) as usize];
    format!("{wd}, {d:02} {mon} {y} {:02}:{:02}:{:02} +0000", rem / 3600, rem % 3600 / 60, rem % 60)
}

/// Monta um rascunho RFC 5322 em texto simples (UTF-8, corpo em base64). Destinatário pode ficar vazio.
pub fn build_draft(from: &str, to: &str, subject: &str, body: &str, date_secs: u64) -> Result<Vec<u8>, String> {
    use base64::Engine;
    for h in [from, to, subject] {
        if h.contains('\r') || h.contains('\n') {
            return Err("Cabeçalho com quebra de linha.".into());
        }
    }
    let mut m = format!("From: {from}\r\n");
    if !to.trim().is_empty() {
        m.push_str(&format!("To: {}\r\n", to.trim()));
    }
    m.push_str(&format!("Subject: {}\r\nDate: {}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\nX-Excalibur-Draft: 1\r\n\r\n", encode_word(subject), rfc2822(date_secs)));
    let b64 = base64::engine::general_purpose::STANDARD.encode(body);
    for chunk in b64.as_bytes().chunks(76) {
        m.push_str(std::str::from_utf8(chunk).map_err(|e| e.to_string())?);
        m.push_str("\r\n");
    }
    Ok(m.into_bytes())
}

#[cfg(feature = "mail")]
/// Lê de volta um rascunho (qualquer cliente) para o compositor.
pub fn parse_draft(raw: &[u8]) -> Result<Draft, String> {
    let p = mail_parser::MessageParser::default().parse(raw).ok_or("Falha ao interpretar o rascunho")?;
    let to = p.to().and_then(|a| a.first()).and_then(|a| a.address()).unwrap_or_default().to_string();
    Ok(Draft { to, subject: p.subject().unwrap_or_default().to_string(), body: p.body_text(0).map(|t| t.to_string()).unwrap_or_default() })
}

/// Lista os anexos de uma mensagem já interpretada.
#[cfg(feature = "mail")]
pub fn attachments_of(p: &mail_parser::Message) -> Vec<AttachmentInfo> {
    use mail_parser::MimeHeaders;
    p.attachments()
        .enumerate()
        .map(|(index, a)| AttachmentInfo {
            index,
            name: a.attachment_name().map(String::from).unwrap_or_else(|| format!("anexo-{}", index + 1)),
            size: a.contents().len(),
            mime: a.content_type().map(|c| match c.subtype() { Some(s) => format!("{}/{}", c.ctype(), s), None => c.ctype().to_string() }).unwrap_or_default(),
        })
        .collect()
}

/// Bytes e nome do anexo `index` da mensagem bruta.
#[cfg(feature = "mail")]
pub fn attachment_bytes(raw: &[u8], index: usize) -> Result<(String, Vec<u8>), String> {
    use mail_parser::MimeHeaders;
    let p = mail_parser::MessageParser::default().parse(raw).ok_or("Falha ao interpretar a mensagem")?;
    let a = p.attachment(index as u32 as usize).ok_or("Anexo não encontrado")?;
    let name = a.attachment_name().map(String::from).unwrap_or_else(|| format!("anexo-{}", index + 1));
    Ok((name, a.contents().to_vec()))
}

/// Remetente com o nome da Conta: "Felipe Teste <felipe@ex.com>" (o lettre cuida das aspas e da codificação).
#[cfg(feature = "mail")]
pub fn from_header(name: Option<&str>, email: &str) -> Result<String, String> {
    use lettre::message::Mailbox;
    let addr = email.parse().map_err(es)?;
    let name = name.map(|n| n.trim().chars().filter(|c| !c.is_control()).collect::<String>()).filter(|n| !n.is_empty());
    Ok(Mailbox::new(name, addr).to_string())
}

/// Monta a mensagem de envio (texto simples + anexos). Testável sem rede.
#[cfg(feature = "mail")]
pub fn build_message(from: &str, to: &str, subject: &str, body: &str, attachments: Vec<(String, Vec<u8>)>) -> Result<lettre::Message, String> {
    use lettre::message::{header::ContentType, Attachment, Mailbox, MultiPart, SinglePart};
    let b = lettre::Message::builder()
        .from(from.parse::<Mailbox>().map_err(es)?)
        .to(to.parse::<Mailbox>().map_err(es)?)
        .subject(subject);
    if attachments.is_empty() {
        return b.header(ContentType::TEXT_PLAIN).body(body.to_string()).map_err(es);
    }
    let total: usize = attachments.iter().map(|(_, d)| d.len()).sum();
    if total > MAX_ATTACH_TOTAL {
        return Err(format!("Anexos somam {} MB; o limite é 25 MB.", total / (1024 * 1024)));
    }
    let mut mp = MultiPart::mixed().singlepart(SinglePart::plain(body.to_string()));
    for (name, data) in attachments {
        let ct = ContentType::parse(mime_for(&name)).map_err(es)?;
        mp = mp.singlepart(Attachment::new(name).body(data, ct));
    }
    b.multipart(mp).map_err(es)
}

#[cfg(feature = "mail")]
mod imp {
    use super::*;
    use async_imap::{Client, Session};
    use futures::TryStreamExt;
    use lettre::transport::smtp::authentication::Credentials;
    use lettre::{AsyncSmtpTransport, AsyncTransport, Tokio1Executor};
    use tokio::io::{AsyncRead, AsyncWrite};

    /// Qualquer conexão (TLS em produção, TCP puro no servidor falso dos testes).
    pub trait Conn: AsyncRead + AsyncWrite + Unpin + std::fmt::Debug + Send {}
    impl<T: AsyncRead + AsyncWrite + Unpin + std::fmt::Debug + Send> Conn for T {}

    type Tls = async_native_tls::TlsStream<tokio::net::TcpStream>;

    async fn login(state: &AppState, email: &str, preset_id: &str) -> Result<Session<Tls>, String> {
        let pass = segredos::segredo(state, &format!("mail_{email}"))?.ok_or("A senha desta conta não está no Cofre. Saia da conta e conecte de novo.")?;
        tokio::time::timeout(std::time::Duration::from_secs(25), entrar(email, preset_id, &pass)).await.map_err(|_| explicar(preset_id, "timeout"))?
    }

    /// Conexão e login no provedor, com o erro já explicado.
    pub async fn entrar(email: &str, preset_id: &str, pass: &str) -> Result<Session<Tls>, String> {
        let p = preset(preset_id)?;
        let erro = |e: String| explicar(preset_id, &e);
        let tcp = tokio::net::TcpStream::connect((p.imap_host, p.imap_port)).await.map_err(|e| erro(e.to_string()))?;
        let tls = async_native_tls::TlsConnector::new().connect(p.imap_host, tcp).await.map_err(|e| erro(e.to_string()))?;
        Client::new(tls).login(email, pass).await.map_err(|(e, _)| erro(e.to_string()))
    }

    pub async fn folders<T: Conn>(s: &mut Session<T>) -> Result<Vec<Folder>, String> {
        let names: Vec<_> = s.list(Some(""), Some("*")).await.map_err(es)?.try_collect().await.map_err(es)?;
        let mut v: Vec<Folder> = names
            .iter()
            .filter(|n| !n.attributes().iter().any(|a| matches!(a, async_imap::types::NameAttribute::NoSelect)))
            .map(|n| {
                let attrs: Vec<String> = n.attributes().iter().map(|a| match a {
                    async_imap::types::NameAttribute::Drafts => "\\Drafts".into(),
                    async_imap::types::NameAttribute::Sent => "\\Sent".into(),
                    async_imap::types::NameAttribute::Trash => "\\Trash".into(),
                    async_imap::types::NameAttribute::Junk => "\\Junk".into(),
                    async_imap::types::NameAttribute::Archive => "\\Archive".into(),
                    async_imap::types::NameAttribute::All => "\\All".into(),
                    async_imap::types::NameAttribute::Extension(x) => x.to_string(),
                    _ => String::new(),
                }).collect();
                let refs: Vec<&str> = attrs.iter().map(String::as_str).collect();
                let role = folder_role(&refs, n.name());
                Folder { name: n.name().to_string(), label: folder_label(role, n.name()), role: role.into() }
            })
            .collect();
        sort_folders(&mut v);
        Ok(v)
    }

    pub async fn headers<T: Conn>(s: &mut Session<T>, folder: &str, limit: u32) -> Result<Vec<Header>, String> {
        let mbox = s.select(valid_folder(folder)?).await.map_err(es)?;
        if mbox.exists == 0 {
            return Ok(vec![]);
        }
        let start = mbox.exists.saturating_sub(limit.saturating_sub(1)).max(1);
        let fetched: Vec<_> = s.fetch(format!("{start}:{}", mbox.exists), "(UID ENVELOPE)").await.map_err(es)?.try_collect().await.map_err(es)?;
        let text = |b: &Option<std::borrow::Cow<'_, [u8]>>| b.as_ref().map(|v| decode_rfc2047(&String::from_utf8_lossy(v))).unwrap_or_default();
        let mut out: Vec<Header> = fetched
            .iter()
            .filter_map(|f| {
                let env = f.envelope()?;
                let from = env.from.as_ref().and_then(|v| v.first()).map(|a| {
                    let name = text(&a.name);
                    let addr = format!("{}@{}", text(&a.mailbox), text(&a.host));
                    if name.is_empty() { addr } else { format!("{name} <{addr}>") }
                }).unwrap_or_default();
                Some(Header { uid: f.uid.unwrap_or(0), from, subject: text(&env.subject), date: text(&env.date) })
            })
            .collect();
        out.reverse(); // mais recentes primeiro
        Ok(out)
    }

    pub async fn raw<T: Conn>(s: &mut Session<T>, folder: &str, uid: u32) -> Result<Vec<u8>, String> {
        s.select(valid_folder(folder)?).await.map_err(es)?;
        let fetched: Vec<_> = s.uid_fetch(uid.to_string(), "BODY.PEEK[]").await.map_err(es)?.try_collect().await.map_err(es)?;
        fetched.iter().find_map(|f| f.body().map(<[u8]>::to_vec)).ok_or_else(|| "Mensagem não encontrada".to_string())
    }

    pub fn render(raw: &[u8]) -> Result<Body, String> {
        let parsed = mail_parser::MessageParser::default().parse(raw).ok_or("Falha ao interpretar a mensagem")?;
        let attachments = attachments_of(&parsed);
        if let Some(html) = parsed.body_html(0) {
            let (clean, blocked) = render_html(&html);
            return Ok(Body { html: clean, blocked_remote: blocked, attachments });
        }
        let text = parsed.body_text(0).map(|t| t.to_string()).unwrap_or_default();
        Ok(Body { html: format!("{MAIL_CSP}<pre style=\"white-space:pre-wrap\">{}</pre>", escape(&text)), blocked_remote: 0, attachments })
    }

    async fn drafts_folder<T: Conn>(s: &mut Session<T>) -> Result<String, String> {
        folders(s).await?.into_iter().find(|f| f.role == "drafts").map(|f| f.name).ok_or_else(|| "O provedor não informou uma pasta de Rascunhos.".to_string())
    }

    /// Apaga de vez uma mensagem (usado só para substituir rascunhos). UID EXPUNGE quando o servidor suporta.
    pub async fn delete_uid<T: Conn>(s: &mut Session<T>, folder: &str, uid: u32) -> Result<(), String> {
        s.select(valid_folder(folder)?).await.map_err(es)?;
        let _: Vec<_> = s.uid_store(uid.to_string(), "+FLAGS.SILENT (\\Deleted)").await.map_err(es)?.try_collect().await.map_err(es)?;
        let via_uid = match s.uid_expunge(uid.to_string()).await {
            Ok(st) => { let _: Vec<_> = st.try_collect().await.map_err(es)?; true }
            Err(_) => false, // servidor sem UIDPLUS
        };
        if !via_uid {
            let _: Vec<_> = s.expunge().await.map_err(es)?.try_collect().await.map_err(es)?;
        }
        Ok(())
    }

    /// Grava o rascunho na pasta de Rascunhos do provedor; se `replace` vier, remove a versão anterior.
    pub async fn save_draft<T: Conn>(s: &mut Session<T>, from: &str, to: &str, subject: &str, body: &str, replace: Option<u32>) -> Result<(), String> {
        let folder = drafts_folder(s).await?;
        let msg = build_draft(from, to, subject, body, crate::state::now_secs())?;
        s.append(&folder, Some("(\\Draft \\Seen)"), None, &msg).await.map_err(es)?;
        if let Some(uid) = replace {
            delete_uid(s, &folder, uid).await?;
        }
        Ok(())
    }

    pub async fn discard_draft<T: Conn>(s: &mut Session<T>, uid: u32) -> Result<(), String> {
        let folder = drafts_folder(s).await?;
        delete_uid(s, &folder, uid).await
    }

    // ---- usado pelos comandos: abre a sessão, executa e faz logout
    pub async fn session(state: &AppState, email: &str, preset_id: &str) -> Result<Session<Tls>, String> {
        login(state, email, preset_id).await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn send(state: &AppState, email: &str, from_name: Option<&str>, preset_id: &str, to: &str, subject: &str, body: &str, attachments: Vec<(String, Vec<u8>)>) -> Result<(), String> {
        let p = preset(preset_id)?;
        let pass = segredos::segredo(state, &format!("mail_{email}"))?.ok_or("Credenciais não encontradas no Cofre")?;
        let msg = build_message(&from_header(from_name, email)?, to, subject, body, attachments)?;
        let relay = if p.smtp_port == 465 {
            AsyncSmtpTransport::<Tokio1Executor>::relay(p.smtp_host)
        } else {
            AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(p.smtp_host)
        }
        .map_err(es)?;
        relay.credentials(Credentials::new(email.to_string(), pass)).build().send(msg).await.map_err(|e| explicar(preset_id, &e.to_string()))?;
        Ok(())
    }
}

#[cfg(not(feature = "mail"))]
const OFF: &str = "O Courier não vem na versão leve do Excalibur.";

/// Abre a sessão IMAP, roda `$op` com `s` e faz logout mesmo se `$op` falhar.
#[cfg(feature = "mail")]
macro_rules! imap {
    ($state:expr, $email:expr, $preset:expr, |$s:ident| $op:expr) => {{
        let mut $s = imp::session($state, $email, $preset).await?;
        let out = $op;
        let _ = $s.logout().await;
        out
    }};
}

/// Pastas da conta (papéis especiais identificados e nomes em pt-BR).
#[tauri::command]
pub async fn mail_folders(state: State<'_, AppState>, email: String, preset: String) -> Result<Vec<Folder>, String> {
    #[cfg(feature = "mail")]
    return imap!(&state, &email, &preset, |s| imp::folders(&mut s).await);
    #[cfg(not(feature = "mail"))]
    { let _ = (state, email, preset); Err(OFF.into()) }
}

#[tauri::command]
pub async fn mail_list(state: State<'_, AppState>, email: String, preset: String, folder: String, limit: Option<u32>) -> Result<Vec<Header>, String> {
    #[cfg(feature = "mail")]
    return imap!(&state, &email, &preset, |s| imp::headers(&mut s, &folder, limit.unwrap_or(30).min(100)).await);
    #[cfg(not(feature = "mail"))]
    { let _ = (state, email, preset, folder, limit); Err(OFF.into()) }
}

#[tauri::command]
pub async fn mail_read(state: State<'_, AppState>, email: String, preset: String, folder: String, uid: u32) -> Result<Body, String> {
    #[cfg(feature = "mail")]
    {
        let raw = imap!(&state, &email, &preset, |s| imp::raw(&mut s, &folder, uid).await)?;
        imp::render(&raw)
    }
    #[cfg(not(feature = "mail"))]
    { let _ = (state, email, preset, folder, uid); Err(OFF.into()) }
}

/// Abre um rascunho no compositor.
#[tauri::command]
pub async fn mail_draft_open(state: State<'_, AppState>, email: String, preset: String, folder: String, uid: u32) -> Result<Draft, String> {
    #[cfg(feature = "mail")]
    {
        let raw = imap!(&state, &email, &preset, |s| imp::raw(&mut s, &folder, uid).await)?;
        parse_draft(&raw)
    }
    #[cfg(not(feature = "mail"))]
    { let _ = (state, email, preset, folder, uid); Err(OFF.into()) }
}

/// Salva na pasta de Rascunhos do provedor; `replaceUid` substitui a versão anterior.
#[tauri::command]
pub async fn mail_draft_save(state: State<'_, AppState>, email: String, preset: String, to: String, subject: String, body: String, replace_uid: Option<u32>) -> Result<(), String> {
    #[cfg(feature = "mail")]
    return imap!(&state, &email, &preset, |s| imp::save_draft(&mut s, &email, &to, &subject, &body, replace_uid).await);
    #[cfg(not(feature = "mail"))]
    { let _ = (state, email, preset, to, subject, body, replace_uid); Err(OFF.into()) }
}

#[tauri::command]
pub async fn mail_draft_discard(state: State<'_, AppState>, email: String, preset: String, uid: u32) -> Result<(), String> {
    #[cfg(feature = "mail")]
    return imap!(&state, &email, &preset, |s| imp::discard_draft(&mut s, uid).await);
    #[cfg(not(feature = "mail"))]
    { let _ = (state, email, preset, uid); Err(OFF.into()) }
}

/// Salva o anexo `index` em ~/Downloads/Excalibur (nome seguro, sem sobrescrever). Devolve o caminho.
#[tauri::command]
pub async fn mail_attachment_save(state: State<'_, AppState>, email: String, preset: String, folder: String, uid: u32, index: usize) -> Result<String, String> {
    #[cfg(feature = "mail")]
    {
        let raw = imap!(&state, &email, &preset, |s| imp::raw(&mut s, &folder, uid).await)?;
        let (name, bytes) = attachment_bytes(&raw, index)?;
        crate::downloads::save_bytes(&name, &bytes).map(|p| p.to_string_lossy().into_owned())
    }
    #[cfg(not(feature = "mail"))]
    { let _ = (state, email, preset, folder, uid, index); Err(OFF.into()) }
}

/// Lê os arquivos a anexar (mesma barreira do Acervo) e confere o limite total.
#[cfg(feature = "mail")]
fn read_attachments(paths: &[String]) -> Result<Vec<(String, Vec<u8>)>, String> {
    let mut out = Vec::new();
    let mut total = 0usize;
    for p in paths {
        let path = crate::files::scoped(p)?;
        let meta = std::fs::metadata(&path).map_err(es)?;
        if !meta.is_file() {
            return Err(format!("Não é um arquivo: {p}"));
        }
        total += meta.len() as usize;
        if total > MAX_ATTACH_TOTAL {
            return Err("Os anexos passam de 25 MB.".into());
        }
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "anexo".into());
        out.push((name, std::fs::read(&path).map_err(es)?));
    }
    Ok(out)
}

/// Envia; se a mensagem veio de um rascunho (`draftUid`), o rascunho é removido depois do envio.
#[allow(clippy::too_many_arguments)] // cada campo do JS chega como argumento do comando
#[tauri::command]
pub async fn mail_send(state: State<'_, AppState>, email: String, preset: String, to: String, subject: String, body: String, draft_uid: Option<u32>, attachments: Option<Vec<String>>, from_name: Option<String>) -> Result<(), String> {
    #[cfg(feature = "mail")]
    {
        let files = read_attachments(attachments.as_deref().unwrap_or_default())?;
        imp::send(&state, &email, from_name.as_deref(), &preset, &to, &subject, &body, files).await?;
        if let Some(uid) = draft_uid {
            // o envio já aconteceu: falha ao limpar o rascunho não vira erro de envio
            let _: Result<(), String> = async { imap!(&state, &email, &preset, |s| imp::discard_draft(&mut s, uid).await) }.await;
        }
        Ok(())
    }
    #[cfg(not(feature = "mail"))]
    { let _ = (state, email, preset, to, subject, body, draft_uid, attachments, from_name); Err(OFF.into()) }
}

#[cfg(test)]
mod tests {
    #[cfg(feature = "mail")]
    #[test]
    fn senha_de_app_e_erros_claros() {
        assert_eq!(super::limpar_senha("gmail", " abcd efgh ijkl mnop "), "abcdefghijklmnop");
        assert_eq!(super::limpar_senha("gmail", "minha senha 1"), "minha senha 1");
        assert_eq!(super::limpar_senha("icloud", "abcd-efgh-ijkl-mnop"), "abcd-efgh-ijkl-mnop");
        let e = super::explicar("gmail", "no response: code: None, info: Some(\"[AUTHENTICATIONFAILED] Invalid credentials (Failure)\")");
        assert!(e.contains("senha de app"), "{e}");
        assert!(super::explicar("gmail", "[ALERT] Application-specific password required: https://support.google.com/accounts/answer/185833 (Failure)").contains("senha de app"));
        assert!(super::explicar("x", "failed to lookup address information: nodename nor servname provided").contains("internet"));
        assert_eq!(super::explicar("x", "Cofre bloqueado"), "Cofre bloqueado");
        assert_eq!(super::explicar("x", "algo novo"), "algo novo");
    }

    /// Servidores de verdade com uma conta que não existe: a conexão chega e o erro vem explicado.
    /// `cargo test provedores_reais -- --ignored --nocapture`
    #[cfg(feature = "mail")]
    #[tokio::test]
    #[ignore]
    async fn provedores_reais() {
        for p in super::PRESETS {
            let Err(e) = super::imp::entrar("conta-inexistente-teste@example.com", p.id, "senhafalsa").await else { panic!("entrou?!") };
            println!("{}: {e}", p.name);
            assert!(e.contains("recusou a senha"), "{}: {e}", p.name);
        }
    }

    #[test]
    fn remetente_com_nome_da_conta() {
        assert_eq!(super::from_header(Some("Felipe Teste"), "f@ex.com").unwrap(), "Felipe Teste <f@ex.com>");
        assert_eq!(super::from_header(None, "f@ex.com").unwrap(), "f@ex.com");
        assert_eq!(super::from_header(Some("  "), "f@ex.com").unwrap(), "f@ex.com");
        assert!(super::from_header(Some("Ana, Silva"), "f@ex.com").unwrap().starts_with('"'));
        assert!(super::from_header(None, "não é email").is_err());
    }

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

    #[test]
    fn decodes_imap_folder_names() {
        assert_eq!(decode_mutf7("Lixo Eletr&APQ-nico"), "Lixo Eletrônico");
        assert_eq!(decode_mutf7("[Gmail]/Itens enviados"), "[Gmail]/Itens enviados");
        assert_eq!(decode_mutf7("A&-B"), "A&B");
        assert_eq!(decode_mutf7("&ZeVnLIqe-"), "日本語");
    }

    #[test]
    fn decodes_encoded_words() {
        assert_eq!(decode_rfc2047("=?UTF-8?B?UmV1bmnDo28=?="), "Reunião");
        assert_eq!(decode_rfc2047("=?ISO-8859-1?Q?Promo=E7=E3o_de_ver=E3o?="), "Promoção de verão");
        assert_eq!(decode_rfc2047("=?utf-8?q?Ol=C3=A1?= =?utf-8?q?_mundo?="), "Olá mundo");
        assert_eq!(decode_rfc2047("Sem codificação"), "Sem codificação");
    }

    #[test]
    fn folder_roles_and_order() {
        assert_eq!(folder_role(&["\\HasNoChildren", "\\Drafts"], "[Gmail]/Rascunhos"), "drafts");
        assert_eq!(folder_role(&[], "INBOX"), "inbox");
        assert_eq!(folder_role(&[], "Sent Items"), "sent");
        assert_eq!(folder_role(&[], "Lixo Eletr&APQ-nico"), "junk");
        assert_eq!(folder_role(&[], "Projetos"), "");
        let f = |n: &str, r: &str| Folder { name: n.into(), label: folder_label(r, n), role: r.into() };
        let mut v = vec![f("Trash", "trash"), f("Zeta", ""), f("INBOX", "inbox"), f("Alfa", ""), f("Drafts", "drafts")];
        sort_folders(&mut v);
        let labels: Vec<_> = v.iter().map(|x| x.label.as_str()).collect();
        assert_eq!(labels, ["Caixa de entrada", "Rascunhos", "Lixeira", "Alfa", "Zeta"]);
    }

    #[test]
    fn folder_names_from_ui_are_validated() {
        assert!(valid_folder("INBOX").is_ok());
        assert!(valid_folder("a\" DELETE \"b").is_err());
        assert!(valid_folder("x\r\nA1 LOGOUT").is_err());
        assert!(valid_folder("").is_err());
    }

    #[test]
    fn rfc2822_dates() {
        assert_eq!(rfc2822(0), "Thu, 01 Jan 1970 00:00:00 +0000");
        assert_eq!(rfc2822(1_795_960_000), "Sun, 29 Nov 2026 13:46:40 +0000");
    }


    #[test]
    fn mime_by_extension() {
        assert_eq!(mime_for("Relatório.PDF"), "application/pdf");
        assert_eq!(mime_for("foto.jpeg"), "image/jpeg");
        assert_eq!(mime_for("sem-extensao"), "application/octet-stream");
    }

    #[cfg(feature = "mail")]
    #[test]
    fn attachments_roundtrip_send_then_read() {
        let pdf = b"%PDF-1.4 conteudo".to_vec();
        let bin: Vec<u8> = (0..=255u8).cycle().take(5000).collect();
        let msg = build_message("eu@ex.com", "ana@ex.com", "Relatório", "Segue em anexo.", vec![("Relatório anual.pdf".into(), pdf.clone()), ("dados.bin".into(), bin.clone())]).unwrap();
        let raw = msg.formatted();
        let parsed = mail_parser::MessageParser::default().parse(&raw).unwrap();
        let list = attachments_of(&parsed);
        assert_eq!(list.len(), 2);
        assert_eq!((list[0].name.as_str(), list[0].size, list[0].mime.as_str()), ("Relatório anual.pdf", pdf.len(), "application/pdf"));
        assert_eq!(attachment_bytes(&raw, 1).unwrap(), ("dados.bin".to_string(), bin));
        assert!(parsed.body_text(0).unwrap().contains("Segue em anexo."));
        let body = imp::render(&raw).unwrap();
        assert_eq!(body.attachments.len(), 2, "o leitor lista os anexos");
    }

    #[cfg(feature = "mail")]
    #[test]
    fn attachments_over_limit_are_refused() {
        let big = vec![0u8; MAX_ATTACH_TOTAL + 1];
        let err = build_message("eu@ex.com", "ana@ex.com", "x", "y", vec![("grande.zip".into(), big)]).unwrap_err();
        assert!(err.contains("25 MB"), "{err}");
    }

    #[cfg(feature = "mail")]
    #[test]
    fn saved_attachment_names_are_safe() {
        assert_eq!(crate::downloads::safe_file_name("../../.zshrc"), "zshrc");
        assert_eq!(crate::downloads::safe_file_name("a/b\\c.pdf"), "abc.pdf");
        assert_eq!(crate::downloads::safe_file_name(""), "download");
    }

    #[test]
    fn draft_rejects_header_injection() {
        assert!(build_draft("a@x", "b@y\r\nBcc: c@z", "s", "b", 0).is_err());
    }

    #[cfg(feature = "mail")]
    #[test]
    fn draft_roundtrip_keeps_accents_and_empty_recipient() {
        let raw = build_draft("eu@ex.com", "", "Ação pendente", "Olá,\nlinha 2 com ç", 1_795_960_000).unwrap();
        let d = parse_draft(&raw).unwrap();
        assert_eq!((d.to.as_str(), d.subject.as_str()), ("", "Ação pendente"));
        assert_eq!(d.body.replace("\r\n", "\n"), "Olá,\nlinha 2 com ç");
        let d2 = parse_draft(&build_draft("eu@ex.com", "ana@ex.com", "Oi", "x", 0).unwrap()).unwrap();
        assert_eq!(d2.to, "ana@ex.com");
    }

    /// Servidor IMAP falso: responde o mínimo de RFC 3501 que o Courier usa, sobre TCP puro.
    #[cfg(feature = "mail")]
    mod fake_imap {
        use super::super::*;
        use std::sync::{Arc, Mutex};
        use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};

        #[derive(Default)]
        pub struct Store {
            pub drafts: Vec<(u32, Vec<u8>)>,
            pub next_uid: u32,
            pub log: Vec<String>,
        }

        async fn serve(sock: tokio::net::TcpStream, st: Arc<Mutex<Store>>) {
            let (r, mut w) = sock.into_split();
            let mut r = BufReader::new(r);
            w.write_all(b"* OK [CAPABILITY IMAP4rev1 UIDPLUS] pronto\r\n").await.unwrap();
            loop {
                let mut line = String::new();
                if r.read_line(&mut line).await.unwrap_or(0) == 0 { return; }
                let line = line.trim_end().to_string();
                let (tag, cmd) = line.split_once(' ').unwrap_or((&line, ""));
                st.lock().unwrap().log.push(cmd.to_string());
                let up = cmd.to_ascii_uppercase();
                let mut out = String::new();
                if up.starts_with("LOGIN") {
                    out += &format!("{tag} OK LOGIN feito\r\n");
                } else if up.starts_with("LIST") {
                    out += "* LIST (\\HasNoChildren) \"/\" \"INBOX\"\r\n";
                    out += "* LIST (\\HasNoChildren \\Drafts) \"/\" \"Rascunhos\"\r\n";
                    out += "* LIST (\\HasNoChildren \\Sent) \"/\" \"Enviados\"\r\n";
                    out += "* LIST (\\Noselect \\HasChildren) \"/\" \"[Gmail]\"\r\n";
                    out += "* LIST (\\HasNoChildren) \"/\" \"Lixo Eletr&APQ-nico\"\r\n";
                    out += &format!("{tag} OK LIST feito\r\n");
                } else if up.starts_with("SELECT") {
                    let selected = cmd[7..].trim_matches('"');
                    let n = if selected == "Rascunhos" { st.lock().unwrap().drafts.len() } else { 2 };
                    out += &format!("* {n} EXISTS\r\n* 0 RECENT\r\n* OK [UIDVALIDITY 7] ok\r\n{tag} OK [READ-WRITE] SELECT feito\r\n");
                } else if up.starts_with("FETCH") {
                    out += "* 1 FETCH (UID 11 ENVELOPE (\"Sun, 29 Nov 2026 10:00:00 +0000\" \"=?UTF-8?B?UmV1bmnDo28=?=\" ((\"=?UTF-8?Q?Jo=C3=A3o?=\" NIL \"joao\" \"ex.com\")) NIL NIL NIL NIL NIL NIL NIL))\r\n";
                    out += "* 2 FETCH (UID 12 ENVELOPE (\"Sun, 29 Nov 2026 11:00:00 +0000\" \"Oi\" ((NIL NIL \"ana\" \"ex.com\")) NIL NIL NIL NIL NIL NIL NIL))\r\n";
                    out += &format!("{tag} OK FETCH feito\r\n");
                } else if up.starts_with("APPEND") {
                    let n: usize = cmd.rsplit('{').next().unwrap().trim_end_matches('}').parse().unwrap();
                    w.write_all(b"+ pode mandar\r\n").await.unwrap();
                    let mut buf = vec![0u8; n];
                    r.read_exact(&mut buf).await.unwrap();
                    let mut crlf = String::new();
                    r.read_line(&mut crlf).await.unwrap();
                    let mut s = st.lock().unwrap();
                    s.next_uid += 1;
                    let uid = 100 + s.next_uid;
                    s.drafts.push((uid, buf));
                    out += &format!("{tag} OK [APPENDUID 7 {uid}] APPEND feito\r\n");
                } else if up.starts_with("UID FETCH") {
                    let uid: u32 = cmd.split_whitespace().nth(2).unwrap().parse().unwrap();
                    let body = st.lock().unwrap().drafts.iter().find(|d| d.0 == uid).map(|d| d.1.clone()).unwrap_or_default();
                    w.write_all(format!("* 1 FETCH (UID {uid} BODY[] {{{}}}\r\n", body.len()).as_bytes()).await.unwrap();
                    w.write_all(&body).await.unwrap();
                    out += &format!(")\r\n{tag} OK FETCH feito\r\n");
                } else if up.starts_with("UID STORE") {
                    out += &format!("{tag} OK STORE feito\r\n");
                } else if up.starts_with("UID EXPUNGE") {
                    let uid: u32 = cmd.split_whitespace().nth(2).unwrap().parse().unwrap();
                    let mut s = st.lock().unwrap();
                    let pos = s.drafts.iter().position(|d| d.0 == uid);
                    if let Some(p) = pos { s.drafts.remove(p); out += &format!("* {} EXPUNGE\r\n", p + 1); }
                    out += &format!("{tag} OK EXPUNGE feito\r\n");
                } else if up.starts_with("LOGOUT") {
                    w.write_all(format!("* BYE até\r\n{tag} OK LOGOUT feito\r\n").as_bytes()).await.unwrap();
                    return;
                } else {
                    out += &format!("{tag} BAD comando desconhecido\r\n");
                }
                w.write_all(out.as_bytes()).await.unwrap();
            }
        }

        async fn connect() -> (async_imap::Session<tokio::net::TcpStream>, Arc<Mutex<Store>>) {
            let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let addr = l.local_addr().unwrap();
            let st = Arc::new(Mutex::new(Store::default()));
            let st2 = st.clone();
            tokio::spawn(async move { while let Ok((s, _)) = l.accept().await { tokio::spawn(serve(s, st2.clone())); } });
            let tcp = tokio::net::TcpStream::connect(addr).await.unwrap();
            let mut c = async_imap::Client::new(tcp);
            let _greeting = c.read_response().await;
            let s = c.login("eu@ex.com", "senha").await.map_err(|(e, _)| e).unwrap();
            (s, st)
        }

        #[tokio::test]
        async fn folders_headers_and_drafts_over_real_protocol() {
            let (mut s, st) = connect().await;

            let fs = imp::folders(&mut s).await.unwrap();
            let pairs: Vec<_> = fs.iter().map(|f| (f.label.as_str(), f.role.as_str())).collect();
            assert_eq!(pairs, [("Caixa de entrada", "inbox"), ("Rascunhos", "drafts"), ("Enviados", "sent"), ("Spam", "junk")], "\\Noselect fica de fora");

            let hs = imp::headers(&mut s, "INBOX", 30).await.unwrap();
            assert_eq!(hs[0].uid, 12, "mais recente primeiro");
            assert_eq!(hs[1].subject, "Reunião", "assunto RFC 2047 decodificado");
            assert_eq!(hs[1].from, "João <joao@ex.com>");
            assert_eq!(hs[0].from, "ana@ex.com");
            assert!(imp::headers(&mut s, "x\"y", 30).await.is_err(), "nome de pasta inválido não chega ao servidor");

            imp::save_draft(&mut s, "eu@ex.com", "", "Ação", "corpo 1", None).await.unwrap();
            let first = st.lock().unwrap().drafts[0].0;
            let d = parse_draft(&imp::raw(&mut s, "Rascunhos", first).await.unwrap()).unwrap();
            assert_eq!((d.subject.as_str(), d.body.trim_end()), ("Ação", "corpo 1"));

            imp::save_draft(&mut s, "eu@ex.com", "ana@ex.com", "Ação", "corpo 2", Some(first)).await.unwrap();
            {
                let g = st.lock().unwrap();
                assert_eq!(g.drafts.len(), 1, "salvar de novo substitui o rascunho anterior");
                assert!(g.log.iter().any(|c| c.starts_with("APPEND \"Rascunhos\" (\\Draft \\Seen)")), "{:?}", g.log);
            }
            let second = st.lock().unwrap().drafts[0].0;
            imp::discard_draft(&mut s, second).await.unwrap();
            assert!(st.lock().unwrap().drafts.is_empty());
            let _ = s.logout().await;
        }
    }
}
