//! Controle: finanças pessoais (receitas e despesas), 100% local no SQLite.
//! Dinheiro sempre em centavos inteiros (nada de ponto flutuante para valores). CSV para levar e trazer dados.

use crate::db;
use crate::state::now_secs;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS controle_tx(id INTEGER PRIMARY KEY, descr TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents > 0),
  kind TEXT NOT NULL CHECK(kind IN ('in','out')), cat TEXT NOT NULL, date TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS controle_tx_date ON controle_tx(date);
";

/// Categorias do design system, na ordem dele.
pub const CATS: &[&str] = &["Moradia", "Alimentação", "Transporte", "Saúde", "Lazer", "Assinaturas", "Compras", "Outros"];
/// 50/30/20: o que conta como "Necessidades" (o resto das despesas conta como "Planos").
const NEEDS: &[&str] = &["Moradia", "Alimentação", "Transporte", "Saúde"];

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Tx {
    #[serde(default)]
    pub id: i64,
    pub descr: String,
    pub cents: i64,
    /// "in" (receita) | "out" (despesa)
    pub kind: String,
    pub cat: String,
    /// AAAA-MM-DD
    pub date: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct CatSum {
    pub cat: String,
    pub cents: i64,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct PlanRow {
    pub name: String,
    /// referência = receitas do mês × percentual
    pub target: i64,
    /// realizado no mês
    pub actual: i64,
}

#[derive(Serialize, Debug)]
pub struct Summary {
    pub month: String,
    pub income: i64,
    pub expense: i64,
    pub balance: i64,
    pub by_cat: Vec<CatSum>,
    pub plan: Vec<PlanRow>,
}

fn e(err: rusqlite::Error) -> String {
    err.to_string()
}

fn valid_date(s: &str) -> bool {
    let b = s.as_bytes();
    s.len() == 10 && b[4] == b'-' && b[7] == b'-' && s.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit()) && {
        let m: u32 = s[5..7].parse().unwrap_or(0);
        let d: u32 = s[8..10].parse().unwrap_or(0);
        (1..=12).contains(&m) && (1..=31).contains(&d)
    }
}

fn valid_month(s: &str) -> bool {
    valid_date(&format!("{s}-01"))
}

/// Valida e normaliza uma movimentação vinda da interface ou do CSV.
pub fn check(t: &Tx) -> Result<Tx, String> {
    let descr = t.descr.trim();
    if descr.is_empty() || descr.chars().count() > 90 || descr.chars().any(char::is_control) {
        return Err("Descrição: até 90 caracteres.".into());
    }
    if t.cents <= 0 || t.cents > 100_000_000_000 {
        return Err("Informe um valor maior que zero.".into());
    }
    if t.kind != "in" && t.kind != "out" {
        return Err("Tipo inválido.".into());
    }
    if !CATS.contains(&t.cat.as_str()) {
        return Err("Categoria inválida.".into());
    }
    if !valid_date(&t.date) {
        return Err("Data inválida (use AAAA-MM-DD).".into());
    }
    Ok(Tx { id: t.id, descr: descr.to_string(), cents: t.cents, kind: t.kind.clone(), cat: t.cat.clone(), date: t.date.clone() })
}

pub fn save(c: &Connection, t: &Tx) -> Result<i64, String> {
    let t = check(t)?;
    if t.id > 0 {
        let n = c
            .execute("UPDATE controle_tx SET descr=?2, cents=?3, kind=?4, cat=?5, date=?6 WHERE id=?1", params![t.id, t.descr, t.cents, t.kind, t.cat, t.date])
            .map_err(e)?;
        if n == 0 {
            return Err("Movimentação não encontrada.".into());
        }
        return Ok(t.id);
    }
    c.execute("INSERT INTO controle_tx(descr, cents, kind, cat, date, ts) VALUES(?1,?2,?3,?4,?5,?6)", params![t.descr, t.cents, t.kind, t.cat, t.date, now_secs() as i64])
        .map_err(e)?;
    Ok(c.last_insert_rowid())
}

pub fn delete(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM controle_tx WHERE id=?1", [id]).map_err(e).map(|_| ())
}

fn row(r: &rusqlite::Row) -> rusqlite::Result<Tx> {
    Ok(Tx { id: r.get(0)?, descr: r.get(1)?, cents: r.get(2)?, kind: r.get(3)?, cat: r.get(4)?, date: r.get(5)? })
}

/// Movimentações do mês (AAAA-MM), filtradas por texto na descrição ou categoria; mais recentes primeiro.
pub fn list(c: &Connection, month: &str, query: &str) -> Result<Vec<Tx>, String> {
    if !valid_month(month) {
        return Err("Mês inválido.".into());
    }
    let like = format!("%{}%", query.trim().to_lowercase().replace(['%', '_'], ""));
    let mut st = c
        .prepare("SELECT id, descr, cents, kind, cat, date FROM controle_tx WHERE substr(date,1,7)=?1 AND (lower(descr) LIKE ?2 OR lower(cat) LIKE ?2) ORDER BY date DESC, id DESC")
        .map_err(e)?;
    let v = st.query_map(params![month, like], row).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    Ok(v)
}

pub fn summary(c: &Connection, month: &str) -> Result<Summary, String> {
    let rows = list(c, month, "")?;
    let income: i64 = rows.iter().filter(|t| t.kind == "in").map(|t| t.cents).sum();
    let expense: i64 = rows.iter().filter(|t| t.kind == "out").map(|t| t.cents).sum();
    let mut by_cat: Vec<CatSum> = CATS
        .iter()
        .map(|cat| CatSum { cat: cat.to_string(), cents: rows.iter().filter(|t| t.kind == "out" && t.cat == *cat).map(|t| t.cents).sum() })
        .filter(|s| s.cents > 0)
        .collect();
    by_cat.sort_by_key(|s| std::cmp::Reverse(s.cents));
    let needs: i64 = by_cat.iter().filter(|s| NEEDS.contains(&s.cat.as_str())).map(|s| s.cents).sum();
    let plans = expense - needs;
    let pct = |p: i64| income * p / 100;
    let plan = vec![
        PlanRow { name: "Necessidades".into(), target: pct(50), actual: needs },
        PlanRow { name: "Planos".into(), target: pct(30), actual: plans },
        PlanRow { name: "Futuro".into(), target: pct(20), actual: (income - expense).max(0) },
    ];
    Ok(Summary { month: month.to_string(), income, expense, balance: income - expense, by_cat, plan })
}

// ---------------------------------------------------------------- CSV

fn csv_field(s: &str) -> String {
    // aspas sempre que preciso; e neutraliza fórmulas ao abrir em planilhas (=, +, -, @)
    let s = if s.starts_with(['=', '+', '-', '@']) { format!("'{s}") } else { s.to_string() };
    if s.contains([',', '"', '\n', '\r']) { format!("\"{}\"", s.replace('"', "\"\"")) } else { s }
}

fn cents_str(c: i64) -> String {
    format!("{}.{:02}", c / 100, c % 100)
}

/// Exporta tudo (ou um mês) em CSV UTF-8 com BOM: data,descricao,tipo,categoria,valor
pub fn to_csv(rows: &[Tx]) -> String {
    let mut s = String::from("\u{feff}data,descricao,tipo,categoria,valor\n");
    for t in rows {
        s.push_str(&format!("{},{},{},{},{}\n", t.date, csv_field(&t.descr), if t.kind == "in" { "receita" } else { "despesa" }, csv_field(&t.cat), cents_str(t.cents)));
    }
    s
}

/// Lê um campo CSV com aspas (RFC 4180 simplificado, uma linha por registro).
fn split_csv(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut q = false;
    let mut it = line.chars().peekable();
    while let Some(ch) = it.next() {
        match (ch, q) {
            ('"', true) if it.peek() == Some(&'"') => { cur.push('"'); it.next(); }
            ('"', _) => q = !q,
            (',', false) => out.push(std::mem::take(&mut cur)),
            _ => cur.push(ch),
        }
    }
    out.push(cur);
    out
}

/// "1234.56", "1234,56", "1.234,56", "R$ 1.234,56" → centavos.
pub fn parse_money(s: &str) -> Option<i64> {
    let t: String = s.chars().filter(|c| c.is_ascii_digit() || *c == ',' || *c == '.' || *c == '-').collect();
    if t.is_empty() || t.starts_with('-') {
        return None;
    }
    // o último separador com 1-2 dígitos depois é o decimal; os outros são de milhar
    let last_sep = t.rfind([',', '.']);
    let (int_part, frac) = match last_sep {
        Some(i) if t.len() - i - 1 <= 2 => (&t[..i], &t[i + 1..]),
        _ => (t.as_str(), ""),
    };
    let int_digits: String = int_part.chars().filter(|c| c.is_ascii_digit()).collect();
    let int: i64 = if int_digits.is_empty() { 0 } else { int_digits.parse().ok()? };
    let frac_c: i64 = match frac.len() { 0 => 0, 1 => frac.parse::<i64>().ok()? * 10, _ => frac.parse().ok()? };
    int.checked_mul(100)?.checked_add(frac_c)
}

/// Importa um CSV no formato exportado (cabeçalho obrigatório). Devolve (importadas, linhas ignoradas).
pub fn from_csv(c: &Connection, text: &str) -> Result<(usize, Vec<String>), String> {
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    let head = lines.next().unwrap_or_default().to_lowercase();
    if head.split(',').map(str::trim).collect::<Vec<_>>() != ["data", "descricao", "tipo", "categoria", "valor"] {
        return Err("Cabeçalho esperado: data,descricao,tipo,categoria,valor".into());
    }
    let mut ok = 0;
    let mut bad = Vec::new();
    for (i, line) in lines.enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        let f = split_csv(line);
        let parsed = (|| {
            if f.len() != 5 {
                return Err("colunas".to_string());
            }
            let kind = match f[2].trim().to_lowercase().as_str() { "receita" | "in" => "in", "despesa" | "out" => "out", _ => return Err("tipo".into()) };
            let descr = f[1].strip_prefix('\'').unwrap_or(&f[1]).to_string();
            let t = Tx { id: 0, descr, cents: parse_money(&f[4]).ok_or("valor")?, kind: kind.into(), cat: f[3].trim().to_string(), date: f[0].trim().to_string() };
            save(c, &t).map(|_| ())
        })();
        match parsed {
            Ok(()) => ok += 1,
            Err(why) => bad.push(format!("linha {}: {why}", i + 2)),
        }
    }
    Ok((ok, bad))
}

