//! Estoque e Compras do Camelot (decisão #145). Usa os cadastros do Operador: produtos (`op_items` do tipo
//! "produto"), fornecedores (`op_parties`) e o Financeiro (`op_entries`). Nada nas tabelas antigas muda.
//!
//! Estoque: o saldo é a soma dos movimentos (entrada, saída, ajuste de inventário e compra recebida), com custo médio
//! móvel. Movimentos não se apagam: um erro se corrige com um ajuste, como num livro de estoque.
//! Compras: pedido ao fornecedor (rascunho → pedido → recebida, ou cancelada). Receber dá entrada dos produtos no
//! estoque pelo custo do pedido e lança o total em "A pagar", em uma ou mais parcelas mensais. Valores em centavos.
//! Faturas emitidas dão baixa (kind "saida", com `invoice`) e, se canceladas, estornam (kind "estorno"); ver faturamento.rs.

use crate::db::with;
use crate::operador::valid_date;
use crate::state::now_secs;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS op_stock_moves(id INTEGER PRIMARY KEY, item INTEGER NOT NULL REFERENCES op_items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, qty REAL NOT NULL, cost INTEGER, date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', purchase INTEGER, invoice INTEGER, sale INTEGER, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS op_stock_moves_item ON op_stock_moves(item, date, id);
CREATE TABLE IF NOT EXISTS op_stock_min(item INTEGER PRIMARY KEY REFERENCES op_items(id) ON DELETE CASCADE, min REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS op_purchases(id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, supplier INTEGER REFERENCES op_parties(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'rascunho', created INTEGER NOT NULL, expected TEXT NOT NULL DEFAULT '', received TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS op_purchase_lines(purchase INTEGER NOT NULL REFERENCES op_purchases(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  item INTEGER REFERENCES op_items(id) ON DELETE SET NULL, description TEXT NOT NULL, qty REAL NOT NULL, unit TEXT NOT NULL DEFAULT 'un',
  cost INTEGER NOT NULL, PRIMARY KEY(purchase, pos));
";

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn clean(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control() || *c == '\n').take(max).collect::<String>().trim().to_string()
}

const EPS: f64 = 1e-9;

/// Quantidades com até 3 casas (kg, m, l); evita 0,30000000000000004 nas somas.
pub(crate) fn arred(q: f64) -> f64 {
    (q * 1000.0).round() / 1000.0
}

fn fmt_qtd(q: f64) -> String {
    format!("{}", arred(q)).replace('.', ",")
}

// ---------------------------------------------------------------- cálculo puro

/// Saldo e custo médio móvel (centavos por unidade) de uma sequência de movimentos em ordem de data:
/// (quantidade com sinal, custo unitário). Só entrada com custo muda o custo médio; saída e ajuste não.
pub fn saldo_custo(moves: &[(f64, Option<i64>)]) -> (f64, i64) {
    let (mut q, mut c) = (0.0f64, 0i64);
    for (dq, custo) in moves {
        if *dq > 0.0 {
            if let Some(k) = custo {
                let base = q.max(0.0);
                let soma = base * c as f64 + dq * *k as f64;
                c = if base + dq > EPS { (soma / (base + dq)).round() as i64 } else { *k };
            }
        }
        q = arred(q + dq);
    }
    (q, c)
}

/// Total de uma linha de compra (quantidade × custo, arredondado ao centavo).
pub fn line_total(l: &LinhaCompra) -> i64 {
    (l.qty * l.cost as f64).round() as i64
}

/// Parcelas mensais iguais; a última leva a diferença dos centavos. (valor, vencimento AAAA-MM-DD)
pub fn parcelas(total: i64, n: i64, primeiro: chrono::NaiveDate) -> Vec<(i64, String)> {
    let n = n.max(1);
    let base = total / n;
    (0..n)
        .map(|k| {
            let v = if k == n - 1 { total - base * (n - 1) } else { base };
            let d = primeiro.checked_add_months(chrono::Months::new(k as u32)).unwrap_or(primeiro);
            (v, d.format("%Y-%m-%d").to_string())
        })
        .collect()
}

// ---------------------------------------------------------------- tipos

#[derive(Serialize, Debug)]
pub struct Saldo {
    pub item: i64,
    pub code: String,
    pub name: String,
    pub unit: String,
    pub price: i64,
    pub qty: f64,
    pub min: f64,
    /// custo médio por unidade, centavos
    pub cost: i64,
    /// saldo × custo médio, centavos
    pub value: i64,
    /// data do último movimento (vazio se nunca mexeu)
    pub last: String,
}

#[derive(Serialize, Deserialize)]
pub struct Movimento {
    #[serde(default)]
    pub id: i64,
    pub item: i64,
    #[serde(default)]
    pub name: String,
    pub kind: String,
    pub qty: f64,
    #[serde(default)]
    pub cost: Option<i64>,
    pub date: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub purchase: Option<i64>,
    /// fatura que deu baixa (ou estornou) este movimento (faturamento.rs)
    #[serde(default)]
    pub invoice: Option<i64>,
    /// venda do PDV que deu baixa (ou estornou) este movimento (pdv.rs)
    #[serde(default)]
    pub sale: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct LinhaCompra {
    #[serde(default)]
    pub item: Option<i64>,
    pub description: String,
    pub qty: f64,
    pub unit: String,
    pub cost: i64,
}

#[derive(Serialize, Deserialize)]
pub struct Compra {
    pub id: i64,
    #[serde(default)]
    pub number: String,
    pub supplier: Option<i64>,
    pub status: String,
    #[serde(default)]
    pub created: i64,
    #[serde(default)]
    pub expected: String,
    #[serde(default)]
    pub received: String,
    #[serde(default)]
    pub notes: String,
    pub lines: Vec<LinhaCompra>,
    #[serde(default)]
    pub total: i64,
}

const TIPOS: &[&str] = &["entrada", "saida", "ajuste"];
/// "recebida" só por `op_purchase_receive`, que dá entrada no estoque e lança A pagar.
const STATUS_EDITAVEL: &[&str] = &["rascunho", "pedido", "cancelada"];

// ---------------------------------------------------------------- estoque (sobre uma conexão; testado abaixo)

pub(crate) fn saldo_de(c: &Connection, item: i64) -> rusqlite::Result<f64> {
    c.query_row("SELECT COALESCE(SUM(qty), 0.0) FROM op_stock_moves WHERE item=?1", [item], |r| r.get::<_, f64>(0)).map(arred)
}

/// Saldo de todos os produtos (serviços não têm estoque), com custo médio, valor e estoque mínimo.
pub fn saldos(c: &Connection) -> rusqlite::Result<Vec<Saldo>> {
    let mut por_item: HashMap<i64, Vec<(f64, Option<i64>, String)>> = HashMap::new();
    let mut s = c.prepare("SELECT item, qty, cost, date FROM op_stock_moves ORDER BY item, date, id")?;
    for r in s.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, f64>(1)?, r.get::<_, Option<i64>>(2)?, r.get::<_, String>(3)?)))? {
        let (item, q, k, d) = r?;
        por_item.entry(item).or_default().push((q, k, d));
    }
    let mut s = c.prepare(
        "SELECT i.id, i.code, i.name, i.unit, i.price, COALESCE(m.min, 0.0) FROM op_items i LEFT JOIN op_stock_min m ON m.item = i.id
         WHERE i.kind = 'produto' ORDER BY i.name COLLATE NOCASE",
    )?;
    let itens = s.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, i64>(4)?, r.get::<_, f64>(5)?)))?;
    let mut out = Vec::new();
    for it in itens {
        let (item, code, name, unit, price, min) = it?;
        let moves = por_item.remove(&item).unwrap_or_default();
        let last = moves.last().map(|m| m.2.clone()).unwrap_or_default();
        let pares: Vec<(f64, Option<i64>)> = moves.into_iter().map(|m| (m.0, m.1)).collect();
        let (qty, cost) = saldo_custo(&pares);
        out.push(Saldo { item, code, name, unit, price, qty, min, cost, value: (qty.max(0.0) * cost as f64).round() as i64, last });
    }
    Ok(out)
}

