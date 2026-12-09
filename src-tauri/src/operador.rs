//! Operador (ERP leve): empresa, clientes/fornecedores, produtos/serviços, propostas comerciais, contas a
//! receber/pagar e folha de pagamento. Tudo no SQLite local; valores em centavos (inteiros).
//!
//! Folha: INSS progressivo, IRRF (com desconto simplificado quando é melhor e a redução da Lei 15.270/2025) e FGTS,
//! por tabela **versionada por ano e editável**. É apoio de cálculo: eSocial/DCTFWeb não são transmitidos e as
//! tabelas devem ser conferidas com um contador a cada mudança de lei.

use crate::db::with;
use crate::state::now_secs;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS op_company(id INTEGER PRIMARY KEY CHECK(id=1), name TEXT NOT NULL DEFAULT '', doc TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS op_parties(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, doc TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS op_items(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, code TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'un', price INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS op_proposals(id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, client INTEGER REFERENCES op_parties(id) ON DELETE SET NULL,
  title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'rascunho', created INTEGER NOT NULL, valid_days INTEGER NOT NULL DEFAULT 15,
  discount INTEGER NOT NULL DEFAULT 0, terms TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS op_lines(proposal INTEGER NOT NULL REFERENCES op_proposals(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  description TEXT NOT NULL, qty REAL NOT NULL, unit TEXT NOT NULL DEFAULT 'un', price INTEGER NOT NULL, PRIMARY KEY(proposal, pos));
CREATE TABLE IF NOT EXISTS op_entries(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, party INTEGER REFERENCES op_parties(id) ON DELETE SET NULL,
  description TEXT NOT NULL, amount INTEGER NOT NULL, due TEXT NOT NULL, paid TEXT NOT NULL DEFAULT '', proposal INTEGER, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS op_employees(id INTEGER PRIMARY KEY, name TEXT NOT NULL, cpf TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '',
  salary INTEGER NOT NULL, dependents INTEGER NOT NULL DEFAULT 0, admitted TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS op_adjust(id INTEGER PRIMARY KEY, employee INTEGER NOT NULL REFERENCES op_employees(id) ON DELETE CASCADE,
  month TEXT NOT NULL, description TEXT NOT NULL, amount INTEGER NOT NULL, taxable INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS op_tables(year INTEGER PRIMARY KEY, json TEXT NOT NULL);
";

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn clean(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control() || *c == '\n').take(max).collect::<String>().trim().to_string()
}

// ---------------------------------------------------------------- documentos (CPF/CNPJ)

fn digits(s: &str) -> Vec<u32> {
    s.chars().filter_map(|c| c.to_digit(10)).collect()
}

pub fn valid_cpf(s: &str) -> bool {
    let d = digits(s);
    if d.len() != 11 || d.iter().all(|x| *x == d[0]) {
        return false;
    }
    let dv = |n: usize| {
        let sum: u32 = (0..n).map(|i| d[i] * (n as u32 + 1 - i as u32)).sum();
        let r = (sum * 10) % 11;
        if r == 10 { 0 } else { r }
    };
    dv(9) == d[9] && dv(10) == d[10]
}

pub fn valid_cnpj(s: &str) -> bool {
    let d = digits(s);
    if d.len() != 14 || d.iter().all(|x| *x == d[0]) {
        return false;
    }
    let dv = |n: usize| {
        let w: Vec<u32> = if n == 12 { vec![5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] } else { vec![6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] };
        let sum: u32 = (0..n).map(|i| d[i] * w[i]).sum();
        let r = sum % 11;
        if r < 2 { 0 } else { 11 - r }
    };
    dv(12) == d[12] && dv(13) == d[13]
}

/// Vazio, CPF ou CNPJ válido (dígitos verificadores conferidos).
pub(crate) fn check_doc(s: &str) -> Result<String, String> {
    let d: String = s.chars().filter(char::is_ascii_digit).collect();
    if d.is_empty() || (d.len() == 11 && valid_cpf(&d)) || (d.len() == 14 && valid_cnpj(&d)) {
        Ok(d)
    } else {
        Err("CPF ou CNPJ inválido (confira os dígitos).".into())
    }
}

// ---------------------------------------------------------------- folha: tabelas e cálculo

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Bracket {
    /// limite superior da faixa em centavos (a última faixa do IRRF usa i64::MAX)
    pub upto: i64,
    /// alíquota em centésimos de por cento (7,5% = 750)
    pub rate: i64,
    /// parcela a deduzir (IRRF), centavos
    #[serde(default)]
    pub deduct: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct PayTables {
    pub year: i32,
    pub inss: Vec<Bracket>,
    pub irrf: Vec<Bracket>,
    pub dependent: i64,
    pub simplified: i64,
    pub fgts_rate: i64,
    /// redução mensal da Lei 15.270/2025: até `red_full` zera o imposto (até `red_max`); até `red_end` reduz
    /// `red_a − red_b × rendimento` (red_a em centavos; red_b em milionésimos).
    pub red_full: i64,
    pub red_max: i64,
    pub red_end: i64,
    pub red_a: i64,
    pub red_b: i64,
    pub source: String,
}

/// Tabelas de 2026 (INSS: Portaria Interministerial MPS/MF nº 13/2026; IRRF: Lei 15.191/2025 com a redução da Lei 15.270/2025).
pub fn tables_2026() -> PayTables {
    let b = |upto, rate, deduct| Bracket { upto, rate, deduct };
    PayTables {
        year: 2026,
        inss: vec![b(162_100, 750, 0), b(290_284, 900, 0), b(435_427, 1200, 0), b(847_555, 1400, 0)],
        irrf: vec![b(242_880, 0, 0), b(282_665, 750, 18_216), b(375_105, 1500, 39_416), b(466_468, 2250, 67_549), b(i64::MAX, 2750, 90_873)],
        dependent: 18_959,
        simplified: 60_720,
        fgts_rate: 800,
        red_full: 500_000,
        red_max: 31_289,
        red_end: 735_000,
        red_a: 97_862,
        red_b: 133_145,
        source: "INSS: Portaria Interministerial MPS/MF nº 13/2026. IRRF: Lei 15.191/2025 e redução da Lei 15.270/2025. Confira com seu contador.".into(),
    }
}

fn pct(v: i64, rate_bp: i64) -> i64 {
    // arredonda ao centavo mais próximo
    (v as i128 * rate_bp as i128 + 5_000).div_euclid(10_000) as i64
}

/// INSS progressivo do empregado: cada alíquota só sobre a parte do salário na sua faixa; teto na última faixa.
pub fn inss(t: &PayTables, gross: i64) -> i64 {
    let mut prev = 0;
    let mut total = 0;
    for b in &t.inss {
        if gross <= prev {
            break;
        }
        total += pct(gross.min(b.upto) - prev, b.rate);
        prev = b.upto;
    }
    total
}

/// IRRF mensal. Base = rendimento − INSS − dependentes, ou rendimento − desconto simplificado (o que for menor);
/// depois aplica a redução da lei de 2025 sobre o rendimento tributável.
pub fn irrf(t: &PayTables, gross: i64, inss_value: i64, dependents: i64) -> (i64, i64) {
    let legal = gross - inss_value - dependents * t.dependent;
    let simple = gross - t.simplified;
    let base = legal.min(simple).max(0);
    let b = t.irrf.iter().find(|b| base <= b.upto).or(t.irrf.last());
    let tax = b.map(|b| (pct(base, b.rate) - b.deduct).max(0)).unwrap_or(0);
    let red = if gross <= t.red_full {
        t.red_max
    } else if gross <= t.red_end {
        (t.red_a - ((gross as i128 * t.red_b as i128 + 500_000) / 1_000_000) as i64).max(0)
    } else {
        0
    };
    (tax - red.min(tax), base)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Payslip {
    pub employee: i64,
    pub name: String,
    pub role: String,
    pub salary: i64,
    pub extras: Vec<(String, i64)>,
    pub gross: i64,
    pub inss: i64,
    pub irrf: i64,
    pub irrf_base: i64,
    pub discounts: Vec<(String, i64)>,
    pub net: i64,
    pub fgts: i64,
}

/// Holerite de um mês. `adjust`: (descrição, valor em centavos, tributável?) — positivo provento, negativo desconto.
pub fn payslip(t: &PayTables, id: i64, name: &str, role: &str, salary: i64, dependents: i64, adjust: &[(String, i64, bool)]) -> Payslip {
    let extras: Vec<(String, i64)> = adjust.iter().filter(|a| a.1 > 0).map(|a| (a.0.clone(), a.1)).collect();
    let discounts: Vec<(String, i64)> = adjust.iter().filter(|a| a.1 < 0).map(|a| (a.0.clone(), -a.1)).collect();
    let taxable = salary + adjust.iter().filter(|a| a.1 > 0 && a.2).map(|a| a.1).sum::<i64>();
    let gross = salary + extras.iter().map(|e| e.1).sum::<i64>();
    let i = inss(t, taxable);
    let (ir, base) = irrf(t, taxable, i, dependents);
    let net = gross - i - ir - discounts.iter().map(|d| d.1).sum::<i64>();
    Payslip { employee: id, name: name.into(), role: role.into(), salary, extras, gross, inss: i, irrf: ir, irrf_base: base, discounts, net, fgts: pct(taxable, t.fgts_rate) }
}

pub(crate) fn tables_for(c: &Connection, year: i32) -> rusqlite::Result<PayTables> {
    let row: Option<String> = c.query_row("SELECT json FROM op_tables WHERE year<=?1 ORDER BY year DESC LIMIT 1", [year], |r| r.get(0)).optional()?;
    Ok(row.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_else(tables_2026))
}

// ---------------------------------------------------------------- tipos

#[derive(Serialize, Deserialize, Default)]
pub struct Company {
    pub name: String,
    pub doc: String,
    pub email: String,
    pub phone: String,
    pub address: String,
}

/// Parceiro do cadastro único (decisão #149). `kind` acompanha os papéis: "cliente", "fornecedor" ou "contato".
/// Quem só manda `kind` (formato antigo) ganha o papel correspondente.
#[derive(Serialize, Deserialize)]
pub struct Party {
    pub id: i64,
    #[serde(default)]
    pub kind: String,
    pub name: String,
    pub doc: String,
    pub email: String,
    pub phone: String,
    pub address: String,
    pub notes: String,
    #[serde(default)]
    pub client: bool,
    #[serde(default)]
    pub supplier: bool,
}

#[derive(Serialize, Deserialize)]
pub struct Item {
    pub id: i64,
    pub kind: String,
    pub code: String,
    pub name: String,
    pub unit: String,
    pub price: i64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Line {
    pub description: String,
    pub qty: f64,
    pub unit: String,
    pub price: i64,
}

#[derive(Serialize, Deserialize)]
pub struct Proposal {
    pub id: i64,
    pub number: String,
    pub client: Option<i64>,
    pub title: String,
    pub status: String,
    pub created: i64,
    pub valid_days: i64,
    pub discount: i64,
    pub terms: String,
    pub notes: String,
    pub lines: Vec<Line>,
    #[serde(default)]
    pub total: i64,
}

#[derive(Serialize, Deserialize)]
pub struct Entry {
    pub id: i64,
    pub kind: String,
    pub party: Option<i64>,
    pub description: String,
    pub amount: i64,
    pub due: String,
    pub paid: String,
    pub proposal: Option<i64>,
}

#[derive(Serialize, Deserialize)]
pub struct Employee {
    pub id: i64,
    pub name: String,
    pub cpf: String,
    pub role: String,
    pub salary: i64,
    pub dependents: i64,
    pub admitted: String,
    pub active: bool,
}

pub fn line_total(l: &Line) -> i64 {
    (l.qty * l.price as f64).round() as i64
}

pub fn proposal_total(lines: &[Line], discount: i64) -> i64 {
    (lines.iter().map(line_total).sum::<i64>() - discount).max(0)
}

const STATUS: &[&str] = &["rascunho", "enviada", "aceita", "recusada"];

pub(crate) fn valid_date(s: &str) -> bool {
    chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").is_ok()
}

fn valid_month(s: &str) -> bool {
    chrono::NaiveDate::parse_from_str(&format!("{s}-01"), "%Y-%m-%d").is_ok()
}

// ---------------------------------------------------------------- comandos

#[tauri::command]
pub fn op_company_get(app: AppHandle) -> Result<Company, String> {
    with(&app, |c| {
        c.query_row("SELECT name, doc, email, phone, address FROM op_company WHERE id=1", [], |r| {
            Ok(Company { name: r.get(0)?, doc: r.get(1)?, email: r.get(2)?, phone: r.get(3)?, address: r.get(4)? })
        })
        .optional()
        .map(|o| o.unwrap_or_default())
    })
}

#[tauri::command]
pub fn op_company_set(app: AppHandle, company: Company) -> Result<Company, String> {
    let doc = check_doc(&company.doc)?;
    let co = Company { name: clean(&company.name, 120), doc, email: clean(&company.email, 120), phone: clean(&company.phone, 40), address: clean(&company.address, 300) };
    with(&app, |c| {
        c.execute(
            "INSERT INTO op_company(id,name,doc,email,phone,address) VALUES(1,?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET name=?1,doc=?2,email=?3,phone=?4,address=?5",
            params![co.name, co.doc, co.email, co.phone, co.address],
        )
    })?;
    Ok(co)
}

#[tauri::command]
pub fn op_parties(app: AppHandle) -> Result<Vec<Party>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT id,kind,name,doc,email,phone,address,notes,client,supplier FROM op_parties ORDER BY name COLLATE NOCASE")?;
        let r = s.query_map([], |r| {
            Ok(Party { id: r.get(0)?, kind: r.get(1)?, name: r.get(2)?, doc: r.get(3)?, email: r.get(4)?, phone: r.get(5)?, address: r.get(6)?, notes: r.get(7)?, client: r.get(8)?, supplier: r.get(9)? })
        })?;
        r.collect()
    })
}

/// Grava o parceiro (Vendas ou Contatos) e leva nome, documento, e-mail e telefone às contas do CRM ligadas (#149).
pub fn save_party(c: &Connection, party: &Party) -> Result<i64, String> {
    let (mut cliente, mut fornecedor) = (party.client, party.supplier);
    if !cliente && !fornecedor {
        match party.kind.as_str() {
            "cliente" => cliente = true,
            "fornecedor" => fornecedor = true,
            "" | "contato" => {}
            _ => return Err("Tipo inválido.".into()),
        }
    }
    let name = clean(&party.name, 120);
    if name.is_empty() {
        return Err("Informe o nome.".into());
    }
    let doc = check_doc(&party.doc)?;
    crate::parceiros::conferir_doc(c, &doc, (party.id > 0).then_some(party.id))?;
    let (email, phone, address, notes) = (clean(&party.email, 120), clean(&party.phone, 40), clean(&party.address, 300), clean(&party.notes, 2000));
    let tx = c.unchecked_transaction().map_err(es)?;
    let id = if party.id > 0 {
        let n = tx
            .execute(
                "UPDATE op_parties SET name=?2,doc=?3,email=?4,phone=?5,address=?6,notes=?7,client=?8,supplier=?9 WHERE id=?1",
                params![party.id, name, doc, email, phone, address, notes, cliente, fornecedor],
            )
            .map_err(es)?;
        if n != 1 {
            return Err("Cadastro não encontrado (talvez já tenha sido excluído).".into());
        }
        party.id
    } else {
        tx.execute(
            "INSERT INTO op_parties(kind,name,doc,email,phone,address,notes,ts,client,supplier) VALUES('contato',?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            params![name, doc, email, phone, address, notes, now_secs() as i64, cliente, fornecedor],
        )
        .map_err(es)?;
        tx.last_insert_rowid()
    };
    crate::parceiros::marcar(&tx, id, false, false).map_err(es)?; // só acerta o `kind`
    for conta in crate::parceiros::para_contas(&tx, id)? {
        crate::hub::resync_parent(&tx, "conta", conta)?;
    }
    tx.commit().map_err(es)?;
    Ok(id)
}

#[tauri::command]
pub fn op_party_save(app: AppHandle, party: Party) -> Result<i64, String> {
    with(&app, |c| Ok(save_party(c, &party)))?
}

#[tauri::command]
pub fn op_party_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| {
        Ok(crate::parceiros::pode_excluir(c, id).and_then(|_| c.execute("DELETE FROM op_parties WHERE id=?1", [id]).map(|_| ()).map_err(es)))
    })?
}

/// Contatos › Possíveis duplicados: junta `sai` em `fica` (decisão #149).
#[tauri::command]
pub fn op_party_merge(app: AppHandle, fica: i64, sai: i64) -> Result<(), String> {
    with(&app, |c| Ok(crate::parceiros::juntar(c, fica, sai)))?
}

#[tauri::command]
pub fn op_items(app: AppHandle) -> Result<Vec<Item>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT id,kind,code,name,unit,price FROM op_items ORDER BY name COLLATE NOCASE")?;
        let r = s.query_map([], |r| Ok(Item { id: r.get(0)?, kind: r.get(1)?, code: r.get(2)?, name: r.get(3)?, unit: r.get(4)?, price: r.get(5)? }))?;
        r.collect()
    })
}

#[tauri::command]
pub fn op_item_save(app: AppHandle, item: Item) -> Result<i64, String> {
    if item.kind != "produto" && item.kind != "servico" {
        return Err("Tipo inválido.".into());
    }
    let name = clean(&item.name, 160);
    if name.is_empty() || item.price < 0 {
        return Err("Informe o nome e um preço válido.".into());
    }
    let (code, unit) = (clean(&item.code, 40), clean(&item.unit, 12));
    with(&app, |c| {
        if item.id > 0 {
            c.execute("UPDATE op_items SET kind=?2,code=?3,name=?4,unit=?5,price=?6 WHERE id=?1", params![item.id, item.kind, code, name, unit, item.price])?;
            Ok(item.id)
        } else {
            c.execute("INSERT INTO op_items(kind,code,name,unit,price,ts) VALUES(?1,?2,?3,?4,?5,?6)", params![item.kind, code, name, unit, item.price, now_secs() as i64])?;
            Ok(c.last_insert_rowid())
        }
    })
}

#[tauri::command]
pub fn op_item_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM op_items WHERE id=?1", [id]).map(|_| ()))
}

fn read_lines(c: &Connection, id: i64) -> rusqlite::Result<Vec<Line>> {
    let mut s = c.prepare("SELECT description, qty, unit, price FROM op_lines WHERE proposal=?1 ORDER BY pos")?;
    let r = s.query_map([id], |r| Ok(Line { description: r.get(0)?, qty: r.get(1)?, unit: r.get(2)?, price: r.get(3)? }))?;
    r.collect()
}

#[tauri::command]
pub fn op_proposals(app: AppHandle) -> Result<Vec<Proposal>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT id,number,client,title,status,created,valid_days,discount,terms,notes FROM op_proposals ORDER BY created DESC, id DESC")?;
        let rows: Vec<Proposal> = s
            .query_map([], |r| {
                Ok(Proposal { id: r.get(0)?, number: r.get(1)?, client: r.get(2)?, title: r.get(3)?, status: r.get(4)?, created: r.get(5)?, valid_days: r.get(6)?, discount: r.get(7)?, terms: r.get(8)?, notes: r.get(9)?, lines: vec![], total: 0 })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let mut out = Vec::new();
        for mut p in rows {
            p.lines = read_lines(c, p.id)?;
            p.total = proposal_total(&p.lines, p.discount);
            out.push(p);
        }
        Ok(out)
    })
}

