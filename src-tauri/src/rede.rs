//! Rede (decisão #118): quem está na sua rede local, desde quando, e o tráfego deste Mac.
//!
//! O roteador de casa não tem API, então o que dá para saber vem do próprio Mac:
//! - **descoberta**: um datagrama UDP de 1 byte para cada endereço da sua sub-rede (porta 9, "discard") faz o macOS
//!   perguntar por ARP quem tem cada IP; depois lemos a tabela ARP no próprio processo (sysctl de rotas; o `arp`
//!   filho não herda a permissão de Rede Local do app e vê a tabela vazia). Nada sai da rede local;
//! - **fabricante**: os 3 primeiros bytes do MAC na lista pública do IEEE (marcas comuns em casa, `dados/oui.bin`);
//!   MAC "privado" (aleatório, como o do iPhone e do Android novos) não tem fabricante;
//! - **nome**: pergunta reversa por mDNS (`dig … @224.0.0.251 -p 5353`), só para aparelhos ainda sem nome;
//! - **histórico**: cada varredura abre ou fecha sessões (online/offline) no SQLite;
//! - **tráfego**: só o deste Mac (contadores da interface por `getifaddrs`, sem processo; por app com `nettop`, sob
//!   pedido). Banda de cada aparelho, desconectar, bloquear, limitar e regras exigem um roteador com API — aparecem
//!   como indisponíveis, nunca simulados.
//!
//! Leveza: nada roda com o módulo desligado. Ligado, a varredura acontece com a janela à vista (a cada 5 min, pela
//! interface) ou quando você pede; com "Elo automático", um verificador lê só a tabela ARP (sem enviar nada) a cada
//! 5 min para notar o celular pareado e ligar o Elo.

use crate::db::with;
use crate::state::now_secs;
use once_cell::sync::Lazy;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::collections::HashSet;
use std::net::Ipv4Addr;
use std::process::Command;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS rede_cfg(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rede_disp(mac TEXT PRIMARY KEY, ip TEXT NOT NULL DEFAULT '', nome TEXT NOT NULL DEFAULT '', apelido TEXT NOT NULL DEFAULT '',
  fabricante TEXT NOT NULL DEFAULT '', privado INTEGER NOT NULL DEFAULT 0, primeiro INTEGER NOT NULL, ultimo INTEGER NOT NULL,
  online INTEGER NOT NULL DEFAULT 0, confiavel INTEGER NOT NULL DEFAULT 0, celular INTEGER NOT NULL DEFAULT 0, papel TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS rede_sessoes(id INTEGER PRIMARY KEY, mac TEXT NOT NULL REFERENCES rede_disp(mac) ON DELETE CASCADE,
  inicio INTEGER NOT NULL, fim INTEGER);
CREATE INDEX IF NOT EXISTS rede_sessoes_mac ON rede_sessoes(mac, inicio);
CREATE TABLE IF NOT EXISTS rede_audit(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
";

const MAX_HOSTS: usize = 1024; // /22 ou menor; redes maiores só pela tabela ARP
const MAX_DISP: i64 = 2000;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn run<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    with(app, |c| Ok(f(c)))?
}

fn rodar(prog: &str, args: &[&str]) -> Option<String> {
    let o = Command::new(prog).args(args).output().ok()?;
    o.status.success().then(|| String::from_utf8_lossy(&o.stdout).into_owned())
}

// ================================================================ funções puras

/// "40:e:f3:71:59:22" → "40:0e:f3:71:59:22". None se não for um MAC de 6 bytes.
pub fn normalizar_mac(s: &str) -> Option<String> {
    let partes: Vec<&str> = s.trim().split(':').collect();
    if partes.len() != 6 {
        return None;
    }
    let mut out = Vec::with_capacity(6);
    for p in partes {
        if p.is_empty() || p.len() > 2 {
            return None;
        }
        out.push(format!("{:02x}", u8::from_str_radix(p, 16).ok()?));
    }
    Some(out.join(":"))
}

fn byte0(mac: &str) -> u8 {
    u8::from_str_radix(mac.get(0..2).unwrap_or("00"), 16).unwrap_or(0)
}

/// MAC aleatório ("privado"): bit de administração local ligado (iPhone, Android e Windows novos).
pub fn mac_privado(mac: &str) -> bool {
    byte0(mac) & 0x02 != 0
}

/// Multicast e broadcast não são aparelhos.
fn mac_grupo(mac: &str) -> bool {
    byte0(mac) & 0x01 != 0
}

struct Oui {
    nomes: Vec<String>,
    tabela: &'static [u8],
}

static OUI: Lazy<Oui> = Lazy::new(|| {
    let b: &'static [u8] = include_bytes!("../dados/oui.bin");
    let n = b.first().copied().unwrap_or(0) as usize;
    let mut i = 1;
    let mut nomes = Vec::with_capacity(n);
    for _ in 0..n {
        let l = b.get(i).copied().unwrap_or(0) as usize;
        nomes.push(String::from_utf8_lossy(b.get(i + 1..i + 1 + l).unwrap_or(&[])).into_owned());
        i += 1 + l;
    }
    Oui { nomes, tabela: b.get(i..).unwrap_or(&[]) }
});

/// Fabricante pelo prefixo (lista do IEEE, só marcas comuns em casa). MAC privado: None.
pub fn fabricante(mac: &str) -> Option<&'static str> {
    if mac_privado(mac) {
        return None;
    }
    let h = mac.replace(':', "");
    let p = u32::from_str_radix(h.get(0..6)?, 16).ok()?;
    let t = OUI.tabela;
    let (mut lo, mut hi) = (0usize, t.len() / 4);
    while lo < hi {
        let m = (lo + hi) / 2;
        let r = &t[m * 4..m * 4 + 4];
        let v = (r[0] as u32) << 16 | (r[1] as u32) << 8 | r[2] as u32;
        match v.cmp(&p) {
            std::cmp::Ordering::Equal => return OUI.nomes.get(r[3] as usize).map(String::as_str),
            std::cmp::Ordering::Less => lo = m + 1,
            std::cmp::Ordering::Greater => hi = m,
        }
    }
    None
}

/// Saída de `arp -an` → (IP, MAC) na interface pedida; sem incompletos, broadcast e multicast.
pub fn ler_arp(s: &str, iface: &str) -> Vec<(Ipv4Addr, String)> {
    let mut out = Vec::new();
    for l in s.lines() {
        // ? (192.168.100.1) at 40:e:f3:71:59:22 on en0 ifscope [ethernet]
        let Some(ip) = l.split('(').nth(1).and_then(|x| x.split(')').next()).and_then(|x| x.parse::<Ipv4Addr>().ok()) else { continue };
        let Some(mac) = l.split(" at ").nth(1).and_then(|x| x.split_whitespace().next()).and_then(normalizar_mac) else { continue };
        if !l.contains(&format!(" on {iface} ")) && !l.ends_with(&format!(" on {iface}")) {
            continue;
        }
        if mac_grupo(&mac) || ip.is_multicast() || ip.is_broadcast() || ip.octets()[3] == 255 {
            continue;
        }
        if !out.iter().any(|(_, m)| m == &mac) {
            out.push((ip, mac));
        }
    }
    out
}

/// Saída de `route -n get default` → (gateway, interface).
pub fn ler_rota(s: &str) -> Option<(Ipv4Addr, String)> {
    let campo = |k: &str| s.lines().find_map(|l| l.trim().strip_prefix(k).map(|v| v.trim().to_string()));
    Some((campo("gateway:")?.parse().ok()?, campo("interface:")?))
}

/// Endereços da sub-rede (sem rede, broadcast e o próprio). Vazio se a rede for grande demais.
pub fn hosts(ip: Ipv4Addr, mascara: Ipv4Addr) -> Vec<Ipv4Addr> {
    let (i, m) = (u32::from(ip), u32::from(mascara));
    let rede = i & m;
    let tam = (!m).wrapping_add(1) as usize;
    if !(4..=MAX_HOSTS + 2).contains(&tam) {
        return Vec::new();
    }
    (1..tam as u32 - 1).map(|k| Ipv4Addr::from(rede + k)).filter(|a| *a != ip).collect()
}

fn mascara_bits(m: Ipv4Addr) -> u32 {
    u32::from(m).count_ones()
}

/// Resposta do `dig +short -x` por mDNS → nome curto ("iPhone-de-Ana.local." → "iPhone-de-Ana").
pub fn ler_nome_mdns(s: &str) -> Option<String> {
    let l = s.lines().map(str::trim).find(|l| !l.is_empty() && !l.starts_with(';'))?;
    let n = l.trim_end_matches('.').trim_end_matches(".local");
    let n: String = n.chars().filter(|c| !c.is_control()).take(80).collect();
    (!n.is_empty()).then_some(n)
}

// ================================================================ interface deste Mac

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Interface {
    pub nome: String,
    pub ip: String,
    pub mascara: String,
    pub cidr: String,
    pub gateway: String,
    pub mac: String,
}

pub fn interface() -> Result<Interface, String> {
    let (gw, nome) = rodar("/sbin/route", &["-n", "get", "default"]).and_then(|s| ler_rota(&s)).ok_or("Sem conexão de rede (nenhuma rota padrão).")?;
    if !nome.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Interface de rede inesperada.".into());
    }
    let ip: Ipv4Addr = rodar("/usr/sbin/ipconfig", &["getifaddr", &nome]).and_then(|s| s.trim().parse().ok()).ok_or("Este Mac não tem endereço IPv4 na rede.")?;
    let mascara: Ipv4Addr = rodar("/usr/sbin/ipconfig", &["getoption", &nome, "subnet_mask"]).and_then(|s| s.trim().parse().ok()).unwrap_or(Ipv4Addr::new(255, 255, 255, 0));
    let mac = rodar("/sbin/ifconfig", &[&nome])
        .and_then(|s| s.lines().find_map(|l| l.trim().strip_prefix("ether ").and_then(normalizar_mac)))
        .unwrap_or_default();
    let rede = Ipv4Addr::from(u32::from(ip) & u32::from(mascara));
    Ok(Interface { cidr: format!("{rede}/{}", mascara_bits(mascara)), nome, ip: ip.to_string(), mascara: mascara.to_string(), gateway: gw.to_string(), mac })
}

