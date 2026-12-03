//! Operador › verbas trabalhistas: férias, 13º salário e rescisão, com a mesma tabela anual da folha
//! (operador.rs). Só calcula — nada é gravado nem enviado (eSocial/FGTS Digital ficam fora). Regras adotadas e
//! suposições estão em docs/DECISIONS.md (#36); a tela pede para conferir com o contador.
//!
//! Incidências usadas:
//! - férias gozadas + 1/3: INSS, IRRF (separado do mês) e FGTS; abono pecuniário + 1/3: isento (art. 144 CLT).
//! - 13º: INSS e IRRF exclusivos na 2ª parcela; FGTS sobre o total.
//! - rescisão: saldo de salário (INSS, IRRF, FGTS); aviso prévio indenizado (só FGTS); 13º (INSS, IRRF
//!   exclusivos, FGTS); férias vencidas/proporcionais + 1/3 indenizadas (isentas).

use crate::db::with;
use crate::operador::{inss, irrf, tables_for, valid_date, PayTables};
use chrono::{Datelike, Months, NaiveDate};
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

#[derive(Serialize, Debug, PartialEq)]
pub struct VLine {
    pub label: String,
    /// "provento", "desconto" ou "info" (não entra no líquido)
    pub kind: &'static str,
    pub amount: i64,
}

#[derive(Serialize, Debug)]
pub struct Statement {
    pub title: String,
    pub employee: i64,
    pub name: String,
    pub role: String,
    pub lines: Vec<VLine>,
    pub gross: i64,
    pub discounts: i64,
    pub net: i64,
    /// FGTS a depositar sobre as verbas (empresa)
    pub fgts: i64,
    pub notes: Vec<String>,
    pub source: String,
}

/// v × num / den arredondado ao centavo.
fn part(v: i64, num: i64, den: i64) -> i64 {
    if den == 0 {
        return 0;
    }
    let x = v as i128 * num as i128;
    let d = den as i128;
    ((x + d / 2).div_euclid(d)) as i64
}

fn pct(v: i64, bp: i64) -> i64 {
    part(v, bp, 10_000)
}

fn date(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()
}

fn last_of_month(d: NaiveDate) -> NaiveDate {
    let first = d.with_day(1).unwrap_or(d);
    first.checked_add_months(Months::new(1)).and_then(|n| n.pred_opt()).unwrap_or(d)
}

/// Avos do 13º no ano de `end`: meses do ano com pelo menos 15 dias trabalhados entre `start` e `end`.
pub fn avos_decimo(admitted: Option<NaiveDate>, end: NaiveDate) -> i64 {
    let jan = NaiveDate::from_ymd_opt(end.year(), 1, 1).unwrap_or(end);
    let start = admitted.map_or(jan, |a| a.max(jan));
    if start > end {
        return 0;
    }
    let mut n = 0;
    for m in start.month()..=end.month() {
        let ms = NaiveDate::from_ymd_opt(end.year(), m, 1).unwrap_or(start);
        let from = start.max(ms);
        let to = end.min(last_of_month(ms));
        if (to - from).num_days() + 1 >= 15 {
            n += 1;
        }
    }
    n
}

/// Anos completos de serviço em `end`.
pub fn years_of_service(admitted: NaiveDate, end: NaiveDate) -> i64 {
    let mut y = 0;
    while admitted.checked_add_months(Months::new(12 * (y as u32 + 1))).is_some_and(|d| d <= end) {
        y += 1;
    }
    y
}

/// Avos de férias proporcionais: meses do período aquisitivo em curso (fração ≥ 15 dias conta como mês).
pub fn avos_ferias(admitted: NaiveDate, end: NaiveDate) -> i64 {
    let y = years_of_service(admitted, end) as u32;
    let Some(a) = admitted.checked_add_months(Months::new(12 * y)) else { return 0 };
    let mut n = 0;
    for k in 0..12u32 {
        let (Some(p), Some(next)) = (a.checked_add_months(Months::new(k)), a.checked_add_months(Months::new(k + 1))) else { break };
        if p > end {
            break;
        }
        if next.pred_opt().is_some_and(|q| q <= end) {
            n += 1;
        } else {
            if (end - p).num_days() + 1 >= 15 {
                n += 1;
            }
            break;
        }
    }
    n
}

