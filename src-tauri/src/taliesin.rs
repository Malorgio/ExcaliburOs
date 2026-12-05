//! Taliesin: player de áudio e vídeo (decisão #48; inspirado nos recursos do IINA, GPL-3.0 — nenhum código copiado).
//! O motor é o `<video>/<audio>` do WebKit; aqui ficam só as partes que tocam o disco, todas por `files::scoped`:
//! dados do arquivo + legendas da mesma pasta, fila a partir de uma pasta, leitura de legenda (UTF-8 ou Latin-1),
//! histórico com posição (SQLite) e captura de quadro (PNG em ~/Imagens/Taliesin). Nada de rede.

use crate::db::with;
use crate::state::now_secs;
use rusqlite::params;
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS tl_history(path TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, pos REAL NOT NULL DEFAULT 0,
  dur REAL NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
";

pub(crate) const MIDIA: &[&str] = &["mp4", "m4v", "mov", "webm", "mp3", "m4a", "aac", "wav", "flac", "aif", "aiff", "caf", "mkv", "avi", "wmv", "flv", "mpg", "mpeg", "ts", "m2ts", "ogg", "ogv", "oga", "opus", "wma", "3gp"];
pub(crate) const AUDIO: &[&str] = &["mp3", "m4a", "aac", "wav", "flac", "aif", "aiff", "caf", "ogg", "oga", "opus", "wma"];
const LEGENDA: &[&str] = &["srt", "vtt", "ass", "ssa"];
const MAX_LEGENDA: u64 = 2 * 1024 * 1024;
const MAX_PNG: usize = 40 * 1024 * 1024;

fn ext(p: &Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}
fn tem_ext(p: &Path, lista: &[&str]) -> bool {
    lista.contains(&ext(p).as_str())
}
fn texto(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// Arquivos da pasta (sem ocultos), em ordem natural de nome, filtrados por extensão.
fn da_pasta(dir: &Path, lista: &[&str]) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .take(5000)
                .map(|e| e.path())
                .filter(|p| p.is_file() && !p.file_name().is_some_and(|n| n.to_string_lossy().starts_with('.')) && tem_ext(p, lista))
                .collect()
        })
        .unwrap_or_default();
    v.sort_by_key(|p| ordem_natural(&p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default()));
    v
}

/// Chave de ordenação "natural": "ep2" antes de "ep10".
pub fn ordem_natural(s: &str) -> Vec<(String, u64)> {
    let mut out = vec![];
    let mut txt = String::new();
    let mut num = String::new();
    for ch in s.chars() {
        if ch.is_ascii_digit() {
            num.push(ch);
        } else {
            if !num.is_empty() {
                out.push((std::mem::take(&mut txt), num.parse().unwrap_or(u64::MAX)));
                num.clear();
            }
            txt.push(ch);
        }
    }
    out.push((txt, if num.is_empty() { 0 } else { num.parse().unwrap_or(u64::MAX) }));
    out
}

/// UTF-8 (com ou sem BOM); se não for, Windows-1252/Latin-1 — o caso de muitas legendas .srt em português.
pub fn decodificar(bytes: &[u8]) -> String {
    let b = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    match std::str::from_utf8(b) {
        Ok(s) => s.to_string(),
        Err(_) => b.iter().map(|&c| cp1252(c)).collect(),
    }
}
fn cp1252(c: u8) -> char {
    const ALTO: [char; 32] = ['€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž', '\u{8f}', '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9d}', 'ž', 'Ÿ'];
    if (0x80..0xA0).contains(&c) {
        ALTO[(c - 0x80) as usize]
    } else {
        c as char
    }
}

#[derive(Serialize)]
pub struct Info {
    pub path: String,
    pub name: String,
    pub kind: String,
    pub size: u64,
    /// Legendas da mesma pasta (a interface escolhe as que combinam com o nome).
    pub subs: Vec<String>,
}

