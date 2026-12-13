//! Segundo cérebro: vault de `.md` puros compatível com Obsidian.

use once_cell::sync::Lazy;
use regex::Regex;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::path::{Component, Path, PathBuf};
use walkdir::WalkDir;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

static WIKILINK: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\[\[([^\]\|#\n]+)(?:#[^\]\|\n]*)?(?:\|[^\]\n]*)?\]\]").expect("regex válida"));
static TAG: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?:^|\s)#([\p{L}\p{N}_][\p{L}\p{N}_/\-]*)").expect("regex válida"));

pub fn vault_dir() -> PathBuf {
    // na árvore do Excalibur (#238), a pasta Notas; em instalação ou conta de antes dela, o vault de sempre
    let antigo = if crate::contas::principal() { crate::contas::pasta_sistema("documentos") } else { crate::contas::pasta("documentos") }.join("ExcaliburVault");
    let nova = match crate::arvore::config() {
        Some(c) => c.arvore,
        None => !crate::contas::principal() && !antigo.is_dir(),
    };
    let d = if nova { crate::contas::pasta("notas") } else { antigo };
    let _ = std::fs::create_dir_all(&d);
    d
}

/// Resolve um caminho relativo dentro do vault, rejeitando `..` e caminhos absolutos.
fn safe_path(rel: &str) -> Result<PathBuf, String> {
    let p = Path::new(rel);
    if p.is_absolute() || p.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err("Caminho inválido.".into());
    }
    Ok(vault_dir().join(p))
}

#[derive(Serialize, Clone)]
pub struct NoteMeta {
    pub path: String,
    pub name: String,
    pub folder: String,
    pub tags: Vec<String>,
    pub modified: u64,
}

fn is_note(e: &walkdir::DirEntry) -> bool {
    e.file_type().is_file() && e.path().extension().map(|x| x.eq_ignore_ascii_case("md")).unwrap_or(false)
}

fn visible(e: &walkdir::DirEntry) -> bool {
    e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.')
}

pub(crate) fn rel_of(p: &Path) -> String {
    p.strip_prefix(vault_dir()).unwrap_or(p).to_string_lossy().replace('\\', "/")
}

pub(crate) fn tags_of(text: &str) -> Vec<String> {
    let set: BTreeSet<String> = TAG.captures_iter(text).map(|c| c[1].to_string()).collect();
    set.into_iter().collect()
}

pub(crate) fn links_of(text: &str) -> Vec<String> {
    WIKILINK.captures_iter(text).map(|c| c[1].trim().to_string()).collect()
}

pub(crate) fn all_notes() -> Vec<(PathBuf, String)> {
    WalkDir::new(vault_dir())
        .into_iter()
        .filter_entry(visible)
        .filter_map(Result::ok)
        .filter(is_note)
        .map(|e| {
            let text = std::fs::read_to_string(e.path()).unwrap_or_default();
            (e.path().to_path_buf(), text)
        })
        .collect()
}

pub(crate) fn stem(p: &Path) -> String {
    p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default()
}

#[tauri::command]
pub fn notes_list() -> Vec<NoteMeta> {
    let mut v: Vec<NoteMeta> = all_notes()
        .into_iter()
        .map(|(p, text)| {
            let modified = std::fs::metadata(&p)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let rel = rel_of(&p);
            let folder = Path::new(&rel).parent().map(|f| f.to_string_lossy().to_string()).unwrap_or_default();
            NoteMeta { name: stem(&p), tags: tags_of(&text), path: rel, folder, modified }
        })
        .collect();
    v.sort_by_key(|n| std::cmp::Reverse(n.modified));
    v
}

/// Caminho relativo do vault -> absoluto, com a mesma barreira do Acervo (`files::scoped`):
/// symlinks dentro do vault não podem levar para fora da home nem para pastas protegidas.
fn resolve(rel: &str) -> Result<PathBuf, String> {
    let p = safe_path(rel)?;
    crate::files::scoped(&p.to_string_lossy())
}

#[tauri::command]
pub fn notes_read(path: String) -> Result<String, String> {
    std::fs::read_to_string(resolve(&path)?).map_err(es)
}

#[tauri::command]
pub fn notes_write(path: String, content: String) -> Result<(), String> {
    let p = safe_path(&path)?;
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent).map_err(es)?;
    }
    let p = crate::files::scoped_gravar(&p.to_string_lossy())?;
    // grava em arquivo temporário e troca: uma queda no meio não corrompe a nota
    let tmp = p.with_file_name(format!(".{}.excalibur-tmp", p.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()));
    std::fs::write(&tmp, content).map_err(es)?;
    std::fs::rename(tmp, p).map_err(es)
}