/// Próximo número no ano: "2026-001", "2026-002"…
pub fn next_number(c: &Connection, year: i32) -> rusqlite::Result<String> {
    let n: i64 = c.query_row("SELECT COUNT(*) FROM op_proposals WHERE number LIKE ?1", [format!("{year}-%")], |r| r.get(0))?;
    let mut k = n + 1;
    loop {
        let cand = format!("{year}-{k:03}");
        let exists: i64 = c.query_row("SELECT COUNT(*) FROM op_proposals WHERE number=?1", [&cand], |r| r.get(0))?;
        if exists == 0 {
            return Ok(cand);
        }
        k += 1;
    }
}

#[tauri::command]
pub fn op_proposal_save(app: AppHandle, proposal: Proposal) -> Result<i64, String> {
    let title = clean(&proposal.title, 160);
    if title.is_empty() {
        return Err("Dê um título à proposta.".into());
    }
    if !STATUS.contains(&proposal.status.as_str()) {
        return Err("Situação inválida.".into());
    }
    if proposal.lines.is_empty() || proposal.lines.len() > 200 {
        return Err("A proposta precisa de pelo menos um item.".into());
    }
    for l in &proposal.lines {
        if clean(&l.description, 400).is_empty() || !(l.qty > 0.0 && l.qty < 1e9) || l.price < 0 {
            return Err("Confira os itens: descrição, quantidade maior que zero e preço.".into());
        }
    }
    if proposal.discount < 0 || !(1..=365).contains(&proposal.valid_days) {
        return Err("Desconto ou validade inválidos.".into());
    }
    let (terms, notes) = (clean(&proposal.terms, 4000), clean(&proposal.notes, 4000));
    with(&app, |c| {
        let tx = c.unchecked_transaction()?;
        let id = if proposal.id > 0 {
            tx.execute(
                "UPDATE op_proposals SET client=?2,title=?3,status=?4,valid_days=?5,discount=?6,terms=?7,notes=?8 WHERE id=?1",
                params![proposal.id, proposal.client, title, proposal.status, proposal.valid_days, proposal.discount, terms, notes],
            )?;
            tx.execute("DELETE FROM op_lines WHERE proposal=?1", [proposal.id])?;
            proposal.id
        } else {
            let year = chrono::Local::now().format("%Y").to_string().parse().unwrap_or(2026);
            let number = next_number(&tx, year)?;
            tx.execute(
                "INSERT INTO op_proposals(number,client,title,status,created,valid_days,discount,terms,notes) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                params![number, proposal.client, title, proposal.status, now_secs() as i64, proposal.valid_days, proposal.discount, terms, notes],
            )?;
            tx.last_insert_rowid()
        };
        for (i, l) in proposal.lines.iter().enumerate() {
            tx.execute("INSERT INTO op_lines(proposal,pos,description,qty,unit,price) VALUES(?1,?2,?3,?4,?5,?6)", params![id, i as i64, clean(&l.description, 400), l.qty, clean(&l.unit, 12), l.price])?;
        }
        // recusada → oportunidade do Hub perdida (aceita é tratada em op_proposal_accept, com o total)
        if proposal.status == "recusada" {
            crate::hub::on_proposal_status(&tx, id, "recusada", None)?;
        }
        tx.commit()?;
        Ok(id)
    })
}