/// Registra um movimento manual. Em `ajuste`, `qty` é a contagem física e grava-se a diferença para o saldo.
pub fn mover(c: &Connection, m: &Movimento) -> Result<i64, String> {
    if !TIPOS.contains(&m.kind.as_str()) {
        return Err("Tipo de movimento inválido.".into());
    }
    if !valid_date(&m.date) {
        return Err("Data inválida.".into());
    }
    let ajuste = m.kind == "ajuste";
    if !m.qty.is_finite() || m.qty.abs() >= 1e9 || (ajuste && m.qty < 0.0) || (!ajuste && m.qty <= 0.0) {
        return Err(if ajuste { "Informe a quantidade contada (zero ou mais)." } else { "Informe uma quantidade maior que zero." }.into());
    }
    if m.cost.is_some_and(|k| k < 0) {
        return Err("Custo inválido.".into());
    }
    let kind: Option<String> = c.query_row("SELECT kind FROM op_items WHERE id=?1", [m.item], |r| r.get(0)).optional().map_err(es)?;
    match kind.as_deref() {
        Some("produto") => {}
        Some(_) => return Err("Serviço não tem estoque.".into()),
        None => return Err("Produto não encontrado.".into()),
    }
    let saldo = saldo_de(c, m.item).map_err(es)?;
    let dq = match m.kind.as_str() {
        "entrada" => m.qty,
        "saida" => -m.qty,
        _ => arred(m.qty - saldo),
    };
    if m.kind == "saida" && saldo + dq < -EPS {
        return Err(format!("Saldo insuficiente: há {} em estoque.", fmt_qtd(saldo)));
    }
    if dq.abs() < EPS {
        return Err("A contagem é igual ao saldo: nada a ajustar.".into());
    }
    let cost = if m.kind == "entrada" { m.cost } else { None };
    c.execute(
        "INSERT INTO op_stock_moves(item,kind,qty,cost,date,note,ts) VALUES(?1,?2,?3,?4,?5,?6,?7)",
        params![m.item, m.kind, arred(dq), cost, m.date, clean(&m.note, 300), now_secs() as i64],
    )
    .map_err(es)?;
    Ok(c.last_insert_rowid())
}

