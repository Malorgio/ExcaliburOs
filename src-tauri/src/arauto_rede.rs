//! Arauto, Etapa 3 (decisão #153): a rede local. Sem servidor central e sem nada na internet: cada membro guarda a
//! cópia inteira e sincroniza com quem estiver online na mesma rede.
//!
//! - Liga só com a janela do Arauto ou do Fluxo aberta (`ar_net_start` no mount, `ar_net_stop` no unmount; cada app é um
//!   dono): com os dois fechados, não escuta nem anuncia nada (Leveza em Primeiro Lugar). Online = um dos dois aberto.
//! - Chaves no Cofre: a de assinatura deste computador (`arauto.identidade`, Ed25519) e uma de 256 bits por servidor
//!   (`arauto.servidor.<id>`). Enquanto a rede está ligada elas ficam na memória (Zeroizing); desligar apaga.
//! - Farol UDP (porta 47851, a cada 15 s ou logo depois de uma mudança): "ARAU1" + etiqueta do servidor (8 bytes do
//!   SHA-256 da chave, não revela o servidor a quem não tem a chave) + AES-256-GCM {membro, porta, marca, horário}.
//! - Sincronização TCP (47852–47859): cabeçalho "ARAU1" + etiqueta; depois quadros com tamanho + AES-256-GCM (chave do
//!   servidor; AAD = etiqueta + lado). Os dois lados provam a identidade assinando um desafio; trocam o vetor (o que
//!   cada um tem) e os eventos que faltam, em rodadas, até não sobrar nada. Canal privado só vai para membro dele.
//! - Convite: "ARAUTO-" + base64url(versão, servidor, chave, IPv4, porta). Quem tem o código entra; não há como revogar
//!   sem trocar a chave (limite registrado na decisão).
use crate::arauto_eventos as ev;
use crate::db::with;
use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use once_cell::sync::Lazy;
use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeSet, HashMap};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::Notify;
use zeroize::Zeroizing;

type Chave = Zeroizing<[u8; 32]>;

const PORTA_FAROL: u16 = 47851;
const PORTAS_TCP: [u16; 8] = [47852, 47853, 47854, 47855, 47856, 47857, 47858, 47859];
const MAGICO: &[u8; 5] = b"ARAU1";
const MAX_QUADRO: usize = 8 * 1024 * 1024;
const LOTE: usize = 1000;
const ONLINE_MS: i64 = 45_000;
/// Espera mínima entre duas sessões com o mesmo par.
const INTERVALO_MS: i64 = 3_000;
const FAROL_MS: u64 = 15_000;
const COFRE_ID: &str = "arauto.identidade";

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn agora() -> i64 {
    crate::arauto::agora_ms()
}

fn nome_cofre(server: &str) -> String {
    format!("arauto.servidor.{server}")
}

// ---------------------------------------------------------------- partes puras (testadas)

/// Etiqueta pública do servidor no farol e no cabeçalho TCP: quem não tem a chave não sabe de que servidor se trata.
pub fn etiqueta(k: &[u8; 32]) -> [u8; 8] {
    let h = Sha256::new().chain_update(b"arauto-etiqueta").chain_update(k).finalize();
    let mut o = [0u8; 8];
    o.copy_from_slice(&h[..8]);
    o
}

fn aad(tag: &[u8; 8], lado: u8) -> [u8; 9] {
    let mut a = [0u8; 9];
    a[..8].copy_from_slice(tag);
    a[8] = lado;
    a
}

/// nonce aleatório (12 bytes) + texto cifrado com AES-256-GCM.
pub fn cifrar(k: &[u8; 32], aad: &[u8], msg: &[u8]) -> Result<Vec<u8>, String> {
    let nonce: [u8; 12] = rand::random();
    let ct = Aes256Gcm::new_from_slice(k)
        .map_err(|_| "Chave inválida.".to_string())?
        .encrypt(Nonce::from_slice(&nonce), Payload { msg, aad })
        .map_err(|_| "Falha ao cifrar.".to_string())?;
    let mut out = nonce.to_vec();
    out.extend(ct);
    Ok(out)
}

pub fn decifrar(k: &[u8; 32], aad: &[u8], dados: &[u8]) -> Option<Vec<u8>> {
    if dados.len() < 12 + 16 {
        return None;
    }
    let (n, ct) = dados.split_at(12);
    Aes256Gcm::new_from_slice(k).ok()?.decrypt(Nonce::from_slice(n), Payload { msg: ct, aad }).ok()
}

pub struct Convite {
    pub server: String,
    pub chave: Chave,
    pub ip: Ipv4Addr,
    pub porta: u16,
}

pub fn convite_codificar(server: &str, k: &[u8; 32], ip: Ipv4Addr, porta: u16) -> Result<String, String> {
    let id = ev::de_hex::<16>(server).ok_or("Servidor inválido.")?;
    let mut b = Zeroizing::new(Vec::with_capacity(55));
    b.push(1u8);
    b.extend_from_slice(&id);
    b.extend_from_slice(k);
    b.extend_from_slice(&ip.octets());
    b.extend_from_slice(&porta.to_be_bytes());
    Ok(format!("ARAUTO-{}", URL_SAFE_NO_PAD.encode(&*b)))
}

