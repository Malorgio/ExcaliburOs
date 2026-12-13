//! Nova como agente de organização: propõe — nunca executa sozinho — mover arquivos soltos para uma taxonomia,
//! acha duplicatas por conteúdo e manda as cópias para a Lixeira do Excalibur (restaurável). Cada lote de movimentos
//! fica registrado e pode ser desfeito. Todos os caminhos passam por `files::scoped`.
use crate::db::with;
use crate::state::now_secs;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::hash::Hasher;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS org_log(batch INTEGER NOT NULL, src TEXT NOT NULL, dst TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS org_log_batch ON org_log(batch);
";

/// Categoria (pasta, subpasta) de um arquivo pelo nome. `None` = deixar onde está.
pub(crate) fn classify(name: &str) -> Option<(&'static str, &'static str)> {
    let lower = name.to_lowercase();
    if lower.starts_with('.') || lower.ends_with(".crdownload") || lower.ends_with(".part") || lower.ends_with(".download") || lower.ends_with(".tmp") {
        return None; // ocultos e downloads em andamento
    }
    let shot = ["captura de tela", "captura de ecrã", "screenshot", "screen shot", "gravação de tela", "screen recording"].iter().any(|p| lower.starts_with(p));
    let ext = lower.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
    if shot && matches!(ext, "png" | "jpg" | "jpeg" | "heic") {
        return Some(("Imagens", "Capturas de tela"));
    }
    if shot && matches!(ext, "mov" | "mp4") {
        return Some(("Vídeos", "Gravações de tela"));
    }
    Some(match ext {
        "pdf" => ("Documentos", "PDFs"),
        "doc" | "docx" | "odt" | "rtf" | "txt" | "md" | "pages" => ("Documentos", "Textos"),
        "xls" | "xlsx" | "ods" | "csv" | "numbers" => ("Documentos", "Planilhas"),
        "ppt" | "pptx" | "odp" | "key" => ("Documentos", "Apresentações"),
        "epub" | "mobi" => ("Livros", ""),
        "jpg" | "jpeg" | "png" | "heic" | "webp" | "gif" | "tif" | "tiff" | "bmp" | "raw" | "cr2" | "nef" | "dng" => ("Imagens", "Fotos"),
        "svg" | "ai" | "psd" | "fig" | "sketch" | "eps" => ("Imagens", "Ilustrações"),
        "mp3" | "wav" | "m4a" | "aac" | "flac" | "ogg" => ("Músicas", ""),
        "mp4" | "mov" | "mkv" | "webm" | "avi" | "m4v" => ("Vídeos", ""),
        "zip" | "rar" | "7z" | "tar" | "gz" | "tgz" | "bz2" | "xz" => ("Entrada", "Compactados"),
        "dmg" | "pkg" | "iso" => ("Entrada", "Instaladores"),
        "ics" | "vcf" => ("Documentos", "Contatos e agenda"),
        "ttf" | "otf" | "woff" | "woff2" => ("Documentos", "Fontes"),
        "js" | "ts" | "rs" | "py" | "html" | "css" | "json" | "sh" | "swift" | "java" | "c" | "cpp" | "go" => ("Projetos", "Avulsos"),
        _ => return None,
    })
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Move {
    pub from: String,
    pub to: String,
    pub category: String,
    pub size: u64,
}

fn mtime_secs(m: &std::fs::Metadata) -> u64 {
    m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0)
}

/// "AAAA-MM" da modificação (para separar capturas por mês).
fn year_month(secs: u64) -> String {
    let d = chrono::DateTime::from_timestamp(secs as i64, 0).map(|d| d.with_timezone(&chrono::Local)).unwrap_or_else(chrono::Local::now);
    d.format("%Y-%m").to_string()
}

/// Propõe os movimentos (só arquivos soltos no primeiro nível de cada pasta; pastas e apps ficam).
pub(crate) fn plan(dirs: &[PathBuf], root: &Path, now: u64, min_age: u64) -> Vec<Move> {
    let mut out = Vec::new();
    for dir in dirs {
        let Ok(rd) = std::fs::read_dir(dir) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            let Ok(m) = std::fs::symlink_metadata(&p) else { continue };
            if !m.is_file() {
                continue; // pastas, links simbólicos, pacotes .app
            }
            if now.saturating_sub(mtime_secs(&m)) < min_age {
                continue; // acabou de chegar: pode estar em uso
            }
            let name = e.file_name().to_string_lossy().into_owned();
            let Some((cat, sub)) = classify(&name) else { continue };
            // conta de antes da árvore pode ter a mesma pasta com outro nome (Downloads, Filmes)
            let cat = crate::arvore::PASTAS.iter().find(|(_, n)| *n == cat).map_or(cat, |(id, _)| crate::contas::nome_pasta(root, id));
            let mut dest = root.join(cat);
            if !sub.is_empty() {
                dest = dest.join(sub);
            }
            if sub == "Capturas de tela" || sub == "Gravações de tela" {
                dest = dest.join(year_month(mtime_secs(&m)));
            }
            if p.parent() == Some(dest.as_path()) {
                continue;
            }
            out.push(Move {
                from: p.to_string_lossy().into_owned(),
                to: dest.join(&name).to_string_lossy().into_owned(),
                category: if sub.is_empty() { cat.into() } else { format!("{cat} › {sub}") },
                size: m.len(),
            });
        }
    }
    out.sort_by(|a, b| a.category.cmp(&b.category).then(a.from.cmp(&b.from)));
    out
}

