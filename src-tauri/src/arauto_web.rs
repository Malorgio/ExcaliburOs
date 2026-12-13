//! Arauto pelo navegador (pedido do Felipe: "outro aparelho conectar no servidor como se tivesse um Arauto instalado,
//! como o Slack mobile"). Celular, tablet ou outro computador na mesma rede abre `http://<ip-deste-Mac>:<porta>/` — o QR
//! do convite leva a ela — e entra no servidor como um MEMBRO de verdade: id e chave Ed25519 próprios, criados e
//! guardados aqui (Cofre), com quem assina por ele. Para os outros computadores do servidor ele é um membro comum.
//!
//! As ações reaproveitam o Arauto inteiro: cada pedido roda dentro de `arauto::como(membro, …)`, então canais
//! privados, permissões e autoria são as mesmas do app (nada de uma segunda regra de permissão).
//!
//! Segurança (modelo das decisões #58 e #123): o convite leva um segredo de 128 bits no FRAGMENTO da URL
//! (não vai em cabeçalho nem em log), vale 15 minutos e o servidor recusa depois de 20 tentativas erradas em 10
//! minutos. Quem entra recebe um token de 256 bits que fica aqui só como SHA-256; o token vai no cabeçalho
//! `X-Arauto` (não em cookie: um site aberto em outra aba não consegue usar). **Na rede local a conexão do navegador
//! NÃO é cifrada** (página http://; o navegador não oferece criptografia sem HTTPS) — a tela de convite diz isso. Entre
//! computadores com o Excalibur, o Arauto continua cifrado (AES-256-GCM, decisão #153).
//! O servidor só existe com a rede do Arauto ligada (o Arauto aberto, ou "manter ligado" no convite: `ar_servir`).
use crate::arauto::{self, como};
use crate::arauto_eventos as ev;
use crate::arauto_perfil::{self as perfil, Perfil};
use crate::db::with;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::Ipv4Addr;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use zeroize::Zeroizing;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS ar_web(token TEXT PRIMARY KEY, server TEXT NOT NULL, member TEXT NOT NULL, name TEXT NOT NULL,
  created INTEGER NOT NULL, seen INTEGER NOT NULL);
";

const PORTAS: [u16; 4] = [8795, 8796, 8797, 8798];
const PRAZO_CONVITE_MS: i64 = 15 * 60 * 1000;
const MAX_FALHAS: u32 = 20;
const MAX_CORPO: usize = 64 * 1024;

type Chave = Zeroizing<[u8; 32]>;

#[derive(Clone)]
struct Convite {
    server: String,
    /// até quando vale (ms)
    ate: i64,
    /// link de retorno: o acesso (token guardado) que ele substitui; a pessoa volta a ser o mesmo membro
    volta: Option<String>,
}

struct Web {
    porta: u16,
    /// sha256(segredo) → convite
    convites: HashMap<[u8; 32], Convite>,
    /// segredo do Cofre de onde saem as chaves de quem entra: assim um convite aceito com o Cofre já trancado funciona
    semente: Chave,
    /// membro do navegador → chave privada (carregadas ao ligar, com o Cofre aberto)
    chaves: HashMap<String, Chave>,
    falhas: (u32, i64),
    tarefa: tauri::async_runtime::JoinHandle<()>,
}

static WEB: Mutex<Option<Web>> = Mutex::new(None);

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn com<T>(f: impl FnOnce(&mut Web) -> T) -> Option<T> {
    WEB.lock().ok()?.as_mut().map(f)
}

fn sha(b: &[u8]) -> [u8; 32] {
    Sha256::digest(b).into()
}

fn hexs(b: &[u8]) -> String {
    ev::hex(b)
}

fn cofre_web(membro: &str) -> String {
    format!("arauto.web.{membro}")
}

const COFRE_SEMENTE: &str = "arauto.web.semente";

/// Chave de assinatura de um membro do navegador: sai da semente e do id dele, sem gravar nada no Cofre ao entrar.
fn derivar(semente: &[u8; 32], membro: &str) -> Chave {
    let mut h = Sha256::new();
    h.update(semente);
    h.update(b"arauto.web.membro:");
    h.update(membro.as_bytes());
    Zeroizing::new(h.finalize().into())
}

/// A semente e as chaves de quem já entrou (as de antes da semente estão guardadas uma a uma no Cofre).
fn carregar_chaves(app: &AppHandle) -> Result<(Chave, HashMap<String, Chave>), String> {
    let semente = match crate::arauto_rede::cofre_ler(app, COFRE_SEMENTE)? {
        Some(s) => s,
        None => {
            let s: Chave = Zeroizing::new(rand::random());
            crate::arauto_rede::cofre_gravar(app, COFRE_SEMENTE, &s)?;
            s
        }
    };
    let membros: Vec<String> = with(app, |c| c.prepare("SELECT DISTINCT member FROM ar_web")?.query_map([], |r| r.get(0))?.collect())?;
    let mut chaves = HashMap::new();
    for m in membros {
        let k = crate::arauto_rede::cofre_ler(app, &cofre_web(&m))?.unwrap_or_else(|| derivar(&semente, &m));
        chaves.insert(m, k);
    }
    Ok((semente, chaves))
}

// ---------------------------------------------------------------- partes puras (testadas)

/// Pedido HTTP já lido: método, caminho, consulta e os cabeçalhos que importam.
#[derive(Debug, PartialEq)]
pub struct Pedido {
    pub metodo: String,
    pub caminho: String,
    pub consulta: HashMap<String, String>,
    pub token: Option<String>,
    pub origem: Option<String>,
    pub tamanho: usize,
}