#[tauri::command]
pub fn op_proposal_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM op_proposals WHERE id=?1", [id]).map(|_| ()))
}

/// Proposta aceita: marca como aceita e lança a conta a receber (uma ou em parcelas mensais iguais).
#[tauri::command]
pub fn op_proposal_accept(app: AppHandle, id: i64, first_due: String, installments: i64) -> Result<(), String> {
    if !valid_date(&first_due) || !(1..=36).contains(&installments) {
        return Err("Vencimento ou número de parcelas inválido.".into());
    }
    with(&app, |c| {
        let (number, client, title, discount): (String, Option<i64>, String, i64) =
            c.query_row("SELECT number, client, title, discount FROM op_proposals WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
        let total = proposal_total(&read_lines(c, id)?, discount);
        let tx = c.unchecked_transaction()?;
        tx.execute("UPDATE op_proposals SET status='aceita' WHERE id=?1", [id])?;
        tx.execute("DELETE FROM op_entries WHERE proposal=?1 AND paid=''", [id])?;
        let base = total / installments;
        let first = chrono::NaiveDate::parse_from_str(&first_due, "%Y-%m-%d").unwrap_or_default();
        for k in 0..installments {
            let amount = if k == installments - 1 { total - base * (installments - 1) } else { base };
            let due = first.checked_add_months(chrono::Months::new(k as u32)).unwrap_or(first).format("%Y-%m-%d").to_string();
            let desc = if installments > 1 { format!("Proposta {number} — {title} ({}/{installments})", k + 1) } else { format!("Proposta {number} — {title}") };
            tx.execute(
                "INSERT INTO op_entries(kind,party,description,amount,due,proposal,ts) VALUES('receber',?1,?2,?3,?4,?5,?6)",
                params![client, desc, amount, due, id, now_secs() as i64],
            )?;
        }
        // oportunidade do Hub ligada a esta proposta vira "ganha" com o valor fechado
        crate::hub::on_proposal_status(&tx, id, "aceita", Some(total))?;
        tx.commit()
    })
}

#[tauri::command]
pub fn op_entries(app: AppHandle) -> Result<Vec<Entry>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT id,kind,party,description,amount,due,paid,proposal FROM op_entries ORDER BY due, id")?;
        let r = s.query_map([], |r| Ok(Entry { id: r.get(0)?, kind: r.get(1)?, party: r.get(2)?, description: r.get(3)?, amount: r.get(4)?, due: r.get(5)?, paid: r.get(6)?, proposal: r.get(7)? }))?;
        r.collect()
    })
}

