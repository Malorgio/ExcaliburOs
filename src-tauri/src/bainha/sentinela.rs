//! Sentinela (equivalente ao Watchtower): análise local, sem rede, dos itens ativos.
//!
//! - senhas fracas (estimador de `gen::forca`, nível ≤ Fraca);
//! - senhas reutilizadas (mesmo valor em mais de um item);
//! - sites sem HTTPS;
//! - senhas antigas (sem troca há mais de 1 ano);
//! - cartões vencidos ou vencendo nos próximos 2 meses.
//!
//! Vazamentos (Have I Been Pwned) **não** rodam aqui: só por botão, com k-anonimato (ver `commands.rs`).
//! Este módulo só fornece o prefixo/sufixo SHA-1 e a leitura da resposta.
//! O relatório nunca contém senhas — só ids, títulos e o motivo.

use super::gen::forca;
use super::model::{Dados, Estado, Item, TipoCampo};
use super::sha::{hex, sha1};
use std::collections::HashMap;

#[cfg(not(puro))]
use serde::Serialize;

pub const UM_ANO: u64 = 365 * 86_400;

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(not(puro), derive(Serialize), serde(rename_all = "camelCase"))]
pub struct Achado {
    pub item: String,
    pub titulo: String,
    pub motivo: String,
}

#[derive(Clone, Debug, PartialEq, Default)]
#[cfg_attr(not(puro), derive(Serialize), serde(rename_all = "camelCase"))]
pub struct Relatorio {
    pub analisadas: usize,
    pub fortes: usize,
    pub fracas: Vec<Achado>,
    /// Cada grupo = itens que compartilham a mesma senha.
    pub reutilizadas: Vec<Vec<Achado>>,
    pub inseguras: Vec<Achado>,
    pub antigas: Vec<Achado>,
    pub cartoes: Vec<Achado>,
}

/// (ano, mês) civil a partir de segundos Unix (UTC). Algoritmo de Howard Hinnant.
pub fn ano_mes(unix: u64) -> (i64, u32) {
    let z = (unix / 86_400) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    (y, m)
}

/// "2027-03" | "03/2027" | "03/27" → (2027, 3)
pub fn le_validade(v: &str) -> Option<(i64, u32)> {
    let v = v.trim();
    let (a, b) = v.split_once(['-', '/'])?;
    let (y, m) = if a.len() == 4 { (a, b) } else { (b, a) };
    let m: u32 = m.parse().ok().filter(|m| (1..=12).contains(m))?;
    let mut y: i64 = y.parse().ok()?;
    if y < 100 {
        y += 2000;
    }
    Some((y, m))
}

fn achado(i: &Item, motivo: impl Into<String>) -> Achado {
    Achado { item: i.id.clone(), titulo: i.titulo.clone(), motivo: motivo.into() }
}

pub fn analisar(d: &Dados, agora: u64) -> Relatorio {
    let mut r = Relatorio::default();
    let ativos: Vec<&Item> = d.itens.iter().filter(|i| i.estado == Estado::Ativo).collect();
    let mut por_senha: HashMap<&str, Vec<&Item>> = HashMap::new();
    for i in &ativos {
        if let Some(s) = i.senha() {
            r.analisadas += 1;
            let f = forca(s);
            if f.nivel <= 1 {
                r.fracas.push(achado(i, format!("{} ({:.0} bits estimados)", super::gen::ROTULOS[f.nivel as usize], f.bits)));
            } else if f.nivel >= 3 {
                r.fortes += 1;
            }
            por_senha.entry(s).or_default().push(i);
            if i.senha_alterada > 0 && agora.saturating_sub(i.senha_alterada) > UM_ANO {
                let anos = agora.saturating_sub(i.senha_alterada) / UM_ANO;
                r.antigas.push(achado(i, if anos == 1 { "Sem troca há mais de 1 ano".to_string() } else { format!("Sem troca há mais de {anos} anos") }));
            }
        }
        for u in &i.urls {
            if u.to_ascii_lowercase().starts_with("http://") {
                r.inseguras.push(achado(i, format!("{u} não usa HTTPS")));
                break;
            }
        }
        for c in i.campos.iter().filter(|c| c.tipo == TipoCampo::MesAno && !c.valor.is_empty()) {
            if let Some((y, m)) = le_validade(&c.valor) {
                let (ay, am) = ano_mes(agora);
                let meses = (y - ay) * 12 + m as i64 - am as i64;
                if meses < 0 {
                    r.cartoes.push(achado(i, format!("Venceu em {m:02}/{y}")));
                } else if meses <= 2 {
                    r.cartoes.push(achado(i, format!("Vence em {m:02}/{y}")));
                }
            }
        }
    }
    let mut grupos: Vec<Vec<Achado>> = por_senha
        .into_values()
        .filter(|v| v.len() > 1)
        .map(|v| {
            let n = v.len();
            let mut g: Vec<Achado> = v.into_iter().map(|i| achado(i, format!("Mesma senha em {n} itens"))).collect();
            g.sort_by_key(|a| a.titulo.to_lowercase());
            g
        })
        .collect();
    grupos.sort_by(|a, b| b.len().cmp(&a.len()).then(a[0].titulo.cmp(&b[0].titulo)));
    r.reutilizadas = grupos;
    for v in [&mut r.fracas, &mut r.inseguras, &mut r.antigas, &mut r.cartoes] {
        v.sort_by_key(|a| a.titulo.to_lowercase());
    }
    r
}

