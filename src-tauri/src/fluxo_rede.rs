//! Fluxo em equipe (decisão #233): um quadro compartilhado com os membros de um servidor do Arauto.
//!
//! Nada aqui abre conexão: as mudanças viram eventos assinados do Arauto (`arauto_eventos.rs`, tipo `fluxo`, escopo = id
//! do compartilhamento) e viajam pelo transporte dele (`arauto_rede.rs`).
//!
//! O que viaja são **células**: (tipo, uid, campo) → valor. `mutando` compara o quadro antes e depois de cada comando e
//! registra só a diferença. Cada célula segue "o último vence" (horário, autor) em `fluxo_cells`; `apagado` é definitivo.
//! As tabelas do quadro são uma projeção das células (`projetar`): a ordem em que os eventos chegam não muda o resultado.
use crate::arauto::{agora_ms, eu, id_ok, novo_id};
use crate::arauto_eventos::{self as ev, Estado, Evento};
use crate::fluxo;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS fluxo_shares(id TEXT PRIMARY KEY, server TEXT NOT NULL, owner TEXT NOT NULL,
  board INTEGER REFERENCES fluxo_boards(id) ON DELETE SET NULL, estado TEXT NOT NULL DEFAULT 'ativo', fim TEXT,
  sujo INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS fluxo_cells(share TEXT NOT NULL REFERENCES fluxo_shares(id) ON DELETE CASCADE, tipo TEXT NOT NULL,
  uid TEXT NOT NULL, campo TEXT NOT NULL, valor TEXT NOT NULL, ts INTEGER NOT NULL, author TEXT NOT NULL,
  PRIMARY KEY(share, tipo, uid, campo)) WITHOUT ROWID;
";

/// Tabelas que ganham `uid` (o id que vale em todos os computadores). Vazio até o quadro ser compartilhado.
pub const COM_UID: [&str; 9] =
    ["fluxo_lists", "fluxo_cards", "fluxo_labels", "fluxo_members", "fluxo_checklists", "fluxo_check_items", "fluxo_comments", "fluxo_attachments", "fluxo_activity"];

/// Folga entre duas chaves de ordem vizinhas: cabem 32 inserções seguidas no mesmo ponto antes de renumerar.
const PASSO: i64 = 1 << 32;
const MAX_ORDEM: i64 = 1 << 60;
/// Corpo de um evento (o limite do Arauto é 200 mil bytes).
const MAX_PARTE: usize = 120_000;
const MAX_CELULA: usize = 190_000;
const QUADRO: &str = "quadro";

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

type Chave = (String, String, String);
type Celulas = BTreeMap<Chave, Value>;

// ---------------------------------------------------------------- retrato do quadro

/// O quadro em células, mais a ordem dos itens de cada lugar (a posição vira chave de ordem só na diferença).
#[derive(Default, Debug)]
struct Retrato {
    cel: Celulas,
    /// (tipo, uid de onde está) → uids em ordem
    ordem: BTreeMap<(String, String), Vec<String>>,
    /// checklist, comentário… → cartão; item → checklist (para não mandar "apagado" de quem caiu junto com o pai)
    pai: HashMap<(String, String), (String, String)>,
}

impl Retrato {
    fn por(&mut self, tipo: &str, uid: &str, campo: &str, v: Value) {
        self.cel.insert((tipo.into(), uid.into(), campo.into()), v);
    }
    fn em_ordem(&mut self, tipo: &str, onde: &str, uid: &str) {
        self.ordem.entry((tipo.into(), onde.into())).or_default().push(uid.into());
    }
    fn itens(&self) -> BTreeSet<(String, String)> {
        self.cel.keys().map(|(t, u, _)| (t.clone(), u.clone())).collect()
    }
}

/// Linhas do quadro em cada tabela (tabelas fixas, sem SQL vindo de fora).
fn do_quadro(tabela: &str) -> &'static str {
    match tabela {
        "fluxo_lists" | "fluxo_labels" | "fluxo_members" | "fluxo_activity" => "board = ?1",
        "fluxo_cards" => "list IN (SELECT id FROM fluxo_lists WHERE board = ?1)",
        "fluxo_check_items" => "checklist IN (SELECT k.id FROM fluxo_checklists k JOIN fluxo_cards c ON c.id = k.card JOIN fluxo_lists l ON l.id = c.list WHERE l.board = ?1)",
        _ => "card IN (SELECT c.id FROM fluxo_cards c JOIN fluxo_lists l ON l.id = c.list WHERE l.board = ?1)",
    }
}

fn garantir_uids(c: &Connection, board: i64) -> Result<(), String> {
    for t in COM_UID {
        // o que se lista por hora começa pelo número da linha: no mesmo segundo, a ordem é a de quem escreveu e, entre duas
        // pessoas, a mesma em todos os computadores (o `id` local não serve para desempatar)
        let novo = if ["fluxo_comments", "fluxo_attachments", "fluxo_activity"].contains(&t) { "printf('%08x', id & 0xffffffff) || lower(hex(randomblob(12)))" } else { "lower(hex(randomblob(16)))" };
        c.execute(&format!("UPDATE {t} SET uid = {novo} WHERE uid = '' AND {}", do_quadro(t)), [board]).map_err(es)?;
    }
    Ok(())
}

fn linhas<T>(c: &Connection, sql: &str, board: i64, f: impl FnMut(&rusqlite::Row) -> rusqlite::Result<T>) -> Result<Vec<T>, String> {
    let mut st = c.prepare(sql).map_err(es)?;
    let v = st.query_map([board], f).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    Ok(v)
}

fn link(s: &str) -> bool {
    s.starts_with("https://") || s.starts_with("http://")
}

type L3 = (String, String, String);

fn retrato(c: &Connection, board: i64) -> Result<Retrato, String> {
    garantir_uids(c, board)?;
    let mut r = Retrato::default();
    let (t, bg): (String, String) = c.query_row("SELECT title, bg FROM fluxo_boards WHERE id=?1", [board], |x| Ok((x.get(0)?, x.get(1)?))).map_err(es)?;
    r.por(QUADRO, QUADRO, "titulo", json!(t));
    r.por(QUADRO, QUADRO, "fundo", json!(bg));
    for (u, t, a) in linhas(c, "SELECT uid, title, archived FROM fluxo_lists WHERE board=?1 ORDER BY pos, id", board, |x| Ok((x.get::<_, String>(0)?, x.get::<_, String>(1)?, x.get::<_, bool>(2)?)))? {
        r.por("lista", &u, "titulo", json!(t));
        r.por("lista", &u, "arquivado", json!(a));
        r.em_ordem("lista", QUADRO, &u);
    }
    for (u, cor, n) in linhas::<L3>(c, "SELECT uid, color, name FROM fluxo_labels WHERE board=?1 ORDER BY pos, id", board, |x| Ok((x.get(0)?, x.get(1)?, x.get(2)?)))? {
        r.por("etiqueta", &u, "cor", json!(cor));
        r.por("etiqueta", &u, "nome", json!(n));
        r.em_ordem("etiqueta", QUADRO, &u);
    }
    for (u, n, k) in linhas::<L3>(c, "SELECT uid, name, npub FROM fluxo_members WHERE board=?1 ORDER BY ts, id", board, |x| Ok((x.get(0)?, x.get(1)?, x.get(2)?)))? {
        r.por("pessoa", &u, "nome", json!(n));
        r.por("pessoa", &u, "npub", json!(k));
    }
    let sql = "SELECT c.uid, l.uid, c.title, c.notes, c.start, c.due, c.cover, c.done, c.archived, c.ts
               FROM fluxo_cards c JOIN fluxo_lists l ON l.id = c.list WHERE l.board=?1 ORDER BY c.pos, c.id";
    let cartoes = linhas(c, sql, board, |x| {
        let s = |i: usize| x.get::<_, String>(i);
        Ok(([s(0)?, s(1)?, s(2)?, s(3)?, s(4)?, s(5)?, s(6)?], x.get::<_, bool>(7)?, x.get::<_, bool>(8)?, x.get::<_, i64>(9)?))
    })?;
    for ([u, lista, titulo, notas, inicio, prazo, capa], feito, arq, ts) in cartoes {
        for (campo, v) in [("lista", &lista), ("titulo", &titulo), ("notas", &notas), ("inicio", &inicio), ("prazo", &prazo), ("capa", &capa)] {
            r.por("cartao", &u, campo, json!(v));
        }
        r.por("cartao", &u, "feito", json!(feito));
        r.por("cartao", &u, "arquivado", json!(arq));
        r.por("cartao", &u, "criado", json!(ts));
        r.em_ordem("cartao", &lista, &u);
    }
    for (tab, col, alvo, prefixo) in [("fluxo_card_labels", "label", "fluxo_labels", "etiqueta"), ("fluxo_card_members", "member", "fluxo_members", "pessoa")] {
        let sql = format!("SELECT c.uid, a.uid FROM {tab} x JOIN fluxo_cards c ON c.id = x.card JOIN {alvo} a ON a.id = x.{col} JOIN fluxo_lists l ON l.id = c.list WHERE l.board=?1");
        for (u, a) in linhas(c, &sql, board, |x| Ok((x.get::<_, String>(0)?, x.get::<_, String>(1)?)))? {
            r.por("cartao", &u, &format!("{prefixo}:{a}"), json!(true));
        }
    }
    let sql = "SELECT k.uid, c.uid, k.title FROM fluxo_checklists k JOIN fluxo_cards c ON c.id = k.card JOIN fluxo_lists l ON l.id = c.list WHERE l.board=?1 ORDER BY k.pos, k.id";
    for (u, cartao, t) in linhas::<L3>(c, sql, board, |x| Ok((x.get(0)?, x.get(1)?, x.get(2)?)))? {
        r.por("checklist", &u, "cartao", json!(cartao));
        r.por("checklist", &u, "titulo", json!(t));
        r.em_ordem("checklist", &cartao, &u);
        r.pai.insert(("checklist".into(), u), ("cartao".into(), cartao));
    }
    let sql = "SELECT i.uid, k.uid, i.text, i.done FROM fluxo_check_items i JOIN fluxo_checklists k ON k.id = i.checklist JOIN fluxo_cards c ON c.id = k.card
               JOIN fluxo_lists l ON l.id = c.list WHERE l.board=?1 ORDER BY i.pos, i.id";
    for ((u, k, t), f) in linhas::<(L3, bool)>(c, sql, board, |x| Ok(((x.get(0)?, x.get(1)?, x.get(2)?), x.get(3)?)))? {
        r.por("item", &u, "checklist", json!(k));
        r.por("item", &u, "titulo", json!(t));
        r.por("item", &u, "feito", json!(f));
        r.em_ordem("item", &k, &u);
        r.pai.insert(("item".into(), u), ("checklist".into(), k));
    }
    for (tipo, tab, a, b) in [("comentario", "fluxo_comments", "author", "text"), ("anexo", "fluxo_attachments", "name", "target"), ("atividade", "fluxo_activity", "author", "text")] {
        let sql = format!("SELECT x.uid, c.uid, x.{a}, x.{b}, x.ts FROM {tab} x JOIN fluxo_cards c ON c.id = x.card JOIN fluxo_lists l ON l.id = c.list WHERE l.board=?1");
        for ((u, cartao, p), q, ts) in linhas::<(L3, String, i64)>(c, &sql, board, |x| Ok(((x.get(0)?, x.get(1)?, x.get(2)?), x.get(3)?, x.get(4)?)))? {
            // arquivo local: só o nome viaja; o caminho neste disco nunca sai daqui
            let q = if tipo == "anexo" && !link(&q) { String::new() } else { q };
            r.por(tipo, &u, "dados", json!([cartao, p, q, ts]));
            r.pai.insert((tipo.into(), u), ("cartao".into(), cartao));
        }
    }
    Ok(r)
}

