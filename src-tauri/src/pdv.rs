//! PDV do Camelot (decisão #147): venda rápida de balcão com produtos e serviços do catálogo de Vendas. Concluir a
//! venda grava o registro, dá baixa dos produtos no Estoque e lança o valor em Financeiro › A receber **já recebido**
//! na data (dinheiro, cartão, Pix ou outro: só anotados — nada fala com maquininha, banco ou TEF). O cupom é **não
//! fiscal** (sem NFC-e/SAT). Cancelar estorna o estoque e tira o lançamento. Valores em centavos.
//!
//! Sessão de caixa (decisão #148): só se vende com o caixa aberto (um por vez). Abre com o fundo de troco; sangria
//! (retirada) e suprimento (reforço) mexem só na gaveta, não no Financeiro. Fechar pede a contagem do dinheiro e
//! guarda a diferença para o esperado (fundo + vendas em dinheiro + suprimentos − sangrias).

use crate::db::with;
use crate::estoque::{arred, saldo_de};
use crate::operador::valid_date;
use crate::state::now_secs;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS op_cash_sessions(id INTEGER PRIMARY KEY, opened_ts INTEGER NOT NULL, opening INTEGER NOT NULL,
  closed_ts INTEGER, counted INTEGER, notes TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS op_cash_moves(id INTEGER PRIMARY KEY, session INTEGER NOT NULL REFERENCES op_cash_sessions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS op_sales(id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL, ts INTEGER NOT NULL,
  client INTEGER REFERENCES op_parties(id) ON DELETE SET NULL, payment TEXT NOT NULL, discount INTEGER NOT NULL DEFAULT 0,
  received INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'concluida', entry INTEGER,
  session INTEGER REFERENCES op_cash_sessions(id));
CREATE INDEX IF NOT EXISTS op_sales_session ON op_sales(session);
CREATE INDEX IF NOT EXISTS op_sales_date ON op_sales(date, id);
CREATE TABLE IF NOT EXISTS op_sale_lines(sale INTEGER NOT NULL REFERENCES op_sales(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  item INTEGER REFERENCES op_items(id) ON DELETE SET NULL, description TEXT NOT NULL, qty REAL NOT NULL, unit TEXT NOT NULL DEFAULT 'un',
  price INTEGER NOT NULL, PRIMARY KEY(sale, pos));
";

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn fmt_qtd(q: f64) -> String {
    format!("{}", arred(q)).replace('.', ",")
}

pub const FORMAS: &[(&str, &str)] = &[("dinheiro", "dinheiro"), ("debito", "cartão de débito"), ("credito", "cartão de crédito"), ("pix", "Pix"), ("outro", "outro")];

#[derive(Serialize, Deserialize, Clone)]
pub struct LinhaVenda {
    #[serde(default)]
    pub item: Option<i64>,
    #[serde(default)]
    pub description: String,
    pub qty: f64,
    #[serde(default)]
    pub unit: String,
    pub price: i64,
}

#[derive(Serialize, Deserialize)]
pub struct Venda {
    #[serde(default)]
    pub id: i64,
    #[serde(default)]
    pub number: String,
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub ts: i64,
    #[serde(default)]
    pub client: Option<i64>,
    pub payment: String,
    #[serde(default)]
    pub discount: i64,
    /// dinheiro entregue pelo cliente (troco = recebido − total); nas outras formas, igual ao total
    #[serde(default)]
    pub received: i64,
    #[serde(default)]
    pub status: String,
    pub lines: Vec<LinhaVenda>,
    #[serde(default)]
    pub total: i64,
}

pub fn line_total(l: &LinhaVenda) -> i64 {
    (l.qty * l.price as f64).round() as i64
}

fn subtotal(lines: &[LinhaVenda]) -> i64 {
    lines.iter().map(line_total).sum()
}

pub fn proximo_numero(c: &Connection, ano: i32) -> rusqlite::Result<String> {
    let n: i64 = c.query_row("SELECT COUNT(*) FROM op_sales WHERE number LIKE ?1", [format!("V{ano}-%")], |r| r.get(0))?;
    let mut k = n + 1;
    loop {
        let cand = format!("V{ano}-{k:04}");
        let existe: i64 = c.query_row("SELECT COUNT(*) FROM op_sales WHERE number=?1", [&cand], |r| r.get(0))?;
        if existe == 0 {
            return Ok(cand);
        }
        k += 1;
    }
}

/// Conclui a venda (tudo ou nada). Itens vêm do catálogo: nome e unidade são os de lá; o preço é o da linha.
pub fn finalizar(c: &Connection, v: &Venda, date: &str) -> Result<i64, String> {
    if !valid_date(date) {
        return Err("Data inválida.".into());
    }
    let sessao = caixa_aberto(c).map_err(es)?.ok_or("O caixa está fechado. Abra o caixa (PDV › Caixa) antes de vender.")?;
    let forma = FORMAS.iter().find(|f| f.0 == v.payment).map(|f| f.1).ok_or("Forma de pagamento inválida.")?;
    if v.lines.is_empty() || v.lines.len() > 500 {
        return Err("O carrinho está vazio.".into());
    }
    let mut linhas = Vec::with_capacity(v.lines.len());
    let mut baixa: BTreeMap<i64, (String, f64)> = BTreeMap::new();
    for l in &v.lines {
        if !(l.qty > 0.0 && l.qty < 1e6) || l.price < 0 {
            return Err("Confira o carrinho: quantidade maior que zero e preço válido.".into());
        }
        let item = l.item.ok_or("Item fora do catálogo: cadastre em Vendas › Produtos e serviços.")?;
        let (nome, unit, kind): (String, String, String) = c
            .query_row("SELECT name, unit, kind FROM op_items WHERE id=?1", [item], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .optional()
            .map_err(es)?
            .ok_or("Produto não encontrado no catálogo.")?;
        if kind == "produto" {
            let e = baixa.entry(item).or_insert((nome.clone(), 0.0));
            e.1 = arred(e.1 + l.qty);
        }
        linhas.push(LinhaVenda { item: Some(item), description: nome, qty: arred(l.qty), unit, price: l.price });
    }
    let sub = subtotal(&linhas);
    if v.discount < 0 || v.discount > sub {
        return Err("Desconto inválido (maior que o total?).".into());
    }
    let total = sub - v.discount;
    let received = if v.payment == "dinheiro" { v.received } else { total };
    if received < total {
        return Err("O valor recebido é menor que o total.".into());
    }
    for (item, (nome, qtd)) in &baixa {
        let saldo = saldo_de(c, *item).map_err(es)?;
        if saldo + 1e-9 < *qtd {
            return Err(format!("Saldo insuficiente de {nome}: há {} no estoque.", fmt_qtd(saldo)));
        }
    }
    let ano: i32 = date[..4].parse().unwrap_or(2026);
    let agora = now_secs() as i64;
    let tx = c.unchecked_transaction().map_err(es)?;
    let number = proximo_numero(&tx, ano).map_err(es)?;
    tx.execute(
        "INSERT INTO op_sales(number, date, ts, client, payment, discount, received, status, session) VALUES(?1,?2,?3,?4,?5,?6,?7,'concluida',?8)",
        params![number, date, agora, v.client, v.payment, v.discount, received, sessao],
    )
    .map_err(es)?;
    let id = tx.last_insert_rowid();
    for (i, l) in linhas.iter().enumerate() {
        tx.execute("INSERT INTO op_sale_lines(sale, pos, item, description, qty, unit, price) VALUES(?1,?2,?3,?4,?5,?6,?7)", params![id, i as i64, l.item, l.description, l.qty, l.unit, l.price])
            .map_err(es)?;
    }
    for (item, (_, qtd)) in &baixa {
        tx.execute("INSERT INTO op_stock_moves(item, kind, qty, date, note, sale, ts) VALUES(?1,'saida',?2,?3,?4,?5,?6)", params![item, -qtd, date, format!("Venda {number} (PDV)"), id, agora])
            .map_err(es)?;
    }
    if total > 0 {
        tx.execute(
            "INSERT INTO op_entries(kind, party, description, amount, due, paid, ts) VALUES('receber',?1,?2,?3,?4,?4,?5)",
            params![v.client, format!("Venda {number} (PDV · {forma})"), total, date, agora],
        )
        .map_err(es)?;
        tx.execute("UPDATE op_sales SET entry=?2 WHERE id=?1", params![id, tx.last_insert_rowid()]).map_err(es)?;
    }
    tx.commit().map_err(es)?;
    Ok(id)
}

/// Cancela (devolução): estorna o estoque e tira o lançamento do Financeiro. A venda fica no histórico.
pub fn cancelar(c: &Connection, id: i64, date: &str) -> Result<(), String> {
    if !valid_date(date) {
        return Err("Data inválida.".into());
    }
    let (number, status, entry, sessao): (String, String, Option<i64>, Option<i64>) = c
        .query_row("SELECT number, status, entry, session FROM op_sales WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .optional()
        .map_err(es)?
        .ok_or("Venda não encontrada.")?;
    if status != "concluida" {
        return Err("Esta venda já está cancelada.".into());
    }
    // o fechamento já conferiu a gaveta com esta venda: mexer nela mudaria um caixa fechado
    if let Some(s) = sessao {
        let fechado: Option<i64> = c.query_row("SELECT closed_ts FROM op_cash_sessions WHERE id=?1", [s], |r| r.get(0)).map_err(es)?;
        if fechado.is_some() {
            return Err("O caixa desta venda já foi fechado. Registre a devolução no Estoque (entrada) e no Financeiro.".into());
        }
    }
    let saidas: Vec<(i64, f64)> = {
        let mut s = c.prepare("SELECT item, qty FROM op_stock_moves WHERE sale=?1 AND kind='saida'").map_err(es)?;
        let r = s.query_map([id], |r| Ok((r.get(0)?, r.get(1)?))).map_err(es)?;
        r.collect::<rusqlite::Result<_>>().map_err(es)?
    };
    let agora = now_secs() as i64;
    let tx = c.unchecked_transaction().map_err(es)?;
    if let Some(e) = entry {
        tx.execute("DELETE FROM op_entries WHERE id=?1", [e]).map_err(es)?;
    }
    for (item, qtd) in saidas {
        tx.execute("INSERT INTO op_stock_moves(item, kind, qty, date, note, sale, ts) VALUES(?1,'estorno',?2,?3,?4,?5,?6)", params![item, arred(-qtd), date, format!("Cancelamento da venda {number}"), id, agora])
            .map_err(es)?;
    }
    tx.execute("UPDATE op_sales SET status='cancelada', entry=NULL WHERE id=?1", [id]).map_err(es)?;
    tx.commit().map_err(es)
}

/// Vendas de um dia (ou as 500 mais recentes), da mais nova para a mais antiga.
pub fn vendas(c: &Connection, date: Option<&str>) -> rusqlite::Result<Vec<Venda>> {
    let mut s = c.prepare("SELECT id, number, date, ts, client, payment, discount, received, status FROM op_sales WHERE ?1 IS NULL OR date=?1 ORDER BY id DESC LIMIT 500")?;
    let rows: Vec<Venda> = s
        .query_map([date], |r| {
            Ok(Venda { id: r.get(0)?, number: r.get(1)?, date: r.get(2)?, ts: r.get(3)?, client: r.get(4)?, payment: r.get(5)?, discount: r.get(6)?, received: r.get(7)?, status: r.get(8)?, lines: vec![], total: 0 })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let mut ls = c.prepare("SELECT item, description, qty, unit, price FROM op_sale_lines WHERE sale=?1 ORDER BY pos")?;
    let mut out = Vec::with_capacity(rows.len());
    for mut v in rows {
        v.lines = ls.query_map([v.id], |r| Ok(LinhaVenda { item: r.get(0)?, description: r.get(1)?, qty: r.get(2)?, unit: r.get(3)?, price: r.get(4)? }))?.collect::<rusqlite::Result<_>>()?;
        v.total = (subtotal(&v.lines) - v.discount).max(0);
        out.push(v);
    }
    Ok(out)
}

// ---------------------------------------------------------------- sessão de caixa (#148)

#[derive(Serialize, Debug, Clone)]
pub struct MovCaixa {
    pub id: i64,
    pub kind: String,
    pub amount: i64,
    pub note: String,
    pub ts: i64,
}

#[derive(Serialize, Debug)]
pub struct Caixa {
    pub id: i64,
    pub opened_ts: i64,
    pub closed_ts: Option<i64>,
    /// fundo de troco
    pub opening: i64,
    /// vendas concluídas na sessão (canceladas não contam)
    pub sales: i64,
    pub total: i64,
    pub by_payment: Vec<(String, i64)>,
    pub cash_sales: i64,
    pub supplies: i64,
    pub withdrawals: i64,
    /// dinheiro que deveria estar na gaveta: fundo + vendas em dinheiro + suprimentos − sangrias
    pub expected: i64,
    pub counted: Option<i64>,
    /// contado − esperado (negativo = falta)
    pub diff: Option<i64>,
    pub moves: Vec<MovCaixa>,
    pub notes: String,
}

fn reais(c: i64) -> String {
    let s = if c < 0 { "−" } else { "" };
    format!("{s}R$ {},{:02}", c.abs() / 100, c.abs() % 100)
}

pub fn caixa_aberto(c: &Connection) -> rusqlite::Result<Option<i64>> {
    c.query_row("SELECT id FROM op_cash_sessions WHERE closed_ts IS NULL ORDER BY id DESC LIMIT 1", [], |r| r.get(0)).optional()
}

pub fn resumo_caixa(c: &Connection, id: i64) -> rusqlite::Result<Caixa> {
    let (opened_ts, closed_ts, opening, counted, notes): (i64, Option<i64>, i64, Option<i64>, String) =
        c.query_row("SELECT opened_ts, closed_ts, opening, counted, notes FROM op_cash_sessions WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?;
    let vs: Vec<(i64, String, i64)> = {
        let mut s = c.prepare("SELECT id, payment, discount FROM op_sales WHERE session=?1 AND status='concluida'")?;
        let r = s.query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        r.collect::<rusqlite::Result<_>>()?
    };
    let mut ls = c.prepare("SELECT qty, price FROM op_sale_lines WHERE sale=?1")?;
    let mut por: BTreeMap<String, i64> = BTreeMap::new();
    let mut total = 0;
    for (sid, pay, disc) in &vs {
        let sub = ls.query_map([*sid], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, i64>(1)?)))?.map(|x| x.map(|(q, p)| (q * p as f64).round() as i64)).sum::<rusqlite::Result<i64>>()?;
        let t = (sub - disc).max(0);
        *por.entry(pay.clone()).or_default() += t;
        total += t;
    }
    let moves: Vec<MovCaixa> = {
        let mut s = c.prepare("SELECT id, kind, amount, note, ts FROM op_cash_moves WHERE session=?1 ORDER BY id")?;
        let r = s.query_map([id], |r| Ok(MovCaixa { id: r.get(0)?, kind: r.get(1)?, amount: r.get(2)?, note: r.get(3)?, ts: r.get(4)? }))?;
        r.collect::<rusqlite::Result<_>>()?
    };
    let soma = |k: &str| moves.iter().filter(|m| m.kind == k).map(|m| m.amount).sum::<i64>();
    let (supplies, withdrawals) = (soma("suprimento"), soma("sangria"));
    let cash_sales = por.get("dinheiro").copied().unwrap_or(0);
    let expected = opening + cash_sales + supplies - withdrawals;
    Ok(Caixa {
        id,
        opened_ts,
        closed_ts,
        opening,
        sales: vs.len() as i64,
        total,
        by_payment: por.into_iter().collect(),
        cash_sales,
        supplies,
        withdrawals,
        expected,
        counted,
        diff: counted.map(|k| k - expected),
        moves,
        notes,
    })
}

pub fn abrir_caixa(c: &Connection, opening: i64) -> Result<i64, String> {
    if !(0..1_000_000_000_000).contains(&opening) {
        return Err("Fundo de troco inválido.".into());
    }
    if caixa_aberto(c).map_err(es)?.is_some() {
        return Err("O caixa já está aberto.".into());
    }
    c.execute("INSERT INTO op_cash_sessions(opened_ts, opening) VALUES(?1,?2)", params![now_secs() as i64, opening]).map_err(es)?;
    Ok(c.last_insert_rowid())
}

/// Sangria (retirada) ou suprimento (reforço) de dinheiro na gaveta. Não passa pelo Financeiro.
pub fn movimentar_caixa(c: &Connection, kind: &str, amount: i64, note: &str) -> Result<(), String> {
    if kind != "sangria" && kind != "suprimento" {
        return Err("Movimento de caixa inválido.".into());
    }
    if !(1..1_000_000_000_000).contains(&amount) {
        return Err("Informe um valor maior que zero.".into());
    }
    let id = caixa_aberto(c).map_err(es)?.ok_or("O caixa está fechado.")?;
    if kind == "sangria" {
        let esperado = resumo_caixa(c, id).map_err(es)?.expected;
        if amount > esperado {
            return Err(format!("Não há tanto dinheiro na gaveta: o esperado é {}.", reais(esperado)));
        }
    }
    let note: String = note.chars().filter(|c| !c.is_control()).take(200).collect::<String>().trim().to_string();
    c.execute("INSERT INTO op_cash_moves(session, kind, amount, note, ts) VALUES(?1,?2,?3,?4,?5)", params![id, kind, amount, note, now_secs() as i64]).map_err(es)?;
    Ok(())
}

/// Fecha o caixa aberto com a contagem do dinheiro; devolve o resumo com a diferença.
pub fn fechar_caixa(c: &Connection, counted: i64, notes: &str) -> Result<Caixa, String> {
    if !(0..1_000_000_000_000).contains(&counted) {
        return Err("Informe o dinheiro contado na gaveta.".into());
    }
    let id = caixa_aberto(c).map_err(es)?.ok_or("O caixa já está fechado.")?;
    let notes: String = notes.chars().filter(|c| !c.is_control() || *c == '\n').take(500).collect::<String>().trim().to_string();
    c.execute("UPDATE op_cash_sessions SET closed_ts=?2, counted=?3, notes=?4 WHERE id=?1", params![id, now_secs() as i64, counted, notes]).map_err(es)?;
    resumo_caixa(c, id).map_err(es)
}

/// Últimas 60 sessões (a aberta, se houver, primeiro).
pub fn caixas(c: &Connection) -> rusqlite::Result<Vec<Caixa>> {
    let ids: Vec<i64> = {
        let mut s = c.prepare("SELECT id FROM op_cash_sessions ORDER BY id DESC LIMIT 60")?;
        let r = s.query_map([], |r| r.get(0))?;
        r.collect::<rusqlite::Result<_>>()?
    };
    ids.into_iter().map(|id| resumo_caixa(c, id)).collect()
}

// ---------------------------------------------------------------- comandos

#[tauri::command]
pub fn op_cash_current(app: AppHandle) -> Result<Option<Caixa>, String> {
    with(&app, |c| match caixa_aberto(c)? {
        Some(id) => resumo_caixa(c, id).map(Some),
        None => Ok(None),
    })
}

#[tauri::command]
pub fn op_cash_sessions(app: AppHandle) -> Result<Vec<Caixa>, String> {
    with(&app, caixas)
}

#[tauri::command]
pub fn op_cash_open(app: AppHandle, opening: i64) -> Result<i64, String> {
    with(&app, |c| Ok(abrir_caixa(c, opening)))?
}

#[tauri::command]
pub fn op_cash_move(app: AppHandle, kind: String, amount: i64, note: String) -> Result<(), String> {
    with(&app, |c| Ok(movimentar_caixa(c, &kind, amount, &note)))?
}

#[tauri::command]
pub fn op_cash_close(app: AppHandle, counted: i64, notes: String) -> Result<Caixa, String> {
    with(&app, |c| Ok(fechar_caixa(c, counted, &notes)))?
}

fn hoje() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

#[tauri::command]
pub fn op_sales(app: AppHandle, date: Option<String>) -> Result<Vec<Venda>, String> {
    with(&app, |c| vendas(c, date.as_deref()))
}

#[tauri::command]
pub fn op_sale_finish(app: AppHandle, sale: Venda) -> Result<i64, String> {
    let d = hoje();
    with(&app, |c| Ok(finalizar(c, &sale, &d)))?
}

#[tauri::command]
pub fn op_sale_cancel(app: AppHandle, id: i64) -> Result<(), String> {
    let d = hoje();
    with(&app, |c| Ok(cancelar(c, id, &d)))?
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
        c.execute("INSERT INTO op_items(id,kind,code,name,unit,price,ts) VALUES(1,'produto','789','Café 500 g','un',1890,0),(2,'servico','','Moagem','un',300,0)", []).unwrap();
        let m = Movimento { id: 0, item: 1, name: String::new(), kind: "entrada".into(), qty: 5.0, cost: Some(1200), date: "2026-12-01".into(), note: String::new(), purchase: None, invoice: None, sale: None };
        mover(&c, &m).unwrap();
        abrir_caixa(&c, 10_000).unwrap();
        c
    }

    #[test]
    fn caixa_abre_movimenta_e_fecha_com_diferenca() {
        let c = banco();
        assert!(abrir_caixa(&c, 0).unwrap_err().contains("já está aberto"));
        finalizar(&c, &venda("dinheiro", 5000, 2.0), "2026-12-08").unwrap(); // 40,00 em dinheiro
        finalizar(&c, &venda("pix", 0, 1.0), "2026-12-08").unwrap(); // 21,10 no Pix
        movimentar_caixa(&c, "suprimento", 2000, "moedas").unwrap();
        assert!(movimentar_caixa(&c, "sangria", 30_000, "").unwrap_err().contains("R$ 160,00"), "fundo 100 + 40 + 20");
        movimentar_caixa(&c, "sangria", 5000, "cofre").unwrap();
        assert!(movimentar_caixa(&c, "troco", 1, "").is_err());
        let id = caixa_aberto(&c).unwrap().unwrap();
        let r = resumo_caixa(&c, id).unwrap();
        assert_eq!((r.sales, r.total, r.cash_sales, r.supplies, r.withdrawals, r.expected), (2, 6110, 4000, 2000, 5000, 11_000));
        assert_eq!(r.by_payment, vec![("dinheiro".to_string(), 4000), ("pix".to_string(), 2110)]);
        let f = fechar_caixa(&c, 10_900, "faltou uma moeda").unwrap();
        assert_eq!((f.counted, f.diff, f.notes.as_str()), (Some(10_900), Some(-100), "faltou uma moeda"));
        assert!(f.closed_ts.is_some());
        // fechado: não vende, não mexe na gaveta, não cancela venda daquele caixa
        assert!(finalizar(&c, &venda("pix", 0, 1.0), "2026-12-08").unwrap_err().contains("caixa está fechado"));
        assert!(movimentar_caixa(&c, "suprimento", 100, "").is_err());
        let v = vendas(&c, None).unwrap().into_iter().find(|v| v.payment == "dinheiro").unwrap();
        assert!(cancelar(&c, v.id, "2026-12-08").unwrap_err().contains("já foi fechado"));
        assert!(fechar_caixa(&c, 0, "").is_err());
        abrir_caixa(&c, 0).unwrap();
        assert_eq!(caixas(&c).unwrap().len(), 2);
    }

    fn venda(payment: &str, received: i64, qty: f64) -> Venda {
        Venda {
            id: 0,
            number: String::new(),
            date: String::new(),
            ts: 0,
            client: None,
            payment: payment.into(),
            discount: 80,
            received,
            status: String::new(),
            lines: vec![LinhaVenda { item: Some(1), description: "ignorado".into(), qty, unit: String::new(), price: 1890 }, LinhaVenda { item: Some(2), description: String::new(), qty: 1.0, unit: String::new(), price: 300 }],
            total: 0,
        }
    }

    #[test]
    fn venda_em_dinheiro_baixa_estoque_e_entra_recebida() {
        let c = banco();
        // 2 × 18,90 + 3,00 − 0,80 = 40,00
        assert!(finalizar(&c, &venda("dinheiro", 3999, 2.0), "2026-12-08").unwrap_err().contains("menor que o total"));
        let id = finalizar(&c, &venda("dinheiro", 5000, 2.0), "2026-12-08").unwrap();
        let lista = vendas(&c, Some("2026-12-08")).unwrap();
        let v = &lista[0];
        assert_eq!((v.id, v.number.as_str(), v.total, v.received, v.lines[0].description.as_str()), (id, "V2026-0001", 4000, 5000, "Café 500 g"));
        assert_eq!(saldo_de(&c, 1).unwrap(), 3.0, "serviço não mexe no estoque");
        let (amount, due, paid, desc): (i64, String, String, String) = c.query_row("SELECT amount, due, paid, description FROM op_entries", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap();
        assert_eq!((amount, due.as_str(), paid.as_str()), (4000, "2026-12-08", "2026-12-08"));
        assert_eq!(desc, "Venda V2026-0001 (PDV · dinheiro)");
        assert!(vendas(&c, Some("2026-12-07")).unwrap().is_empty());

        cancelar(&c, id, "2026-12-08").unwrap();
        assert_eq!(saldo_de(&c, 1).unwrap(), 5.0);
        let n: i64 = c.query_row("SELECT COUNT(*) FROM op_entries", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
        assert!(cancelar(&c, id, "2026-12-08").is_err());
        assert_eq!(vendas(&c, None).unwrap()[0].status, "cancelada");
    }

    #[test]
    fn recusas_nao_gravam_nada() {
        let c = banco();
        assert!(finalizar(&c, &venda("pix", 0, 6.0), "2026-12-08").unwrap_err().contains("Saldo insuficiente de Café 500 g: há 5"));
        assert!(finalizar(&c, &venda("cheque", 0, 1.0), "2026-12-08").unwrap_err().contains("Forma"));
        let mut v = venda("pix", 0, 1.0);
        v.lines[0].item = None;
        assert!(finalizar(&c, &v, "2026-12-08").unwrap_err().contains("catálogo"));
        let mut v = venda("pix", 0, 1.0);
        v.discount = 999_999;
        assert!(finalizar(&c, &v, "2026-12-08").is_err());
        assert!(finalizar(&c, &Venda { lines: vec![], ..venda("pix", 0, 1.0) }, "2026-12-08").unwrap_err().contains("vazio"));
        assert!(vendas(&c, None).unwrap().is_empty());
        assert_eq!(saldo_de(&c, 1).unwrap(), 5.0);
        // Pix: recebido = total, sem troco
        finalizar(&c, &venda("pix", 0, 1.0), "2026-12-08").unwrap();
        let lista = vendas(&c, None).unwrap();
        assert_eq!((lista[0].total, lista[0].received), (2110, 2110));
        assert_eq!(proximo_numero(&c, 2026).unwrap(), "V2026-0002");
    }
}