pub fn convite_decodificar(s: &str) -> Result<Convite, String> {
    let ruim = || "Código de convite inválido. Confira se copiou o código inteiro.".to_string();
    let t: String = s.chars().filter(|c| !c.is_whitespace()).collect();
    let corpo = t.strip_prefix("ARAUTO-").ok_or_else(ruim)?;
    let b = Zeroizing::new(URL_SAFE_NO_PAD.decode(corpo).map_err(|_| ruim())?);
    if b.len() != 55 || b[0] != 1 {
        return Err(ruim());
    }
    let mut chave = Zeroizing::new([0u8; 32]);
    chave.copy_from_slice(&b[17..49]);
    Ok(Convite { server: ev::hex(&b[1..17]), chave, ip: Ipv4Addr::new(b[49], b[50], b[51], b[52]), porta: u16::from_be_bytes([b[53], b[54]]) })
}

// ---------------------------------------------------------------- estado da rede

struct Par {
    addr: SocketAddr,
    visto: i64,
    online: bool,
    marca: i64,
    marca_sinc: i64,
    minha_sinc: i64,
    tentativa: i64,
    ocupado: bool,
    /// já há uma nova tentativa marcada para quando o intervalo mínimo passar
    adiado: bool,
    /// quadro do Fluxo aberto no computador dele (id do compartilhamento)
    vendo: Option<String>,
}

impl Par {
    fn novo(addr: SocketAddr) -> Par {
        Par { addr, visto: 0, online: false, marca: 0, marca_sinc: -1, minha_sinc: -1, tentativa: 0, ocupado: false, adiado: false, vendo: None }
    }
}

struct Rede {
    me: String,
    id: Chave,
    servidores: HashMap<String, Chave>,
    pares: HashMap<(String, String), Par>,
    porta: u16,
    farol_ok: bool,
    tarefas: Vec<tauri::async_runtime::JoinHandle<()>>,
    sinal: Arc<Notify>,
}

static REDE: Lazy<Mutex<Option<Rede>>> = Lazy::new(|| Mutex::new(None));
/// Quem pediu a rede: os apps "arauto" e "fluxo", e "servidor" (continuar atendendo com as janelas fechadas, `ar_servir`).
/// Ela só desliga quando o último solta.
static DONOS: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());
/// Quadro do Fluxo aberto aqui: (servidor, compartilhamento).
static VENDO: Mutex<Option<(String, String)>> = Mutex::new(None);

fn dono(owner: Option<String>) -> Result<String, String> {
    let d = owner.unwrap_or_else(|| "arauto".into());
    if ["arauto", "fluxo", "servidor"].contains(&d.as_str()) {
        Ok(d)
    } else {
        Err("App desconhecido.".into())
    }
}

/// O quadro que digo aos outros que estou vendo, se for deste servidor.
fn meu_quadro(server: &str) -> Option<String> {
    VENDO.lock().ok()?.as_ref().filter(|(s, _)| s == server).map(|(_, q)| q.clone())
}

/// Muda o quadro aberto aqui e avisa na hora.
pub fn ver(quadro: Option<(String, String)>) {
    let mudou = VENDO.lock().map(|mut g| std::mem::replace(&mut *g, quadro.clone()) != quadro).unwrap_or(false);
    if mudou {
        com(|r| r.sinal.notify_one());
    }
}

/// Membros online com este quadro aberto (eu não entro).
pub fn vendo(server: &str, share: &str) -> Vec<String> {
    let t = agora();
    com(|r| r.pares.iter().filter(|((s, _), p)| s == server && t - p.visto < ONLINE_MS && p.vendo.as_deref() == Some(share)).map(|((_, m), _)| m.clone()).collect()).unwrap_or_default()
}

/// Um membro provou quem é numa sessão TCP: está online neste endereço. Vale onde o broadcast do farol não chega.
fn encontrei(app: &AppHandle, server: &str, membro: &str, addr: SocketAddr, quadro: &Value) {
    let quadro = quadro.as_str().filter(|q| crate::arauto::id_ok(q)).map(String::from);
    let mudou = com(|r| {
        let p = r.pares.entry((server.to_string(), membro.to_string())).or_insert_with(|| Par::novo(addr));
        let mudou = !p.online || p.vendo != quadro;
        p.addr = addr;
        p.visto = agora();
        p.online = true;
        p.vendo = quadro;
        mudou
    });
    if mudou == Some(true) {
        emitir(app, "presenca", Some(server), None);
    }
}

/// Mexe no estado da rede ligada (nunca segure isto enquanto acessa o banco ou espera algo).
fn com<T>(f: impl FnOnce(&mut Rede) -> T) -> Option<T> {
    REDE.lock().ok()?.as_mut().map(f)
}

fn db<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    with(app, |c| Ok(f(c)))?
}

fn emitir(app: &AppHandle, tipo: &str, server: Option<&str>, erro: Option<String>) {
    let _ = app.emit("arauto", json!({ "tipo": tipo, "server": server, "erro": erro }));
}