/// Lê o cabeçalho (até a linha em branco). None se não for HTTP/1.x.
pub fn ler_cabecalho(cab: &str) -> Option<Pedido> {
    let mut linhas = cab.split("\r\n");
    let mut p = linhas.next()?.split(' ');
    let (metodo, alvo, versao) = (p.next()?, p.next()?, p.next()?);
    if !versao.starts_with("HTTP/1.") {
        return None;
    }
    let (caminho, q) = alvo.split_once('?').unwrap_or((alvo, ""));
    let consulta = q
        .split('&')
        .filter_map(|kv| kv.split_once('='))
        .map(|(k, v)| (k.to_string(), percent_encoding::percent_decode_str(&v.replace('+', " ")).decode_utf8_lossy().into_owned()))
        .collect();
    let (mut token, mut origem, mut tamanho) = (None, None, 0);
    for l in linhas.take_while(|l| !l.is_empty()) {
        let Some((k, v)) = l.split_once(':') else { continue };
        match k.trim().to_ascii_lowercase().as_str() {
            "x-arauto" => token = Some(v.trim().to_string()),
            "origin" => origem = Some(v.trim().to_string()),
            "content-length" => tamanho = v.trim().parse().unwrap_or(usize::MAX),
            _ => {}
        }
    }
    Some(Pedido { metodo: metodo.to_string(), caminho: caminho.to_string(), consulta, token, origem, tamanho })
}

/// Pedidos que mudam algo só da própria página (ou sem Origin, como apps nativos): outro site não posta aqui.
pub fn origem_ok(origem: Option<&str>, porta: u16) -> bool {
    origem.map_or(true, |o| o.starts_with("http://") && o.ends_with(&format!(":{porta}")) && !o[7..].contains('/'))
}

/// Nome de quem entra: sem controles, 1 a 40 caracteres.
pub fn nome_ok(n: &str) -> Option<String> {
    let t: String = n.chars().filter(|c| !c.is_control()).take(40).collect::<String>().trim().to_string();
    (!t.is_empty()).then_some(t)
}

/// Endereço que o QR leva: a página do Arauto com o segredo do convite no fragmento.
pub fn url_convite(ip: Ipv4Addr, porta: u16, segredo: &str) -> String {
    format!("http://{ip}:{porta}/#c={segredo}")
}

// ---------------------------------------------------------------- página

const PAGINA_HTML: &str = include_str!("arauto_web/index.html");
const PAGINA_JS: &str = include_str!("arauto_web/app.js");
const PAGINA_CSS: &str = include_str!("arauto_web/app.css");
// as mesmas regras de texto, o mesmo Markdown e os mesmos tokens de cor do app: uma fonte só
const APP_CORE: &str = include_str!("../../src/js/communication/arauto-core.js");
const APP_MD: &str = include_str!("../../src/js/md.js");
const APP_TOKENS: &str = include_str!("../../src/styles/tokens.css");

/// `pagina`: a porta, quando a resposta é a página (leva a CSP). A imagem no nome local é a sonda que confere se o aparelho
/// resolve `.local` antes de a página mudar para lá.
fn resposta(status: &str, tipo: &str, corpo: &[u8], pagina: Option<u16>) -> Vec<u8> {
    let csp = pagina.map_or(String::new(), |porta| {
        let local = crate::lan::nome_local().map_or(String::new(), |n| format!(" http://{n}:{porta}"));
        format!("Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:{local}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n")
    });
    let mut r = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {tipo}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n{csp}Connection: close\r\n\r\n",
        corpo.len()
    )
    .into_bytes();
    r.extend_from_slice(corpo);
    r
}

fn json_resp(status: &str, v: &Value) -> Vec<u8> {
    resposta(status, "application/json; charset=utf-8", v.to_string().as_bytes(), None)
}

fn erro(status: &str, msg: &str) -> Vec<u8> {
    json_resp(status, &json!({ "erro": msg }))
}

// ---------------------------------------------------------------- ligar e desligar (junto com a rede do Arauto)

/// Liga o servidor do navegador (idempotente). Chamado por `ar_net_start`.
pub async fn ligar(app: &AppHandle) -> Result<u16, String> {
    if let Some(p) = com(|w| w.porta) {
        return Ok(p);
    }
    let (semente, chaves) = carregar_chaves(app)?;
    let mut ouvinte = None;
    for p in PORTAS {
        if let Ok(l) = TcpListener::bind((Ipv4Addr::UNSPECIFIED, p)).await {
            ouvinte = Some((l, p));
            break;
        }
    }
    let (l, porta) = ouvinte.ok_or("Nenhuma porta livre para o Arauto pelo navegador (8795–8798).")?;
    let a = app.clone();
    let tarefa = tauri::async_runtime::spawn(async move {
        while let Ok((tcp, _)) = l.accept().await {
            let a2 = a.clone();
            tokio::spawn(async move {
                let _ = tokio::time::timeout(Duration::from_secs(40), atender(a2, tcp, porta)).await;
            });
        }
    });
    let mut g = WEB.lock().map_err(es)?;
    if let Some(w) = g.as_ref() {
        tarefa.abort();
        return Ok(w.porta);
    }
    *g = Some(Web { porta, convites: HashMap::new(), semente, chaves, falhas: (0, 0), tarefa });
    Ok(porta)
}

/// Desliga: para de escutar; convites e chaves saem da memória. Chamado por `ar_net_stop`.
pub fn desligar() {
    if let Ok(mut g) = WEB.lock() {
        if let Some(w) = g.take() {
            w.tarefa.abort();
        }
    }
}

/// Convite para o navegador do servidor `server`: (url, vale até, em ms). A rede já precisa estar ligada.
pub fn novo_convite(server: &str, ip: Ipv4Addr) -> Result<(String, i64), String> {
    criar_convite(server, ip, None)
}