/// Nome livre no destino: "arquivo.pdf", "arquivo (2).pdf", …
pub(crate) fn free_target(p: &Path) -> PathBuf {
    if !p.exists() {
        return p.to_path_buf();
    }
    let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    (2..10_000).map(|i| p.with_file_name(format!("{stem} ({i}){ext}"))).find(|c| !c.exists()).unwrap_or_else(|| p.to_path_buf())
}

// ---------------------------------------------------------------- duplicatas

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct DupFile {
    pub path: String,
    pub size: u64,
    pub modified: u64,
}

fn quick_hash(p: &Path) -> Option<u64> {
    let mut f = std::fs::File::open(p).ok()?;
    let mut h = std::collections::hash_map::DefaultHasher::new();
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = f.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        h.write(&buf[..n]);
    }
    Some(h.finish())
}

/// Conteúdo idêntico, byte a byte (a confirmação final antes de mandar algo para a Lixeira).
pub(crate) fn same_bytes(a: &Path, b: &Path) -> bool {
    let (Ok(ma), Ok(mb)) = (std::fs::metadata(a), std::fs::metadata(b)) else { return false };
    if ma.len() != mb.len() || a == b {
        return false;
    }
    let (Ok(mut fa), Ok(mut fb)) = (std::fs::File::open(a), std::fs::File::open(b)) else { return false };
    let (mut ba, mut bb) = (vec![0u8; 64 * 1024], vec![0u8; 64 * 1024]);
    loop {
        let (Ok(na), Ok(nb)) = (fa.read(&mut ba), fb.read(&mut bb)) else { return false };
        if na != nb || ba[..na] != bb[..nb] {
            return false;
        }
        if na == 0 {
            return true;
        }
    }
}

/// Grupos de arquivos com o mesmo conteúdo (tamanho → hash → bytes). O primeiro de cada grupo é o mais antigo.
pub(crate) fn duplicates(dirs: &[PathBuf], max_files: usize) -> Vec<Vec<DupFile>> {
    let mut by_size: HashMap<u64, Vec<(PathBuf, u64)>> = HashMap::new();
    let mut n = 0;
    for d in dirs {
        for e in walkdir::WalkDir::new(d).follow_links(false).max_depth(6).into_iter().filter_entry(|e| !e.file_name().to_string_lossy().starts_with('.') && !e.path().to_string_lossy().contains(".app/")).flatten() {
            if !e.file_type().is_file() {
                continue;
            }
            let Ok(m) = e.metadata() else { continue };
            if m.len() < 1024 {
                continue; // arquivos minúsculos não valem o risco nem o espaço
            }
            by_size.entry(m.len()).or_default().push((e.path().to_path_buf(), mtime_secs(&m)));
            n += 1;
            if n >= max_files {
                break;
            }
        }
    }
    let mut groups = Vec::new();
    for (size, files) in by_size.into_iter().filter(|(_, v)| v.len() > 1) {
        let mut by_hash: HashMap<u64, Vec<(PathBuf, u64)>> = HashMap::new();
        for (p, t) in files {
            if let Some(h) = quick_hash(&p) {
                by_hash.entry(h).or_default().push((p, t));
            }
        }
        for (_, mut same) in by_hash.into_iter().filter(|(_, v)| v.len() > 1) {
            same.sort_by_key(|(p, t)| (*t, p.clone()));
            let first = same[0].0.clone();
            let mut g: Vec<DupFile> = vec![DupFile { path: first.to_string_lossy().into_owned(), size, modified: same[0].1 }];
            for (p, t) in same.into_iter().skip(1) {
                if same_bytes(&first, &p) {
                    g.push(DupFile { path: p.to_string_lossy().into_owned(), size, modified: t });
                }
            }
            if g.len() > 1 {
                groups.push(g);
            }
        }
    }
    groups.sort_by(|a, b| (b[0].size * (b.len() as u64 - 1)).cmp(&(a[0].size * (a.len() as u64 - 1))));
    groups
}