#[derive(Serialize, Clone)]
pub struct EstadoRede {
    pub active: bool,
    pub ip: String,
    pub port: u16,
    pub discovery: bool,
}

fn estado(r: &Rede) -> EstadoRede {
    EstadoRede { active: true, ip: crate::lan::ip_local().to_string(), port: r.porta, discovery: r.farol_ok }
}

fn desligada() -> EstadoRede {
    EstadoRede { active: false, ip: String::new(), port: 0, discovery: false }
}

// ---------------------------------------------------------------- Cofre

fn msg_cofre(e: String) -> String {
    if e.to_lowercase().contains("bloquead") || e.to_lowercase().contains("cofre") {
        "Para conversar pela rede local, desbloqueie o Cofre: as chaves do Arauto ficam lá.".into()
    } else {
        e
    }
}

pub(crate) fn cofre_ler(app: &AppHandle, nome: &str) -> Result<Option<Chave>, String> {
    let st = app.state::<crate::state::AppState>();
    let v = crate::bainha::comandos::segredo(&st, nome).map_err(msg_cofre)?;
    Ok(v.and_then(|h| ev::de_hex::<32>(h.trim()).map(Zeroizing::new)))
}

pub(crate) fn cofre_gravar(app: &AppHandle, nome: &str, k: &[u8; 32]) -> Result<(), String> {
    let st = app.state::<crate::state::AppState>();
    let h = Zeroizing::new(ev::hex(k));
    crate::bainha::comandos::definir_segredo(&st, nome, &h).map_err(msg_cofre)
}

// ---------------------------------------------------------------- ligar e desligar

/// Liga a rede para um app (`owner`: "arauto", o padrão, ou "fluxo"; idempotente). Precisa do Cofre desbloqueado.
#[tauri::command]
pub async fn ar_net_start(app: AppHandle, owner: Option<String>) -> Result<EstadoRede, String> {
    let d = dono(owner)?;
    DONOS.lock().map_err(es)?.insert(d.clone());
    let r = ligar(&app).await;
    if r.is_err() {
        DONOS.lock().map_err(es)?.remove(&d);
        return r;
    }
    if !DONOS.lock().map_err(es)?.contains(&d) {
        // a janela fechou enquanto ligava
        ar_net_stop(app, Some(d))?;
        return Ok(ar_net_status());
    }
    // Arauto pelo navegador (arauto_web.rs): com o Arauto aberto ou o servidor mantido ligado; sem porta livre, o resto da
    // rede funciona igual
    if d != "fluxo" {
        if let Err(e) = crate::arauto_web::ligar(&app).await {
            emitir(&app, "rede", None, Some(e));
        }
    }
    r
}

async fn ligar(app: &AppHandle) -> Result<EstadoRede, String> {
    let app = app.clone();
    if let Some(e) = com(|r| estado(r)) {
        return Ok(e);
    }
    let id = match cofre_ler(&app, COFRE_ID)? {
        Some(k) => k,
        None => {
            let k: Chave = Zeroizing::new(rand::random());
            cofre_gravar(&app, COFRE_ID, &k)?;
            k
        }
    };
    let mut servidores = HashMap::new();
    for s in db(&app, ev::servidores_em_rede)? {
        if let Some(k) = cofre_ler(&app, &nome_cofre(&s))? {
            servidores.insert(s, k);
        }
    }
    let me = db(&app, |c| crate::arauto::eu(c).map_err(es))?;
    let mut ouvinte = None;
    for p in PORTAS_TCP {
        if let Ok(l) = TcpListener::bind((Ipv4Addr::UNSPECIFIED, p)).await {
            ouvinte = Some((l, p));
            break;
        }
    }
    let (l, porta) = match ouvinte {
        Some(x) => x,
        None => {
            let l = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).await.map_err(es)?;
            let p = l.local_addr().map_err(es)?.port();
            (l, p)
        }
    };
    // farol: se a porta já estiver em uso (outro programa), a descoberta fica desligada, mas convites diretos funcionam
    let escuta = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, PORTA_FAROL)).await.ok();
    let farol_ok = escuta.is_some();
    let udp = Arc::new(match escuta {
        Some(u) => u,
        None => UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).await.map_err(es)?,
    });
    let _ = udp.set_broadcast(true);
    let sinal = Arc::new(Notify::new());
    let mut tarefas = Vec::new();
    {
        let a = app.clone();
        tarefas.push(tauri::async_runtime::spawn(async move {
            while let Ok((tcp, _)) = l.accept().await {
                let a2 = a.clone();
                tokio::spawn(async move {
                    let _ = tokio::time::timeout(Duration::from_secs(120), atender(a2, tcp)).await;
                });
            }
        }));
    }
    if farol_ok {
        let (a, u) = (app.clone(), udp.clone());
        tarefas.push(tauri::async_runtime::spawn(ouvir_farois(a, u)));
    }
    {
        let (a, u, s) = (app.clone(), udp.clone(), sinal.clone());
        tarefas.push(tauri::async_runtime::spawn(farol(a, u, s)));
    }
    {
        let mut g = REDE.lock().map_err(es)?;
        if let Some(r) = g.as_ref() {
            // outra chamada ligou ao mesmo tempo: fica a dela
            for t in &tarefas {
                t.abort();
            }
            return Ok(estado(r));
        }
        *g = Some(Rede { me, id, servidores, pares: HashMap::new(), porta, farol_ok, tarefas, sinal: sinal.clone() });
    }
    preparar(&app)?;
    sinal.notify_one();
    emitir(&app, "rede", None, None);
    com(|r| estado(r)).ok_or_else(|| "A rede foi desligada.".into())
}