#[tauri::command]
pub fn tl_info(app: AppHandle, path: String) -> Result<Info, String> {
    let p = crate::taliesin_lib::midia_scoped(&app, &path)?;
    if !tem_ext(&p, MIDIA) {
        return Err("Não é um arquivo de áudio ou vídeo.".into());
    }
    let meta = std::fs::metadata(&p).map_err(|_| "Arquivo não encontrado.".to_string())?;
    let subs = if tem_ext(&p, AUDIO) { vec![] } else { p.parent().map(|d| da_pasta(d, LEGENDA)).unwrap_or_default().iter().map(|x| texto(x)).collect() };
    Ok(Info {
        name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        kind: if tem_ext(&p, AUDIO) { "audio".into() } else { "video".into() },
        size: meta.len(),
        subs,
        path: texto(&p),
    })
}

/// Áudios e vídeos de uma pasta (só ela, sem subpastas), para montar a fila.
#[tauri::command]
pub fn tl_scan(app: AppHandle, dir: String) -> Result<Vec<String>, String> {
    let d = crate::taliesin_lib::midia_scoped(&app, &dir)?;
    if !d.is_dir() {
        return Err("Escolha uma pasta.".into());
    }
    Ok(da_pasta(&d, MIDIA).into_iter().take(2000).map(|p| texto(&p)).collect())
}

#[tauri::command]
pub fn tl_sub(app: AppHandle, path: String) -> Result<String, String> {
    let p = crate::taliesin_lib::midia_scoped(&app, &path)?;
    if !tem_ext(&p, LEGENDA) {
        return Err("Legenda precisa ser .srt, .vtt, .ass ou .ssa.".into());
    }
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    if meta.len() > MAX_LEGENDA {
        return Err("Legenda grande demais (máx. 2 MB).".into());
    }
    Ok(decodificar(&std::fs::read(&p).map_err(|e| e.to_string())?))
}

#[derive(Serialize)]
pub struct Hist {
    pub path: String,
    pub name: String,
    pub kind: String,
    pub pos: f64,
    pub dur: f64,
    pub ts: i64,
}

#[tauri::command]
pub fn tl_history(app: AppHandle) -> Result<Vec<Hist>, String> {
    with(&app, |c| {
        c.prepare("SELECT path, name, kind, pos, dur, ts FROM tl_history ORDER BY ts DESC LIMIT 100")?
            .query_map([], |r| Ok(Hist { path: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, pos: r.get(3)?, dur: r.get(4)?, ts: r.get(5)? }))?
            .collect()
    })
}

/// Guarda onde parou (perto do fim conta como visto: posição volta a 0).
#[tauri::command]
pub fn tl_history_save(app: AppHandle, path: String, pos: f64, dur: f64) -> Result<(), String> {
    let p = crate::taliesin_lib::midia_scoped(&app, &path)?;
    let (pos, dur) = (if pos.is_finite() { pos.max(0.0) } else { 0.0 }, if dur.is_finite() { dur.max(0.0) } else { 0.0 });
    let fim = dur > 0.0 && (dur - pos < 20.0 || pos / dur > 0.97);
    let pos = if fim { 0.0 } else { pos };
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let kind = if tem_ext(&p, AUDIO) { "audio" } else { "video" };
    with(&app, |c| {
        c.execute(
            "INSERT INTO tl_history(path, name, kind, pos, dur, ts, visto) VALUES(?1,?2,?3,?4,?5,?6,?7)
             ON CONFLICT(path) DO UPDATE SET pos=?4, dur=?5, ts=?6, visto=MAX(visto, ?7)",
            params![texto(&p), name, kind, pos, dur, now_secs() as i64, fim as i64],
        )
        .map(|_| ())
    })
}

#[tauri::command]
pub fn tl_history_remove(app: AppHandle, path: String) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM tl_history WHERE path=?1", [path]).map(|_| ()))
}

#[tauri::command]
pub fn tl_history_clear(app: AppHandle) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM tl_history", []).map(|_| ()))
}