// ---------------------------------------------------------------- comandos

/// Só as pastas do Excalibur (decisão #242).
fn dentro(p: PathBuf) -> Result<PathBuf, String> {
    crate::arvore::organizavel(&p)?;
    Ok(p)
}

fn scoped_dirs(dirs: &[String]) -> Result<Vec<PathBuf>, String> {
    dirs.iter().map(|d| crate::files::scoped(d).and_then(dentro)).collect()
}

#[tauri::command]
pub async fn org_plan(dirs: Vec<String>, root: String, min_age: Option<u64>) -> Result<Vec<Move>, String> {
    let dirs = scoped_dirs(&dirs)?;
    let root = crate::files::scoped(&root).and_then(dentro)?;
    // padrão: 2 minutos — o que acabou de chegar pode estar em uso
    let age = min_age.unwrap_or(120);
    tauri::async_runtime::spawn_blocking(move || plan(&dirs, &root, now_secs(), age)).await.map_err(|e| e.to_string())
}

/// Aplica os movimentos escolhidos. Confere de novo cada origem e cada destino; devolve o número do lote (para desfazer).
#[tauri::command]
pub fn org_apply(app: AppHandle, moves: Vec<Move>, root: String) -> Result<(i64, usize), String> {
    let root = crate::files::scoped_gravar(&root).and_then(dentro)?;
    let batch = now_secs() as i64 * 1000 + (rand::random::<u16>() % 1000) as i64;
    let mut done = 0;
    for m in &moves {
        let from = crate::files::scoped_gravar(&m.from).and_then(dentro)?;
        let to = PathBuf::from(&m.to);
        // o destino precisa ficar dentro da pasta escolhida e com o mesmo nome do arquivo
        if !to.starts_with(&root) || to.file_name() != from.file_name() || to.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
            return Err(format!("Destino inválido para {}.", m.from));
        }
        let dir = to.parent().ok_or("Destino inválido.")?;
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        crate::files::scoped_gravar(&dir.to_string_lossy())?;
        let target = free_target(&to);
        std::fs::rename(&from, &target).map_err(|e| format!("{}: {e}", m.from))?;
        with(&app, |c| c.execute("INSERT INTO org_log(batch, src, dst, ts) VALUES(?1, ?2, ?3, ?4)", params![batch, from.to_string_lossy(), target.to_string_lossy(), now_secs() as i64]).map(|_| ()))?;
        done += 1;
    }
    Ok((batch, done))
}

/// Desfaz um lote: cada arquivo volta para onde estava (se o lugar ainda estiver livre).
#[tauri::command]
pub fn org_undo(app: AppHandle, batch: i64) -> Result<usize, String> {
    let rows: Vec<(String, String)> = with(&app, |c| c.prepare("SELECT src, dst FROM org_log WHERE batch = ?1")?.query_map([batch], |r| Ok((r.get(0)?, r.get(1)?)))?.collect())?;
    let mut n = 0;
    for (src, dst) in rows {
        let (Ok(from), Ok(back)) = (crate::files::scoped_gravar(&dst), crate::files::scoped_gravar(&src)) else { continue };
        if from.exists() && !back.exists() && std::fs::rename(&from, &back).is_ok() {
            n += 1;
        }
    }
    with(&app, |c| c.execute("DELETE FROM org_log WHERE batch = ?1", [batch]).map(|_| ()))?;
    Ok(n)
}

#[tauri::command]
pub async fn dup_scan(dirs: Vec<String>) -> Result<Vec<Vec<DupFile>>, String> {
    let dirs = scoped_dirs(&dirs)?;
    tauri::async_runtime::spawn_blocking(move || duplicates(&dirs, 50_000)).await.map_err(|e| e.to_string())
}

