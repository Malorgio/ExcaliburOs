//! Elo: o celular no Excalibur (decisão #58). Porta para Rust do projeto Elo (pareamento por QR na rede local).
//! O celular abre a página `http://<ip-da-lan>:<porta>/` no navegador (o QR leva a ela; nada para instalar, decisão
//! #123) e ela conecta em `ws://<ip-da-lan>:<porta>/phone`; o painel do Excalibur NÃO usa WebSocket: fala por comandos e
//! pelo evento `elo`, então não existe endpoint local que um site aberto pudesse sequestrar.
//! Segurança: QR com segredo de 128 bits, uso único, 2 minutos, 5 tentativas; token do aparelho (256 bits) guardado só
//! como SHA-256 (arquivo 0600); comparações em tempo constante sobre hashes; tudo que vem do celular é validado e
//! limitado por tipo e tamanho; a interface só mostra texto. O servidor só existe depois que o usuário abre o Elo e
//! pede para parear ou reconectar, e para com "Desligar" ou ao desvincular (Leveza em Primeiro Lugar).

use crate::state::now_secs;
use futures_util::{SinkExt, StreamExt};
use once_cell::sync::Lazy;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message;

pub const PRAZO_QR_MS: u64 = 120_000;
pub const MAX_TENTATIVAS: u32 = 5;
const PORTAS: [u16; 4] = [8787, 8788, 8789, 8790];
const MAX_PACOTE: usize = 256 * 1024;

// ------------------------------------------------------------------ utilidades puras

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
pub fn b64url(b: &[u8]) -> String {
    let mut s = String::with_capacity(b.len() * 4 / 3 + 2);
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..=c.len() {
            s.push(B64[(n >> (18 - 6 * i) & 63) as usize] as char);
        }
    }
    s
}
fn aleatorio(n: usize) -> String {
    let mut b = vec![0u8; n];
    rand::rngs::OsRng.fill_bytes(&mut b);
    b64url(&b)
}
fn sha256(s: &str) -> [u8; 32] {
    Sha256::digest(s.as_bytes()).into()
}
fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
/// Igualdade em tempo constante (hash antes: mesmo tamanho sempre, sem vazar comprimento).
pub fn iguais(a: &str, b: &str) -> bool {
    let (x, y) = (sha256(a), sha256(b));
    x.iter().zip(y.iter()).fold(0u8, |acc, (p, q)| acc | (p ^ q)) == 0
}
fn agora_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// IPv4 da rede local para o QR. "Conectar" um socket UDP não manda nenhum pacote: só pergunta ao sistema qual
/// interface seria usada. Sem rede: 127.0.0.1.
pub fn ip_local() -> Ipv4Addr {
    UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| s.connect("192.0.2.1:9").map(|_| s)) // TEST-NET-1: nunca roteado para fora
        .and_then(|s| s.local_addr())
        .ok()
        .and_then(|a| match a.ip() {
            IpAddr::V4(v) if !v.is_unspecified() => Some(v),
            _ => None,
        })
        .unwrap_or(Ipv4Addr::LOCALHOST)
}

// ------------------------------------------------------------------ pareamento

#[derive(Clone, Debug)]
pub struct Sessao {
    pub sid: String,
    pub secret: String,
    pub uri: String,
    pub expira: u64,
    pub tentativas: u32,
    pub usada: bool,
}

pub fn nova_sessao(host: &str, porta: u16, agora: u64) -> Sessao {
    let (sid, secret) = (aleatorio(12), aleatorio(16));
    // endereço comum que a câmera de qualquer celular abre no navegador; o segredo vai depois do "#", que o navegador
    // não manda ao servidor (nem aparece em registro de acesso)
    let uri = format!("http://{host}:{porta}/#s={sid}&k={secret}");
    Sessao { sid, secret, uri, expira: agora + PRAZO_QR_MS, tentativas: 0, usada: false }
}

/// Confere o `hello` do celular. Erro = motivo (sem-sessao, ja-usada, expirada, tentativas, invalido).
pub fn conferir(s: Option<&mut Sessao>, sid: &str, secret: &str, agora: u64) -> Result<(), &'static str> {
    let s = s.ok_or("sem-sessao")?;
    if s.usada {
        return Err("ja-usada");
    }
    if agora > s.expira {
        return Err("expirada");
    }
    if s.tentativas >= MAX_TENTATIVAS {
        return Err("tentativas");
    }
    // as duas comparações sempre rodam (nada de curto-circuito revelando qual errou)
    let ok_sid = iguais(sid, &s.sid);
    let ok_secret = iguais(secret, &s.secret);
    if !(ok_sid & ok_secret) {
        s.tentativas += 1;
        return Err("invalido");
    }
    s.usada = true;
    Ok(())
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Dispositivo {
    pub id: String,
    pub nome: String,
    pub plataforma: String,
    #[serde(rename = "tokenHash")]
    pub token_hash: String,
    pub criado: u64,
    /// Pareado pela página no navegador do celular (sem app): sem notificações, mensagens nem chamadas.
    #[serde(default)]
    pub navegador: bool,
}

/// Aparelhos pareados (só o hash do token) num JSON 0600.
pub struct Dispositivos {
    pub arquivo: PathBuf,
    pub lista: Vec<Dispositivo>,
}

