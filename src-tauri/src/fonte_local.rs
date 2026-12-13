//! Fonte › origens locais (estilo FontBase): fontes do sistema, pastas que o usuário adiciona e a biblioteca
//! baixada do Google Fonts, num índice único de "faces" (um arquivo pode ter várias, nas coleções .ttc).
//!
//! Cada face é lida com `ttf-parser` (só leitura): nomes, peso, itálico, largura, eixos variáveis, número de
//! glifos, recursos OpenType (GSUB/GPOS) e metadados de licença. O índice fica no SQLite com caminho, tamanho e
//! data de modificação, então só arquivos novos ou alterados são relidos.
//!
//! Segurança: a interface nunca manda caminho para ler fonte; pede pelo `id` de uma face já indexada.
//! Pastas novas passam por `files::scoped()`. Ativar copia para ~/Library/Fonts sem sobrescrever; desativar
//! leva para a Lixeira só o que o Excalibur copiou.
use crate::db::with;
use crate::state::now_secs;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS font_faces(id TEXT PRIMARY KEY, path TEXT NOT NULL, idx INTEGER NOT NULL, source TEXT NOT NULL, size INTEGER NOT NULL,
  mtime INTEGER NOT NULL, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS font_faces_path ON font_faces(path);
CREATE TABLE IF NOT EXISTS font_folders(path TEXT PRIMARY KEY, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS font_active(src TEXT PRIMARY KEY, dest TEXT NOT NULL, ts INTEGER NOT NULL);
";

const EXTS: &[&str] = &["ttf", "otf", "ttc", "otc"];
const MAX_FILE: u64 = 80 * 1024 * 1024;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Axis {
    pub tag: String,
    pub name: String,
    pub min: f32,
    pub def: f32,
    pub max: f32,
}

/// Uma face indexada (o que a interface recebe).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct FaceInfo {
    pub id: String,
    /// "sistema", "pasta" ou "biblioteca"
    pub source: String,
    /// pasta de origem (para "pasta"); vazio nas outras
    pub folder: String,
    pub file: String,
    pub family: String,
    pub style: String,
    pub full_name: String,
    pub postscript: String,
    pub weight: u16,
    pub italic: bool,
    /// 1 (ultracondensada) a 9 (ultraexpandida); 5 = normal
    pub width: u16,
    pub monospace: bool,
    pub axes: Vec<Axis>,
    pub glyphs: u16,
    pub version: String,
    pub designer: String,
    pub manufacturer: String,
    pub copyright: String,
    pub license: String,
    pub license_url: String,
    pub vendor_url: String,
    pub designer_url: String,
    pub description: String,
    pub sample: String,
    /// copiada para ~/Library/Fonts pelo Excalibur (ativa)
    #[serde(default)]
    pub active: bool,
}

/// Bytes MacRoman (plataforma Macintosh, codificação 0) → texto. Várias fontes do macOS só trazem o nome da
/// família assim (ex.: Helvetica.ttc), e o ttf-parser só decodifica nomes Unicode.
pub fn mac_roman(b: &[u8]) -> String {
    const HI: &str = "ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u{a0}ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\u{f8ff}ÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ";
    let hi: Vec<char> = HI.chars().collect();
    b.iter().map(|&c| if c < 0x80 { c as char } else { hi.get((c - 0x80) as usize).copied().unwrap_or('?') }).collect()
}

fn name_of(face: &ttf_parser::Face, id: u16) -> String {
    let mut fallback = String::new();
    for n in face.names() {
        if n.name_id != id {
            continue;
        }
        let text = n.to_string().or_else(|| (n.platform_id == ttf_parser::PlatformId::Macintosh && n.encoding_id == 0).then(|| mac_roman(n.name)));
        if let Some(s) = text {
            if n.language() == ttf_parser::Language::English_UnitedStates || (n.platform_id == ttf_parser::PlatformId::Macintosh && n.language_id == 0) {
                return s.trim().to_string();
            }
            if fallback.is_empty() {
                fallback = s.trim().to_string();
            }
        }
    }
    fallback
}

/// Lê as faces de um arquivo (várias numa coleção). `id` = hash estável de caminho + índice.
pub fn parse_faces(data: &[u8], path: &str, source: &str, folder: &str) -> Vec<FaceInfo> {
    let n = ttf_parser::fonts_in_collection(data).unwrap_or(1).min(64);
    let file = Path::new(path).file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();
    (0..n)
        .filter_map(|i| {
            let f = ttf_parser::Face::parse(data, i).ok()?;
            let pick = |a: u16, b: u16| {
                let v = name_of(&f, a);
                if v.is_empty() {
                    name_of(&f, b)
                } else {
                    v
                }
            };
            let family = pick(ttf_parser::name_id::TYPOGRAPHIC_FAMILY, ttf_parser::name_id::FAMILY);
            if family.is_empty() || family.starts_with('.') {
                return None; // fontes internas do macOS (".SF NS…") não aparecem
            }
            let axes = f
                .variation_axes()
                .into_iter()
                .filter(|a| !a.hidden)
                .map(|a| {
                    let tag = String::from_utf8_lossy(&a.tag.to_bytes()).to_string();
                    let nm = name_of(&f, a.name_id);
                    Axis { name: if nm.is_empty() { tag.clone() } else { nm }, tag, min: a.min_value, def: a.def_value, max: a.max_value }
                })
                .collect();
            Some(FaceInfo {
                id: face_id(path, i),
                source: source.into(),
                folder: folder.into(),
                file: file.clone(),
                style: pick(ttf_parser::name_id::TYPOGRAPHIC_SUBFAMILY, ttf_parser::name_id::SUBFAMILY),
                full_name: name_of(&f, ttf_parser::name_id::FULL_NAME),
                postscript: name_of(&f, ttf_parser::name_id::POST_SCRIPT_NAME),
                weight: f.weight().to_number(),
                italic: f.is_italic() || f.is_oblique(),
                width: f.width().to_number(),
                monospace: f.is_monospaced(),
                axes,
                glyphs: f.number_of_glyphs(),
                version: name_of(&f, ttf_parser::name_id::VERSION),
                designer: name_of(&f, ttf_parser::name_id::DESIGNER),
                manufacturer: name_of(&f, ttf_parser::name_id::MANUFACTURER),
                copyright: name_of(&f, ttf_parser::name_id::COPYRIGHT_NOTICE),
                license: name_of(&f, ttf_parser::name_id::LICENSE).chars().take(4000).collect(),
                license_url: name_of(&f, ttf_parser::name_id::LICENSE_URL),
                vendor_url: name_of(&f, ttf_parser::name_id::VENDOR_URL),
                designer_url: name_of(&f, ttf_parser::name_id::DESIGNER_URL),
                description: name_of(&f, ttf_parser::name_id::DESCRIPTION).chars().take(2000).collect(),
                sample: name_of(&f, ttf_parser::name_id::SAMPLE_TEXT),
                family,
                active: false,
            })
        })
        .collect()
}

fn face_id(path: &str, idx: u32) -> String {
    // FNV-1a 64: estável entre execuções (o DefaultHasher não é)
    let mut h: u64 = 0xcbf29ce484222325;
    for b in path.as_bytes().iter().chain(idx.to_le_bytes().iter()) {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

/// Caracteres (Unicode) que a face desenha, em ordem, sem controles; no máximo `max`.
pub fn glyph_chars(data: &[u8], idx: u32, max: usize) -> Vec<u32> {
    let Ok(f) = ttf_parser::Face::parse(data, idx) else { return vec![] };
    let mut set = std::collections::BTreeSet::new();
    if let Some(cmap) = f.tables().cmap {
        for st in cmap.subtables {
            if !st.is_unicode() {
                continue;
            }
            st.codepoints(|c| {
                if c >= 0x20 && !(0x7f..0xa0).contains(&c) && !(0xd800..0xe000).contains(&c) && st.glyph_index(c).is_some_and(|g| g.0 != 0) {
                    set.insert(c);
                }
            });
        }
    }
    set.into_iter().take(max).collect()
}

/// Recursos OpenType (GSUB e GPOS) da face, sem repetir, em ordem alfabética.
pub fn features(data: &[u8], idx: u32) -> Vec<String> {
    let Ok(f) = ttf_parser::Face::parse(data, idx) else { return vec![] };
    let mut out = std::collections::BTreeSet::new();
    for t in [f.tables().gsub, f.tables().gpos].into_iter().flatten() {
        for feat in t.features {
            let tag = String::from_utf8_lossy(&feat.tag.to_bytes()).trim().to_string();
            if tag.chars().all(|c| c.is_ascii_alphanumeric()) {
                out.insert(tag);
            }
        }
    }
    out.into_iter().collect()
}

// ---------------------------------------------------------------- pastas e varredura

fn home() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default()
}

fn system_dirs() -> Vec<PathBuf> {
    vec![PathBuf::from("/System/Library/Fonts"), PathBuf::from("/Library/Fonts"), home().join("Library/Fonts")]
}

fn library_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::contas::dados(app)?.join("fonts"))
}