#[tauri::command]
pub fn op_entry_save(app: AppHandle, entry: Entry) -> Result<i64, String> {
    if entry.kind != "receber" && entry.kind != "pagar" {
        return Err("Tipo inválido.".into());
    }
    let d = clean(&entry.description, 200);
    if d.is_empty() || entry.amount <= 0 || !valid_date(&entry.due) || (!entry.paid.is_empty() && !valid_date(&entry.paid)) {
        return Err("Confira descrição, valor (maior que zero) e datas.".into());
    }
    with(&app, |c| {
        if entry.id > 0 {
            c.execute("UPDATE op_entries SET kind=?2,party=?3,description=?4,amount=?5,due=?6,paid=?7 WHERE id=?1", params![entry.id, entry.kind, entry.party, d, entry.amount, entry.due, entry.paid])?;
            Ok(entry.id)
        } else {
            c.execute("INSERT INTO op_entries(kind,party,description,amount,due,paid,ts) VALUES(?1,?2,?3,?4,?5,?6,?7)", params![entry.kind, entry.party, d, entry.amount, entry.due, entry.paid, now_secs() as i64])?;
            Ok(c.last_insert_rowid())
        }
    })
}

#[tauri::command]
pub fn op_entry_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM op_entries WHERE id=?1", [id]).map(|_| ()))
}