/// Solta a rede para um app. Sem mais nenhum, desliga: para de escutar e de anunciar; as chaves saem da memória.
#[tauri::command]
pub fn ar_net_stop(app: AppHandle, owner: Option<String>) -> Result<(), String> {
    let d = dono(owner)?;
    {
        let mut g = DONOS.lock().map_err(es)?;
        g.remove(&d);
        if !g.contains("arauto") && !g.contains("servidor") {
            crate::arauto_web::desligar();
        }
        if !g.is_empty() {
            return Ok(());
        }
    }
    let r = REDE.lock().map_err(es)?.take();
    if let Some(r) = r {
        for t in &r.tarefas {
            t.abort();
        }
        emitir(&app, "rede", None, None);
    }
    Ok(())
}

#[tauri::command]
pub fn ar_net_status() -> EstadoRede {
    com(|r| estado(r)).unwrap_or_else(desligada)
}

// ---------------------------------------------------------------- servidor ligado com o Arauto fechado (decisão #254)

const SERVIR: &str = "servir";

/// None: a pessoa ainda não escolheu (o primeiro convite liga).
fn servir_escolhido(app: &AppHandle) -> Option<bool> {
    db(app, |c| c.query_row("SELECT value FROM ar_settings WHERE key=?1", [SERVIR], |r| r.get::<_, String>(0)).optional().map_err(es)).ok().flatten().map(|v| v == "1")
}

/// Manter o servidor ligado com a janela do Arauto fechada, enquanto o Excalibur estiver aberto. Sem `on`, só consulta.
#[tauri::command]
pub async fn ar_servir(app: AppHandle, on: Option<bool>) -> Result<bool, String> {
    let Some(on) = on else { return Ok(servir_escolhido(&app).unwrap_or(false)) };
    if on {
        ar_net_start(app.clone(), Some("servidor".into())).await?;
    }
    db(&app, |c| c.execute("INSERT OR REPLACE INTO ar_settings(key, value) VALUES(?1, ?2)", [SERVIR, if on { "1" } else { "0" }]).map(|_| ()).map_err(es))?;
    if !on {
        ar_net_stop(app, Some("servidor".into()))?;
    }
    Ok(on)
}

/// Depois de o Cofre abrir: se a pessoa deixou o servidor ligado e há alguém convidado, ele volta sozinho.
pub fn retomar(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if servir_escolhido(&app) == Some(true) && db(&app, ev::servidores_em_rede).is_ok_and(|s| !s.is_empty()) {
            let _ = ar_net_start(app, Some("servidor".into())).await;
        }
    });
}

/// Quem está online no servidor agora (eu entro na lista quando a rede está ligada).
#[tauri::command]
pub fn ar_presence(app: AppHandle, server: String) -> Vec<String> {
    let t = agora();
    let web = crate::arauto_web::online(&app, &server);
    com(|r| {
        let mut v = vec![r.me.clone()];
        v.extend(r.pares.iter().filter(|((s, _), p)| *s == server && t - p.visto < ONLINE_MS).map(|((_, m), _)| m.clone()));
        v.extend(web);
        v
    })
    .unwrap_or_default()
}

/// Meu `member` em cada servidor da rede e assinatura dos meus eventos pendentes.
fn preparar(app: &AppHandle) -> Result<(), String> {
    let Some((id, servs)) = com(|r| (r.id.clone(), r.servidores.keys().cloned().collect::<Vec<_>>())) else { return Ok(()) };
    db(app, |c| {
        for s in &servs {
            ev::garantir_membro(c, s, &id)?;
        }
        ev::assinar_pendentes(c, &id).map(|_| ())
    })
}

/// O meu perfil mudou: com a rede ligada, o evento `member` novo sai na hora (desligada, sai quando ligar).
pub fn perfil_mudou(app: &AppHandle) -> Result<(), String> {
    preparar(app)?;
    mudou(app);
    Ok(())
}

/// Chamado depois de cada mudança local (arauto.rs): assina e avisa os outros na hora.
pub fn mudou(app: &AppHandle) {
    let Some((id, sinal)) = com(|r| (r.id.clone(), r.sinal.clone())) else { return };
    let _ = db(app, |c| ev::assinar_pendentes(c, &id));
    sinal.notify_one();
}

/// Servidor apagado deste computador: a chave sai da memória e do Cofre (se o Cofre estiver bloqueado, fica lá sem uso).
pub fn esquecer(app: &AppHandle, server: &str) {
    com(|r| {
        r.servidores.remove(server);
        r.pares.retain(|(s, _), _| s != server);
    });
    let st = app.state::<crate::state::AppState>();
    let _ = crate::bainha::comandos::definir_segredo(&st, &nome_cofre(server), "");
}

