//! Lichess (lichess.org, API pública): puzzle diário, partidas recentes de um usuário e jogo online pela Board API.
//! Privacidade: nada sai do computador até o usuário pedir (abrir o puzzle, buscar partidas, jogar online).
//! O token pessoal (escopo `board:play`) fica **só no Cofre** (`lichess_token`); a interface nunca o recebe de volta.
//! Respeita o Tor quando ligado. Streams NDJSON viram eventos `xadrez-lichess` para a interface.

use super::regras::Posicao;
use super::Problema;
use crate::state::{now_secs, AppState};
use once_cell::sync::Lazy;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager};

const BASE: &str = "https://lichess.org";
const SEGREDO: &str = "lichess_token";

static JOGOS: Lazy<Mutex<HashMap<String, JoinHandle<()>>>> = Lazy::new(|| Mutex::new(HashMap::new()));
static BUSCA: Lazy<Mutex<Vec<JoinHandle<()>>>> = Lazy::new(|| Mutex::new(Vec::new()));
static CONTA: Lazy<Mutex<Option<String>>> = Lazy::new(|| Mutex::new(None));

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub fn id_valido(id: &str) -> bool {
    (8..=12).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric())
}
pub fn usuario_valido(u: &str) -> bool {
    (2..=30).contains(&u.len()) && u.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}
pub fn token_valido(t: &str) -> bool {
    (10..=120).contains(&t.len()) && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}
pub fn uci_valido(m: &str) -> bool {
    let b = m.as_bytes();
    (b.len() == 4 || b.len() == 5)
        && (b'a'..=b'h').contains(&b[0])
        && (b'1'..=b'8').contains(&b[1])
        && (b'a'..=b'h').contains(&b[2])
        && (b'1'..=b'8').contains(&b[3])
        && (b.len() == 4 || b"qrbn".contains(&b[4]))
}

fn cliente(app: &AppHandle, stream: bool) -> Result<reqwest::Client, String> {
    let mut cb = reqwest::Client::builder().connect_timeout(Duration::from_secs(15)).user_agent("Excalibur-Gambito");
    if !stream {
        cb = cb.timeout(Duration::from_secs(20));
    }
    if app.state::<AppState>().tor_on.load(Ordering::Relaxed) {
        cb = cb.proxy(reqwest::Proxy::all(crate::tor::SOCKS_REMOTE_DNS).map_err(es)?);
    }
    cb.build().map_err(es)
}

fn token(app: &AppHandle) -> Result<String, String> {
    crate::bainha::comandos::segredo(&app.state::<AppState>(), SEGREDO)
        .map_err(|e| if e.contains("bloqueado") { "Desbloqueie o Cofre para usar sua conta do Lichess.".to_string() } else { e })?
        .filter(|t| !t.is_empty())
        .ok_or_else(|| "Conecte sua conta do Lichess (token pessoal) primeiro.".to_string())
}

fn erro_http(s: reqwest::StatusCode) -> String {
    match s.as_u16() {
        401 => "O Lichess recusou o token (expirado ou sem o escopo board:play).".into(),
        404 => "Não encontrado no Lichess.".into(),
        429 => "O Lichess pediu para esperar um pouco (limite de pedidos). Tente em 1 minuto.".into(),
        c => format!("O Lichess respondeu com erro {c}."),
    }
}

async fn conta_remota(app: &AppHandle, tk: &str) -> Result<String, String> {
    let r = cliente(app, false)?.get(format!("{BASE}/api/account")).bearer_auth(tk).send().await.map_err(|_| "Sem conexão com o Lichess.".to_string())?;
    if !r.status().is_success() {
        return Err(erro_http(r.status()));
    }
    let v: Value = r.json().await.map_err(es)?;
    let u = v["username"].as_str().filter(|u| usuario_valido(u)).ok_or("Resposta inesperada do Lichess.")?.to_string();
    if let Ok(mut g) = CONTA.lock() {
        *g = Some(u.clone());
    }
    Ok(u)
}

#[derive(Serialize)]
pub struct Conta {
    pub conectado: bool,
    pub usuario: Option<String>,
    /// O token existe, mas o Cofre está bloqueado.
    pub cofre_bloqueado: bool,
}