// ================================================================ banco

fn cfg(c: &Connection, k: &str) -> String {
    c.query_row("SELECT value FROM rede_cfg WHERE key=?1", [k], |r| r.get(0)).optional().ok().flatten().unwrap_or_default()
}
fn set_cfg(c: &Connection, k: &str, v: &str) -> Result<(), String> {
    c.execute("INSERT INTO rede_cfg(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![k, v]).map(|_| ()).map_err(es)
}

pub fn auditar(c: &Connection, actor: &str, action: &str, detail: &str) -> Result<(), String> {
    let actor = match actor {
        "nova" => "nova",
        "sistema" => "sistema",
        _ => "voce",
    };
    c.execute("INSERT INTO rede_audit(at, actor, action, detail) VALUES(?1, ?2, ?3, ?4)", params![now_secs() as i64, actor, action, detail.chars().take(300).collect::<String>()]).map_err(es)?;
    c.execute("DELETE FROM rede_audit WHERE id <= (SELECT MAX(id) - 3000 FROM rede_audit)", []).map_err(es)?;
    Ok(())
}

#[derive(Debug, Serialize, Default, PartialEq)]
pub struct Resumo {
    pub online: usize,
    pub novos: Vec<String>,
    pub sairam: usize,
    pub total: i64,
}

/// Aplica uma varredura: quem foi visto fica online (abre sessão se estava fora); quem não foi, sai (fecha a sessão
/// no último momento em que foi visto). `papel`: "este-mac" e "roteador" para os dois que a interface conhece.
pub fn aplicar(c: &Connection, vistos: &[(Ipv4Addr, String)], agora: i64, iface: Option<&Interface>) -> Result<Resumo, String> {
    let tx = c.unchecked_transaction().map_err(es)?;
    let mut r = Resumo::default();
    let mut macs = HashSet::new();
    for (ip, mac) in vistos {
        if !macs.insert(mac.clone()) {
            continue;
        }
        let papel = match iface {
            Some(i) if i.mac == *mac => "este-mac",
            Some(i) if i.gateway == ip.to_string() => "roteador",
            _ => "",
        };
        let antes: Option<i64> = tx.query_row("SELECT online FROM rede_disp WHERE mac=?1", [mac], |r| r.get(0)).optional().map_err(es)?;
        match antes {
            None => {
                let n: i64 = tx.query_row("SELECT COUNT(*) FROM rede_disp", [], |r| r.get(0)).map_err(es)?;
                if n >= MAX_DISP {
                    continue;
                }
                tx.execute(
                    "INSERT INTO rede_disp(mac, ip, fabricante, privado, primeiro, ultimo, online, papel) VALUES(?1, ?2, ?3, ?4, ?5, ?5, 1, ?6)",
                    params![mac, ip.to_string(), fabricante(mac).unwrap_or(""), mac_privado(mac), agora, papel],
                )
                .map_err(es)?;
                tx.execute("INSERT INTO rede_sessoes(mac, inicio) VALUES(?1, ?2)", params![mac, agora]).map_err(es)?;
                if papel.is_empty() {
                    r.novos.push(mac.clone());
                }
            }
            Some(on) => {
                tx.execute(
                    "UPDATE rede_disp SET ip=?2, ultimo=?3, online=1, papel=CASE WHEN ?4<>'' THEN ?4 ELSE papel END WHERE mac=?1",
                    params![mac, ip.to_string(), agora, papel],
                )
                .map_err(es)?;
                if on == 0 {
                    tx.execute("INSERT INTO rede_sessoes(mac, inicio) VALUES(?1, ?2)", params![mac, agora]).map_err(es)?;
                }
            }
        }
        r.online += 1;
    }
    // quem estava online e não apareceu: sai no último momento em que foi visto
    let fora: Vec<(String, i64)> = {
        let mut st = tx.prepare("SELECT mac, ultimo FROM rede_disp WHERE online=1").map_err(es)?;
        let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(es)?.collect::<Result<Vec<_>, _>>().map_err(es)?;
        v.into_iter().filter(|(m, _)| !macs.contains(m)).collect()
    };
    for (mac, ultimo) in &fora {
        tx.execute("UPDATE rede_disp SET online=0 WHERE mac=?1", [mac]).map_err(es)?;
        tx.execute("UPDATE rede_sessoes SET fim=?2 WHERE mac=?1 AND fim IS NULL", params![mac, ultimo]).map_err(es)?;
    }
    r.sairam = fora.len();
    // histórico de 90 dias
    tx.execute("DELETE FROM rede_sessoes WHERE fim IS NOT NULL AND fim < ?1", [agora - 90 * 86_400]).map_err(es)?;
    r.total = tx.query_row("SELECT COUNT(*) FROM rede_disp", [], |r| r.get(0)).map_err(es)?;
    tx.commit().map_err(es)?;
    Ok(r)
}

#[derive(Debug, Serialize)]
pub struct Disp {
    pub mac: String,
    pub ip: String,
    pub nome: String,
    pub apelido: String,
    pub fabricante: String,
    pub privado: bool,
    pub primeiro: i64,
    pub ultimo: i64,
    pub online: bool,
    pub confiavel: bool,
    pub celular: bool,
    pub papel: String,
    /// segundos conectado hoje (desde a meia-noite local)
    pub hoje: i64,
    /// início da sessão atual (se online)
    pub desde: Option<i64>,
}

/// Segundos de cada sessão que caem em [ini, fim).
pub fn sobreposicao(sessoes: &[(i64, Option<i64>)], ini: i64, fim: i64, agora: i64) -> i64 {
    sessoes.iter().map(|(a, b)| (b.unwrap_or(agora).min(fim) - (*a).max(ini)).max(0)).sum()
}

fn meia_noite(agora: i64) -> i64 {
    use chrono::{Local, TimeZone};
    Local
        .timestamp_opt(agora, 0)
        .single()
        .and_then(|d| d.date_naive().and_hms_opt(0, 0, 0))
        .and_then(|n| n.and_local_timezone(Local).earliest())
        .map(|d| d.timestamp())
        .unwrap_or(agora - agora % 86_400)
}

pub fn lista(c: &Connection, agora: i64) -> Result<Vec<Disp>, String> {
    let hoje = meia_noite(agora);
    let mut st = c
        .prepare("SELECT mac, ip, nome, apelido, fabricante, privado, primeiro, ultimo, online, confiavel, celular, papel FROM rede_disp ORDER BY online DESC, ultimo DESC")
        .map_err(es)?;
    let mut out: Vec<Disp> = st
        .query_map([], |r| {
            Ok(Disp {
                mac: r.get(0)?,
                ip: r.get(1)?,
                nome: r.get(2)?,
                apelido: r.get(3)?,
                fabricante: r.get(4)?,
                privado: r.get(5)?,
                primeiro: r.get(6)?,
                ultimo: r.get(7)?,
                online: r.get(8)?,
                confiavel: r.get(9)?,
                celular: r.get(10)?,
                papel: r.get(11)?,
                hoje: 0,
                desde: None,
            })
        })
        .map_err(es)?
        .collect::<Result<_, _>>()
        .map_err(es)?;
    let mut st = c.prepare("SELECT inicio, fim FROM rede_sessoes WHERE mac=?1 AND (fim IS NULL OR fim >= ?2)").map_err(es)?;
    for d in &mut out {
        let s: Vec<(i64, Option<i64>)> = st.query_map(params![d.mac, hoje], |r| Ok((r.get(0)?, r.get(1)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
        // online: a sessão aberta conta até a última varredura (não até "agora", que pode estar longe dela)
        d.hoje = sobreposicao(&s, hoje, agora, d.ultimo);
        d.desde = if d.online { s.iter().find(|(_, f)| f.is_none()).map(|(a, _)| *a) } else { None };
    }
    Ok(out)
}

#[derive(Debug, Serialize)]
pub struct Historico {
    pub sessoes: Vec<(i64, Option<i64>)>,
    /// segundos online em cada um dos últimos 14 dias (do mais antigo para hoje)
    pub dias: Vec<i64>,
}

pub fn historico(c: &Connection, mac: &str, agora: i64) -> Result<Historico, String> {
    let ultimo: i64 = c.query_row("SELECT ultimo FROM rede_disp WHERE mac=?1", [mac], |r| r.get(0)).optional().map_err(es)?.ok_or("Aparelho não encontrado.")?;
    let hoje = meia_noite(agora);
    let ini = hoje - 13 * 86_400;
    let mut st = c.prepare("SELECT inicio, fim FROM rede_sessoes WHERE mac=?1 AND (fim IS NULL OR fim >= ?2) ORDER BY inicio DESC LIMIT 400").map_err(es)?;
    let sessoes: Vec<(i64, Option<i64>)> = st.query_map(params![mac, ini], |r| Ok((r.get(0)?, r.get(1)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    let dias = (0..14).map(|k| sobreposicao(&sessoes, ini + k * 86_400, ini + (k + 1) * 86_400, ultimo)).collect();
    Ok(Historico { sessoes: sessoes.into_iter().take(60).collect(), dias })
}

fn mac_ok(mac: &str) -> Result<String, String> {
    normalizar_mac(mac).ok_or_else(|| "Endereço MAC inválido.".to_string())
}

pub fn apelidar(c: &Connection, mac: &str, apelido: &str, actor: &str) -> Result<String, String> {
    let mac = mac_ok(mac)?;
    let ap: String = apelido.trim().chars().filter(|c| !c.is_control()).take(60).collect();
    let antes: String = c.query_row("SELECT apelido FROM rede_disp WHERE mac=?1", [&mac], |r| r.get(0)).optional().map_err(es)?.ok_or("Aparelho não encontrado.")?;
    c.execute("UPDATE rede_disp SET apelido=?2 WHERE mac=?1", params![mac, ap]).map_err(es)?;
    auditar(c, actor, "apelido", &format!("{mac}: “{antes}” → “{ap}”"))?;
    Ok(antes)
}

/// Marca `confiavel` ou `celular` (o celular do Elo é um só: marcar um desmarca os outros).
pub fn marcar(c: &Connection, mac: &str, campo: &str, valor: bool, actor: &str) -> Result<(), String> {
    let mac = mac_ok(mac)?;
    let sql = match campo {
        "confiavel" => "UPDATE rede_disp SET confiavel=?2 WHERE mac=?1",
        "celular" => {
            if valor {
                c.execute("UPDATE rede_disp SET celular=0 WHERE mac<>?1", [&mac]).map_err(es)?;
            }
            "UPDATE rede_disp SET celular=?2 WHERE mac=?1"
        }
        _ => return Err("Marcação desconhecida.".into()),
    };
    if c.execute(sql, params![mac, valor]).map_err(es)? == 0 {
        return Err("Aparelho não encontrado.".into());
    }
    auditar(c, actor, if campo == "celular" { "celular do Elo" } else { "confiável" }, &format!("{mac}: {}", if valor { "sim" } else { "não" }))
}

// ================================================================ varredura

static VARRENDO: Mutex<bool> = Mutex::new(false);

async fn sondar(alvos: &[Ipv4Addr]) {
    let Ok(s) = tokio::net::UdpSocket::bind("0.0.0.0:0").await else { return };
    for (i, a) in alvos.iter().enumerate() {
        let _ = s.send_to(&[0u8], (*a, 9)).await;
        if i % 64 == 63 {
            tokio::time::sleep(Duration::from_millis(20)).await; // não inunda a rede
        }
    }
    tokio::time::sleep(Duration::from_millis(1500)).await; // tempo para as respostas de ARP
}

async fn nome_mdns(ip: String) -> Option<String> {
    let o = tokio::time::timeout(
        Duration::from_secs(3),
        tokio::process::Command::new("/usr/bin/dig").args(["+short", "+time=1", "+tries=1", "-x", &ip, "@224.0.0.251", "-p", "5353"]).output(),
    )
    .await
    .ok()?
    .ok()?;
    ler_nome_mdns(&String::from_utf8_lossy(&o.stdout))
}

pub async fn varrer(app: &AppHandle, actor: &str) -> Result<Resumo, String> {
    {
        let mut g = VARRENDO.lock().map_err(es)?;
        if *g {
            return Err("Uma varredura já está em andamento.".into());
        }
        *g = true;
    }
    let r = varrer_de_fato(app, actor).await;
    if let Ok(mut g) = VARRENDO.lock() {
        *g = false;
    }
    r
}

async fn varrer_de_fato(app: &AppHandle, actor: &str) -> Result<Resumo, String> {
    if run(app, |c| Ok(cfg(c, "ativo")))? != "1" {
        return Err("Ligue o módulo Rede primeiro.".into());
    }
    let iface = tokio::task::spawn_blocking(interface).await.map_err(es)??;
    let ip: Ipv4Addr = iface.ip.parse().map_err(es)?;
    let masc: Ipv4Addr = iface.mascara.parse().map_err(es)?;
    sondar(&hosts(ip, masc)).await;
    let tabela = tokio::task::spawn_blocking(ler_tabela_arp).await.map_err(es)??;
    let mut vistos = ler_arp(&tabela, &iface.nome);
    if !vistos.iter().any(|(ip, _)| ip.to_string() == iface.gateway) {
        return Err(SEM_PERMISSAO.into()); // o roteador sempre está na tabela de quem pode vê-la
    }
    if let (Ok(meu), false) = (iface.ip.parse::<Ipv4Addr>(), iface.mac.is_empty()) {
        if !vistos.iter().any(|(_, m)| *m == iface.mac) {
            vistos.push((meu, iface.mac.clone()));
        }
    }
    let agora = now_secs() as i64;
    let r = run(app, |c| {
        let r = aplicar(c, &vistos, agora, Some(&iface))?;
        set_cfg(c, "ultima", &agora.to_string())?;
        auditar(c, actor, "varredura", &format!("{} na rede, {} novo(s)", r.online, r.novos.len()))?;
        Ok(r)
    })?;
    // nomes por mDNS só para quem ainda não tem (em paralelo, no máximo 12)
    let sem_nome: Vec<(String, String)> = run(app, |c| {
        let mut st = c.prepare("SELECT mac, ip FROM rede_disp WHERE online=1 AND nome='' AND papel<>'este-mac' LIMIT 64").map_err(es)?;
        let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
        Ok(v)
    })?;
    for lote in sem_nome.chunks(12) {
        let mut js = tokio::task::JoinSet::new();
        for (mac, ip) in lote.iter().cloned() {
            js.spawn(async move { (mac, nome_mdns(ip).await) });
        }
        while let Some(Ok((mac, nome))) = js.join_next().await {
            if let Some(n) = nome {
                let _ = with(app, |c| c.execute("UPDATE rede_disp SET nome=?2 WHERE mac=?1", params![mac, n]));
            }
        }
    }
    if !r.novos.is_empty() {
        let _ = app.emit("rede-novos", r.novos.len());
    }
    Ok(r)
}

pub const SEM_PERMISSAO: &str = "O macOS escondeu os aparelhos da rede do Excalibur. Permita em Ajustes do Sistema › Privacidade e Segurança › Rede Local e varra de novo.";

/// A tabela ARP inteira (sysctl no próprio processo; `arp -an` como reserva). Logo depois da sondagem a tabela ainda
/// cresce e pode vir vazia: tenta de novo.
/// Vazia de vez (nem o roteador, que o Mac sempre conhece): o macOS está escondendo a tabela porque o app não tem a
/// permissão de Rede Local — e o Excalibur diz isso em vez de mostrar uma rede vazia.
fn ler_tabela_arp() -> Result<String, String> {
    for tentativa in 0..3 {
        if tentativa > 0 {
            std::thread::sleep(Duration::from_millis(300));
        }
        // primeiro no próprio processo: a permissão de Rede Local é do Excalibur, e o `arp` filho não a herda
        if let Some(s) = tabela_arp_nativa().filter(|s| !s.trim().is_empty()) {
            return Ok(s);
        }
        let o = Command::new("/usr/sbin/arp").arg("-an").output().map_err(|e| format!("arp indisponível: {e}"))?;
        let s = String::from_utf8_lossy(&o.stdout).into_owned();
        if !s.trim().is_empty() {
            return Ok(s);
        }
    }
    Err(SEM_PERMISSAO.into())
}

/// A tabela ARP lida pelo sysctl de rotas (NET_RT_FLAGS + RTF_LLINFO), no mesmo formato de `arp -an` para reaproveitar
/// `ler_arp`. Entradas incompletas (sem MAC) ficam de fora. `None` se o sysctl falhar.
#[cfg(target_os = "macos")]
fn tabela_arp_nativa() -> Option<String> {
    use std::mem::size_of;
    let mut mib = [libc::CTL_NET, libc::PF_ROUTE, 0, libc::AF_INET, libc::NET_RT_FLAGS, libc::RTF_LLINFO];
    let mut buf: Vec<u8> = Vec::new();
    // a tabela pode crescer entre medir e ler: mede de novo algumas vezes
    for _ in 0..4 {
        let mut tam: libc::size_t = 0;
        // SAFETY: mib válido; ponteiro nulo pede só o tamanho
        if unsafe { libc::sysctl(mib.as_mut_ptr(), mib.len() as u32, std::ptr::null_mut(), &mut tam, std::ptr::null_mut(), 0) } != 0 {
            return None;
        }
        tam += tam / 4 + 512;
        buf = vec![0u8; tam];
        // SAFETY: buf tem `tam` bytes graváveis
        if unsafe { libc::sysctl(mib.as_mut_ptr(), mib.len() as u32, buf.as_mut_ptr().cast(), &mut tam, std::ptr::null_mut(), 0) } == 0 {
            buf.truncate(tam);
            break;
        }
        buf.clear();
        if std::io::Error::last_os_error().raw_os_error() != Some(libc::ENOMEM) {
            return None;
        }
    }
    let arredonda = |n: usize| if n == 0 { 4 } else { 1 + ((n - 1) | 3) };
    let mut out = String::new();
    let mut off = 0usize;
    while off + size_of::<libc::rt_msghdr>() <= buf.len() {
        // SAFETY: há bytes suficientes para o cabeçalho; leitura sem exigir alinhamento
        let rtm: libc::rt_msghdr = unsafe { std::ptr::read_unaligned(buf.as_ptr().add(off).cast()) };
        let fim = off + rtm.rtm_msglen as usize;
        if rtm.rtm_msglen == 0 || fim > buf.len() {
            break;
        }
        let ini = off + size_of::<libc::rt_msghdr>();
        off = fim;
        if ini + size_of::<libc::sockaddr_in>() > fim {
            continue;
        }
        // SAFETY: dentro da mensagem
        let sin: libc::sockaddr_in = unsafe { std::ptr::read_unaligned(buf.as_ptr().add(ini).cast()) };
        if sin.sin_family as i32 != libc::AF_INET {
            continue;
        }
        let ip = Ipv4Addr::from(u32::from_be(sin.sin_addr.s_addr));
        let dl_ini = ini + arredonda(sin.sin_len as usize);
        if dl_ini + 8 > fim {
            continue;
        }
        // cabeçalho fixo do sockaddr_dl: len, family, index(2), type, nlen, alen, slen; depois sdl_data
        let b = &buf[dl_ini..fim];
        if b[1] as i32 != libc::AF_LINK {
            continue;
        }
        let (indice, nlen, alen) = (u16::from_ne_bytes([b[2], b[3]]), b[5] as usize, b[6] as usize);
        if alen != 6 || 8 + nlen + alen > b.len() {
            continue; // incompleta (sem MAC) ou não Ethernet/Wi-Fi
        }
        let mac = b[8 + nlen..8 + nlen + 6].iter().map(|x| format!("{x:x}")).collect::<Vec<_>>().join(":");
        let mut nome = [0 as libc::c_char; libc::IF_NAMESIZE];
        // SAFETY: nome tem IF_NAMESIZE bytes, como if_indextoname exige
        if unsafe { libc::if_indextoname(indice as u32, nome.as_mut_ptr()) }.is_null() {
            continue;
        }
        // SAFETY: if_indextoname escreveu uma string terminada em zero
        let nome = unsafe { std::ffi::CStr::from_ptr(nome.as_ptr()) }.to_string_lossy();
        out.push_str(&format!("? ({ip}) at {mac} on {nome} ifscope [ethernet]\n"));
    }
    Some(out)
}
#[cfg(not(target_os = "macos"))]
fn tabela_arp_nativa() -> Option<String> {
    None
}

// ================================================================ tráfego deste Mac

#[derive(Debug, Serialize, Default)]
pub struct Contadores {
    pub iface: String,
    pub rx: u64,
    pub tx: u64,
    pub ms: u64,
}

#[cfg(target_os = "macos")]
fn contadores(nome: &str) -> Option<(u64, u64)> {
    // getifaddrs: os bytes da interface vêm em `if_data` do registro AF_LINK (contadores de 32 bits; a interface calcula
    // a diferença com a volta do contador)
    unsafe {
        let mut lista: *mut libc::ifaddrs = std::ptr::null_mut();
        if libc::getifaddrs(&mut lista) != 0 {
            return None;
        }
        let mut p = lista;
        let mut achou = None;
        while !p.is_null() {
            let i = &*p;
            if !i.ifa_addr.is_null() && (*i.ifa_addr).sa_family as i32 == libc::AF_LINK && !i.ifa_data.is_null() {
                let n = std::ffi::CStr::from_ptr(i.ifa_name).to_string_lossy();
                if n == nome {
                    let d = &*(i.ifa_data as *const libc::if_data);
                    achou = Some((d.ifi_ibytes as u64, d.ifi_obytes as u64));
                    break;
                }
            }
            p = i.ifa_next;
        }
        libc::freeifaddrs(lista);
        achou
    }
}
#[cfg(not(target_os = "macos"))]
fn contadores(_nome: &str) -> Option<(u64, u64)> {
    None
}

static IFACE: Lazy<Mutex<Option<(String, u64)>>> = Lazy::new(|| Mutex::new(None));

/// Contadores de bytes da interface (a interface consulta com a janela à vista; sem processo do sistema).
#[tauri::command]
pub async fn rede_trafego() -> Result<Contadores, String> {
    let agora = now_secs();
    // o nome da interface muda pouco: relê a rota no máximo a cada 60 s
    let cache = IFACE.lock().map_err(es)?.clone();
    let nome = match cache {
        Some((n, t)) if agora.saturating_sub(t) < 60 => n,
        _ => {
            let n = tokio::task::spawn_blocking(|| rodar("/sbin/route", &["-n", "get", "default"]).and_then(|s| ler_rota(&s)).map(|(_, i)| i))
                .await
                .map_err(es)?
                .ok_or("Sem conexão de rede.")?;
            *IFACE.lock().map_err(es)? = Some((n.clone(), agora));
            n
        }
    };
    let (rx, tx) = contadores(&nome).ok_or("Contadores da interface indisponíveis.")?;
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    Ok(Contadores { iface: nome, rx, tx, ms })
}

/// `nettop -P -L 1 -x -J bytes_in,bytes_out` → (app, entrada, saída), maiores primeiro.
pub fn ler_nettop(s: &str) -> Vec<(String, u64, u64)> {
    let mut v: Vec<(String, u64, u64)> = s
        .lines()
        .skip(1)
        .filter_map(|l| {
            let mut c = l.split(',');
            let nome = c.next()?.trim();
            let (a, b) = (c.next()?.trim().parse().ok()?, c.next()?.trim().parse().ok()?);
            // "Google Chrome H.1234" → "Google Chrome"
            let nome = nome.rsplit_once('.').map(|(n, pid)| if pid.chars().all(|c| c.is_ascii_digit()) { n } else { nome }).unwrap_or(nome);
            (!nome.is_empty()).then(|| (nome.to_string(), a, b))
        })
        .filter(|(_, a, b)| a + b > 0)
        .collect();
    v.sort_by_key(|(_, a, b)| std::cmp::Reverse(a + b));
    v.truncate(20);
    v
}

/// Tráfego por app desde que cada um abriu (uma leitura, sob pedido).
#[tauri::command]
pub async fn rede_trafego_apps() -> Result<Vec<(String, u64, u64)>, String> {
    let o = tokio::time::timeout(Duration::from_secs(8), tokio::process::Command::new("/usr/bin/nettop").args(["-P", "-L", "1", "-x", "-J", "bytes_in,bytes_out"]).output())
        .await
        .map_err(|_| "O nettop demorou demais.".to_string())?
        .map_err(|_| "nettop indisponível neste sistema.".to_string())?;
    Ok(ler_nettop(&String::from_utf8_lossy(&o.stdout)))
}

// ================================================================ Elo automático

static VIGIA: Mutex<bool> = Mutex::new(false);

/// Com "Elo automático" ligado: a cada 5 min lê a tabela ARP (sem enviar nada); se o celular pareado estiver na
/// rede e o Elo desligado, liga o servidor do Elo para ele reconectar. Para sozinho quando a opção é desligada.
pub fn vigiar(app: &AppHandle) {
    let ligado = with(app, |c| Ok(cfg(c, "ativo") == "1" && cfg(c, "elo_auto") == "1")).unwrap_or(false);
    if !ligado {
        return;
    }
    {
        let Ok(mut g) = VIGIA.lock() else { return };
        if *g {
            return;
        }
        *g = true;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let (seguir, cel) = with(&app, |c| {
                let cel: Option<String> = c.query_row("SELECT mac FROM rede_disp WHERE celular=1", [], |r| r.get(0)).optional()?;
                Ok((cfg(c, "ativo") == "1" && cfg(c, "elo_auto") == "1", cel))
            })
            .unwrap_or((false, None));
            if !seguir {
                break;
            }
            if let Some(mac) = cel {
                let tabela = tokio::task::spawn_blocking(ler_tabela_arp).await.ok().and_then(Result::ok).unwrap_or_default();
                let presente = tabela.lines().any(|l| l.split(" at ").nth(1).and_then(|x| x.split_whitespace().next()).and_then(normalizar_mac).as_deref() == Some(mac.as_str()));
                if presente && !crate::elo::ligado() && crate::elo::pareado(&app) && crate::elo::ligar_servidor(&app).await.is_ok() {
                    let _ = run(&app, |c| auditar(c, "sistema", "Elo ligado", "o celular pareado apareceu na rede"));
                    let _ = app.emit("rede-elo", true);
                }
            }
            tokio::time::sleep(Duration::from_secs(300)).await;
        }
        if let Ok(mut g) = VIGIA.lock() {
            *g = false;
        }
    });
}

/// O Elo avisa quando o celular pareado conecta: com a Rede ligada, o MAC dele (pela tabela ARP) vira "celular do Elo".
pub fn celular_conectou(app: &AppHandle, ip: std::net::IpAddr) {
    let std::net::IpAddr::V4(ip) = ip else { return };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if with(&app, |c| Ok(cfg(c, "ativo"))).unwrap_or_default() != "1" {
            return;
        }
        let tabela = tokio::task::spawn_blocking(ler_tabela_arp).await.ok().and_then(Result::ok).unwrap_or_default();
        let mac = tabela.lines().find_map(|l| {
            let a = l.split('(').nth(1)?.split(')').next()?.parse::<Ipv4Addr>().ok()?;
            (a == ip).then(|| l.split(" at ").nth(1)?.split_whitespace().next().and_then(normalizar_mac)).flatten()
        });
        if let Some(mac) = mac {
            let agora = now_secs() as i64;
            let _ = run(&app, |c| {
                aplicar_um(c, ip, &mac, agora)?;
                let ja: bool = c.query_row("SELECT celular FROM rede_disp WHERE mac=?1", [&mac], |r| r.get(0)).map_err(es)?;
                if !ja {
                    marcar(c, &mac, "celular", true, "sistema")?;
                }
                Ok(())
            });
        }
    });
}

/// Registra um aparelho visto fora da varredura (sem tirar os outros da rede).
fn aplicar_um(c: &Connection, ip: Ipv4Addr, mac: &str, agora: i64) -> Result<(), String> {
    let existe: Option<i64> = c.query_row("SELECT online FROM rede_disp WHERE mac=?1", [mac], |r| r.get(0)).optional().map_err(es)?;
    match existe {
        None => {
            c.execute(
                "INSERT INTO rede_disp(mac, ip, fabricante, privado, primeiro, ultimo, online) VALUES(?1, ?2, ?3, ?4, ?5, ?5, 1)",
                params![mac, ip.to_string(), fabricante(mac).unwrap_or(""), mac_privado(mac), agora],
            )
            .map_err(es)?;
            c.execute("INSERT INTO rede_sessoes(mac, inicio) VALUES(?1, ?2)", params![mac, agora]).map_err(es)?;
        }
        Some(on) => {
            c.execute("UPDATE rede_disp SET ip=?2, ultimo=?3, online=1 WHERE mac=?1", params![mac, ip.to_string(), agora]).map_err(es)?;
            if on == 0 {
                c.execute("INSERT INTO rede_sessoes(mac, inicio) VALUES(?1, ?2)", params![mac, agora]).map_err(es)?;
            }
        }
    }
    Ok(())
}

pub fn iniciar(app: &AppHandle) {
    vigiar(app);
}

// ================================================================ comandos

fn ator(a: &Option<String>) -> &str {
    a.as_deref().unwrap_or("voce")
}

#[derive(Serialize)]
pub struct Estado {
    pub ativo: bool,
    pub elo_auto: bool,
    pub ultima: Option<i64>,
    pub interface: Option<Interface>,
    pub erro: Option<String>,
}

#[tauri::command]
pub async fn rede_estado(app: AppHandle) -> Result<Estado, String> {
    let (ativo, elo_auto, ultima) = run(&app, |c| Ok((cfg(c, "ativo") == "1", cfg(c, "elo_auto") == "1", cfg(c, "ultima").parse().ok())))?;
    let i = tokio::task::spawn_blocking(interface).await.map_err(es)?;
    let (interface, erro) = match i {
        Ok(i) => (Some(i), None),
        Err(e) => (None, Some(e)),
    };
    Ok(Estado { ativo, elo_auto, ultima, interface, erro })
}

#[tauri::command]
pub fn rede_configurar(app: AppHandle, ativo: Option<bool>, elo_auto: Option<bool>) -> Result<(), String> {
    run(&app, |c| {
        if let Some(a) = ativo {
            set_cfg(c, "ativo", if a { "1" } else { "0" })?;
            auditar(c, "voce", if a { "módulo ligado" } else { "módulo desligado" }, "")?;
            if !a {
                // desligado: ninguém fica "online" para sempre
                c.execute("UPDATE rede_sessoes SET fim=(SELECT ultimo FROM rede_disp d WHERE d.mac=rede_sessoes.mac) WHERE fim IS NULL", []).map_err(es)?;
                c.execute("UPDATE rede_disp SET online=0", []).map_err(es)?;
            }
        }
        if let Some(e) = elo_auto {
            set_cfg(c, "elo_auto", if e { "1" } else { "0" })?;
            auditar(c, "voce", if e { "Elo automático ligado" } else { "Elo automático desligado" }, "")?;
        }
        Ok(())
    })?;
    vigiar(&app);
    Ok(())
}

#[tauri::command]
pub async fn rede_varrer(app: AppHandle, actor: Option<String>) -> Result<Resumo, String> {
    varrer(&app, ator(&actor)).await
}

#[tauri::command]
pub fn rede_lista(app: AppHandle) -> Result<Vec<Disp>, String> {
    run(&app, |c| lista(c, now_secs() as i64))
}

#[tauri::command]
pub fn rede_historico(app: AppHandle, mac: String) -> Result<Historico, String> {
    run(&app, |c| historico(c, &mac_ok(&mac)?, now_secs() as i64))
}

#[tauri::command]
pub fn rede_apelidar(app: AppHandle, mac: String, apelido: String, actor: Option<String>) -> Result<String, String> {
    run(&app, |c| apelidar(c, &mac, &apelido, ator(&actor)))
}

#[tauri::command]
pub fn rede_marcar(app: AppHandle, mac: String, campo: String, valor: bool, actor: Option<String>) -> Result<(), String> {
    run(&app, |c| marcar(c, &mac, &campo, valor, ator(&actor)))
}

/// Esquece um aparelho e o histórico dele (pede confirmação na interface). Se ele voltar, aparece como novo.
#[tauri::command]
pub fn rede_esquecer(app: AppHandle, mac: String) -> Result<(), String> {
    run(&app, |c| {
        let mac = mac_ok(&mac)?;
        c.execute("DELETE FROM rede_disp WHERE mac=?1", [&mac]).map_err(es)?;
        auditar(c, "voce", "aparelho esquecido", &mac)
    })
}

#[tauri::command]
pub fn rede_audit_list(app: AppHandle) -> Result<Vec<(i64, String, String, String)>, String> {
    run(&app, |c| {
        let mut st = c.prepare("SELECT at, actor, action, detail FROM rede_audit ORDER BY id DESC LIMIT 300").map_err(es)?;
        let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
        Ok(v)
    })
}

/// A Nova registra as consultas que faz (as mudanças já entram pelo `actor`).
#[tauri::command]
pub fn rede_audit_add(app: AppHandle, action: String, detail: String) -> Result<(), String> {
    run(&app, |c| auditar(c, "nova", &action.chars().take(80).collect::<String>(), &detail))
}

// ================================================================ testes

#[cfg(test)]
mod tests {
    use super::*;

    fn banco() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c
    }

    #[test]
    fn mac_fabricante_e_privado() {
        assert_eq!(normalizar_mac("40:e:f3:71:59:22").as_deref(), Some("40:0e:f3:71:59:22"));
        assert_eq!(normalizar_mac("ff:ff:ff:ff:ff"), None);
        assert_eq!(normalizar_mac("zz:0:0:0:0:0"), None);
        assert!(mac_privado("e6:cb:fa:c1:91:38") && !mac_privado("40:0e:f3:71:59:22"));
        assert_eq!(fabricante("e6:cb:fa:c1:91:38"), None, "MAC privado não tem fabricante");
        // prefixos públicos do IEEE
        assert_eq!(fabricante("00:03:93:00:00:01"), Some("Apple"));
        assert_eq!(fabricante("b8:27:eb:12:34:56"), Some("Raspberry Pi"));
        assert_eq!(fabricante("24:0a:c4:00:00:00"), Some("Espressif"));
        assert_eq!(fabricante("fc:ff:ff:00:00:01"), None, "prefixo sem dono");
        assert!(OUI.nomes.len() > 50 && OUI.tabela.len() % 4 == 0);
    }

    #[test]
    fn arp_rota_e_hosts() {
        let arp = "? (192.168.100.1) at 40:e:f3:71:59:22 on en0 ifscope [ethernet]\n\
                   ? (192.168.100.3) at e6:cb:fa:c1:91:38 on en0 ifscope permanent [ethernet]\n\
                   ? (192.168.100.7) at (incomplete) on en0 ifscope [ethernet]\n\
                   ? (192.168.100.255) at ff:ff:ff:ff:ff:ff on en0 ifscope [ethernet]\n\
                   ? (224.0.0.251) at 1:0:5e:0:0:fb on en0 ifscope permanent [ethernet]\n\
                   ? (10.0.0.2) at 0:3:93:0:0:1 on en5 ifscope [ethernet]\n\
                   ? (192.168.100.9) at 0:3:93:0:0:1 on en0 ifscope [ethernet]";
        let v = ler_arp(arp, "en0");
        assert_eq!(v.iter().map(|(i, _)| i.to_string()).collect::<Vec<_>>(), ["192.168.100.1", "192.168.100.3", "192.168.100.9"]);
        assert_eq!(ler_rota("   route to: default\n    gateway: 192.168.100.1\n  interface: en0\n"), Some(("192.168.100.1".parse().unwrap(), "en0".into())));
        assert_eq!(ler_rota("route: writing to routing socket: not in table"), None);
        let h = hosts("192.168.1.10".parse().unwrap(), "255.255.255.0".parse().unwrap());
        assert_eq!(h.len(), 253);
        assert!(!h.contains(&"192.168.1.10".parse().unwrap()) && h[0].to_string() == "192.168.1.1" && h[252].to_string() == "192.168.1.254");
        assert!(hosts("10.0.0.5".parse().unwrap(), "255.0.0.0".parse().unwrap()).is_empty(), "rede grande demais não é varrida");
        assert_eq!(ler_nome_mdns("iPhone-de-Ana.local.\n").as_deref(), Some("iPhone-de-Ana"));
        assert_eq!(ler_nome_mdns(";; connection timed out; no servers could be reached\n"), None);
    }

    #[test]
    fn sessoes_entram_e_saem() {
        let c = banco();
        let i = Interface { nome: "en0".into(), ip: "192.168.1.3".into(), mascara: "255.255.255.0".into(), cidr: "".into(), gateway: "192.168.1.1".into(), mac: "aa:00:00:00:00:03".into() };
        let v = |l: &[(&str, &str)]| l.iter().map(|(a, m)| (a.parse::<Ipv4Addr>().unwrap(), m.to_string())).collect::<Vec<_>>();
        let r = aplicar(&c, &v(&[("192.168.1.1", "00:03:93:00:00:01"), ("192.168.1.3", "aa:00:00:00:00:03"), ("192.168.1.9", "b8:27:eb:00:00:09")]), 1000, Some(&i)).unwrap();
        assert_eq!((r.online, r.novos.clone(), r.sairam), (3, vec!["b8:27:eb:00:00:09".to_string()], 0), "roteador e este Mac não contam como novos");
        // o Raspberry sai; o roteador continua
        let r = aplicar(&c, &v(&[("192.168.1.1", "00:03:93:00:00:01"), ("192.168.1.3", "aa:00:00:00:00:03")]), 1600, Some(&i)).unwrap();
        assert_eq!((r.online, r.sairam), (2, 1));
        // volta: nova sessão
        aplicar(&c, &v(&[("192.168.1.1", "00:03:93:00:00:01"), ("192.168.1.3", "aa:00:00:00:00:03"), ("192.168.1.12", "b8:27:eb:00:00:09")]), 2000, Some(&i)).unwrap();
        let s: Vec<(i64, Option<i64>)> = {
            let mut st = c.prepare("SELECT inicio, fim FROM rede_sessoes WHERE mac='b8:27:eb:00:00:09' ORDER BY inicio").unwrap();
            st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(Result::unwrap).collect()
        };
        assert_eq!(s, vec![(1000, Some(1000)), (2000, None)], "sai no último momento em que foi visto");
        let l = lista(&c, 2100).unwrap();
        let rasp = l.iter().find(|d| d.mac == "b8:27:eb:00:00:09").unwrap();
        assert_eq!((rasp.ip.as_str(), rasp.fabricante.as_str(), rasp.online, rasp.desde), ("192.168.1.12", "Raspberry Pi", true, Some(2000)));
        assert_eq!(l.iter().find(|d| d.papel == "roteador").unwrap().fabricante, "Apple");
        assert!(l.iter().any(|d| d.papel == "este-mac"));
        // apelido, marcações e registro
        assert_eq!(apelidar(&c, "b8:27:eb:0:0:9", "  Servidor da sala ", "nova").unwrap(), "");
        marcar(&c, "b8:27:eb:00:00:09", "celular", true, "voce").unwrap();
        marcar(&c, "00:03:93:00:00:01", "celular", true, "voce").unwrap();
        let cel: Vec<String> = c.prepare("SELECT mac FROM rede_disp WHERE celular=1").unwrap().query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        assert_eq!(cel, ["00:03:93:00:00:01"], "um celular do Elo só");
        assert!(marcar(&c, "b8:27:eb:00:00:09", "admin", true, "voce").is_err());
        assert_eq!(c.query_row("SELECT apelido FROM rede_disp WHERE mac='b8:27:eb:00:00:09'", [], |r| r.get::<_, String>(0)).unwrap(), "Servidor da sala");
        assert_eq!(c.query_row("SELECT COUNT(*) FROM rede_audit WHERE actor='nova'", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
        let h = historico(&c, "b8:27:eb:00:00:09", 2100).unwrap();
        assert_eq!(h.dias.len(), 14);
    }

    #[test]
    fn tempo_em_um_intervalo() {
        let s = [(100, Some(200)), (300, None), (50, Some(90))];
        assert_eq!(sobreposicao(&s, 0, 1000, 400), 100 + 100 + 40);
        assert_eq!(sobreposicao(&s, 150, 350, 400), 50 + 50);
        assert_eq!(sobreposicao(&s, 500, 600, 400), 0);
    }

    /// Varredura de verdade nesta rede (`cargo test -- --ignored varredura_real`).
    #[test]
    #[ignore]
    fn varredura_real() {
        let i = interface().unwrap();
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(sondar(&hosts(i.ip.parse().unwrap(), i.mascara.parse().unwrap())));
        let v = match ler_tabela_arp() {
            Ok(t) => ler_arp(&t, &i.nome),
            Err(e) => return eprintln!("{e}"), // binário de teste sem permissão de Rede Local
        };
        eprintln!("{i:?} {v:?}");
        assert!(v.iter().any(|(ip, _)| ip.to_string() == i.gateway));
    }

    /// A tabela pelo sysctl, no próprio processo. Precisa da permissão de Rede Local, que o macOS guarda pelo
    /// identificador: copie o binário de teste, assine com `codesign -f -s - --identifier org.excalibur.workos` e rode
    /// `<binário> --ignored tabela_nativa --nocapture`. (O `arp` filho continua vendo a tabela vazia: foi esse o defeito.)
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore]
    fn tabela_nativa() {
        let i = interface().unwrap();
        let nativa = ler_arp(&tabela_arp_nativa().unwrap(), &i.nome);
        eprintln!("{nativa:?}");
        assert!(nativa.iter().any(|(ip, _)| ip.to_string() == i.gateway), "sem o roteador: falta a permissão de Rede Local");
    }

    #[test]
    fn nettop_por_app() {
        let s = "time,bytes_in,bytes_out,\nGoogle Chrome H.812,120000,3000,\nmDNSResponder.300,10,20,\nkernel_task.0,0,0,\nlixo\n";
        assert_eq!(ler_nettop(s), vec![("Google Chrome H".to_string(), 120000, 3000), ("mDNSResponder".to_string(), 10, 20)]);
    }
}