fn criar_convite(server: &str, ip: Ipv4Addr, volta: Option<String>) -> Result<(String, i64), String> {
    let segredo: [u8; 16] = rand::random();
    let s = crate::lan::b64url(&segredo);
    let ate = arauto::agora_ms() + PRAZO_CONVITE_MS;
    let porta = com(|w| {
        w.convites.retain(|_, c| c.ate > arauto::agora_ms() && (volta.is_none() || c.volta != volta));
        w.convites.insert(sha(s.as_bytes()), Convite { server: server.to_string(), ate, volta });
        w.porta
    })
    .ok_or("O Arauto pelo navegador está desligado.")?;
    Ok((url_convite(ip, porta, &s), ate))
}

// ---------------------------------------------------------------- atender

async fn ler(tcp: &mut tokio::net::TcpStream) -> Option<(Pedido, Vec<u8>)> {
    let mut buf = Vec::with_capacity(4096);
    let mut tmp = [0u8; 4096];
    let fim = loop {
        let n = tcp.read(&mut tmp).await.ok()?;
        if n == 0 {
            return None;
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break i + 4;
        }
        if buf.len() > 16 * 1024 {
            return None;
        }
    };
    let p = ler_cabecalho(&String::from_utf8_lossy(&buf[..fim]))?;
    if p.tamanho > MAX_CORPO {
        return None;
    }
    let mut corpo = buf[fim..].to_vec();
    while corpo.len() < p.tamanho {
        let n = tcp.read(&mut tmp).await.ok()?;
        if n == 0 {
            return None;
        }
        corpo.extend_from_slice(&tmp[..n]);
    }
    corpo.truncate(p.tamanho);
    Some((p, corpo))
}

async fn atender(app: AppHandle, mut tcp: tokio::net::TcpStream, porta: u16) {
    let Some((p, corpo)) = ler(&mut tcp).await else { return };
    let r = rota(&app, &p, &corpo, porta).await;
    let _ = tcp.write_all(&r).await;
    let _ = tcp.shutdown().await;
}