#[tauri::command]
pub fn op_employees(app: AppHandle) -> Result<Vec<Employee>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT id,name,cpf,role,salary,dependents,admitted,active FROM op_employees ORDER BY active DESC, name COLLATE NOCASE")?;
        let r = s.query_map([], |r| Ok(Employee { id: r.get(0)?, name: r.get(1)?, cpf: r.get(2)?, role: r.get(3)?, salary: r.get(4)?, dependents: r.get(5)?, admitted: r.get(6)?, active: r.get::<_, i64>(7)? == 1 }))?;
        r.collect()
    })
}

#[tauri::command]
pub fn op_employee_save(app: AppHandle, employee: Employee) -> Result<i64, String> {
    let e = employee;
    let name = clean(&e.name, 120);
    let cpf: String = e.cpf.chars().filter(char::is_ascii_digit).collect();
    if name.is_empty() || e.salary <= 0 || !(0..=20).contains(&e.dependents) {
        return Err("Informe nome, salário e dependentes (0 a 20).".into());
    }
    if !cpf.is_empty() && !valid_cpf(&cpf) {
        return Err("CPF inválido.".into());
    }
    if !e.admitted.is_empty() && !valid_date(&e.admitted) {
        return Err("Data de admissão inválida.".into());
    }
    let role = clean(&e.role, 80);
    with(&app, |c| {
        if e.id > 0 {
            c.execute("UPDATE op_employees SET name=?2,cpf=?3,role=?4,salary=?5,dependents=?6,admitted=?7,active=?8 WHERE id=?1", params![e.id, name, cpf, role, e.salary, e.dependents, e.admitted, e.active as i64])?;
            Ok(e.id)
        } else {
            c.execute("INSERT INTO op_employees(name,cpf,role,salary,dependents,admitted,active) VALUES(?1,?2,?3,?4,?5,?6,?7)", params![name, cpf, role, e.salary, e.dependents, e.admitted, e.active as i64])?;
            Ok(c.last_insert_rowid())
        }
    })
}

