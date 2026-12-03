//! Stockfish pelo protocolo UCI, como processo externo (GPL-3.0 só como programa separado: nada é linkado).
//! Um processo por pedido de análise/lance, encerrado ao terminar (`kill_on_drop`): nada fica rodando em repouso.
//! A posição só chega ao motor depois de passar pelo motor de regras (FEN reescrito por nós: sem quebra de linha
//! nem comando injetado vindo da interface).

use super::regras::{Cor, Posicao};
use serde::Serialize;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

const CAMINHOS: &[&str] = &["/opt/homebrew/bin/stockfish", "/usr/local/bin/stockfish", "/opt/local/bin/stockfish", "/usr/bin/stockfish", "/usr/games/stockfish"];

pub fn localizar() -> Option<PathBuf> {
    // EXCALIBUR_STOCKFISH: para testes (motor falso) ou instalação fora do padrão.
    std::env::var_os("EXCALIBUR_STOCKFISH").map(PathBuf::from).filter(|p| p.is_file()).or_else(|| CAMINHOS.iter().map(PathBuf::from).find(|p| p.is_file()))
}

#[derive(Serialize, Debug, Clone, PartialEq, Default)]
pub struct Linha {
    pub multipv: u8,
    pub profundidade: u32,
    /// Centipeões do ponto de vista das BRANCAS.
    pub cp: Option<i32>,
    /// Mate em N do ponto de vista das brancas (negativo = pretas dão mate).
    pub mate: Option<i32>,
    pub pv: Vec<String>,
}

#[derive(Serialize, Debug, Clone, PartialEq, Default)]
pub struct Analise {
    pub melhor: Option<String>,
    pub linhas: Vec<Linha>,
    pub motor: String,
}

/// Lê uma linha `info ... score ... pv ...`. `pretas_jogam` inverte o sinal (UCI dá o ponto de vista de quem joga).
pub fn ler_info(l: &str, pretas_jogam: bool) -> Option<Linha> {
    let t: Vec<&str> = l.split_whitespace().collect();
    if t.first() != Some(&"info") || !t.contains(&"pv") || !t.contains(&"score") {
        return None;
    }
    let mut r = Linha { multipv: 1, ..Default::default() };
    let sinal = if pretas_jogam { -1 } else { 1 };
    let mut i = 1;
    while i < t.len() {
        match t[i] {
            "depth" => r.profundidade = t.get(i + 1)?.parse().ok()?,
            "multipv" => r.multipv = t.get(i + 1)?.parse().ok()?,
            "score" => {
                let v: i32 = t.get(i + 2)?.parse().ok()?;
                match *t.get(i + 1)? {
                    "cp" => r.cp = Some(v * sinal),
                    "mate" => r.mate = Some(v * sinal),
                    _ => return None,
                }
                i += 1;
            }
            "pv" => {
                r.pv = t[i + 1..].iter().take(20).map(|s| s.to_string()).collect();
                break;
            }
            _ => {}
        }
        i += 1;
    }
    if matches!(t.get(t.iter().position(|x| *x == "score")? + 3), Some(&"lowerbound") | Some(&"upperbound")) {
        return None; // avaliação parcial (aspiration window): espera a exata
    }
    Some(r)
}

/// Converte o nível 1–20 do Gambito em opções do Stockfish (Skill Level; abaixo de 5 também limita o Elo).
pub fn opcoes_nivel(nivel: u8) -> Vec<String> {
    let n = nivel.clamp(1, 20);
    let mut v = vec![format!("setoption name Skill Level value {}", n - 1)];
    if n <= 8 {
        v.push("setoption name UCI_LimitStrength value true".into());
        v.push(format!("setoption name UCI_Elo value {}", 1320 + (n as u32 - 1) * 110));
    }
    v
}

