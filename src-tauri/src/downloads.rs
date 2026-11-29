//! Downloads do navegador: tudo vai para ~/Downloads/Excalibur com nome seguro e único.
//! No macOS o evento de conclusão do WebKit não informa o caminho, então guardamos o destino
//! escolhido no pedido e casamos a conclusão pela URL (a mais antiga ainda em andamento).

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
}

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
    let _ = app.emit("downloads-changed", list_snapshot());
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
    let id = SEQ.lock().map(|mut s| { *s += 1; *s }).unwrap_or(0);
    if let Ok(mut l) = LIST.lock() {
        l.push(Download {
            id,
            url: url.to_string(),
            name: target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            path: target.to_string_lossy().into_owned(),
            status: "baixando".into(),
            started: now_secs(),
        });
    }
    emit(app);
    true
}

pub fn on_finished(app: &AppHandle, url: &Url, success: bool) {
    if let Ok(mut l) = LIST.lock() {
        if let Some(d) = l.iter_mut().find(|d| d.status == "baixando" && d.url == url.as_str()) {
            d.status = if success && Path::new(&d.path).exists() { "concluído" } else { "falhou" }.into();
        }
    }
    emit(app);
}

#[tauri::command]
pub fn downloads_list() -> Vec<Download> {
    list_snapshot()
}

/// Tira da lista os downloads que já terminaram (os arquivos continuam na pasta).
#[tauri::command]
pub fn downloads_clear(app: AppHandle) {
    if let Ok(mut l) = LIST.lock() {
        l.retain(|d| d.status == "baixando");
    }
    emit(&app);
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
}
