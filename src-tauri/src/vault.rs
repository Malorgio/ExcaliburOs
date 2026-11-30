//! Cofre de senhas: Argon2id + AES-256-GCM em `.vault.enc` (fora do vault de notas).

use crate::state::{now_secs, AppState};
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use rand::seq::SliceRandom;
use rand::{rngs::OsRng, Rng, RngCore};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::State;
use zeroize::Zeroizing;

const MAGIC: &[u8; 4] = b"EXV1";
const IDLE_LOCK_SECS: u64 = 600;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Entry {
    pub id: String,
    pub title: String,
    pub username: String,
    pub password: String,
    pub url: String,
    pub notes: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub favorite: bool,
}

#[derive(Serialize, Deserialize, Default)]
struct VaultData {
    entries: Vec<Entry>,
    /// Segredos nomeados (ex.: `nostr_nsec`).
    secrets: HashMap<String, String>,
}

pub struct Session {
    key: Zeroizing<[u8; 32]>,
    salt: [u8; 16],
    data: VaultData,
    last_used: u64,
}

fn vault_file() -> PathBuf {
    let d = dirs::data_dir().unwrap_or_else(std::env::temp_dir).join("Excalibur");
    let _ = std::fs::create_dir_all(&d);
    d.join(".vault.enc")
}

fn derive(master: &str, salt: &[u8; 16]) -> Result<Zeroizing<[u8; 32]>, String> {
    let params = Params::new(64 * 1024, 3, 1, Some(32)).map_err(es)?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = Zeroizing::new([0u8; 32]);
    argon.hash_password_into(master.as_bytes(), salt, &mut *key).map_err(es)?;
    Ok(key)
}

/// Grava o cofre cifrado em `path` (arquivo temporário + rename; permissão 0600 no Unix).
fn write_at(path: &Path, s: &Session) -> Result<(), String> {
    let json = Zeroizing::new(serde_json::to_vec(&s.data).map_err(es)?);
    let cipher = Aes256Gcm::new_from_slice(&*s.key).map_err(es)?;
    let mut nonce = [0u8; 12];
    OsRng.fill_bytes(&mut nonce);
    let ct = cipher.encrypt(Nonce::from_slice(&nonce), json.as_slice()).map_err(|_| "falha ao cifrar".to_string())?;
    let mut out = Vec::with_capacity(4 + 16 + 12 + ct.len());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&s.salt);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    let tmp = path.with_extension("tmp");
    {
        use std::io::Write;
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts.open(&tmp).map_err(es)?;
        f.write_all(&out).map_err(es)?;
        f.sync_all().map_err(es)?;
    }
    std::fs::rename(tmp, path).map_err(es)
}

/// Cria um cofre vazio em `path`. Falha se já existir ou se a senha for curta.
fn create_at(path: &Path, master: &str) -> Result<Session, String> {
    if path.exists() {
        return Err("Já existe um cofre.".into());
    }
    if master.chars().count() < 10 {
        return Err("Use uma senha mestra de pelo menos 10 caracteres.".into());
    }
    let mut salt = [0u8; 16];
    OsRng.fill_bytes(&mut salt);
    let key = derive(master, &salt)?;
    let session = Session { key, salt, data: VaultData::default(), last_used: now_secs() };
    write_at(path, &session)?;
    Ok(session)
}

/// Abre o cofre em `path` com a senha mestra.
fn open_at(path: &Path, master: &str) -> Result<Session, String> {
    let raw = std::fs::read(path).map_err(|_| "Cofre inexistente".to_string())?;
    if raw.len() < 4 + 16 + 12 + 16 || &raw[..4] != MAGIC {
        return Err("Arquivo de cofre corrompido.".into());
    }
    let mut salt = [0u8; 16];
    salt.copy_from_slice(&raw[4..20]);
    let nonce: [u8; 12] = raw[20..32].try_into().map_err(|_| "Arquivo de cofre corrompido.".to_string())?;
    let key = derive(master, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&*key).map_err(es)?;
    let pt = Zeroizing::new(
        cipher.decrypt(Nonce::from_slice(&nonce), &raw[32..]).map_err(|_| "Senha mestra incorreta".to_string())?,
    );
    let data: VaultData = serde_json::from_slice(&pt).map_err(es)?;
    Ok(Session { key, salt, data, last_used: now_secs() })
}

/// Insere ou atualiza; senha ou notas vazias numa atualização mantêm as existentes. Devolve o id.
fn upsert(data: &mut VaultData, mut entry: Entry) -> String {
    if entry.id.is_empty() {
        entry.id = format!("{:x}", OsRng.gen::<u64>());
    }
    let id = entry.id.clone();
    match data.entries.iter_mut().find(|e| e.id == id) {
        Some(slot) => {
            if entry.password.is_empty() {
                entry.password = slot.password.clone();
            }
            // a lista não envia as notas para a UI: notas vazias numa edição = manter as existentes
            if entry.notes.is_empty() {
                entry.notes = slot.notes.clone();
            }
            *slot = entry;
        }
        None => data.entries.push(entry),
    }
    id
}