/// Dias de férias conforme as faltas injustificadas no período aquisitivo (art. 130 CLT).
pub fn vacation_days(absences: i64) -> i64 {
    match absences {
        ..=5 => 30,
        6..=14 => 24,
        15..=23 => 18,
        24..=32 => 12,
        _ => 0,
    }
}

/// Dias de aviso prévio: 30 + 3 por ano completo, até 90 (Lei 12.506/2011).
pub fn notice_days(years: i64) -> i64 {
    (30 + 3 * years).min(90)
}

fn line(label: impl Into<String>, kind: &'static str, amount: i64) -> VLine {
    VLine { label: label.into(), kind, amount }
}

fn finish(title: String, lines: Vec<VLine>, fgts: i64, notes: Vec<String>, t: &PayTables) -> Statement {
    let gross = lines.iter().filter(|l| l.kind == "provento").map(|l| l.amount).sum();
    let discounts = lines.iter().filter(|l| l.kind == "desconto").map(|l| l.amount).sum();
    Statement { title, employee: 0, name: String::new(), role: String::new(), lines, gross, discounts, net: gross - discounts, fgts, notes, source: t.source.clone() }
}

/// Tributos de uma verba tributável isolada (férias, 13º, saldo): linhas de INSS e IRRF.
fn taxes(t: &PayTables, base: i64, deps: i64, what: &str, out: &mut Vec<VLine>) {
    let i = inss(t, base);
    let (ir, _) = irrf(t, base, i, deps);
    if i > 0 {
        out.push(line(format!("INSS sobre {what}"), "desconto", i));
    }
    if ir > 0 {
        out.push(line(format!("IRRF sobre {what}"), "desconto", ir));
    }
}

pub struct VacationIn {
    pub absences: i64,
    pub days: i64,
    pub sell: bool,
}

/// Férias: `base` = salário + média de variáveis; `days` = dias de gozo (0 = todos os disponíveis).
pub fn vacation(t: &PayTables, base: i64, deps: i64, v: &VacationIn) -> Result<Statement, String> {
    let entitled = vacation_days(v.absences.max(0));
    if entitled == 0 {
        return Err("Com mais de 32 faltas injustificadas no período aquisitivo não há direito a férias (art. 130 CLT).".into());
    }
    let sold = if v.sell { entitled / 3 } else { 0 };
    let max = entitled - sold;
    let days = if v.days <= 0 { max } else { v.days };
    if days > max || days < 5 {
        return Err(format!("Dias de gozo entre 5 e {max}."));
    }
    let fer = part(base, days, 30);
    let third = part(fer, 1, 3);
    let mut l = vec![line(format!("Férias ({days} dias)"), "provento", fer), line("1/3 constitucional", "provento", third)];
    if sold > 0 {
        let ab = part(base, sold, 30);
        l.push(line(format!("Abono pecuniário ({sold} dias, isento)"), "provento", ab));
        l.push(line("1/3 sobre o abono (isento)", "provento", part(ab, 1, 3)));
    }
    taxes(t, fer + third, deps, "férias + 1/3", &mut l);
    let mut notes = vec![format!("Direito: {entitled} dias pelas faltas informadas ({}).", v.absences.max(0)), "Pague até 2 dias antes do início das férias (art. 145 CLT).".into()];
    if days < max {
        notes.push(format!("Restam {} dias para outro período (um dos períodos precisa ter pelo menos 14 dias; os demais, 5).", max - days));
    }
    notes.push("IRRF das férias calculado separado do salário do mês.".into());
    Ok(finish("Recibo de férias".into(), l, pct(fer + third, t.fgts_rate), notes, t))
}