// ---------------------------------------------------------------- convites

#[derive(Serialize)]
pub struct ConviteTela {
    /// código ARAUTO-… para quem tem o Excalibur (Arauto › + › Entrar com convite)
    pub code: String,
    /// QR do endereço do navegador (a câmera do celular abre direto a página do Arauto)
    pub svg: String,
    pub host: String,
    pub port: u16,
    /// endereço do Arauto pelo navegador, com o segredo do convite (15 min); vazio se o servidor web não ligou
    pub web: String,
    /// até quando o endereço do navegador aceita gente nova (ms)
    pub expires: i64,
    /// o servidor continua ligado com o Arauto fechado
    pub serving: bool,
}

/// Gera o convite do servidor (cria a chave do servidor na primeira vez).
#[tauri::command]
pub async fn ar_invite(app: AppHandle, server: String) -> Result<ConviteTela, String> {
    db(&app, |c| crate::arauto::servidor_existe(c, &server))?;
    if com(|_| ()).is_none() {
        ar_net_start(app.clone(), None).await?;
    }
    let k = match com(|r| r.servidores.get(&server).cloned()).flatten() {
        Some(k) => k,
        None => {
            let k = match cofre_ler(&app, &nome_cofre(&server))? {
                Some(k) => k,
                None => {
                    let k: Chave = Zeroizing::new(rand::random());
                    cofre_gravar(&app, &nome_cofre(&server), &k)?;
                    k
                }
            };
            db(&app, |c| ev::marcar_em_rede(c, &server))?;
            com(|r| r.servidores.insert(server.clone(), k.clone()));
            preparar(&app)?;
            k
        }
    };
    let ip = crate::lan::ip_local();
    if ip.is_loopback() {
        return Err("Sem rede local: conecte este computador ao Wi‑Fi ou ao cabo para convidar.".into());
    }
    let porta = com(|r| r.porta).ok_or("A rede foi desligada.")?;
    let code = convite_codificar(&server, &k, ip, porta)?;
    // o QR leva ao navegador (um QR com o texto ARAUTO-… a câmera do celular só sabe pesquisar na web)
    let serving = match servir_escolhido(&app) {
        Some(v) => v,
        None => ar_servir(app.clone(), Some(true)).await?,
    };
    let mut t = ConviteTela { code, svg: String::new(), host: ip.to_string(), port: porta, web: String::new(), expires: 0, serving };
    match crate::arauto_web::ligar(&app).await {
        Ok(_) => {
            (t.web, t.expires) = crate::arauto_web::novo_convite(&server, ip)?;
            t.svg = crate::lan::qr_svg(&t.web)?;
        }
        Err(e) if e.contains("Cofre") => return Err(e),
        Err(_) => {} // sem porta livre: a tela explica, e o código continua valendo
    }
    Ok(t)
}

/// Entra num servidor com o código do convite e busca a cópia com quem convidou.
#[tauri::command]
pub async fn ar_join(app: AppHandle, code: String) -> Result<String, String> {
    let cv = convite_decodificar(&code)?;
    if com(|_| ()).is_none() {
        ar_net_start(app.clone(), None).await?;
    }
    cofre_gravar(&app, &nome_cofre(&cv.server), &cv.chave)?;
    let nome = crate::arauto::nome_da_conta(&app);
    db(&app, |c| ev::entrar(c, &cv.server, &nome))?;
    com(|r| r.servidores.insert(cv.server.clone(), cv.chave.clone()));
    preparar(&app)?;
    let (a, s) = (app.clone(), cv.server.clone());
    let addr = SocketAddr::new(IpAddr::V4(cv.ip), cv.porta);
    tauri::async_runtime::spawn(async move {
        let erro = match tokio::time::timeout(Duration::from_secs(120), sincronizar(&a, &s, addr)).await {
            Ok(Ok(_)) => None,
            Ok(Err(e)) => Some(e),
            Err(_) => Some("Tempo esgotado.".to_string()),
        };
        emitir(&a, "entrada", Some(&s), erro.map(|e| format!("Ainda não deu para falar com quem convidou ({e}). O Arauto tenta de novo quando alguém do servidor aparecer na rede.")));
        emitir(&a, "mudou", Some(&s), None);
    });
    emitir(&app, "mudou", Some(&cv.server), None);
    Ok(cv.server)
}

// ---------------------------------------------------------------- farol e presença

async fn farol(app: AppHandle, udp: Arc<UdpSocket>, sinal: Arc<Notify>) {
    loop {
        let _ = tokio::time::timeout(Duration::from_millis(FAROL_MS), sinal.notified()).await;
        enviar_farois(&app, &udp).await;
        conferir_presenca(&app);
        let pares = com(|r| r.pares.iter().filter(|(_, p)| p.online).map(|(k, _)| k.clone()).collect::<Vec<_>>()).unwrap_or_default();
        for (s, m) in pares {
            talvez_sincronizar(&app, &s, &m);
        }
    }
}