fn font_files(dir: &Path) -> Vec<PathBuf> {
    walkdir::WalkDir::new(dir)
        .max_depth(6)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .map(|e| e.into_path())
        .filter(|p| p.extension().map(|x| EXTS.contains(&x.to_string_lossy().to_ascii_lowercase().as_str())).unwrap_or(false))
        .collect()
}

fn mtime(m: &std::fs::Metadata) -> i64 {
    m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// Relê o que mudou e remove do índice o que sumiu. Devolve todas as faces.
fn scan(app: &AppHandle) -> Result<Vec<FaceInfo>, String> {
    let folders: Vec<String> = with(app, |c| {
        let mut s = c.prepare("SELECT path FROM font_folders ORDER BY path")?;
        let r = s.query_map([], |r| r.get(0))?;
        r.collect()
    })?;
    let lib = library_dir(app)?;
    let mut sources: Vec<(PathBuf, &str, String)> = system_dirs().into_iter().map(|d| (d, "sistema", String::new())).collect();
    sources.push((lib, "biblioteca", String::new()));
    for f in folders.iter().filter(|f| crate::files::scoped(f).is_ok()) {
        sources.push((PathBuf::from(f), "pasta", f.clone()));
    }
    let mut seen = HashSet::new();
    for (dir, source, folder) in &sources {
        for p in font_files(dir) {
            let ps = p.to_string_lossy().into_owned();
            if !seen.insert(ps.clone()) {
                continue; // a mesma pasta pode estar em duas origens
            }
            let Ok(m) = std::fs::metadata(&p) else { continue };
            if m.len() > MAX_FILE {
                continue;
            }
            let (size, mt) = (m.len() as i64, mtime(&m));
            let fresh: Option<i64> = with(app, |c| c.query_row("SELECT COUNT(*) FROM font_faces WHERE path=?1 AND size=?2 AND mtime=?3 AND source=?4", params![ps, size, mt, source], |r| r.get(0)).optional())?;
            if fresh.unwrap_or(0) > 0 {
                continue;
            }
            let faces = std::fs::read(&p).map(|d| parse_faces(&d, &ps, source, folder)).unwrap_or_default();
            with(app, |c| {
                c.execute("DELETE FROM font_faces WHERE path=?1", [&ps])?;
                for f in &faces {
                    let j = serde_json::to_string(f).unwrap_or_default();
                    let idx: i64 = c.query_row("SELECT COUNT(*) FROM font_faces WHERE path=?1", [&ps], |r| r.get(0))?;
                    c.execute("INSERT OR REPLACE INTO font_faces(id,path,idx,source,size,mtime,json) VALUES(?1,?2,?3,?4,?5,?6,?7)", params![f.id, ps, idx, source, size, mt, j])?;
                }
                Ok(())
            })?;
        }
    }
    // remove o que sumiu
    let all: Vec<(String, String)> = with(app, |c| {
        let mut s = c.prepare("SELECT id,path FROM font_faces")?;
        let r = s.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        r.collect()
    })?;
    for (id, p) in all {
        if !seen.contains(&p) {
            with(app, |c| c.execute("DELETE FROM font_faces WHERE id=?1", [&id]).map(|_| ()))?;
        }
    }
    read_index(app)
}

fn read_index(app: &AppHandle) -> Result<Vec<FaceInfo>, String> {
    let active: HashSet<String> = with(app, |c| {
        let mut s = c.prepare("SELECT src FROM font_active")?;
        let r = s.query_map([], |r| r.get(0))?;
        r.collect()
    })?;
    with(app, |c| {
        let mut s = c.prepare("SELECT path,json FROM font_faces")?;
        let r = s.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        let mut v: Vec<FaceInfo> = r
            .filter_map(Result::ok)
            .filter_map(|(p, j)| serde_json::from_str::<FaceInfo>(&j).ok().map(|mut f| {
                f.active = active.contains(&p);
                f
            }))
            .collect();
        v.sort_by(|a, b| a.family.to_lowercase().cmp(&b.family.to_lowercase()).then(a.weight.cmp(&b.weight)).then(a.italic.cmp(&b.italic)));
        Ok(v)
    })
}

fn face_path(app: &AppHandle, id: &str) -> Result<(PathBuf, u32), String> {
    let row: Option<(String, i64)> = with(app, |c| c.query_row("SELECT path,idx FROM font_faces WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?))).optional())?;
    let (p, i) = row.ok_or("Fonte não encontrada no índice; atualize a lista.")?;
    let p = PathBuf::from(p);
    // o índice pode citar uma pasta que deixou de estar compartilhada: só o sistema e a biblioteca dispensam a regra
    if !system_dirs().iter().any(|d| p.starts_with(d)) && !p.starts_with(library_dir(app)?) {
        crate::files::scoped(&p.to_string_lossy())?;
    }
    Ok((p, i as u32))
}

fn read_face(app: &AppHandle, id: &str) -> Result<(Vec<u8>, u32), String> {
    let (p, i) = face_path(app, id)?;
    let m = std::fs::metadata(&p).map_err(|_| "O arquivo da fonte não existe mais.".to_string())?;
    if m.len() > MAX_FILE {
        return Err("Arquivo de fonte grande demais.".into());
    }
    Ok((std::fs::read(&p).map_err(es)?, i))
}

// ---------------------------------------------------------------- comandos

/// Todas as faces (sistema, pastas e biblioteca). `refresh` relê o disco (rápido depois da primeira vez).
#[tauri::command]
pub async fn font_faces(app: AppHandle, refresh: bool) -> Result<Vec<FaceInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || if refresh { scan(&app) } else { read_index(&app).and_then(|v| if v.is_empty() { scan(&app) } else { Ok(v) }) })
        .await
        .map_err(es)?
}

/// Bytes de uma face indexada (para FontFace). Coleções .ttc vêm inteiras; a interface usa o nome PostScript.
#[tauri::command]
pub fn font_face_bytes(app: AppHandle, id: String) -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(read_face(&app, &id)?.0))
}

