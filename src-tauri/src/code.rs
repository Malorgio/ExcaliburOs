//! Código (editor estilo VS Code): leitura de arquivos para o editor, lista para "Ir para arquivo" (⌘P),
//! "Localizar nos arquivos" (⇧⌘F) e criação de arquivos/pastas. Todo caminho passa por `files::scoped()`.
//! Salvar usa `fs_write_text` (escrita atômica); renomear/apagar usam `fs_rename`/`fs_trash` (Lixeira).

use crate::files::{scoped, scoped_gravar};
use serde::Serialize;
use std::path::Path;
use walkdir::WalkDir;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Pastas que o Explorador mostra mas que a busca e o ⌘P pulam (como o `files.exclude`/`search.exclude` do VS Code).
pub const SKIP: &[&str] = &[".git", "node_modules", "target", ".DS_Store", "dist", "build", ".next", ".venv", "__pycache__", ".cache", "Pods", "DerivedData"];

fn skipped(name: &str) -> bool {
    SKIP.contains(&name)
}

const MAX_OPEN: u64 = 10 * 1024 * 1024;

#[derive(Serialize)]
pub struct Doc {
    pub text: String,
    pub binary: bool,
    pub size: u64,
    /// "LF" | "CRLF"
    pub eol: String,
}

/// Binário = tem byte nulo nos primeiros 8 KB ou não é UTF-8 válido.
pub fn looks_binary(b: &[u8]) -> bool {
    b.iter().take(8192).any(|&c| c == 0) || std::str::from_utf8(b).is_err()
}

#[tauri::command]
pub fn code_read(path: String) -> Result<Doc, String> {
    let p = scoped(&path)?;
    let meta = std::fs::metadata(&p).map_err(es)?;
    if meta.is_dir() {
        return Err("É uma pasta.".into());
    }
    if meta.len() > MAX_OPEN {
        return Err("Arquivo grande demais para o editor (limite de 10 MB).".into());
    }
    let bytes = std::fs::read(&p).map_err(es)?;
    if looks_binary(&bytes) {
        return Ok(Doc { text: String::new(), binary: true, size: meta.len(), eol: "LF".into() });
    }
    let text = String::from_utf8(bytes).map_err(es)?;
    let eol = if text.contains("\r\n") { "CRLF" } else { "LF" }.to_string();
    Ok(Doc { text, binary: false, size: meta.len(), eol })
}

/// Cria arquivo vazio ou pasta; recusa se já existir.
#[tauri::command]
pub fn code_create(path: String, dir: bool) -> Result<String, String> {
    let p = scoped_new(&path)?;
    if p.exists() {
        return Err("Já existe um arquivo ou pasta com esse nome.".into());
    }
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if name.is_empty() || name == "." || name == ".." || name.contains('\\') {
        return Err("Nome inválido.".into());
    }
    if dir {
        std::fs::create_dir_all(&p).map_err(es)?;
    } else {
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent).map_err(es)?;
        }
        std::fs::OpenOptions::new().write(true).create_new(true).open(&p).map_err(es)?;
    }
    Ok(p.to_string_lossy().into_owned())
}

/// Como `scoped()`, mas aceita pastas intermediárias que ainda não existem ("nova/pasta/arquivo.js"):
/// confere o ancestral mais próximo que existe e junta o resto, sem `..`.
fn scoped_new(path: &str) -> Result<std::path::PathBuf, String> {
    if let Ok(p) = scoped_gravar(path) {
        return Ok(p);
    }
    let raw = Path::new(path);
    let mut rest = Vec::new();
    let mut cur = raw;
    while !cur.exists() {
        let name = cur.file_name().ok_or("Caminho inválido.")?;
        let n = name.to_string_lossy();
        if n == ".." || n == "." {
            return Err("Caminho inválido.".into());
        }
        rest.push(name.to_os_string());
        cur = cur.parent().ok_or("Caminho inválido.")?;
    }
    let mut base = scoped_gravar(&cur.to_string_lossy())?;
    for part in rest.iter().rev() {
        base.push(part);
    }
    Ok(base)
}

fn walk(root: &Path) -> impl Iterator<Item = walkdir::DirEntry> {
    WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !skipped(&e.file_name().to_string_lossy()))
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
}

fn rel(root: &Path, p: &Path) -> String {
    p.strip_prefix(root).unwrap_or(p).to_string_lossy().into_owned()
}