async fn enviar_farois(app: &AppHandle, udp: &UdpSocket) {
    let Some((me, porta, servs, mut destinos)) = com(|r| {
        (r.me.clone(), r.porta, r.servidores.iter().map(|(s, k)| (s.clone(), k.clone())).collect::<Vec<_>>(), r.pares.values().map(|p| p.addr.ip()).collect::<Vec<_>>())
    }) else {
        return;
    };
    destinos.sort();
    destinos.dedup();
    for (s, k) in servs {
        let marca = db(app, |c| ev::marca(c, &s)).unwrap_or(0);
        let tag = etiqueta(&k);
        let corpo = json!({ "m": me, "p": porta, "k": marca, "t": agora(), "q": meu_quadro(&s) }).to_string();
        let Ok(ct) = cifrar(&k, &aad(&tag, b'f'), corpo.as_bytes()) else { continue };
        let mut pacote = Vec::with_capacity(13 + ct.len());
        pacote.extend_from_slice(MAGICO);
        pacote.extend_from_slice(&tag);
        pacote.extend(ct);
        let _ = udp.send_to(&pacote, (Ipv4Addr::BROADCAST, PORTA_FAROL)).await;
        for ip in &destinos {
            let _ = udp.send_to(&pacote, (*ip, PORTA_FAROL)).await; // redes que filtram broadcast
        }
    }
}

async fn ouvir_farois(app: AppHandle, udp: Arc<UdpSocket>) {
    let mut buf = vec![0u8; 2048];
    loop {
        match udp.recv_from(&mut buf).await {
            Ok((n, de)) => receber_farol(&app, &buf[..n], de),
            Err(_) => tokio::time::sleep(Duration::from_millis(500)).await,
        }
    }
}

fn receber_farol(app: &AppHandle, d: &[u8], de: SocketAddr) {
    if d.len() < 13 + 28 || &d[..5] != MAGICO {
        return;
    }
    let tag = &d[5..13];
    let Some((me, server, k)) = com(|r| r.servidores.iter().find(|(_, k)| etiqueta(k).as_slice() == tag).map(|(s, k)| (r.me.clone(), s.clone(), k.clone()))).flatten() else {
        return;
    };
    let tag = etiqueta(&k);
    let Some(claro) = decifrar(&k, &aad(&tag, b'f'), &d[13..]) else { return };
    let Ok(v) = serde_json::from_slice::<Value>(&claro) else { return };
    let m = v["m"].as_str().unwrap_or("").to_string();
    let t = agora();
    if !crate::arauto::id_ok(&m) || m == me || (t - v["t"].as_i64().unwrap_or(0)).abs() > 120_000 {
        return; // o meu próprio farol, ou um farol velho repetido
    }
    let porta = v["p"].as_u64().filter(|p| (1..=65535).contains(p)).unwrap_or(0) as u16;
    if porta == 0 {
        return;
    }
    let marca = v["k"].as_i64().unwrap_or(0);
    let addr = SocketAddr::new(de.ip(), porta);
    let quadro = v["q"].as_str().filter(|q| crate::arauto::id_ok(q)).map(String::from);
    let apareceu = com(|r| {
        let p = r.pares.entry((server.clone(), m.clone())).or_insert_with(|| Par::novo(addr));
        let novo = !p.online || p.vendo != quadro;
        p.vendo = quadro;
        p.addr = addr;
        p.visto = t;
        p.online = true;
        p.marca = marca;
        novo
    })
    .unwrap_or(false);
    if apareceu {
        emitir(app, "presenca", Some(&server), None);
    }
    talvez_sincronizar(app, &server, &m);
}

fn conferir_presenca(app: &AppHandle) {
    let t = agora();
    let sairam = com(|r| {
        let mut v = Vec::new();
        for ((s, _), p) in r.pares.iter_mut() {
            if p.online && t - p.visto >= ONLINE_MS {
                p.online = false;
                v.push(s.clone());
            }
        }
        v
    })
    .unwrap_or_default();
    for s in sairam {
        emitir(app, "presenca", Some(&s), None);
    }
}

/// Sincroniza com o par se algo mudou dos dois lados desde a última vez (no máximo uma sessão por par, 3 s entre tentativas).
fn talvez_sincronizar(app: &AppHandle, server: &str, membro: &str) {
    let Ok(minha) = db(app, |c| ev::marca(c, server)) else { return };
    let t = agora();
    let chave = (server.to_string(), membro.to_string());
    let mut adiar = false;
    let alvo = com(|r| {
        let p = r.pares.get_mut(&chave)?;
        let precisa = p.marca != p.marca_sinc || minha != p.minha_sinc;
        if !precisa {
            return None;
        }
        if p.ocupado || t - p.tentativa < INTERVALO_MS {
            // mudanças em seguida: sem marcar de novo, a segunda esperaria o próximo farol
            adiar = !std::mem::replace(&mut p.adiado, true);
            return None;
        }
        p.ocupado = true;
        p.tentativa = t;
        Some(p.addr)
    })
    .flatten();
    let a = app.clone();
    if adiar {
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(INTERVALO_MS as u64)).await;
            com(|r| r.pares.get_mut(&chave).map(|p| p.adiado = false));
            talvez_sincronizar(&a, &chave.0, &chave.1);
        });
        return;
    }
    let Some(addr) = alvo else { return };
    tauri::async_runtime::spawn(async move {
        let r = tokio::time::timeout(Duration::from_secs(120), sincronizar(&a, &chave.0, addr)).await;
        com(|rd| {
            if let Some(p) = rd.pares.get_mut(&chave) {
                p.ocupado = false;
                if let Ok(Ok((sua, minha))) = &r {
                    p.marca_sinc = *sua;
                    p.minha_sinc = *minha;
                }
            }
        });
    });
}