/// Estado da conta sem rede (usa o nome guardado na sessão; a primeira consulta busca no Lichess).
#[tauri::command]
pub async fn xz_lichess_conta(app: AppHandle) -> Result<Conta, String> {
    let tk = match crate::bainha::comandos::segredo(&app.state::<AppState>(), SEGREDO) {
        Ok(t) => t.filter(|t| !t.is_empty()),
        Err(e) if e.contains("bloqueado") => return Ok(Conta { conectado: false, usuario: None, cofre_bloqueado: true }),
        Err(e) => return Err(e),
    };
    let Some(tk) = tk else { return Ok(Conta { conectado: false, usuario: None, cofre_bloqueado: false }) };
    let cache = CONTA.lock().ok().and_then(|g| g.clone());
    let usuario = match cache {
        Some(u) => Some(u),
        None => conta_remota(&app, &tk).await.ok(),
    };
    Ok(Conta { conectado: true, usuario, cofre_bloqueado: false })
}

/// Confere o token no Lichess e só então guarda no Cofre.
#[tauri::command]
pub async fn xz_lichess_entrar(app: AppHandle, token: String) -> Result<String, String> {
    let t = token.trim().to_string();
    if !token_valido(&t) {
        return Err("Token inválido. Crie um em lichess.org/account/oauth/token com o escopo board:play.".into());
    }
    let u = conta_remota(&app, &t).await?;
    crate::bainha::comandos::definir_segredo(&app.state::<AppState>(), SEGREDO, &t)?;
    Ok(u)
}

#[tauri::command]
pub fn xz_lichess_sair(app: AppHandle) -> Result<(), String> {
    if let Ok(mut g) = CONTA.lock() {
        *g = None;
    }
    crate::bainha::comandos::definir_segredo(&app.state::<AppState>(), SEGREDO, "")
}

/// JSON de /api/puzzle/daily → problema (posição conferida e solução validada lance a lance).
pub fn problema_de_json(v: &Value) -> Result<Problema, String> {
    let pz = &v["puzzle"];
    let id = pz["id"].as_str().filter(|s| s.len() <= 12 && s.chars().all(|c| c.is_ascii_alphanumeric())).ok_or("Puzzle sem id.")?;
    let mut p = Posicao::inicial();
    let mut ultimo = String::new();
    for t in v["game"]["pgn"].as_str().ok_or("Puzzle sem partida.")?.split_whitespace() {
        let m = p.ler_lance(t).ok_or("Partida do puzzle inválida.")?;
        ultimo = m.uci();
        p = p.jogar(m);
    }
    let solucao: Vec<String> = pz["solution"].as_array().ok_or("Puzzle sem solução.")?.iter().filter_map(|x| x.as_str().map(String::from)).collect();
    let mut q = p.clone();
    for m in &solucao {
        let l = q.ler_lance(m).ok_or("Solução do puzzle inválida.")?;
        q = q.jogar(l);
    }
    Ok(Problema {
        id: id.into(),
        fen: p.fen(),
        ultimo,
        solucao,
        rating: pz["rating"].as_i64().unwrap_or(0),
        temas: pz["themes"].as_array().map(|a| a.iter().filter_map(|x| x.as_str()).take(12).map(String::from).collect()).unwrap_or_default(),
        resolvido: false,
        ts: now_secs(),
    })
}

#[tauri::command]
pub async fn xz_lichess_diario(app: AppHandle) -> Result<Problema, String> {
    let r = cliente(&app, false)?.get(format!("{BASE}/api/puzzle/daily")).send().await.map_err(|_| "Sem conexão com o Lichess.".to_string())?;
    if !r.status().is_success() {
        return Err(erro_http(r.status()));
    }
    let p = problema_de_json(&r.json().await.map_err(es)?)?;
    super::guardar_problema(&app, &p)?;
    Ok(p)
}

/// Últimas partidas públicas de um usuário (PGN), conferidas pelo motor de regras.
#[tauri::command]
pub async fn xz_lichess_partidas(app: AppHandle, usuario: String, max: Option<u8>) -> Result<Vec<super::pgn::Partida>, String> {
    let u = usuario.trim().to_string();
    if !usuario_valido(&u) {
        return Err("Nome de usuário do Lichess inválido.".into());
    }
    let n = max.unwrap_or(10).clamp(1, 30);
    let r = cliente(&app, false)?
        .get(format!("{BASE}/api/games/user/{u}"))
        .query(&[("max", n.to_string().as_str()), ("clocks", "false"), ("evals", "false"), ("opening", "true")])
        .header("Accept", "application/x-chess-pgn")
        .send()
        .await
        .map_err(|_| "Sem conexão com o Lichess.".to_string())?;
    if !r.status().is_success() {
        return Err(erro_http(r.status()));
    }
    let t = r.text().await.map_err(es)?;
    if t.trim().is_empty() {
        return Ok(vec![]);
    }
    super::pgn::ler_validar(&t)
}

// ------------------------------------------------------------------ jogo online (Board API)