/// 13º do ano de `end` (31/12 se o ano corrente estiver completo): 1ª parcela sem descontos, 2ª com INSS e IRRF.
pub fn thirteenth(t: &PayTables, base: i64, deps: i64, admitted: Option<NaiveDate>, end: NaiveDate, first_paid: Option<i64>) -> Statement {
    let avos = avos_decimo(admitted, end);
    let total = part(base, avos, 12);
    let first = first_paid.unwrap_or_else(|| part(total, 1, 2));
    let mut l = vec![line(format!("13º salário ({avos}/12 avos)"), "provento", total), line("1ª parcela já paga (adiantamento)", "desconto", first)];
    taxes(t, total, deps, "13º", &mut l);
    let mut st = finish(format!("13º salário {}", end.year()), l, pct(total, t.fgts_rate), Vec::new(), t);
    st.notes = vec![
        format!("1ª parcela: {} sem descontos, até 30/11 (ou nas férias, se pedida em janeiro).", money(first)),
        "2ª parcela (o líquido abaixo): até 20/12, com INSS e IRRF sobre o 13º inteiro (tributação exclusiva).".into(),
        "Médias de horas extras e comissões entram na base: informe a média mensal.".into(),
    ];
    st
}

fn money(c: i64) -> String {
    let neg = c < 0;
    let c = c.abs();
    let int = (c / 100).to_string();
    let mut g = String::new();
    for (i, ch) in int.chars().enumerate() {
        if i > 0 && (int.len() - i) % 3 == 0 {
            g.push('.');
        }
        g.push(ch);
    }
    format!("{}R$ {g},{:02}", if neg { "−" } else { "" }, c % 100)
}

#[derive(Deserialize)]
pub struct TerminationIn {
    /// "sem_justa_causa", "pedido", "justa_causa" ou "acordo" (art. 484-A)
    pub reason: String,
    /// último dia trabalhado (AAAA-MM-DD)
    pub end: String,
    /// "indenizado", "trabalhado" ou "nao_cumprido" (pedido de demissão sem cumprir)
    pub notice: String,
    /// períodos de férias vencidas não gozadas (0 a 2)
    #[serde(default)]
    pub vested: i64,
    /// saldo do FGTS para a multa (centavos)
    #[serde(default)]
    pub fgts_balance: i64,
    /// 13º já adiantado no ano (centavos)
    #[serde(default)]
    pub thirteenth_paid: i64,
    /// média mensal de variáveis (centavos)
    #[serde(default)]
    pub average: i64,
}