#[tauri::command]
pub fn op_employee_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM op_employees WHERE id=?1", [id]).map(|_| ()))
}

#[derive(Serialize, Deserialize)]
pub struct Adjust {
    pub id: i64,
    pub employee: i64,
    pub month: String,
    pub description: String,
    pub amount: i64,
    pub taxable: bool,
}

#[tauri::command]
pub fn op_adjust_save(app: AppHandle, adjust: Adjust) -> Result<i64, String> {
    let a = adjust;
    let d = clean(&a.description, 120);
    if d.is_empty() || a.amount == 0 || !valid_month(&a.month) {
        return Err("Informe descrição, valor (positivo = provento, negativo = desconto) e mês.".into());
    }
    with(&app, |c| {
        c.execute("INSERT INTO op_adjust(employee,month,description,amount,taxable) VALUES(?1,?2,?3,?4,?5)", params![a.employee, a.month, d, a.amount, a.taxable as i64])?;
        Ok(c.last_insert_rowid())
    })
}

#[tauri::command]
pub fn op_adjust_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM op_adjust WHERE id=?1", [id]).map(|_| ()))
}

#[derive(Serialize)]
pub struct Payroll {
    pub month: String,
    pub year: i32,
    pub source: String,
    pub slips: Vec<Payslip>,
    pub adjust: Vec<Adjust>,
    pub total_gross: i64,
    pub total_net: i64,
    pub total_inss: i64,
    pub total_irrf: i64,
    pub total_fgts: i64,
}