/// Últimos movimentos (de um produto ou de todos), do mais recente ao mais antigo.
pub fn movimentos(c: &Connection, item: Option<i64>) -> rusqlite::Result<Vec<Movimento>> {
    let mut s = c.prepare(
        "SELECT m.id, m.item, i.name, m.kind, m.qty, m.cost, m.date, m.note, m.purchase, m.invoice, m.sale FROM op_stock_moves m JOIN op_items i ON i.id = m.item
         WHERE ?1 IS NULL OR m.item = ?1 ORDER BY m.date DESC, m.id DESC LIMIT 300",
    )?;
    let r = s.query_map([item], |r| {
        Ok(Movimento { id: r.get(0)?, item: r.get(1)?, name: r.get(2)?, kind: r.get(3)?, qty: r.get(4)?, cost: r.get(5)?, date: r.get(6)?, note: r.get(7)?, purchase: r.get(8)?, invoice: r.get(9)?, sale: r.get(10)? })
    })?;
    r.collect()
}

// ---------------------------------------------------------------- compras

fn ler_linhas(c: &Connection, id: i64) -> rusqlite::Result<Vec<LinhaCompra>> {
    let mut s = c.prepare("SELECT item, description, qty, unit, cost FROM op_purchase_lines WHERE purchase=?1 ORDER BY pos")?;
    let r = s.query_map([id], |r| Ok(LinhaCompra { item: r.get(0)?, description: r.get(1)?, qty: r.get(2)?, unit: r.get(3)?, cost: r.get(4)? }))?;
    r.collect()
}