pub fn termination(t: &PayTables, salary: i64, deps: i64, admitted: NaiveDate, r: &TerminationIn) -> Result<Statement, String> {
    let end = date(&r.end).ok_or("Data de desligamento inválida.")?;
    if end < admitted {
        return Err("O desligamento não pode ser antes da admissão.".into());
    }
    let reason = r.reason.as_str();
    let (title, fine_bp) = match reason {
        "sem_justa_causa" => ("Rescisão — dispensa sem justa causa", 4_000),
        "pedido" => ("Rescisão — pedido de demissão", 0),
        "justa_causa" => ("Rescisão — dispensa por justa causa", 0),
        "acordo" => ("Rescisão — acordo (art. 484-A CLT)", 2_000),
        _ => return Err("Motivo de desligamento inválido.".into()),
    };
    if !(0..=2).contains(&r.vested) || r.fgts_balance < 0 || r.thirteenth_paid < 0 || r.average < 0 {
        return Err("Confira férias vencidas (0 a 2) e os valores informados.".into());
    }
    let base = salary + r.average;
    let years = years_of_service(admitted, end);
    let mut l = Vec::new();
    let mut fgts_base = 0;
    // saldo de salário
    let saldo_days = (end.day() as i64).min(30);
    let saldo = part(salary, saldo_days, 30);
    l.push(line(format!("Saldo de salário ({saldo_days} dias)"), "provento", saldo));
    taxes(t, saldo, deps, "saldo de salário", &mut l);
    fgts_base += saldo;
    // aviso prévio
    let full_notice = notice_days(years);
    let mut projected = end;
    match (reason, r.notice.as_str()) {
        ("sem_justa_causa", "indenizado") | ("acordo", "indenizado") => {
            let days = if reason == "acordo" { full_notice / 2 } else { full_notice };
            let av = part(base, days, 30);
            l.push(line(format!("Aviso prévio indenizado ({days} dias{})", if reason == "acordo" { ", metade" } else { "" }), "provento", av));
            fgts_base += av;
            projected = end + chrono::Days::new(days as u64);
        }
        ("pedido", "nao_cumprido") => l.push(line("Aviso prévio não cumprido (art. 487 § 2º CLT)", "desconto", salary)),
        (_, "indenizado" | "trabalhado" | "nao_cumprido") => {}
        _ => return Err("Aviso prévio inválido.".into()),
    }
    let just = reason == "justa_causa";
    // 13º proporcional
    if !just {
        let avos = avos_decimo(Some(admitted), projected);
        let d = part(base, avos, 12);
        if d > 0 {
            l.push(line(format!("13º proporcional ({avos}/12)"), "provento", d));
            taxes(t, d, deps, "13º", &mut l);
            fgts_base += d;
        }
        if r.thirteenth_paid > 0 {
            l.push(line("13º já adiantado no ano", "desconto", r.thirteenth_paid));
        }
    }
    // férias
    if r.vested > 0 {
        let v = base * r.vested;
        l.push(line(format!("Férias vencidas ({} período{})", r.vested, if r.vested > 1 { "s" } else { "" }), "provento", v));
        l.push(line("1/3 sobre férias vencidas", "provento", part(v, 1, 3)));
    }
    if !just {
        let avos = avos_ferias(admitted, projected);
        let v = part(base, avos, 12);
        if v > 0 {
            l.push(line(format!("Férias proporcionais ({avos}/12)"), "provento", v));
            l.push(line("1/3 sobre férias proporcionais", "provento", part(v, 1, 3)));
        }
    }
    let fgts = pct(fgts_base, t.fgts_rate);
    let fine = pct(r.fgts_balance + fgts, fine_bp);
    if fine > 0 {
        l.push(line(format!("Multa de {}% do FGTS (depositada na conta do FGTS)", fine_bp / 100), "info", fine));
    }
    let mut notes = vec![format!("Tempo de serviço: {years} ano(s) completo(s); aviso prévio de direito: {full_notice} dias.")];
    if projected != end {
        notes.push(format!("Data projetada pelo aviso indenizado: {} (conta para 13º e férias).", projected.format("%d/%m/%Y")));
    }
    notes.push(
        match reason {
            "sem_justa_causa" => "Saque de 100% do FGTS e seguro-desemprego (se cumprir a carência).",
            "acordo" => "Saque de 80% do FGTS; sem seguro-desemprego.",
            _ => "Sem saque do FGTS nem seguro-desemprego.",
        }
        .into(),
    );
    notes.push("Pague em até 10 dias corridos do término do contrato (art. 477 § 6º CLT).".into());
    notes.push("Aviso indenizado e férias indenizadas não têm INSS nem IRRF; 13º tem tributação exclusiva.".into());
    if fgts_base > 0 && r.fgts_balance == 0 && fine_bp > 0 {
        notes.push("Informe o saldo do FGTS (extrato) para calcular a multa sobre todo o contrato.".into());
    }
    Ok(finish(title.into(), l, fgts, notes, t))
}

// ---------------------------------------------------------------- comandos

struct Emp {
    name: String,
    role: String,
    salary: i64,
    deps: i64,
    admitted: Option<NaiveDate>,
}

fn employee(c: &rusqlite::Connection, id: i64) -> rusqlite::Result<Option<Emp>> {
    c.query_row("SELECT name,role,salary,dependents,admitted FROM op_employees WHERE id=?1", [id], |r| {
        Ok(Emp { name: r.get(0)?, role: r.get(1)?, salary: r.get(2)?, deps: r.get(3)?, admitted: date(&r.get::<_, String>(4)?) })
    })
    .optional()
}

fn run(app: &AppHandle, id: i64, year: i32, f: impl FnOnce(&PayTables, &Emp) -> Result<Statement, String>) -> Result<Statement, String> {
    let (t, e) = with(app, |c| Ok((tables_for(c, year)?, employee(c, id)?)))?;
    let e = e.ok_or("Funcionário não encontrado.")?;
    let mut st = f(&t, &e)?;
    st.employee = id;
    st.name = e.name.clone();
    st.role = e.role.clone();
    Ok(st)
}

