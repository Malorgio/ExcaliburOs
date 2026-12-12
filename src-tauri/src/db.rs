//! SQLite local (aberto sob demanda): histórico, favoritos, conversas e mensagens da IA, contatos e mensagens enviadas do Morse.

use crate::state::{now_secs, AppState};
use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::{AppHandle, Manager};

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
CREATE TABLE IF NOT EXISTS contacts(npub TEXT PRIMARY KEY, name TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS chat_sent(id INTEGER PRIMARY KEY, peer TEXT NOT NULL, text TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS chat_sent_peer ON chat_sent(peer, ts);
CREATE TABLE IF NOT EXISTS site_perms(site TEXT NOT NULL, kind TEXT NOT NULL, decision TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY(site, kind));
";

pub fn with<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Result<T, String> {
    let st = app.state::<AppState>();
    let mut g = st.db.lock().map_err(es)?;
    if g.is_none() {
        let dir = crate::contas::dados(app)?;
        std::fs::create_dir_all(&dir).map_err(es)?;
        let c = Connection::open(dir.join("excalibur.db")).map_err(es)?;
        c.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;").map_err(es)?;
        c.execute_batch(SCHEMA).map_err(es)?;
        c.execute_batch(crate::fluxo::SCHEMA).map_err(es)?;
        crate::fluxo::migrate(&c).map_err(es)?;
        c.execute_batch(crate::morse::SCHEMA).map_err(es)?;
        crate::morse::migrate(&c).map_err(es)?;
        c.execute_batch(crate::teams::SCHEMA).map_err(es)?;
        c.execute_batch(crate::arauto::SCHEMA).map_err(es)?;
        c.execute_batch(crate::arauto_web::SCHEMA).map_err(es)?;
        c.execute_batch(crate::fluxo_rede::SCHEMA).map_err(es)?;
        c.execute_batch(crate::agenda::SCHEMA).map_err(es)?;
        c.execute_batch(crate::organizer::SCHEMA).map_err(es)?;
        c.execute_batch(crate::mosaico::SCHEMA).map_err(es)?;
        c.execute_batch(crate::livreiro::SCHEMA).map_err(es)?;
        c.execute_batch(crate::downloads::SCHEMA).map_err(es)?;
        c.execute_batch(crate::repos::SCHEMA).map_err(es)?;
        c.execute_batch(crate::operador::SCHEMA).map_err(es)?;
        c.execute_batch(crate::estoque::SCHEMA).map_err(es)?;
        c.execute_batch(crate::faturamento::SCHEMA).map_err(es)?;
        c.execute_batch(crate::pdv::SCHEMA).map_err(es)?;
        c.execute_batch(crate::hub::SCHEMA).map_err(es)?;
        c.execute_batch(crate::taliesin::SCHEMA).map_err(es)?;
        c.execute_batch(crate::taliesin_lib::SCHEMA).map_err(es)?;
        crate::taliesin_lib::migrate(&c).map_err(es)?;
        c.execute_batch(crate::xadrez::SCHEMA).map_err(es)?;
        crate::hub::migrate(&c).map_err(es)?;
        crate::parceiros::migrate(&c).map_err(es)?;
        c.execute_batch(crate::marketing::SCHEMA).map_err(es)?;
        c.execute_batch(crate::rede::SCHEMA).map_err(es)?;
        c.execute_batch(crate::usb::SCHEMA).map_err(es)?;
        c.execute_batch(crate::fonte::SCHEMA).map_err(es)?;
        c.execute_batch(crate::fonte_local::SCHEMA).map_err(es)?;
        c.execute_batch(crate::utils::SCHEMA).map_err(es)?;
        c.execute_batch(crate::controle::SCHEMA).map_err(es)?;
        c.execute_batch(crate::conta::SCHEMA).map_err(es)?;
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

// ---------------------------------------------------------------- Morse: contatos e mensagens enviadas

const BECH32: &str = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

/// `npub1…` válida: 63 caracteres, alfabeto bech32 e checksum correto (BIP-173).
pub fn valid_npub(s: &str) -> bool {
    let s = s.trim();
    if s.len() != 63 || !s.starts_with("npub1") || s.chars().any(|c| c.is_ascii_uppercase()) {
        return false;
    }
    let data: Option<Vec<u32>> = s[5..].chars().map(|c| BECH32.find(c).map(|i| i as u32)).collect();
    let Some(data) = data else { return false };
    let gen = [0x3b6a57b2u32, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let mut chk: u32 = 1;
    let hrp = "npub";
    let expanded = hrp.bytes().map(|b| (b >> 5) as u32).chain([0]).chain(hrp.bytes().map(|b| (b & 31) as u32));
    for v in expanded.chain(data) {
        let top = chk >> 25;
        chk = ((chk & 0x1ff_ffff) << 5) ^ v;
        for (i, g) in gen.iter().enumerate() {
            if (top >> i) & 1 == 1 {
                chk ^= g;
            }
        }
    }
    chk == 1
}

#[derive(Serialize)]
pub struct Contact {
    pub npub: String,
    pub name: String,
}

#[tauri::command]
pub fn contacts_list(app: AppHandle) -> Result<Vec<Contact>, String> {
    with(&app, |c| {
        // agenda do Morse (morse.rs): só quem tem npub conversa pelo canal cifrado
        let mut st = c.prepare("SELECT npub, name FROM morse_people WHERE npub <> '' ORDER BY name COLLATE NOCASE")?;
        let rows = st.query_map([], |r| Ok(Contact { npub: r.get(0)?, name: r.get(1)? }))?;
        rows.collect()
    })
}

#[tauri::command]
pub fn contact_save(app: AppHandle, npub: String, name: String) -> Result<(), String> {
    let npub = npub.trim().to_string();
    if !valid_npub(&npub) {
        return Err("Chave pública inválida: use um endereço npub1… completo (63 caracteres).".into());
    }
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 60 || name.chars().any(char::is_control) {
        return Err("Informe um nome de até 60 caracteres.".into());
    }
    with(&app, |c| {
        let n = c.execute("UPDATE morse_people SET name=?2 WHERE npub=?1", params![npub, name])?;
        if n == 0 {
            c.execute("INSERT INTO morse_people(name, npub, ts) VALUES(?2, ?1, ?3)", params![npub, name, now_secs() as i64])?;
        }
        Ok(())
    })
}

#[tauri::command]
pub fn contact_delete(app: AppHandle, npub: String) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM morse_people WHERE npub=?1", params![npub]).map(|_| ()))
}

#[cfg_attr(not(feature = "nostr"), allow(dead_code))]
/// Guarda uma mensagem enviada (o protocolo não devolve cópia para quem envia).
pub fn chat_sent_add(app: &AppHandle, peer: &str, text: &str, ts: u64) -> Result<(), String> {
    with(app, |c| c.execute("INSERT INTO chat_sent(peer,text,ts) VALUES(?1,?2,?3)", params![peer, text, ts as i64]).map(|_| ()))
}

#[cfg_attr(not(feature = "nostr"), allow(dead_code))]
pub fn chat_sent_list(app: &AppHandle) -> Result<Vec<(String, String, u64)>, String> {
    with(app, |c| {
        let mut st = c.prepare("SELECT peer, text, ts FROM chat_sent ORDER BY ts DESC LIMIT 500")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)? as u64)))?;
        rows.collect()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn npub_checksum() {
        // vetor do NIP-19
        assert!(valid_npub("npub10elfcs4fr0l0r8af98jlmgdh9c8tcxjvz9qkw038js35mp4dma8qzvjptg"));
        assert!(!valid_npub("npub10elfcs4fr0l0r8af98jlmgdh9c8tcxjvz9qkw038js35mp4dma8qzvjpth"), "checksum errado");
        assert!(!valid_npub("nsec1vl029mgpspedva04g90vltkh6fvh240zqtv9k0t9af8935ke9laqsnlfe5"), "chave privada não é contato");
        assert!(!valid_npub("npub1abc"), "curta");
        assert!(!valid_npub("NPUB10ELFCS4FR0L0R8AF98JLMGDH9C8TCXJVZ9QKW038JS35MP4DMA8QZVJPTG"), "maiúsculas");
    }
}
