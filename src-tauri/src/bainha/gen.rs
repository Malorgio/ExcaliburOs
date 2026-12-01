//! Gerador de senhas (aleatória, memorável, PIN) e estimador de força.
//!
//! O estimador é **espelhado** em `src/js/bainha/bainha-core.js` (`forca`) para dar retorno a cada tecla
//! sem mandar a senha ao backend; os testes dos dois lados usam os mesmos casos. Ele é uma estimativa
//! conservadora (comprimento efetivo × log2 do alfabeto, com penalidade para repetição, sequência e senhas
//! comuns), não um zxcvbn completo — a UI diz "estimativa".

use super::palavras::PALAVRAS;

/// Fonte de aleatoriedade: em produção `OsRng` (ver `commands.rs`); nos testes, determinística.
pub trait Sorteio {
    /// Inteiro uniforme em `0..n` (n > 0), sem viés.
    fn abaixo(&mut self, n: u32) -> u32;
}

pub const MINUSCULAS: &str = "abcdefghijkmnopqrstuvwxyz"; // sem l
pub const MAIUSCULAS: &str = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // sem I, O
pub const DIGITOS: &str = "23456789"; // sem 0, 1
pub const SIMBOLOS: &str = "!#$%&*+-=?@^_~.:;";

#[derive(Clone, Debug, PartialEq)]
pub enum Modo {
    Aleatoria { tamanho: usize, digitos: bool, simbolos: bool },
    Memoravel { palavras: usize, separador: String, maiusculas: bool },
    Pin { tamanho: usize },
}

#[derive(Clone, Debug, PartialEq)]
pub struct Gerada {
    pub valor: String,
    /// Entropia real do processo de geração (bits), não estimativa.
    pub bits: f64,
}

fn pega(r: &mut dyn Sorteio, s: &[char]) -> char {
    s[r.abaixo(s.len() as u32) as usize]
}

fn embaralha<T>(r: &mut dyn Sorteio, v: &mut [T]) {
    for i in (1..v.len()).rev() {
        let j = r.abaixo(i as u32 + 1) as usize;
        v.swap(i, j);
    }
}

pub fn gerar(modo: &Modo, r: &mut dyn Sorteio) -> Result<Gerada, String> {
    match modo {
        Modo::Aleatoria { tamanho, digitos, simbolos } => {
            let n = (*tamanho).clamp(8, 100);
            let mut classes: Vec<Vec<char>> = vec![MINUSCULAS.chars().collect(), MAIUSCULAS.chars().collect()];
            if *digitos {
                classes.push(DIGITOS.chars().collect());
            }
            if *simbolos {
                classes.push(SIMBOLOS.chars().collect());
            }
            let todos: Vec<char> = classes.iter().flatten().copied().collect();
            // um de cada classe, o resto do conjunto todo, depois embaralha
            let mut v: Vec<char> = classes.iter().map(|c| pega(r, c)).collect();
            while v.len() < n {
                v.push(pega(r, &todos));
            }
            embaralha(r, &mut v);
            Ok(Gerada { valor: v.into_iter().collect(), bits: n as f64 * (todos.len() as f64).log2() })
        }
        Modo::Memoravel { palavras, separador, maiusculas } => {
            let n = (*palavras).clamp(3, 15);
            let com_digito = separador == "digitos";
            let mut out = String::new();
            for i in 0..n {
                if i > 0 {
                    if com_digito {
                        out.push(char::from(b'0' + r.abaixo(10) as u8));
                    } else {
                        out.push_str(separador);
                    }
                }
                let w = PALAVRAS[r.abaixo(PALAVRAS.len() as u32) as usize];
                if *maiusculas {
                    let mut c = w.chars();
                    if let Some(f) = c.next() {
                        out.extend(f.to_uppercase());
                        out.push_str(c.as_str());
                    }
                } else {
                    out.push_str(w);
                }
            }
            let mut bits = n as f64 * (PALAVRAS.len() as f64).log2();
            if com_digito {
                bits += (n - 1) as f64 * 10f64.log2();
            }
            Ok(Gerada { valor: out, bits })
        }
        Modo::Pin { tamanho } => {
            let n = (*tamanho).clamp(4, 12);
            let valor: String = (0..n).map(|_| char::from(b'0' + r.abaixo(10) as u8)).collect();
            Ok(Gerada { valor, bits: n as f64 * 10f64.log2() })
        }
    }
}