fn save(s: &Session) -> Result<(), String> {
    write_at(&vault_file(), s)
}

fn with_session<T>(state: &AppState, f: impl FnOnce(&mut Session) -> Result<T, String>) -> Result<T, String> {
    let mut guard = state.vault.lock().map_err(es)?;
    if let Some(s) = guard.as_ref() {
        if now_secs().saturating_sub(s.last_used) > IDLE_LOCK_SECS {
            *guard = None;
        }
    }
    let s = guard.as_mut().ok_or("Cofre bloqueado")?;
    s.last_used = now_secs();
    f(s)
}

/// Uso interno (chat/mail): lê um segredo nomeado do cofre desbloqueado.
pub fn get_secret(state: &AppState, name: &str) -> Result<Option<String>, String> {
    with_session(state, |s| Ok(s.data.secrets.get(name).cloned()))
}

pub fn set_secret(state: &AppState, name: &str, value: &str) -> Result<(), String> {
    with_session(state, |s| {
        s.data.secrets.insert(name.to_string(), value.to_string());
        save(s)
    })
}

#[derive(Serialize)]
pub struct Status {
    pub exists: bool,
    pub unlocked: bool,
}

#[tauri::command]
pub fn vault_status(state: State<'_, AppState>) -> Status {
    let unlocked = state
        .vault
        .lock()
        .map(|g| g.as_ref().map(|s| now_secs().saturating_sub(s.last_used) <= IDLE_LOCK_SECS).unwrap_or(false))
        .unwrap_or(false);
    Status { exists: vault_file().exists(), unlocked }
}

#[tauri::command]
pub async fn vault_create(state: State<'_, AppState>, master: String) -> Result<(), String> {
    let session = tauri::async_runtime::spawn_blocking(move || { let master = Zeroizing::new(master); create_at(&vault_file(), &master) }).await.map_err(es)??;
    *state.vault.lock().map_err(es)? = Some(session);
    Ok(())
}

#[tauri::command]
pub async fn vault_unlock(state: State<'_, AppState>, master: String) -> Result<(), String> {
    let result = tauri::async_runtime::spawn_blocking(move || { let master = Zeroizing::new(master); open_at(&vault_file(), &master) }).await.map_err(es)??;
    *state.vault.lock().map_err(es)? = Some(result);
    Ok(())
}

#[tauri::command]
pub fn vault_lock(state: State<'_, AppState>) {
    if let Ok(mut g) = state.vault.lock() {
        *g = None;
    }
}

#[derive(Serialize)]
pub struct EntryPublic {
    pub id: String,
    pub title: String,
    pub username: String,
    pub url: String,
    pub category: String,
    pub favorite: bool,
}

#[tauri::command]
pub fn vault_list(state: State<'_, AppState>) -> Result<Vec<EntryPublic>, String> {
    with_session(&state, |s| {
        Ok(s.data
            .entries
            .iter()
            .map(|e| EntryPublic { id: e.id.clone(), title: e.title.clone(), username: e.username.clone(), url: e.url.clone(), category: e.category.clone(), favorite: e.favorite })
            .collect())
    })
}

#[tauri::command]
pub fn vault_save_entry(state: State<'_, AppState>, entry: Entry) -> Result<String, String> {
    with_session(&state, |s| {
        let id = upsert(&mut s.data, entry);
        save(s)?;
        Ok(id)
    })
}

#[tauri::command]
pub fn vault_delete_entry(state: State<'_, AppState>, id: String) -> Result<(), String> {
    with_session(&state, |s| {
        s.data.entries.retain(|e| e.id != id);
        save(s)
    })
}

/// Copia a senha e limpa o clipboard após 30s (se ainda for o mesmo conteúdo).
#[tauri::command]
pub fn vault_copy_password(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let pw = with_session(&state, |s| {
        s.data.entries.iter().find(|e| e.id == id).map(|e| e.password.clone()).ok_or("entrada inexistente".to_string())
    })?;
    copy_with_autoclear(pw)
}

#[tauri::command]
pub fn copy_sensitive(text: String) -> Result<(), String> {
    copy_with_autoclear(text)
}

fn copy_with_autoclear(text: String) -> Result<(), String> {
    crate::utils::mark_sensitive(&text); // fora do histórico da área de transferência
    let mut cb = arboard::Clipboard::new().map_err(es)?;
    cb.set_text(text.clone()).map_err(es)?;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(30));
        if let Ok(mut cb) = arboard::Clipboard::new() {
            if cb.get_text().map(|cur| cur == text).unwrap_or(false) {
                let _ = cb.clear();
            }
        }
    });
    Ok(())
}

#[tauri::command]
pub fn vault_generate(length: Option<usize>, symbols: Option<bool>) -> String {
    generate_password(length.unwrap_or(20).clamp(8, 128), symbols.unwrap_or(true))
}

