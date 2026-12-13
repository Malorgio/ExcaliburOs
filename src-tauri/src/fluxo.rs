//! Fluxo: quadros no estilo Trello (quadros → listas → cartões), 100% local no SQLite.
//! Etiquetas do quadro (cor + nome), membros, datas de início/entrega com "concluída", descrição, checklists,
//! comentários, anexos (arquivo local ou link), capa, arquivamento e atividade.
//! A lógica fica em funções sobre `&Connection` (testadas com banco em memória); os comandos só abrem o banco.
//! O quadro é local até o usuário compartilhar com um servidor do Arauto (decisão #233): isso fica em `fluxo_rede.rs`,
//! que registra o que cada comando mudou (`cmd_quadro!`).

use crate::db;
use crate::fluxo_rede::{self as rede, Compartilhado};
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
CREATE TABLE IF NOT EXISTS fluxo_labels(id INTEGER PRIMARY KEY, board INTEGER NOT NULL REFERENCES fluxo_boards(id) ON DELETE CASCADE,
  color TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', pos INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fluxo_card_labels(card INTEGER NOT NULL REFERENCES fluxo_cards(id) ON DELETE CASCADE,
  label INTEGER NOT NULL REFERENCES fluxo_labels(id) ON DELETE CASCADE, PRIMARY KEY(card, label));