/// Nome seguro para arquivo: sem separadores, controles nem ponto inicial.
pub fn nome_seguro(s: &str) -> String {
    let n: String = s.chars().map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { '_' } else { c }).take(80).collect();
    let n = n.trim().trim_start_matches('.').to_string();
    if n.is_empty() {
        "captura".into()
    } else {
        n
    }
}

/// Captura de quadro em ~/Imagens/Taliesin, sem sobrescrever. Devolve o caminho.
/// O PNG chega como **corpo binário** do IPC (não como array JSON, que multiplicava o tamanho por ~4) e o nome no
/// cabeçalho `x-nome` (codificado com encodeURIComponent).
#[tauri::command]
pub fn tl_snapshot(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err("Imagem inválida.".into());
    };
    let name = request.headers().get("x-nome").and_then(|v| v.to_str().ok()).map(decodificar_uri).unwrap_or_default();
    salvar_quadro(png, &name)
}

/// Desfaz o encodeURIComponent do nome (bytes %XX inválidos ficam como estão).
fn decodificar_uri(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn salvar_quadro(png: &[u8], name: &str) -> Result<String, String> {
    if png.len() > MAX_PNG || !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Imagem inválida.".into());
    }
    let pasta = dirs::picture_dir().or_else(|| dirs::home_dir().map(|h| h.join("Pictures"))).ok_or("Pasta Imagens não encontrada.")?.join("Taliesin");
    std::fs::create_dir_all(&pasta).map_err(|e| e.to_string())?;
    let base = nome_seguro(name);
    for i in 0..1000 {
        let f = pasta.join(if i == 0 { format!("{base}.png") } else { format!("{base} ({i}).png") });
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&f) {
            Ok(mut h) => {
                use std::io::Write;
                h.write_all(png).map_err(|e| e.to_string())?;
                return Ok(texto(&f));
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Muitas capturas com o mesmo nome.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nome_da_captura_decodificado() {
        assert_eq!(decodificar_uri("Epis%C3%B3dio%201%200.12"), "Episódio 1 0.12");
        assert_eq!(decodificar_uri("100%"), "100%");
        assert_eq!(decodificar_uri("a%zzb"), "a%zzb");
    }

    #[test]
    fn ordem_natural_de_episodios() {
        let mut v = vec!["ep10.mp4", "ep2.mp4", "Ep1.mp4", "abertura.mp4"];
        v.sort_by_key(|s| ordem_natural(&s.to_lowercase()));
        assert_eq!(v, ["abertura.mp4", "Ep1.mp4", "ep2.mp4", "ep10.mp4"]);
    }

    #[test]
    fn legenda_utf8_bom_e_latin1() {
        assert_eq!(decodificar(b"\xEF\xBB\xBFOl\xC3\xA1"), "Olá");
        assert_eq!(decodificar(b"Ol\xE1, n\xE3o \x96 \x93sim\x94"), "Olá, não – “sim”");
    }

    #[test]
    fn nomes_seguros() {
        assert_eq!(nome_seguro("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(nome_seguro("Filme: parte 1 @ 0:12"), "Filme_ parte 1 @ 0_12");
        assert_eq!(nome_seguro("..."), "captura");
        assert_eq!(nome_seguro("\u{0}"), "_");
    }

    #[test]
    fn pasta_filtra_e_ordena() {
        let d = std::env::temp_dir().join(format!("tl-test-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        for n in ["b10.mp4", "b2.mp4", ".oculto.mp4", "nota.txt", "b2.srt", "musica.FLAC"] {
            std::fs::write(d.join(n), b"x").unwrap();
        }
        let m: Vec<String> = da_pasta(&d, MIDIA).iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(m, ["b2.mp4", "b10.mp4", "musica.FLAC"]);
        let s: Vec<String> = da_pasta(&d, LEGENDA).iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(s, ["b2.srt"]);
        let _ = std::fs::remove_dir_all(d);
    }
}