/// Todos os arquivos da pasta aberta (caminhos relativos), para o ⌘P. Até 20 000.
#[tauri::command]
pub fn code_files(root: String) -> Result<Vec<String>, String> {
    let root = scoped(&root)?;
    Ok(walk(&root).take(20_000).map(|e| rel(&root, e.path())).collect())
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Hit {
    pub file: String,
    pub line: usize,
    pub col: usize,
    pub len: usize,
    pub text: String,
}

#[derive(Serialize)]
pub struct SearchResult {
    pub hits: Vec<Hit>,
    pub files: usize,
    pub truncated: bool,
}

/// Monta a expressão do "Localizar nos arquivos": texto literal ou regex; maiúsculas; palavra inteira.
pub fn matcher(query: &str, regex: bool, case: bool, word: bool) -> Result<regex::Regex, String> {
    let mut pat = if regex { query.to_string() } else { regex::escape(query) };
    if word {
        pat = format!(r"\b(?:{pat})\b");
    }
    regex::RegexBuilder::new(&pat).case_insensitive(!case).size_limit(1 << 20).build().map_err(|e| format!("Expressão inválida: {e}"))
}

/// Procura em todos os arquivos de texto da pasta (pula binários, > 2 MB e pastas de SKIP). Até 2000 ocorrências.
#[tauri::command]
pub async fn code_search(root: String, query: String, regex: bool, case: bool, word: bool, include: Option<String>) -> Result<SearchResult, String> {
    let root = scoped(&root)?;
    if query.is_empty() {
        return Ok(SearchResult { hits: vec![], files: 0, truncated: false });
    }
    let re = matcher(&query, regex, case, word)?;
    let include = include.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
    tauri::async_runtime::spawn_blocking(move || search_in(&root, &re, include.as_deref())).await.map_err(es)
}

pub fn search_in(root: &Path, re: &regex::Regex, include: Option<&str>) -> SearchResult {
    let (mut hits, mut files, mut truncated) = (Vec::new(), 0usize, false);
    'outer: for e in walk(root) {
        let r = rel(root, e.path());
        if let Some(inc) = include {
            // filtro simples por trecho do caminho ou extensão ("*.rs" ou "src/")
            let inc = inc.trim_start_matches('*');
            if !r.to_lowercase().contains(inc) {
                continue;
            }
        }
        if e.metadata().map(|m| m.len() > 2 * 1024 * 1024).unwrap_or(true) {
            continue;
        }
        let Ok(bytes) = std::fs::read(e.path()) else { continue };
        if looks_binary(&bytes) {
            continue;
        }
        let text = String::from_utf8_lossy(&bytes);
        let mut found = false;
        for (i, line) in text.lines().enumerate() {
            for m in re.find_iter(line) {
                if m.start() == m.end() {
                    continue;
                }
                found = true;
                let col = line[..m.start()].chars().count();
                let shown: String = line.chars().take(400).collect();
                hits.push(Hit { file: r.clone(), line: i + 1, col: col + 1, len: m.as_str().chars().count(), text: shown });
                if hits.len() >= 2000 {
                    truncated = true;
                    files += 1;
                    break 'outer;
                }
            }
        }
        if found {
            files += 1;
        }
    }
    SearchResult { hits, files, truncated }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn busca_e_listagem() {
        let d = std::env::temp_dir().join(format!("exc-code-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("src")).unwrap();
        std::fs::create_dir_all(d.join("node_modules/x")).unwrap();
        std::fs::write(d.join("src/a.js"), "const nome = 1;\nfunction Nome() {}\n").unwrap();
        std::fs::write(d.join("node_modules/x/b.js"), "nome").unwrap();
        std::fs::write(d.join("img.bin"), [0u8, 1, 2, 110, 111, 109, 101]).unwrap();
        let r = search_in(&d, &matcher("nome", false, false, false).unwrap(), None);
        assert_eq!(r.hits.len(), 2, "pula node_modules e binário");
        assert_eq!((r.hits[0].line, r.hits[0].col, r.hits[1].line), (1, 7, 2));
        assert_eq!(search_in(&d, &matcher("nome", false, true, false).unwrap(), None).hits.len(), 1, "maiúsculas");
        assert_eq!(search_in(&d, &matcher("Nom", false, false, true).unwrap(), None).hits.len(), 0, "palavra inteira");
        assert_eq!(search_in(&d, &matcher(r"n\w+e", true, false, false).unwrap(), None).hits.len(), 2, "regex");
        assert_eq!(search_in(&d, &matcher("nome", false, false, false).unwrap(), Some("*.rs")).hits.len(), 0);
        assert!(matcher("(", true, false, false).is_err());
        let all: Vec<String> = walk(&d).map(|e| rel(&d, e.path())).collect();
        assert!(all.contains(&"src/a.js".to_string()) && !all.iter().any(|p| p.starts_with("node_modules")));
        assert!(looks_binary(&[0, 1]) && !looks_binary("olá".as_bytes()));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn criar_com_pastas_novas_fica_dentro_da_home() {
        let home = dirs::home_dir().unwrap();
        assert!(scoped_new(&home.join("exc-nao-existe/a/b.js").to_string_lossy()).unwrap().starts_with(home.canonicalize().unwrap()));
        assert!(scoped_new(&home.join("exc-nao-existe/../../x").to_string_lossy()).is_err());
        assert!(scoped_new("/etc/exc-nao-existe/x").is_err());
    }
}