// ---------------------------------------------------------------- comandos

fn run<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    let mut out: Option<Result<T, String>> = None;
    db::with(app, |c| {
        out = Some(f(c));
        Ok(())
    })?;
    out.unwrap_or_else(|| Err("Banco indisponível.".into()))
}

#[tauri::command]
pub fn controle_list(app: AppHandle, month: String, query: Option<String>) -> Result<Vec<Tx>, String> {
    run(&app, |c| list(c, &month, query.as_deref().unwrap_or("")))
}

#[tauri::command]
pub fn controle_summary(app: AppHandle, month: String) -> Result<Summary, String> {
    run(&app, |c| summary(c, &month))
}

#[tauri::command]
pub fn controle_save(app: AppHandle, tx: Tx) -> Result<i64, String> {
    run(&app, |c| save(c, &tx))
}

#[tauri::command]
pub fn controle_delete(app: AppHandle, id: i64) -> Result<(), String> {
    run(&app, |c| delete(c, id))
}

/// Exporta todas as movimentações para ~/Downloads/Excalibur/controle.csv (nome único). Devolve o caminho.
#[tauri::command]
pub fn controle_export(app: AppHandle) -> Result<String, String> {
    let rows = run(&app, |c| {
        let mut st = c.prepare("SELECT id, descr, cents, kind, cat, date FROM controle_tx ORDER BY date, id").map_err(e)?;
        let v = st.query_map([], row).map_err(e)?.collect::<Result<Vec<_>, _>>().map_err(e)?;
        Ok(v)
    })?;
    crate::downloads::save_bytes("controle.csv", to_csv(&rows).as_bytes()).map(|p| p.to_string_lossy().into_owned())
}

