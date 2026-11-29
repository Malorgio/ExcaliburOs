//! SQLite local (aberto sob demanda): histórico, favoritos, conversas e mensagens da IA.

use crate::state::{now_secs, AppState};
use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, url TEXT NOT NULL, title TEXT, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS history_ts ON history(ts DESC);
CREATE TABLE IF NOT EXISTS bookmarks(url TEXT PRIMARY KEY, title TEXT, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS conversations(id INTEGER PRIMARY KEY, title TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, conv INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL, content TEXT NOT NULL, refs TEXT, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS messages_conv ON messages(conv, id);
";

pub fn with<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Result<T, String> {
    let st = app.state::<AppState>();
    let mut g = st.db.lock().map_err(es)?;
    if g.is_none() {
        let dir = app.path().app_data_dir().map_err(es)?;
        std::fs::create_dir_all(&dir).map_err(es)?;
        let c = Connection::open(dir.join("excalibur.db")).map_err(es)?;
        c.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;").map_err(es)?;
        c.execute_batch(SCHEMA).map_err(es)?;
        *g = Some(c);
    }
    f(g.as_ref().ok_or("db indisponível")?).map_err(es)
}

// ---------------------------------------------------------------- navegador

pub fn history_add(app: &AppHandle, url: &str, title: &str) {
    let _ = with(app, |c| {
        c.execute("INSERT INTO history(url,title,ts) VALUES(?1,?2,?3)", params![url, title, now_secs() as i64])
    });
}

#[derive(Serialize)]
pub struct Visit {
    pub url: String,
    pub title: String,
    pub ts: i64,
}

#[tauri::command]
pub fn history_list(app: AppHandle, query: Option<String>, limit: Option<u32>) -> Result<Vec<Visit>, String> {
    let like = format!("%{}%", query.unwrap_or_default().replace('%', ""));
    with(&app, |c| {
        let mut s = c.prepare("SELECT url, COALESCE(title,''), ts FROM history WHERE url LIKE ?1 OR title LIKE ?1 ORDER BY ts DESC LIMIT ?2")?;
        let rows = s.query_map(params![like, limit.unwrap_or(100).min(500)], |r| Ok(Visit { url: r.get(0)?, title: r.get(1)?, ts: r.get(2)? }))?;
        rows.collect()
    })
}

#[tauri::command]
pub fn history_clear(app: AppHandle) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM history", []).map(|_| ()))
}

#[tauri::command]
pub fn bookmarks_list(app: AppHandle) -> Result<Vec<Visit>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT url, COALESCE(title,''), ts FROM bookmarks ORDER BY ts DESC")?;
        let rows = s.query_map([], |r| Ok(Visit { url: r.get(0)?, title: r.get(1)?, ts: r.get(2)? }))?;
        rows.collect()
    })
}

/// Alterna o favorito e devolve o novo estado (true = favoritado).
#[tauri::command]
pub fn bookmark_toggle(app: AppHandle, url: String, title: String) -> Result<bool, String> {
    with(&app, |c| {
        let n = c.execute("DELETE FROM bookmarks WHERE url=?1", params![url])?;
        if n > 0 {
            return Ok(false);
        }
        c.execute("INSERT INTO bookmarks(url,title,ts) VALUES(?1,?2,?3)", params![url, title, now_secs() as i64])?;
        Ok(true)
    })
}

// ---------------------------------------------------------------- IA (conversas)

#[derive(Serialize)]
pub struct Conv {
    pub id: i64,
    pub title: String,
    pub ts: i64,
}

#[derive(Serialize, Clone)]
pub struct Msg {
    pub id: i64,
    pub role: String,
    pub content: String,
    pub refs: Option<String>,
    pub ts: i64,
}

#[tauri::command]
pub fn conv_list(app: AppHandle) -> Result<Vec<Conv>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT id,title,ts FROM conversations ORDER BY ts DESC LIMIT 200")?;
        let rows = s.query_map([], |r| Ok(Conv { id: r.get(0)?, title: r.get(1)?, ts: r.get(2)? }))?;
        rows.collect()
    })
}

#[tauri::command]
pub fn conv_new(app: AppHandle, title: Option<String>) -> Result<i64, String> {
    with(&app, |c| {
        c.execute("INSERT INTO conversations(title,ts) VALUES(?1,?2)", params![title.unwrap_or_else(|| "Nova conversa".into()), now_secs() as i64])?;
        Ok(c.last_insert_rowid())
    })
}

#[tauri::command]
pub fn conv_rename(app: AppHandle, id: i64, title: String) -> Result<(), String> {
    with(&app, |c| c.execute("UPDATE conversations SET title=?1 WHERE id=?2", params![title.chars().take(80).collect::<String>(), id]).map(|_| ()))
}

#[tauri::command]
pub fn conv_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM conversations WHERE id=?1", params![id]).map(|_| ()))
}

#[tauri::command]
pub fn conv_messages(app: AppHandle, id: i64) -> Result<Vec<Msg>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT id,role,content,refs,ts FROM messages WHERE conv=?1 ORDER BY id")?;
        let rows = s.query_map(params![id], |r| Ok(Msg { id: r.get(0)?, role: r.get(1)?, content: r.get(2)?, refs: r.get(3)?, ts: r.get(4)? }))?;
        rows.collect()
    })
}

pub fn msg_add(app: &AppHandle, conv: i64, role: &str, content: &str, refs: Option<&str>) -> Result<i64, String> {
    with(app, |c| {
        c.execute("INSERT INTO messages(conv,role,content,refs,ts) VALUES(?1,?2,?3,?4,?5)", params![conv, role, content, refs, now_secs() as i64])?;
        c.execute("UPDATE conversations SET ts=?1 WHERE id=?2", params![now_secs() as i64, conv])?;
        Ok(c.last_insert_rowid())
    })
}

/// Remove a mensagem `from_id` e todas as seguintes (editar / regenerar).
#[tauri::command]
pub fn msgs_truncate(app: AppHandle, conv: i64, from_id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM messages WHERE conv=?1 AND id>=?2", params![conv, from_id]).map(|_| ()))
}

#[allow(dead_code)] // comando ainda não registrado em lib.rs
#[tauri::command]
pub fn db_stats(state: State<'_, AppState>) -> bool {
    state.db.lock().map(|g| g.is_some()).unwrap_or(false)
}