async fn rota(app: &AppHandle, p: &Pedido, corpo: &[u8], porta: u16) -> Vec<u8> {
    match (p.metodo.as_str(), p.caminho.as_str()) {
        ("GET", "/" | "/index.html") => return resposta("200 OK", "text/html; charset=utf-8", PAGINA_HTML.as_bytes(), Some(porta)),
        ("GET", "/app.js") => return resposta("200 OK", "text/javascript; charset=utf-8", PAGINA_JS.as_bytes(), None),
        ("GET", c) if c.starts_with("/avatar/") => {
            // os mesmos robôs da conta do Excalibur; o nome é conferido antes de virar caminho
            let nome = c["/avatar/".len()..].strip_suffix(".svg").filter(|n| !n.is_empty() && crate::contas::avatar_valido(n));
            return match nome.and_then(|n| app.asset_resolver().get(format!("assets/avatares/{n}.svg"))) {
                Some(a) => resposta("200 OK", "image/svg+xml", &a.bytes, None),
                None => erro("404 Not Found", "Não encontrado."),
            };
        }
        ("GET", "/app/core.js") => return resposta("200 OK", "text/javascript; charset=utf-8", APP_CORE.as_bytes(), None),
        ("GET", "/app/md.js") => return resposta("200 OK", "text/javascript; charset=utf-8", APP_MD.as_bytes(), None),
        ("GET", "/app/tokens.css") => return resposta("200 OK", "text/css; charset=utf-8", APP_TOKENS.as_bytes(), None),
        ("GET", "/app.css") => return resposta("200 OK", "text/css; charset=utf-8", PAGINA_CSS.as_bytes(), None),
        _ => {}
    }
    if !p.caminho.starts_with("/api/") {
        return erro("404 Not Found", "Não encontrado.");
    }
    if !origem_ok(p.origem.as_deref(), porta) {
        return erro("403 Forbidden", "Origem não aceita.");
    }
    let corpo: Value = if corpo.is_empty() { Value::Null } else { serde_json::from_slice(corpo).unwrap_or(Value::Null) };
    if p.caminho == "/api/convite" && p.metodo == "POST" {
        return match ver_convite(app, &corpo) {
            Ok(v) => json_resp("200 OK", &v),
            Err(e) => erro("400 Bad Request", &e),
        };
    }
    if p.caminho == "/api/entrar" && p.metodo == "POST" {
        return match entrar(app, &corpo) {
            Ok(v) => json_resp("200 OK", &v),
            Err(e) => erro("400 Bad Request", &e),
        };
    }
    // daqui em diante: só com token válido
    let Some((server, membro, nome)) = p.token.as_deref().and_then(|t| sessao(app, t).ok().flatten()) else {
        return erro("401 Unauthorized", "Acesso expirado ou removido. Peça um convite novo.");
    };
    if p.caminho == "/api/esperar" {
        // espera longa: devolve quando o servidor muda (ou em 25 s), para a página atualizar sem consultar sem parar
        let marca: i64 = p.consulta.get("marca").and_then(|m| m.parse().ok()).unwrap_or(-1);
        for _ in 0..50 {
            let atual = with(app, |c| Ok(ev::marca(c, &server).unwrap_or(0))).unwrap_or(0);
            if atual != marca {
                return json_resp("200 OK", &json!({ "marca": atual }));
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
            if com(|_| ()).is_none() {
                break;
            }
        }
        return json_resp("200 OK", &json!({ "marca": marca }));
    }
    let res = acao(app, p, &corpo, &server, &membro, &nome);
    match res {
        Ok(v) => json_resp("200 OK", &v),
        Err(e) => erro("400 Bad Request", &e),
    }
}

fn sessao(app: &AppHandle, token: &str) -> Result<Option<(String, String, String)>, String> {
    if token.len() > 100 {
        return Ok(None);
    }
    let h = hexs(&sha(token.as_bytes()));
    with(app, |c| {
        let r: Option<(String, String, String)> = c
            .query_row("SELECT server, member, name FROM ar_web WHERE token=?1", [&h], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .optional()?;
        if r.is_some() {
            c.execute("UPDATE ar_web SET seen=?2 WHERE token=?1", params![h, arauto::agora_ms()])?;
        }
        Ok(r)
    })
}

/// Confere o segredo do convite, com limite de falhas.
fn convite_valido(corpo: &Value) -> Result<Convite, String> {
    let segredo = corpo["c"].as_str().unwrap_or("");
    let agora = arauto::agora_ms();
    com(|w| {
        if agora - w.falhas.1 > 10 * 60 * 1000 {
            w.falhas = (0, agora);
        }
        if w.falhas.0 >= MAX_FALHAS {
            return Err("Muitas tentativas. Espere alguns minutos e peça um convite novo.".to_string());
        }
        match w.convites.get(&sha(segredo.as_bytes())) {
            Some(c) if c.ate > agora && !segredo.is_empty() => Ok(c.clone()),
            _ => {
                w.falhas.0 += 1;
                Err("Convite inválido ou vencido. Peça um convite novo a quem está no servidor.".to_string())
            }
        }
    })
    .ok_or("O Arauto deste computador está fechado.")?
}

/// Quem já entrou por este acesso: (membro, nome).
fn de_volta(c: &Connection, token: &str) -> Result<(String, String), String> {
    c.query_row("SELECT member, name FROM ar_web WHERE token=?1", [token], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(es)?
        .ok_or_else(|| "Este link de retorno não vale mais. Peça um convite novo.".into())
}

fn no_banco<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    with(app, |c| Ok(f(c)))?
}

/// O que a tela de entrada mostra antes de a pessoa entrar: só para quem tem o segredo do convite.
fn ver_convite(app: &AppHandle, corpo: &Value) -> Result<Value, String> {
    let cv = convite_valido(corpo)?;
    let mut v = no_banco(app, |c| {
        let dono = arauto::eu(c).map_err(es)?;
        let nome = |q: &str, p: &[&dyn rusqlite::ToSql]| -> Result<String, String> { Ok(c.query_row(q, p, |r| r.get(0)).optional().map_err(es)?.unwrap_or_default()) };
        let servidor = nome("SELECT name FROM ar_servers WHERE id=?1", &[&cv.server])?;
        let quem = nome("SELECT name FROM ar_members WHERE server=?1 AND id=?2", &[&cv.server, &dono])?;
        let pessoas: i64 = c.query_row("SELECT COUNT(*) FROM ar_members WHERE server=?1", [&cv.server], |r| r.get(0)).map_err(es)?;
        let mut v = json!({ "id": cv.server, "servidor": servidor, "cara": perfil::cara(c, &cv.server), "quem": quem, "perfil": perfil::ler(c, &cv.server, &dono), "pessoas": pessoas });
        // o avatar basta: cargo e contatos de quem convidou só para quem já entrou
        v["perfil"] = json!({ "avatar": v["perfil"]["avatar"], "color": v["perfil"]["color"] });
        if let Some(t) = &cv.volta {
            let (membro, nome) = de_volta(c, t)?;
            let p = perfil::ler(c, &cv.server, &membro);
            v["volta"] = json!({ "name": nome, "avatar": p.avatar, "color": p.color });
        }
        Ok(v)
    })?;
    v["local"] = json!(crate::lan::nome_local());
    Ok(v)
}

/// Lê o perfil que a pessoa escreveu no navegador. E-mail e telefone são opcionais e aparecem para a equipe.
fn perfil_da_web(corpo: &Value) -> Result<Perfil, String> {
    let t = |k: &str| corpo[k].as_str().unwrap_or("");
    crate::conta::clean_email(t("email"))?;
    crate::conta::clean_phone(t("phone"))?;
    Ok(perfil::de_evento(corpo))
}

/// Entra pelo convite: cria o membro do navegador ou, no link de retorno, devolve o acesso ao mesmo membro.
fn entrar(app: &AppHandle, corpo: &Value) -> Result<Value, String> {
    let cv = convite_valido(corpo)?;
    let (server, agora) = (cv.server, arauto::agora_ms());
    let token = crate::lan::b64url(&rand::random::<[u8; 32]>());
    let novo = hexs(&sha(token.as_bytes()));
    if let Some(antigo) = cv.volta {
        let membro = no_banco(app, |c| trocar_acesso(c, &antigo, &novo, agora))?;
        com(|w| {
            w.convites.retain(|_, c| c.volta.as_ref() != Some(&antigo)); // vale uma vez
            if !w.chaves.contains_key(&membro) {
                let k = derivar(&w.semente, &membro);
                w.chaves.insert(membro.clone(), k);
            }
        });
        return Ok(json!({ "token": token, "member": membro }));
    }
    let nome = nome_ok(corpo["nome"].as_str().unwrap_or("")).ok_or("Escreva o seu nome.")?;
    let p = perfil_da_web(corpo)?;
    let membro = arauto::novo_id();
    let k = com(|w| derivar(&w.semente, &membro)).ok_or("O Arauto deste computador está fechado.")?;
    no_banco(app, |c| {
        registrar_membro(c, &server, &membro, &nome, &p, &k)?;
        c.execute("INSERT INTO ar_web(token, server, member, name, created, seen) VALUES(?1, ?2, ?3, ?4, ?5, ?5)", params![novo, server, membro, nome, agora]).map_err(es)?;
        Ok(())
    })?;
    com(|w| w.chaves.insert(membro.clone(), k));
    avisar(app, &server);
    Ok(json!({ "token": token, "member": membro }))
}

/// Link de retorno: o acesso antigo deixa de valer e o novo aponta para o mesmo membro.
fn trocar_acesso(c: &Connection, antigo: &str, novo: &str, agora: i64) -> Result<String, String> {
    let (membro, _) = de_volta(c, antigo)?;
    c.execute("UPDATE ar_web SET token=?2, seen=?3 WHERE token=?1", params![antigo, novo, agora]).map_err(es)?;
    Ok(membro)
}

/// "Sair deste aparelho": o token deixa de valer, mas o registro fica (com um que ninguém conhece) para quem hospeda
/// poder gerar um link de retorno. `seen` negativo = saiu.
fn fechar_acesso(c: &Connection, token: &str) -> Result<(), String> {
    c.execute("UPDATE ar_web SET token=?2, seen=-?3 WHERE token=?1", params![token, hexs(&rand::random::<[u8; 32]>()), arauto::agora_ms()]).map_err(es)?;
    Ok(())
}

/// Membros com o navegador aberto agora (a espera longa renova `seen` a cada 25 s).
pub fn online(app: &AppHandle, server: &str) -> Vec<String> {
    if com(|_| ()).is_none() {
        return Vec::new();
    }
    with(app, |c| c.prepare("SELECT DISTINCT member FROM ar_web WHERE server=?1 AND seen>?2")?.query_map(params![server, arauto::agora_ms() - 45_000], |r| r.get(0))?.collect()).unwrap_or_default()
}

/// Evento `member` do membro do navegador, assinado com a chave dele.
fn registrar_membro(c: &Connection, server: &str, membro: &str, nome: &str, p: &Perfil, k: &[u8; 32]) -> Result<(), String> {
    como(membro, || {
        let e = ev::registrar(c, server, "member", None, "", perfil::corpo(nome, &ev::publica(k), p))?;
        ev::aplicar_local(c, &e)?;
        ev::assinar_pendentes(c, k).map(|_| ())
    })
}

fn chave_de(membro: &str) -> Result<Chave, String> {
    com(|w| w.chaves.get(membro).cloned()).flatten().ok_or_else(|| "Este aparelho não tem mais acesso: peça um convite novo.".into())
}

/// Avisa a rede (sincronizar com os outros computadores) e a tela do Arauto deste Mac.
fn avisar(app: &AppHandle, server: &str) {
    crate::arauto_rede::mudou(app);
    let _ = app.emit("arauto", json!({ "tipo": "mudou", "server": server, "erro": null }));
}

fn acao(app: &AppHandle, p: &Pedido, corpo: &Value, server: &str, membro: &str, nome: &str) -> Result<Value, String> {
    let s = |k: &str| corpo[k].as_str().unwrap_or("").to_string();
    let escrita = p.metodo == "POST";
    let k = if escrita { Some(chave_de(membro)?) } else { None };
    let canal_do_servidor = |c: &Connection, canal: &str| -> Result<(), String> {
        let s2: Option<String> = c.query_row("SELECT server FROM ar_channels WHERE id=?1", [canal], |r| r.get(0)).optional().map_err(es)?;
        if s2.as_deref() == Some(server) { Ok(()) } else { Err("Canal não encontrado.".into()) }
    };
    let mensagem_do_servidor = |c: &Connection, id: &str| -> Result<(), String> {
        let canal: String = c.query_row("SELECT channel FROM ar_messages WHERE id=?1", [id], |r| r.get(0)).optional().map_err(es)?.ok_or("Mensagem não encontrada.")?;
        canal_do_servidor(c, &canal)
    };
    let v = with(app, |c| {
        Ok(como(membro, || -> Result<Value, String> {
            let v = match (p.metodo.as_str(), p.caminho.as_str()) {
                ("GET", "/api/estado") => {
                    let mut v = serde_json::to_value(arauto::visao_servidor(c, server)?).map_err(es)?;
                    v["eu"] = serde_json::to_value(perfil::ler(c, server, membro)).map_err(es)?;
                    v["eu"]["id"] = json!(membro);
                    v["eu"]["name"] = json!(nome);
                    v["marca"] = json!(ev::marca(c, server)?);
                    v
                }
                ("GET", "/api/mensagens") => {
                    let canal = p.consulta.get("canal").cloned().unwrap_or_default();
                    canal_do_servidor(c, &canal)?;
                    let antes = p.consulta.get("antes").and_then(|a| a.parse().ok());
                    let lista = arauto::mensagens(c, &canal, antes)?;
                    // a página diz quando está à vista: aba escondida não marca como lido
                    if antes.is_none() && p.consulta.get("lido").is_some_and(|l| l == "1") {
                        arauto::lido_web(c, &canal, membro)?;
                    }
                    serde_json::to_value(lista).map_err(es)?
                }
                ("GET", "/api/fio") => {
                    let id = p.consulta.get("id").cloned().unwrap_or_default();
                    mensagem_do_servidor(c, &id)?;
                    serde_json::to_value(arauto::fio(c, &id)?).map_err(es)?
                }
                ("POST", "/api/direta") => {
                    let outro = s("membro");
                    json!({ "canal": arauto::abrir_dm(c, server, &[outro])? })
                }
                ("POST", "/api/editar") => {
                    let id = s("id");
                    mensagem_do_servidor(c, &id)?;
                    serde_json::to_value(arauto::editar(c, &id, &s("texto"))?).map_err(es)?
                }
                ("POST", "/api/apagar") => {
                    let id = s("id");
                    mensagem_do_servidor(c, &id)?;
                    arauto::apagar(c, &id)?;
                    json!({ "ok": true })
                }
                ("POST", "/api/perfil") => {
                    let novo = nome_ok(&s("nome")).ok_or("Escreva o seu nome.")?;
                    let pf = perfil_da_web(corpo)?;
                    registrar_membro(c, server, membro, &novo, &pf, k.as_ref().ok_or("Não encontrado.")?)?;
                    c.execute("UPDATE ar_web SET name=?2 WHERE member=?1", params![membro, novo]).map_err(es)?;
                    json!({ "ok": true })
                }
                ("POST", "/api/enviar") => {
                    let canal = s("canal");
                    canal_do_servidor(c, &canal)?;
                    let pai = corpo["pai"].as_str();
                    serde_json::to_value(arauto::enviar(c, &canal, &s("texto"), pai)?).map_err(es)?
                }
                ("POST", "/api/reagir") => {
                    let id = s("id");
                    mensagem_do_servidor(c, &id)?;
                    serde_json::to_value(arauto::reagir(c, &id, &s("emoji"))?).map_err(es)?
                }
                ("POST", "/api/sair") => {
                    fechar_acesso(c, &hexs(&sha(p.token.as_deref().unwrap_or("").as_bytes())))?;
                    json!({ "ok": true })
                }
                _ => return Err("Não encontrado.".into()),
            };
            if let Some(k) = &k {
                ev::assinar_pendentes(c, k)?;
            }
            Ok(v)
        }))
    })??;
    if escrita {
        avisar(app, server);
    }
    Ok(v)
}

// ---------------------------------------------------------------- comandos da tela deste Mac

#[derive(serde::Serialize)]
pub struct Aparelho {
    pub id: String,
    pub name: String,
    pub created: i64,
    pub seen: i64,
    /// a pessoa saiu: o acesso não vale mais, mas dá para gerar um link de retorno
    pub out: bool,
}

/// Aparelhos que entraram pelo navegador neste servidor.
#[tauri::command]
pub fn ar_web_devices(app: AppHandle, server: String) -> Result<Vec<Aparelho>, String> {
    with(&app, |c| {
        let mut st = c.prepare("SELECT substr(token,1,16), name, created, seen FROM ar_web WHERE server=?1 ORDER BY abs(seen) DESC")?;
        let r = st.query_map([&server], |r| Ok(Aparelho { id: r.get(0)?, name: r.get(1)?, created: r.get(2)?, seen: r.get::<_, i64>(3)?.abs(), out: r.get::<_, i64>(3)? < 0 }))?;
        r.collect()
    })
}

/// Tira o acesso de um aparelho (o membro continua no histórico; o aparelho não entra mais).
#[tauri::command]
pub fn ar_web_revoke(app: AppHandle, server: String, id: String) -> Result<(), String> {
    if id.len() != 16 || !id.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Aparelho inválido.".into());
    }
    with(&app, |c| c.execute("DELETE FROM ar_web WHERE server=?1 AND substr(token,1,16)=?2", params![server, id]).map(|_| ()))
}

#[derive(serde::Serialize)]
pub struct Retorno {
    pub web: String,
    pub svg: String,
    pub expires: i64,
}

/// Link de retorno para um aparelho: quem perdeu o acesso volta como a mesma pessoa, em vez de virar um segundo membro.
/// Vale 15 minutos e uma vez; o acesso antigo daquele aparelho deixa de valer quando ele é usado.
#[tauri::command]
pub async fn ar_web_return(app: AppHandle, server: String, id: String) -> Result<Retorno, String> {
    if id.len() != 16 || !id.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Aparelho inválido.".into());
    }
    let token: String = no_banco(&app, |c| {
        c.query_row("SELECT token FROM ar_web WHERE server=?1 AND substr(token,1,16)=?2", params![server, id], |r| r.get(0)).optional().map_err(es)?.ok_or_else(|| "Aparelho não encontrado.".into())
    })?;
    if com(|_| ()).is_none() {
        crate::arauto_rede::ar_net_start(app.clone(), None).await?;
        ligar(&app).await?;
    }
    let ip = crate::lan::ip_local();
    if ip.is_loopback() {
        return Err("Sem rede local: conecte este computador ao Wi‑Fi ou ao cabo.".into());
    }
    let (web, expires) = criar_convite(&server, ip, Some(token))?;
    Ok(Retorno { svg: crate::lan::qr_svg(&web)?, web, expires })
}