// ---------------------------------------------------------------- ordem

/// Índices da maior subsequência crescente de `v` (os itens que podem ficar com a chave que têm).
fn maior_crescente(v: &[Option<(i64, &str)>]) -> Vec<usize> {
    let mut pilhas: Vec<usize> = Vec::new();
    let mut antes: Vec<Option<usize>> = vec![None; v.len()];
    for (i, x) in v.iter().enumerate() {
        if x.is_none() {
            continue;
        }
        let p = pilhas.partition_point(|&j| v[j] < *x);
        antes[i] = p.checked_sub(1).map(|q| pilhas[q]);
        if p == pilhas.len() {
            pilhas.push(i);
        } else {
            pilhas[p] = i;
        }
    }
    let mut out = Vec::new();
    let mut k = pilhas.last().copied();
    while let Some(i) = k {
        out.push(i);
        k = antes[i];
    }
    out.reverse();
    out
}

/// Chaves novas para que `seq` fique nesta ordem, mexendo no mínimo de itens. Sem folga entre vizinhos, renumera tudo.
fn chaves(seq: &[(String, Option<i64>)]) -> Vec<(String, i64)> {
    let fixos = maior_crescente(&seq.iter().map(|(u, o)| o.map(|o| (o, u.as_str()))).collect::<Vec<_>>());
    let tudo = || seq.iter().enumerate().map(|(i, (u, _))| (u.clone(), PASSO * (i as i64 + 1))).collect::<Vec<_>>();
    let ord = |i: usize| seq[i].1.unwrap_or(0);
    let mut out = Vec::new();
    let mut ini = 0usize;
    for k in 0..=fixos.len() {
        let fim = fixos.get(k).copied().unwrap_or(seq.len());
        let n = (fim - ini) as i64;
        if n > 0 {
            let esq = k.checked_sub(1).map(|q| ord(fixos[q]));
            let dir = fixos.get(k).map(|&i| ord(i));
            let (base, passo) = match (esq, dir) {
                (Some(a), Some(b)) => (a, (b - a) / (n + 1)),
                (Some(a), None) => (a, PASSO),
                (None, Some(b)) => (b - PASSO * (n + 1), PASSO),
                (None, None) => (0, PASSO),
            };
            if passo < 1 || base.abs() > MAX_ORDEM - PASSO * (n + 1) {
                return tudo();
            }
            out.extend((0..n).map(|j| (seq[ini + j as usize].0.clone(), base + passo * (j + 1))));
        }
        ini = fim + 1;
    }
    out
}

// ---------------------------------------------------------------- diferença

/// O que mudou entre dois retratos. `ordem_de` lê a chave de ordem atual; `da_equipe` são as pessoas que vêm do servidor
/// (o nome delas já é do Arauto, não viaja de novo).
fn diferenca(antes: &Retrato, depois: &Retrato, ordem_de: &HashMap<(String, String), i64>, da_equipe: &BTreeSet<String>) -> Celulas {
    let mut d = Celulas::new();
    for (k, v) in &depois.cel {
        if antes.cel.get(k) != Some(v) && !(k.0 == "pessoa" && da_equipe.contains(&k.1)) {
            d.insert(k.clone(), v.clone());
        }
    }
    let (ia, id) = (antes.itens(), depois.itens());
    for (t, u, campo) in antes.cel.keys() {
        // etiqueta ou pessoa que saiu do cartão (se a própria etiqueta foi apagada, o "apagado" dela já diz tudo)
        if let Some((tipo, alvo)) = campo.split_once(':') {
            if id.contains(&(t.clone(), u.clone())) && id.contains(&(tipo.to_string(), alvo.to_string())) && !depois.cel.contains_key(&(t.clone(), u.clone(), campo.clone())) {
                d.insert((t.clone(), u.clone(), campo.clone()), json!(false));
            }
        }
    }
    for k in ia.difference(&id) {
        let pai_vivo = antes.pai.get(k).map_or(true, |p| id.contains(p));
        if pai_vivo && k.0 != "atividade" && !(k.0 == "pessoa" && da_equipe.contains(&k.1)) {
            d.insert((k.0.clone(), k.1.clone(), "apagado".into()), json!(true));
        }
    }
    for (k, seq) in &depois.ordem {
        if antes.ordem.get(k) == Some(seq) {
            continue;
        }
        let com: Vec<(String, Option<i64>)> = seq.iter().map(|u| (u.clone(), ordem_de.get(&(k.0.clone(), u.clone())).copied())).collect();
        for (u, o) in chaves(&com) {
            d.insert((k.0.clone(), u, "ordem".into()), json!(o));
        }
    }
    d
}

fn partes(d: Celulas) -> Result<Vec<Value>, String> {
    let (mut out, mut atual, mut n) = (Vec::new(), Vec::new(), 0usize);
    for ((t, u, campo), v) in d {
        let cel = json!([t, u, campo, v]);
        let tam = cel.to_string().len() + 1;
        if tam > MAX_CELULA {
            return Err("Texto longo demais para um quadro compartilhado. Divida a descrição em partes menores.".into());
        }
        if n + tam > MAX_PARTE && !atual.is_empty() {
            out.push(json!({ "op": "mudar", "c": std::mem::take(&mut atual) }));
            n = 0;
        }
        n += tam;
        atual.push(cel);
    }
    if !atual.is_empty() {
        out.push(json!({ "op": "mudar", "c": atual }));
    }
    Ok(out)
}

// ---------------------------------------------------------------- compartilhamento

#[derive(Debug, Clone, PartialEq)]
struct Share {
    id: String,
    server: String,
    owner: String,
}

/// Compartilhamento ativo do quadro.
fn ativo(c: &Connection, board: i64) -> Result<Option<Share>, String> {
    c.query_row("SELECT id, server, owner FROM fluxo_shares WHERE board=?1 AND estado='ativo'", [board], |r| Ok(Share { id: r.get(0)?, server: r.get(1)?, owner: r.get(2)? })).optional().map_err(es)
}

/// O que a tela mostra de um quadro compartilhado.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Compartilhado {
    pub id: String,
    pub server: String,
    pub server_name: String,
    pub owner_name: String,
    /// fui eu que compartilhei
    pub mine: bool,
}

pub fn info(c: &Connection, board: i64) -> Result<Option<Compartilhado>, String> {
    let Some(s) = ativo(c, board)? else { return Ok(None) };
    let me = eu(c).map_err(es)?;
    let server_name = c.query_row("SELECT name FROM ar_servers WHERE id=?1", [&s.server], |r| r.get(0)).optional().map_err(es)?.unwrap_or_default();
    let owner_name = nome_no_servidor(c, &s.server, &s.owner, &me)?.unwrap_or_else(|| "Alguém".into());
    Ok(Some(Compartilhado { mine: s.owner == me, id: s.id, server: s.server, server_name, owner_name }))
}

/// Nome do membro como aparece no quadro. "Você" é o nome de quem não preencheu a Conta: no computador dos outros seria enganoso.
fn nome_no_servidor(c: &Connection, server: &str, membro: &str, me: &str) -> Result<Option<String>, String> {
    let n: Option<String> = c.query_row("SELECT name FROM ar_members WHERE server=?1 AND id=?2", params![server, membro], |r| r.get(0)).optional().map_err(es)?;
    Ok(n.map(|n| if n == "Você" && membro != me { "Alguém".into() } else { n }))
}

pub fn equipe(c: &Connection, server: &str) -> Result<BTreeSet<String>, String> {
    let mut st = c.prepare("SELECT id FROM ar_members WHERE server=?1").map_err(es)?;
    let v = st.query_map([server], |r| r.get(0)).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    Ok(v)
}