/// SHA-1 em hexadecimal maiúsculo, dividido em (5 primeiros, 35 restantes). Só o prefixo sai da máquina.
pub fn hibp_partes(senha: &str) -> (String, String) {
    let h = hex(&sha1(senha.as_bytes())).to_ascii_uppercase();
    (h[..5].to_string(), h[5..].to_string())
}

/// Lê a resposta de `api.pwnedpasswords.com/range/{prefixo}` ("SUFIXO:CONTAGEM" por linha).
/// Linhas de preenchimento (contagem 0, enviadas com `Add-Padding`) são ignoradas.
pub fn hibp_contagem(resposta: &str, sufixo: &str) -> u64 {
    resposta
        .lines()
        .filter_map(|l| l.trim().split_once(':'))
        .find(|(s, _)| s.eq_ignore_ascii_case(sufixo))
        .and_then(|(_, n)| n.trim().parse().ok())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::model::{aplicar_edicao, modelo, Categoria};

    fn item(id: &str, titulo: &str, senha: &str, url: &str, t: u64) -> Item {
        let mut c = modelo(Categoria::Login);
        c[1].valor = senha.into();
        aplicar_edicao(None, Item { cofre: "c".into(), titulo: titulo.into(), campos: c, urls: vec![url.into()], ..Default::default() }, id, t).unwrap()
    }

    #[test]
    fn calendario() {
        assert_eq!(ano_mes(0), (1970, 1));
        assert_eq!(ano_mes(1_764_547_200), (2025, 12)); // 2025-12-01
        assert_eq!(ano_mes(951_782_400), (2000, 2)); // 2000-02-29
        assert_eq!(le_validade("2027-03"), Some((2027, 3)));
        assert_eq!(le_validade("03/27"), Some((2027, 3)));
        assert_eq!(le_validade("13/27"), None);
    }

    #[test]
    fn relatorio() {
        let agora = 1_764_547_200; // 2025-12-01
        let mut d = super::super::model::dados_iniciais("c", 0);
        d.itens.push(item("a", "Banco", "123456", "https://banco.com", agora));
        d.itens.push(item("b", "Loja", "Cavalo-Grampo-Bateria-77", "http://loja.com", agora));
        d.itens.push(item("c", "Fórum", "Cavalo-Grampo-Bateria-77", "https://forum.org", agora - 2 * UM_ANO - 10));
        let mut arq = item("d", "Antigo", "123456", "", agora);
        arq.estado = Estado::Arquivado;
        d.itens.push(arq);
        let mut cartao = Item { id: "e".into(), titulo: "Cartão".into(), categoria: Categoria::Cartao, campos: modelo(Categoria::Cartao), ..Default::default() };
        cartao.campos[2].valor = "2025-11".into();
        d.itens.push(cartao);

        let r = analisar(&d, agora);
        assert_eq!(r.analisadas, 3, "arquivados ficam de fora");
        assert_eq!(r.fracas.iter().map(|a| a.item.as_str()).collect::<Vec<_>>(), vec!["a"]);
        assert_eq!(r.reutilizadas.len(), 1);
        assert_eq!(r.reutilizadas[0].iter().map(|a| a.item.as_str()).collect::<Vec<_>>(), vec!["c", "b"]);
        assert_eq!(r.inseguras[0].item, "b");
        assert_eq!(r.antigas[0].motivo, "Sem troca há mais de 2 anos");
        assert_eq!(r.cartoes[0].motivo, "Venceu em 11/2025");
        assert!(!format!("{r:?}").contains("Cavalo-Grampo"));
    }

    #[test]
    fn hibp() {
        // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
        let (p, s) = hibp_partes("password");
        assert_eq!((p.as_str(), s.as_str()), ("5BAA6", "1E4C9B93F3F0682250B6CF8331B7EE68FD8"));
        let resp = "0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:9545824\r\nFFFF0000000000000000000000000000000:0\n";
        assert_eq!(hibp_contagem(resp, &s), 9_545_824);
        assert_eq!(hibp_contagem(resp, "ABCDEF"), 0);
    }
}