// ---------------------------------------------------------------- autoteste: um "celular" de verdade pela rede

/// Faz o papel de um celular: baixa a página, tenta entrar errado, entra com o convite, lê canais e manda uma mensagem.
/// Só existe no build de autoteste.
#[tauri::command]
pub async fn ar_web_teste(url: String) -> Result<String, String> {
    #[cfg(not(feature = "selftest"))]
    {
        let _ = url;
        Err("Só existe no autoteste.".into())
    }
    #[cfg(feature = "selftest")]
    teste::celular(&url).await
}

#[cfg(feature = "selftest")]
mod teste {
    use super::*;

    async fn pedir(porta: u16, metodo: &str, caminho: &str, token: Option<&str>, origem: Option<&str>, corpo: Option<&Value>) -> Result<(u16, String), String> {
        let mut t = tokio::net::TcpStream::connect(("127.0.0.1", porta)).await.map_err(es)?;
        let b = corpo.map(|v| v.to_string()).unwrap_or_default();
        let mut cab = format!("{metodo} {caminho} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: {}\r\n", b.len());
        if let Some(t) = token {
            cab += &format!("X-Arauto: {t}\r\n");
        }
        if let Some(o) = origem {
            cab += &format!("Origin: {o}\r\n");
        }
        t.write_all(format!("{cab}\r\n{b}").as_bytes()).await.map_err(es)?;
        let mut r = String::new();
        tokio::time::timeout(Duration::from_secs(5), t.read_to_string(&mut r)).await.map_err(|_| "sem resposta")?.map_err(es)?;
        let status = r.split(' ').nth(1).and_then(|x| x.parse().ok()).unwrap_or(0);
        Ok((status, r.split_once("\r\n\r\n").map(|x| x.1.to_string()).unwrap_or_default()))
    }