/// Férias de um funcionário. `average`: média mensal de variáveis (centavos).
#[tauri::command]
pub fn op_vacation(app: AppHandle, employee: i64, start: String, absences: i64, days: i64, sell: bool, average: i64) -> Result<Statement, String> {
    if !valid_date(&start) || average < 0 {
        return Err("Informe a data de início das férias.".into());
    }
    let year = start[..4].parse().unwrap_or(2026);
    run(&app, employee, year, |t, e| {
        let mut st = vacation(t, e.salary + average, e.deps, &VacationIn { absences, days, sell })?;
        st.title = format!("Recibo de férias — início em {}", start.split('-').rev().collect::<Vec<_>>().join("/"));
        Ok(st)
    })
}

/// 13º do ano (`year`); proporcional se a admissão foi no ano. `firstPaid` vazio = metade.
#[tauri::command]
pub fn op_thirteenth(app: AppHandle, employee: i64, year: i32, average: i64, first_paid: Option<i64>) -> Result<Statement, String> {
    if !(2000..=2100).contains(&year) || average < 0 || first_paid.is_some_and(|v| v < 0) {
        return Err("Ano ou valores inválidos.".into());
    }
    let end = NaiveDate::from_ymd_opt(year, 12, 31).ok_or("Ano inválido.")?;
    run(&app, employee, year, |t, e| {
        if e.admitted.is_some_and(|a| a > end) {
            return Err("Admitido depois deste ano.".into());
        }
        Ok(thirteenth(t, e.salary + average, e.deps, e.admitted, end, first_paid))
    })
}

