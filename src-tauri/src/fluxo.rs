//! Fluxo: quadros no estilo kanban (quadros → listas → cartões), 100% local no SQLite.
//! A lógica fica em funções sobre `&Connection` (testadas com banco em memória); os comandos só
//! abrem o banco do app (`db::with`).

use crate::db;
use crate::state::now_secs;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS fluxo_boards(id INTEGER PRIMARY KEY, title TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fluxo_lists(id INTEGER PRIMARY KEY, board INTEGER NOT NULL REFERENCES fluxo_boards(id) ON DELETE CASCADE,
  title TEXT NOT NULL, pos INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fluxo_cards(id INTEGER PRIMARY KEY, list INTEGER NOT NULL REFERENCES fluxo_lists(id) ON DELETE CASCADE,
  title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0, pos INTEGER NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS fluxo_cards_list ON fluxo_cards(list, pos);
";

/// Etiquetas aceitas (cores nomeadas; a interface decide o tom em cada tema).
pub const LABELS: &[&str] = &["", "verde", "amarelo", "laranja", "vermelho", "roxo", "azul"];

#[derive(Serialize, Debug, PartialEq)]
pub struct Board {
    pub id: i64,
    pub title: String,
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Card {
    pub id: i64,
    pub title: String,
    pub notes: String,
    pub label: String,
    pub due: String,
    pub done: bool,
}

#[derive(Serialize, Debug)]
pub struct List {
    pub id: i64,
    pub title: String,
    pub cards: Vec<Card>,
}

#[derive(Serialize, Debug)]
pub struct BoardFull {
    pub id: i64,
    pub title: String,
    pub lists: Vec<List>,
}

#[derive(Deserialize, Default)]
pub struct CardPatch {
    pub title: Option<String>,
    pub notes: Option<String>,
    pub label: Option<String>,
    pub due: Option<String>,
    pub done: Option<bool>,
}

fn clean_title(s: &str, what: &str) -> Result<String, String> {
    let t = s.trim();
    if t.is_empty() || t.chars().count() > 200 || t.chars().any(char::is_control) {
        return Err(format!("{what}: informe um título de até 200 caracteres."));
    }
    Ok(t.to_string())
}

/// Data de prazo: vazia ou AAAA-MM-DD.
fn valid_due(s: &str) -> bool {
    s.is_empty() || (s.len() == 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' && s.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit()))
}

fn e(err: rusqlite::Error) -> String {
    err.to_string()
}

pub fn boards(c: &Connection) -> Result<Vec<Board>, String> {
    let mut st = c.prepare("SELECT id, title FROM fluxo_boards ORDER BY ts DESC").map_err(e)?;
    let rows = st.query_map([], |r| Ok(Board { id: r.get(0)?, title: r.get(1)? })).map_err(e)?;
    rows.collect::<Result<_, _>>().map_err(e)
}

/// Cria um quadro já com as três listas de costume.
pub fn board_create(c: &Connection, title: &str) -> Result<i64, String> {
    let title = clean_title(title, "Quadro")?;
    c.execute("INSERT INTO fluxo_boards(title, ts) VALUES(?1, ?2)", params![title, now_secs() as i64]).map_err(e)?;
    let id = c.last_insert_rowid();
    for (i, l) in ["A fazer", "Fazendo", "Feito"].iter().enumerate() {
        c.execute("INSERT INTO fluxo_lists(board, title, pos) VALUES(?1, ?2, ?3)", params![id, l, i as i64]).map_err(e)?;
    }
    Ok(id)
}

pub fn board_get(c: &Connection, id: i64) -> Result<BoardFull, String> {
    let title: String = c.query_row("SELECT title FROM fluxo_boards WHERE id=?1", [id], |r| r.get(0)).optional().map_err(e)?.ok_or("Quadro não encontrado.")?;
    let mut ls = c.prepare("SELECT id, title FROM fluxo_lists WHERE board=?1 ORDER BY pos").map_err(e)?;
    let mut cs = c.prepare("SELECT id, title, notes, label, due, done FROM fluxo_cards WHERE list=?1 ORDER BY pos").map_err(e)?;
    let lists_raw: Vec<(i64, String)> = ls.query_map([id], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    let mut lists = Vec::new();
    for (lid, ltitle) in lists_raw {
        let cards = cs
            .query_map([lid], |r| Ok(Card { id: r.get(0)?, title: r.get(1)?, notes: r.get(2)?, label: r.get(3)?, due: r.get(4)?, done: r.get::<_, i64>(5)? != 0 }))
            .map_err(e)?
            .collect::<Result<_, _>>()
            .map_err(e)?;
        lists.push(List { id: lid, title: ltitle, cards });
    }
    Ok(BoardFull { id, title, lists })
}

pub fn board_rename(c: &Connection, id: i64, title: &str) -> Result<(), String> {
    let title = clean_title(title, "Quadro")?;
    c.execute("UPDATE fluxo_boards SET title=?2 WHERE id=?1", params![id, title]).map_err(e).map(|_| ())
}

pub fn board_delete(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM fluxo_boards WHERE id=?1", [id]).map_err(e).map(|_| ())
}

fn board_of_list(c: &Connection, list: i64) -> Result<i64, String> {
    c.query_row("SELECT board FROM fluxo_lists WHERE id=?1", [list], |r| r.get(0)).optional().map_err(e)?.ok_or_else(|| "Lista não encontrada.".to_string())
}

/// Regrava as posições 0..n na ordem dada (tabela e coluna de agrupamento fixas, sem SQL dinâmico vindo de fora).
fn renumber(c: &Connection, table: &str, ids: &[i64]) -> Result<(), String> {
    let sql = match table {
        "fluxo_lists" => "UPDATE fluxo_lists SET pos=?2 WHERE id=?1",
        _ => "UPDATE fluxo_cards SET pos=?2 WHERE id=?1",
    };
    for (i, id) in ids.iter().enumerate() {
        c.execute(sql, params![id, i as i64]).map_err(e)?;
    }
    Ok(())
}

fn ids(c: &Connection, sql: &str, key: i64) -> Result<Vec<i64>, String> {
    let mut st = c.prepare(sql).map_err(e)?;
    let v = st.query_map([key], |r| r.get(0)).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    Ok(v)
}

pub fn list_create(c: &Connection, board: i64, title: &str) -> Result<i64, String> {
    let title = clean_title(title, "Lista")?;
    let n: i64 = c.query_row("SELECT COUNT(*) FROM fluxo_lists WHERE board=?1", [board], |r| r.get(0)).map_err(e)?;
    c.execute("INSERT INTO fluxo_lists(board, title, pos) VALUES(?1, ?2, ?3)", params![board, title, n]).map_err(e)?;
    Ok(c.last_insert_rowid())
}

pub fn list_rename(c: &Connection, id: i64, title: &str) -> Result<(), String> {
    let title = clean_title(title, "Lista")?;
    c.execute("UPDATE fluxo_lists SET title=?2 WHERE id=?1", params![id, title]).map_err(e).map(|_| ())
}

pub fn list_delete(c: &Connection, id: i64) -> Result<(), String> {
    let board = board_of_list(c, id)?;
    c.execute("DELETE FROM fluxo_lists WHERE id=?1", [id]).map_err(e)?;
    let rest = ids(c, "SELECT id FROM fluxo_lists WHERE board=?1 ORDER BY pos", board)?;
    renumber(c, "fluxo_lists", &rest)
}

/// Move a lista para a posição `index` dentro do quadro.
pub fn list_move(c: &Connection, id: i64, index: usize) -> Result<(), String> {
    let board = board_of_list(c, id)?;
    let mut order = ids(c, "SELECT id FROM fluxo_lists WHERE board=?1 ORDER BY pos", board)?;
    order.retain(|x| *x != id);
    order.insert(index.min(order.len()), id);
    renumber(c, "fluxo_lists", &order)
}

pub fn card_create(c: &Connection, list: i64, title: &str) -> Result<i64, String> {
    let title = clean_title(title, "Cartão")?;
    board_of_list(c, list)?;
    let n: i64 = c.query_row("SELECT COUNT(*) FROM fluxo_cards WHERE list=?1", [list], |r| r.get(0)).map_err(e)?;
    c.execute("INSERT INTO fluxo_cards(list, title, pos, ts) VALUES(?1, ?2, ?3, ?4)", params![list, title, n, now_secs() as i64]).map_err(e)?;
    Ok(c.last_insert_rowid())
}

pub fn card_update(c: &Connection, id: i64, p: &CardPatch) -> Result<(), String> {
    if let Some(t) = &p.title {
        c.execute("UPDATE fluxo_cards SET title=?2 WHERE id=?1", params![id, clean_title(t, "Cartão")?]).map_err(e)?;
    }
    if let Some(n) = &p.notes {
        if n.len() > 100_000 {
            return Err("Notas longas demais.".into());
        }
        c.execute("UPDATE fluxo_cards SET notes=?2 WHERE id=?1", params![id, n]).map_err(e)?;
    }
    if let Some(l) = &p.label {
        if !LABELS.contains(&l.as_str()) {
            return Err("Etiqueta inválida.".into());
        }
        c.execute("UPDATE fluxo_cards SET label=?2 WHERE id=?1", params![id, l]).map_err(e)?;
    }
    if let Some(d) = &p.due {
        if !valid_due(d) {
            return Err("Prazo inválido (use AAAA-MM-DD).".into());
        }
        c.execute("UPDATE fluxo_cards SET due=?2 WHERE id=?1", params![id, d]).map_err(e)?;
    }
    if let Some(d) = p.done {
        c.execute("UPDATE fluxo_cards SET done=?2 WHERE id=?1", params![id, d as i64]).map_err(e)?;
    }
    Ok(())
}

/// Move o cartão para `to_list` na posição `index` (mesma lista = reordenar). As duas listas são renumeradas.
pub fn card_move(c: &Connection, id: i64, to_list: i64, index: usize) -> Result<(), String> {
    let from: i64 = c.query_row("SELECT list FROM fluxo_cards WHERE id=?1", [id], |r| r.get(0)).optional().map_err(e)?.ok_or("Cartão não encontrado.")?;
    if board_of_list(c, from)? != board_of_list(c, to_list)? {
        return Err("Só é possível mover cartões dentro do mesmo quadro.".into());
    }
    let mut src = ids(c, "SELECT id FROM fluxo_cards WHERE list=?1 ORDER BY pos", from)?;
    src.retain(|x| *x != id);
    let mut dst = if from == to_list { src.clone() } else { ids(c, "SELECT id FROM fluxo_cards WHERE list=?1 ORDER BY pos", to_list)? };
    dst.insert(index.min(dst.len()), id);
    c.execute("UPDATE fluxo_cards SET list=?2 WHERE id=?1", params![id, to_list]).map_err(e)?;
    if from != to_list {
        renumber(c, "fluxo_cards", &src)?;
    }
    renumber(c, "fluxo_cards", &dst)
}

pub fn card_delete(c: &Connection, id: i64) -> Result<(), String> {
    let list: Option<i64> = c.query_row("SELECT list FROM fluxo_cards WHERE id=?1", [id], |r| r.get(0)).optional().map_err(e)?;
    c.execute("DELETE FROM fluxo_cards WHERE id=?1", [id]).map_err(e)?;
    if let Some(l) = list {
        let rest = ids(c, "SELECT id FROM fluxo_cards WHERE list=?1 ORDER BY pos", l)?;
        renumber(c, "fluxo_cards", &rest)?;
    }
    Ok(())
}

/// Quadro inteiro em Markdown (formato aberto, legível em qualquer editor).
pub fn board_markdown(b: &BoardFull) -> String {
    let mut s = format!("# {}\n", b.title);
    for l in &b.lists {
        s.push_str(&format!("\n## {}\n\n", l.title));
        if l.cards.is_empty() {
            s.push_str("_(vazia)_\n");
        }
        for card in &l.cards {
            s.push_str(&format!("- [{}] {}", if card.done { "x" } else { " " }, card.title));
            if !card.label.is_empty() {
                s.push_str(&format!(" #{}", card.label));
            }
            if !card.due.is_empty() {
                s.push_str(&format!(" (prazo: {})", card.due));
            }
            s.push('\n');
            for line in card.notes.lines() {
                s.push_str(&format!("  > {line}\n"));
            }
        }
    }
    s
}

// ---------------------------------------------------------------- comandos

macro_rules! cmd {
    ($name:ident($($a:ident: $t:ty),*) -> $r:ty => |$c:ident| $body:expr) => {
        #[tauri::command]
        pub fn $name(app: AppHandle, $($a: $t),*) -> Result<$r, String> {
            let mut out: Result<$r, String> = Err(String::new());
            db::with(&app, |$c| { out = $body; Ok(()) })?;
            out
        }
    };
}

cmd!(fluxo_boards() -> Vec<Board> => |c| boards(c));
cmd!(fluxo_board_create(title: String) -> i64 => |c| board_create(c, &title));
cmd!(fluxo_board_get(id: i64) -> BoardFull => |c| board_get(c, id));
cmd!(fluxo_board_rename(id: i64, title: String) -> () => |c| board_rename(c, id, &title));
cmd!(fluxo_board_delete(id: i64) -> () => |c| board_delete(c, id));
cmd!(fluxo_list_create(board: i64, title: String) -> i64 => |c| list_create(c, board, &title));
cmd!(fluxo_list_rename(id: i64, title: String) -> () => |c| list_rename(c, id, &title));
cmd!(fluxo_list_delete(id: i64) -> () => |c| list_delete(c, id));
cmd!(fluxo_list_move(id: i64, index: usize) -> () => |c| list_move(c, id, index));
cmd!(fluxo_card_create(list: i64, title: String) -> i64 => |c| card_create(c, list, &title));
cmd!(fluxo_card_update(id: i64, patch: CardPatch) -> () => |c| card_update(c, id, &patch));
cmd!(fluxo_card_move(id: i64, to_list: i64, index: usize) -> () => |c| card_move(c, id, to_list, index));
cmd!(fluxo_card_delete(id: i64) -> () => |c| card_delete(c, id));

/// Exporta o quadro em Markdown para ~/Downloads/Excalibur. Devolve o caminho.
#[tauri::command]
pub fn fluxo_export(app: AppHandle, id: i64) -> Result<String, String> {
    let mut md = String::new();
    let mut title = String::new();
    db::with(&app, |c| {
        if let Ok(b) = board_get(c, id) {
            md = board_markdown(&b);
            title = b.title;
        }
        Ok(())
    })?;
    if md.is_empty() {
        return Err("Quadro não encontrado.".into());
    }
    crate::downloads::save_bytes(&format!("{title}.md"), md.as_bytes()).map(|p| p.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c
    }
    fn titles(b: &BoardFull, li: usize) -> Vec<String> {
        b.lists[li].cards.iter().map(|c| c.title.clone()).collect()
    }

    #[test]
    fn board_starts_with_three_lists() {
        let c = conn();
        let b = board_create(&c, "Projeto Excalibur").unwrap();
        let full = board_get(&c, b).unwrap();
        let names: Vec<_> = full.lists.iter().map(|l| l.title.as_str()).collect();
        assert_eq!(names, ["A fazer", "Fazendo", "Feito"]);
        assert!(board_create(&c, "   ").is_err());
    }

    #[test]
    fn move_cards_between_and_within_lists() {
        let c = conn();
        let b = board_create(&c, "Q").unwrap();
        let ls: Vec<i64> = board_get(&c, b).unwrap().lists.iter().map(|l| l.id).collect();
        let a = card_create(&c, ls[0], "A").unwrap();
        let bb = card_create(&c, ls[0], "B").unwrap();
        card_create(&c, ls[0], "C").unwrap();
        card_move(&c, a, ls[0], 2).unwrap(); // reordenar
        assert_eq!(titles(&board_get(&c, b).unwrap(), 0), ["B", "C", "A"]);
        card_move(&c, bb, ls[1], 0).unwrap(); // outra lista
        let f = board_get(&c, b).unwrap();
        assert_eq!(titles(&f, 0), ["C", "A"]);
        assert_eq!(titles(&f, 1), ["B"]);
        card_move(&c, a, ls[1], 99).unwrap(); // índice além do fim = último
        assert_eq!(titles(&board_get(&c, b).unwrap(), 1), ["B", "A"]);
        let pos: Vec<i64> = ids(&c, "SELECT pos FROM fluxo_cards WHERE list=?1 ORDER BY pos", ls[1]).unwrap();
        assert_eq!(pos, [0, 1], "posições contínuas depois de mover");
    }

    #[test]
    fn cards_cannot_jump_boards_and_lists_reorder() {
        let c = conn();
        let b1 = board_create(&c, "Um").unwrap();
        let b2 = board_create(&c, "Dois").unwrap();
        let l1 = board_get(&c, b1).unwrap().lists[0].id;
        let l2 = board_get(&c, b2).unwrap().lists[0].id;
        let card = card_create(&c, l1, "x").unwrap();
        assert!(card_move(&c, card, l2, 0).is_err());
        let feito = board_get(&c, b1).unwrap().lists[2].id;
        list_move(&c, feito, 0).unwrap();
        assert_eq!(board_get(&c, b1).unwrap().lists[0].title, "Feito");
    }

    #[test]
    fn update_validates_and_delete_cascades() {
        let c = conn();
        let b = board_create(&c, "Q").unwrap();
        let l = board_get(&c, b).unwrap().lists[0].id;
        let id = card_create(&c, l, "Tarefa").unwrap();
        card_update(&c, id, &CardPatch { notes: Some("linha 1\nlinha 2".into()), label: Some("vermelho".into()), due: Some("2026-12-31".into()), done: Some(true), ..Default::default() }).unwrap();
        assert!(card_update(&c, id, &CardPatch { label: Some("rosa-choque".into()), ..Default::default() }).is_err());
        assert!(card_update(&c, id, &CardPatch { due: Some("31/12/2026".into()), ..Default::default() }).is_err());
        let full = board_get(&c, b).unwrap();
        let card = &full.lists[0].cards[0];
        assert!(card.done && card.label == "vermelho" && card.due == "2026-12-31");
        let md = board_markdown(&full);
        assert!(md.contains("- [x] Tarefa #vermelho (prazo: 2026-12-31)") && md.contains("  > linha 2"), "{md}");
        board_delete(&c, b).unwrap();
        let left: i64 = c.query_row("SELECT COUNT(*) FROM fluxo_cards", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0, "excluir o quadro remove listas e cartões");
    }
}
