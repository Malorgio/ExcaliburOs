//! Downloads do navegador: tudo vai para ~/Downloads/Excalibur com nome seguro e único.
//! No macOS o evento de conclusão do WebKit não informa o caminho, então guardamos o destino
//! escolhido no pedido e casamos a conclusão pela URL (a mais antiga ainda em andamento).
//! O histórico fica no SQLite local (`dl_history`) para a Avalon mostrar em andamento/concluídos.

use crate::state::now_secs;
use once_cell::sync::Lazy;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Url};

#[derive(Serialize, Clone)]
pub struct Download {
    pub id: u64,
    pub url: String,
    pub path: String,
    pub name: String,
    /// "baixando" | "concluído" | "falhou"
    pub status: String,
    pub started: u64,
    pub finished: u64,
}

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS dl_history(id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT NOT NULL, path TEXT NOT NULL,
  name TEXT NOT NULL, status TEXT NOT NULL, started INTEGER NOT NULL, finished INTEGER NOT NULL DEFAULT 0);
";

static LIST: Lazy<Mutex<Vec<Download>>> = Lazy::new(|| Mutex::new(Vec::new()));
static SEQ: Lazy<Mutex<u64>> = Lazy::new(|| Mutex::new(0));

pub fn dir() -> PathBuf {
    let d = dirs::download_dir().unwrap_or_else(std::env::temp_dir).join("Excalibur");
    let _ = std::fs::create_dir_all(&d);
    d
}

/// Nome de arquivo seguro: sem separadores, sem começar com ponto (oculto), sem controle; "download" se vazio.
fn safe_name(hint: Option<&str>, url: &Url) -> String {
    let from_url = url.path_segments().and_then(|mut s| s.next_back()).filter(|s| !s.is_empty()).map(|s| {
        percent_encoding::percent_decode_str(s).decode_utf8_lossy().into_owned()
    });
    let raw = hint.filter(|h| !h.is_empty()).map(String::from).or(from_url).unwrap_or_default();
    safe_file_name(&raw)
}

/// Nome de arquivo seguro: sem separadores, sem começar com ponto (oculto), sem controle; "download" se vazio.
pub fn safe_file_name(raw: &str) -> String {
    let clean: String = raw.chars().filter(|c| !c.is_control() && !"/\\:".contains(*c)).collect();
    let clean = clean.trim().trim_start_matches('.').trim().to_string();
    if clean.is_empty() { "download".into() } else { clean.chars().take(180).collect() }
}

#[cfg_attr(not(feature = "mail"), allow(dead_code))]
/// Grava bytes em ~/Downloads/Excalibur com nome seguro e único (anexos de e-mail). Devolve o caminho.
pub fn save_bytes(name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let target = unique_in(&dir(), &safe_file_name(name));
    std::fs::write(&target, bytes).map_err(|e| e.to_string())?;
    Ok(target)
}

/// Grava bytes já baixados pelo app e registra na lista de downloads da Avalon, como um download comum.
pub fn salvar_registrado(app: &AppHandle, url: &Url, nome: &str, bytes: &[u8]) -> Result<(), String> {
    let mut destino = PathBuf::from(safe_file_name(nome));
    if !on_requested(app, url, &mut destino) {
        return Err("Endereço inválido.".into());
    }
    let r = std::fs::write(&destino, bytes).map_err(|e| e.to_string());
    on_finished(app, url, r.is_ok());
    r
}

/// Primeiro caminho livre em `dir`: "nome.ext", "nome (1).ext", "nome (2).ext"…
fn unique_in(dir: &Path, name: &str) -> PathBuf {
    let p = Path::new(name);
    let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| name.into());
    let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let mut t = dir.join(name);
    let mut n = 1;
    while t.exists() || LIST.lock().map(|l| l.iter().any(|d| d.status == "baixando" && Path::new(&d.path) == t)).unwrap_or(false) {
        t = dir.join(format!("{stem} ({n}){ext}"));
        n += 1;
    }
    t
}

fn emit(app: &AppHandle) {
    let _ = app.emit("downloads-changed", downloads_list(app.clone()));
}

fn list_snapshot() -> Vec<Download> {
    LIST.lock().map(|l| l.clone()).unwrap_or_default()
}

/// Chamado pelo WebView da aba quando um download começa. Define o destino e devolve `true` (permitir).
pub fn on_requested(app: &AppHandle, url: &Url, destination: &mut PathBuf) -> bool {
    if !matches!(url.scheme(), "http" | "https" | "blob" | "data") {
        return false;
    }
    let hint = destination.file_name().map(|n| n.to_string_lossy().into_owned());
    let target = unique_in(&dir(), &safe_name(hint.as_deref(), url));
    *destination = target.clone();
    let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let path = target.to_string_lossy().into_owned();
    let started = now_secs();
    // O id é o da linha no histórico; sem banco, um contador em memória (ids altos para não colidir).
    let id = crate::db::with(app, |c| {
        c.execute(
            "INSERT INTO dl_history(url,path,name,status,started) VALUES(?1,?2,?3,'baixando',?4)",
            rusqlite::params![url.as_str(), path, name, started as i64],
        )?;
        Ok(c.last_insert_rowid() as u64)
    })
    .unwrap_or_else(|_| SEQ.lock().map(|mut s| { *s += 1; (1 << 40) + *s }).unwrap_or(0));
    if let Ok(mut l) = LIST.lock() {
        l.push(Download { id, url: url.to_string(), name, path, status: "baixando".into(), started, finished: 0 });
    }
    emit(app);
    true
}