    pub async fn celular(url: &str) -> Result<String, String> {
        let porta: u16 = url.split("://").nth(1).and_then(|r| r.split(['/', '#']).next()).and_then(|h| h.rsplit(':').next()).and_then(|p| p.parse().ok()).ok_or("URL sem porta")?;
        let segredo = url.split("#c=").nth(1).ok_or("URL sem segredo")?;
        let (st, pag) = pedir(porta, "GET", "/", None, None, None).await?;
        if st != 200 || !pag.contains("/app.js") {
            return Err(format!("página: {st}"));
        }
        for (c, tem) in [("/app/core.js", "export const iniciais"), ("/app/md.js", "renderMarkdown"), ("/app/tokens.css", "--ac-fill"), ("/avatar/robo-2.svg", "<svg")] {
            let (st, r) = pedir(porta, "GET", c, None, None, None).await?;
            if st != 200 || !r.contains(tem) {
                return Err(format!("{c}: {st}"));
            }
        }
        if pedir(porta, "GET", "/avatar/../js/app.svg", None, None, None).await?.0 != 404 {
            return Err("avatar fora da lista deveria dar 404".into());
        }
        let (st, r) = pedir(porta, "POST", "/api/convite", None, None, Some(&json!({ "c": segredo }))).await?;
        let cv: Value = serde_json::from_str(&r).map_err(es)?;
        if st != 200 || cv["servidor"].as_str().unwrap_or("").is_empty() || cv["perfil"].get("email").is_some() {
            return Err(format!("convite: {st} {r}"));
        }
        if cv.get("volta").is_some() {
            // link de retorno: entra sem nome e volta a ser o mesmo membro; na segunda vez o link não vale
            let (st, r) = pedir(porta, "POST", "/api/entrar", None, None, Some(&json!({ "c": segredo }))).await?;
            let v: Value = serde_json::from_str(&r).map_err(es)?;
            if pedir(porta, "POST", "/api/entrar", None, None, Some(&json!({ "c": segredo }))).await?.0 != 400 {
                return Err("o link de retorno valeu duas vezes".into());
            }
            return v["member"].as_str().map(String::from).ok_or(format!("volta: {st} {r}"));
        }
        let (st, _) = pedir(porta, "POST", "/api/entrar", None, None, Some(&json!({ "c": "errado", "nome": "Intruso" }))).await?;
        if st != 400 {
            return Err(format!("segredo errado deveria ser recusado: {st}"));
        }
        let (st, _) = pedir(porta, "POST", "/api/entrar", None, Some("http://site-de-fora.com"), Some(&json!({ "c": segredo, "nome": "X" }))).await?;
        if st != 403 {
            return Err(format!("outro site deveria ser barrado: {st}"));
        }
        let (st, r) = pedir(porta, "POST", "/api/entrar", None, None, Some(&json!({ "c": segredo, "nome": "Celular", "avatar": "robo-4" }))).await?;
        let v: Value = serde_json::from_str(&r).map_err(es)?;
        let token = v["token"].as_str().ok_or(format!("entrar: {st} {r}"))?.to_string();
        let (_, r) = pedir(porta, "GET", "/api/estado", Some(&token), None, None).await?;
        let est: Value = serde_json::from_str(&r).map_err(es)?;
        let geral = est["channels"].as_array().and_then(|l| l.iter().find(|c| c["kind"] == "public")).and_then(|c| c["id"].as_str()).ok_or(format!("estado: {r}"))?.to_string();
        let (st, r) = pedir(porta, "POST", "/api/enviar", Some(&token), None, Some(&json!({ "canal": geral, "texto": "Oi do celular de teste" }))).await?;
        if st != 200 {
            return Err(format!("enviar: {st} {r}"));
        }
        let pai: Value = serde_json::from_str(&r).map_err(es)?;
        let id = pai["id"].as_str().unwrap_or("").to_string();
        // perfil, fio e conversa direta
        let post = |c: &'static str, b: Value| {
            let t = token.clone();
            async move {
                let (st, r) = pedir(porta, "POST", c, Some(&t), None, Some(&b)).await?;
                if st == 200 { serde_json::from_str::<Value>(&r).map_err(es) } else { Err(format!("{c}: {st} {r}")) }
            }
        };
        post("/api/perfil", json!({ "nome": "Celular de teste", "avatar": "robo-4", "role": "Campo", "email": "cel@exemplo.com" })).await?;
        if post("/api/perfil", json!({ "nome": "Celular de teste", "email": "não é e-mail" })).await.is_ok() {
            return Err("e-mail inválido foi aceito".into());
        }
        post("/api/enviar", json!({ "canal": geral, "texto": "no fio", "pai": id })).await?;
        let (_, r) = pedir(porta, "GET", &format!("/api/fio?id={id}"), Some(&token), None, None).await?;
        if serde_json::from_str::<Value>(&r).ok().and_then(|v| v.as_array().map(Vec::len)) != Some(2) {
            return Err(format!("fio: {r}"));
        }
        let dono = est["members"].as_array().and_then(|l| l.iter().find(|m| m["me"] == false)).and_then(|m| m["id"].as_str()).unwrap_or("").to_string();
        let d = post("/api/direta", json!({ "membro": dono })).await?;
        post("/api/enviar", json!({ "canal": d["canal"], "texto": "oi em particular" })).await?;
        post("/api/sair", json!({})).await?;
        if pedir(porta, "GET", "/api/estado", Some(&token), None, None).await?.0 != 401 {
            return Err("o acesso continuou depois de sair".into());
        }
        let (st, _) = pedir(porta, "GET", "/api/estado", Some("token-falso"), None, None).await?;
        if st != 401 {
            return Err(format!("token falso deveria dar 401: {st}"));
        }
        Ok(geral)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cabecalho_e_origem() {
        let p = ler_cabecalho("POST /api/enviar?x=1&canal=a%20b HTTP/1.1\r\nHost: x\r\nX-Arauto: tok\r\nOrigin: http://192.168.0.5:8795\r\nContent-Length: 12\r\n\r\n").unwrap();
        assert_eq!((p.metodo.as_str(), p.caminho.as_str(), p.tamanho), ("POST", "/api/enviar", 12));
        assert_eq!(p.consulta["canal"], "a b");
        assert_eq!(p.token.as_deref(), Some("tok"));
        assert!(origem_ok(p.origem.as_deref(), 8795));
        assert!(origem_ok(None, 8795), "sem Origin (app nativo, curl)");
        assert!(!origem_ok(Some("https://site-mal.com"), 8795));
        assert!(!origem_ok(Some("http://192.168.0.5:8796"), 8795), "outra porta");
        assert!(!origem_ok(Some("http://evil.com/x:8795"), 8795));
        assert!(ler_cabecalho("GET / SMTP/1.0\r\n\r\n").is_none());
        assert_eq!(ler_cabecalho("GET / HTTP/1.1\r\nContent-Length: lixo\r\n\r\n").unwrap().tamanho, usize::MAX, "tamanho inválido é recusado depois");
    }