CREATE TABLE IF NOT EXISTS fluxo_members(id INTEGER PRIMARY KEY, board INTEGER NOT NULL REFERENCES fluxo_boards(id) ON DELETE CASCADE,
  name TEXT NOT NULL, npub TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fluxo_card_members(card INTEGER NOT NULL REFERENCES fluxo_cards(id) ON DELETE CASCADE,
  member INTEGER NOT NULL REFERENCES fluxo_members(id) ON DELETE CASCADE, PRIMARY KEY(card, member));
CREATE TABLE IF NOT EXISTS fluxo_checklists(id INTEGER PRIMARY KEY, card INTEGER NOT NULL REFERENCES fluxo_cards(id) ON DELETE CASCADE,
  title TEXT NOT NULL, pos INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fluxo_check_items(id INTEGER PRIMARY KEY, checklist INTEGER NOT NULL REFERENCES fluxo_checklists(id) ON DELETE CASCADE,
  text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, pos INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fluxo_comments(id INTEGER PRIMARY KEY, card INTEGER NOT NULL REFERENCES fluxo_cards(id) ON DELETE CASCADE,
  author TEXT NOT NULL, text TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fluxo_attachments(id INTEGER PRIMARY KEY, card INTEGER NOT NULL REFERENCES fluxo_cards(id) ON DELETE CASCADE,
  name TEXT NOT NULL, target TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fluxo_activity(id INTEGER PRIMARY KEY, board INTEGER NOT NULL REFERENCES fluxo_boards(id) ON DELETE CASCADE,
  card INTEGER, author TEXT NOT NULL, text TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS fluxo_activity_card ON fluxo_activity(card, ts);
CREATE INDEX IF NOT EXISTS fluxo_comments_card ON fluxo_comments(card);
CREATE INDEX IF NOT EXISTS fluxo_attachments_card ON fluxo_attachments(card);
CREATE INDEX IF NOT EXISTS fluxo_checklists_card ON fluxo_checklists(card);
CREATE INDEX IF NOT EXISTS fluxo_check_items_list ON fluxo_check_items(checklist);
";

/// Cores das etiquetas, na ordem do Trello (a interface decide o tom em cada tema).
pub const COLORS: &[&str] = &["verde", "amarelo", "laranja", "vermelho", "roxo", "azul", "celeste", "lima", "rosa", "preto"];
/// Cores de capa e de fundo do quadro.
pub const COVERS: &[&str] = &["", "verde", "amarelo", "laranja", "vermelho", "roxo", "azul", "celeste", "lima", "rosa", "preto"];
/// Galeria local de fundos do quadro (no lugar do Unsplash do trello-clone: nada sai da máquina). Valor salvo: `img:<nome>`,
/// servido de `src/assets/wallpapers/<nome>.svg`. Lista fechada: nenhum caminho vindo da interface vira URL.
pub const FUNDOS_IMG: &[&str] = &["brumas", "floresta", "mares", "ondas", "poente"];

/// Fundo válido: cor da paleta, vazio ou imagem da galeria.
pub fn fundo_valido(bg: &str) -> bool {
    COVERS.contains(&bg) || bg.strip_prefix("img:").is_some_and(|n| FUNDOS_IMG.contains(&n))
}

/// Modelos de quadro (página "Modelos", como no trello-clone): id, nome e listas.
pub const MODELOS: &[(&str, &str, &[&str])] = &[
    ("kanban", "Kanban", &["A fazer", "Fazendo", "Feito"]),
    ("projeto", "Gestão de projeto", &["Ideias", "Backlog", "Em andamento", "Em revisão", "Concluído"]),
    ("sprint", "Sprint (Scrum)", &["Backlog do produto", "Backlog da sprint", "Em andamento", "Em teste", "Pronto"]),
    ("conteudo", "Calendário de conteúdo", &["Pautas", "Rascunho", "Edição", "Agendado", "Publicado"]),
    ("vendas", "Funil de vendas", &["Leads", "Contato feito", "Proposta enviada", "Negociação", "Fechado"]),
    ("pessoal", "Organização pessoal", &["Hoje", "Esta semana", "Algum dia", "Feito"]),
];

/// Colunas novas em bancos de versões anteriores (ALTER TABLE não é idempotente no SQLite).
pub fn migrate(c: &Connection) -> rusqlite::Result<()> {
    let has = |table: &str, col: &str| -> rusqlite::Result<bool> {
        let mut st = c.prepare(&format!("PRAGMA table_info({table})"))?;
        let names: Vec<String> = st.query_map([], |r| r.get(1))?.collect::<Result<_, _>>()?;
        Ok(names.iter().any(|n| n == col))
    };
    for (table, col, ddl) in [
        ("fluxo_boards", "bg", "ALTER TABLE fluxo_boards ADD COLUMN bg TEXT NOT NULL DEFAULT ''"),
        ("fluxo_lists", "archived", "ALTER TABLE fluxo_lists ADD COLUMN archived INTEGER NOT NULL DEFAULT 0"),
        ("fluxo_cards", "start", "ALTER TABLE fluxo_cards ADD COLUMN start TEXT NOT NULL DEFAULT ''"),
        ("fluxo_cards", "cover", "ALTER TABLE fluxo_cards ADD COLUMN cover TEXT NOT NULL DEFAULT ''"),
        ("fluxo_cards", "archived", "ALTER TABLE fluxo_cards ADD COLUMN archived INTEGER NOT NULL DEFAULT 0"),
    ] {
        if !has(table, col)? {
            c.execute_batch(ddl)?;
        }
    }
    for table in crate::fluxo_rede::COM_UID {
        if !has(table, "uid")? {
            c.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN uid TEXT NOT NULL DEFAULT ''"))?;
        }
    }
    // quadros antigos ganham as etiquetas-padrão; a etiqueta única antiga vira etiqueta do quadro
    let boards: Vec<i64> = c.prepare("SELECT id FROM fluxo_boards WHERE id NOT IN (SELECT DISTINCT board FROM fluxo_labels)")?
        .query_map([], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    for b in boards {
        default_labels(c, b)?;
    }
    c.execute_batch(
        "INSERT OR IGNORE INTO fluxo_card_labels(card, label)
           SELECT fc.id, fl.id FROM fluxo_cards fc JOIN fluxo_lists l ON l.id = fc.list
           JOIN fluxo_labels fl ON fl.board = l.board AND fl.color = fc.label WHERE fc.label <> '';
         UPDATE fluxo_cards SET label = '' WHERE label <> '';",
    )
}

fn default_labels(c: &Connection, board: i64) -> rusqlite::Result<()> {
    for (i, color) in COLORS.iter().take(6).enumerate() {
        c.execute("INSERT INTO fluxo_labels(board, color, name, pos) VALUES(?1, ?2, '', ?3)", params![board, color, i as i64])?;
    }
    Ok(())
}

// ---------------------------------------------------------------- tipos

#[derive(Serialize, Debug, PartialEq)]
pub struct Board {
    pub id: i64,
    pub title: String,
    pub bg: String,
    pub share: Option<Compartilhado>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Label {
    pub id: i64,
    pub color: String,
    pub name: String,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Member {
    pub id: i64,
    pub name: String,
    pub npub: String,
    pub me: bool,
    /// vem do servidor do Arauto com que o quadro está compartilhado
    pub team: bool,
    /// avatar e matiz do perfil no servidor (vazio fora dele)
    pub avatar: String,
    pub color: u16,
}

/// Frente do cartão (o que aparece na lista).
#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Card {
    pub id: i64,
    pub title: String,
    /// Descrição (Markdown).
    pub notes: String,
    pub labels: Vec<i64>,
    pub members: Vec<i64>,
    pub start: String,
    pub due: String,
    pub done: bool,
    pub cover: String,
    pub check_done: i64,
    pub check_total: i64,
    pub comments: i64,
    pub attachments: i64,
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
    pub bg: String,
    pub share: Option<Compartilhado>,
    pub labels: Vec<Label>,
    pub members: Vec<Member>,
    pub lists: Vec<List>,
}

#[derive(Serialize, Debug, Clone)]
pub struct CheckItem {
    pub id: i64,
    pub text: String,
    pub done: bool,
}

#[derive(Serialize, Debug, Clone)]
pub struct Checklist {
    pub id: i64,
    pub title: String,
    pub items: Vec<CheckItem>,
}

#[derive(Serialize, Debug, Clone)]
pub struct Comment {
    pub id: i64,
    pub author: String,
    pub text: String,
    pub ts: i64,
}

#[derive(Serialize, Debug, Clone)]
pub struct Attachment {
    pub id: i64,
    pub name: String,
    pub target: String,
    pub ts: i64,
}

#[derive(Serialize, Debug, Clone)]
pub struct Activity {
    pub author: String,
    pub text: String,
    pub ts: i64,
}

/// Verso do cartão (o cartão aberto).
#[derive(Serialize, Debug)]
pub struct CardFull {
    #[serde(flatten)]
    pub card: Card,
    pub board: i64,
    pub list: i64,
    pub list_title: String,
    pub archived: bool,
    pub checklists: Vec<Checklist>,
    pub comments_list: Vec<Comment>,
    pub attachments_list: Vec<Attachment>,
    pub activity: Vec<Activity>,
}

#[derive(Deserialize, Default)]
pub struct CardPatch {
    pub title: Option<String>,
    pub notes: Option<String>,
    pub start: Option<String>,
    pub due: Option<String>,
    pub done: Option<bool>,
    pub cover: Option<String>,
    /// legado: cor de etiqueta única (vira etiqueta do quadro)
    pub label: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct Archived {
    pub lists: Vec<(i64, String)>,
    pub cards: Vec<(i64, String, String)>,
}

// ---------------------------------------------------------------- validação

fn e(err: rusqlite::Error) -> String {
    err.to_string()
}

fn clean_title(s: &str, what: &str) -> Result<String, String> {
    let t = s.trim();
    if t.is_empty() || t.chars().count() > 300 || t.chars().any(char::is_control) {
        return Err(format!("{what}: informe um título de até 300 caracteres."));
    }
    Ok(t.to_string())
}

fn clean_text(s: &str, max: usize, what: &str) -> Result<String, String> {
    if s.len() > max {
        return Err(format!("{what} longo demais."));
    }
    Ok(s.chars().filter(|c| !c.is_control() || *c == '\n' || *c == '\t').collect())
}

/// Data: vazia, AAAA-MM-DD ou AAAA-MM-DDTHH:MM.
pub(crate) fn valid_date(s: &str) -> bool {
    let b = s.as_bytes();
    let date = |b: &[u8]| b.len() == 10 && b[4] == b'-' && b[7] == b'-' && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit());
    s.is_empty() || date(b) || (b.len() == 16 && date(&b[..10]) && b[10] == b'T' && b[13] == b':' && [11, 12, 14, 15].iter().all(|&i| b[i].is_ascii_digit()))
}

fn author(c: &Connection) -> String {
    c.query_row("SELECT name FROM account WHERE id = 1", [], |r| r.get::<_, String>(0)).ok().filter(|n| !n.trim().is_empty()).unwrap_or_else(|| "Você".into())
}

fn log(c: &Connection, board: i64, card: Option<i64>, text: &str) -> Result<(), String> {
    c.execute("INSERT INTO fluxo_activity(board, card, author, text, ts) VALUES(?1, ?2, ?3, ?4, ?5)", params![board, card, author(c), text, now_secs() as i64]).map_err(e).map(|_| ())
}

fn ids(c: &Connection, sql: &str, key: i64) -> Result<Vec<i64>, String> {
    let mut st = c.prepare(sql).map_err(e)?;
    let v = st.query_map([key], |r| r.get(0)).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    Ok(v)
}

/// Regrava as posições 0..n na ordem dada (tabelas fixas, sem SQL vindo de fora).
fn renumber(c: &Connection, table: &str, order: &[i64]) -> Result<(), String> {
    let sql = match table {
        "fluxo_lists" => "UPDATE fluxo_lists SET pos=?2 WHERE id=?1",
        "fluxo_checklists" => "UPDATE fluxo_checklists SET pos=?2 WHERE id=?1",
        "fluxo_check_items" => "UPDATE fluxo_check_items SET pos=?2 WHERE id=?1",
        _ => "UPDATE fluxo_cards SET pos=?2 WHERE id=?1",
    };
    for (i, id) in order.iter().enumerate() {
        c.execute(sql, params![id, i as i64]).map_err(e)?;
    }
    Ok(())
}

fn board_of_list(c: &Connection, list: i64) -> Result<i64, String> {
    c.query_row("SELECT board FROM fluxo_lists WHERE id=?1", [list], |r| r.get(0)).optional().map_err(e)?.ok_or_else(|| "Lista não encontrada.".to_string())
}

fn card_loc(c: &Connection, card: i64) -> Result<(i64, i64, String, String), String> {
    c.query_row(
        "SELECT l.board, fc.list, l.title, fc.title FROM fluxo_cards fc JOIN fluxo_lists l ON l.id = fc.list WHERE fc.id = ?1",
        [card],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )
    .optional()
    .map_err(e)?
    .ok_or_else(|| "Cartão não encontrado.".to_string())
}

fn board_of_checklist(c: &Connection, cl: i64) -> Result<(i64, i64), String> {
    let card: i64 = c.query_row("SELECT card FROM fluxo_checklists WHERE id=?1", [cl], |r| r.get(0)).optional().map_err(e)?.ok_or("Checklist não encontrada.")?;
    Ok((card_loc(c, card)?.0, card))
}

// ---------------------------------------------------------------- quadros

pub fn boards(c: &Connection) -> Result<Vec<Board>, String> {
    let mut st = c.prepare("SELECT id, title, bg FROM fluxo_boards ORDER BY ts DESC").map_err(e)?;
    let rows = st.query_map([], |r| Ok(Board { id: r.get(0)?, title: r.get(1)?, bg: r.get(2)?, share: None })).map_err(e)?;
    let mut v: Vec<Board> = rows.collect::<Result<_, _>>().map_err(e)?;
    for b in &mut v {
        b.share = rede::info(c, b.id)?;
    }
    Ok(v)
}

/// Cria um quadro com as três listas de costume, as etiquetas-padrão e você como membro.
pub fn board_create(c: &Connection, title: &str) -> Result<i64, String> {
    board_from_template(c, title, "kanban", "")
}

/// Cria um quadro a partir de um modelo (listas prontas) com fundo escolhido. Tudo numa transação.
pub fn board_from_template(c: &Connection, title: &str, modelo: &str, bg: &str) -> Result<i64, String> {
    let title = clean_title(title, "Quadro")?;
    let listas = MODELOS.iter().find(|m| m.0 == modelo).map(|m| m.2).ok_or("Modelo desconhecido.")?;
    if !fundo_valido(bg) {
        return Err("Fundo inválido.".into());
    }
    let tx = c.unchecked_transaction().map_err(e)?;
    c.execute("INSERT INTO fluxo_boards(title, ts, bg) VALUES(?1, ?2, ?3)", params![title, now_secs() as i64, bg]).map_err(e)?;
    let id = c.last_insert_rowid();
    for (i, l) in listas.iter().enumerate() {
        c.execute("INSERT INTO fluxo_lists(board, title, pos) VALUES(?1, ?2, ?3)", params![id, l, i as i64]).map_err(e)?;
    }
    default_labels(c, id).map_err(e)?;
    c.execute("INSERT INTO fluxo_members(board, name, ts) VALUES(?1, ?2, ?3)", params![id, author(c), now_secs() as i64]).map_err(e)?;
    log(c, id, None, "criou este quadro")?;
    tx.commit().map_err(e)?;
    Ok(id)
}

fn labels(c: &Connection, board: i64) -> Result<Vec<Label>, String> {
    let mut st = c.prepare("SELECT id, color, name FROM fluxo_labels WHERE board=?1 ORDER BY pos, id").map_err(e)?;
    let v = st.query_map([board], |r| Ok(Label { id: r.get(0)?, color: r.get(1)?, name: r.get(2)? })).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    Ok(v)
}

fn members(c: &Connection, board: i64) -> Result<Vec<Member>, String> {
    let meu = rede::meu_uid(c, board)?;
    let server = rede::info(c, board)?.map(|s| s.server);
    let team = match &server {
        Some(s) => rede::equipe(c, s)?,
        None => Default::default(),
    };
    let mut st = c.prepare("SELECT id, name, npub, uid FROM fluxo_members WHERE board=?1 ORDER BY ts, id").map_err(e)?;
    let mut v: Vec<Member> = st
        .query_map([board], |r| {
            let uid: String = r.get(3)?;
            let p = server.as_deref().map(|s| crate::arauto_perfil::ler(c, s, &uid)).unwrap_or_default();
            Ok(Member { avatar: p.avatar, color: p.color, id: r.get(0)?, name: r.get(1)?, npub: r.get(2)?, me: meu.as_ref() == Some(&uid), team: team.contains(&uid) })
        })
        .map_err(e)?
        .collect::<Result<_, _>>()
        .map_err(e)?;
    match &meu {
        Some(_) => v.sort_by_key(|m| !m.me),
        // só neste computador: quem criou o quadro (o primeiro) sou eu
        None => {
            if let Some(m) = v.first_mut() {
                m.me = true;
            }
        }
    }
    Ok(v)
}

fn card_front(c: &Connection, id: i64) -> Result<Card, String> {
    let mut card = c
        .query_row("SELECT id, title, notes, start, due, done, cover FROM fluxo_cards WHERE id=?1", [id], |r| {
            Ok(Card {
                id: r.get(0)?,
                title: r.get(1)?,
                notes: r.get(2)?,
                start: r.get(3)?,
                due: r.get(4)?,
                done: r.get::<_, i64>(5)? != 0,
                cover: r.get(6)?,
                labels: vec![],
                members: vec![],
                check_done: 0,
                check_total: 0,
                comments: 0,
                attachments: 0,
            })
        })
        .optional()
        .map_err(e)?
        .ok_or("Cartão não encontrado.")?;
    card.labels = ids(c, "SELECT cl.label FROM fluxo_card_labels cl JOIN fluxo_labels l ON l.id = cl.label WHERE cl.card=?1 ORDER BY l.pos, l.id", id)?;
    card.members = ids(c, "SELECT member FROM fluxo_card_members WHERE card=?1 ORDER BY member", id)?;
    (card.check_done, card.check_total) = c
        .query_row(
            "SELECT COALESCE(SUM(i.done), 0), COUNT(i.id) FROM fluxo_check_items i JOIN fluxo_checklists k ON k.id = i.checklist WHERE k.card=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(e)?;
    card.comments = c.query_row("SELECT COUNT(*) FROM fluxo_comments WHERE card=?1", [id], |r| r.get(0)).map_err(e)?;
    card.attachments = c.query_row("SELECT COUNT(*) FROM fluxo_attachments WHERE card=?1", [id], |r| r.get(0)).map_err(e)?;
    Ok(card)
}

pub fn board_get(c: &Connection, id: i64) -> Result<BoardFull, String> {
    let (title, bg): (String, String) =
        c.query_row("SELECT title, bg FROM fluxo_boards WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(e)?.ok_or("Quadro não encontrado.")?;
    let mut ls = c.prepare("SELECT id, title FROM fluxo_lists WHERE board=?1 AND archived=0 ORDER BY pos").map_err(e)?;
    let lists_raw: Vec<(i64, String)> = ls.query_map([id], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    let mut lists = Vec::new();
    for (lid, ltitle) in lists_raw {
        let cards = ids(c, "SELECT id FROM fluxo_cards WHERE list=?1 AND archived=0 ORDER BY pos", lid)?.into_iter().map(|cid| card_front(c, cid)).collect::<Result<_, _>>()?;
        lists.push(List { id: lid, title: ltitle, cards });
    }
    Ok(BoardFull { id, title, bg, share: rede::info(c, id)?, labels: labels(c, id)?, members: members(c, id)?, lists })
}

#[derive(Deserialize, Default)]
pub struct BoardPatch {
    pub title: Option<String>,
    pub bg: Option<String>,
}

pub fn board_set(c: &Connection, id: i64, p: &BoardPatch) -> Result<(), String> {
    if let Some(t) = &p.title {
        c.execute("UPDATE fluxo_boards SET title=?2 WHERE id=?1", params![id, clean_title(t, "Quadro")?]).map_err(e)?;
    }
    if let Some(bg) = &p.bg {
        if !fundo_valido(bg) {
            return Err("Fundo inválido.".into());
        }
        c.execute("UPDATE fluxo_boards SET bg=?2 WHERE id=?1", params![id, bg]).map_err(e)?;
    }
    Ok(())
}

pub fn board_rename(c: &Connection, id: i64, title: &str) -> Result<(), String> {
    board_set(c, id, &BoardPatch { title: Some(title.into()), bg: None })
}

pub fn board_delete(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM fluxo_boards WHERE id=?1", [id]).map_err(e).map(|_| ())
}

// ---------------------------------------------------------------- etiquetas e membros

pub fn label_save(c: &Connection, board: i64, id: Option<i64>, color: &str, name: &str) -> Result<i64, String> {
    if !COLORS.contains(&color) {
        return Err("Cor de etiqueta inválida.".into());
    }
    let name = clean_text(name.trim(), 120, "Nome da etiqueta")?;
    match id {
        Some(id) => {
            c.execute("UPDATE fluxo_labels SET color=?2, name=?3 WHERE id=?1 AND board=?4", params![id, color, name, board]).map_err(e)?;
            Ok(id)
        }
        None => {
            let n: i64 = c.query_row("SELECT COUNT(*) FROM fluxo_labels WHERE board=?1", [board], |r| r.get(0)).map_err(e)?;
            c.execute("INSERT INTO fluxo_labels(board, color, name, pos) VALUES(?1, ?2, ?3, ?4)", params![board, color, name, n]).map_err(e)?;
            Ok(c.last_insert_rowid())
        }
    }
}

pub fn label_delete(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM fluxo_labels WHERE id=?1", [id]).map_err(e).map(|_| ())
}

pub fn card_toggle_label(c: &Connection, card: i64, label: i64) -> Result<bool, String> {
    let (board, ..) = card_loc(c, card)?;
    let lb: i64 = c.query_row("SELECT board FROM fluxo_labels WHERE id=?1", [label], |r| r.get(0)).optional().map_err(e)?.ok_or("Etiqueta não encontrada.")?;
    if lb != board {
        return Err("Etiqueta de outro quadro.".into());
    }
    if c.execute("DELETE FROM fluxo_card_labels WHERE card=?1 AND label=?2", params![card, label]).map_err(e)? > 0 {
        return Ok(false);
    }
    c.execute("INSERT INTO fluxo_card_labels(card, label) VALUES(?1, ?2)", params![card, label]).map_err(e)?;
    Ok(true)
}

pub fn member_add(c: &Connection, board: i64, name: &str, npub: &str) -> Result<i64, String> {
    let name = clean_title(name, "Membro")?;
    let npub = npub.trim();
    if !npub.is_empty() && !(npub.starts_with("npub1") && npub.len() >= 60 && npub.chars().all(|ch| ch.is_ascii_alphanumeric())) {
        return Err("Chave pública inválida (npub1…).".into());
    }
    c.execute("INSERT INTO fluxo_members(board, name, npub, ts) VALUES(?1, ?2, ?3, ?4)", params![board, name, npub, now_secs() as i64]).map_err(e)?;
    let id = c.last_insert_rowid();
    log(c, board, None, &format!("adicionou {name} ao quadro"))?;
    Ok(id)
}

pub fn member_remove(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM fluxo_members WHERE id=?1", [id]).map_err(e).map(|_| ())
}

pub fn card_toggle_member(c: &Connection, card: i64, member: i64) -> Result<bool, String> {
    let (board, ..) = card_loc(c, card)?;
    let (mb, name): (i64, String) =
        c.query_row("SELECT board, name FROM fluxo_members WHERE id=?1", [member], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(e)?.ok_or("Membro não encontrado.")?;
    if mb != board {
        return Err("Membro de outro quadro.".into());
    }
    if c.execute("DELETE FROM fluxo_card_members WHERE card=?1 AND member=?2", params![card, member]).map_err(e)? > 0 {
        log(c, board, Some(card), &format!("removeu {name} deste cartão"))?;
        return Ok(false);
    }
    c.execute("INSERT INTO fluxo_card_members(card, member) VALUES(?1, ?2)", params![card, member]).map_err(e)?;
    log(c, board, Some(card), &format!("adicionou {name} a este cartão"))?;
    Ok(true)
}

// ---------------------------------------------------------------- listas

pub fn list_create(c: &Connection, board: i64, title: &str) -> Result<i64, String> {
    let title = clean_title(title, "Lista")?;
    let n: i64 = c.query_row("SELECT COUNT(*) FROM fluxo_lists WHERE board=?1", [board], |r| r.get(0)).map_err(e)?;
    c.execute("INSERT INTO fluxo_lists(board, title, pos) VALUES(?1, ?2, ?3)", params![board, title, n]).map_err(e)?;
    let id = c.last_insert_rowid();
    log(c, board, None, &format!("adicionou a lista {title}"))?;
    Ok(id)
}

pub fn list_rename(c: &Connection, id: i64, title: &str) -> Result<(), String> {
    let title = clean_title(title, "Lista")?;
    c.execute("UPDATE fluxo_lists SET title=?2 WHERE id=?1", params![id, title]).map_err(e).map(|_| ())
}

pub fn list_delete(c: &Connection, id: i64) -> Result<(), String> {
    let board = board_of_list(c, id)?;
    c.execute("DELETE FROM fluxo_activity WHERE card IN (SELECT id FROM fluxo_cards WHERE list=?1)", [id]).map_err(e)?;
    c.execute("DELETE FROM fluxo_lists WHERE id=?1", [id]).map_err(e)?;
    let rest = ids(c, "SELECT id FROM fluxo_lists WHERE board=?1 ORDER BY pos", board)?;
    renumber(c, "fluxo_lists", &rest)
}

/// Move a lista para a posição `index` entre as listas visíveis do quadro.
pub fn list_move(c: &Connection, id: i64, index: usize) -> Result<(), String> {
    let board = board_of_list(c, id)?;
    let mut order = ids(c, "SELECT id FROM fluxo_lists WHERE board=?1 ORDER BY archived, pos", board)?;
    order.retain(|x| *x != id);
    order.insert(index.min(order.len()), id);
    renumber(c, "fluxo_lists", &order)
}

pub fn list_archive(c: &Connection, id: i64, archived: bool) -> Result<(), String> {
    let board = board_of_list(c, id)?;
    let title: String = c.query_row("SELECT title FROM fluxo_lists WHERE id=?1", [id], |r| r.get(0)).map_err(e)?;
    c.execute("UPDATE fluxo_lists SET archived=?2 WHERE id=?1", params![id, archived as i64]).map_err(e)?;
    log(c, board, None, &format!("{} a lista {title}", if archived { "arquivou" } else { "restaurou" }))
}

/// Arquiva todos os cartões da lista ("Arquivar todos os cartões nesta lista").
pub fn list_archive_cards(c: &Connection, id: i64) -> Result<usize, String> {
    let board = board_of_list(c, id)?;
    let n = c.execute("UPDATE fluxo_cards SET archived=1 WHERE list=?1 AND archived=0", [id]).map_err(e)?;
    log(c, board, None, &format!("arquivou {n} cartões de uma lista"))?;
    Ok(n)
}

/// Copia a lista com os cartões (descrição, etiquetas, datas, checklists) logo à direita dela.
pub fn list_copy(c: &Connection, id: i64, title: &str) -> Result<i64, String> {
    let board = board_of_list(c, id)?;
    let new = list_create(c, board, title)?;
    for cid in ids(c, "SELECT id FROM fluxo_cards WHERE list=?1 AND archived=0 ORDER BY pos", id)? {
        let t: String = c.query_row("SELECT title FROM fluxo_cards WHERE id=?1", [cid], |r| r.get(0)).map_err(e)?;
        card_copy(c, cid, new, usize::MAX, &t, true)?;
    }
    let pos: i64 = c.query_row("SELECT pos FROM fluxo_lists WHERE id=?1", [id], |r| r.get(0)).map_err(e)?;
    list_move(c, new, (pos + 1) as usize)?;
    Ok(new)
}

/// Ordena os cartões: "created_new", "created_old", "name", "due".
pub fn list_sort(c: &Connection, id: i64, by: &str) -> Result<(), String> {
    let sql = match by {
        "created_new" => "SELECT id FROM fluxo_cards WHERE list=?1 ORDER BY archived, ts DESC, id DESC",
        "created_old" => "SELECT id FROM fluxo_cards WHERE list=?1 ORDER BY archived, ts, id",
        "name" => "SELECT id FROM fluxo_cards WHERE list=?1 ORDER BY archived, title COLLATE NOCASE",
        "due" => "SELECT id FROM fluxo_cards WHERE list=?1 ORDER BY archived, due = '', due, pos",
        _ => return Err("Ordem desconhecida.".into()),
    };
    let order = ids(c, sql, id)?;
    renumber(c, "fluxo_cards", &order)
}

// ---------------------------------------------------------------- cartões

pub fn card_create(c: &Connection, list: i64, title: &str) -> Result<i64, String> {
    let title = clean_title(title, "Cartão")?;
    let board = board_of_list(c, list)?;
    let n: i64 = c.query_row("SELECT COUNT(*) FROM fluxo_cards WHERE list=?1", [list], |r| r.get(0)).map_err(e)?;
    c.execute("INSERT INTO fluxo_cards(list, title, pos, ts) VALUES(?1, ?2, ?3, ?4)", params![list, title, n, now_secs() as i64]).map_err(e)?;
    let id = c.last_insert_rowid();
    let lt: String = c.query_row("SELECT title FROM fluxo_lists WHERE id=?1", [list], |r| r.get(0)).map_err(e)?;
    log(c, board, Some(id), &format!("adicionou este cartão a {lt}"))?;
    Ok(id)
}

pub fn card_update(c: &Connection, id: i64, p: &CardPatch) -> Result<(), String> {
    let (board, ..) = card_loc(c, id)?;
    if let Some(t) = &p.title {
        c.execute("UPDATE fluxo_cards SET title=?2 WHERE id=?1", params![id, clean_title(t, "Cartão")?]).map_err(e)?;
    }
    if let Some(n) = &p.notes {
        c.execute("UPDATE fluxo_cards SET notes=?2 WHERE id=?1", params![id, clean_text(n, 100_000, "Descrição")?]).map_err(e)?;
    }
    for (v, col) in [(&p.start, "start"), (&p.due, "due")] {
        if let Some(d) = v {
            if !valid_date(d) {
                return Err("Data inválida (use AAAA-MM-DD ou AAAA-MM-DDTHH:MM).".into());
            }
            let sql = if col == "start" { "UPDATE fluxo_cards SET start=?2 WHERE id=?1" } else { "UPDATE fluxo_cards SET due=?2 WHERE id=?1" };
            c.execute(sql, params![id, d]).map_err(e)?;
        }
    }
    if let Some(d) = p.done {
        c.execute("UPDATE fluxo_cards SET done=?2 WHERE id=?1", params![id, d as i64]).map_err(e)?;
        log(c, board, Some(id), if d { "marcou a data de entrega como concluída" } else { "marcou a data de entrega como não concluída" })?;
    }
    if let Some(cv) = &p.cover {
        if !COVERS.contains(&cv.as_str()) {
            return Err("Capa inválida.".into());
        }
        c.execute("UPDATE fluxo_cards SET cover=?2 WHERE id=?1", params![id, cv]).map_err(e)?;
    }
    if let Some(l) = &p.label {
        // legado: liga a etiqueta do quadro com essa cor
        if !l.is_empty() {
            let lid: i64 = c.query_row("SELECT id FROM fluxo_labels WHERE board=?1 AND color=?2 ORDER BY pos LIMIT 1", params![board, l], |r| r.get(0)).optional().map_err(e)?.ok_or("Etiqueta inválida.")?;
            c.execute("INSERT OR IGNORE INTO fluxo_card_labels(card, label) VALUES(?1, ?2)", params![id, lid]).map_err(e)?;
        }
    }
    Ok(())
}

/// Move o cartão para `to_list` na posição `index` (mesma lista = reordenar).
pub fn card_move(c: &Connection, id: i64, to_list: i64, index: usize) -> Result<(), String> {
    let (board, from, from_title, _) = card_loc(c, id)?;
    if board != board_of_list(c, to_list)? {
        return Err("Só é possível mover cartões dentro do mesmo quadro.".into());
    }
    let mut src = ids(c, "SELECT id FROM fluxo_cards WHERE list=?1 ORDER BY archived, pos", from)?;
    src.retain(|x| *x != id);
    let mut dst = if from == to_list { src.clone() } else { ids(c, "SELECT id FROM fluxo_cards WHERE list=?1 ORDER BY archived, pos", to_list)? };
    dst.insert(index.min(dst.len()), id);
    c.execute("UPDATE fluxo_cards SET list=?2 WHERE id=?1", params![id, to_list]).map_err(e)?;
    if from != to_list {
        renumber(c, "fluxo_cards", &src)?;
        let to_title: String = c.query_row("SELECT title FROM fluxo_lists WHERE id=?1", [to_list], |r| r.get(0)).map_err(e)?;
        log(c, board, Some(id), &format!("moveu este cartão de {from_title} para {to_title}"))?;
    }
    renumber(c, "fluxo_cards", &dst)
}

/// Copia o cartão (como "Copiar cartão" do Trello: manter checklists, etiquetas, membros, datas e descrição).
pub fn card_copy(c: &Connection, id: i64, to_list: i64, index: usize, title: &str, keep: bool) -> Result<i64, String> {
    let (board, ..) = card_loc(c, id)?;
    if board != board_of_list(c, to_list)? {
        return Err("Só é possível copiar dentro do mesmo quadro.".into());
    }
    let new = card_create(c, to_list, title)?;
    if keep {
        c.execute(
            "UPDATE fluxo_cards SET notes=(SELECT notes FROM fluxo_cards WHERE id=?1), start=(SELECT start FROM fluxo_cards WHERE id=?1),
             due=(SELECT due FROM fluxo_cards WHERE id=?1), cover=(SELECT cover FROM fluxo_cards WHERE id=?1) WHERE id=?2",
            params![id, new],
        )
        .map_err(e)?;
        c.execute("INSERT INTO fluxo_card_labels(card, label) SELECT ?2, label FROM fluxo_card_labels WHERE card=?1", params![id, new]).map_err(e)?;
        c.execute("INSERT INTO fluxo_card_members(card, member) SELECT ?2, member FROM fluxo_card_members WHERE card=?1", params![id, new]).map_err(e)?;
        for cl in ids(c, "SELECT id FROM fluxo_checklists WHERE card=?1 ORDER BY pos", id)? {
            let t: String = c.query_row("SELECT title FROM fluxo_checklists WHERE id=?1", [cl], |r| r.get(0)).map_err(e)?;
            let ncl = checklist_add(c, new, &t)?;
            c.execute("INSERT INTO fluxo_check_items(checklist, text, done, pos) SELECT ?2, text, done, pos FROM fluxo_check_items WHERE checklist=?1", params![cl, ncl]).map_err(e)?;
        }
    }
    card_move(c, new, to_list, index)?;
    Ok(new)
}

pub fn card_archive(c: &Connection, id: i64, archived: bool) -> Result<(), String> {
    let (board, ..) = card_loc(c, id)?;
    c.execute("UPDATE fluxo_cards SET archived=?2 WHERE id=?1", params![id, archived as i64]).map_err(e)?;
    log(c, board, Some(id), if archived { "arquivou este cartão" } else { "enviou este cartão de volta ao quadro" })
}

pub fn card_delete(c: &Connection, id: i64) -> Result<(), String> {
    let list: Option<i64> = c.query_row("SELECT list FROM fluxo_cards WHERE id=?1", [id], |r| r.get(0)).optional().map_err(e)?;
    // sem isto a atividade ficava órfã e reaparecia no próximo cartão que reusasse o id
    c.execute("DELETE FROM fluxo_activity WHERE card=?1", [id]).map_err(e)?;
    c.execute("DELETE FROM fluxo_cards WHERE id=?1", [id]).map_err(e)?;
    if let Some(l) = list {
        let rest = ids(c, "SELECT id FROM fluxo_cards WHERE list=?1 ORDER BY archived, pos", l)?;
        renumber(c, "fluxo_cards", &rest)?;
    }
    Ok(())
}

pub fn card_get(c: &Connection, id: i64) -> Result<CardFull, String> {
    let (board, list, list_title, _) = card_loc(c, id)?;
    let archived: bool = c.query_row("SELECT archived FROM fluxo_cards WHERE id=?1", [id], |r| r.get::<_, i64>(0)).map_err(e)? != 0;
    let mut checklists = Vec::new();
    for cl in ids(c, "SELECT id FROM fluxo_checklists WHERE card=?1 ORDER BY pos", id)? {
        let title: String = c.query_row("SELECT title FROM fluxo_checklists WHERE id=?1", [cl], |r| r.get(0)).map_err(e)?;
        let mut st = c.prepare("SELECT id, text, done FROM fluxo_check_items WHERE checklist=?1 ORDER BY pos").map_err(e)?;
        let items = st.query_map([cl], |r| Ok(CheckItem { id: r.get(0)?, text: r.get(1)?, done: r.get::<_, i64>(2)? != 0 })).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
        checklists.push(Checklist { id: cl, title, items });
    }
    let mut st = c.prepare("SELECT id, author, text, ts FROM fluxo_comments WHERE card=?1 ORDER BY ts DESC, uid DESC, id DESC").map_err(e)?;
    let comments_list = st.query_map([id], |r| Ok(Comment { id: r.get(0)?, author: r.get(1)?, text: r.get(2)?, ts: r.get(3)? })).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    let mut st = c.prepare("SELECT id, name, target, ts FROM fluxo_attachments WHERE card=?1 ORDER BY ts DESC, uid DESC, id DESC").map_err(e)?;
    let attachments_list = st.query_map([id], |r| Ok(Attachment { id: r.get(0)?, name: r.get(1)?, target: r.get(2)?, ts: r.get(3)? })).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    let mut st = c.prepare("SELECT author, text, ts FROM fluxo_activity WHERE card=?1 ORDER BY ts DESC, uid DESC, id DESC LIMIT 100").map_err(e)?;
    let activity = st.query_map([id], |r| Ok(Activity { author: r.get(0)?, text: r.get(1)?, ts: r.get(2)? })).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    Ok(CardFull { card: card_front(c, id)?, board, list, list_title, archived, checklists, comments_list, attachments_list, activity })
}

// ---------------------------------------------------------------- checklists, comentários, anexos

pub fn checklist_add(c: &Connection, card: i64, title: &str) -> Result<i64, String> {
    let (board, ..) = card_loc(c, card)?;
    let title = clean_title(title, "Checklist")?;
    let n: i64 = c.query_row("SELECT COUNT(*) FROM fluxo_checklists WHERE card=?1", [card], |r| r.get(0)).map_err(e)?;
    c.execute("INSERT INTO fluxo_checklists(card, title, pos) VALUES(?1, ?2, ?3)", params![card, title, n]).map_err(e)?;
    let id = c.last_insert_rowid();
    log(c, board, Some(card), &format!("adicionou a checklist {title} a este cartão"))?;
    Ok(id)
}

pub fn checklist_rename(c: &Connection, id: i64, title: &str) -> Result<(), String> {
    c.execute("UPDATE fluxo_checklists SET title=?2 WHERE id=?1", params![id, clean_title(title, "Checklist")?]).map_err(e).map(|_| ())
}

pub fn checklist_delete(c: &Connection, id: i64) -> Result<(), String> {
    let (board, card) = board_of_checklist(c, id)?;
    let title: String = c.query_row("SELECT title FROM fluxo_checklists WHERE id=?1", [id], |r| r.get(0)).map_err(e)?;
    c.execute("DELETE FROM fluxo_checklists WHERE id=?1", [id]).map_err(e)?;
    log(c, board, Some(card), &format!("removeu a checklist {title} deste cartão"))
}

pub fn item_add(c: &Connection, checklist: i64, text: &str) -> Result<i64, String> {
    board_of_checklist(c, checklist)?;
    let text = clean_title(text, "Item")?;
    let n: i64 = c.query_row("SELECT COUNT(*) FROM fluxo_check_items WHERE checklist=?1", [checklist], |r| r.get(0)).map_err(e)?;
    c.execute("INSERT INTO fluxo_check_items(checklist, text, pos) VALUES(?1, ?2, ?3)", params![checklist, text, n]).map_err(e)?;
    Ok(c.last_insert_rowid())
}

pub fn item_update(c: &Connection, id: i64, text: Option<&str>, done: Option<bool>) -> Result<(), String> {
    let cl: i64 = c.query_row("SELECT checklist FROM fluxo_check_items WHERE id=?1", [id], |r| r.get(0)).optional().map_err(e)?.ok_or("Item não encontrado.")?;
    if let Some(t) = text {
        c.execute("UPDATE fluxo_check_items SET text=?2 WHERE id=?1", params![id, clean_title(t, "Item")?]).map_err(e)?;
    }
    if let Some(d) = done {
        c.execute("UPDATE fluxo_check_items SET done=?2 WHERE id=?1", params![id, d as i64]).map_err(e)?;
        if d {
            let (board, card) = board_of_checklist(c, cl)?;
            let t: String = c.query_row("SELECT text FROM fluxo_check_items WHERE id=?1", [id], |r| r.get(0)).map_err(e)?;
            log(c, board, Some(card), &format!("concluiu {t} neste cartão"))?;
        }
    }
    Ok(())
}

pub fn item_delete(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM fluxo_check_items WHERE id=?1", [id]).map_err(e).map(|_| ())
}

pub fn comment_add(c: &Connection, card: i64, text: &str) -> Result<i64, String> {
    card_loc(c, card)?;
    let text = clean_text(text.trim(), 16_000, "Comentário")?;
    if text.is_empty() {
        return Err("Comentário vazio.".into());
    }
    c.execute("INSERT INTO fluxo_comments(card, author, text, ts) VALUES(?1, ?2, ?3, ?4)", params![card, author(c), text, now_secs() as i64]).map_err(e)?;
    Ok(c.last_insert_rowid())
}

pub fn comment_delete(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM fluxo_comments WHERE id=?1", [id]).map_err(e).map(|_| ())
}

/// Anexo: link http(s) ou arquivo local (validado por `files::scoped` no comando).
pub fn attach_add(c: &Connection, card: i64, name: &str, target: &str) -> Result<i64, String> {
    let (board, ..) = card_loc(c, card)?;
    let name = clean_title(name, "Anexo")?;
    c.execute("INSERT INTO fluxo_attachments(card, name, target, ts) VALUES(?1, ?2, ?3, ?4)", params![card, name, target, now_secs() as i64]).map_err(e)?;
    let id = c.last_insert_rowid();
    log(c, board, Some(card), &format!("anexou {name} a este cartão"))?;
    Ok(id)
}

pub fn attach_delete(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM fluxo_attachments WHERE id=?1", [id]).map_err(e).map(|_| ())
}

pub fn archived(c: &Connection, board: i64) -> Result<Archived, String> {
    let mut st = c.prepare("SELECT id, title FROM fluxo_lists WHERE board=?1 AND archived=1 ORDER BY pos").map_err(e)?;
    let lists = st.query_map([board], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    let mut st = c
        .prepare("SELECT fc.id, fc.title, l.title FROM fluxo_cards fc JOIN fluxo_lists l ON l.id = fc.list WHERE l.board=?1 AND fc.archived=1 ORDER BY fc.ts DESC, l.pos, fc.pos")
        .map_err(e)?;
    let cards = st.query_map([board], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
    Ok(Archived { lists, cards })
}

/// Quadro inteiro em Markdown (formato aberto, legível em qualquer editor).
pub fn board_markdown(b: &BoardFull) -> String {
    let lname = |id: &i64| b.labels.iter().find(|l| l.id == *id).map(|l| if l.name.is_empty() { l.color.clone() } else { l.name.clone() }).unwrap_or_default();
    let mname = |id: &i64| b.members.iter().find(|m| m.id == *id).map(|m| m.name.clone()).unwrap_or_default();
    let mut s = format!("# {}\n", b.title);
    for l in &b.lists {
        s.push_str(&format!("\n## {}\n\n", l.title));
        if l.cards.is_empty() {
            s.push_str("_(vazia)_\n");
        }
        for card in &l.cards {
            s.push_str(&format!("- [{}] {}", if card.done { "x" } else { " " }, card.title));
            for id in &card.labels {
                s.push_str(&format!(" #{}", lname(id).replace(' ', "-")));
            }
            for id in &card.members {
                s.push_str(&format!(" @{}", mname(id).replace(' ', "-")));
            }
            if !card.due.is_empty() {
                s.push_str(&format!(" (prazo: {})", card.due));
            }
            if card.check_total > 0 {
                s.push_str(&format!(" [{}/{}]", card.check_done, card.check_total));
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
    // mudança num quadro: passa por `mudando`
    ($name:ident($($a:ident: $t:ty),*) -> $r:ty, $alvo:expr => |$c:ident| $body:expr) => {
        #[tauri::command]
        pub fn $name(app: AppHandle, $($a: $t),*) -> Result<$r, String> {
            mudando(&app, $alvo, |$c| $body)
        }
    };
}

/// De que quadro é a linha que o comando vai mexer.
#[derive(Clone, Copy)]
enum Alvo {
    Quadro(i64),
    Lista(i64),
    Cartao(i64),
    Checklist(i64),
    Item(i64),
    Etiqueta(i64),
    Membro(i64),
    Comentario(i64),
    Anexo(i64),
}

impl Alvo {
    fn quadro(self, c: &Connection) -> Result<Option<i64>, String> {
        const DO_CARTAO: &str = "JOIN fluxo_cards fc ON fc.id = x.card JOIN fluxo_lists l ON l.id = fc.list WHERE x.id = ?1";
        let (sql, id) = match self {
            Alvo::Quadro(id) => return Ok(Some(id)),
            Alvo::Lista(id) => ("SELECT board FROM fluxo_lists WHERE id = ?1".to_string(), id),
            Alvo::Etiqueta(id) => ("SELECT board FROM fluxo_labels WHERE id = ?1".to_string(), id),
            Alvo::Membro(id) => ("SELECT board FROM fluxo_members WHERE id = ?1".to_string(), id),
            Alvo::Cartao(id) => ("SELECT l.board FROM fluxo_cards fc JOIN fluxo_lists l ON l.id = fc.list WHERE fc.id = ?1".to_string(), id),
            Alvo::Checklist(id) => (format!("SELECT l.board FROM fluxo_checklists x {DO_CARTAO}"), id),
            Alvo::Comentario(id) => (format!("SELECT l.board FROM fluxo_comments x {DO_CARTAO}"), id),
            Alvo::Anexo(id) => (format!("SELECT l.board FROM fluxo_attachments x {DO_CARTAO}"), id),
            Alvo::Item(id) => ("SELECT l.board FROM fluxo_check_items i JOIN fluxo_checklists k ON k.id = i.checklist JOIN fluxo_cards fc ON fc.id = k.card
                JOIN fluxo_lists l ON l.id = fc.list WHERE i.id = ?1".to_string(), id),
        };
        c.query_row(&sql, [id], |r| r.get(0)).optional().map_err(e)
    }
}

/// Roda uma mudança num quadro; se ele está compartilhado, registra o que mudou e avisa a rede (decisão #233).
fn mudando<T>(app: &AppHandle, alvo: Alvo, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    let (r, avisar) = db::with(app, |c| Ok(alvo.quadro(c).and_then(|b| rede::mutando(c, b, f))))??;
    if avisar {
        crate::arauto_rede::mudou(app);
    }
    Ok(r)
}

cmd!(fluxo_boards() -> Vec<Board> => |c| boards(c));
cmd!(fluxo_board_create(title: String) -> i64 => |c| board_create(c, &title));
#[derive(Serialize)]
pub struct Galeria {
    pub modelos: Vec<(String, String, Vec<String>)>,
    pub fundos: Vec<String>,
    pub cores: Vec<String>,
}

/// Modelos e fundos que a interface pode oferecer (a mesma lista que o Rust valida).
#[tauri::command]
pub fn fluxo_galeria() -> Galeria {
    Galeria {
        modelos: MODELOS.iter().map(|(i, n, l)| (i.to_string(), n.to_string(), l.iter().map(|x| x.to_string()).collect())).collect(),
        fundos: FUNDOS_IMG.iter().map(|x| x.to_string()).collect(),
        cores: COVERS.iter().filter(|c| !c.is_empty()).map(|x| x.to_string()).collect(),
    }
}

cmd!(fluxo_board_from_template(title: String, modelo: String, bg: String) -> i64 => |c| board_from_template(c, &title, &modelo, &bg));
cmd!(fluxo_board_get(id: i64) -> BoardFull => |c| rede::atualizar_equipe(c, id).and_then(|_| board_get(c, id)));
cmd!(fluxo_board_rename(id: i64, title: String) -> (), Alvo::Quadro(id) => |c| board_rename(c, id, &title));
cmd!(fluxo_board_set(id: i64, patch: BoardPatch) -> (), Alvo::Quadro(id) => |c| board_set(c, id, &patch));

/// Exclui o quadro daqui. Compartilhado por mim: encerra para todos antes; por outra pessoa: só saio.
#[tauri::command]
pub fn fluxo_board_delete(app: AppHandle, id: i64) -> Result<(), String> {
    if db::with(&app, |c| Ok(rede::excluir(c, id)))?? {
        crate::arauto_rede::mudou(&app);
    }
    Ok(())
}

cmd!(fluxo_archived(board: i64) -> Archived => |c| archived(c, board));
cmd!(fluxo_label_save(board: i64, id: Option<i64>, color: String, name: String) -> i64, Alvo::Quadro(board) => |c| label_save(c, board, id, &color, &name));
cmd!(fluxo_label_delete(id: i64) -> (), Alvo::Etiqueta(id) => |c| label_delete(c, id));
cmd!(fluxo_card_toggle_label(card: i64, label: i64) -> bool, Alvo::Cartao(card) => |c| card_toggle_label(c, card, label));
cmd!(fluxo_member_add(board: i64, name: String, npub: Option<String>) -> i64, Alvo::Quadro(board) => |c| member_add(c, board, &name, npub.as_deref().unwrap_or("")));
cmd!(fluxo_member_remove(id: i64) -> (), Alvo::Membro(id) => |c| rede::pode_tirar(c, id).and_then(|_| member_remove(c, id)));
cmd!(fluxo_card_toggle_member(card: i64, member: i64) -> bool, Alvo::Cartao(card) => |c| card_toggle_member(c, card, member));
cmd!(fluxo_list_create(board: i64, title: String) -> i64, Alvo::Quadro(board) => |c| list_create(c, board, &title));
cmd!(fluxo_list_rename(id: i64, title: String) -> (), Alvo::Lista(id) => |c| list_rename(c, id, &title));
cmd!(fluxo_list_delete(id: i64) -> (), Alvo::Lista(id) => |c| list_delete(c, id));
cmd!(fluxo_list_move(id: i64, index: usize) -> (), Alvo::Lista(id) => |c| list_move(c, id, index));
cmd!(fluxo_list_archive(id: i64, archived: bool) -> (), Alvo::Lista(id) => |c| list_archive(c, id, archived));
cmd!(fluxo_list_archive_cards(id: i64) -> usize, Alvo::Lista(id) => |c| list_archive_cards(c, id));
cmd!(fluxo_list_copy(id: i64, title: String) -> i64, Alvo::Lista(id) => |c| list_copy(c, id, &title));
cmd!(fluxo_list_sort(id: i64, by: String) -> (), Alvo::Lista(id) => |c| list_sort(c, id, &by));
cmd!(fluxo_card_create(list: i64, title: String) -> i64, Alvo::Lista(list) => |c| card_create(c, list, &title));
cmd!(fluxo_card_get(id: i64) -> CardFull => |c| card_get(c, id));
cmd!(fluxo_card_update(id: i64, patch: CardPatch) -> (), Alvo::Cartao(id) => |c| card_update(c, id, &patch));
cmd!(fluxo_card_move(id: i64, to_list: i64, index: usize) -> (), Alvo::Cartao(id) => |c| card_move(c, id, to_list, index));
cmd!(fluxo_card_copy(id: i64, to_list: i64, index: usize, title: String, keep: bool) -> i64, Alvo::Cartao(id) => |c| card_copy(c, id, to_list, index, &title, keep));
cmd!(fluxo_card_archive(id: i64, archived: bool) -> (), Alvo::Cartao(id) => |c| card_archive(c, id, archived));
cmd!(fluxo_card_delete(id: i64) -> (), Alvo::Cartao(id) => |c| card_delete(c, id));
cmd!(fluxo_checklist_add(card: i64, title: String) -> i64, Alvo::Cartao(card) => |c| checklist_add(c, card, &title));
cmd!(fluxo_checklist_rename(id: i64, title: String) -> (), Alvo::Checklist(id) => |c| checklist_rename(c, id, &title));
cmd!(fluxo_checklist_delete(id: i64) -> (), Alvo::Checklist(id) => |c| checklist_delete(c, id));
cmd!(fluxo_item_add(checklist: i64, text: String) -> i64, Alvo::Checklist(checklist) => |c| item_add(c, checklist, &text));
cmd!(fluxo_item_update(id: i64, text: Option<String>, done: Option<bool>) -> (), Alvo::Item(id) => |c| item_update(c, id, text.as_deref(), done));
cmd!(fluxo_item_delete(id: i64) -> (), Alvo::Item(id) => |c| item_delete(c, id));
cmd!(fluxo_comment_add(card: i64, text: String) -> i64, Alvo::Cartao(card) => |c| comment_add(c, card, &text));
cmd!(fluxo_comment_delete(id: i64) -> (), Alvo::Comentario(id) => |c| comment_delete(c, id));
cmd!(fluxo_attach_delete(id: i64) -> (), Alvo::Anexo(id) => |c| attach_delete(c, id));

/// Anexa um link (http/https) ou um arquivo local (caminho validado por `files::scoped`).
#[tauri::command]
pub fn fluxo_attach_add(app: AppHandle, card: i64, target: String) -> Result<i64, String> {
    let t = target.trim();
    let (name, target) = if t.starts_with("https://") || t.starts_with("http://") {
        if t.len() > 2000 || t.chars().any(char::is_whitespace) {
            return Err("Link inválido.".into());
        }
        (t.split("://").nth(1).unwrap_or(t).trim_end_matches('/').chars().take(120).collect::<String>(), t.to_string())
    } else {
        let p = crate::files::scoped(t)?;
        if !p.exists() {
            return Err("Arquivo não encontrado.".into());
        }
        (p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), p.to_string_lossy().into_owned())
    };
    mudando(&app, Alvo::Cartao(card), |c| attach_add(c, card, &name, &target))
}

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
        migrate(&c).unwrap();
        c.execute_batch(crate::arauto::SCHEMA).unwrap();
        c.execute_batch(rede::SCHEMA).unwrap();
        c
    }
    #[test]
    fn modelos_e_fundos() {
        let c = conn();
        let id = board_from_template(&c, "Sprint 12", "sprint", "img:floresta").unwrap();
        let b = board_get(&c, id).unwrap();
        assert_eq!(b.bg, "img:floresta");
        assert_eq!(b.lists.iter().map(|l| l.title.as_str()).collect::<Vec<_>>(), ["Backlog do produto", "Backlog da sprint", "Em andamento", "Em teste", "Pronto"]);
        assert!(!b.labels.is_empty() && b.members.len() == 1);
        assert!(board_from_template(&c, "x", "nao-existe", "").is_err());
        assert!(board_from_template(&c, "x", "kanban", "img:../../etc/passwd").is_err());
        assert!(board_from_template(&c, "x", "kanban", "url(http://x)").is_err());
        assert!(board_set(&c, id, &BoardPatch { title: None, bg: Some("img:mares".into()) }).is_ok());
        assert!(board_set(&c, id, &BoardPatch { title: None, bg: Some("img:mares.svg".into()) }).is_err());
        assert!(board_set(&c, id, &BoardPatch { title: None, bg: Some("azul".into()) }).is_ok());
        // um modelo inválido não deixa quadro pela metade
        let antes = boards(&c).unwrap().len();
        let _ = board_from_template(&c, "y", "kanban", "invalido");
        assert_eq!(boards(&c).unwrap().len(), antes);
        assert_eq!(board_get(&c, board_create(&c, "K").unwrap()).unwrap().lists.len(), 3);
    }

    fn titles(b: &BoardFull, li: usize) -> Vec<String> {
        b.lists[li].cards.iter().map(|c| c.title.clone()).collect()
    }

    #[test]
    fn board_starts_with_lists_labels_and_owner() {
        let c = conn();
        let b = board_create(&c, "Projeto Excalibur").unwrap();
        let full = board_get(&c, b).unwrap();
        let names: Vec<_> = full.lists.iter().map(|l| l.title.as_str()).collect();
        assert_eq!(names, ["A fazer", "Fazendo", "Feito"]);
        assert_eq!(full.labels.iter().map(|l| l.color.as_str()).collect::<Vec<_>>(), ["verde", "amarelo", "laranja", "vermelho", "roxo", "azul"]);
        assert_eq!(full.members.len(), 1, "quem cria entra como membro");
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
        card_move(&c, a, ls[0], 2).unwrap();
        assert_eq!(titles(&board_get(&c, b).unwrap(), 0), ["B", "C", "A"]);
        card_move(&c, bb, ls[1], 0).unwrap();
        let f = board_get(&c, b).unwrap();
        assert_eq!(titles(&f, 0), ["C", "A"]);
        assert_eq!(titles(&f, 1), ["B"]);
        card_move(&c, a, ls[1], 99).unwrap();
        assert_eq!(titles(&board_get(&c, b).unwrap(), 1), ["B", "A"]);
        let act = card_get(&c, bb).unwrap().activity;
        assert!(act.iter().any(|x| x.text == "moveu este cartão de A fazer para Fazendo"), "{act:?}");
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
        let other_label = board_get(&c, b2).unwrap().labels[0].id;
        assert!(card_toggle_label(&c, card, other_label).is_err(), "etiqueta de outro quadro");
        let feito = board_get(&c, b1).unwrap().lists[2].id;
        list_move(&c, feito, 0).unwrap();
        assert_eq!(board_get(&c, b1).unwrap().lists[0].title, "Feito");
    }

    #[test]
    fn card_back_labels_checklists_comments_members() {
        let c = conn();
        let b = board_create(&c, "Q").unwrap();
        let full = board_get(&c, b).unwrap();
        let l = full.lists[0].id;
        let id = card_create(&c, l, "Tarefa").unwrap();
        let verde = full.labels[0].id;
        label_save(&c, b, Some(verde), "verde", "Pronto para revisão").unwrap();
        assert!(card_toggle_label(&c, id, verde).unwrap());
        let ana = member_add(&c, b, "Ana", "").unwrap();
        assert!(member_add(&c, b, "Bob", "chave-errada").is_err());
        assert!(card_toggle_member(&c, id, ana).unwrap());
        card_update(&c, id, &CardPatch { notes: Some("**Importante**\nlinha 2".into()), start: Some("2026-12-01".into()), due: Some("2026-12-31T18:00".into()), cover: Some("azul".into()), ..Default::default() }).unwrap();
        assert!(card_update(&c, id, &CardPatch { due: Some("31/12/2026".into()), ..Default::default() }).is_err());
        assert!(card_update(&c, id, &CardPatch { cover: Some("javascript".into()), ..Default::default() }).is_err());
        let cl = checklist_add(&c, id, "Checklist").unwrap();
        let i1 = item_add(&c, cl, "Escrever").unwrap();
        item_add(&c, cl, "Revisar").unwrap();
        item_update(&c, i1, None, Some(true)).unwrap();
        comment_add(&c, id, "Parece bom!").unwrap();
        assert!(comment_add(&c, id, "   ").is_err());
        attach_add(&c, id, "exemplo.com", "https://exemplo.com").unwrap();
        let back = card_get(&c, id).unwrap();
        assert_eq!((back.card.check_done, back.card.check_total, back.card.comments, back.card.attachments), (1, 2, 1, 1));
        assert_eq!(back.card.labels, vec![verde]);
        assert_eq!(back.card.members, vec![ana]);
        assert_eq!(back.card.due, "2026-12-31T18:00");
        assert_eq!(back.comments_list[0].author, "Você");
        assert!(back.activity.iter().any(|a| a.text == "concluiu Escrever neste cartão"));
        let md = board_markdown(&board_get(&c, b).unwrap());
        assert!(md.contains("- [ ] Tarefa #Pronto-para-revisão @Ana (prazo: 2026-12-31T18:00) [1/2]"), "{md}");
    }

    #[test]
    fn copy_archive_sort_and_cascade() {
        let c = conn();
        let b = board_create(&c, "Q").unwrap();
        let l = board_get(&c, b).unwrap().lists[0].id;
        let a = card_create(&c, l, "banana").unwrap();
        card_create(&c, l, "Abacaxi").unwrap();
        let cl = checklist_add(&c, a, "Passos").unwrap();
        item_add(&c, cl, "um").unwrap();
        let copy = card_copy(&c, a, l, 0, "banana (cópia)", true).unwrap();
        assert_eq!(card_get(&c, copy).unwrap().card.check_total, 1, "cópia mantém checklist");
        list_sort(&c, l, "name").unwrap();
        assert_eq!(titles(&board_get(&c, b).unwrap(), 0), ["Abacaxi", "banana", "banana (cópia)"]);
        card_archive(&c, a, true).unwrap();
        assert_eq!(titles(&board_get(&c, b).unwrap(), 0), ["Abacaxi", "banana (cópia)"]);
        assert_eq!(archived(&c, b).unwrap().cards.len(), 1);
        card_archive(&c, a, false).unwrap();
        let l2 = list_copy(&c, l, "A fazer (cópia)").unwrap();
        let f = board_get(&c, b).unwrap();
        assert_eq!(f.lists[1].id, l2, "cópia da lista fica à direita");
        assert_eq!(f.lists[1].cards.len(), 3);
        list_archive(&c, l2, true).unwrap();
        assert_eq!(board_get(&c, b).unwrap().lists.len(), 3);
        assert_eq!(list_archive_cards(&c, l).unwrap(), 3);
        board_delete(&c, b).unwrap();
        for t in ["fluxo_cards", "fluxo_labels", "fluxo_checklists", "fluxo_check_items", "fluxo_members", "fluxo_activity"] {
            let n: i64 = c.query_row(&format!("SELECT COUNT(*) FROM {t}"), [], |r| r.get(0)).unwrap();
            assert_eq!(n, 0, "{t} sobrou depois de excluir o quadro");
        }
    }

    #[test]
    fn migrates_old_single_label() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;
          CREATE TABLE fluxo_boards(id INTEGER PRIMARY KEY, title TEXT NOT NULL, ts INTEGER NOT NULL);
          CREATE TABLE fluxo_lists(id INTEGER PRIMARY KEY, board INTEGER NOT NULL, title TEXT NOT NULL, pos INTEGER NOT NULL);
          CREATE TABLE fluxo_cards(id INTEGER PRIMARY KEY, list INTEGER NOT NULL, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
            label TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0, pos INTEGER NOT NULL, ts INTEGER NOT NULL);
          INSERT INTO fluxo_boards VALUES(1, 'Antigo', 0); INSERT INTO fluxo_lists VALUES(1, 1, 'A fazer', 0);
          INSERT INTO fluxo_cards(id, list, title, label, pos, ts) VALUES(1, 1, 'velho', 'vermelho', 0, 0);").unwrap();
        c.execute_batch(SCHEMA).unwrap();
        migrate(&c).unwrap();
        migrate(&c).unwrap(); // idempotente
        c.execute_batch(crate::arauto::SCHEMA).unwrap();
        c.execute_batch(rede::SCHEMA).unwrap();
        let f = board_get(&c, 1).unwrap();
        let red = f.labels.iter().find(|l| l.color == "vermelho").unwrap().id;
        assert_eq!(f.lists[0].cards[0].labels, vec![red]);
        assert_eq!(f.labels.len(), 6);
    }

    #[test]
    fn dates() {
        assert!(valid_date("") && valid_date("2026-01-31") && valid_date("2026-01-31T09:30"));
        assert!(!valid_date("31/01/2026") && !valid_date("2026-01-31 09:30") && !valid_date("2026-01-31T9:30"));
    }
}