#[derive(Serialize)]
pub struct FaceDetail {
    pub chars: Vec<u32>,
    pub features: Vec<String>,
}

/// Glifos (caracteres) e recursos OpenType de uma face.
#[tauri::command]
pub async fn font_face_detail(app: AppHandle, id: String) -> Result<FaceDetail, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (d, i) = read_face(&app, &id)?;
        Ok(FaceDetail { chars: glyph_chars(&d, i, 20_000), features: features(&d, i) })
    })
    .await
    .map_err(es)?
}

#[tauri::command]
pub fn font_folders(app: AppHandle) -> Result<Vec<String>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT path FROM font_folders ORDER BY path")?;
        let r = s.query_map([], |r| r.get(0))?;
        r.collect()
    })
}

/// Acrescenta uma pasta de fontes (dentro da pasta pessoal) e relê.
#[tauri::command]
pub async fn font_folder_add(app: AppHandle, path: String) -> Result<Vec<FaceInfo>, String> {
    let p = crate::files::scoped(&path)?;
    if !p.is_dir() {
        return Err("Escolha uma pasta.".into());
    }
    let ps = p.to_string_lossy().into_owned();
    with(&app, |c| c.execute("INSERT OR IGNORE INTO font_folders(path,ts) VALUES(?1,?2)", params![ps, now_secs() as i64]).map(|_| ()))?;
    tauri::async_runtime::spawn_blocking(move || scan(&app)).await.map_err(es)?
}