impl Dispositivos {
    pub fn abrir(arquivo: PathBuf) -> Self {
        let lista = std::fs::read(&arquivo).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Dispositivos { arquivo, lista }
    }
    fn gravar(&self) -> Result<(), String> {
        if let Some(d) = self.arquivo.parent() {
            std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
        }
        let tmp = self.arquivo.with_extension("tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(&self.lista).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
        }
        std::fs::rename(&tmp, &self.arquivo).map_err(|e| e.to_string())
    }
    /// Registra um celular (um só por vez: parear outro substitui) e devolve (id, token). O token vai só ao celular.
    pub fn registrar(&mut self, nome: &str, plataforma: &str, navegador: bool) -> Result<(String, String), String> {
        let (id, token) = (aleatorio(9), aleatorio(32));
        let nome: String = nome.chars().filter(|c| !c.is_control()).take(60).collect::<String>().trim().to_string();
        self.lista = vec![Dispositivo {
            id: id.clone(),
            nome: if nome.is_empty() { "Celular".into() } else { nome },
            plataforma: if plataforma == "ios" { "ios".into() } else { "android".into() },
            token_hash: hex(&sha256(&token)),
            criado: now_secs(),
            navegador,
        }];
        self.gravar()?;
        Ok((id, token))
    }
    pub fn autenticar(&self, id: &str, token: &str) -> Option<Dispositivo> {
        let h = hex(&sha256(token));
        match self.lista.iter().find(|d| d.id == id) {
            Some(d) if iguais(&h, &d.token_hash) => Some(d.clone()),
            Some(_) => None,
            None => {
                let _ = iguais(&h, "x"); // mesmo custo com ou sem id válido
                None
            }
        }
    }
    pub fn remover_todos(&mut self) -> Result<(), String> {
        self.lista.clear();
        self.gravar()
    }
}

// ------------------------------------------------------------------ página do celular (decisão #123)

/// O que interessa do pedido HTTP: método, caminho (sem consulta), se pede WebSocket e a origem (de navegador).
#[derive(Debug, PartialEq)]
pub struct Pedido {
    pub metodo: String,
    pub caminho: String,
    pub websocket: bool,
    pub origem: Option<String>,
}

/// Cabeçalho do pedido (até a linha em branco). None se não for HTTP.
pub fn ler_pedido(cab: &str) -> Option<Pedido> {
    let mut linhas = cab.split("\r\n");
    let mut p = linhas.next()?.split(' ');
    let (metodo, alvo, versao) = (p.next()?, p.next()?, p.next()?);
    if !versao.starts_with("HTTP/1.") {
        return None;
    }
    let mut websocket = false;
    let mut origem = None;
    for l in linhas.take_while(|l| !l.is_empty()) {
        let Some((k, v)) = l.split_once(':') else { continue };
        let (k, v) = (k.trim().to_ascii_lowercase(), v.trim());
        if k == "upgrade" && v.eq_ignore_ascii_case("websocket") {
            websocket = true;
        } else if k == "origin" {
            origem = Some(v.to_string());
        }
    }
    let caminho = alvo.split(['?', '#']).next().unwrap_or("").to_string();
    Some(Pedido { metodo: metodo.to_string(), caminho, websocket, origem })
}

/// Origem aceita no WebSocket: sem `Origin` (app nativo) ou a própria página do Elo. Um site aberto em outro lugar não
/// fala com o servidor do celular.
pub fn origem_ok(origem: Option<&str>, host: &str, porta: u16) -> bool {
    origem.map_or(true, |o| o == format!("http://{host}:{porta}") || o == format!("http://127.0.0.1:{porta}"))
}

const PAGINA_HTML: &str = include_str!("elo_web/index.html");
const PAGINA_JS: &str = include_str!("elo_web/elo.js");
const PAGINA_CSS: &str = include_str!("elo_web/elo.css");

/// O APK do app do Elo para Android (decisão #212), quando veio no pacote (Contents/Resources/elo/Elo.apk, posto pelo
/// tools/empacotar.sh) ou, em desenvolvimento, o que o tools/elo-android.sh acabou de compilar.
fn apk() -> Option<Vec<u8>> {
    let pacote = std::env::current_exe().ok().and_then(|e| Some(e.parent()?.parent()?.join("Resources/elo/Elo.apk")));
    let dev = cfg!(debug_assertions).then(|| std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../celular/android/build/Elo.apk"));
    [pacote, dev].into_iter().flatten().find_map(|p| std::fs::read(p).ok()).filter(|b| b.starts_with(b"PK"))
}

/// Resposta HTTP completa para um pedido que não é WebSocket (a página é estática: não leva segredo nenhum).
pub fn resposta_web(p: &Pedido) -> Vec<u8> {
    resposta_web_com(p, apk)
}

fn resposta_web_com(p: &Pedido, apk: impl Fn() -> Option<Vec<u8>>) -> Vec<u8> {
    let texto = |s: &str| s.as_bytes().to_vec();
    let (status, tipo, corpo, extra) = match (p.metodo.as_str(), p.caminho.as_str()) {
        ("GET" | "HEAD", "/" | "/index.html") => ("200 OK", "text/html; charset=utf-8", texto(PAGINA_HTML), ""),
        ("GET" | "HEAD", "/elo.js") => ("200 OK", "text/javascript; charset=utf-8", texto(PAGINA_JS), ""),
        ("GET" | "HEAD", "/elo.css") => ("200 OK", "text/css; charset=utf-8", texto(PAGINA_CSS), ""),
        ("GET" | "HEAD", "/elo.apk") => match apk() {
            Some(b) => ("200 OK", "application/vnd.android.package-archive", b, "Content-Disposition: attachment; filename=\"Elo.apk\"\r\n"),
            None => ("404 Not Found", "text/plain; charset=utf-8", texto("O app do Elo não veio neste pacote do Excalibur."), ""),
        },
        ("GET" | "HEAD", _) => ("404 Not Found", "text/plain; charset=utf-8", texto("Não encontrado."), ""),
        _ => ("405 Method Not Allowed", "text/plain; charset=utf-8", texto("Método não permitido."), ""),
    };
    let mut r = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {tipo}\r\nContent-Length: {}\r\n{extra}Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\
         Referrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' ws:; \
         base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\nConnection: close\r\n\r\n",
        corpo.len()
    )
    .into_bytes();
    if p.metodo != "HEAD" {
        r.extend_from_slice(&corpo);
    }
    r
}