#[tauri::command]
pub fn notes_create(name: String, folder: Option<String>) -> Result<String, String> {
    let clean: String = name.chars().filter(|c| !"/\\:*?\"<>|".contains(*c)).collect();
    let clean = clean.trim();
    if clean.is_empty() {
        return Err("Nome vazio.".into());
    }
    let rel = match folder.as_deref().filter(|f| !f.is_empty()) {
        Some(f) => format!("{f}/{clean}.md"),
        None => format!("{clean}.md"),
    };
    let p = safe_path(&rel)?;
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent).map_err(es)?;
    }
    let p = crate::files::scoped_gravar(&p.to_string_lossy())?;
    if p.exists() {
        return Ok(rel);
    }
    std::fs::write(&p, format!("# {clean}\n\n")).map_err(es)?;
    Ok(rel)
}

/// Move a nota para a Lixeira do Excalibur (restaurável), nunca apaga direto.
#[tauri::command]
pub fn notes_delete(path: String) -> Result<(), String> {
    crate::files::trash_scoped(&crate::files::scoped_gravar(&resolve(&path)?.to_string_lossy())?)
}

#[tauri::command]
pub fn notes_folders() -> Vec<String> {
    let mut v: Vec<String> = WalkDir::new(vault_dir())
        .min_depth(1)
        .into_iter()
        .filter_entry(visible)
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_dir())
        .map(|e| rel_of(e.path()))
        .collect();
    v.sort();
    v
}

#[derive(Serialize)]
pub struct Hit {
    pub path: String,
    pub name: String,
    pub snippet: String,
}

#[tauri::command]
pub fn notes_search(query: String) -> Vec<Hit> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return vec![];
    }
    let mut hits = Vec::new();
    for (p, text) in all_notes() {
        let name = stem(&p);
        let lower = text.to_lowercase();
        let in_name = name.to_lowercase().contains(&q);
        if let Some(pos) = lower.find(&q) {
            // índice em caracteres (o texto em minúsculas pode ter bytes diferentes do original)
            let char_idx = lower[..pos].chars().count();
            let snippet: String = text
                .chars()
                .skip(char_idx.saturating_sub(40))
                .take(120)
                .collect::<String>()
                .replace('\n', " ");
            hits.push(Hit { path: rel_of(&p), name, snippet });
        } else if in_name {
            hits.push(Hit { path: rel_of(&p), name, snippet: String::new() });
        }
        if hits.len() >= 60 {
            break;
        }
    }
    hits
}

#[tauri::command]
pub fn notes_tags() -> Vec<(String, usize)> {
    let mut count: HashMap<String, usize> = HashMap::new();
    for (_, text) in all_notes() {
        for t in tags_of(&text) {
            *count.entry(t).or_default() += 1;
        }
    }
    let mut v: Vec<_> = count.into_iter().collect();
    v.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    v
}

#[tauri::command]
pub fn notes_backlinks(name: String) -> Vec<Hit> {
    let target = name.to_lowercase();
    all_notes()
        .into_iter()
        .filter(|(p, _)| stem(p).to_lowercase() != target)
        .filter_map(|(p, text)| {
            let linked = links_of(&text).iter().any(|l| l.to_lowercase() == target);
            if !linked {
                return None;
            }
            let snippet = text
                .lines()
                .find(|l| l.to_lowercase().contains(&format!("[[{target}")))
                .unwrap_or("")
                .chars()
                .take(140)
                .collect();
            Some(Hit { path: rel_of(&p), name: stem(&p), snippet })
        })
        .collect()
}

#[tauri::command]
pub fn notes_names() -> Vec<String> {
    let mut v: Vec<String> = all_notes().into_iter().map(|(p, _)| stem(&p)).collect();
    v.sort_by_key(|s| s.to_lowercase());
    v
}

#[derive(Serialize)]
pub struct GraphNode {
    pub id: String,
    pub path: Option<String>,
    pub links: usize,
}

#[derive(Serialize)]
pub struct Graph {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<(usize, usize)>,
}

#[tauri::command]
pub fn notes_graph() -> Graph {
    let notes = all_notes();
    let mut index: HashMap<String, usize> = HashMap::new();
    let mut nodes: Vec<GraphNode> = Vec::new();
    for (p, _) in &notes {
        let key = stem(p).to_lowercase();
        if let std::collections::hash_map::Entry::Vacant(slot) = index.entry(key) {
            slot.insert(nodes.len());
            nodes.push(GraphNode { id: stem(p), path: Some(rel_of(p)), links: 0 });
        }
    }
    let mut edges = Vec::new();
    for (p, text) in &notes {
        let from = index[&stem(p).to_lowercase()];
        for l in links_of(text) {
            let key = l.to_lowercase();
            let to = *index.entry(key).or_insert_with(|| {
                nodes.push(GraphNode { id: l.clone(), path: None, links: 0 });
                nodes.len() - 1
            });
            if to != from {
                edges.push((from, to));
                nodes[from].links += 1;
                nodes[to].links += 1;
            }
        }
    }
    Graph { nodes, edges }
}