pub async fn analisar(fen: &str, ms: u32, nivel: Option<u8>, multipv: u8) -> Result<Analise, String> {
    let pos = Posicao::de_fen(fen)?;
    if pos.legais().is_empty() {
        return Ok(Analise::default());
    }
    let bin = localizar().ok_or("Stockfish não encontrado. Instale com: brew install stockfish")?;
    let ms = ms.clamp(50, 15_000);
    let multipv = multipv.clamp(1, 5);
    let mut filho = tokio::process::Command::new(&bin)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Não foi possível iniciar o Stockfish: {e}"))?;
    let mut entrada = filho.stdin.take().ok_or("Stockfish sem entrada.")?;
    let mut saida = BufReader::new(filho.stdout.take().ok_or("Stockfish sem saída.")?).lines();
    let mut cmds = vec!["uci".to_string()];
    cmds.extend(nivel.map(opcoes_nivel).unwrap_or_default());
    cmds.push(format!("setoption name MultiPV value {multipv}"));
    cmds.push("isready".into());
    cmds.push(format!("position fen {}", pos.fen()));
    cmds.push(format!("go movetime {ms}"));
    entrada.write_all((cmds.join("\n") + "\n").as_bytes()).await.map_err(|e| e.to_string())?;
    entrada.flush().await.map_err(|e| e.to_string())?;
    let pretas = pos.vez == Cor::Pretas;
    let mut an = Analise { motor: "Stockfish".into(), ..Default::default() };
    let leitura = async {
        while let Some(l) = saida.next_line().await.map_err(|e| e.to_string())? {
            if let Some(nome) = l.strip_prefix("id name ") {
                an.motor = nome.trim().chars().take(40).collect();
            } else if let Some(li) = ler_info(&l, pretas) {
                match an.linhas.iter_mut().find(|x| x.multipv == li.multipv) {
                    Some(x) => *x = li,
                    None => an.linhas.push(li),
                }
            } else if let Some(r) = l.strip_prefix("bestmove") {
                an.melhor = r.split_whitespace().next().filter(|m| *m != "(none)").map(String::from);
                return Ok::<(), String>(());
            }
        }
        Err("O Stockfish encerrou sem responder.".into())
    };
    tokio::time::timeout(Duration::from_millis(ms as u64 + 8000), leitura).await.map_err(|_| "O Stockfish não respondeu a tempo.".to_string())??;
    let _ = entrada.write_all(b"quit\n").await;
    an.linhas.sort_by_key(|l| l.multipv);
    // o melhor lance precisa ser legal (motor externo não é confiável por definição)
    if let Some(m) = &an.melhor {
        if pos.ler_lance(m).is_none() {
            return Err("O motor sugeriu um lance ilegal.".into());
        }
    }
    Ok(an)
}

#[derive(Serialize)]
pub struct InfoMotor {
    pub disponivel: bool,
    pub caminho: Option<String>,
}

#[tauri::command]
pub fn xz_motor_info() -> InfoMotor {
    let c = localizar();
    InfoMotor { disponivel: c.is_some(), caminho: c.map(|p| p.to_string_lossy().into_owned()) }
}

#[tauri::command]
pub async fn xz_motor_analisar(fen: String, ms: Option<u32>, nivel: Option<u8>, multipv: Option<u8>) -> Result<Analise, String> {
    analisar(&fen, ms.unwrap_or(1000), nivel, multipv.unwrap_or(1)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn le_info_com_sinal_e_ignora_parciais() {
        let l = ler_info("info depth 18 seldepth 25 multipv 2 score cp 34 nodes 100 nps 9 pv e2e4 e7e5 g1f3", false).unwrap();
        assert_eq!((l.profundidade, l.multipv, l.cp, l.mate), (18, 2, Some(34), None));
        assert_eq!(l.pv, ["e2e4", "e7e5", "g1f3"]);
        let p = ler_info("info depth 10 score mate 3 pv d8h4", true).unwrap();
        assert_eq!(p.mate, Some(-3));
        assert!(ler_info("info depth 10 score cp 20 lowerbound pv e2e4", false).is_none());
        assert!(ler_info("info string NNUE evaluation enabled", false).is_none());
        assert!(ler_info("bestmove e2e4", false).is_none());
    }

    #[test]
    fn niveis() {
        assert_eq!(opcoes_nivel(20), ["setoption name Skill Level value 19"]);
        assert_eq!(opcoes_nivel(0).len(), 3);
        assert!(opcoes_nivel(1)[2].ends_with("1320"));
    }

    /// Motor falso (script de shell) que segue o protocolo: confere o ciclo inteiro sem precisar do Stockfish.
    #[tokio::test]
    async fn conversa_com_motor_falso() {
        let dir = std::env::temp_dir().join(format!("xz-motor-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("falso.sh");
        std::fs::write(&f, "#!/bin/sh\nwhile read l; do case \"$l\" in uci) echo 'id name Falso 1'; echo uciok;; isready) echo readyok;; go*) echo 'info depth 5 score cp 50 pv e7e5 g1f3'; echo 'bestmove e7e5';; quit) exit 0;; esac; done\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        std::env::set_var("EXCALIBUR_STOCKFISH", &f);
        let a = analisar("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", 100, Some(3), 1).await.unwrap();
        assert_eq!(a.motor, "Falso 1");
        assert_eq!(a.melhor.as_deref(), Some("e7e5"));
        assert_eq!(a.linhas[0].cp, Some(-50), "pretas jogam: sinal invertido");
        std::env::remove_var("EXCALIBUR_STOCKFISH");
        let _ = std::fs::remove_dir_all(dir);
    }
}