pub fn compras(c: &Connection) -> rusqlite::Result<Vec<Compra>> {
    let mut s = c.prepare("SELECT id, number, supplier, status, created, expected, received, notes FROM op_purchases ORDER BY created DESC, id DESC")?;
    let rows: Vec<Compra> = s
        .query_map([], |r| {
            Ok(Compra { id: r.get(0)?, number: r.get(1)?, supplier: r.get(2)?, status: r.get(3)?, created: r.get(4)?, expected: r.get(5)?, received: r.get(6)?, notes: r.get(7)?, lines: vec![], total: 0 })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let mut out = Vec::with_capacity(rows.len());
    for mut p in rows {
        p.lines = ler_linhas(c, p.id)?;
        p.total = p.lines.iter().map(line_total).sum();
        out.push(p);
    }
    Ok(out)
}

/// Próximo número de pedido no ano: "C2026-001", "C2026-002"…
pub fn proximo_numero(c: &Connection, ano: i32) -> rusqlite::Result<String> {
    let n: i64 = c.query_row("SELECT COUNT(*) FROM op_purchases WHERE number LIKE ?1", [format!("C{ano}-%")], |r| r.get(0))?;
    let mut k = n + 1;
    loop {
        let cand = format!("C{ano}-{k:03}");
        let existe: i64 = c.query_row("SELECT COUNT(*) FROM op_purchases WHERE number=?1", [&cand], |r| r.get(0))?;
        if existe == 0 {
            return Ok(cand);
        }
        k += 1;
    }
}

fn situacao(c: &Connection, id: i64) -> Result<String, String> {
    c.query_row("SELECT status FROM op_purchases WHERE id=?1", [id], |r| r.get(0)).optional().map_err(es)?.ok_or_else(|| "Pedido não encontrado.".to_string())
}

pub fn salvar_compra(c: &Connection, p: &Compra, ano: i32) -> Result<i64, String> {
    if !STATUS_EDITAVEL.contains(&p.status.as_str()) {
        return Err("Situação inválida.".into());
    }
    if p.lines.is_empty() || p.lines.len() > 200 {
        return Err("O pedido precisa de pelo menos um item.".into());
    }
    for l in &p.lines {
        if clean(&l.description, 400).is_empty() || !(l.qty > 0.0 && l.qty < 1e9) || l.cost < 0 {
            return Err("Confira os itens: descrição, quantidade maior que zero e custo.".into());
        }
    }
    if !p.expected.is_empty() && !valid_date(&p.expected) {
        return Err("Previsão de entrega inválida.".into());
    }
    let notes = clean(&p.notes, 4000);
    let tx = c.unchecked_transaction().map_err(es)?;
    let id = if p.id > 0 {
        if situacao(&tx, p.id)? == "recebida" {
            return Err("Pedido já recebido não muda. Para corrigir o estoque, registre um ajuste.".into());
        }
        tx.execute("UPDATE op_purchases SET supplier=?2, status=?3, expected=?4, notes=?5 WHERE id=?1", params![p.id, p.supplier, p.status, p.expected, notes]).map_err(es)?;
        tx.execute("DELETE FROM op_purchase_lines WHERE purchase=?1", [p.id]).map_err(es)?;
        p.id
    } else {
        let number = proximo_numero(&tx, ano).map_err(es)?;
        tx.execute(
            "INSERT INTO op_purchases(number, supplier, status, created, expected, notes) VALUES(?1,?2,?3,?4,?5,?6)",
            params![number, p.supplier, p.status, now_secs() as i64, p.expected, notes],
        )
        .map_err(es)?;
        tx.last_insert_rowid()
    };
    for (i, l) in p.lines.iter().enumerate() {
        tx.execute(
            "INSERT INTO op_purchase_lines(purchase, pos, item, description, qty, unit, cost) VALUES(?1,?2,?3,?4,?5,?6,?7)",
            params![id, i as i64, l.item, clean(&l.description, 400), arred(l.qty), clean(&l.unit, 12), l.cost],
        )
        .map_err(es)?;
    }
    tx.commit().map_err(es)?;
    Ok(id)
}

/// Pedido recebido: entrada dos produtos no estoque pelo custo do pedido e o total em A pagar (parcelas mensais).
pub fn receber_compra(c: &Connection, id: i64, date: &str, first_due: &str, installments: i64) -> Result<(), String> {
    if !valid_date(date) || !valid_date(first_due) || !(1..=36).contains(&installments) {
        return Err("Data de recebimento, vencimento ou número de parcelas inválido.".into());
    }
    match situacao(c, id)?.as_str() {
        "recebida" => return Err("Este pedido já foi recebido.".into()),
        "cancelada" => return Err("Pedido cancelado não pode ser recebido.".into()),
        _ => {}
    }
    let (number, supplier): (String, Option<i64>) = c.query_row("SELECT number, supplier FROM op_purchases WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?))).map_err(es)?;
    let nome: String = match supplier {
        Some(s) => c.query_row("SELECT name FROM op_parties WHERE id=?1", [s], |r| r.get(0)).optional().map_err(es)?.unwrap_or_default(),
        None => String::new(),
    };
    let linhas = ler_linhas(c, id).map_err(es)?;
    let total: i64 = linhas.iter().map(line_total).sum();
    let primeiro = chrono::NaiveDate::parse_from_str(first_due, "%Y-%m-%d").map_err(es)?;
    let agora = now_secs() as i64;
    let tx = c.unchecked_transaction().map_err(es)?;
    tx.execute("UPDATE op_purchases SET status='recebida', received=?2 WHERE id=?1", params![id, date]).map_err(es)?;
    for l in &linhas {
        let Some(item) = l.item else { continue };
        let produto = tx.query_row("SELECT kind FROM op_items WHERE id=?1", [item], |r| r.get::<_, String>(0)).optional().map_err(es)?.is_some_and(|k| k == "produto");
        if produto {
            tx.execute(
                "INSERT INTO op_stock_moves(item, kind, qty, cost, date, note, purchase, ts) VALUES(?1,'compra',?2,?3,?4,?5,?6,?7)",
                params![item, arred(l.qty), l.cost, date, format!("Compra {number}"), id, agora],
            )
            .map_err(es)?;
        }
    }
    if total > 0 {
        let base = if nome.is_empty() { format!("Compra {number}") } else { format!("Compra {number} — {nome}") };
        for (k, (valor, venc)) in parcelas(total, installments, primeiro).into_iter().enumerate() {
            let desc = if installments > 1 { format!("{base} ({}/{installments})", k + 1) } else { base.clone() };
            tx.execute("INSERT INTO op_entries(kind, party, description, amount, due, ts) VALUES('pagar',?1,?2,?3,?4,?5)", params![supplier, desc, valor, venc, agora]).map_err(es)?;
        }
    }
    tx.commit().map_err(es)
}

pub fn excluir_compra(c: &Connection, id: i64) -> Result<(), String> {
    if situacao(c, id)? == "recebida" {
        return Err("Pedido recebido não se exclui: ele já deu entrada no estoque e lançou contas a pagar.".into());
    }
    c.execute("DELETE FROM op_purchases WHERE id=?1", [id]).map(|_| ()).map_err(es)
}

// ---------------------------------------------------------------- comandos

#[tauri::command]
pub fn op_stock(app: AppHandle) -> Result<Vec<Saldo>, String> {
    with(&app, saldos)
}

#[tauri::command]
pub fn op_stock_moves(app: AppHandle, item: Option<i64>) -> Result<Vec<Movimento>, String> {
    with(&app, |c| movimentos(c, item))
}

#[tauri::command]
pub fn op_stock_move(app: AppHandle, movement: Movimento) -> Result<i64, String> {
    with(&app, |c| Ok(mover(c, &movement)))?
}

#[tauri::command]
pub fn op_stock_min_set(app: AppHandle, item: i64, min: f64) -> Result<(), String> {
    if !min.is_finite() || !(0.0..1e9).contains(&min) {
        return Err("Estoque mínimo inválido.".into());
    }
    with(&app, |c| c.execute("INSERT INTO op_stock_min(item, min) VALUES(?1,?2) ON CONFLICT(item) DO UPDATE SET min=?2", params![item, arred(min)]).map(|_| ()))
}

#[tauri::command]
pub fn op_purchases(app: AppHandle) -> Result<Vec<Compra>, String> {
    with(&app, compras)
}

#[tauri::command]
pub fn op_purchase_save(app: AppHandle, purchase: Compra) -> Result<i64, String> {
    let ano = chrono::Local::now().format("%Y").to_string().parse().unwrap_or(2026);
    with(&app, |c| Ok(salvar_compra(c, &purchase, ano)))?
}

#[tauri::command]
pub fn op_purchase_receive(app: AppHandle, id: i64, date: String, first_due: String, installments: i64) -> Result<(), String> {
    with(&app, |c| Ok(receber_compra(c, id, &date, &first_due, installments)))?
}

#[tauri::command]
pub fn op_purchase_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| Ok(excluir_compra(c, id)))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn banco() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        c.execute_batch(crate::operador::SCHEMA).unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute("INSERT INTO op_items(id,kind,name,unit,price,ts) VALUES(1,'produto','Parafuso','un',50,0),(2,'servico','Instalação','h',9000,0),(3,'produto','Cabo','m',300,0)", []).unwrap();
        c.execute("INSERT INTO op_parties(id,kind,name,ts) VALUES(7,'fornecedor','Ferragens Lancelote',0)", []).unwrap();
        c
    }

    fn mov(item: i64, kind: &str, qty: f64, cost: Option<i64>) -> Movimento {
        Movimento { id: 0, item, name: String::new(), kind: kind.into(), qty, cost, date: "2026-12-01".into(), note: String::new(), purchase: None, invoice: None, sale: None }
    }

    #[test]
    fn custo_medio_movel() {
        // 10 a R$ 1,00 + 10 a R$ 2,00 = média 1,50; saída não muda a média; 5 a R$ 2,50 → (15×1,50 + 5×2,50)/20 = 1,75
        assert_eq!(saldo_custo(&[(10.0, Some(100)), (10.0, Some(200))]), (20.0, 150));
        assert_eq!(saldo_custo(&[(10.0, Some(100)), (10.0, Some(200)), (-5.0, None), (5.0, Some(250))]), (20.0, 175));
        // ajuste positivo (sem custo) mantém a média; somas de frações não acumulam erro
        assert_eq!(saldo_custo(&[(0.1, Some(1000)), (0.2, None)]), (0.3, 1000));
        assert_eq!(saldo_custo(&[]), (0.0, 0));
    }

    #[test]
    fn parcelas_fecham_o_total() {
        let d = chrono::NaiveDate::from_ymd_opt(2026, 1, 31).unwrap();
        let p = parcelas(10_000, 3, d);
        assert_eq!(p.iter().map(|x| x.0).collect::<Vec<_>>(), vec![3333, 3333, 3334]);
        assert_eq!(p[1].1, "2026-02-28", "mês curto: último dia");
    }

    #[test]
    fn movimentos_validam_e_ajustam() {
        let c = banco();
        assert!(mover(&c, &mov(2, "entrada", 1.0, None)).unwrap_err().contains("Serviço"));
        assert!(mover(&c, &mov(99, "entrada", 1.0, None)).is_err());
        assert!(mover(&c, &mov(1, "entrada", 0.0, None)).is_err());
        mover(&c, &mov(1, "entrada", 10.0, Some(40))).unwrap();
        assert!(mover(&c, &mov(1, "saida", 11.0, None)).unwrap_err().contains("Saldo insuficiente: há 10"));
        mover(&c, &mov(1, "saida", 3.0, None)).unwrap();
        // inventário: contou 5, saldo era 7 → grava −2
        mover(&c, &mov(1, "ajuste", 5.0, None)).unwrap();
        assert!(mover(&c, &mov(1, "ajuste", 5.0, None)).unwrap_err().contains("nada a ajustar"));
        let s = saldos(&c).unwrap();
        assert_eq!(s.len(), 2, "só produtos");
        let p = s.iter().find(|x| x.item == 1).unwrap();
        assert_eq!((p.qty, p.cost, p.value), (5.0, 40, 200));
        let m = movimentos(&c, Some(1)).unwrap();
        assert_eq!(m.len(), 3);
        assert!(m.iter().any(|x| x.kind == "ajuste" && x.qty == -2.0));
        assert_eq!(m[0].name, "Parafuso");
    }

    #[test]
    fn compra_recebida_entra_no_estoque_e_no_financeiro() {
        let c = banco();
        let linhas = vec![
            LinhaCompra { item: Some(1), description: "Parafuso".into(), qty: 100.0, unit: "un".into(), cost: 35 },
            LinhaCompra { item: Some(2), description: "Instalação".into(), qty: 2.0, unit: "h".into(), cost: 5000 },
            LinhaCompra { item: None, description: "Frete".into(), qty: 1.0, unit: "un".into(), cost: 1500 },
        ];
        let mut p = Compra { id: 0, number: String::new(), supplier: Some(7), status: "pedido".into(), created: 0, expected: "2026-12-10".into(), received: String::new(), notes: String::new(), lines: linhas, total: 0 };
        let id = salvar_compra(&c, &p, 2026).unwrap();
        assert_eq!(compras(&c).unwrap()[0].number, "C2026-001");
        assert_eq!(compras(&c).unwrap()[0].total, 3500 + 10_000 + 1500);
        assert!(salvar_compra(&c, &Compra { lines: vec![], ..p }, 2026).is_err());
        p = Compra { id, number: String::new(), supplier: Some(7), status: "recebida".into(), created: 0, expected: String::new(), received: String::new(), notes: String::new(), lines: vec![], total: 0 };
        assert!(salvar_compra(&c, &p, 2026).unwrap_err().contains("Situação"), "recebida só pelo recebimento");

        receber_compra(&c, id, "2026-12-05", "2027-01-05", 2).unwrap();
        // só o produto entra no estoque (serviço e linha sem produto não)
        let s = saldos(&c).unwrap();
        let par = s.iter().find(|x| x.item == 1).unwrap();
        assert_eq!((par.qty, par.cost, par.last.as_str()), (100.0, 35, "2026-12-05"));
        assert_eq!(s.iter().find(|x| x.item == 3).unwrap().qty, 0.0);
        let (n, soma): (i64, i64) = c.query_row("SELECT COUNT(*), SUM(amount) FROM op_entries WHERE kind='pagar' AND party=7", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((n, soma), (2, 15_000));
        let desc: String = c.query_row("SELECT description FROM op_entries ORDER BY due DESC LIMIT 1", [], |r| r.get(0)).unwrap();
        assert_eq!(desc, "Compra C2026-001 — Ferragens Lancelote (2/2)");

        assert!(receber_compra(&c, id, "2026-12-05", "2027-01-05", 1).unwrap_err().contains("já foi recebido"));
        assert!(excluir_compra(&c, id).is_err());
        assert_eq!(compras(&c).unwrap()[0].status, "recebida");
        assert_eq!(proximo_numero(&c, 2026).unwrap(), "C2026-002");
    }

    #[test]
    fn compra_cancelada_nao_recebe_e_rascunho_se_exclui() {
        let c = banco();
        let l = vec![LinhaCompra { item: Some(3), description: "Cabo".into(), qty: 2.5, unit: "m".into(), cost: 199 }];
        let base = Compra { id: 0, number: String::new(), supplier: None, status: "cancelada".into(), created: 0, expected: String::new(), received: String::new(), notes: String::new(), lines: l.clone(), total: 0 };
        let id = salvar_compra(&c, &base, 2026).unwrap();
        assert!(receber_compra(&c, id, "2026-12-05", "2026-12-05", 1).unwrap_err().contains("cancelado"));
        excluir_compra(&c, id).unwrap();
        assert!(compras(&c).unwrap().is_empty());
        assert_eq!(line_total(&l[0]), 498, "2,5 × 1,99 arredonda ao centavo");
    }
}