/// Espia o cabeçalho do pedido sem consumir (o WebSocket precisa dele inteiro). (texto, tamanho) ou None.
async fn espiar_cabecalho(tcp: &tokio::net::TcpStream) -> Option<(String, usize)> {
    let mut buf = vec![0u8; 8192];
    for _ in 0..50 {
        let n = tokio::time::timeout(Duration::from_secs(10), tcp.peek(&mut buf)).await.ok()?.ok()?;
        if n == 0 {
            return None;
        }
        if let Some(i) = buf[..n].windows(4).position(|w| w == b"\r\n\r\n") {
            return Some((String::from_utf8_lossy(&buf[..i + 4]).into_owned(), i + 4));
        }
        if n == buf.len() {
            return None; // cabeçalho grande demais
        }
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
    None
}

// ------------------------------------------------------------------ protocolo

fn texto(v: &Value, max: usize) -> String {
    v.as_str().map(|s| s.chars().filter(|c| *c == '\n' || !c.is_control()).take(max).collect()).unwrap_or_default()
}
fn numero(v: &Value, min: f64, max: f64) -> Option<f64> {
    v.as_f64().filter(|x| x.is_finite()).map(|x| x.clamp(min, max))
}
fn um_de(v: &Value, opcoes: &[&str], padrao: &str) -> String {
    v.as_str().filter(|s| opcoes.contains(s)).unwrap_or(padrao).to_string()
}

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct Status {
    pub bateria: Option<u8>,
    pub carregando: bool,
    pub sinal: Option<u8>,
    pub operadora: String,
    pub link: String,
}
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Notificacao {
    pub id: String,
    pub app: String,
    pub titulo: String,
    pub corpo: String,
    pub ts: u64,
}
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Mensagem {
    pub id: String,
    pub conversa: String,
    pub nome: String,
    pub de: String,
    pub texto: String,
    pub ts: u64,
    pub saida: bool,
}
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Chamada {
    pub id: String,
    pub nome: String,
    pub numero: String,
    /// recebida | feita | perdida
    pub tipo: String,
    pub ts: u64,
    pub duracao: u32,
}

#[derive(Debug, PartialEq)]
pub enum Evento {
    Status(Status),
    Notificacao(Notificacao),
    Mensagem(Mensagem),
    Chamada(Chamada),
    Area(String),
}

/// Celular → Excalibur (depois de pareado). None = descartado.
pub fn validar_do_celular(m: &Value) -> Option<Evento> {
    let ts = numero(&m["ts"], 0.0, 8.64e15).map(|x| x as u64).unwrap_or_else(agora_ms);
    let id = |v: &Value| Some(texto(v, 80)).filter(|s| !s.is_empty()).unwrap_or_else(|| ts.to_string());
    Some(match m["type"].as_str()? {
        "status" => Evento::Status(Status {
            bateria: numero(&m["battery"]["level"], 0.0, 100.0).map(|x| x as u8),
            carregando: m["battery"]["charging"].as_bool().unwrap_or(false),
            sinal: numero(&m["signal"]["bars"], 0.0, 4.0).map(|x| x as u8),
            operadora: texto(&m["signal"]["carrier"], 40),
            link: um_de(&m["link"], &["wifi", "bluetooth"], "wifi"),
        }),
        "notification" => Evento::Notificacao(Notificacao { id: id(&m["id"]), app: texto(&m["app"], 60), titulo: texto(&m["title"], 200), corpo: texto(&m["body"], 2000), ts }),
        "message" => Evento::Mensagem(Mensagem {
            id: id(&m["id"]),
            conversa: texto(&m["thread"], 80),
            nome: texto(&m["name"], 80),
            de: texto(&m["from"], 40),
            texto: texto(&m["text"], 4000),
            ts,
            saida: m["direction"].as_str() == Some("out"),
        }),
        "call" => Evento::Chamada(Chamada {
            id: id(&m["id"]),
            nome: texto(&m["name"], 80),
            numero: texto(&m["number"], 40),
            tipo: match m["kind"].as_str() {
                Some("outgoing") => "feita",
                Some("missed") => "perdida",
                _ => "recebida",
            }
            .into(),
            ts,
            duracao: numero(&m["duration"], 0.0, 86400.0).unwrap_or(0.0) as u32,
        }),
        "clipboard" => Evento::Area(texto(&m["text"], 100_000)),
        _ => return None,
    })
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Estado {
    pub aparelho: Option<Aparelho>,
    pub conectado: bool,
    pub status: Option<Status>,
    pub notificacoes: Vec<Notificacao>,
    pub mensagens: Vec<Mensagem>,
    pub chamadas: Vec<Chamada>,
}
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Aparelho {
    pub id: String,
    pub nome: String,
    pub plataforma: String,
    pub navegador: bool,
}

fn topo<T: Clone>(lista: &mut Vec<T>, item: T, max: usize, id: impl Fn(&T) -> &str, ts: impl Fn(&T) -> u64) {
    let novo = id(&item).to_string();
    lista.retain(|x| id(x) != novo);
    lista.push(item);
    lista.sort_by_key(|x| std::cmp::Reverse(ts(x)));
    lista.truncate(max);
}

/// Aplica um evento ao estado (listas limitadas, mais recentes primeiro). Área de transferência não entra no estado.
pub fn aplicar(e: &mut Estado, ev: Evento) {
    match ev {
        Evento::Status(s) => e.status = Some(s),
        Evento::Notificacao(n) => topo(&mut e.notificacoes, n, 50, |x| &x.id, |x| x.ts),
        Evento::Mensagem(m) => topo(&mut e.mensagens, m, 300, |x| &x.id, |x| x.ts),
        Evento::Chamada(c) => topo(&mut e.chamadas, c, 50, |x| &x.id, |x| x.ts),
        Evento::Area(_) => {}
    }
}

// ------------------------------------------------------------------ servidor (só existe depois do primeiro pedido)

struct Interno {
    porta: u16,
    host: String,
    sessao: Option<Sessao>,
    estado: Estado,
    celular: Option<(u64, mpsc::UnboundedSender<Message>)>,
    servidor: Option<tauri::async_runtime::JoinHandle<()>>,
    seq: u64,
}
static ELO: Lazy<Mutex<Interno>> = Lazy::new(|| Mutex::new(Interno { porta: 0, host: String::new(), sessao: None, estado: Estado::default(), celular: None, servidor: None, seq: 0 }));

fn com<T>(f: impl FnOnce(&mut Interno) -> T) -> Result<T, String> {
    ELO.lock().map(|mut g| f(&mut g)).map_err(|_| "Estado interno do Elo indisponível.".to_string())
}
fn arquivo(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::contas::dados(app)?.join("elo-dispositivos.json"))
}
fn emitir(app: &AppHandle, v: Value) {
    let _ = app.emit_to("ui", "elo", v);
}
fn publicar(app: &AppHandle) {
    if let Ok(e) = com(|g| g.estado.clone()) {
        emitir(app, json!({ "tipo": "estado", "estado": e }));
    }
}

async fn atender(app: AppHandle, mut tcp: tokio::net::TcpStream, de: SocketAddr) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
    let Some((cab, tam)) = espiar_cabecalho(&tcp).await else { return };
    let Some(pedido) = ler_pedido(&cab) else { return };
    if !pedido.websocket {
        // a página do celular: lê o pedido inteiro antes de responder (fechar com bytes por ler derruba a resposta)
        let mut lixo = vec![0u8; tam];
        if tcp.read_exact(&mut lixo).await.is_ok() {
            let _ = tcp.write_all(&resposta_web(&pedido)).await;
            let _ = tcp.shutdown().await;
        }
        return;
    }
    let (host, porta) = com(|g| (g.host.clone(), g.porta)).unwrap_or_default();
    if !origem_ok(pedido.origem.as_deref(), &host, porta) {
        let _ = tcp.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
        return;
    }
    #[allow(clippy::result_large_err)] // assinatura imposta pelo callback de handshake do tungstenite
    let caminho_ok = |req: &Request, resp: Response| -> Result<Response, ErrorResponse> {
        if req.uri().path() == "/phone" {
            Ok(resp)
        } else {
            let mut r = ErrorResponse::new(None);
            *r.status_mut() = tokio_tungstenite::tungstenite::http::StatusCode::NOT_FOUND;
            Err(r)
        }
    };
    let cfg = tokio_tungstenite::tungstenite::protocol::WebSocketConfig::default().max_message_size(Some(MAX_PACOTE)).max_frame_size(Some(MAX_PACOTE));
    let Ok(ws) = tokio_tungstenite::accept_hdr_async_with_config(tcp, caminho_ok, Some(cfg)).await else { return };
    let (mut tx, mut rx) = ws.split();
    let (canal, mut fila) = mpsc::unbounded_channel::<Message>();
    let escritor = tokio::spawn(async move {
        while let Some(m) = fila.recv().await {
            let fechar = matches!(m, Message::Close(_));
            if tx.send(m).await.is_err() || fechar {
                break;
            }
        }
    });
    let enviar = |v: Value| {
        let _ = canal.send(Message::text(v.to_string()));
    };
    let recusar = |motivo: &str| {
        let _ = canal.send(Message::text(json!({ "type": "error", "reason": motivo }).to_string()));
        let _ = canal.send(Message::Close(None));
    };

    // primeiro pacote: hello (QR) ou resume (token), em até 10 s
    let primeiro = match tokio::time::timeout(Duration::from_secs(10), rx.next()).await {
        Ok(Some(Ok(Message::Text(t)))) => serde_json::from_str::<Value>(&t).ok(),
        _ => None,
    };
    let Some(m) = primeiro else {
        recusar("esperava hello");
        let _ = escritor.await;
        return;
    };
    let mut dispositivos = match arquivo(&app) {
        Ok(a) => Dispositivos::abrir(a),
        Err(_) => return,
    };
    let aparelho = match m["type"].as_str() {
        Some("hello") => {
            let r = com(|g| conferir(g.sessao.as_mut(), m["sid"].as_str().unwrap_or(""), m["secret"].as_str().unwrap_or(""), agora_ms()));
            match r {
                Ok(Ok(())) => {}
                Ok(Err(motivo)) => {
                    if motivo == "tentativas" || motivo == "expirada" {
                        let _ = com(|g| g.sessao = None);
                        emitir(&app, json!({ "tipo": "qr-expirado" }));
                    }
                    recusar(motivo);
                    let _ = escritor.await;
                    return;
                }
                Err(_) => return,
            }
            let _ = com(|g| {
                g.sessao = None;
                g.estado = Estado::default(); // aparelho novo: começa limpo
            });
            let Ok((id, token)) = dispositivos.registrar(m["deviceName"].as_str().unwrap_or(""), m["platform"].as_str().unwrap_or(""), m["client"].as_str() == Some("web")) else { return };
            emitir(&app, json!({ "tipo": "pareado" }));
            enviar(json!({ "type": "paired", "deviceId": id, "token": token })); // o token vai só nesta resposta
            dispositivos.autenticar(&id, &token)
        }
        Some("resume") => {
            let d = dispositivos.autenticar(m["deviceId"].as_str().unwrap_or(""), m["token"].as_str().unwrap_or(""));
            if d.is_some() {
                enviar(json!({ "type": "paired", "deviceId": d.as_ref().map(|x| x.id.clone()) }));
            }
            d
        }
        _ => None,
    };
    let Some(ap) = aparelho else {
        recusar("token");
        let _ = escritor.await;
        return;
    };
    let meu = com(|g| {
        g.seq += 1;
        if let Some((_, velho)) = g.celular.take() {
            let _ = velho.send(Message::Close(None)); // outro aparelho conectou
        }
        g.celular = Some((g.seq, canal.clone()));
        g.estado.aparelho = Some(Aparelho { id: ap.id.clone(), nome: ap.nome.clone(), plataforma: ap.plataforma.clone(), navegador: ap.navegador });
        g.estado.conectado = true;
        g.seq
    })
    .unwrap_or(0);
    publicar(&app);
    // o endereço do celular não é mostrado; com o módulo Rede ligado, o aparelho dele vira "celular do Elo" lá
    crate::rede::celular_conectou(&app, de.ip());

    let ping = {
        let c = canal.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(20)).await;
                if c.send(Message::Ping(Vec::new().into())).is_err() {
                    break;
                }
            }
        })
    };
    while let Some(Ok(msg)) = rx.next().await {
        let Message::Text(t) = msg else { continue };
        let Ok(v) = serde_json::from_str::<Value>(&t) else { continue };
        match validar_do_celular(&v) {
            Some(Evento::Area(texto)) => emitir(&app, json!({ "tipo": "area", "texto": texto })),
            Some(ev) => {
                let _ = com(|g| aplicar(&mut g.estado, ev));
                publicar(&app);
            }
            None => {}
        }
    }
    ping.abort();
    let _ = com(|g| {
        if g.celular.as_ref().is_some_and(|(s, _)| *s == meu) {
            g.celular = None;
            g.estado.conectado = false;
        }
    });
    publicar(&app);
    let _ = escritor.await;
}