/// Folha do mês ("2026-05") com os funcionários ativos.
#[tauri::command]
pub fn op_payroll(app: AppHandle, month: String) -> Result<Payroll, String> {
    if !valid_month(&month) {
        return Err("Mês inválido.".into());
    }
    let year: i32 = month[..4].parse().map_err(es)?;
    with(&app, |c| {
        let t = tables_for(c, year)?;
        let mut s = c.prepare("SELECT id,month,description,amount,taxable,employee FROM op_adjust WHERE month=?1 ORDER BY id")?;
        let adjust: Vec<Adjust> = s
            .query_map([&month], |r| Ok(Adjust { id: r.get(0)?, month: r.get(1)?, description: r.get(2)?, amount: r.get(3)?, taxable: r.get::<_, i64>(4)? == 1, employee: r.get(5)? }))?
            .collect::<rusqlite::Result<_>>()?;
        let mut e = c.prepare("SELECT id,name,role,salary,dependents FROM op_employees WHERE active=1 ORDER BY name COLLATE NOCASE")?;
        let emps: Vec<(i64, String, String, i64, i64)> = e.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?.collect::<rusqlite::Result<_>>()?;
        let slips: Vec<Payslip> = emps
            .iter()
            .map(|(id, name, role, sal, deps)| {
                let adj: Vec<(String, i64, bool)> = adjust.iter().filter(|a| a.employee == *id).map(|a| (a.description.clone(), a.amount, a.taxable)).collect();
                payslip(&t, *id, name, role, *sal, *deps, &adj)
            })
            .collect();
        let sum = |f: fn(&Payslip) -> i64| slips.iter().map(f).sum::<i64>();
        Ok(Payroll {
            total_gross: sum(|p| p.gross),
            total_net: sum(|p| p.net),
            total_inss: sum(|p| p.inss),
            total_irrf: sum(|p| p.irrf),
            total_fgts: sum(|p| p.fgts),
            month: month.clone(),
            year: t.year,
            source: t.source.clone(),
            slips,
            adjust,
        })
    })
}