#[derive(Serialize, Debug, Default, PartialEq, Clone)]
pub struct EventoJogo {
    pub jogo: String,
    /// inicio | partida | estado | fim | oponente | erro
    pub tipo: String,
    pub brancas: String,
    pub pretas: String,
    pub fen_inicial: Option<String>,
    pub lances: String,
    pub wtime: u64,
    pub btime: u64,
    pub winc: u64,
    pub binc: u64,
    pub status: String,
    /// "white" | "black"
    pub vencedor: Option<String>,
    /// "w" | "b"
    pub minha_cor: Option<String>,
    pub texto: String,
}

fn nome_jogador(v: &Value) -> String {
    if let Some(n) = v["name"].as_str() {
        return n.chars().take(40).collect();
    }
    match v["aiLevel"].as_u64() {
        Some(l) => format!("Stockfish nível {l}"),
        None => "?".into(),
    }
}

fn aplicar_estado(e: &mut EventoJogo, s: &Value) {
    e.lances = s["moves"].as_str().unwrap_or("").split_whitespace().filter(|m| uci_valido(m)).collect::<Vec<_>>().join(" ");
    e.wtime = s["wtime"].as_u64().unwrap_or(0);
    e.btime = s["btime"].as_u64().unwrap_or(0);
    e.winc = s["winc"].as_u64().unwrap_or(0);
    e.binc = s["binc"].as_u64().unwrap_or(0);
    e.status = s["status"].as_str().unwrap_or("").chars().take(20).collect();
    e.vencedor = s["winner"].as_str().filter(|w| *w == "white" || *w == "black").map(String::from);
    if !matches!(e.status.as_str(), "" | "created" | "started") {
        e.tipo = "fim".into();
    }
}

/// Uma linha NDJSON do stream de partida → evento normalizado (None = linha ignorada, ex.: chat).
pub fn evento_de_linha(jogo: &str, v: &Value, eu: Option<&str>) -> Option<EventoJogo> {
    let mut e = EventoJogo { jogo: jogo.into(), ..Default::default() };
    match v["type"].as_str()? {
        "gameFull" => {
            e.tipo = "partida".into();
            e.brancas = nome_jogador(&v["white"]);
            e.pretas = nome_jogador(&v["black"]);
            e.fen_inicial = v["initialFen"].as_str().filter(|f| *f != "startpos").and_then(|f| Posicao::de_fen(f).ok()).map(|p| p.fen());
            let eu = eu.map(str::to_lowercase);
            e.minha_cor = match (v["white"]["id"].as_str(), v["black"]["id"].as_str(), eu.as_deref()) {
                (Some(w), _, Some(u)) if w == u => Some("w".into()),
                (_, Some(b), Some(u)) if b == u => Some("b".into()),
                _ => None,
            };
            aplicar_estado(&mut e, &v["state"]);
        }
        "gameState" => {
            e.tipo = "estado".into();
            aplicar_estado(&mut e, v);
        }
        "opponentGone" => {
            e.tipo = "oponente".into();
            e.texto = if v["gone"].as_bool() == Some(true) { "O oponente saiu da partida.".into() } else { "O oponente voltou.".into() };
        }
        _ => return None,
    }
    Some(e)
}

/// Lê um stream NDJSON chamando `f` a cada objeto. Termina quando o servidor fecha.
async fn ndjson(mut r: reqwest::Response, mut f: impl FnMut(Value) -> bool) -> Result<(), String> {
    let mut buf: Vec<u8> = Vec::new();
    while let Some(ch) = r.chunk().await.map_err(es)? {
        buf.extend_from_slice(&ch);
        while let Some(i) = buf.iter().position(|b| *b == b'\n') {
            let linha: Vec<u8> = buf.drain(..=i).collect();
            let t = String::from_utf8_lossy(&linha);
            if t.trim().is_empty() {
                continue; // keep-alive
            }
            if let Ok(v) = serde_json::from_str::<Value>(t.trim()) {
                if !f(v) {
                    return Ok(());
                }
            }
        }
        if buf.len() > 1_000_000 {
            return Err("Resposta do Lichess grande demais.".into());
        }
    }
    Ok(())
}

fn emitir(app: &AppHandle, e: EventoJogo) {
    let _ = app.emit_to("ui", "xadrez-lichess", e);
}