/// Servidor do Elo de pé? (para o módulo Rede)
pub fn ligado() -> bool {
    com(|g| g.servidor.is_some()).unwrap_or(false)
}

/// Há um celular pareado? (para o módulo Rede)
pub fn pareado(app: &AppHandle) -> bool {
    arquivo(app).map(|a| !Dispositivos::abrir(a).lista.is_empty()).unwrap_or(false)
}

/// Liga o servidor do Elo (o módulo Rede chama quando o celular pareado aparece na rede).
pub async fn ligar_servidor(app: &AppHandle) -> Result<(), String> {
    garantir_servidor(app).await.map(|_| ())
}

async fn garantir_servidor(app: &AppHandle) -> Result<(String, u16), String> {
    if let Some(p) = com(|g| (g.servidor.is_some()).then(|| (g.host.clone(), g.porta)))? {
        return Ok(p);
    }
    let mut ouvinte = None;
    for p in PORTAS {
        if let Ok(l) = tokio::net::TcpListener::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, p))).await {
            ouvinte = Some((l, p));
            break;
        }
    }
    let (l, porta) = ouvinte.ok_or("As portas 8787–8790 estão ocupadas por outro programa.")?;
    let host = ip_local().to_string();
    let a = app.clone();
    let h = tauri::async_runtime::spawn(async move {
        while let Ok((tcp, de)) = l.accept().await {
            tokio::spawn(atender(a.clone(), tcp, de));
        }
    });
    com(|g| {
        g.porta = porta;
        g.host = host.clone();
        g.servidor = Some(h);
    })?;
    Ok((host, porta))
}