pub fn generate_password(len: usize, symbols: bool) -> String {
    let lower: &[u8] = b"abcdefghijkmnopqrstuvwxyz";
    let upper: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ";
    let digits: &[u8] = b"23456789";
    let syms: &[u8] = b"!@#$%^&*-_=+?";
    let mut pools: Vec<&[u8]> = vec![lower, upper, digits];
    if symbols {
        pools.push(syms);
    }
    let all: Vec<u8> = pools.iter().flat_map(|p| p.iter().copied()).collect();
    let mut out: Vec<u8> = pools.iter().map(|p| p[OsRng.gen_range(0..p.len())]).collect();
    while out.len() < len {
        out.push(all[OsRng.gen_range(0..all.len())]);
    }
    out.shuffle(&mut OsRng);
    String::from_utf8(out).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_has_all_classes() {
        let p = generate_password(24, true);
        assert_eq!(p.len(), 24);
        assert!(p.chars().any(|c| c.is_ascii_digit()));
        assert!(p.chars().any(|c| c.is_ascii_uppercase()));
        assert!(p.chars().any(|c| c.is_ascii_lowercase()));
        assert!(p.chars().any(|c| "!@#$%^&*-_=+?".contains(c)));
    }

    fn tmp_vault(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("exc-vault-test-{tag}-{}-{}", std::process::id(), OsRng.gen::<u32>()));
        std::fs::create_dir_all(&d).unwrap();
        d.join(".vault.enc")
    }

    fn entry(title: &str, pw: &str) -> Entry {
        Entry { title: title.into(), username: "felipe".into(), password: pw.into(), ..Default::default() }
    }

    #[test]
    fn roundtrip_create_save_reopen() {
        let p = tmp_vault("rt");
        let mut s = create_at(&p, "senha-mestra-longa").unwrap();
        let id = upsert(&mut s.data, entry("Banco", "S3gredo!xyz"));
        s.data.secrets.insert("nostr_nsec".into(), "nsec1abc".into());
        write_at(&p, &s).unwrap();
        let s2 = open_at(&p, "senha-mestra-longa").unwrap();
        assert_eq!(s2.data.entries.len(), 1);
        assert_eq!(s2.data.entries[0].id, id);
        assert_eq!(s2.data.entries[0].password, "S3gredo!xyz");
        assert_eq!(s2.data.secrets.get("nostr_nsec").map(String::as_str), Some("nsec1abc"));
    }

    #[test]
    fn wrong_password_is_rejected() {
        let p = tmp_vault("wrong");
        create_at(&p, "senha-mestra-longa").unwrap();
        assert_eq!(open_at(&p, "senha-mestra-errada").err().as_deref(), Some("Senha mestra incorreta"));
    }

    #[test]
    fn short_master_and_existing_vault_are_rejected() {
        let p = tmp_vault("short");
        assert!(create_at(&p, "curta").is_err());
        assert!(!p.exists());
        create_at(&p, "senha-mestra-longa").unwrap();
        assert_eq!(create_at(&p, "outra-senha-longa").err().as_deref(), Some("Já existe um cofre."));
    }

    #[test]
    fn tampered_or_truncated_file_fails() {
        let p = tmp_vault("tamper");
        create_at(&p, "senha-mestra-longa").unwrap();
        let mut raw = std::fs::read(&p).unwrap();
        let last = raw.len() - 1;
        raw[last] ^= 0x01;
        std::fs::write(&p, &raw).unwrap();
        assert!(open_at(&p, "senha-mestra-longa").is_err());
        std::fs::write(&p, &raw[..10]).unwrap();
        assert_eq!(open_at(&p, "senha-mestra-longa").err().as_deref(), Some("Arquivo de cofre corrompido."));
    }

    #[test]
    fn file_holds_no_plaintext_and_is_private() {
        let p = tmp_vault("plain");
        let mut s = create_at(&p, "senha-mestra-longa").unwrap();
        upsert(&mut s.data, entry("Email pessoal", "TextoClaroProcurado"));
        write_at(&p, &s).unwrap();
        let raw = std::fs::read(&p).unwrap();
        for needle in ["TextoClaroProcurado", "Email pessoal", "felipe", "senha-mestra-longa"] {
            assert!(!raw.windows(needle.len()).any(|w| w == needle.as_bytes()), "texto claro no arquivo: {needle}");
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&p).unwrap().permissions().mode() & 0o777, 0o600);
        }
    }

    #[test]
    fn empty_password_on_update_keeps_existing() {
        let mut d = VaultData::default();
        let id = upsert(&mut d, entry("Site", "original"));
        let mut e = entry("Site renomeado", "");
        e.id = id.clone();
        assert!(d.entries[0].notes.is_empty());
        d.entries[0].notes = "PIN 1234".into();
        assert_eq!(upsert(&mut d, e), id);
        assert_eq!(d.entries.len(), 1);
        assert_eq!(d.entries[0].title, "Site renomeado");
        assert_eq!(d.entries[0].password, "original");
        assert_eq!(d.entries[0].notes, "PIN 1234", "editar sem reenviar as notas não pode apagá-las");
    }
}