/// Rescisão do contrato (precisa da data de admissão no cadastro).
#[tauri::command]
pub fn op_termination(app: AppHandle, employee: i64, input: TerminationIn) -> Result<Statement, String> {
    let year = input.end.get(..4).and_then(|y| y.parse().ok()).unwrap_or(2026);
    run(&app, employee, year, |t, e| {
        let adm = e.admitted.ok_or("Cadastre a data de admissão do funcionário para calcular a rescisão.")?;
        termination(t, e.salary, e.deps, adm, &input)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::operador::tables_2026;

    fn d(s: &str) -> NaiveDate {
        date(s).unwrap()
    }
    fn amount(st: &Statement, prefix: &str) -> i64 {
        st.lines.iter().find(|l| l.label.starts_with(prefix)).map(|l| l.amount).unwrap_or(0)
    }

    #[test]
    fn avos_e_prazos() {
        assert_eq!(avos_decimo(None, d("2026-12-31")), 12);
        assert_eq!(avos_decimo(Some(d("2026-03-17")), d("2026-12-31")), 10, "março tem 15 dias (17 a 31)");
        assert_eq!(avos_decimo(Some(d("2026-03-18")), d("2026-12-31")), 9, "março com 14 dias não conta");
        assert_eq!(avos_decimo(Some(d("2025-01-10")), d("2026-06-14")), 5, "junho com 14 dias não conta");
        assert_eq!(avos_decimo(Some(d("2025-01-10")), d("2026-06-15")), 6);
        assert_eq!(years_of_service(d("2023-05-10"), d("2026-05-09")), 2);
        assert_eq!(years_of_service(d("2023-05-10"), d("2026-05-10")), 3);
        assert_eq!(notice_days(0), 30);
        assert_eq!(notice_days(3), 39);
        assert_eq!(notice_days(25), 90);
        assert_eq!(avos_ferias(d("2024-02-10"), d("2026-06-24")), 5, "10/02 a 09/06 = 4 meses + 15 dias (10 a 24/06)");
        assert_eq!(avos_ferias(d("2024-02-10"), d("2026-06-23")), 4, "14 dias não contam");
        assert_eq!(vacation_days(5), 30);
        assert_eq!(vacation_days(6), 24);
        assert_eq!(vacation_days(33), 0);
    }

    #[test]
    fn ferias_com_abono() {
        let t = tables_2026();
        let st = vacation(&t, 300_000, 0, &VacationIn { absences: 0, days: 0, sell: true }).unwrap();
        assert_eq!(amount(&st, "Férias (20 dias)"), 200_000);
        assert_eq!(amount(&st, "1/3 constitucional"), 66_667);
        assert_eq!(amount(&st, "Abono pecuniário"), 100_000);
        assert_eq!(amount(&st, "INSS"), inss(&t, 266_667));
        assert_eq!(st.fgts, pct(266_667, 800));
        assert_eq!(st.net, st.gross - st.discounts);
        assert!(vacation(&t, 300_000, 0, &VacationIn { absences: 0, days: 25, sell: true }).is_err());
        assert!(vacation(&t, 300_000, 0, &VacationIn { absences: 40, days: 0, sell: false }).is_err());
    }

    #[test]
    fn decimo_terceiro() {
        let t = tables_2026();
        let st = thirteenth(&t, 600_000, 0, Some(d("2026-07-01")), d("2026-12-31"), None);
        assert_eq!(amount(&st, "13º salário (6/12"), 300_000);
        assert_eq!(amount(&st, "1ª parcela"), 150_000);
        // 3.000: INSS progressivo; IRRF zerado pela redução (até 5 mil)
        assert_eq!(amount(&st, "INSS"), inss(&t, 300_000));
        assert_eq!(amount(&st, "IRRF"), 0);
        assert_eq!(st.net, 150_000 - inss(&t, 300_000));
    }

    #[test]
    fn rescisao_sem_justa_causa() {
        let t = tables_2026();
        let r = TerminationIn { reason: "sem_justa_causa".into(), end: "2026-06-15".into(), notice: "indenizado".into(), vested: 1, fgts_balance: 1_000_000, thirteenth_paid: 0, average: 0 };
        let st = termination(&t, 300_000, 0, d("2023-03-01"), &r).unwrap();
        assert_eq!(amount(&st, "Saldo de salário (15 dias)"), 150_000);
        // 3 anos completos → 39 dias; projeta para 24/07
        assert_eq!(amount(&st, "Aviso prévio indenizado (39 dias"), 390_000);
        assert_eq!(amount(&st, "13º proporcional (7/12)"), 175_000);
        assert_eq!(amount(&st, "Férias vencidas"), 300_000);
        // aquisitivo desde 01/03/2026 até 24/07: 4 meses + 24 dias → 5/12
        assert_eq!(amount(&st, "Férias proporcionais (5/12)"), 125_000);
        let fgts = pct(150_000 + 390_000 + 175_000, 800);
        assert_eq!(st.fgts, fgts);
        assert_eq!(amount(&st, "Multa de 40%"), pct(1_000_000 + fgts, 4_000));
        assert_eq!(st.net, st.gross - st.discounts);
    }

    #[test]
    fn rescisao_outros_motivos() {
        let t = tables_2026();
        let base = |reason: &str, notice: &str| TerminationIn { reason: reason.into(), end: "2026-06-15".into(), notice: notice.into(), vested: 0, fgts_balance: 500_000, thirteenth_paid: 0, average: 0 };
        let jc = termination(&t, 300_000, 0, d("2023-03-01"), &base("justa_causa", "trabalhado")).unwrap();
        assert_eq!(amount(&jc, "13º"), 0);
        assert_eq!(amount(&jc, "Férias proporcionais"), 0);
        assert_eq!(amount(&jc, "Multa"), 0);
        let pd = termination(&t, 300_000, 0, d("2023-03-01"), &base("pedido", "nao_cumprido")).unwrap();
        assert_eq!(amount(&pd, "Aviso prévio não cumprido"), 300_000);
        assert_eq!(amount(&pd, "13º proporcional (6/12)"), 150_000);
        let ac = termination(&t, 300_000, 0, d("2023-03-01"), &base("acordo", "indenizado")).unwrap();
        assert_eq!(amount(&ac, "Aviso prévio indenizado (19 dias, metade)"), 190_000);
        assert!(amount(&ac, "Multa de 20%") > 0);
        assert!(termination(&t, 300_000, 0, d("2026-07-01"), &base("pedido", "trabalhado")).is_err());
        assert!(termination(&t, 300_000, 0, d("2023-03-01"), &base("outro", "trabalhado")).is_err());
    }

    #[test]
    fn dinheiro() {
        assert_eq!(money(12_345_678), "R$ 123.456,78");
        assert_eq!(money(5), "R$ 0,05");
    }
}
