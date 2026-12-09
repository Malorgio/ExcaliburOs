//! Faturamento do Camelot (decisão #146): faturas de cobrança **sem valor fiscal** (não substituem NF-e/NFS-e; nada é
//! enviado à prefeitura nem à Sefaz). Rascunho → emitida (→ cancelada). Emitir lança as parcelas em A receber e, se
//! pedido, dá baixa dos produtos no Estoque; cancelar tira as parcelas em aberto e estorna o estoque.
//! Uma fatura pode nascer de uma proposta aceita: ao emitir, as parcelas da proposta ainda em aberto no Financeiro são
//! trocadas pelas da fatura (nunca as duas ao mesmo tempo). Valores em centavos.

use crate::db::with;
use crate::estoque::{arred, parcelas, saldo_de};
use crate::operador::valid_date;
use crate::state::now_secs;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS op_invoices(id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, client INTEGER REFERENCES op_parties(id) ON DELETE SET NULL,
  proposal INTEGER REFERENCES op_proposals(id) ON DELETE SET NULL, status TEXT NOT NULL DEFAULT 'rascunho', created INTEGER NOT NULL,
  issued TEXT NOT NULL DEFAULT '', discount INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', stock INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS op_invoice_lines(invoice INTEGER NOT NULL REFERENCES op_invoices(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  item INTEGER REFERENCES op_items(id) ON DELETE SET NULL, description TEXT NOT NULL, qty REAL NOT NULL, unit TEXT NOT NULL DEFAULT 'un',
  price INTEGER NOT NULL, PRIMARY KEY(invoice, pos));