#[derive(Deserialize)]
pub struct DupChoice {
    pub keep: String,
    pub remove: Vec<String>,
}

/// Manda as cópias para a Lixeira do Excalibur — só depois de conferir, byte a byte, que a cópia mantida é idêntica.
#[tauri::command]
pub fn dup_trash(choices: Vec<DupChoice>) -> Result<(usize, u64), String> {
    let (mut n, mut bytes) = (0, 0u64);
    for ch in choices {
        let keep = crate::files::scoped(&ch.keep)?;
        if !keep.is_file() {
            return Err(format!("A cópia a manter não existe mais: {}", ch.keep));
        }
        for r in ch.remove {
            let p = crate::files::scoped_gravar(&r).and_then(dentro)?;
            if p == keep || !same_bytes(&keep, &p) {
                continue; // mudou desde a análise: não mexe
            }
            let size = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
            crate::files::trash_scoped(&p)?;
            n += 1;
            bytes += size;
        }
    }
    Ok((n, bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("exc-org-{name}-{}", rand::random::<u32>()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn taxonomia() {
        assert_eq!(classify("Captura de Tela 2026-11-29 às 10.00.00.png"), Some(("Imagens", "Capturas de tela")));
        assert_eq!(classify("Screenshot 2026-01-01.png"), Some(("Imagens", "Capturas de tela")));
        assert_eq!(classify("Relatório.PDF"), Some(("Documentos", "PDFs")));
        assert_eq!(classify("foto.HEIC"), Some(("Imagens", "Fotos")));
        assert_eq!(classify("instalador.dmg"), Some(("Entrada", "Instaladores")));
        assert_eq!(classify("video.mp4.crdownload"), None);
        assert_eq!(classify(".DS_Store"), None);
        assert_eq!(classify("sem-extensao"), None);
    }

    #[test]
    fn plano_so_arquivos_soltos_e_destino_livre() {
        let src = tmp("src");
        let root = tmp("root");
        std::fs::write(src.join("nota.pdf"), b"pdf").unwrap();
        std::fs::write(src.join("Captura de Tela 1.png"), b"png").unwrap();
        std::fs::create_dir(src.join("Projeto")).unwrap();
        std::fs::write(src.join("Projeto").join("dentro.pdf"), b"x").unwrap();
        let p = plan(std::slice::from_ref(&src), &root, now_secs() + 1000, 120);
        assert_eq!(p.len(), 2, "{p:?}");
        assert!(p.iter().any(|m| m.category == "Documentos › PDFs" && m.to.ends_with("Documentos/PDFs/nota.pdf")));
        assert!(p.iter().any(|m| m.category == "Imagens › Capturas de tela" && m.to.contains("Capturas de tela/20")));
        assert!(plan(std::slice::from_ref(&src), &root, now_secs(), 120).is_empty(), "arquivos recém-chegados ficam");
        let f = root.join("a.txt");
        std::fs::write(&f, b"1").unwrap();
        assert_eq!(free_target(&f), root.join("a (2).txt"));
        let _ = std::fs::remove_dir_all(src);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn duplicatas_por_conteudo() {
        let d = tmp("dup");
        let big = vec![7u8; 4096];
        std::fs::write(d.join("a.bin"), &big).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1100));
        std::fs::create_dir(d.join("sub")).unwrap();
        std::fs::write(d.join("sub").join("a cópia.bin"), &big).unwrap();
        let mut other = big.clone();
        other[4000] = 8;
        std::fs::write(d.join("b.bin"), &other).unwrap(); // mesmo tamanho, conteúdo diferente
        std::fs::write(d.join("pequeno1.txt"), b"x").unwrap();
        std::fs::write(d.join("pequeno2.txt"), b"x").unwrap();
        let g = duplicates(std::slice::from_ref(&d), 1000);
        assert_eq!(g.len(), 1, "{g:?}");
        assert!(g[0][0].path.ends_with("a.bin"), "o mais antigo fica primeiro");
        assert!(g[0][1].path.ends_with("a cópia.bin"));
        assert!(!same_bytes(&d.join("a.bin"), &d.join("b.bin")));
        assert!(!same_bytes(&d.join("a.bin"), &d.join("a.bin")), "o mesmo arquivo nunca conta como cópia");
        let _ = std::fs::remove_dir_all(d);
    }
}