// ---------------------------------------------------------------- sessão TCP

async fn escrever(t: &mut TcpStream, k: &[u8; 32], aad: &[u8], v: &Value) -> Result<(), String> {
    let dados = cifrar(k, aad, v.to_string().as_bytes())?;
    if dados.len() > MAX_QUADRO {
        return Err("Quadro grande demais.".into());
    }
    t.write_all(&(dados.len() as u32).to_be_bytes()).await.map_err(es)?;
    t.write_all(&dados).await.map_err(es)?;
    Ok(())
}

async fn ler(t: &mut TcpStream, k: &[u8; 32], aad: &[u8]) -> Result<Value, String> {
    let mut n = [0u8; 4];
    t.read_exact(&mut n).await.map_err(es)?;
    let n = u32::from_be_bytes(n) as usize;
    if !(28..=MAX_QUADRO).contains(&n) {
        return Err("Quadro inválido.".into());
    }
    let mut b = vec![0u8; n];
    t.read_exact(&mut b).await.map_err(es)?;
    let claro = decifrar(k, aad, &b).ok_or("Quadro inválido.")?;
    serde_json::from_slice(&claro).map_err(|_| "Quadro inválido.".to_string())
}

fn nonce_novo() -> String {
    ev::hex(&rand::random::<[u8; 16]>())
}

fn lista_de(v: &Value) -> Vec<ev::Evento> {
    serde_json::from_value(v["e"].clone()).unwrap_or_default()
}

fn vetor_de(v: &Value) -> HashMap<String, i64> {
    serde_json::from_value(v["v"].clone()).unwrap_or_default()
}

/// Lado que liga. Devolve (marca dele, minha marca) no fim, para o farol saber que estamos em dia.
async fn sincronizar(app: &AppHandle, server: &str, addr: SocketAddr) -> Result<(i64, i64), String> {
    let (me, id, k, porta) = com(|r| Some((r.me.clone(), r.id.clone(), r.servidores.get(server)?.clone(), r.porta))).flatten().ok_or("Rede desligada.")?;
    let tag = etiqueta(&k);
    let mut t = tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(addr)).await.map_err(|_| "tempo esgotado".to_string())?.map_err(es)?;
    t.write_all(MAGICO).await.map_err(es)?;
    t.write_all(&tag).await.map_err(es)?;
    let (ac, asv) = (aad(&tag, b'c'), aad(&tag, b's'));
    let n_c = nonce_novo();
    escrever(&mut t, &k, &ac, &json!({ "m": me, "n": n_c, "p": porta, "q": meu_quadro(server) })).await?;
    let oi = ler(&mut t, &k, &asv).await?;
    let ele = oi["m"].as_str().filter(|m| crate::arauto::id_ok(m)).ok_or("Resposta inválida.")?.to_string();
    let n_s = oi["n"].as_str().filter(|n| n.len() <= 64).unwrap_or("").to_string();
    escrever(&mut t, &k, &ac, &json!({ "a": ev::assinar_sessao(&id, server, &n_s) })).await?;
    let mut membro = None;
    for _ in 0..50 {
        let v = db(app, |c| ev::vetor(c, server))?;
        escrever(&mut t, &k, &ac, &json!({ "v": v })).await?;
        let r = ler(&mut t, &k, &asv).await?;
        let mais_ele = r["mais"].as_bool().unwrap_or(false);
        let n = db(app, |c| ev::receber(c, server, &lista_de(&r)))?;
        if n > 0 {
            emitir(app, "mudou", Some(server), None);
        }
        // a chave dele pode ter chegado agora (primeiro encontro): a prova é conferida depois de receber
        if membro.is_none() && db(app, |c| ev::confere_sessao(c, server, &ele, &n_c, oi["a"].as_str().unwrap_or("")))? {
            encontrei(app, server, &ele, addr, &oi["q"]);
            membro = Some(ele.clone());
        }
        let (meus, mais_meu) = db(app, |c| ev::para_enviar(c, server, &vetor_de(&r), membro.as_deref(), LOTE))?;
        escrever(&mut t, &k, &ac, &json!({ "e": meus, "mais": mais_meu })).await?;
        let fim = ler(&mut t, &k, &asv).await?;
        if !(mais_ele || mais_meu) {
            let minha = db(app, |c| ev::marca(c, server))?;
            return Ok((fim["k"].as_i64().unwrap_or(0), minha));
        }
    }
    Err("Muita coisa para sincronizar; continua na próxima rodada.".into())
}