#[derive(Serialize)]
pub struct Info {
    pub ligado: bool,
    pub host: String,
    pub porta: u16,
    pub pareado: Option<Aparelho>,
    pub estado: Estado,
}

/// Estado atual sem abrir nada na rede.
#[tauri::command]
pub fn elo_info(app: AppHandle) -> Result<Info, String> {
    let pareado = Dispositivos::abrir(arquivo(&app)?).lista.first().map(|d| Aparelho { id: d.id.clone(), nome: d.nome.clone(), plataforma: d.plataforma.clone(), navegador: d.navegador });
    com(|g| Info { ligado: g.servidor.is_some(), host: g.host.clone(), porta: g.porta, pareado, estado: g.estado.clone() })
}

/// Liga o servidor para o celular já pareado reconectar.
#[tauri::command]
pub async fn elo_ligar(app: AppHandle) -> Result<Info, String> {
    garantir_servidor(&app).await?;
    elo_info(app)
}

#[derive(Serialize)]
pub struct Qr {
    /// SVG do código (gerado aqui; o segredo não vai em texto para a interface).
    pub svg: String,
    pub expira: u64,
    pub host: String,
    pub porta: u16,
}

#[tauri::command]
pub async fn elo_parear(app: AppHandle) -> Result<Qr, String> {
    let (host, porta) = garantir_servidor(&app).await?;
    if host == "127.0.0.1" {
        return Err("Este computador não está numa rede local. Conecte ao Wi‑Fi (o mesmo do celular).".into());
    }
    let s = nova_sessao(&host, porta, agora_ms());
    let svg = qr_svg(&s.uri)?;
    let expira = s.expira;
    com(|g| g.sessao = Some(s))?;
    Ok(Qr { svg, expira, host, porta })
}