    #[test]
    fn chave_do_membro_sai_da_semente() {
        let (a, b) = ([7u8; 32], [8u8; 32]);
        assert_eq!(*derivar(&a, "m1"), *derivar(&a, "m1"), "a mesma depois de reabrir");
        assert_ne!(*derivar(&a, "m1"), *derivar(&a, "m2"));
        assert_ne!(*derivar(&a, "m1"), *derivar(&b, "m1"));
    }

    #[test]
    fn nome_e_url() {
        assert_eq!(nome_ok("  Ana\u{7} Paula  ").as_deref(), Some("Ana Paula"));
        assert_eq!(nome_ok("   "), None);
        assert_eq!(nome_ok(&"x".repeat(90)).unwrap().len(), 40);
        assert_eq!(url_convite(Ipv4Addr::new(192, 168, 0, 5), 8795, "abc"), "http://192.168.0.5:8795/#c=abc");
    }

    #[test]
    fn membro_do_navegador_assina_e_age_como_ele() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(crate::arauto::SCHEMA).unwrap();
        c.execute_batch(SCHEMA).unwrap();
        let s = crate::arauto::criar_servidor(&c, "Equipe", "Felipe").unwrap();
        let k_dono: [u8; 32] = rand::random();
        ev::garantir_membro(&c, &s, &k_dono).unwrap();
        ev::assinar_pendentes(&c, &k_dono).unwrap();
        let dono = crate::arauto::eu(&c).unwrap();
        // entra pelo navegador
        let web = crate::arauto::novo_id();
        let k: [u8; 32] = rand::random();
        let p = Perfil { avatar: "robo-2".into(), role: "Vendas".into(), ..Default::default() };
        registrar_membro(&c, &s, &web, "Celular da Ana", &p, &k).unwrap();
        let geral = crate::arauto::visao_servidor(&c, &s).unwrap().channels.into_iter().find(|x| x.kind == "public").unwrap().id;
        let m = como(&web, || crate::arauto::enviar(&c, &geral, "oi do celular", None)).unwrap();
        como(&web, || ev::assinar_pendentes(&c, &k)).unwrap();
        assert_eq!(m.author, web, "autor é o membro do navegador");
        assert_eq!(crate::arauto::eu(&c).unwrap(), dono, "fora do `como`, volta a ser o dono");
        let v = crate::arauto::visao_servidor(&c, &s).unwrap();
        assert!(v.members.iter().any(|x| x.id == web && x.name == "Celular da Ana" && x.perfil == p));
        // não lidas do navegador: contam só o que chegou depois de ele ler, sem mexer no lido do dono
        let d = crate::arauto::enviar(&c, &geral, "oi do dono", None).unwrap();
        let nao_lidas = |c: &Connection| como(&web, || crate::arauto::visao_servidor(c, &s)).unwrap().channels.iter().find(|x| x.id == geral).unwrap().unread;
        assert_eq!((nao_lidas(&c), d.mine), (1, true));
        crate::arauto::lido_web(&c, &geral, &web).unwrap();
        assert_eq!(nao_lidas(&c), 0);
        // os eventos do navegador estão assinados com a chave dele (os outros computadores verificam)
        let sem: i64 = c.query_row("SELECT COUNT(*) FROM ar_events WHERE author=?1 AND sig IS NULL", [&web], |r| r.get(0)).unwrap();
        assert_eq!(sem, 0);
        let (body, sig): (String, String) = c.query_row("SELECT body, sig FROM ar_events WHERE author=?1 AND kind='msg'", [&web], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert!(body.contains("oi do celular") && !sig.is_empty());
    }

    #[test]
    fn sair_e_voltar_e_a_mesma_pessoa() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute("INSERT INTO ar_web VALUES('velho', 's', 'ana', 'Ana', 1, 1)", []).unwrap();
        fechar_acesso(&c, "velho").unwrap();
        assert!(de_volta(&c, "velho").is_err(), "o token de quem saiu não vale mais");
        let (guardado, seen): (String, i64) = c.query_row("SELECT token, seen FROM ar_web", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert!(seen < 0 && guardado.len() == 64);
        assert_eq!(trocar_acesso(&c, &guardado, "novo", 9).unwrap(), "ana");
        assert!(trocar_acesso(&c, &guardado, "outro", 9).is_err(), "o link de retorno vale uma vez");
        let n: i64 = c.query_row("SELECT COUNT(*) FROM ar_web WHERE token='novo' AND seen=9", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
    }
}