#[tauri::command]
pub fn op_tables_get(app: AppHandle, year: i32) -> Result<PayTables, String> {
    with(&app, |c| tables_for(c, year))
}

/// Salva a tabela de um ano (editada pelo usuário/contador).
#[tauri::command]
pub fn op_tables_set(app: AppHandle, tables: PayTables) -> Result<(), String> {
    let t = tables;
    let ok_b = |v: &[Bracket]| !v.is_empty() && v.windows(2).all(|w| w[0].upto < w[1].upto) && v.iter().all(|b| (0..=10_000).contains(&b.rate) && b.deduct >= 0);
    if !(2000..=2100).contains(&t.year) || !ok_b(&t.inss) || !ok_b(&t.irrf) || t.dependent < 0 || t.simplified < 0 || !(0..=10_000).contains(&t.fgts_rate) {
        return Err("Tabela inválida: faixas em ordem crescente e alíquotas entre 0% e 100%.".into());
    }
    let json = serde_json::to_string(&t).map_err(es)?;
    with(&app, |c| c.execute("INSERT OR REPLACE INTO op_tables(year,json) VALUES(?1,?2)", params![t.year, json]).map(|_| ()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn documentos() {
        assert!(valid_cpf("529.982.247-25"));
        assert!(!valid_cpf("529.982.247-24") && !valid_cpf("111.111.111-11"));
        assert!(valid_cnpj("11.222.333/0001-81"));
        assert!(!valid_cnpj("11.222.333/0001-80"));
        assert_eq!(check_doc("").unwrap(), "");
        assert!(check_doc("123").is_err());
    }

    #[test]
    fn inss_progressivo_2026() {
        let t = tables_2026();
        assert_eq!(inss(&t, 162_100), 12_158); // 1.621,00 × 7,5% = 121,575 → 121,58
        // 3.000,00: 121,58 + (2.902,84−1.621,00)×9% 115,37 + (3.000−2.902,84)×12% 11,66
        assert_eq!(inss(&t, 300_000), 12_158 + 11_537 + 1_166);
        // teto: acima de 8.475,55 o desconto não cresce
        assert_eq!(inss(&t, 2_000_000), inss(&t, 847_555));
        assert!((98_800..=98_820).contains(&inss(&t, 847_555)), "{}", inss(&t, 847_555));
    }

    #[test]
    fn irrf_com_reducao_2026() {
        let t = tables_2026();
        // até 5 mil: zero
        let i = inss(&t, 500_000);
        assert_eq!(irrf(&t, 500_000, i, 0).0, 0);
        // acima de 7.350: sem redução, tabela cheia (27,5% − 908,73)
        let g = 1_000_000;
        let i = inss(&t, g);
        let (tax, base) = irrf(&t, g, i, 0);
        assert_eq!(base, g - i);
        assert_eq!(tax, pct(base, 2750) - 90_873);
        // 5.900: redução = 978,62 − 0,133145 × 5.900 = 193,06
        let g = 590_000;
        let i = inss(&t, g);
        let (tax, base) = irrf(&t, g, i, 0);
        let cheio = pct(base, 2750) - 90_873;
        assert_eq!(cheio - tax, 19_306);
        // dependentes reduzem a base
        assert!(irrf(&t, g, i, 2).0 < tax);
    }

    #[test]
    fn holerite_e_propostas() {
        let t = tables_2026();
        let p = payslip(&t, 1, "Ana", "Analista", 450_000, 0, &[("Hora extra".into(), 30_000, true), ("Vale-transporte".into(), -27_000, false)]);
        assert_eq!(p.gross, 480_000);
        assert_eq!(p.irrf, 0, "até 5 mil zera");
        assert_eq!(p.net, 480_000 - p.inss - 27_000);
        assert_eq!(p.fgts, 38_400);
        let lines = vec![Line { description: "Consultoria".into(), qty: 10.0, unit: "h".into(), price: 25_000 }, Line { description: "Licença".into(), qty: 1.5, unit: "un".into(), price: 10_001 }];
        assert_eq!(proposal_total(&lines, 5_000), 250_000 + 15_002 - 5_000);
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        assert_eq!(next_number(&c, 2026).unwrap(), "2026-001");
        c.execute("INSERT INTO op_proposals(number,title,created) VALUES('2026-001','x',1)", []).unwrap();
        assert_eq!(next_number(&c, 2026).unwrap(), "2026-002");
        assert_eq!(tables_for(&c, 2026).unwrap(), tables_2026());
    }
}