/// Passa a acompanhar uma partida (stream da Board API). Chamar de novo para a mesma partida reinicia o stream.
#[tauri::command]
pub async fn xz_lichess_seguir(app: AppHandle, jogo: String) -> Result<(), String> {
    if !id_valido(&jogo) {
        return Err("Partida inválida.".into());
    }
    let tk = token(&app)?;
    let eu = match CONTA.lock().ok().and_then(|g| g.clone()) {
        Some(u) => u,
        None => conta_remota(&app, &tk).await?,
    };
    let r = cliente(&app, true)?.get(format!("{BASE}/api/board/game/stream/{jogo}")).bearer_auth(&tk).send().await.map_err(|_| "Sem conexão com o Lichess.".to_string())?;
    if !r.status().is_success() {
        return Err(erro_http(r.status()));
    }
    let (a, j) = (app.clone(), jogo.clone());
    let h = tauri::async_runtime::spawn(async move {
        let res = ndjson(r, |v| {
            if let Some(e) = evento_de_linha(&j, &v, Some(&eu)) {
                let acabou = e.tipo == "fim";
                emitir(&a, e);
                return !acabou;
            }
            true
        })
        .await;
        if let Err(e) = res {
            emitir(&a, EventoJogo { jogo: j.clone(), tipo: "erro".into(), texto: e, ..Default::default() });
        }
        if let Ok(mut g) = JOGOS.lock() {
            g.remove(&j);
        }
    });
    if let Ok(mut g) = JOGOS.lock() {
        if let Some(velho) = g.insert(jogo, h) {
            velho.abort();
        }
    }
    Ok(())
}

#[tauri::command]
pub fn xz_lichess_parar(jogo: String) {
    if let Some(h) = JOGOS.lock().ok().and_then(|mut g| g.remove(&jogo)) {
        h.abort();
    }
}

async fn post(app: &AppHandle, caminho: &str, form: &[(&str, String)]) -> Result<Value, String> {
    let tk = token(app)?;
    let r = cliente(app, false)?.post(format!("{BASE}{caminho}")).bearer_auth(tk).form(form).send().await.map_err(|_| "Sem conexão com o Lichess.".to_string())?;
    if !r.status().is_success() {
        let st = r.status();
        let v: Value = r.json().await.unwrap_or(Value::Null);
        return Err(v["error"].as_str().map(|s| format!("Lichess: {}", s.chars().take(160).collect::<String>())).unwrap_or_else(|| erro_http(st)));
    }
    Ok(r.json().await.unwrap_or(Value::Null))
}

#[tauri::command]
pub async fn xz_lichess_lance(app: AppHandle, jogo: String, lance: String) -> Result<(), String> {
    if !id_valido(&jogo) || !uci_valido(&lance) {
        return Err("Lance inválido.".into());
    }
    post(&app, &format!("/api/board/game/{jogo}/move/{lance}"), &[]).await.map(|_| ())
}

/// acao: abandonar | empate-sim | empate-nao
#[tauri::command]
pub async fn xz_lichess_acao(app: AppHandle, jogo: String, acao: String) -> Result<(), String> {
    if !id_valido(&jogo) {
        return Err("Partida inválida.".into());
    }
    let c = match acao.as_str() {
        "abandonar" => "resign",
        "empate-sim" => "draw/yes",
        "empate-nao" => "draw/no",
        _ => return Err("Ação desconhecida.".into()),
    };
    post(&app, &format!("/api/board/game/{jogo}/{c}"), &[]).await.map(|_| ())
}

/// Desafia o Stockfish do Lichess (nível 1–8). Devolve o id da partida; depois a interface chama `xz_lichess_seguir`.
#[tauri::command]
pub async fn xz_lichess_desafiar_ia(app: AppHandle, nivel: u8, minutos: u32, incremento: u32, cor: String) -> Result<String, String> {
    let cor = match cor.as_str() {
        "white" | "black" | "random" => cor,
        _ => "random".into(),
    };
    let v = post(
        &app,
        "/api/challenge/ai",
        &[
            ("level", nivel.clamp(1, 8).to_string()),
            ("clock.limit", (minutos.clamp(1, 180) * 60).to_string()),
            ("clock.increment", incremento.min(60).to_string()),
            ("color", cor),
        ],
    )
    .await?;
    v["id"].as_str().filter(|i| id_valido(i)).map(String::from).ok_or_else(|| "Resposta inesperada do Lichess.".into())
}