// ---------- força ----------

/// Senhas comuns (minúsculas). Basta casar a senha inteira ou o "miolo" sem dígitos/símbolos no fim.
const COMUNS: &[&str] = &[
    "123456", "1234567", "12345678", "123456789", "1234567890", "111111", "000000", "123123", "654321", "102030",
    "password", "senha", "senha123", "qwerty", "qwertyuiop", "asdfgh", "abc123", "abcdef", "iloveyou", "teamo",
    "admin", "root", "welcome", "bemvindo", "letmein", "dragon", "monkey", "master", "login", "princesa",
    "brasil", "flamengo", "corinthians", "palmeiras", "saopaulo", "vasco", "gremio", "cruzeiro", "santos", "botafogo",
    "fluminense", "internacional", "atletico", "amor", "jesus", "deus", "familia", "mudar", "trocar", "mudar123",
    "felicidade", "futebol", "gabriel", "lucas", "mateus", "maria", "julia", "batman", "superman", "pokemon",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Classe {
    Min,
    Mai,
    Dig,
    Sim,
    Outra,
}

fn classe(c: char) -> Classe {
    if c.is_ascii_lowercase() {
        Classe::Min
    } else if c.is_ascii_uppercase() {
        Classe::Mai
    } else if c.is_ascii_digit() {
        Classe::Dig
    } else if c.is_ascii_punctuation() || c == ' ' {
        Classe::Sim
    } else {
        Classe::Outra
    }
}

pub const ROTULOS: [&str; 6] = ["Terrível", "Fraca", "Razoável", "Boa", "Muito boa", "Fantástica"];

#[derive(Clone, Debug, PartialEq)]
pub struct Forca {
    pub bits: f64,
    /// 0 = Terrível … 5 = Fantástica
    pub nivel: u8,
}

pub fn nivel_por_bits(bits: f64) -> u8 {
    match bits {
        b if b < 28.0 => 0,
        b if b < 36.0 => 1,
        b if b < 50.0 => 2,
        b if b < 64.0 => 3,
        b if b < 80.0 => 4,
        _ => 5,
    }
}

pub fn forca(senha: &str) -> Forca {
    let cs: Vec<char> = senha.chars().collect();
    if cs.is_empty() {
        return Forca { bits: 0.0, nivel: 0 };
    }
    let (mut min, mut mai, mut dig, mut sim, mut outra) = (false, false, false, false, false);
    let mut efetivo = 0.0f64;
    for (i, &c) in cs.iter().enumerate() {
        let k = classe(c);
        match k {
            Classe::Min => min = true,
            Classe::Mai => mai = true,
            Classe::Dig => dig = true,
            Classe::Sim => sim = true,
            Classe::Outra => outra = true,
        }
        efetivo += if i == 0 {
            1.0
        } else {
            let p = cs[i - 1];
            if p == c {
                0.25
            } else if k != Classe::Outra && classe(p) == k && (c as i64 - p as i64).abs() == 1 {
                0.5
            } else {
                1.0
            }
        };
    }
    let alfabeto = [(min, 26), (mai, 26), (dig, 10), (sim, 33), (outra, 100)].iter().filter(|x| x.0).map(|x| x.1).sum::<u32>();
    let mut bits = efetivo * (alfabeto as f64).log2();
    let baixa = senha.to_lowercase();
    let miolo = baixa.trim_end_matches(|c: char| c.is_ascii_digit() || c.is_ascii_punctuation());
    if COMUNS.contains(&baixa.as_str()) || (miolo.chars().count() >= 3 && COMUNS.contains(&miolo)) {
        bits = bits.min(10.0);
    }
    bits = (bits * 10.0).round() / 10.0;
    Forca { bits, nivel: nivel_por_bits(bits) }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Gerador linear congruente: só para testes, determinístico.
    pub struct Lcg(pub u64);
    impl Sorteio for Lcg {
        fn abaixo(&mut self, n: u32) -> u32 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((self.0 >> 33) % n as u64) as u32
        }
    }

    #[test]
    fn aleatoria_tem_todas_as_classes() {
        let mut r = Lcg(7);
        for _ in 0..200 {
            let g = gerar(&Modo::Aleatoria { tamanho: 12, digitos: true, simbolos: true }, &mut r).unwrap();
            assert_eq!(g.valor.chars().count(), 12);
            assert!(g.valor.chars().any(|c| MINUSCULAS.contains(c)));
            assert!(g.valor.chars().any(|c| MAIUSCULAS.contains(c)));
            assert!(g.valor.chars().any(|c| DIGITOS.contains(c)));
            assert!(g.valor.chars().any(|c| SIMBOLOS.contains(c)));
            assert!(!g.valor.contains(['0', 'O', '1', 'l', 'I']));
        }
        let g = gerar(&Modo::Aleatoria { tamanho: 3, digitos: false, simbolos: false }, &mut r).unwrap();
        assert_eq!(g.valor.len(), 8, "tamanho mínimo 8");
        assert!((g.bits - 8.0 * 49f64.log2()).abs() < 1e-9);
    }

    #[test]
    fn memoravel_e_pin() {
        let mut r = Lcg(3);
        let g = gerar(&Modo::Memoravel { palavras: 5, separador: "-".into(), maiusculas: true }, &mut r).unwrap();
        let partes: Vec<&str> = g.valor.split('-').collect();
        assert_eq!(partes.len(), 5);
        assert!(partes.iter().all(|p| p.chars().next().unwrap().is_uppercase() && PALAVRAS.contains(&p.to_lowercase().as_str())));
        let g = gerar(&Modo::Memoravel { palavras: 4, separador: "digitos".into(), maiusculas: false }, &mut r).unwrap();
        assert_eq!(g.valor.chars().filter(|c| c.is_ascii_digit()).count(), 3);
        assert!((g.bits - (4.0 * (PALAVRAS.len() as f64).log2() + 3.0 * 10f64.log2())).abs() < 1e-9);
        let p = gerar(&Modo::Pin { tamanho: 6 }, &mut r).unwrap();
        assert!(p.valor.len() == 6 && p.valor.chars().all(|c| c.is_ascii_digit()));
    }

    #[test]
    fn lista_de_palavras_valida() {
        let mut v: Vec<&str> = PALAVRAS.to_vec();
        assert!(v.iter().all(|w| (3..=9).contains(&w.len()) && w.chars().all(|c| c.is_ascii_lowercase())));
        v.sort();
        v.dedup();
        assert_eq!(v.len(), PALAVRAS.len(), "palavras repetidas");
        assert!(PALAVRAS.len() >= 450);
    }

    /// Mesmos casos de tests/js/bainha-core.test.mjs (forca) — manter em sincronia.
    pub const CASOS_FORCA: &[(&str, f64, u8)] = &[
        ("", 0.0, 0),
        ("123456", 10.0, 0),
        ("Senha123!", 10.0, 0),
        ("aaaaaaaa", 12.9, 0),
        ("abcdefgh", 21.2, 0),
        ("correto", 29.4, 1),
        ("Tr0ub4dor&3", 72.3, 4),
        ("cavalo-bateria-grampo-correto", 160.3, 5),
        ("ação", 27.9, 0),
    ];

    #[test]
    fn forca_casos_compartilhados() {
        for (s, bits, nivel) in CASOS_FORCA {
            let f = forca(s);
            assert_eq!((f.bits, f.nivel), (*bits, *nivel), "senha {s:?}");
        }
    }
}