/// Tira a pasta da lista (os arquivos ficam onde estão). Fontes ativas dela são desativadas antes.
#[tauri::command]
pub fn font_folder_remove(app: AppHandle, path: String) -> Result<(), String> {
    let actives: Vec<String> = with(&app, |c| {
        let mut s = c.prepare("SELECT src FROM font_active WHERE substr(src,1,length(?1))=?1")?;
        let r = s.query_map([format!("{path}/")], |r| r.get(0))?;
        r.collect()
    })?;
    for src in actives {
        deactivate_src(&app, &src)?;
    }
    with(&app, |c| {
        c.execute("DELETE FROM font_folders WHERE path=?1", [&path])?;
        c.execute("DELETE FROM font_faces WHERE source='pasta' AND substr(path,1,length(?1))=?1", [format!("{path}/")]).map(|_| ())
    })
}

/// Destino em `sys` para `src`: o mesmo nome; nunca sobrescreve (None se já existe).
pub fn activation_dest(src: &Path, sys: &Path) -> Option<PathBuf> {
    let d = sys.join(src.file_name()?);
    (!d.exists()).then_some(d)
}

#[derive(Serialize, Debug, Default)]
pub struct Activation {
    pub activated: usize,
    pub skipped: Vec<String>,
}

/// Ativa (copia para ~/Library/Fonts) os arquivos das faces pedidas. Fontes do sistema já estão ativas.
#[tauri::command]
pub fn font_activate(app: AppHandle, ids: Vec<String>) -> Result<Activation, String> {
    let sys = home().join("Library/Fonts");
    std::fs::create_dir_all(&sys).map_err(es)?;
    let mut rep = Activation::default();
    let mut done = HashSet::new();
    for id in ids.iter().take(2000) {
        let (src, _) = face_path(&app, id)?;
        if !done.insert(src.clone()) {
            continue;
        }
        let source: String = with(&app, |c| c.query_row("SELECT source FROM font_faces WHERE id=?1", [id], |r| r.get(0)))?;
        if source == "sistema" {
            continue;
        }
        let ss = src.to_string_lossy().into_owned();
        let already: Option<String> = with(&app, |c| c.query_row("SELECT dest FROM font_active WHERE src=?1", [&ss], |r| r.get(0)).optional())?;
        if already.is_some() {
            continue;
        }
        match activation_dest(&src, &sys) {
            Some(dest) => {
                std::fs::copy(&src, &dest).map_err(es)?;
                with(&app, |c| c.execute("INSERT OR REPLACE INTO font_active(src,dest,ts) VALUES(?1,?2,?3)", params![ss, dest.to_string_lossy(), now_secs() as i64]).map(|_| ()))?;
                rep.activated += 1;
            }
            None => rep.skipped.push(src.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default()),
        }
    }
    Ok(rep)
}