pub fn on_finished(app: &AppHandle, url: &Url, success: bool) {
    let mut done: Option<(u64, String)> = None;
    if let Ok(mut l) = LIST.lock() {
        if let Some(d) = l.iter_mut().find(|d| d.status == "baixando" && d.url == url.as_str()) {
            d.status = if success && Path::new(&d.path).exists() { "concluído" } else { "falhou" }.into();
            d.finished = now_secs();
            done = Some((d.id, d.status.clone()));
        }
    }
    if let Some((id, status)) = done {
        let _ = crate::db::with(app, |c| {
            c.execute("UPDATE dl_history SET status=?2, finished=?3 WHERE id=?1", rusqlite::params![id as i64, status, now_secs() as i64])
        });
    }
    emit(app);
}

/// Linha do histórico ainda "baixando" que não está em andamento nesta sessão = interrompida.
fn reconcile(mut rows: Vec<Download>, live: &[Download]) -> Vec<Download> {
    for r in rows.iter_mut() {
        if r.status == "baixando" && !live.iter().any(|d| d.id == r.id) {
            r.status = "interrompido".into();
        }
    }
    rows
}

/// Histórico de downloads (mais recentes primeiro, até 300), com os em andamento desta sessão.
#[tauri::command]
pub fn downloads_list(app: AppHandle) -> Vec<Download> {
    let live = list_snapshot();
    let rows = crate::db::with(&app, |c| {
        let mut s = c.prepare("SELECT id,url,path,name,status,started,finished FROM dl_history ORDER BY started DESC, id DESC LIMIT 300")?;
        let r = s.query_map([], |r| {
            Ok(Download {
                id: r.get::<_, i64>(0)? as u64,
                url: r.get(1)?,
                path: r.get(2)?,
                name: r.get(3)?,
                status: r.get(4)?,
                started: r.get::<_, i64>(5)? as u64,
                finished: r.get::<_, i64>(6)? as u64,
            })
        })?;
        r.collect::<rusqlite::Result<Vec<_>>>()
    });
    match rows {
        Ok(rows) => {
            let mut out = reconcile(rows, &live);
            // em memória sem linha no banco (banco indisponível no pedido)
            for d in live {
                if !out.iter().any(|r| r.id == d.id) {
                    out.insert(0, d);
                }
            }
            out
        }
        Err(_) => live,
    }
}

/// Limpa o histórico dos que já terminaram (os arquivos continuam na pasta).
#[tauri::command]
pub fn downloads_clear(app: AppHandle) {
    if let Ok(mut l) = LIST.lock() {
        l.retain(|d| d.status == "baixando");
    }
    let live: Vec<i64> = list_snapshot().iter().map(|d| d.id as i64).collect();
    let _ = crate::db::with(&app, |c| {
        let keep = live.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(",");
        let sql = if keep.is_empty() { "DELETE FROM dl_history".to_string() } else { format!("DELETE FROM dl_history WHERE id NOT IN ({keep})") };
        c.execute(&sql, [])
    });
    emit(&app);
}

/// Tira um item do histórico (o arquivo fica).
#[tauri::command]
pub fn downloads_forget(app: AppHandle, id: u64) -> Result<(), String> {
    if LIST.lock().map(|l| l.iter().any(|d| d.id == id && d.status == "baixando")).unwrap_or(false) {
        return Err("Esse download ainda está em andamento.".into());
    }
    if let Ok(mut l) = LIST.lock() {
        l.retain(|d| d.id != id);
    }
    crate::db::with(&app, |c| c.execute("DELETE FROM dl_history WHERE id=?1", rusqlite::params![id as i64]))?;
    emit(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_safe() {
        let u = Url::parse("https://ex.com/arquivos/Relat%C3%B3rio%20final.pdf?x=1").unwrap();
        assert_eq!(safe_name(None, &u), "Relatório final.pdf");
        assert_eq!(safe_name(Some("../../.zshrc"), &u), "zshrc");
        assert_eq!(safe_name(Some("a/b\\c:d.txt"), &u), "abcd.txt");
        assert_eq!(safe_name(None, &Url::parse("https://ex.com/").unwrap()), "download");
    }

    #[test]
    fn unique_names_do_not_overwrite() {
        let d = std::env::temp_dir().join(format!("exc-dl-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("a.zip"), "x").unwrap();
        std::fs::write(d.join("a (1).zip"), "x").unwrap();
        assert_eq!(unique_in(&d, "a.zip"), d.join("a (2).zip"));
        assert_eq!(unique_in(&d, "novo.zip"), d.join("novo.zip"));
    }

    #[test]
    fn interrupted_downloads_are_marked() {
        let row = |id, status: &str| Download { id, url: "u".into(), path: "p".into(), name: "n".into(), status: status.into(), started: 1, finished: 0 };
        let out = reconcile(vec![row(1, "baixando"), row(2, "baixando"), row(3, "concluído")], &[row(2, "baixando")]);
        assert_eq!(out.iter().map(|d| d.status.as_str()).collect::<Vec<_>>(), ["interrompido", "baixando", "concluído"]);
    }
}
