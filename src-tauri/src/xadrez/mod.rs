//! Gambito: xadrez do Excalibur (decisão #56).
//! `regras` = motor de regras próprio (só std, conferido por perft); `pgn` = ler/escrever PGN;
//! `motor` = Stockfish pelo protocolo UCI (processo externo, só quando o usuário pede análise ou joga contra o computador);
//! `lichess` = puzzle diário, partidas recentes e jogo online pela Board API (token só no Cofre).
//! Aqui: estado de uma partida (sem estado no servidor: a interface manda posição inicial + lances), arquivo PGN e o banco.

pub mod lichess;
pub mod motor;
pub mod pgn;
pub mod regras;

use crate::db::with;
use crate::state::now_secs;
use regras::{fim, Cor, Fim, Posicao, FEN_INICIAL};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS xadrez_partidas(id INTEGER PRIMARY KEY, titulo TEXT NOT NULL, brancas TEXT NOT NULL DEFAULT '', pretas TEXT NOT NULL DEFAULT '',
  resultado TEXT NOT NULL DEFAULT '*', fen_inicial TEXT NOT NULL, lances TEXT NOT NULL DEFAULT '', modo TEXT NOT NULL DEFAULT 'livre',
  origem TEXT NOT NULL DEFAULT '', favorita INTEGER NOT NULL DEFAULT 0, criada INTEGER NOT NULL, atualizada INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS xadrez_partidas_at ON xadrez_partidas(atualizada DESC);
CREATE TABLE IF NOT EXISTS xadrez_problemas(id TEXT PRIMARY KEY, fen TEXT NOT NULL, ultimo TEXT NOT NULL DEFAULT '', solucao TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 0, temas TEXT NOT NULL DEFAULT '', resolvido INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
";

const MAX_LANCES: usize = 1200;
const MAX_PGN: u64 = 5 * 1024 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct Situacao {
    /// mate | afogamento | 50lances | repeticao | material
    pub tipo: String,
    /// "1-0", "0-1" ou "1/2-1/2"
    pub resultado: String,
    pub texto: String,
}

#[derive(Serialize, Debug)]
pub struct Estado {
    /// FEN de cada meio-lance: `fens[0]` = posição inicial, `fens[i]` = depois do lance i.
    pub fens: Vec<String>,
    pub san: Vec<String>,
    pub uci: Vec<String>,
    /// Lances legais (UCI) na posição atual.
    pub legais: Vec<String>,
    pub vez: String,
    pub xeque: bool,
    pub fim: Option<Situacao>,
}

fn situacao(f: Fim) -> Situacao {
    let (tipo, resultado, texto) = match f {
        Fim::Mate(Cor::Brancas) => ("mate", "1-0", "Xeque-mate. As brancas vencem."),
        Fim::Mate(Cor::Pretas) => ("mate", "0-1", "Xeque-mate. As pretas vencem."),
        Fim::Afogamento => ("afogamento", "1/2-1/2", "Empate por afogamento."),
        Fim::CinquentaLances => ("50lances", "1/2-1/2", "Empate pela regra dos 50 lances."),
        Fim::Repeticao => ("repeticao", "1/2-1/2", "Empate por repetição tripla."),
        Fim::MaterialInsuficiente => ("material", "1/2-1/2", "Empate por material insuficiente."),
    };
    Situacao { tipo: tipo.into(), resultado: resultado.into(), texto: texto.into() }
}

/// Núcleo de `xz_estado` (testável sem Tauri). Aceita lances em SAN ou UCI.
pub fn estado(fen_inicial: Option<&str>, lances: &[String]) -> Result<Estado, String> {
    if lances.len() > MAX_LANCES {
        return Err("Partida longa demais.".into());
    }
    let mut p = Posicao::de_fen(fen_inicial.filter(|f| !f.trim().is_empty()).unwrap_or(FEN_INICIAL))?;
    let mut hist = vec![p.clone()];
    let (mut san, mut uci) = (Vec::new(), Vec::new());
    for (i, t) in lances.iter().enumerate() {
        if fim(&hist).is_some_and(|f| matches!(f, Fim::Mate(_) | Fim::Afogamento)) {
            return Err(format!("Lance {} depois do fim da partida.", i + 1));
        }
        let m = p.ler_lance(t).ok_or_else(|| format!("Lance {} ({}) não é legal nesta posição.", i + 1, t.chars().take(12).collect::<String>()))?;
        san.push(p.san(m));
        uci.push(m.uci());
        p = p.jogar(m);
        hist.push(p.clone());
    }
    Ok(Estado {
        fens: hist.iter().map(Posicao::fen).collect(),
        san,
        uci,
        legais: p.legais().iter().map(|m| m.uci()).collect(),
        vez: if p.vez == Cor::Brancas { "w".into() } else { "b".into() },
        xeque: p.em_xeque(p.vez),
        fim: fim(&hist).map(situacao),
    })
}

#[tauri::command]
pub fn xz_estado(fen_inicial: Option<String>, lances: Vec<String>) -> Result<Estado, String> {
    estado(fen_inicial.as_deref(), &lances)
}

// ------------------------------------------------------------------ PGN

#[derive(Serialize, Deserialize, Debug, Default, Clone)]
pub struct Cabecalho {
    #[serde(default)]
    pub evento: String,
    #[serde(default)]
    pub brancas: String,
    #[serde(default)]
    pub pretas: String,
    #[serde(default)]
    pub data: String,
    #[serde(default)]
    pub resultado: String,
}

#[tauri::command]
pub fn xz_pgn_gerar(fen_inicial: Option<String>, lances: Vec<String>, cab: Cabecalho) -> Result<String, String> {
    let e = estado(fen_inicial.as_deref(), &lances)?;
    let res = if cab.resultado.is_empty() { e.fim.as_ref().map(|f| f.resultado.clone()).unwrap_or_else(|| "*".into()) } else { cab.resultado.clone() };
    let inicial = fen_inicial.filter(|f| !f.trim().is_empty() && f.trim() != FEN_INICIAL);
    Ok(pgn::escrever(&cab, inicial.as_deref(), e.fens.first().map(String::as_str).unwrap_or(FEN_INICIAL), &e.san, &res))
}

/// Lê um texto PGN (uma ou várias partidas) e confere cada lance no motor de regras.
#[tauri::command]
pub fn xz_pgn_ler(texto: String) -> Result<Vec<pgn::Partida>, String> {
    if texto.len() as u64 > MAX_PGN {
        return Err("PGN grande demais (máx. 5 MB).".into());
    }
    pgn::ler_validar(&texto)
}

#[tauri::command]
pub fn xz_pgn_abrir(caminho: String) -> Result<Vec<pgn::Partida>, String> {
    let p = crate::files::scoped(&caminho)?;
    if std::fs::metadata(&p).map_err(|e| e.to_string())?.len() > MAX_PGN {
        return Err("PGN grande demais (máx. 5 MB).".into());
    }
    let b = std::fs::read(&p).map_err(|e| e.to_string())?;
    pgn::ler_validar(&String::from_utf8_lossy(&b))
}

#[tauri::command]
pub fn xz_pgn_salvar(caminho: String, texto: String) -> Result<(), String> {
    let p = crate::files::scoped(&caminho)?;
    if p.extension().map(|e| e.to_ascii_lowercase()) != Some("pgn".into()) {
        return Err("O arquivo precisa terminar em .pgn.".into());
    }
    std::fs::write(&p, texto).map_err(|e| e.to_string())
}

// ------------------------------------------------------------------ banco

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Partida {
    #[serde(default)]
    pub id: Option<i64>,
    pub titulo: String,
    #[serde(default)]
    pub brancas: String,
    #[serde(default)]
    pub pretas: String,
    #[serde(default)]
    pub resultado: String,
    #[serde(default)]
    pub fen_inicial: String,
    /// UCI separados por espaço.
    #[serde(default)]
    pub lances: String,
    #[serde(default)]
    pub modo: String,
    #[serde(default)]
    pub origem: String,
    #[serde(default)]
    pub favorita: bool,
    #[serde(default)]
    pub atualizada: u64,
}

fn limpa(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string()
}

#[tauri::command]
pub fn xz_partida_salvar(app: AppHandle, partida: Partida) -> Result<i64, String> {
    let lances: Vec<String> = partida.lances.split_whitespace().map(String::from).collect();
    let fen = if partida.fen_inicial.trim().is_empty() { FEN_INICIAL.to_string() } else { partida.fen_inicial.trim().to_string() };
    let e = estado(Some(&fen), &lances)?; // nunca grava partida inválida
    let resultado = match partida.resultado.as_str() {
        "1-0" | "0-1" | "1/2-1/2" => partida.resultado.clone(),
        _ => e.fim.map(|f| f.resultado).unwrap_or_else(|| "*".into()),
    };
    let modo = match partida.modo.as_str() {
        m @ ("livre" | "computador" | "lichess" | "importada" | "analise") => m.to_string(),
        _ => "livre".into(),
    };
    let t = now_secs() as i64;
    let titulo = limpa(&partida.titulo, 120);
    let titulo = if titulo.is_empty() { "Partida sem título".to_string() } else { titulo };
    let (b, p, o) = (limpa(&partida.brancas, 60), limpa(&partida.pretas, 60), limpa(&partida.origem, 200));
    let uci = e.uci.join(" ");
    with(&app, |c| match partida.id {
        Some(id) => {
            c.execute(
                "UPDATE xadrez_partidas SET titulo=?1, brancas=?2, pretas=?3, resultado=?4, fen_inicial=?5, lances=?6, modo=?7, origem=?8, atualizada=?9 WHERE id=?10",
                params![titulo, b, p, resultado, fen, uci, modo, o, t, id],
            )?;
            Ok(id)
        }
        None => {
            c.execute(
                "INSERT INTO xadrez_partidas(titulo, brancas, pretas, resultado, fen_inicial, lances, modo, origem, favorita, criada, atualizada) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)",
                params![titulo, b, p, resultado, fen, uci, modo, o, partida.favorita, t],
            )?;
            Ok(c.last_insert_rowid())
        }
    })
}

fn linha(r: &rusqlite::Row) -> rusqlite::Result<Partida> {
    Ok(Partida {
        id: Some(r.get(0)?),
        titulo: r.get(1)?,
        brancas: r.get(2)?,
        pretas: r.get(3)?,
        resultado: r.get(4)?,
        fen_inicial: r.get(5)?,
        lances: r.get(6)?,
        modo: r.get(7)?,
        origem: r.get(8)?,
        favorita: r.get::<_, i64>(9)? != 0,
        atualizada: r.get::<_, i64>(10)? as u64,
    })
}
const COLUNAS: &str = "id, titulo, brancas, pretas, resultado, fen_inicial, lances, modo, origem, favorita, atualizada";

#[tauri::command]
pub fn xz_partidas(app: AppHandle, so_favoritas: Option<bool>) -> Result<Vec<Partida>, String> {
    let fav = so_favoritas.unwrap_or(false);
    with(&app, |c| {
        let mut s = c.prepare(&format!("SELECT {COLUNAS} FROM xadrez_partidas WHERE (?1 = 0 OR favorita = 1) ORDER BY atualizada DESC LIMIT 500"))?;
        let v = s.query_map([fav as i64], linha)?.collect::<rusqlite::Result<Vec<_>>>();
        v
    })
}

#[tauri::command]
pub fn xz_partida(app: AppHandle, id: i64) -> Result<Partida, String> {
    with(&app, |c| c.query_row(&format!("SELECT {COLUNAS} FROM xadrez_partidas WHERE id=?1"), [id], linha).optional())?.ok_or_else(|| "Partida não encontrada.".into())
}

#[tauri::command]
pub fn xz_partida_favoritar(app: AppHandle, id: i64, favorita: bool) -> Result<(), String> {
    with(&app, |c| c.execute("UPDATE xadrez_partidas SET favorita=?1 WHERE id=?2", params![favorita, id]).map(|_| ()))
}

#[tauri::command]
pub fn xz_partida_apagar(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM xadrez_partidas WHERE id=?1", [id]).map(|_| ()))
}

#[derive(Serialize, Debug, Clone)]
pub struct Problema {
    pub id: String,
    pub fen: String,
    pub ultimo: String,
    pub solucao: Vec<String>,
    pub rating: i64,
    pub temas: Vec<String>,
    pub resolvido: bool,
    pub ts: u64,
}

pub fn guardar_problema(app: &AppHandle, p: &Problema) -> Result<(), String> {
    with(app, |c| {
        c.execute(
            "INSERT INTO xadrez_problemas(id, fen, ultimo, solucao, rating, temas, resolvido, ts) VALUES(?1,?2,?3,?4,?5,?6,0,?7)
             ON CONFLICT(id) DO UPDATE SET fen=excluded.fen, ultimo=excluded.ultimo, solucao=excluded.solucao, rating=excluded.rating, temas=excluded.temas",
            params![p.id, p.fen, p.ultimo, p.solucao.join(" "), p.rating, p.temas.join(" "), p.ts as i64],
        )
        .map(|_| ())
    })
}

#[tauri::command]
pub fn xz_problemas(app: AppHandle) -> Result<Vec<Problema>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT id, fen, ultimo, solucao, rating, temas, resolvido, ts FROM xadrez_problemas ORDER BY ts DESC LIMIT 200")?;
        let v = s
            .query_map([], |r| {
                Ok(Problema {
                    id: r.get(0)?,
                    fen: r.get(1)?,
                    ultimo: r.get(2)?,
                    solucao: r.get::<_, String>(3)?.split_whitespace().map(String::from).collect(),
                    rating: r.get(4)?,
                    temas: r.get::<_, String>(5)?.split_whitespace().map(String::from).collect(),
                    resolvido: r.get::<_, i64>(6)? != 0,
                    ts: r.get::<_, i64>(7)? as u64,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>();
        v
    })
}

#[tauri::command]
pub fn xz_problema_resolvido(app: AppHandle, id: String) -> Result<(), String> {
    with(&app, |c| c.execute("UPDATE xadrez_problemas SET resolvido=1 WHERE id=?1", [id]).map(|_| ()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(xs: &[&str]) -> Vec<String> {
        xs.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn estado_san_uci_e_fim() {
        let e = estado(None, &v(&["e4", "e7e5", "Bc4", "Nc6", "Qh5", "Nf6", "Qxf7#"])).unwrap();
        assert_eq!(e.san, v(&["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6", "Qxf7#"]));
        assert_eq!(e.uci[1], "e7e5");
        assert_eq!(e.fens.len(), 8);
        assert!(e.legais.is_empty() && e.xeque);
        assert_eq!(e.fim.unwrap().resultado, "1-0");
        let ini = estado(None, &[]).unwrap();
        assert_eq!(ini.legais.len(), 20);
        assert_eq!(ini.vez, "w");
    }

    #[test]
    fn estado_recusa_lance_ilegal_e_depois_do_mate() {
        assert!(estado(None, &v(&["e5"])).unwrap_err().contains("Lance 1"));
        assert!(estado(None, &v(&["f3", "e5", "g4", "Qh4#", "a3"])).unwrap_err().contains("depois do fim"));
        assert!(estado(Some("lixo"), &[]).is_err());
    }
}