/// Lado que recebe a conexão.
async fn atender(app: AppHandle, mut t: TcpStream) -> Result<(), String> {
    let de = t.peer_addr().map_err(es)?.ip();
    let mut cab = [0u8; 13];
    t.read_exact(&mut cab).await.map_err(es)?;
    if &cab[..5] != MAGICO {
        return Err("Conexão desconhecida.".into());
    }
    let (me, id, server, k) = com(|r| {
        r.servidores.iter().find(|(_, k)| etiqueta(k).as_slice() == &cab[5..13]).map(|(s, k)| (r.me.clone(), r.id.clone(), s.clone(), k.clone()))
    })
    .flatten()
    .ok_or("Servidor desconhecido.")?;
    let tag = etiqueta(&k);
    let (ac, asv) = (aad(&tag, b'c'), aad(&tag, b's'));
    let oi = ler(&mut t, &k, &ac).await?;
    let ele = oi["m"].as_str().filter(|m| crate::arauto::id_ok(m)).ok_or("Pedido inválido.")?.to_string();
    let n_c = oi["n"].as_str().filter(|n| n.len() <= 64).unwrap_or("").to_string();
    let n_s = nonce_novo();
    escrever(&mut t, &k, &asv, &json!({ "m": me, "n": n_s, "a": ev::assinar_sessao(&id, &server, &n_c), "q": meu_quadro(&server) })).await?;
    let prova = ler(&mut t, &k, &ac).await?;
    let mut membro = None;
    for rodada in 0..50 {
        let r = ler(&mut t, &k, &ac).await?;
        if membro.is_none() && db(&app, |c| ev::confere_sessao(c, &server, &ele, &n_s, prova["a"].as_str().unwrap_or("")))? {
            if let Some(p) = oi["p"].as_u64().and_then(|p| u16::try_from(p).ok()).filter(|p| *p > 0) {
                encontrei(&app, &server, &ele, SocketAddr::new(de, p), &oi["q"]);
            }
            membro = Some(ele.clone());
        }
        let (meus, mais_meu) = db(&app, |c| ev::para_enviar(c, &server, &vetor_de(&r), membro.as_deref(), LOTE))?;
        // quem acabou de entrar manda a chave nesta rodada; pede outra para receber o que só vai a membro conhecido
        let mais_meu = mais_meu || (membro.is_none() && rodada == 0);
        let v = db(&app, |c| ev::vetor(c, &server))?;
        escrever(&mut t, &k, &asv, &json!({ "v": v, "e": meus, "mais": mais_meu })).await?;
        let r = ler(&mut t, &k, &ac).await?;
        let mais_ele = r["mais"].as_bool().unwrap_or(false);
        let n = db(&app, |c| ev::receber(c, &server, &lista_de(&r)))?;
        if n > 0 {
            emitir(&app, "mudou", Some(&server), None);
        }
        let marca = db(&app, |c| ev::marca(c, &server))?;
        escrever(&mut t, &k, &asv, &json!({ "k": marca })).await?;
        if !(mais_meu || mais_ele) {
            return Ok(());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cifra_recusa_adulteracao_e_lado_trocado() {
        let k: [u8; 32] = rand::random();
        let tag = etiqueta(&k);
        let c = cifrar(&k, &aad(&tag, b'c'), b"oi equipe").unwrap();
        assert_eq!(decifrar(&k, &aad(&tag, b'c'), &c).unwrap(), b"oi equipe");
        assert!(decifrar(&k, &aad(&tag, b's'), &c).is_none(), "quadro de um lado não vale no outro");
        let mut ruim = c.clone();
        let ult = ruim.len() - 1;
        ruim[ult] ^= 1;
        assert!(decifrar(&k, &aad(&tag, b'c'), &ruim).is_none());
        let outra: [u8; 32] = rand::random();
        assert!(decifrar(&outra, &aad(&tag, b'c'), &c).is_none());
        assert_ne!(etiqueta(&k), etiqueta(&outra));
        assert!(decifrar(&k, b"", &[0u8; 10]).is_none());
    }

    #[test]
    fn convite_ida_e_volta_e_lixo_recusado() {
        let k: [u8; 32] = rand::random();
        let s = "0123456789abcdef0123456789abcdef";
        let code = convite_codificar(s, &k, Ipv4Addr::new(192, 168, 0, 12), 47852).unwrap();
        assert!(code.starts_with("ARAUTO-") && code.len() < 90);
        let cv = convite_decodificar(&format!("  {}\n", code)).unwrap();
        assert_eq!((cv.server.as_str(), cv.ip, cv.porta), (s, Ipv4Addr::new(192, 168, 0, 12), 47852));
        assert_eq!(*cv.chave, k);
        assert!(convite_decodificar("ARAUTO-abc").is_err());
        assert!(convite_decodificar(&code.replace("ARAUTO-", "")).is_err());
        assert!(convite_decodificar(&code[..code.len() - 2]).is_err());
        assert!(convite_codificar("xyz", &k, Ipv4Addr::LOCALHOST, 1).is_err());
    }
}