/// Os membros do servidor são membros do quadro (para atribuir cartões). Devolve se entrou alguém novo.
fn garantir_equipe(c: &Connection, s: &Share, board: i64) -> Result<bool, String> {
    let me = eu(c).map_err(es)?;
    let mut novo = false;
    for m in equipe(c, &s.server)? {
        let nome = nome_no_servidor(c, &s.server, &m, &me)?.unwrap_or_default();
        let n = c.execute("UPDATE fluxo_members SET name=?3 WHERE board=?1 AND uid=?2", params![board, m, nome]).map_err(es)?;
        if n == 0 {
            c.execute("INSERT INTO fluxo_members(board, name, ts, uid) VALUES(?1, ?2, ?3, ?4)", params![board, nome, agora_ms() / 1000, m]).map_err(es)?;
            novo = true;
        }
    }
    Ok(novo)
}

/// Antes de mostrar um quadro: quem entrou no servidor depois já aparece, com os cartões que lhe atribuíram.
pub fn atualizar_equipe(c: &Connection, board: i64) -> Result<(), String> {
    if let Some(s) = ativo(c, board)? {
        if garantir_equipe(c, &s, board)? {
            projetar(c, &s, false)?;
        }
    }
    Ok(())
}

/// Pessoa do servidor não sai do quadro sozinha (ela voltaria na próxima leitura).
pub fn pode_tirar(c: &Connection, membro: i64) -> Result<(), String> {
    let r: Option<(i64, String)> = c.query_row("SELECT board, uid FROM fluxo_members WHERE id=?1", [membro], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(es)?;
    if let Some((board, uid)) = r {
        if let Some(s) = ativo(c, board)? {
            if equipe(c, &s.server)?.contains(&uid) {
                return Err("Quem está no servidor do Arauto faz parte do quadro compartilhado.".into());
            }
        }
    }
    Ok(())
}

/// Meu uid de membro no quadro (compartilhado: o id do Arauto).
pub fn meu_uid(c: &Connection, board: i64) -> Result<Option<String>, String> {
    Ok(match ativo(c, board)? {
        Some(_) => Some(eu(c).map_err(es)?),
        None => None,
    })
}

fn ordens(c: &Connection, share: &str) -> Result<HashMap<(String, String), i64>, String> {
    let mut st = c.prepare("SELECT tipo, uid, valor FROM fluxo_cells WHERE share=?1 AND campo='ordem'").map_err(es)?;
    let v = st
        .query_map([share], |r| Ok(((r.get::<_, String>(0)?, r.get::<_, String>(1)?), r.get::<_, String>(2)?)))
        .map_err(es)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(es)?;
    Ok(v.into_iter().filter_map(|(k, v)| v.parse().ok().map(|o| (k, o))).collect())
}

fn registrar(c: &Connection, s: &Share, corpo: Value) -> Result<Evento, String> {
    let e = ev::registrar(c, &s.server, "fluxo", None, &s.id, corpo)?;
    ev::aplicar_local(c, &e)?;
    Ok(e)
}

fn registrar_mudanca(c: &Connection, s: &Share, antes: &Retrato, depois: &Retrato) -> Result<bool, String> {
    let d = diferenca(antes, depois, &ordens(c, &s.id)?, &equipe(c, &s.server)?);
    let p = partes(d)?;
    let mudou = !p.is_empty();
    for corpo in p {
        registrar(c, s, corpo)?;
    }
    // o que é meu já está nas tabelas: nada a projetar
    c.execute("UPDATE fluxo_shares SET sujo=0 WHERE id=?1", [&s.id]).map_err(es)?;
    Ok(mudou)
}

/// Roda um comando do Fluxo; se o quadro está compartilhado, registra o que mudou na mesma transação.
/// Devolve também se há algo novo para a rede levar.
pub fn mutando<T>(c: &Connection, board: Option<i64>, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<(T, bool), String> {
    let s = match board {
        Some(b) => ativo(c, b)?.map(|s| (b, s)),
        None => None,
    };
    let Some((b, s)) = s else { return Ok((f(c)?, false)) };
    let tx = c.unchecked_transaction().map_err(es)?;
    let antes = retrato(&tx, b)?;
    let r = f(&tx)?;
    let mudou = registrar_mudanca(&tx, &s, &antes, &retrato(&tx, b)?)?;
    tx.commit().map_err(es)?;
    Ok((r, mudou))
}

/// Compartilha o quadro com os membros do servidor. É a única forma de um quadro sair do computador.
pub fn compartilhar(c: &Connection, board: i64, server: &str) -> Result<(), String> {
    crate::arauto::servidor_existe(c, server)?;
    let n: i64 = c.query_row("SELECT COUNT(*) FROM fluxo_boards WHERE id=?1", [board], |r| r.get(0)).map_err(es)?;
    if n == 0 {
        return Err("Quadro não encontrado.".into());
    }
    if ativo(c, board)?.is_some() {
        return Err("Este quadro já está compartilhado. Pare de compartilhar antes de escolher outro servidor.".into());
    }
    let me = eu(c).map_err(es)?;
    let tx = c.unchecked_transaction().map_err(es)?;
    let s = Share { id: novo_id(), server: server.to_string(), owner: me.clone() };
    tx.execute("INSERT INTO fluxo_shares(id, server, owner, board) VALUES(?1, ?2, ?3, ?4)", params![s.id, s.server, s.owner, board]).map_err(es)?;
    // quem criou o quadro é o primeiro membro, sem uid: passa a ser eu no servidor, e os cartões atribuídos continuam comigo
    tx.execute(
        "UPDATE fluxo_members SET uid=?2 WHERE id=(SELECT id FROM fluxo_members WHERE board=?1 ORDER BY ts, id LIMIT 1) AND uid=''
         AND NOT EXISTS(SELECT 1 FROM fluxo_members WHERE board=?1 AND uid=?2)",
        params![board, me],
    )
    .map_err(es)?;
    registrar(&tx, &s, json!({ "op": "abrir" }))?;
    registrar_mudanca(&tx, &s, &Retrato::default(), &retrato(&tx, board)?)?;
    garantir_equipe(&tx, &s, board)?;
    tx.commit().map_err(es)
}

/// Para de compartilhar: quem compartilhou encerra para todos; um membro só sai. O quadro continua aqui, só local.
/// Devolve se há algo para a rede levar.
pub fn parar(c: &Connection, board: i64) -> Result<bool, String> {
    let Some(s) = ativo(c, board)? else { return Err("Este quadro não está compartilhado.".into()) };
    let meu = s.owner == eu(c).map_err(es)?;
    let tx = c.unchecked_transaction().map_err(es)?;
    if meu {
        registrar(&tx, &s, json!({ "op": "parar" }))?;
        tx.execute("UPDATE fluxo_shares SET sujo=0 WHERE id=?1", [&s.id]).map_err(es)?;
    } else {
        tx.execute("UPDATE fluxo_shares SET estado='saiu', sujo=0 WHERE id=?1", [&s.id]).map_err(es)?;
    }
    tx.execute("DELETE FROM fluxo_cells WHERE share=?1", [&s.id]).map_err(es)?;
    tx.commit().map_err(es)?;
    Ok(meu)
}

/// Exclui o quadro deste computador, encerrando (ou deixando) o compartilhamento antes.
pub fn excluir(c: &Connection, board: i64) -> Result<bool, String> {
    let avisar = if ativo(c, board)?.is_some() { parar(c, board)? } else { false };
    fluxo::board_delete(c, board)?;
    Ok(avisar)
}

/// Servidor apagado deste computador: os quadros dele viram cópias locais.
pub fn esquecer_servidor(c: &Connection, server: &str) -> Result<(), String> {
    c.execute("DELETE FROM fluxo_shares WHERE server=?1", [server]).map_err(es).map(|_| ())
}

/// O que a sincronização pode mandar deste escopo a um membro do servidor.
#[derive(Debug, PartialEq)]
pub enum Envio {
    Nada,
    Tudo,
    /// compartilhamento encerrado: só o aviso de fim, nunca mais o conteúdo
    SoFim(String),
}

pub fn envio(c: &Connection, server: &str, escopo: &str) -> Result<Envio, String> {
    let r: Option<Option<String>> = c.query_row("SELECT fim FROM fluxo_shares WHERE id=?1 AND server=?2", params![escopo, server], |r| r.get(0)).optional().map_err(es)?;
    Ok(match r {
        None => Envio::Nada,
        Some(None) => Envio::Tudo,
        Some(Some(id)) => Envio::SoFim(id),
    })
}

// ---------------------------------------------------------------- receber

fn texto_curto(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string()
}

/// Valor aceito para a célula, já limpo; `None` = ignora (campo desconhecido ou valor inválido). Não depende do que está
/// no banco: todos os computadores decidem igual.
fn limpar(tipo: &str, campo: &str, v: &Value) -> Option<Value> {
    let s = v.as_str();
    let titulo = || s.map(|s| texto_curto(s, 300)).filter(|s| !s.is_empty()).map(Value::from);
    let um_de = |l: &[&str]| s.filter(|s| l.contains(s)).map(Value::from);
    let id = || s.filter(|s| id_ok(s)).map(Value::from);
    let sim_nao = || v.as_bool().map(Value::from);
    match (tipo, campo) {
        (QUADRO, "titulo") => titulo(),
        (QUADRO, "fundo") => s.filter(|s| fluxo::fundo_valido(s)).map(Value::from),
        (QUADRO, _) => None,
        ("lista" | "etiqueta" | "pessoa" | "cartao" | "checklist" | "item" | "comentario" | "anexo", "apagado") => v.as_bool().filter(|b| *b).map(Value::from),
        ("lista" | "etiqueta" | "cartao" | "checklist" | "item", "ordem") => v.as_i64().filter(|o| o.abs() <= MAX_ORDEM).map(Value::from),
        ("lista" | "cartao" | "checklist" | "item", "titulo") => titulo(),
        ("lista" | "cartao", "arquivado") | ("cartao" | "item", "feito") => sim_nao(),
        ("etiqueta", "cor") => um_de(fluxo::COLORS),
        ("etiqueta", "nome") => s.map(|s| Value::from(texto_curto(s, 120))),
        ("pessoa", "nome") => titulo(),
        ("pessoa", "npub") => s.filter(|s| s.is_empty() || (s.starts_with("npub1") && s.len() <= 120 && s.chars().all(|c| c.is_ascii_alphanumeric()))).map(Value::from),
        ("cartao", "lista") | ("checklist", "cartao") | ("item", "checklist") => id(),
        ("cartao", "notas") => s.filter(|s| s.len() <= 100_000).map(|s| Value::from(s.chars().filter(|c| !c.is_control() || *c == '\n' || *c == '\t').collect::<String>())),
        ("cartao", "inicio" | "prazo") => s.filter(|s| fluxo::valid_date(s)).map(Value::from),
        ("cartao", "capa") => um_de(fluxo::COVERS),
        ("cartao", "criado") => v.as_i64().map(Value::from),
        ("cartao", c) => c.split_once(':').filter(|(t, u)| ["etiqueta", "pessoa"].contains(t) && id_ok(u)).and_then(|_| sim_nao()),
        ("comentario" | "anexo" | "atividade", "dados") => {
            let a = v.as_array().filter(|a| a.len() == 4)?;
            let (cartao, p, q, ts) = (a[0].as_str().filter(|s| id_ok(s))?, a[1].as_str()?, a[2].as_str()?, a[3].as_i64()?);
            let p = texto_curto(p, 300);
            let q: String = match tipo {
                "comentario" if q.len() <= 16_000 && !q.trim().is_empty() => q.chars().filter(|c| !c.is_control() || *c == '\n' || *c == '\t').collect(),
                "atividade" => texto_curto(q, 1000),
                "anexo" if q.is_empty() || (link(q) && q.len() <= 2000 && !q.chars().any(|c| c.is_whitespace() || c.is_control())) => q.into(),
                _ => return None,
            };
            Some(json!([cartao, p, q, ts]))
        }
        _ => None,
    }
}

/// Aplica um evento `fluxo` (meu ou recebido; a assinatura já foi conferida).
pub fn aplicar(c: &Connection, e: &Evento, b: &Value) -> Result<Estado, String> {
    let canal: i64 = c.query_row("SELECT COUNT(*) FROM ar_channels WHERE id=?1", [&e.scope], |r| r.get(0)).map_err(es)?;
    if !id_ok(&e.scope) || e.channel.is_some() || canal > 0 {
        return Ok(Estado::Recusado);
    }
    let s: Option<(String, String, String)> =
        c.query_row("SELECT server, owner, estado FROM fluxo_shares WHERE id=?1", [&e.scope], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional().map_err(es)?;
    let op = b["op"].as_str().unwrap_or("");
    let Some((server, owner, estado)) = s else {
        return match op {
            "abrir" => {
                c.execute("INSERT INTO fluxo_shares(id, server, owner, sujo) VALUES(?1, ?2, ?3, 1)", params![e.scope, e.server, e.author]).map_err(es)?;
                Ok(Estado::Feito)
            }
            "mudar" | "parar" => Ok(Estado::Pendente),
            _ => Ok(Estado::Recusado),
        };
    };
    if server != e.server || (op != "mudar" && owner != e.author) {
        return Ok(Estado::Recusado);
    }
    match op {
        "abrir" => {}
        "mudar" if estado != "ativo" => {} // a cópia daqui já é só deste computador
        "mudar" => {
            let mut st = c
                .prepare_cached(
                    "INSERT INTO fluxo_cells(share, tipo, uid, campo, valor, ts, author) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)
                     ON CONFLICT(share, tipo, uid, campo) DO UPDATE SET valor=excluded.valor, ts=excluded.ts, author=excluded.author
                     WHERE (excluded.ts, excluded.author) > (ts, author)",
                )
                .map_err(es)?;
            for x in b["c"].as_array().map(Vec::as_slice).unwrap_or_default() {
                let (Some(t), Some(u), Some(campo)) = (x[0].as_str(), x[1].as_str(), x[2].as_str()) else { continue };
                if !(id_ok(u) || (t == QUADRO && u == QUADRO)) {
                    continue;
                }
                if let Some(v) = limpar(t, campo, &x[3]) {
                    st.execute(params![e.scope, t, u, campo, v.to_string(), e.ts, e.author]).map_err(es)?;
                }
            }
            c.execute("UPDATE fluxo_shares SET sujo=1 WHERE id=?1", [&e.scope]).map_err(es)?;
        }
        "parar" => {
            // ainda passa uma vez pela projeção: o que chegou junto aparece antes de a cópia se soltar
            c.execute("UPDATE fluxo_shares SET fim=?2, sujo=1, estado=CASE estado WHEN 'ativo' THEN 'parado' ELSE estado END WHERE id=?1", params![e.scope, e.id]).map_err(es)?;
        }
        _ => return Ok(Estado::Recusado),
    }
    Ok(Estado::Feito)
}

/// Depois de um lote da rede: refaz os quadros que mudaram.
pub fn projetar_mudados(c: &Connection) -> Result<(), String> {
    let mut st = c.prepare("SELECT id, server, owner, estado FROM fluxo_shares WHERE sujo=1 AND estado<>'saiu'").map_err(es)?;
    let l: Vec<(Share, String)> =
        st.query_map([], |r| Ok((Share { id: r.get(0)?, server: r.get(1)?, owner: r.get(2)? }, r.get(3)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    for (s, estado) in l {
        projetar(c, &s, estado == "ativo")?;
        if estado != "ativo" {
            c.execute("DELETE FROM fluxo_cells WHERE share=?1", [&s.id]).map_err(es)?;
        }
        c.execute("UPDATE fluxo_shares SET sujo=0 WHERE id=?1", [&s.id]).map_err(es)?;
    }
    Ok(())
}

// ---------------------------------------------------------------- projeção: células → tabelas do Fluxo

struct Item {
    campos: HashMap<String, Value>,
    /// quem escreveu `dados` (comentário, anexo, atividade)
    autor: String,
}

impl Item {
    fn s(&self, k: &str) -> &str {
        self.campos.get(k).and_then(Value::as_str).unwrap_or("")
    }
    fn b(&self, k: &str) -> bool {
        self.campos.get(k).and_then(Value::as_bool).unwrap_or(false)
    }
    fn n(&self, k: &str) -> i64 {
        self.campos.get(k).and_then(Value::as_i64).unwrap_or(0)
    }
}

type Itens = BTreeMap<String, Item>;

/// uid → id local das linhas do quadro nessa tabela.
fn ids_de(c: &Connection, tabela: &str, board: i64) -> Result<HashMap<String, i64>, String> {
    Ok(linhas(c, &format!("SELECT uid, id FROM {tabela} WHERE uid <> '' AND {}", do_quadro(tabela)), board, |r| Ok((r.get(0)?, r.get(1)?)))?.into_iter().collect())
}

/// Itens vivos agrupados por onde estão, na ordem (chave, uid): devolve uid → posição.
fn posicoes<'a>(vivos: impl Iterator<Item = (&'a String, &'a Item)>, onde: &str) -> HashMap<String, i64> {
    let mut g: BTreeMap<String, Vec<(i64, String)>> = BTreeMap::new();
    for (u, i) in vivos {
        g.entry(i.s(onde).to_string()).or_default().push((i.n("ordem"), u.clone()));
    }
    let mut out = HashMap::new();
    for (_, mut l) in g {
        l.sort();
        out.extend(l.into_iter().enumerate().map(|(p, (_, u))| (u, p as i64)));
    }
    out
}

fn apagar_ausentes(c: &Connection, tabela: &str, ids: &mut HashMap<String, i64>, vivo: impl Fn(&str) -> bool) -> Result<(), String> {
    let fora: Vec<String> = ids.keys().filter(|u| !vivo(u)).cloned().collect();
    for u in fora {
        if let Some(id) = ids.remove(&u) {
            c.execute(&format!("DELETE FROM {tabela} WHERE id=?1"), [id]).map_err(es)?;
        }
    }
    Ok(())
}

fn projetar(c: &Connection, s: &Share, criar: bool) -> Result<(), String> {
    let mut tipos: HashMap<String, Itens> = HashMap::new();
    {
        let mut st = c.prepare("SELECT tipo, uid, campo, valor, author FROM fluxo_cells WHERE share=?1").map_err(es)?;
        let l = st
            .query_map([&s.id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?)))
            .map_err(es)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(es)?;
        for (t, u, campo, v, autor) in l {
            let i = tipos.entry(t).or_default().entry(u).or_insert_with(|| Item { campos: HashMap::new(), autor: String::new() });
            if campo == "dados" {
                i.autor = autor;
            }
            i.campos.insert(campo, serde_json::from_str(&v).unwrap_or(Value::Null));
        }
    }
    let vazio = Itens::new();
    let de = |t: &str| tipos.get(t).unwrap_or(&vazio);
    let Some(q) = de(QUADRO).get(QUADRO).filter(|q| !q.s("titulo").is_empty()) else { return Ok(()) };
    let atual: Option<i64> = c.query_row("SELECT board FROM fluxo_shares WHERE id=?1", [&s.id], |r| r.get(0)).map_err(es)?;
    let board = match atual {
        Some(b) => {
            c.execute("UPDATE fluxo_boards SET title=?2, bg=?3 WHERE id=?1", params![b, q.s("titulo"), q.s("fundo")]).map_err(es)?;
            b
        }
        None if !criar => return Ok(()),
        None => {
            c.execute("INSERT INTO fluxo_boards(title, ts, bg) VALUES(?1, ?2, ?3)", params![q.s("titulo"), agora_ms() / 1000, q.s("fundo")]).map_err(es)?;
            let b = c.last_insert_rowid();
            c.execute("UPDATE fluxo_shares SET board=?2 WHERE id=?1", params![s.id, b]).map_err(es)?;
            b
        }
    };
    let me = eu(c).map_err(es)?;
    garantir_equipe(c, s, board)?;

    // um cartão que ainda não tem a lista (evento a caminho) espera; lista apagada com cartão vivo volta (decisão #233)
    let cartoes: Vec<(&String, &Item)> = de("cartao").iter().filter(|(_, i)| !i.b("apagado") && !i.s("titulo").is_empty() && !i.s("lista").is_empty()).collect();
    let com_cartao: BTreeSet<&str> = cartoes.iter().map(|(_, i)| i.s("lista")).collect();
    let listas: Vec<(&String, &Item)> = de("lista").iter().filter(|(u, i)| !i.s("titulo").is_empty() && (!i.b("apagado") || com_cartao.contains(u.as_str()))).collect();
    let viva: BTreeSet<&str> = listas.iter().map(|(u, _)| u.as_str()).collect();
    let cartoes: Vec<(&String, &Item)> = cartoes.into_iter().filter(|(_, i)| viva.contains(i.s("lista"))).collect();
    let cartao_vivo: BTreeSet<&str> = cartoes.iter().map(|(u, _)| u.as_str()).collect();

    // listas
    let mut id_lista = ids_de(c, "fluxo_lists", board)?;
    let pos = posicoes(listas.iter().copied(), "");
    for (u, i) in &listas {
        match id_lista.get(*u) {
            Some(id) => c.execute("UPDATE fluxo_lists SET title=?2, archived=?3, pos=?4 WHERE id=?1", params![id, i.s("titulo"), i.b("arquivado"), pos[*u]]).map_err(es)?,
            None => {
                let n = c.execute("INSERT INTO fluxo_lists(board, title, archived, pos, uid) VALUES(?1, ?2, ?3, ?4, ?5)", params![board, i.s("titulo"), i.b("arquivado"), pos[*u], u]).map_err(es)?;
                id_lista.insert(u.to_string(), c.last_insert_rowid());
                n
            }
        };
    }
    // etiquetas
    let mut id_etiqueta = ids_de(c, "fluxo_labels", board)?;
    let etiquetas: Vec<(&String, &Item)> = de("etiqueta").iter().filter(|(_, i)| !i.b("apagado") && !i.s("cor").is_empty()).collect();
    let pos = posicoes(etiquetas.iter().copied(), "");
    for (u, i) in &etiquetas {
        match id_etiqueta.get(*u) {
            Some(id) => c.execute("UPDATE fluxo_labels SET color=?2, name=?3, pos=?4 WHERE id=?1", params![id, i.s("cor"), i.s("nome"), pos[*u]]).map_err(es)?,
            None => {
                let n = c.execute("INSERT INTO fluxo_labels(board, color, name, pos, uid) VALUES(?1, ?2, ?3, ?4, ?5)", params![board, i.s("cor"), i.s("nome"), pos[*u], u]).map_err(es)?;
                id_etiqueta.insert(u.to_string(), c.last_insert_rowid());
                n
            }
        };
    }
    let viva: BTreeSet<&str> = etiquetas.iter().map(|(u, _)| u.as_str()).collect();
    apagar_ausentes(c, "fluxo_labels", &mut id_etiqueta, |u| viva.contains(u))?;
    // pessoas: as do servidor já entraram em `garantir_equipe`; aqui, os nomes soltos que o quadro já tinha
    let time = equipe(c, &s.server)?;
    let mut id_pessoa = ids_de(c, "fluxo_members", board)?;
    let pessoas: Vec<(&String, &Item)> = de("pessoa").iter().filter(|(u, i)| !i.b("apagado") && !i.s("nome").is_empty() && !time.contains(*u)).collect();
    for (u, i) in &pessoas {
        match id_pessoa.get(*u) {
            Some(id) => c.execute("UPDATE fluxo_members SET name=?2, npub=?3 WHERE id=?1", params![id, i.s("nome"), i.s("npub")]).map_err(es)?,
            None => {
                let n = c.execute("INSERT INTO fluxo_members(board, name, npub, ts, uid) VALUES(?1, ?2, ?3, ?4, ?5)", params![board, i.s("nome"), i.s("npub"), agora_ms() / 1000, u]).map_err(es)?;
                id_pessoa.insert(u.to_string(), c.last_insert_rowid());
                n
            }
        };
    }
    let viva: BTreeSet<&str> = pessoas.iter().map(|(u, _)| u.as_str()).collect();
    apagar_ausentes(c, "fluxo_members", &mut id_pessoa, |u| viva.contains(u) || time.contains(u))?;
    // cartões
    let mut id_cartao = ids_de(c, "fluxo_cards", board)?;
    apagar_ausentes(c, "fluxo_cards", &mut id_cartao, |u| cartao_vivo.contains(u))?;
    c.execute("DELETE FROM fluxo_activity WHERE board=?1 AND card IS NOT NULL AND card NOT IN (SELECT id FROM fluxo_cards)", [board]).map_err(es)?;
    let pos = posicoes(cartoes.iter().copied(), "lista");
    for (u, i) in &cartoes {
        let lista = id_lista[i.s("lista")];
        let id = match id_cartao.get(*u) {
            Some(id) => *id,
            None => {
                c.execute("INSERT INTO fluxo_cards(list, title, pos, ts, uid) VALUES(?1, ?2, ?3, ?4, ?5)", params![lista, i.s("titulo"), pos[*u], i.n("criado"), u]).map_err(es)?;
                let id = c.last_insert_rowid();
                id_cartao.insert(u.to_string(), id);
                id
            }
        };
        c.execute(
            "UPDATE fluxo_cards SET list=?2, title=?3, notes=?4, start=?5, due=?6, done=?7, cover=?8, archived=?9, pos=?10 WHERE id=?1",
            params![id, lista, i.s("titulo"), i.s("notas"), i.s("inicio"), i.s("prazo"), i.b("feito"), i.s("capa"), i.b("arquivado"), pos[*u]],
        )
        .map_err(es)?;
        for (tab, col, prefixo, ids) in [("fluxo_card_labels", "label", "etiqueta:", &id_etiqueta), ("fluxo_card_members", "member", "pessoa:", &id_pessoa)] {
            c.execute(&format!("DELETE FROM {tab} WHERE card=?1"), [id]).map_err(es)?;
            for (campo, v) in &i.campos {
                if let Some(alvo) = campo.strip_prefix(prefixo).filter(|_| v.as_bool() == Some(true)).and_then(|a| ids.get(a)) {
                    c.execute(&format!("INSERT OR IGNORE INTO {tab}(card, {col}) VALUES(?1, ?2)"), params![id, alvo]).map_err(es)?;
                }
            }
        }
    }
    // só depois dos cartões: apagar a lista antes levaria junto quem acabou de sair dela
    let viva: BTreeSet<&str> = listas.iter().map(|(u, _)| u.as_str()).collect();
    apagar_ausentes(c, "fluxo_lists", &mut id_lista, |u| viva.contains(u))?;
    // checklists e itens
    let mut id_check = ids_de(c, "fluxo_checklists", board)?;
    let checks: Vec<(&String, &Item)> = de("checklist").iter().filter(|(_, i)| !i.b("apagado") && !i.s("titulo").is_empty() && cartao_vivo.contains(i.s("cartao"))).collect();
    let pos = posicoes(checks.iter().copied(), "cartao");
    for (u, i) in &checks {
        match id_check.get(*u) {
            Some(id) => c.execute("UPDATE fluxo_checklists SET title=?2, pos=?3 WHERE id=?1", params![id, i.s("titulo"), pos[*u]]).map_err(es)?,
            None => {
                let n = c.execute("INSERT INTO fluxo_checklists(card, title, pos, uid) VALUES(?1, ?2, ?3, ?4)", params![id_cartao[i.s("cartao")], i.s("titulo"), pos[*u], u]).map_err(es)?;
                id_check.insert(u.to_string(), c.last_insert_rowid());
                n
            }
        };
    }
    let check_vivo: BTreeSet<&str> = checks.iter().map(|(u, _)| u.as_str()).collect();
    apagar_ausentes(c, "fluxo_checklists", &mut id_check, |u| check_vivo.contains(u))?;
    let mut id_item = ids_de(c, "fluxo_check_items", board)?;
    let itens: Vec<(&String, &Item)> = de("item").iter().filter(|(_, i)| !i.b("apagado") && !i.s("titulo").is_empty() && check_vivo.contains(i.s("checklist"))).collect();
    let pos = posicoes(itens.iter().copied(), "checklist");
    for (u, i) in &itens {
        match id_item.get(*u) {
            Some(id) => c.execute("UPDATE fluxo_check_items SET text=?2, done=?3, pos=?4 WHERE id=?1", params![id, i.s("titulo"), i.b("feito"), pos[*u]]).map_err(es)?,
            None => c
                .execute("INSERT INTO fluxo_check_items(checklist, text, done, pos, uid) VALUES(?1, ?2, ?3, ?4, ?5)", params![id_check[i.s("checklist")], i.s("titulo"), i.b("feito"), pos[*u], u])
                .map_err(es)?,
        };
    }
    let viva: BTreeSet<&str> = itens.iter().map(|(u, _)| u.as_str()).collect();
    apagar_ausentes(c, "fluxo_check_items", &mut id_item, |u| viva.contains(u))?;
    // comentários, anexos e atividade: nascem prontos e não mudam
    for (tipo, tab, col_a, col_b) in [("comentario", "fluxo_comments", "author", "text"), ("anexo", "fluxo_attachments", "name", "target"), ("atividade", "fluxo_activity", "author", "text")] {
        let mut ids = ids_de(c, tab, board)?;
        let vivos: Vec<(&String, &Item, &str, &Value)> =
            de(tipo).iter().filter(|(_, i)| !i.b("apagado")).filter_map(|(u, i)| i.campos.get("dados").map(|d| (u, i, d[0].as_str().unwrap_or(""), d))).filter(|x| cartao_vivo.contains(x.2)).collect();
        for (u, i, cartao, d) in &vivos {
            if ids.contains_key(*u) {
                continue;
            }
            let escrito = d[1].as_str().unwrap_or("");
            // o nome é o de quem assinou; só quem compartilhou traz o histórico de outros nomes que já estava no quadro
            let a = if tipo != "anexo" && (i.autor != s.owner || escrito == "Você") { nome_no_servidor(c, &s.server, &i.autor, &me)?.unwrap_or_else(|| escrito.to_string()) } else { escrito.to_string() };
            let (b, ts) = (d[2].as_str().unwrap_or(""), d[3].as_i64().unwrap_or(0));
            if tipo == "atividade" {
                c.execute("INSERT INTO fluxo_activity(board, card, author, text, ts, uid) VALUES(?1, ?2, ?3, ?4, ?5, ?6)", params![board, id_cartao[*cartao], a, b, ts, u]).map_err(es)?;
            } else {
                c.execute(&format!("INSERT INTO {tab}(card, {col_a}, {col_b}, ts, uid) VALUES(?1, ?2, ?3, ?4, ?5)"), params![id_cartao[*cartao], a, b, ts, u]).map_err(es)?;
            }
        }
        if tipo != "atividade" {
            let viva: BTreeSet<&str> = vivos.iter().map(|x| x.0.as_str()).collect();
            apagar_ausentes(c, tab, &mut ids, |u| viva.contains(u))?;
        }
    }
    Ok(())
}

// ---------------------------------------------------------------- comandos

/// Pessoa do servidor, vista do quadro.
#[derive(Serialize, Debug)]
pub struct Pessoa {
    pub name: String,
    pub me: bool,
    pub online: bool,
    /// com este quadro aberto agora
    pub viewing: bool,
    pub avatar: String,
    pub color: u16,
}

fn run<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    crate::db::with(app, |c| Ok(f(c)))?
}

/// Compartilha o quadro com os membros de um servidor do Arauto.
#[tauri::command]
pub fn fluxo_share(app: AppHandle, board: i64, server: String) -> Result<(), String> {
    run(&app, |c| compartilhar(c, board, &server))?;
    crate::arauto_rede::mudou(&app);
    Ok(())
}

/// Para de compartilhar (quem compartilhou) ou sai do quadro (membro). O quadro continua neste computador.
#[tauri::command]
pub fn fluxo_unshare(app: AppHandle, board: i64) -> Result<(), String> {
    if run(&app, |c| parar(c, board))? {
        crate::arauto_rede::mudou(&app);
    }
    Ok(())
}

/// Quem tem o quadro: pessoas do servidor, quem está online e quem está com ele aberto.
#[tauri::command]
pub fn fluxo_share_people(app: AppHandle, board: i64) -> Result<Vec<Pessoa>, String> {
    let (s, me, nomes) = run(&app, |c| {
        let s = ativo(c, board)?.ok_or("Este quadro não está compartilhado.")?;
        let me = eu(c).map_err(es)?;
        let nomes = equipe(c, &s.server)?.into_iter().map(|m| Ok((nome_no_servidor(c, &s.server, &m, &me)?.unwrap_or_default(), crate::arauto_perfil::ler(c, &s.server, &m), m))).collect::<Result<Vec<_>, String>>()?;
        Ok((s, me, nomes))
    })?;
    let online = crate::arauto_rede::ar_presence(app.clone(), s.server.clone());
    let vendo = crate::arauto_rede::vendo(&s.server, &s.id);
    let mut v: Vec<Pessoa> = nomes.into_iter().map(|(name, p, m)| Pessoa { name, avatar: p.avatar, color: p.color, me: m == me, online: online.contains(&m), viewing: vendo.contains(&m) }).collect();
    v.sort_by_key(|p| (!p.me, !p.viewing, !p.online, p.name.to_lowercase()));
    Ok(v)
}

/// Diz aos outros que quadro está aberto aqui (nenhum = fechei).
#[tauri::command]
pub fn fluxo_share_view(app: AppHandle, board: Option<i64>) -> Result<(), String> {
    let s = match board {
        Some(b) => run(&app, |c| ativo(c, b))?.map(|s| (s.server, s.id)),
        None => None,
    };
    crate::arauto_rede::ver(s);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fluxo::*;

    /// Um computador: banco próprio e chave própria.
    struct Pc {
        c: Connection,
        k: [u8; 32],
        me: String,
    }

    impl Pc {
        fn novo() -> Pc {
            let c = Connection::open_in_memory().unwrap();
            c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
            c.execute_batch(crate::fluxo::SCHEMA).unwrap();
            migrate(&c).unwrap();
            c.execute_batch(crate::arauto::SCHEMA).unwrap();
            c.execute_batch(super::SCHEMA).unwrap();
            let me = eu(&c).unwrap();
            Pc { c, k: rand::random(), me }
        }
        fn faz<T>(&self, b: i64, f: impl FnOnce(&Connection) -> Result<T, String>) -> T {
            mutando(&self.c, Some(b), f).unwrap().0
        }
        fn share(&self) -> Option<(i64, Share)> {
            let b: Option<i64> = self.c.query_row("SELECT board FROM fluxo_shares WHERE estado='ativo'", [], |r| r.get(0)).optional().unwrap().flatten();
            b.map(|b| (b, ativo(&self.c, b).unwrap().unwrap()))
        }
        fn quadro(&self) -> i64 {
            self.share().expect("sem quadro compartilhado").0
        }
        /// O quadro sem os ids locais, para comparar dois computadores.
        fn foto(&self, b: i64) -> Vec<String> {
            let r = retrato(&self.c, b).unwrap();
            let mut v: Vec<String> = r.cel.iter().filter(|(k, _)| k.0 != "pessoa").map(|((t, u, c), v)| if c == "dados" { format!("{t} {u} {} {} {}", v[0], v[2], v[3]) } else { format!("{t} {u} {c} {v}") }).collect();
            v.extend(r.ordem.iter().map(|(k, s)| format!("{k:?} {s:?}")));
            v
        }
        /// O que cada cartão aberto mostra por hora, na ordem da tela (tudo no mesmo segundo, nos testes).
        fn versos(&self, b: i64) -> Vec<(Vec<String>, Vec<String>, Vec<String>)> {
            let f = board_get(&self.c, b).unwrap();
            let ver = |k: i64| {
                let k = card_get(&self.c, k).unwrap();
                (k.comments_list.into_iter().map(|x| x.text).collect(), k.attachments_list.into_iter().map(|x| x.name).collect(), k.activity.into_iter().map(|x| x.text).collect())
            };
            f.lists.iter().flat_map(|l| &l.cards).map(|k| ver(k.id)).collect()
        }
        fn lista(&self, b: i64, t: &str) -> i64 {
            board_get(&self.c, b).unwrap().lists.iter().find(|l| l.title == t).unwrap_or_else(|| panic!("sem a lista {t}")).id
        }
        fn cartoes(&self, b: i64, lista: &str) -> Vec<String> {
            board_get(&self.c, b).unwrap().lists.iter().find(|l| l.title == lista).map(|l| l.cards.iter().map(|c| c.title.clone()).collect()).unwrap_or_default()
        }
        fn cartao(&self, b: i64, t: &str) -> i64 {
            board_get(&self.c, b).unwrap().lists.iter().flat_map(|l| &l.cards).find(|c| c.title == t).unwrap_or_else(|| panic!("sem o cartão {t}")).id
        }
    }

    fn manda(de: &Pc, para: &Pc, s: &str) {
        ev::assinar_pendentes(&de.c, &de.k).unwrap();
        for _ in 0..3 {
            let conhecido = de.c.query_row("SELECT COUNT(*) FROM ar_keys WHERE server=?1 AND member=?2", params![s, para.me], |r| r.get::<_, i64>(0)).unwrap() > 0;
            let (l, _) = ev::para_enviar(&de.c, s, &ev::vetor(&para.c, s).unwrap(), conhecido.then_some(para.me.as_str()), 1000).unwrap();
            ev::receber(&para.c, s, &l).unwrap();
        }
    }

    fn sinc(a: &Pc, b: &Pc, s: &str) {
        for _ in 0..2 {
            manda(a, b, s);
            manda(b, a, s);
        }
    }

    /// Ana e Bruno no mesmo servidor, com o quadro "Lançamento" da Ana compartilhado.
    fn dupla() -> (Pc, Pc, String, i64) {
        let (a, b) = (Pc::novo(), Pc::novo());
        let s = crate::arauto::criar_servidor(&a.c, "Equipe", "Ana").unwrap();
        ev::garantir_membro(&a.c, &s, &a.k).unwrap();
        ev::entrar(&b.c, &s, "Bruno").unwrap();
        ev::garantir_membro(&b.c, &s, &b.k).unwrap();
        let q = board_create(&a.c, "Lançamento").unwrap();
        let l = a.lista(q, "A fazer");
        for t in ["Um", "Dois", "Três"] {
            card_create(&a.c, l, t).unwrap();
        }
        (a, b, s, q)
    }

    fn iguais(a: &Pc, b: &Pc) {
        assert_eq!(a.foto(a.quadro()), b.foto(b.quadro()));
        assert_eq!(a.versos(a.quadro()), b.versos(b.quadro()), "comentários, anexos e atividade em outra ordem");
    }

    #[test]
    fn so_sai_quando_compartilha_e_chega_inteiro() {
        let (a, b, s, q) = dupla();
        let um = a.cartao(q, "Um");
        let eu_local = board_get(&a.c, q).unwrap().members[0].id;
        card_toggle_member(&a.c, um, eu_local).unwrap();
        let cl = checklist_add(&a.c, um, "Passos").unwrap();
        item_add(&a.c, cl, "primeiro").unwrap();
        comment_add(&a.c, um, "Vamos").unwrap();
        attach_add(&a.c, um, "site", "https://exemplo.com").unwrap();
        attach_add(&a.c, um, "plano.pdf", "/Users/ana/segredo/plano.pdf").unwrap();
        sinc(&a, &b, &s);
        assert!(boards(&b.c).unwrap().is_empty(), "nada sai sem compartilhar");
        let n: i64 = a.c.query_row("SELECT COUNT(*) FROM ar_events WHERE kind='fluxo'", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
        compartilhar(&a.c, q, &s).unwrap();
        assert!(compartilhar(&a.c, q, &s).is_err(), "um servidor por vez");
        sinc(&a, &b, &s);
        iguais(&a, &b);
        let qb = b.quadro();
        assert_eq!(b.cartoes(qb, "A fazer"), ["Um", "Dois", "Três"]);
        let v = card_get(&b.c, b.cartao(qb, "Um")).unwrap();
        assert_eq!((v.card.check_total, v.card.comments, v.card.attachments), (1, 1, 2));
        assert_eq!(v.attachments_list.iter().map(|x| (x.name.as_str(), x.target.as_str())).collect::<BTreeSet<_>>(), BTreeSet::from([("site", "https://exemplo.com"), ("plano.pdf", "")]));
        let corpo: i64 = b.c.query_row("SELECT COUNT(*) FROM ar_events WHERE body LIKE '%segredo%'", [], |r| r.get(0)).unwrap();
        assert_eq!(corpo, 0, "o caminho do arquivo não viaja");
        assert_eq!(card_get(&a.c, um).unwrap().attachments_list.iter().filter(|x| x.target.starts_with("/Users/ana")).count(), 1, "e aqui continua abrindo");
        // pessoas: o time do servidor, com a atribuição da Ana preservada e o nome dela no comentário
        atualizar_equipe(&b.c, qb).unwrap();
        let f = board_get(&b.c, qb).unwrap();
        assert_eq!(f.members.iter().map(|m| (m.name.as_str(), m.me, m.team)).collect::<Vec<_>>(), [("Bruno", true, true), ("Ana", false, true)]);
        let ana = f.members[1].id;
        assert_eq!(v.card.members, [ana]);
        assert_eq!(v.comments_list[0].author, "Ana");
        assert!(pode_tirar(&b.c, ana).is_err());
        let i = info(&b.c, qb).unwrap().unwrap();
        assert_eq!((i.server_name.as_str(), i.owner_name.as_str(), i.mine), ("Equipe", "Ana", false));
    }

    #[test]
    fn duas_edicoes_sem_rede_se_juntam() {
        let (a, b, s, q) = dupla();
        compartilhar(&a.c, q, &s).unwrap();
        sinc(&a, &b, &s);
        let qb = b.quadro();
        // sem rede: cada um mexe no mesmo quadro
        let (um_a, um_b) = (a.cartao(q, "Um"), b.cartao(qb, "Um"));
        a.faz(q, |c| card_update(c, um_a, &CardPatch { title: Some("Um (Ana)".into()), ..Default::default() }));
        b.faz(qb, |c| card_update(c, um_b, &CardPatch { due: Some("2026-12-31".into()), ..Default::default() }));
        // os dois movem cartões diferentes para o topo da mesma lista, e cada um cria um
        let (tres, dois) = (a.cartao(q, "Três"), b.cartao(qb, "Dois"));
        a.faz(q, |c| card_move(c, tres, a.lista(q, "Fazendo"), 0));
        b.faz(qb, |c| card_move(c, dois, b.lista(qb, "Fazendo"), 0));
        a.faz(q, |c| card_create(c, a.lista(q, "A fazer"), "Da Ana"));
        b.faz(qb, |c| card_create(c, b.lista(qb, "A fazer"), "Do Bruno"));
        sinc(&a, &b, &s);
        iguais(&a, &b);
        let um = card_get(&a.c, um_a).unwrap();
        assert_eq!((um.card.title.as_str(), um.card.due.as_str()), ("Um (Ana)", "2026-12-31"), "campos diferentes: ficam os dois");
        assert_eq!(a.cartoes(q, "Fazendo").into_iter().collect::<BTreeSet<_>>(), BTreeSet::from(["Dois".to_string(), "Três".into()]), "nenhum movimento desfaz o outro");
        assert_eq!(a.cartoes(q, "A fazer").len(), 3);
        // o mesmo campo: vale o último; e quem viu a mudança do outro vence mesmo com o relógio atrasado
        b.faz(qb, |c| card_update(c, um_b, &CardPatch { title: Some("do Bruno".into()), ..Default::default() }));
        b.c.execute("UPDATE ar_events SET ts=ts+3600000, sig=NULL WHERE kind='fluxo' AND author=?1 AND seq=(SELECT MAX(seq) FROM ar_events WHERE kind='fluxo' AND author=?1)", [&b.me]).unwrap();
        sinc(&a, &b, &s);
        assert_eq!(card_get(&a.c, um_a).unwrap().card.title, "do Bruno");
        a.faz(q, |c| card_update(c, um_a, &CardPatch { title: Some("depois de ver".into()), ..Default::default() }));
        sinc(&a, &b, &s);
        assert_eq!(card_get(&b.c, um_b).unwrap().card.title, "depois de ver");
    }

    #[test]
    fn apagar_vence_mas_lista_com_cartao_novo_volta() {
        let (a, b, s, q) = dupla();
        compartilhar(&a.c, q, &s).unwrap();
        sinc(&a, &b, &s);
        let qb = b.quadro();
        let (um_a, um_b) = (a.cartao(q, "Um"), b.cartao(qb, "Um"));
        a.faz(q, |c| card_delete(c, um_a));
        b.faz(qb, |c| comment_add(c, um_b, "ainda vale?"));
        let dois = b.cartao(qb, "Dois");
        b.faz(qb, |c| card_move(c, dois, b.lista(qb, "Feito"), 0));
        a.faz(q, |c| list_delete(c, a.lista(q, "Feito")));
        a.faz(q, |c| list_delete(c, a.lista(q, "Fazendo")));
        sinc(&a, &b, &s);
        iguais(&a, &b);
        assert!(card_get(&b.c, um_b).is_err(), "apagar vence o comentário");
        let nomes: Vec<String> = board_get(&a.c, q).unwrap().lists.into_iter().map(|l| l.title).collect();
        assert_eq!(nomes, ["A fazer", "Feito"], "a lista que recebeu um cartão volta; a outra não");
        assert_eq!(a.cartoes(q, "Feito"), ["Dois"]);
        // apagar de novo, agora com todos vendo, vale
        a.faz(q, |c| list_delete(c, a.lista(q, "Feito")));
        sinc(&a, &b, &s);
        iguais(&a, &b);
        assert_eq!(b.cartoes(qb, "Feito").len(), 0);
        assert_eq!(board_get(&b.c, qb).unwrap().lists.len(), 1);
    }

    #[test]
    fn parar_solta_as_copias_e_nao_entrega_mais() {
        let (a, b, s, q) = dupla();
        compartilhar(&a.c, q, &s).unwrap();
        sinc(&a, &b, &s);
        let qb = b.quadro();
        assert!(parar(&a.c, q).unwrap());
        a.faz(q, |c| card_create(c, a.lista(q, "A fazer"), "segredo só meu"));
        sinc(&a, &b, &s);
        assert_eq!(info(&b.c, qb).unwrap(), None, "a cópia do Bruno virou local");
        assert_eq!(b.cartoes(qb, "A fazer"), ["Um", "Dois", "Três"], "e continua inteira");
        // quem entra depois não recebe o conteúdo
        let d = Pc::novo();
        ev::entrar(&d.c, &s, "Dora").unwrap();
        ev::garantir_membro(&d.c, &s, &d.k).unwrap();
        sinc(&a, &d, &s);
        sinc(&b, &d, &s);
        assert!(boards(&d.c).unwrap().is_empty());
        let n: i64 = d.c.query_row("SELECT COUNT(*) FROM ar_events WHERE body LIKE '%Dois%'", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
        // compartilhar de novo é um quadro novo; um membro sai sozinho e os outros seguem
        compartilhar(&a.c, q, &s).unwrap();
        sinc(&a, &b, &s);
        let novo = b.quadro();
        assert_ne!(novo, qb);
        assert!(!parar(&b.c, novo).unwrap(), "sair não encerra para os outros");
        a.faz(q, |c| card_create(c, a.lista(q, "A fazer"), "depois da saída"));
        sinc(&a, &b, &s);
        assert!(!b.cartoes(novo, "A fazer").contains(&"depois da saída".to_string()));
        assert!(info(&a.c, q).unwrap().is_some());
        // excluir o quadro encerra antes; apagar o servidor solta o que sobrar
        assert!(excluir(&a.c, q).unwrap());
        assert!(boards(&a.c).unwrap().is_empty());
        crate::arauto::apagar_servidor(&b.c, &s).unwrap();
        assert_eq!(boards(&b.c).unwrap().len(), 2, "as cópias continuam");
    }

    #[test]
    fn evento_estranho_nao_estraga_o_quadro() {
        let (a, b, s, q) = dupla();
        compartilhar(&a.c, q, &s).unwrap();
        sinc(&a, &b, &s);
        let (qb, sh) = b.share().unwrap();
        let antes = a.foto(q);
        let um: String = b.c.query_row("SELECT uid FROM fluxo_cards WHERE title='Um'", [], |r| r.get(0)).unwrap();
        // um membro com um programa alterado: valores inválidos, campo desconhecido, caminho local num anexo
        let anexo = novo_id();
        ev::registrar(&b.c, &s, "fluxo", None, &sh.id, json!({ "op": "mudar", "c": [
            ["quadro", "quadro", "fundo", "img:../../etc/passwd"], ["cartao", um, "capa", "javascript"], ["cartao", um, "prazo", "ontem"], ["cartao", um, "titulo", ""],
            ["cartao", um, "ordem", i64::MAX], ["cartao", um, "xyz", 1], ["cartao", "../x", "titulo", "x"], ["nada", um, "titulo", "x"],
            ["anexo", anexo, "dados", [um, "chave", "/Users/ana/.ssh/id_rsa", 1]], "lixo", [1, 2] ] }))
        .unwrap();
        // e ele não pode encerrar o que não compartilhou
        ev::registrar(&b.c, &s, "fluxo", None, &sh.id, json!({ "op": "parar" })).unwrap();
        sinc(&a, &b, &s);
        assert_eq!(a.foto(q), antes);
        assert!(info(&a.c, q).unwrap().is_some());
        // comentário com o nome de outra pessoa aparece com o nome de quem assinou
        b.faz(qb, |c| {
            let id = comment_add(c, b.cartao(qb, "Um"), "fui eu mesmo")?;
            c.execute("UPDATE fluxo_comments SET author='Ana' WHERE id=?1", [id]).map_err(es)
        });
        sinc(&a, &b, &s);
        assert_eq!(card_get(&a.c, a.cartao(q, "Um")).unwrap().comments_list[0].author, "Bruno");
        // canal privado não vira quadro: um membro não usa o escopo dele para ler o que não pode
        let k = crate::arauto::criar_canal(&a.c, &s, "diretoria", true, "", &[]).unwrap();
        assert_eq!(envio(&a.c, &s, &k).unwrap(), Envio::Nada);
        ev::registrar(&b.c, &s, "fluxo", None, &k, json!({ "op": "abrir" })).unwrap();
        sinc(&a, &b, &s);
        assert_eq!(envio(&a.c, &s, &k).unwrap(), Envio::Nada);
    }

    #[test]
    fn chaves_de_ordem_mexem_no_minimo() {
        let seq = |v: &[(&str, Option<i64>)]| v.iter().map(|(u, o)| (u.to_string(), *o)).collect::<Vec<_>>();
        assert!(chaves(&seq(&[("a", Some(10)), ("b", Some(20))])).is_empty());
        assert_eq!(chaves(&seq(&[("c", Some(3 * PASSO)), ("a", Some(PASSO)), ("b", Some(2 * PASSO))])), [("c".to_string(), 0)], "mover um só mexe nele");
        assert_eq!(chaves(&seq(&[("a", Some(0)), ("n", None), ("b", Some(100))])), [("n".to_string(), 50)]);
        assert_eq!(chaves(&seq(&[("a", Some(1)), ("n", None), ("b", Some(2))])).len(), 3, "sem folga, renumera");
        assert_eq!(chaves(&seq(&[("a", Some(MAX_ORDEM)), ("n", None)])).len(), 2);
        let mut v = seq(&[("a", Some(PASSO)), ("z", Some(2 * PASSO))]);
        for i in 0..200 {
            v.insert(1, (format!("n{i}"), None));
            let novas: HashMap<String, i64> = chaves(&v).into_iter().collect();
            for x in v.iter_mut() {
                x.1 = novas.get(&x.0).copied().or(x.1);
            }
            assert!(v.windows(2).all(|w| w[0].1 < w[1].1), "fora de ordem na inserção {i}");
        }
    }

    /// Três computadores, edições aleatórias e encontros aleatórios: no fim, todos iguais. E, a cada passo, refazer o
    /// quadro a partir das células não muda nada do que o comando acabou de gravar.
    #[test]
    fn edicoes_aleatorias_convergem() {
        for semente in 0..6u64 {
            let mut x = 0x9E37_79B9_7F4A_7C15u64.wrapping_mul(semente + 1);
            let mut dado = move |n: usize| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                (x % n.max(1) as u64) as usize
            };
            let (a, b, s, q) = dupla();
            let d = Pc::novo();
            ev::entrar(&d.c, &s, "Dora").unwrap();
            ev::garantir_membro(&d.c, &s, &d.k).unwrap();
            compartilhar(&a.c, q, &s).unwrap();
            let pcs = [a, b, d];
            for _ in 0..2 {
                sinc(&pcs[0], &pcs[1], &s);
                sinc(&pcs[0], &pcs[2], &s);
            }
            for passo in 0..120 {
                let p = &pcs[dado(3)];
                let (qb, sh) = p.share().unwrap();
                let f = board_get(&p.c, qb).unwrap();
                let cartoes: Vec<i64> = f.lists.iter().flat_map(|l| l.cards.iter().map(|c| c.id)).collect();
                let lista = f.lists.get(dado(f.lists.len())).map(|l| l.id);
                let cartao = cartoes.get(dado(cartoes.len())).copied();
                let (op, i, r) = (dado(16), dado(5), dado(5));
                p.faz(qb, |c| {
                    let n = format!("t{passo}");
                    match (op, lista, cartao) {
                        (0 | 1, Some(l), _) => card_create(c, l, &n).map(|_| ()),
                        (2..=4, Some(l), Some(k)) => card_move(c, k, l, i),
                        (5, _, Some(k)) => card_update(c, k, &CardPatch { title: Some(n), done: Some(i > 2), ..Default::default() }),
                        (6, _, Some(k)) => card_delete(c, k),
                        (7, _, _) => list_create(c, qb, &n).map(|_| ()),
                        (8, Some(l), _) => list_move(c, l, i),
                        (9, Some(l), _) if i == 0 => list_delete(c, l),
                        (9, Some(l), _) => list_sort(c, l, "name"),
                        (10, _, Some(k)) => card_toggle_label(c, k, f.labels[r].id).map(|_| ()),
                        (11, _, Some(k)) => card_archive(c, k, i > 1),
                        (12, _, Some(k)) => checklist_add(c, k, &n).and_then(|cl| item_add(c, cl, "x").and_then(|_| item_add(c, cl, "y"))).map(|_| ()),
                        (13, _, Some(k)) => comment_add(c, k, &n).map(|_| ()),
                        (14, Some(l), _) if i == 0 => list_copy(c, l, &n).map(|_| ()),
                        (15, _, Some(k)) => match card_get(c, k)?.checklists.first() {
                            Some(cl) if i > 2 || cl.items.is_empty() => item_add(c, cl.id, &n).map(|_| ()),
                            Some(cl) if i == 0 => item_delete(c, cl.items[0].id),
                            Some(cl) if i == 1 => checklist_delete(c, cl.id),
                            Some(cl) => item_update(c, cl.items[0].id, None, Some(true)),
                            None => Ok(()),
                        },
                        _ => Ok(()),
                    }
                });
                let antes = p.foto(qb);
                projetar(&p.c, &sh, true).unwrap();
                assert_eq!(antes, p.foto(qb), "semente {semente}, passo {passo}, op {op}: a projeção mudou o que o comando gravou");
                if dado(6) == 0 {
                    let (i, j) = (dado(3), dado(3));
                    if i != j {
                        manda(&pcs[i], &pcs[j], &s);
                    }
                }
            }
            for _ in 0..2 {
                sinc(&pcs[0], &pcs[1], &s);
                sinc(&pcs[1], &pcs[2], &s);
            }
            iguais(&pcs[0], &pcs[1]);
            iguais(&pcs[0], &pcs[2]);
            let n: i64 = pcs[2].c.query_row("SELECT COUNT(*) FROM ar_events WHERE applied<>1", [], |r| r.get(0)).unwrap();
            assert_eq!(n, 0);
        }
    }

    #[test]
    fn quadro_grande_vai_em_partes_e_texto_gigante_e_recusado() {
        let (a, b, s, q) = dupla();
        let l = a.lista(q, "Fazendo");
        for i in 0..40 {
            let k = card_create(&a.c, l, &format!("grande {i}")).unwrap();
            card_update(&a.c, k, &CardPatch { notes: Some("linha de texto\n".repeat(800)), ..Default::default() }).unwrap();
        }
        compartilhar(&a.c, q, &s).unwrap();
        let (n, max): (i64, i64) = a.c.query_row("SELECT COUNT(*), MAX(LENGTH(body)) FROM ar_events WHERE kind='fluxo'", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert!(n > 3 && max < 200_000, "{n} partes, maior com {max}");
        sinc(&a, &b, &s);
        iguais(&a, &b);
        let um = a.cartao(q, "Um");
        let r = mutando(&a.c, Some(q), |c| card_update(c, um, &CardPatch { notes: Some("\"".repeat(100_000)), ..Default::default() }));
        assert!(r.unwrap_err().contains("longo demais"));
        assert_eq!(card_get(&a.c, um).unwrap().card.notes, "", "nada fica pela metade");
    }
}