CREATE TABLE IF NOT EXISTS op_invoice_entries(entry INTEGER PRIMARY KEY REFERENCES op_entries(id) ON DELETE CASCADE,
  invoice INTEGER NOT NULL REFERENCES op_invoices(id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS op_invoice_entries_inv ON op_invoice_entries(invoice);
";

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn clean(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control() || *c == '\n').take(max).collect::<String>().trim().to_string()
}

fn fmt_qtd(q: f64) -> String {
    format!("{}", arred(q)).replace('.', ",")
}

// ---------------------------------------------------------------- tipos

#[derive(Serialize, Deserialize, Clone)]
pub struct LinhaFatura {
    #[serde(default)]
    pub item: Option<i64>,
    pub description: String,
    pub qty: f64,
    pub unit: String,
    pub price: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Parcela {
    pub id: i64,
    pub amount: i64,
    pub due: String,
    pub paid: String,
}

#[derive(Serialize, Deserialize)]
pub struct Fatura {
    pub id: i64,
    #[serde(default)]
    pub number: String,
    pub client: Option<i64>,
    #[serde(default)]
    pub proposal: Option<i64>,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub created: i64,
    #[serde(default)]
    pub issued: String,
    #[serde(default)]
    pub discount: i64,
    #[serde(default)]
    pub notes: String,
    pub lines: Vec<LinhaFatura>,
    #[serde(default)]
    pub total: i64,
    /// parcelas lançadas em A receber (só depois de emitida)
    #[serde(default)]
    pub parcelas: Vec<Parcela>,
    /// a emissão deu baixa no estoque
    #[serde(default)]
    pub stock: bool,
}

pub fn line_total(l: &LinhaFatura) -> i64 {
    (l.qty * l.price as f64).round() as i64
}

pub fn total(lines: &[LinhaFatura], discount: i64) -> i64 {
    (lines.iter().map(line_total).sum::<i64>() - discount).max(0)
}

// ---------------------------------------------------------------- leitura

fn ler_linhas(c: &Connection, id: i64) -> rusqlite::Result<Vec<LinhaFatura>> {
    let mut s = c.prepare("SELECT item, description, qty, unit, price FROM op_invoice_lines WHERE invoice=?1 ORDER BY pos")?;
    let r = s.query_map([id], |r| Ok(LinhaFatura { item: r.get(0)?, description: r.get(1)?, qty: r.get(2)?, unit: r.get(3)?, price: r.get(4)? }))?;
    r.collect()
}

fn ler_parcelas(c: &Connection, id: i64) -> rusqlite::Result<Vec<Parcela>> {
    let mut s = c.prepare("SELECT e.id, e.amount, e.due, e.paid FROM op_invoice_entries l JOIN op_entries e ON e.id = l.entry WHERE l.invoice=?1 ORDER BY e.due, e.id")?;
    let r = s.query_map([id], |r| Ok(Parcela { id: r.get(0)?, amount: r.get(1)?, due: r.get(2)?, paid: r.get(3)? }))?;
    r.collect()
}

pub fn faturas(c: &Connection) -> rusqlite::Result<Vec<Fatura>> {
    let mut s = c.prepare("SELECT id, number, client, proposal, status, created, issued, discount, notes, stock FROM op_invoices ORDER BY created DESC, id DESC")?;
    let rows: Vec<Fatura> = s
        .query_map([], |r| {
            Ok(Fatura {
                id: r.get(0)?,
                number: r.get(1)?,
                client: r.get(2)?,
                proposal: r.get(3)?,
                status: r.get(4)?,
                created: r.get(5)?,
                issued: r.get(6)?,
                discount: r.get(7)?,
                notes: r.get(8)?,
                stock: r.get::<_, i64>(9)? == 1,
                lines: vec![],
                total: 0,
                parcelas: vec![],
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let mut out = Vec::with_capacity(rows.len());
    for mut f in rows {
        f.lines = ler_linhas(c, f.id)?;
        f.total = total(&f.lines, f.discount);
        f.parcelas = ler_parcelas(c, f.id)?;
        out.push(f);
    }
    Ok(out)
}

/// Próximo número no ano: "F2026-001", "F2026-002"…
pub fn proximo_numero(c: &Connection, ano: i32) -> rusqlite::Result<String> {
    let n: i64 = c.query_row("SELECT COUNT(*) FROM op_invoices WHERE number LIKE ?1", [format!("F{ano}-%")], |r| r.get(0))?;
    let mut k = n + 1;
    loop {
        let cand = format!("F{ano}-{k:03}");
        let existe: i64 = c.query_row("SELECT COUNT(*) FROM op_invoices WHERE number=?1", [&cand], |r| r.get(0))?;
        if existe == 0 {
            return Ok(cand);
        }
        k += 1;
    }
}

fn situacao(c: &Connection, id: i64) -> Result<String, String> {
    c.query_row("SELECT status FROM op_invoices WHERE id=?1", [id], |r| r.get(0)).optional().map_err(es)?.ok_or_else(|| "Fatura não encontrada.".to_string())
}

fn validar_linhas(lines: &[LinhaFatura], discount: i64) -> Result<(), String> {
    if lines.is_empty() || lines.len() > 200 {
        return Err("A fatura precisa de pelo menos um item.".into());
    }
    for l in lines {
        if clean(&l.description, 400).is_empty() || !(l.qty > 0.0 && l.qty < 1e9) || l.price < 0 {
            return Err("Confira os itens: descrição, quantidade maior que zero e preço.".into());
        }
    }
    if discount < 0 {
        return Err("Desconto inválido.".into());
    }
    Ok(())
}

fn gravar_linhas(c: &Connection, id: i64, lines: &[LinhaFatura]) -> Result<(), String> {
    c.execute("DELETE FROM op_invoice_lines WHERE invoice=?1", [id]).map_err(es)?;
    for (i, l) in lines.iter().enumerate() {
        c.execute(
            "INSERT INTO op_invoice_lines(invoice, pos, item, description, qty, unit, price) VALUES(?1,?2,?3,?4,?5,?6,?7)",
            params![id, i as i64, l.item, clean(&l.description, 400), arred(l.qty), clean(&l.unit, 12), l.price],
        )
        .map_err(es)?;
    }
    Ok(())
}

// ---------------------------------------------------------------- escrita

/// Cria ou altera um rascunho. Fatura emitida ou cancelada não muda.
pub fn salvar_fatura(c: &Connection, f: &Fatura, ano: i32) -> Result<i64, String> {
    validar_linhas(&f.lines, f.discount)?;
    let notes = clean(&f.notes, 4000);
    let tx = c.unchecked_transaction().map_err(es)?;
    let id = if f.id > 0 {
        if situacao(&tx, f.id)? != "rascunho" {
            return Err("Fatura emitida não muda. Para corrigir, cancele e emita outra.".into());
        }
        tx.execute("UPDATE op_invoices SET client=?2, discount=?3, notes=?4 WHERE id=?1", params![f.id, f.client, f.discount, notes]).map_err(es)?;
        f.id
    } else {
        let number = proximo_numero(&tx, ano).map_err(es)?;
        tx.execute(
            "INSERT INTO op_invoices(number, client, proposal, status, created, discount, notes) VALUES(?1,?2,?3,'rascunho',?4,?5,?6)",
            params![number, f.client, f.proposal, now_secs() as i64, f.discount, notes],
        )
        .map_err(es)?;
        tx.last_insert_rowid()
    };
    gravar_linhas(&tx, id, &f.lines)?;
    tx.commit().map_err(es)?;
    Ok(id)
}

/// Rascunho a partir de uma proposta aceita: cliente, itens e desconto. Itens com o nome de um produto do catálogo
/// já vêm ligados a ele (para a baixa no estoque).
pub fn de_proposta(c: &Connection, proposal: i64, ano: i32) -> Result<i64, String> {
    let (number, client, title, status, discount): (String, Option<i64>, String, String, i64) = c
        .query_row("SELECT number, client, title, status, discount FROM op_proposals WHERE id=?1", [proposal], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
        .optional()
        .map_err(es)?
        .ok_or("Proposta não encontrada.")?;
    if status != "aceita" {
        return Err("Só proposta aceita vira fatura.".into());
    }
    let ja: Option<String> = c.query_row("SELECT number FROM op_invoices WHERE proposal=?1 AND status<>'cancelada' LIMIT 1", [proposal], |r| r.get(0)).optional().map_err(es)?;
    if let Some(n) = ja {
        return Err(format!("A proposta {number} já tem a fatura {n}."));
    }
    let linhas: Vec<(String, f64, String, i64)> = {
        let mut s = c.prepare("SELECT description, qty, unit, price FROM op_lines WHERE proposal=?1 ORDER BY pos").map_err(es)?;
        let r = s.query_map([proposal], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).map_err(es)?;
        r.collect::<rusqlite::Result<_>>().map_err(es)?
    };
    let mut lines = Vec::with_capacity(linhas.len());
    for (description, qty, unit, price) in linhas {
        let item: Option<i64> = c.query_row("SELECT id FROM op_items WHERE name=?1 COLLATE NOCASE ORDER BY kind='produto' DESC LIMIT 1", [&description], |r| r.get(0)).optional().map_err(es)?;
        lines.push(LinhaFatura { item, description, qty, unit, price });
    }
    let f = Fatura {
        id: 0,
        number: String::new(),
        client,
        proposal: Some(proposal),
        status: "rascunho".into(),
        created: 0,
        issued: String::new(),
        discount,
        notes: format!("Proposta {number} — {title}"),
        lines,
        total: 0,
        parcelas: vec![],
        stock: false,
    };
    salvar_fatura(c, &f, ano)
}

/// Emite: lança as parcelas em A receber (trocando as da proposta de origem, se houver) e, com `stock`, dá baixa
/// dos produtos. Tudo ou nada: falta de saldo ou parcela da proposta já recebida recusam antes de gravar.
pub fn emitir_fatura(c: &Connection, id: i64, issued: &str, first_due: &str, installments: i64, stock: bool) -> Result<(), String> {
    if !valid_date(issued) || !valid_date(first_due) || !(1..=36).contains(&installments) {
        return Err("Data de emissão, vencimento ou número de parcelas inválido.".into());
    }
    if situacao(c, id)? != "rascunho" {
        return Err("Esta fatura já foi emitida ou cancelada.".into());
    }
    let (number, client, proposal, discount): (String, Option<i64>, Option<i64>, i64) =
        c.query_row("SELECT number, client, proposal, discount FROM op_invoices WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).map_err(es)?;
    let lines = ler_linhas(c, id).map_err(es)?;
    let valor = total(&lines, discount);
    if valor <= 0 {
        return Err("A fatura está sem valor.".into());
    }
    if let Some(p) = proposal {
        let pagas: i64 = c.query_row("SELECT COUNT(*) FROM op_entries WHERE proposal=?1 AND paid<>''", [p], |r| r.get(0)).map_err(es)?;
        if pagas > 0 {
            return Err("A proposta de origem já tem parcela recebida no Financeiro. Ajuste os lançamentos dela antes de faturar, ou faça a fatura sem a proposta.".into());
        }
    }
    // baixa: soma por produto e confere o saldo antes de gravar qualquer coisa
    let mut baixa: BTreeMap<i64, (String, f64)> = BTreeMap::new();
    if stock {
        for l in &lines {
            let Some(item) = l.item else { continue };
            let produto: Option<String> = c.query_row("SELECT name FROM op_items WHERE id=?1 AND kind='produto'", [item], |r| r.get(0)).optional().map_err(es)?;
            if let Some(nome) = produto {
                let e = baixa.entry(item).or_insert((nome, 0.0));
                e.1 = arred(e.1 + l.qty);
            }
        }
        for (item, (nome, qtd)) in &baixa {
            let saldo = saldo_de(c, *item).map_err(es)?;
            if saldo + 1e-9 < *qtd {
                return Err(format!("Saldo insuficiente de {nome}: há {} no estoque e a fatura pede {}.", fmt_qtd(saldo), fmt_qtd(*qtd)));
            }
        }
    }
    let nome: String = match client {
        Some(p) => c.query_row("SELECT name FROM op_parties WHERE id=?1", [p], |r| r.get(0)).optional().map_err(es)?.unwrap_or_default(),
        None => String::new(),
    };
    let primeiro = chrono::NaiveDate::parse_from_str(first_due, "%Y-%m-%d").map_err(es)?;
    let agora = now_secs() as i64;
    let tx = c.unchecked_transaction().map_err(es)?;
    tx.execute("UPDATE op_invoices SET status='emitida', issued=?2, stock=?3 WHERE id=?1", params![id, issued, stock as i64]).map_err(es)?;
    if let Some(p) = proposal {
        tx.execute("DELETE FROM op_entries WHERE proposal=?1 AND paid=''", [p]).map_err(es)?;
    }
    let base = if nome.is_empty() { format!("Fatura {number}") } else { format!("Fatura {number} — {nome}") };
    for (k, (v, venc)) in parcelas(valor, installments, primeiro).into_iter().enumerate() {
        let desc = if installments > 1 { format!("{base} ({}/{installments})", k + 1) } else { base.clone() };
        tx.execute("INSERT INTO op_entries(kind, party, description, amount, due, ts) VALUES('receber',?1,?2,?3,?4,?5)", params![client, desc, v, venc, agora]).map_err(es)?;
        tx.execute("INSERT INTO op_invoice_entries(entry, invoice) VALUES(?1,?2)", params![tx.last_insert_rowid(), id]).map_err(es)?;
    }
    for (item, (_, qtd)) in &baixa {
        tx.execute(
            "INSERT INTO op_stock_moves(item, kind, qty, date, note, invoice, ts) VALUES(?1,'saida',?2,?3,?4,?5,?6)",
            params![item, -qtd, issued, format!("Fatura {number}"), id, agora],
        )
        .map_err(es)?;
    }
    tx.commit().map_err(es)
}

/// Cancela uma fatura emitida: tira as parcelas (nenhuma pode estar recebida) e estorna a baixa do estoque.
pub fn cancelar_fatura(c: &Connection, id: i64, date: &str) -> Result<(), String> {
    if !valid_date(date) {
        return Err("Data inválida.".into());
    }
    match situacao(c, id)?.as_str() {
        "emitida" => {}
        "rascunho" => return Err("Rascunho não se cancela: exclua.".into()),
        _ => return Err("Esta fatura já está cancelada.".into()),
    }
    if ler_parcelas(c, id).map_err(es)?.iter().any(|p| !p.paid.is_empty()) {
        return Err("A fatura tem parcela recebida. Desmarque o recebimento no Financeiro antes de cancelar.".into());
    }
    let number: String = c.query_row("SELECT number FROM op_invoices WHERE id=?1", [id], |r| r.get(0)).map_err(es)?;
    let saidas: Vec<(i64, f64)> = {
        let mut s = c.prepare("SELECT item, qty FROM op_stock_moves WHERE invoice=?1 AND kind='saida'").map_err(es)?;
        let r = s.query_map([id], |r| Ok((r.get(0)?, r.get(1)?))).map_err(es)?;
        r.collect::<rusqlite::Result<_>>().map_err(es)?
    };
    let agora = now_secs() as i64;
    let tx = c.unchecked_transaction().map_err(es)?;
    tx.execute("DELETE FROM op_entries WHERE id IN (SELECT entry FROM op_invoice_entries WHERE invoice=?1)", [id]).map_err(es)?;
    for (item, qtd) in saidas {
        tx.execute(
            "INSERT INTO op_stock_moves(item, kind, qty, date, note, invoice, ts) VALUES(?1,'estorno',?2,?3,?4,?5,?6)",
            params![item, arred(-qtd), date, format!("Cancelamento da fatura {number}"), id, agora],
        )
        .map_err(es)?;
    }
    tx.execute("UPDATE op_invoices SET status='cancelada' WHERE id=?1", [id]).map_err(es)?;
    tx.commit().map_err(es)
}

pub fn excluir_fatura(c: &Connection, id: i64) -> Result<(), String> {
    if situacao(c, id)? != "rascunho" {
        return Err("Só rascunho se exclui. Fatura emitida se cancela, e fica no histórico.".into());
    }
    c.execute("DELETE FROM op_invoices WHERE id=?1", [id]).map(|_| ()).map_err(es)
}

// ---------------------------------------------------------------- comandos

fn ano() -> i32 {
    chrono::Local::now().format("%Y").to_string().parse().unwrap_or(2026)
}

#[tauri::command]
pub fn op_invoices(app: AppHandle) -> Result<Vec<Fatura>, String> {
    with(&app, faturas)
}

#[tauri::command]
pub fn op_invoice_save(app: AppHandle, invoice: Fatura) -> Result<i64, String> {
    let a = ano();
    with(&app, |c| Ok(salvar_fatura(c, &invoice, a)))?
}

#[tauri::command]
pub fn op_invoice_from_proposal(app: AppHandle, proposal: i64) -> Result<i64, String> {
    let a = ano();
    with(&app, |c| Ok(de_proposta(c, proposal, a)))?
}

#[tauri::command]
pub fn op_invoice_issue(app: AppHandle, id: i64, issued: String, first_due: String, installments: i64, stock: bool) -> Result<(), String> {
    with(&app, |c| Ok(emitir_fatura(c, id, &issued, &first_due, installments, stock)))?
}

#[tauri::command]
pub fn op_invoice_cancel(app: AppHandle, id: i64, date: String) -> Result<(), String> {
    with(&app, |c| Ok(cancelar_fatura(c, id, &date)))?
}

#[tauri::command]
pub fn op_invoice_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| Ok(excluir_fatura(c, id)))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::estoque::{mover, Movimento};

    fn banco() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        c.execute_batch(crate::operador::SCHEMA).unwrap();
        c.execute_batch(crate::estoque::SCHEMA).unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute("INSERT INTO op_items(id,kind,name,unit,price,ts) VALUES(1,'produto','Lâmpada LED','un',1500,0),(2,'servico','Instalação','h',9000,0)", []).unwrap();
        c.execute("INSERT INTO op_parties(id,kind,name,ts) VALUES(5,'cliente','Távola Ltda',0)", []).unwrap();
        let m = Movimento { id: 0, item: 1, name: String::new(), kind: "entrada".into(), qty: 10.0, cost: Some(800), date: "2026-12-01".into(), note: String::new(), purchase: None, invoice: None, sale: None };
        mover(&c, &m).unwrap();
        c
    }

    /// proposta aceita com 2 parcelas em aberto (como op_proposal_accept deixa)
    fn proposta(c: &Connection) -> i64 {
        c.execute("INSERT INTO op_proposals(id,number,client,title,status,created,discount) VALUES(9,'2026-004',5,'Iluminação','aceita',0,1000)", []).unwrap();
        c.execute("INSERT INTO op_lines(proposal,pos,description,qty,unit,price) VALUES(9,0,'lâmpada led',4,'un',1500),(9,1,'Instalação',2,'h',9000),(9,2,'Visita técnica',1,'un',5000)", []).unwrap();
        c.execute("INSERT INTO op_entries(kind,party,description,amount,due,proposal,ts) VALUES('receber',5,'Proposta 2026-004 (1/2)',14500,'2027-01-10',9,0),('receber',5,'Proposta 2026-004 (2/2)',14500,'2027-02-10',9,0)", []).unwrap();
        9
    }

    #[test]
    fn fatura_da_proposta_troca_as_parcelas_e_baixa_o_estoque() {
        let c = banco();
        let p = proposta(&c);
        let id = de_proposta(&c, p, 2026).unwrap();
        let lista = faturas(&c).unwrap();
        let f = &lista[0];
        assert_eq!(f.number, "F2026-001");
        assert_eq!((f.client, f.proposal, f.status.as_str()), (Some(5), Some(9), "rascunho"));
        assert_eq!(f.lines[0].item, Some(1), "nome igual ao do catálogo, sem diferenciar maiúsculas");
        assert_eq!(f.lines[2].item, None);
        assert_eq!(f.total, 6000 + 18_000 + 5000 - 1000);
        assert!(de_proposta(&c, p, 2026).unwrap_err().contains("já tem a fatura F2026-001"));

        emitir_fatura(&c, id, "2026-12-08", "2027-01-08", 3, true).unwrap();
        let receber: Vec<(i64, Option<i64>)> = c.prepare("SELECT amount, proposal FROM op_entries WHERE kind='receber' ORDER BY due").unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().collect::<rusqlite::Result<_>>().unwrap();
        assert_eq!(receber, vec![(9333, None), (9333, None), (9334, None)], "as parcelas da proposta saem; ficam as da fatura");
        let lista = faturas(&c).unwrap();
        let f = &lista[0];
        assert_eq!((f.status.as_str(), f.parcelas.len(), f.stock, f.issued.as_str()), ("emitida", 3, true, "2026-12-08"));
        assert_eq!(saldo_de(&c, 1).unwrap(), 6.0, "4 lâmpadas baixadas; serviço não mexe no estoque");
        assert!(salvar_fatura(&c, &rascunho(id), 2026).unwrap_err().contains("não muda"));
        assert!(excluir_fatura(&c, id).is_err());
        assert!(emitir_fatura(&c, id, "2026-12-08", "2027-01-08", 1, true).is_err());

        cancelar_fatura(&c, id, "2026-12-09").unwrap();
        assert_eq!(saldo_de(&c, 1).unwrap(), 10.0, "estorno devolve ao estoque");
        let n: i64 = c.query_row("SELECT COUNT(*) FROM op_entries", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
        assert_eq!(faturas(&c).unwrap()[0].status, "cancelada");
        assert!(cancelar_fatura(&c, id, "2026-12-09").is_err());
        // cancelada: a proposta pode ser faturada de novo
        assert!(de_proposta(&c, p, 2026).is_ok());
    }

    fn rascunho(id: i64) -> Fatura {
        Fatura { id, number: String::new(), client: None, proposal: None, status: String::new(), created: 0, issued: String::new(), discount: 0, notes: String::new(),
            lines: vec![LinhaFatura { item: None, description: "x".into(), qty: 1.0, unit: "un".into(), price: 1 }], total: 0, parcelas: vec![], stock: false }
    }

    #[test]
    fn sem_saldo_nada_e_gravado_e_parcela_recebida_trava() {
        let c = banco();
        let f = Fatura { id: 0, number: String::new(), client: Some(5), proposal: None, status: String::new(), created: 0, issued: String::new(), discount: 0, notes: String::new(),
            lines: vec![LinhaFatura { item: Some(1), description: "Lâmpada LED".into(), qty: 11.0, unit: "un".into(), price: 1500 }], total: 0, parcelas: vec![], stock: false };
        let id = salvar_fatura(&c, &f, 2026).unwrap();
        assert!(emitir_fatura(&c, id, "2026-12-08", "2026-12-20", 1, true).unwrap_err().contains("Saldo insuficiente de Lâmpada LED: há 10"));
        assert_eq!(situacao(&c, id).unwrap(), "rascunho");
        // sem baixa, emite mesmo sem saldo
        emitir_fatura(&c, id, "2026-12-08", "2026-12-20", 1, false).unwrap();
        assert_eq!(saldo_de(&c, 1).unwrap(), 10.0);
        c.execute("UPDATE op_entries SET paid='2026-12-20'", []).unwrap();
        assert!(cancelar_fatura(&c, id, "2026-12-21").unwrap_err().contains("recebida"));
        assert_eq!(faturas(&c).unwrap()[0].parcelas[0].paid, "2026-12-20");
        // rascunho se exclui; proposta não aceita não vira fatura
        let r = salvar_fatura(&c, &Fatura { id: 0, ..f }, 2026).unwrap();
        excluir_fatura(&c, r).unwrap();
        c.execute("INSERT INTO op_proposals(id,number,title,created) VALUES(3,'2026-009','x',0)", []).unwrap();
        assert!(de_proposta(&c, 3, 2026).unwrap_err().contains("aceita"));
    }

    #[test]
    fn proposta_com_parcela_recebida_nao_troca() {
        let c = banco();
        let p = proposta(&c);
        c.execute("UPDATE op_entries SET paid='2027-01-10' WHERE description LIKE '%(1/2)'", []).unwrap();
        let id = de_proposta(&c, p, 2026).unwrap();
        assert!(emitir_fatura(&c, id, "2026-12-08", "2027-01-08", 1, false).unwrap_err().contains("já tem parcela recebida"));
        let n: i64 = c.query_row("SELECT COUNT(*) FROM op_entries WHERE proposal=9", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 2, "nada mudou");
    }
}