/// Procura um oponente humano (partida casual). O Lichess segura o pedido aberto até achar alguém;
/// quando a partida começa, o stream de eventos da conta avisa e a interface recebe `tipo: "inicio"`.
#[tauri::command]
pub async fn xz_lichess_buscar(app: AppHandle, minutos: u32, incremento: u32) -> Result<(), String> {
    xz_lichess_cancelar_busca();
    if minutos < 8 {
        // A Board API só permite rápidas e clássicas (estimativa minutos×60 + incremento×40 ≥ 480 s).
        if minutos * 60 + incremento * 40 < 480 {
            return Err("Pela Board API o Lichess só aceita partidas rápidas ou clássicas (ex.: 10+0, 15+10).".into());
        }
    }
    let tk = token(&app)?;
    let eventos = cliente(&app, true)?.get(format!("{BASE}/api/stream/event")).bearer_auth(&tk).send().await.map_err(|_| "Sem conexão com o Lichess.".to_string())?;
    if !eventos.status().is_success() {
        return Err(erro_http(eventos.status()));
    }
    let a = app.clone();
    let ouvinte = tauri::async_runtime::spawn(async move {
        let _ = ndjson(eventos, |v| {
            if v["type"].as_str() == Some("gameStart") {
                if let Some(id) = v["game"]["gameId"].as_str().or(v["game"]["id"].as_str()).filter(|i| id_valido(i)) {
                    emitir(&a, EventoJogo { jogo: id.into(), tipo: "inicio".into(), ..Default::default() });
                    return false;
                }
            }
            true
        })
        .await;
        xz_lichess_cancelar_busca();
    });
    let cli = cliente(&app, true)?;
    let a2 = app.clone();
    let pedido = tauri::async_runtime::spawn(async move {
        let form = [("time", minutos.clamp(1, 180).to_string()), ("increment", incremento.min(60).to_string()), ("rated", "false".into())];
        match cli.post(format!("{BASE}/api/board/seek")).bearer_auth(tk).form(&form).send().await {
            Ok(r) if !r.status().is_success() => emitir(&a2, EventoJogo { tipo: "erro".into(), texto: erro_http(r.status()), ..Default::default() }),
            Ok(r) => {
                let _ = ndjson(r, |_| true).await; // mantém o pedido aberto até o Lichess fechar
            }
            Err(_) => emitir(&a2, EventoJogo { tipo: "erro".into(), texto: "Sem conexão com o Lichess.".into(), ..Default::default() }),
        }
    });
    if let Ok(mut g) = BUSCA.lock() {
        g.push(ouvinte);
        g.push(pedido);
    }
    Ok(())
}

#[tauri::command]
pub fn xz_lichess_cancelar_busca() {
    if let Ok(mut g) = BUSCA.lock() {
        for h in g.drain(..) {
            h.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validacoes() {
        assert!(id_valido("abcd1234") && !id_valido("abc") && !id_valido("abcd/../x"));
        assert!(uci_valido("e2e4") && uci_valido("e7e8q") && !uci_valido("e7e8k") && !uci_valido("e9e4") && !uci_valido("e2e4/"));
        assert!(usuario_valido("Magnus_C-1") && !usuario_valido("a b"));
        assert!(token_valido("lip_ABCdef123456") && !token_valido("lip abc") && !token_valido("x"));
    }

    #[test]
    fn puzzle_diario() {
        let v = json!({"game": {"pgn": "e4 e5 Bc4 Nc6 Qh5 Nf6"}, "puzzle": {"id": "Ab12C", "rating": 1500, "solution": ["h5f7"], "themes": ["mateIn1", "short"]}});
        let p = problema_de_json(&v).unwrap();
        assert_eq!(p.ultimo, "g8f6");
        assert_eq!(p.solucao, ["h5f7"]);
        assert!(p.fen.starts_with("r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/"));
        let ruim = json!({"game": {"pgn": "e4 e5"}, "puzzle": {"id": "x1", "solution": ["e1e8"]}});
        assert!(problema_de_json(&ruim).is_err());
    }

    #[test]
    fn eventos_da_partida() {
        let full = json!({"type": "gameFull", "id": "abcd1234", "white": {"id": "eu", "name": "Eu"}, "black": {"aiLevel": 3}, "initialFen": "startpos",
            "state": {"type": "gameState", "moves": "e2e4 e7e5", "wtime": 600000, "btime": 598000, "winc": 0, "binc": 0, "status": "started"}});
        let e = evento_de_linha("abcd1234", &full, Some("Eu")).unwrap();
        assert_eq!((e.tipo.as_str(), e.minha_cor.as_deref(), e.pretas.as_str(), e.lances.as_str()), ("partida", Some("w"), "Stockfish nível 3", "e2e4 e7e5"));
        let fimj = json!({"type": "gameState", "moves": "f2f3 e7e5 g2g4 d8h4", "status": "mate", "winner": "black", "wtime": 1, "btime": 2});
        let f = evento_de_linha("abcd1234", &fimj, None).unwrap();
        assert_eq!((f.tipo.as_str(), f.vencedor.as_deref()), ("fim", Some("black")));
        assert!(evento_de_linha("abcd1234", &json!({"type": "chatLine"}), None).is_none());
    }
}