fn deactivate_src(app: &AppHandle, src: &str) -> Result<bool, String> {
    let dest: Option<String> = with(app, |c| c.query_row("SELECT dest FROM font_active WHERE src=?1", [src], |r| r.get(0)).optional())?;
    let Some(dest) = dest else { return Ok(false) };
    let d = PathBuf::from(&dest);
    let sys = home().join("Library/Fonts");
    // só o que o Excalibur copiou, e só dentro de ~/Library/Fonts
    if d.parent() == Some(sys.as_path()) && d.exists() {
        crate::files::trash_scoped(&d)?;
    }
    with(app, |c| c.execute("DELETE FROM font_active WHERE src=?1", [src]).map(|_| ()))?;
    Ok(true)
}

/// Desativa tudo o que foi ativado a partir de `dir` (usado ao tirar uma família da biblioteca).
pub fn deactivate_under(app: &AppHandle, dir: &Path) -> Result<(), String> {
    let prefix = format!("{}/", dir.to_string_lossy());
    let srcs: Vec<String> = with(app, |c| {
        let mut s = c.prepare("SELECT src FROM font_active WHERE substr(src,1,length(?1))=?1")?;
        let r = s.query_map([&prefix], |r| r.get(0))?;
        r.collect()
    })?;
    for s in srcs {
        deactivate_src(app, &s)?;
    }
    Ok(())
}

