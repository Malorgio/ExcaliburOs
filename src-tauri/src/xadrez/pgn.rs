//! PGN: ler (várias partidas, comentários `{}` e `;`, variantes `()`, NAGs, números de lance) e escrever
//! (Seven Tag Roster, FEN/SetUp quando a partida não começa da posição inicial, linhas de até 80 colunas).
//! Variantes e comentários são descartados na leitura: o Gambito guarda só a linha principal.

use super::regras::{Posicao, FEN_INICIAL};
use super::Cabecalho;
use serde::Serialize;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Partida {
    pub tags: Vec<(String, String)>,
    pub fen_inicial: Option<String>,
    pub san: Vec<String>,
    pub uci: Vec<String>,
    pub resultado: String,
    /// Preenchido quando um lance não é legal: a partida vem até o último lance válido.
    pub erro: Option<String>,
}

#[cfg(test)]
impl Partida {
    pub fn tag(&self, k: &str) -> Option<&str> {
        self.tags.iter().find(|(a, _)| a == k).map(|(_, v)| v.as_str())
    }
}

const RESULTADOS: [&str; 4] = ["1-0", "0-1", "1/2-1/2", "*"];

/// Separa o texto em partidas brutas: (tags, tokens de lance, resultado).
/// (tags, lances, resultado) de uma partida ainda não conferida.
pub type Bruta = (Vec<(String, String)>, Vec<String>, String);

pub fn ler(texto: &str) -> Vec<Bruta> {
    let mut out = Vec::new();
    let mut tags: Vec<(String, String)> = Vec::new();
    let mut toks: Vec<String> = Vec::new();
    let mut res = String::from("*");
    let mut tem = false;
    let mut fechar = |tags: &mut Vec<(String, String)>, toks: &mut Vec<String>, res: &mut String, tem: &mut bool| {
        if *tem {
            out.push((std::mem::take(tags), std::mem::take(toks), std::mem::replace(res, "*".into())));
        }
        *tem = false;
    };
    let cs: Vec<char> = texto.trim_start_matches('\u{feff}').chars().collect();
    let mut i = 0;
    let mut prof_var = 0usize;
    while i < cs.len() {
        let c = cs[i];
        match c {
            '{' => {
                while i < cs.len() && cs[i] != '}' {
                    i += 1;
                }
            }
            ';' => {
                while i < cs.len() && cs[i] != '\n' {
                    i += 1;
                }
            }
            '(' => prof_var += 1,
            ')' => prof_var = prof_var.saturating_sub(1),
            '[' if prof_var == 0 => {
                if !toks.is_empty() {
                    fechar(&mut tags, &mut toks, &mut res, &mut tem);
                }
                let ini = i + 1;
                while i < cs.len() && cs[i] != ']' && cs[i] != '\n' {
                    i += 1;
                }
                let dentro: String = cs[ini..i.min(cs.len())].iter().collect();
                if let Some((k, v)) = dentro.split_once(char::is_whitespace) {
                    let v = v.trim().trim_matches('"').replace("\\\"", "\"");
                    tags.push((k.trim().to_string(), v));
                    tem = true;
                }
            }
            c if c.is_whitespace() => {}
            _ => {
                let ini = i;
                while i < cs.len() && !cs[i].is_whitespace() && !matches!(cs[i], '{' | '(' | ')' | ';' | '[') {
                    i += 1;
                }
                let tok: String = cs[ini..i].iter().collect();
                i -= 1;
                if prof_var == 0 {
                    if RESULTADOS.contains(&tok.as_str()) {
                        res = tok;
                        tem = true;
                        fechar(&mut tags, &mut toks, &mut res, &mut tem);
                    } else if !tok.starts_with('$') {
                        // "12." "12..." "12.e4"
                        let l = if tok.starts_with("0-0") || tok.starts_with("O-O") {
                            tok.as_str()
                        } else {
                            let r = tok.trim_start_matches(|c: char| c.is_ascii_digit());
                            if r.len() < tok.len() { r.trim_start_matches('.') } else { tok.as_str() }
                        };
                        let l = l.trim_end_matches(['!', '?']);
                        if !l.is_empty() {
                            toks.push(l.to_string());
                            tem = true;
                        }
                    }
                }
            }
        }
        i += 1;
    }
    fechar(&mut tags, &mut toks, &mut res, &mut tem);
    out
}

/// Lê e confere no motor de regras. Erro só se não houver nenhuma partida.
pub fn ler_validar(texto: &str) -> Result<Vec<Partida>, String> {
    let brutas = ler(texto);
    if brutas.is_empty() {
        return Err("Nenhuma partida encontrada no PGN.".into());
    }
    let v: Vec<Partida> = brutas
        .into_iter()
        .take(2000)
        .map(|(tags, toks, resultado)| {
            let fen = tags.iter().find(|(k, _)| k == "FEN").map(|(_, v)| v.clone());
            let mut p = Partida { tags, fen_inicial: fen.clone(), san: vec![], uci: vec![], resultado, erro: None };
            let mut pos = match Posicao::de_fen(fen.as_deref().unwrap_or(FEN_INICIAL)) {
                Ok(x) => x,
                Err(e) => {
                    p.erro = Some(e);
                    return p;
                }
            };
            for (i, t) in toks.iter().enumerate() {
                match pos.ler_lance(t) {
                    Some(m) => {
                        p.san.push(pos.san(m));
                        p.uci.push(m.uci());
                        pos = pos.jogar(m);
                    }
                    None => {
                        p.erro = Some(format!("Lance {} ({}) inválido; a partida foi lida até o anterior.", i + 1, t.chars().take(12).collect::<String>()));
                        break;
                    }
                }
            }
            p
        })
        .collect();
    if v.iter().all(|p| p.san.is_empty() && p.erro.is_some()) {
        return Err(v.first().and_then(|p| p.erro.clone()).map(|e| format!("Nenhuma partida válida no PGN. {e}")).unwrap_or_default());
    }
    Ok(v)
}

