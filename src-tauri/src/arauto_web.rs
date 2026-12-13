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

struct Web {
    porta: u16,
    /// sha256(segredo) → (servidor, expira em ms)
    convites: HashMap<[u8; 32], (String, i64)>,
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

fn resposta(status: &str, tipo: &str, corpo: &[u8], pagina: bool) -> Vec<u8> {
    let csp = if pagina {
        "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n"
    } else {
        ""
    };
    let mut r = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {tipo}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n{csp}Connection: close\r\n\r\n",
        corpo.len()
    )
    .into_bytes();
    r.extend_from_slice(corpo);
    r
}

fn json_resp(status: &str, v: &Value) -> Vec<u8> {
    resposta(status, "application/json; charset=utf-8", v.to_string().as_bytes(), false)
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
    let segredo: [u8; 16] = rand::random();
    let s = crate::lan::b64url(&segredo);
    let ate = arauto::agora_ms() + PRAZO_CONVITE_MS;
    let porta = com(|w| {
        w.convites.retain(|_, (_, exp)| *exp > arauto::agora_ms());
        w.convites.insert(sha(s.as_bytes()), (server.to_string(), ate));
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
        ("GET", "/" | "/index.html") => return resposta("200 OK", "text/html; charset=utf-8", PAGINA_HTML.as_bytes(), true),
        ("GET", "/app.js") => return resposta("200 OK", "text/javascript; charset=utf-8", PAGINA_JS.as_bytes(), false),
        ("GET", "/app.css") => return resposta("200 OK", "text/css; charset=utf-8", PAGINA_CSS.as_bytes(), false),
        _ => {}
    }
    if !p.caminho.starts_with("/api/") {
        return erro("404 Not Found", "Não encontrado.");
    }
    if !origem_ok(p.origem.as_deref(), porta) {
        return erro("403 Forbidden", "Origem não aceita.");
    }
    let corpo: Value = if corpo.is_empty() { Value::Null } else { serde_json::from_slice(corpo).unwrap_or(Value::Null) };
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

/// Confere o segredo do convite (com limite de falhas) e cria o membro do navegador.
fn entrar(app: &AppHandle, corpo: &Value) -> Result<Value, String> {
    let segredo = corpo["c"].as_str().unwrap_or("");
    let nome = nome_ok(corpo["nome"].as_str().unwrap_or("")).ok_or("Escreva o seu nome.")?;
    let agora = arauto::agora_ms();
    let server = com(|w| {
        if agora - w.falhas.1 > 10 * 60 * 1000 {
            w.falhas = (0, agora);
        }
        if w.falhas.0 >= MAX_FALHAS {
            return Err("Muitas tentativas. Espere alguns minutos e peça um convite novo.".to_string());
        }
        match w.convites.get(&sha(segredo.as_bytes())) {
            Some((s, exp)) if *exp > agora && !segredo.is_empty() => Ok(s.clone()),
            _ => {
                w.falhas.0 += 1;
                Err("Convite inválido ou vencido. Peça um convite novo a quem está no servidor.".to_string())
            }
        }
    })
    .ok_or("O Arauto deste computador está fechado.")??;
    let membro = arauto::novo_id();
    let k = com(|w| derivar(&w.semente, &membro)).ok_or("O Arauto deste computador está fechado.")?;
    let token = crate::lan::b64url(&rand::random::<[u8; 32]>());
    with(app, |c| {
        let r = registrar_membro(c, &server, &membro, &nome, &k);
        if let Err(e) = r {
            return Ok(Err(e));
        }
        c.execute("INSERT INTO ar_web(token, server, member, name, created, seen) VALUES(?1, ?2, ?3, ?4, ?5, ?5)", params![hexs(&sha(token.as_bytes())), server, membro, nome, agora])?;
        Ok(Ok(()))
    })??;
    com(|w| w.chaves.insert(membro.clone(), k));
    avisar(app, &server);
    Ok(json!({ "token": token, "member": membro }))
}

/// Evento `member` do membro do navegador, assinado com a chave dele.
fn registrar_membro(c: &Connection, server: &str, membro: &str, nome: &str, k: &[u8; 32]) -> Result<(), String> {
    como(membro, || {
        let e = ev::registrar(c, server, "member", None, "", json!({ "name": nome, "pubkey": ev::publica(k) }))?;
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
    let v = with(app, |c| {
        Ok(como(membro, || -> Result<Value, String> {
            let v = match (p.metodo.as_str(), p.caminho.as_str()) {
                ("GET", "/api/estado") => {
                    let mut v = serde_json::to_value(arauto::visao_servidor(c, server)?).map_err(es)?;
                    v["eu"] = json!({ "id": membro, "name": nome });
                    v["marca"] = json!(ev::marca(c, server)?);
                    v
                }
                ("GET", "/api/mensagens") => {
                    let canal = p.consulta.get("canal").cloned().unwrap_or_default();
                    canal_do_servidor(c, &canal)?;
                    let antes = p.consulta.get("antes").and_then(|a| a.parse().ok());
                    serde_json::to_value(arauto::mensagens(c, &canal, antes)?).map_err(es)?
                }
                ("POST", "/api/enviar") => {
                    let canal = s("canal");
                    canal_do_servidor(c, &canal)?;
                    let pai = corpo["pai"].as_str();
                    serde_json::to_value(arauto::enviar(c, &canal, &s("texto"), pai)?).map_err(es)?
                }
                ("POST", "/api/reagir") => {
                    let id = s("id");
                    let canal: String = c.query_row("SELECT channel FROM ar_messages WHERE id=?1", [&id], |r| r.get(0)).optional().map_err(es)?.ok_or("Mensagem não encontrada.")?;
                    canal_do_servidor(c, &canal)?;
                    serde_json::to_value(arauto::reagir(c, &id, &s("emoji"))?).map_err(es)?
                }
                ("POST", "/api/sair") => {
                    c.execute("DELETE FROM ar_web WHERE token=?1", [hexs(&sha(p.token.as_deref().unwrap_or("").as_bytes()))]).map_err(es)?;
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
}

/// Aparelhos que entraram pelo navegador neste servidor.
#[tauri::command]
pub fn ar_web_devices(app: AppHandle, server: String) -> Result<Vec<Aparelho>, String> {
    with(&app, |c| {
        let mut st = c.prepare("SELECT substr(token,1,16), name, created, seen FROM ar_web WHERE server=?1 ORDER BY seen DESC")?;
        let r = st.query_map([&server], |r| Ok(Aparelho { id: r.get(0)?, name: r.get(1)?, created: r.get(2)?, seen: r.get(3)? }))?;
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
        let (st, _) = pedir(porta, "POST", "/api/entrar", None, None, Some(&json!({ "c": "errado", "nome": "Intruso" }))).await?;
        if st != 400 {
            return Err(format!("segredo errado deveria ser recusado: {st}"));
        }
        let (st, _) = pedir(porta, "POST", "/api/entrar", None, Some("http://site-de-fora.com"), Some(&json!({ "c": segredo, "nome": "X" }))).await?;
        if st != 403 {
            return Err(format!("outro site deveria ser barrado: {st}"));
        }
        let (st, r) = pedir(porta, "POST", "/api/entrar", None, None, Some(&json!({ "c": segredo, "nome": "Celular de teste" }))).await?;
        let v: Value = serde_json::from_str(&r).map_err(es)?;
        let token = v["token"].as_str().ok_or(format!("entrar: {st} {r}"))?.to_string();
        let (_, r) = pedir(porta, "GET", "/api/estado", Some(&token), None, None).await?;
        let est: Value = serde_json::from_str(&r).map_err(es)?;
        let geral = est["channels"].as_array().and_then(|l| l.iter().find(|c| c["kind"] == "public")).and_then(|c| c["id"].as_str()).ok_or(format!("estado: {r}"))?.to_string();
        let (st, r) = pedir(porta, "POST", "/api/enviar", Some(&token), None, Some(&json!({ "canal": geral, "texto": "Oi do celular de teste" }))).await?;
        if st != 200 {
            return Err(format!("enviar: {st} {r}"));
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
        registrar_membro(&c, &s, &web, "Celular da Ana", &k).unwrap();
        let geral = crate::arauto::visao_servidor(&c, &s).unwrap().channels.into_iter().find(|x| x.kind == "public").unwrap().id;
        let m = como(&web, || crate::arauto::enviar(&c, &geral, "oi do celular", None)).unwrap();
        como(&web, || ev::assinar_pendentes(&c, &k)).unwrap();
        assert_eq!(m.author, web, "autor é o membro do navegador");
        assert_eq!(crate::arauto::eu(&c).unwrap(), dono, "fora do `como`, volta a ser o dono");
        let v = crate::arauto::visao_servidor(&c, &s).unwrap();
        assert!(v.members.iter().any(|x| x.id == web && x.name == "Celular da Ana"));
        // os eventos do navegador estão assinados com a chave dele (os outros computadores verificam)
        let sem: i64 = c.query_row("SELECT COUNT(*) FROM ar_events WHERE author=?1 AND sig IS NULL", [&web], |r| r.get(0)).unwrap();
        assert_eq!(sem, 0);
        let (body, sig): (String, String) = c.query_row("SELECT body, sig FROM ar_events WHERE author=?1 AND kind='msg'", [&web], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert!(body.contains("oi do celular") && !sig.is_empty());
    }
}