/// Desativa: o arquivo copiado vai para a Lixeira.
#[tauri::command]
pub fn font_deactivate(app: AppHandle, ids: Vec<String>) -> Result<usize, String> {
    let mut n = 0;
    let mut done = HashSet::new();
    for id in ids.iter().take(2000) {
        let (src, _) = face_path(&app, id)?;
        let ss = src.to_string_lossy().into_owned();
        if done.insert(ss.clone()) && deactivate_src(&app, &ss)? {
            n += 1;
        }
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn system_font() -> Option<Vec<u8>> {
        ["/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Geneva.ttf", "/Library/Fonts/Arial Unicode.ttf"].iter().find_map(|p| std::fs::read(p).ok())
    }

    #[test]
    fn le_nomes_glifos_e_recursos() {
        let Some(d) = system_font() else { return }; // fora do macOS: sem fonte de referência
        let faces = parse_faces(&d, "/x/Arial.ttf", "sistema", "");
        assert_eq!(faces.len(), 1);
        let f = &faces[0];
        assert!(!f.family.is_empty() && f.glyphs > 100 && (100..=900).contains(&f.weight), "{f:?}");
        assert_eq!(f.id, face_id("/x/Arial.ttf", 0));
        assert_ne!(f.id, face_id("/x/Arial.ttf", 1));
        let chars = glyph_chars(&d, 0, 50_000);
        assert!(chars.contains(&('A' as u32)) && chars.contains(&('ç' as u32)) && !chars.contains(&0x0a));
        assert!(chars.windows(2).all(|w| w[0] < w[1]));
        let _ = features(&d, 0); // não quebra mesmo sem GSUB
    }

    #[test]
    fn mac_roman_decodifica() {
        assert_eq!(mac_roman(b"Caf\x8e \xa5"), "Café •");
    }

    #[test]
    fn colecao_ttc_tem_varias_faces() {
        let Ok(d) = std::fs::read("/System/Library/Fonts/Helvetica.ttc") else { return };
        let faces = parse_faces(&d, "/System/Library/Fonts/Helvetica.ttc", "sistema", "");
        assert!(faces.len() > 1);
        let ids: HashSet<_> = faces.iter().map(|f| f.id.clone()).collect();
        assert_eq!(ids.len(), faces.len(), "ids únicos por face");
        assert!(faces.iter().any(|f| f.weight >= 700));
    }

    #[test]
    fn lixo_nao_vira_fonte_e_ativar_nao_sobrescreve() {
        assert!(parse_faces(b"isto nao e uma fonte", "/x/a.ttf", "pasta", "/x").is_empty());
        assert!(glyph_chars(b"nada", 0, 10).is_empty());
        let base = std::env::temp_dir().join(format!("exc-fl-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();
        let src = base.join("A.ttf");
        std::fs::write(&src, b"x").unwrap();
        let sys = base.join("sys");
        std::fs::create_dir_all(&sys).unwrap();
        assert_eq!(activation_dest(&src, &sys), Some(sys.join("A.ttf")));
        std::fs::write(sys.join("A.ttf"), b"do usuario").unwrap();
        assert_eq!(activation_dest(&src, &sys), None);
        let _ = std::fs::remove_dir_all(&base);
    }
}