pub fn qr_svg(texto: &str) -> Result<String, String> {
    let qr = qrcodegen::QrCode::encode_text(texto, qrcodegen::QrCodeEcc::Medium).map_err(|_| "Não foi possível gerar o código QR.".to_string())?;
    let n = qr.size();
    let m = 4; // margem branca que o padrão do QR pede (módulos)
    let mut d = String::new();
    for y in 0..n {
        for x in 0..n {
            if qr.get_module(x, y) {
                d.push_str(&format!("M{} {}h1v1h-1z", x + m, y + m));
            }
        }
    }
    Ok(format!(r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {t} {t}" shape-rendering="crispEdges"><rect width="{t}" height="{t}" fill="#fff"/><path fill="#000" d="{d}"/></svg>"##, t = n + 2 * m))
}

#[tauri::command]
pub fn elo_cancelar() -> Result<(), String> {
    com(|g| g.sessao = None)
}

fn para_celular(v: Value) -> Result<(), String> {
    com(|g| g.celular.as_ref().map(|(_, c)| c.send(Message::text(v.to_string())).is_ok()))?
        .filter(|ok| *ok)
        .map(|_| ())
        .ok_or_else(|| "Celular desconectado.".to_string())
}

/// Resposta rápida a uma conversa (o celular envia o SMS e confirma com uma `message` de saída).
#[tauri::command]
pub fn elo_responder(conversa: String, texto: String) -> Result<(), String> {
    let (c, t) = (conversa.chars().take(80).collect::<String>(), texto.chars().take(2000).collect::<String>());
    if c.is_empty() || t.trim().is_empty() {
        return Err("Mensagem vazia.".into());
    }
    para_celular(json!({ "type": "send-sms", "thread": c, "text": t }))
}

#[tauri::command]
pub fn elo_enviar_area(texto: String) -> Result<(), String> {
    para_celular(json!({ "type": "clipboard", "text": texto.chars().take(100_000).collect::<String>() }))
}

/// Desvincula: apaga o token guardado e derruba a conexão.
#[tauri::command]
pub fn elo_desvincular(app: AppHandle) -> Result<(), String> {
    Dispositivos::abrir(arquivo(&app)?).remover_todos()?;
    com(|g| {
        if let Some((_, c)) = g.celular.take() {
            let _ = c.send(Message::Close(None));
        }
        g.estado = Estado::default();
        g.sessao = None;
    })?;
    publicar(&app);
    Ok(())
}

/// Desliga o servidor (o celular desconecta; continua pareado e reconecta quando ligar de novo).
#[tauri::command]
pub fn elo_desligar(app: AppHandle) -> Result<(), String> {
    com(|g| {
        if let Some(h) = g.servidor.take() {
            h.abort();
        }
        if let Some((_, c)) = g.celular.take() {
            let _ = c.send(Message::Close(None));
        }
        g.estado.conectado = false;
        g.sessao = None;
    })?;
    publicar(&app);
    Ok(())
}

/// Só no autoteste: um "celular" de verdade (cliente WebSocket) pareia com o QR aberto e manda dados de exemplo.
#[tauri::command]
pub async fn elo_celular_teste() -> Result<String, String> {
    #[cfg(not(feature = "selftest"))]
    return Err("Só existe no autoteste.".into());
    #[cfg(feature = "selftest")]
    celular_teste().await
}

/// Só no autoteste: o endereço do QR aberto, para um celular de verdade (o emulador do Android, decisão #212) parear
/// sem câmera. Fora do autoteste o segredo nunca sai do Rust em texto.
#[tauri::command]
pub fn elo_convite_teste() -> Result<String, String> {
    #[cfg(not(feature = "selftest"))]
    return Err("Só existe no autoteste.".into());
    #[cfg(feature = "selftest")]
    com(|g| g.sessao.as_ref().map(|s| s.uri.clone()))?.ok_or_else(|| "Sem QR aberto.".to_string())
}

#[cfg(feature = "selftest")]
async fn baixar(porta: u16, caminho: &str) -> Result<String, String> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut t = tokio::net::TcpStream::connect(("127.0.0.1", porta)).await.map_err(|e| e.to_string())?;
    t.write_all(format!("GET {caminho} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").as_bytes()).await.map_err(|e| e.to_string())?;
    let mut r = String::new();
    tokio::time::timeout(Duration::from_secs(5), t.read_to_string(&mut r)).await.map_err(|_| "a página não respondeu")?.map_err(|e| e.to_string())?;
    Ok(r)
}

#[cfg(feature = "selftest")]
async fn celular_teste() -> Result<String, String> {
    let (uri, porta) = com(|g| (g.sessao.as_ref().map(|s| s.uri.clone()), g.porta))?;
    let uri = uri.ok_or("Sem QR aberto.")?;
    let campo = |k: &str| uri.split(['?', '&', '#']).find_map(|p| p.strip_prefix(&format!("{k}="))).unwrap_or("").to_string();
    // a página que a câmera do celular abre, servida pelo mesmo endereço do QR
    let pagina = baixar(porta, "/").await?;
    if !pagina.starts_with("HTTP/1.1 200") || !pagina.contains("/elo.js") {
        return Err(format!("página do celular: {}", pagina.lines().next().unwrap_or("")));
    }
    if !baixar(porta, "/elo.js").await?.contains("'hello'") {
        return Err("script da página do celular".into());
    }
    // um site de outro endereço não abre o WebSocket do celular
    {
        use tokio_tungstenite::tungstenite::client::IntoClientRequest;
        let mut req = format!("ws://127.0.0.1:{porta}/phone").into_client_request().map_err(|e| e.to_string())?;
        req.headers_mut().insert("Origin", "http://exemplo.com".parse().map_err(|_| "origem")?);
        if tokio_tungstenite::connect_async(req).await.is_ok() {
            return Err("um site de fora abriu o WebSocket do celular".into());
        }
    }
    let (mut ws, _) = tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{porta}/phone")).await.map_err(|e| e.to_string())?;
    ws.send(Message::text(json!({ "type": "hello", "sid": campo("s"), "secret": campo("k"), "deviceName": "Celular de teste", "platform": "android" }).to_string())).await.map_err(|e| e.to_string())?;
    let r = ws.next().await.ok_or("sem resposta")?.map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(r.to_text().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    if v["type"] != "paired" {
        return Err(format!("pareamento recusado: {v}"));
    }
    for m in [
        json!({ "type": "status", "battery": { "level": 76, "charging": false }, "signal": { "bars": 3, "carrier": "Teste" }, "link": "wifi" }),
        json!({ "type": "notification", "id": "n1", "app": "Banco", "title": "Pix recebido", "body": "R$ 10,00 de Ana", "ts": agora_ms() }),
        json!({ "type": "message", "id": "m1", "thread": "t1", "name": "Ana", "from": "+55 11 90000-0000", "text": "Chegou?", "ts": agora_ms(), "direction": "in" }),
        json!({ "type": "call", "id": "c1", "name": "Bia", "number": "+55 11 98888-0000", "kind": "missed", "ts": agora_ms() }),
    ] {
        ws.send(Message::text(m.to_string())).await.map_err(|e| e.to_string())?;
    }
    // espera a resposta rápida do painel (send-sms) por até 15 s e devolve o texto
    let fim = tokio::time::timeout(Duration::from_secs(15), async {
        while let Some(Ok(m)) = ws.next().await {
            if let Message::Text(t) = m {
                let v: Value = serde_json::from_str(&t).unwrap_or(Value::Null);
                if v["type"] == "send-sms" {
                    return Some(v["text"].as_str().unwrap_or("").to_string());
                }
            }
        }
        None
    })
    .await
    .ok()
    .flatten();
    fim.ok_or_else(|| "o painel não respondeu".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64url_e_aleatorios() {
        assert_eq!(b64url(b"f"), "Zg");
        assert_eq!(b64url(b"foobar"), "Zm9vYmFy");
        assert_eq!(b64url(&[0xfb, 0xff]), "-_8");
        let (a, b) = (aleatorio(16), aleatorio(16));
        assert_ne!(a, b);
        assert_eq!(a.len(), 22);
    }

    #[test]
    fn qr_uso_unico_prazo_e_tentativas() {
        let mut s = nova_sessao("192.168.0.9", 8787, 1000);
        assert!(s.uri.starts_with("http://192.168.0.9:8787/#s="), "a câmera do celular precisa abrir um endereço comum");
        assert!(s.uri.contains(&format!("&k={}", s.secret)));
        assert_eq!(conferir(None, "a", "b", 1000), Err("sem-sessao"));
        assert_eq!(conferir(Some(&mut s.clone()), &s.sid, &s.secret, 1000 + PRAZO_QR_MS + 1), Err("expirada"));
        let (sid, sec) = (s.sid.clone(), s.secret.clone());
        for _ in 0..MAX_TENTATIVAS {
            assert_eq!(conferir(Some(&mut s), &sid, "errado", 2000), Err("invalido"));
        }
        assert_eq!(conferir(Some(&mut s), &sid, &sec, 2000), Err("tentativas"), "depois de 5 erros nem o certo vale");
        let mut t = nova_sessao("10.0.0.2", 8787, 0);
        let (sid, sec) = (t.sid.clone(), t.secret.clone());
        assert_eq!(conferir(Some(&mut t), &sid, &sec, 10), Ok(()));
        assert_eq!(conferir(Some(&mut t), &sid, &sec, 10), Err("ja-usada"));
    }

    #[test]
    fn dispositivos_guardam_so_o_hash() {
        let dir = std::env::temp_dir().join(format!("elo-teste-{}", std::process::id()));
        let arq = dir.join("d.json");
        let mut d = Dispositivos::abrir(arq.clone());
        let (id, token) = d.registrar("Meu\u{7}Android", "android", true).unwrap();
        let bruto = std::fs::read_to_string(&arq).unwrap();
        assert!(!bruto.contains(&token), "token em claro no disco");
        let d2 = Dispositivos::abrir(arq.clone());
        assert_eq!(d2.autenticar(&id, &token).unwrap().nome, "MeuAndroid");
        assert!(d2.autenticar(&id, &token).unwrap().navegador);
        assert!(d2.autenticar(&id, "outro").is_none());
        assert!(d2.autenticar("x", &token).is_none());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&arq).unwrap().permissions().mode() & 0o777, 0o600);
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn protocolo_valida_e_limita() {
        assert!(validar_do_celular(&json!({ "type": "eval", "code": "x" })).is_none());
        assert!(validar_do_celular(&json!("texto")).is_none());
        let Some(Evento::Status(s)) = validar_do_celular(&json!({ "type": "status", "battery": { "level": 250 }, "signal": { "bars": -3 }, "link": "x" })) else { panic!() };
        assert_eq!((s.bateria, s.sinal, s.link.as_str()), (Some(100), Some(0), "wifi"));
        let Some(Evento::Mensagem(m)) = validar_do_celular(&json!({ "type": "message", "thread": "t", "text": "a".repeat(9000), "direction": "out", "ts": 5 })) else { panic!() };
        assert_eq!(m.texto.len(), 4000);
        assert!(m.saida);
        let Some(Evento::Chamada(c)) = validar_do_celular(&json!({ "type": "call", "kind": "missed", "number": "1" })) else { panic!() };
        assert_eq!(c.tipo, "perdida");
    }

    #[test]
    fn estado_mais_recentes_primeiro_sem_duplicar() {
        let mut e = Estado::default();
        for (id, ts) in [("a", 1), ("b", 3), ("a", 5)] {
            aplicar(&mut e, Evento::Notificacao(Notificacao { id: id.into(), app: String::new(), titulo: String::new(), corpo: String::new(), ts }));
        }
        assert_eq!(e.notificacoes.iter().map(|n| (n.id.as_str(), n.ts)).collect::<Vec<_>>(), [("a", 5), ("b", 3)]);
    }

    #[test]
    fn pagina_do_celular_e_origem() {
        let p = ler_pedido("GET /?x=1 HTTP/1.1\r\nHost: 192.168.0.9:8787\r\nUser-Agent: iPhone\r\n\r\n").unwrap();
        assert_eq!((p.metodo.as_str(), p.caminho.as_str(), p.websocket, p.origem.clone()), ("GET", "/", false, None));
        let w = ler_pedido("GET /phone HTTP/1.1\r\nUpgrade: WebSocket\r\nOrigin: http://192.168.0.9:8787\r\n\r\n").unwrap();
        assert!(w.websocket && w.caminho == "/phone");
        assert!(ler_pedido("\u{16}\u{3}\u{1} lixo").is_none(), "TLS ou lixo não é HTTP");
        let r = String::from_utf8(resposta_web(&p)).unwrap();
        assert!(r.starts_with("HTTP/1.1 200 OK") && r.contains("text/html") && r.contains("script-src 'self'") && r.contains("/elo.js"));
        let apk = resposta_web_com(&ler_pedido("GET /elo.apk HTTP/1.1\r\n\r\n").unwrap(), || Some(b"PK\x03\x04apk".to_vec()));
        let cab = String::from_utf8_lossy(&apk);
        assert!(cab.starts_with("HTTP/1.1 200 OK") && cab.contains("application/vnd.android.package-archive") && cab.contains("filename=\"Elo.apk\"") && apk.ends_with(b"PK\x03\x04apk"));
        let sem = String::from_utf8(resposta_web_com(&ler_pedido("GET /elo.apk HTTP/1.1\r\n\r\n").unwrap(), || None)).unwrap();
        assert!(sem.starts_with("HTTP/1.1 404") && sem.contains("não veio neste pacote"));
        let js = String::from_utf8(resposta_web(&ler_pedido("GET /elo.js HTTP/1.1\r\n\r\n").unwrap())).unwrap();
        assert!(js.contains("text/javascript") && js.contains("type: 'hello'"));
        let head = String::from_utf8(resposta_web(&ler_pedido("HEAD / HTTP/1.1\r\n\r\n").unwrap())).unwrap();
        assert!(head.ends_with("\r\n\r\n"), "HEAD sem corpo");
        assert!(String::from_utf8(resposta_web(&ler_pedido("GET /../etc HTTP/1.1\r\n\r\n").unwrap())).unwrap().starts_with("HTTP/1.1 404"));
        assert!(String::from_utf8(resposta_web(&ler_pedido("POST / HTTP/1.1\r\n\r\n").unwrap())).unwrap().starts_with("HTTP/1.1 405"));
        assert!(origem_ok(None, "192.168.0.9", 8787));
        assert!(origem_ok(Some("http://192.168.0.9:8787"), "192.168.0.9", 8787));
        assert!(!origem_ok(Some("http://exemplo.com"), "192.168.0.9", 8787));
        assert!(!origem_ok(Some("http://192.168.0.9:8788"), "192.168.0.9", 8787));
    }

    #[test]
    fn qr_em_svg() {
        let s = qr_svg("elo://pair?h=1&p=2&s=3&k=4&v=1").unwrap();
        assert!(s.starts_with("<svg") && s.contains("<path") && !s.contains("elo://"));
    }

    #[test]
    fn ip_local_e_ipv4() {
        let ip = ip_local();
        assert!(!ip.is_unspecified());
    }
}