fn esc(s: &str) -> String {
    s.chars().filter(|c| !c.is_control()).collect::<String>().replace('\\', "\\\\").replace('"', "\\\"")
}

pub fn escrever(cab: &Cabecalho, fen_inicial: Option<&str>, fen0: &str, san: &[String], resultado: &str) -> String {
    let ou = |s: &str| if s.trim().is_empty() { "?".to_string() } else { esc(s.trim()) };
    let mut s = String::new();
    for (k, v) in [
        ("Event", ou(&cab.evento)),
        ("Site", "Excalibur Gambito".into()),
        ("Date", if cab.data.trim().is_empty() { "????.??.??".into() } else { esc(&cab.data) }),
        ("Round", "-".into()),
        ("White", ou(&cab.brancas)),
        ("Black", ou(&cab.pretas)),
        ("Result", resultado.into()),
    ] {
        s.push_str(&format!("[{k} \"{v}\"]\n"));
    }
    if let Some(f) = fen_inicial {
        s.push_str(&format!("[SetUp \"1\"]\n[FEN \"{}\"]\n", esc(f)));
    }
    s.push('\n');
    let p0 = Posicao::de_fen(fen0).ok();
    let mut n = p0.as_ref().map(|p| p.lance_n).unwrap_or(1);
    let mut pretas = p0.is_some_and(|p| p.vez == super::regras::Cor::Pretas);
    let mut toks = Vec::new();
    for (i, m) in san.iter().enumerate() {
        if !pretas {
            toks.push(format!("{n}. {m}"));
        } else if i == 0 {
            toks.push(format!("{n}... {m}"));
        } else {
            toks.push(m.clone());
        }
        if pretas {
            n += 1;
        }
        pretas = !pretas;
    }
    toks.push(resultado.to_string());
    let mut linha = String::new();
    for t in toks {
        if !linha.is_empty() && linha.len() + 1 + t.len() > 80 {
            s.push_str(&linha);
            s.push('\n');
            linha.clear();
        }
        if !linha.is_empty() {
            linha.push(' ');
        }
        linha.push_str(&t);
    }
    s.push_str(&linha);
    s.push('\n');
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn le_varias_partidas_com_comentarios_e_variantes() {
        let t = "[Event \"Teste\"]\n[White \"Ana\"]\n[Black \"Bia\"]\n\n1. e4 {abertura} e5 2. Nf3 (2. f4 exf4) Nc6 $1 3. Bb5!? a6 ; ruy\n4. Ba4 1-0\n\n[Event \"Dois\"]\n\n1.d4 d5 2.c4 *\n";
        let v = ler_validar(t).unwrap();
        assert_eq!(v.len(), 2);
        assert_eq!(v[0].san, ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4"]);
        assert_eq!(v[0].tag("White"), Some("Ana"));
        assert_eq!(v[0].resultado, "1-0");
        assert_eq!(v[1].uci, ["d2d4", "d7d5", "c2c4"]);
        assert!(v[0].erro.is_none());
    }

    #[test]
    fn lance_invalido_corta_com_aviso_e_fen() {
        let v = ler_validar("1. e4 e5 2. Ke3 *").unwrap();
        assert_eq!(v[0].san.len(), 2);
        assert!(v[0].erro.as_deref().unwrap().contains("Lance 3"));
        let f = ler_validar("[SetUp \"1\"]\n[FEN \"4k3/8/8/8/8/8/8/R3K3 b - - 0 30\"]\n\n30... Kd7 31. Ra7+ *").unwrap();
        assert_eq!(f[0].san, ["Kd7", "Ra7+"]);
        assert!(ler_validar("só texto").is_err());
    }

    #[test]
    fn escreve_e_le_de_volta() {
        let cab = Cabecalho { evento: "Casual".into(), brancas: "Eu \"x\"".into(), pretas: "Stockfish".into(), data: "2026.12.02".into(), resultado: String::new() };
        let san: Vec<String> = ["e4", "e5", "Qh5", "Nc6", "Bc4", "Nf6", "Qxf7#"].iter().map(|s| s.to_string()).collect();
        let s = escrever(&cab, None, FEN_INICIAL, &san, "1-0");
        assert!(s.contains("[White \"Eu \\\"x\\\"\"]"));
        assert!(s.contains("1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0"));
        let v = ler_validar(&s).unwrap();
        assert_eq!(v[0].san, san);
        let fen = "4k3/8/8/8/8/8/8/R3K3 b - - 0 30";
        let s2 = escrever(&cab, Some(fen), fen, &["Kd7".into(), "Ra7+".into()], "*");
        assert!(s2.contains("[FEN \"4k3/8/8/8/8/8/8/R3K3 b - - 0 30\"]") && s2.contains("30... Kd7 31. Ra7+ *"));
    }
}