/// Pasta das imagens das notas, dentro do próprio vault (o Obsidian também a lê).
fn anexos_dir() -> Result<PathBuf, String> {
    let d = vault_dir().join("Anexos");
    std::fs::create_dir_all(&d).map_err(es)?;
    crate::files::scoped_gravar(&d.to_string_lossy())
}

/// Nome que cabe numa ligação Markdown: sem espaços nem parênteses. `None` se não for imagem.
fn nome_anexo(nome: &str) -> Option<(String, String)> {
    let p = Path::new(nome);
    let ext = p.extension()?.to_str()?.to_lowercase();
    if !["png", "jpg", "jpeg", "gif", "webp", "heic", "avif", "bmp"].contains(&ext.as_str()) {
        return None;
    }
    let base: String = stem(p).chars().map(|c| if c.is_alphanumeric() || c == '_' { c } else { '-' }).collect();
    let base = base.split('-').filter(|s| !s.is_empty()).collect::<Vec<_>>().join("-");
    Some((if base.is_empty() { "imagem".into() } else { base }, ext))
}

/// Copia uma imagem para `Anexos/` e devolve o caminho relativo que vai na nota. Nunca sobrescreve.
#[tauri::command(async)]
pub fn notes_anexar(origem: String) -> Result<String, String> {
    let de = crate::files::scoped(&origem)?;
    let (base, ext) = nome_anexo(&de.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()).ok_or("Escolha uma imagem.")?;
    let dir = anexos_dir()?;
    let alvo = (1..10_000)
        .map(|i| dir.join(if i == 1 { format!("{base}.{ext}") } else { format!("{base}-{i}.{ext}") }))
        .find(|p| !p.exists())
        .ok_or("Há imagens demais com esse nome.")?;
    std::fs::copy(&de, &alvo).map_err(es)?;
    Ok(format!("Anexos/{}", alvo.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()))
}

#[tauri::command]
pub fn notes_anexos() -> Result<String, String> {
    Ok(anexos_dir()?.to_string_lossy().into())
}

#[tauri::command]
pub fn vault_path() -> String {
    vault_dir().to_string_lossy().into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_links_and_tags() {
        let t = "# Título\nVeja [[Outra Nota|apelido]] e [[X#seção]] #ideia #a/b";
        assert_eq!(links_of(t), vec!["Outra Nota", "X"]);
        assert_eq!(tags_of(t), vec!["a/b", "ideia"]);
    }

    #[test]
    fn rejects_traversal() {
        assert!(safe_path("../x.md").is_err());
        assert!(safe_path("/etc/passwd").is_err());
        assert!(safe_path("a/b.md").is_ok());
    }

    #[test]
    fn anexo_vira_nome_que_cabe_no_markdown() {
        let n = |s: &str| super::nome_anexo(s);
        assert_eq!(n("Foto (1) praia.JPG"), Some(("Foto-1-praia".into(), "jpg".into())));
        assert_eq!(n("((.png"), Some(("imagem".into(), "png".into())));
        assert_eq!(n("a.svg"), None);
        assert_eq!(n("sem-extensao"), None);
    }

    #[test]
    fn symlink_inside_vault_cannot_reach_protected_dir() {
        let root = std::env::temp_dir().join(format!("exc-notes-{}", std::process::id())).canonicalize().unwrap_or_else(|_| {
            let d = std::env::temp_dir().join(format!("exc-notes-{}", std::process::id()));
            std::fs::create_dir_all(&d).unwrap();
            d.canonicalize().unwrap()
        });
        let home = root.join("home");
        let vault = home.join("Documents/ExcaliburVault");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::create_dir_all(home.join(".ssh")).unwrap();
        std::fs::write(home.join(".ssh/id"), "chave").unwrap();
        #[cfg(unix)]
        {
            let _ = std::fs::remove_file(vault.join("atalho"));
            std::os::unix::fs::symlink(home.join(".ssh"), vault.join("atalho")).unwrap();
            let p = vault.join(Path::new("atalho/id"));
            assert!(crate::files::scoped_in(&p.to_string_lossy(), &home, &[home.join(".ssh")]).is_err());
        }
        let ok = vault.join("pasta/nota.md");
        std::fs::create_dir_all(ok.parent().unwrap()).unwrap();
        assert!(crate::files::scoped_in(&ok.to_string_lossy(), &home, &[home.join(".ssh")]).is_ok());
    }
}