#[derive(Serialize)]
pub struct ImportResult {
    pub imported: usize,
    pub skipped: Vec<String>,
}

/// Importa um CSV escolhido pelo usuário (mesma barreira de caminhos do Acervo).
#[tauri::command]
pub fn controle_import(app: AppHandle, path: String) -> Result<ImportResult, String> {
    let p = crate::files::scoped(&path)?;
    let text = std::fs::read_to_string(&p).map_err(|e| e.to_string())?;
    run(&app, |c| from_csv(c, &text)).map(|(imported, skipped)| ImportResult { imported, skipped })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c
    }
    fn tx(d: &str, cents: i64, kind: &str, cat: &str, date: &str) -> Tx {
        Tx { id: 0, descr: d.into(), cents, kind: kind.into(), cat: cat.into(), date: date.into() }
    }

    #[test]
    fn money_parsing() {
        assert_eq!(parse_money("186.45"), Some(18645));
        assert_eq!(parse_money("186,45"), Some(18645));
        assert_eq!(parse_money("1.234,56"), Some(123456));
        assert_eq!(parse_money("R$ 1.234,5"), Some(123450));
        assert_eq!(parse_money("1,234.56"), Some(123456));
        assert_eq!(parse_money("850"), Some(85000));
        assert_eq!(parse_money("1.250"), Some(125000), "ponto com 3 dígitos = milhar");
        assert_eq!(parse_money("-10"), None);
        assert_eq!(parse_money("abc"), None);
    }

    #[test]
    fn validation() {
        let c = conn();
        assert!(save(&c, &tx("Mercado", 0, "out", "Alimentação", "2026-11-03")).is_err(), "valor zero");
        assert!(save(&c, &tx("Mercado", 100, "out", "Inventada", "2026-11-03")).is_err(), "categoria");
        assert!(save(&c, &tx("Mercado", 100, "out", "Alimentação", "2026-13-03")).is_err(), "mês 13");
        assert!(save(&c, &tx("  ", 100, "out", "Alimentação", "2026-11-03")).is_err(), "descrição vazia");
        assert!(list(&c, "2026-1", "").is_err());
    }

    #[test]
    fn month_summary_and_503020() {
        let c = conn();
        save(&c, &tx("Projeto freelance", 500000, "in", "Outros", "2026-11-05")).unwrap();
        save(&c, &tx("Aluguel", 180000, "out", "Moradia", "2026-11-01")).unwrap();
        save(&c, &tx("Mercado da semana", 18645, "out", "Alimentação", "2026-11-03")).unwrap();
        save(&c, &tx("Cinema", 6000, "out", "Lazer", "2026-11-10")).unwrap();
        save(&c, &tx("Mês passado", 99999, "out", "Lazer", "2026-10-31")).unwrap();
        let s = summary(&c, "2026-11").unwrap();
        assert_eq!((s.income, s.expense, s.balance), (500000, 204645, 295355));
        assert_eq!(s.by_cat[0], CatSum { cat: "Moradia".into(), cents: 180000 });
        assert_eq!(s.plan[0], PlanRow { name: "Necessidades".into(), target: 250000, actual: 198645 });
        assert_eq!(s.plan[1], PlanRow { name: "Planos".into(), target: 150000, actual: 6000 });
        assert_eq!(s.plan[2], PlanRow { name: "Futuro".into(), target: 100000, actual: 295355 });
        assert_eq!(list(&c, "2026-11", "merc").unwrap().len(), 1, "busca por texto");
        assert_eq!(list(&c, "2026-11", "LAZER").unwrap().len(), 1, "busca por categoria, sem caixa");
        assert_eq!(list(&c, "2026-11", "%").unwrap().len(), 4, "curinga do LIKE não vaza");
    }

    #[test]
    fn csv_roundtrip_with_quotes_and_formulas() {
        let c = conn();
        save(&c, &tx("Jantar, \"especial\"", 12050, "out", "Lazer", "2026-11-12")).unwrap();
        save(&c, &tx("=HYPERLINK(\"x\")", 100, "out", "Outros", "2026-11-12")).unwrap();
        save(&c, &tx("Salário", 700000, "in", "Outros", "2026-11-05")).unwrap();
        let rows = list(&c, "2026-11", "").unwrap();
        let csv = to_csv(&rows);
        assert!(csv.starts_with('\u{feff}'));
        assert!(csv.contains("\"Jantar, \"\"especial\"\"\""), "{csv}");
        assert!(csv.contains("'=HYPERLINK"), "fórmula neutralizada: {csv}");
        let c2 = conn();
        let (n, bad) = from_csv(&c2, &format!("{csv}2026-11-40,x,despesa,Lazer,10\n")).unwrap();
        assert_eq!((n, bad.len()), (3, 1), "{bad:?}");
        let back = list(&c2, "2026-11", "").unwrap();
        assert!(back.iter().any(|t| t.descr == "Jantar, \"especial\"" && t.cents == 12050));
        assert!(back.iter().any(|t| t.descr == "=HYPERLINK(\"x\")"), "o apóstrofo de proteção sai ao importar");
        assert!(from_csv(&c2, "foo,bar\n1,2").is_err(), "cabeçalho errado");
    }
}
