//! Fonte: gerenciador de tipografia com o acervo do Google Fonts (decisão #38).
//!
//! - Catálogo: baixado **só quando o usuário clica em "Atualizar catálogo"**: com a chave da Developer API no Cofre
//!   (`google_fonts_key`) usa a API oficial; sem chave, a lista pública que o próprio fonts.google.com usa.
//!   Fica em cache no SQLite.
//! - Arquivos: "Baixar" copia os TTF/OTF e a licença do repositório público `google/fonts` (GitHub) para a pasta
//!   de dados do app. A interface recebe os bytes por comando e registra com a API FontFace — nenhuma fonte
//!   remota é carregada na tela e a CSP continua sem rede.
//! - Instalar no sistema (macOS: ~/Library/Fonts) só com confirmação na interface, nunca sobrescreve, e remover
//!   apaga apenas os arquivos que o Excalibur instalou (para a Lixeira).
use crate::db::with;
use crate::state::{now_secs, AppState};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS font_catalog(id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL, source TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS font_lib(family TEXT PRIMARY KEY, slug TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', license TEXT NOT NULL DEFAULT '',
  files TEXT NOT NULL, installed TEXT NOT NULL DEFAULT '[]', ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS font_fav(family TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS font_collections(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, families TEXT NOT NULL DEFAULT '[]');
";

const MAX_FILE: usize = 15 * 1024 * 1024;
const MAX_FAMILY: usize = 60 * 1024 * 1024;
const MAX_CATALOG: usize = 25 * 1024 * 1024;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

// ---------------------------------------------------------------- catálogo

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct CatFamily {
    pub family: String,
    /// em pt-BR: Sem serifa, Serifada, Decorativa, Manuscrita, Monoespaçada
    pub category: String,
    /// "400", "700i"…
    pub styles: Vec<String>,
    pub subsets: Vec<String>,
    /// posição de popularidade (1 = mais usada; 0 = sem dado)
    pub popularity: i64,
}

pub fn category_pt(c: &str) -> String {
    match c.to_ascii_lowercase().replace(['-', '_'], " ").as_str() {
        "sans serif" => "Sem serifa",
        "serif" => "Serifada",
        "display" => "Decorativa",
        "handwriting" => "Manuscrita",
        "monospace" => "Monoespaçada",
        _ => "Outra",
    }
    .into()
}

/// Lista pública do fonts.google.com (`/metadata/fonts`): JSON com prefixo anti-XSSI opcional.
pub fn parse_metadata(body: &str) -> Result<Vec<CatFamily>, String> {
    let t = body.trim_start_matches(")]}'").trim_start();
    let v: Value = serde_json::from_str(t).map_err(|_| "Catálogo em formato inesperado.".to_string())?;
    let list = v.get("familyMetadataList").and_then(Value::as_array).ok_or("Catálogo sem a lista de famílias.")?;
    let mut out: Vec<CatFamily> = list
        .iter()
        .filter_map(|f| {
            let family = f.get("family")?.as_str()?.trim().to_string();
            if family.is_empty() {
                return None;
            }
            let mut styles: Vec<String> = f.get("fonts").and_then(Value::as_object).map(|o| o.keys().cloned().collect()).unwrap_or_default();
            styles.sort_by_key(|s| (s.ends_with('i'), s.trim_end_matches('i').parse::<u32>().unwrap_or(400)));
            let subsets = f.get("subsets").and_then(Value::as_array).map(|a| a.iter().filter_map(|s| s.as_str()).filter(|s| *s != "menu").map(String::from).collect()).unwrap_or_default();
            Some(CatFamily { category: category_pt(f.get("category").and_then(Value::as_str).unwrap_or("")), family, styles, subsets, popularity: f.get("popularity").and_then(Value::as_i64).unwrap_or(0) })
        })
        .collect();
    out.sort_by_key(|a| a.family.to_lowercase());
    Ok(out)
}

/// Resposta da Developer API (`webfonts/v1/webfonts`).
pub fn parse_api(body: &str) -> Result<Vec<CatFamily>, String> {
    let v: Value = serde_json::from_str(body).map_err(|_| "Resposta da API em formato inesperado.".to_string())?;
    if let Some(e) = v.get("error") {
        return Err(format!("A API do Google Fonts recusou: {}", e.get("message").and_then(Value::as_str).unwrap_or("erro")));
    }
    let list = v.get("items").and_then(Value::as_array).ok_or("Resposta da API sem a lista de famílias.")?;
    let mut out: Vec<CatFamily> = list
        .iter()
        .enumerate()
        .filter_map(|(i, f)| {
            let family = f.get("family")?.as_str()?.to_string();
            let styles = f
                .get("variants")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(Value::as_str)
                        .map(|s| match s {
                            "regular" => "400".to_string(),
                            "italic" => "400i".to_string(),
                            s => s.replace("italic", "i"),
                        })
                        .collect()
                })
                .unwrap_or_default();
            let subsets = f.get("subsets").and_then(Value::as_array).map(|a| a.iter().filter_map(|s| s.as_str().map(String::from)).collect()).unwrap_or_default();
            Some(CatFamily { category: category_pt(f.get("category").and_then(Value::as_str).unwrap_or("")), family, styles, subsets, popularity: i as i64 + 1 })
        })
        .collect();
    out.sort_by_key(|a| a.family.to_lowercase());
    Ok(out)
}

// ---------------------------------------------------------------- arquivos da família (google/fonts)

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct FontFile {
    pub file: String,
    /// "normal" ou "italic"
    pub style: String,
    pub weight: u32,
    /// faixa de peso das fontes variáveis (eixo wght); igual a `weight` nas estáticas
    pub wmin: u32,
    pub wmax: u32,
}

/// Nome da pasta no repositório google/fonts: minúsculas, só letras e números ("Open Sans" → "opensans").
pub fn slug(family: &str) -> String {
    family.chars().filter(char::is_ascii_alphanumeric).map(|c| c.to_ascii_lowercase()).collect()
}

fn safe_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    !name.is_empty() && name.len() < 160 && !name.contains(['/', '\\', '\0']) && !name.starts_with('.') && (lower.ends_with(".ttf") || lower.ends_with(".otf"))
}

/// METADATA.pb (protobuf em texto) → licença e arquivos com estilo, peso e faixa do eixo wght.
pub fn parse_pb(pb: &str) -> (String, Vec<FontFile>) {
    let unq = |s: &str| s.trim().trim_matches('"').to_string();
    let mut license = String::new();
    let mut files = Vec::new();
    let (mut wmin, mut wmax) = (0u32, 0u32);
    let mut cur: Option<FontFile> = None;
    let mut depth = 0;
    let mut in_axis_wght = false;
    let (mut amin, mut amax) = (0f64, 0f64);
    for line in pb.lines() {
        let l = line.trim();
        if l.ends_with('{') {
            depth += 1;
            if depth == 1 && l.starts_with("fonts") {
                cur = Some(FontFile { file: String::new(), style: "normal".into(), weight: 400, wmin: 0, wmax: 0 });
            }
            if depth == 1 && l.starts_with("axes") {
                in_axis_wght = false;
                amin = 0.0;
                amax = 0.0;
            }
            continue;
        }
        if l == "}" {
            if depth == 1 {
                if let Some(f) = cur.take() {
                    if safe_file(&f.file) {
                        files.push(f);
                    }
                } else if in_axis_wght {
                    wmin = amin as u32;
                    wmax = amax as u32;
                    in_axis_wght = false;
                }
            }
            depth -= 1;
            continue;
        }
        let Some((k, v)) = l.split_once(':') else { continue };
        let k = k.trim();
        match (depth, k) {
            (0, "license") => license = unq(v),
            (1, "filename") => {
                if let Some(f) = cur.as_mut() {
                    f.file = unq(v);
                }
            }
            (1, "style") => {
                if let Some(f) = cur.as_mut() {
                    f.style = if unq(v) == "italic" { "italic".into() } else { "normal".into() };
                }
            }
            (1, "weight") => {
                if let Some(f) = cur.as_mut() {
                    f.weight = v.trim().parse().unwrap_or(400);
                }
            }
            (1, "tag") if cur.is_none() => in_axis_wght = unq(v) == "wght",
            (1, "min_value") if cur.is_none() => amin = v.trim().parse().unwrap_or(0.0),
            (1, "max_value") if cur.is_none() => amax = v.trim().parse().unwrap_or(0.0),
            _ => {}
        }
    }
    for f in &mut files {
        let variable = f.file.contains('[') && f.file.contains("wght") && wmax > 0;
        (f.wmin, f.wmax) = if variable { (wmin, wmax) } else { (f.weight, f.weight) };
    }
    (license, files)
}

// ---------------------------------------------------------------- rede

fn client(state: &AppState) -> Result<reqwest::Client, String> {
    let mut cb = reqwest::Client::builder().timeout(Duration::from_secs(60)).redirect(reqwest::redirect::Policy::limited(3)).user_agent("Excalibur-Fonte");
    if state.tor_on.load(Ordering::Relaxed) {
        cb = cb.proxy(reqwest::Proxy::all(crate::tor::SOCKS_REMOTE_DNS).map_err(es)?);
    }
    cb.build().map_err(es)
}

/// GET com limite de tamanho. `Ok(None)` para 404.
async fn fetch(c: &reqwest::Client, url: &str, max: usize) -> Result<Option<Vec<u8>>, String> {
    let mut r = c.get(url).send().await.map_err(|_| "Sem conexão com o servidor de fontes.".to_string())?;
    if r.status().as_u16() == 404 {
        return Ok(None);
    }
    if !r.status().is_success() {
        return Err(format!("O servidor de fontes respondeu {}.", r.status().as_u16()));
    }
    let mut out = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(es)? {
        out.extend_from_slice(&chunk);
        if out.len() > max {
            return Err("Arquivo grande demais.".into());
        }
    }
    Ok(Some(out))
}

// ---------------------------------------------------------------- pastas

fn fonts_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(es)?.join("fonts");
    std::fs::create_dir_all(&d).map_err(es)?;
    Ok(d)
}

fn system_fonts_dir() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME").map(PathBuf::from).ok_or("Pasta pessoal desconhecida.")?;
    let d = home.join("Library").join("Fonts");
    std::fs::create_dir_all(&d).map_err(es)?;
    Ok(d)
}

// ---------------------------------------------------------------- tipos da interface

#[derive(Serialize)]
pub struct Catalog {
    pub source: String,
    pub ts: i64,
    pub families: Vec<CatFamily>,
}

#[derive(Serialize, Clone)]
pub struct LibFamily {
    pub family: String,
    pub slug: String,
    pub category: String,
    pub license: String,
    pub files: Vec<FontFile>,
    /// arquivos copiados para ~/Library/Fonts pelo Excalibur
    pub installed: Vec<String>,
    pub ts: i64,
}

#[derive(Serialize, Deserialize)]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub families: Vec<String>,
}

fn read_lib(c: &rusqlite::Connection, family: Option<&str>) -> rusqlite::Result<Vec<LibFamily>> {
    let sql = "SELECT family,slug,category,license,files,installed,ts FROM font_lib WHERE (?1 IS NULL OR family=?1) ORDER BY family COLLATE NOCASE";
    let mut s = c.prepare(sql)?;
    let r = s.query_map([family], |r| {
        Ok(LibFamily {
            family: r.get(0)?,
            slug: r.get(1)?,
            category: r.get(2)?,
            license: r.get(3)?,
            files: serde_json::from_str(&r.get::<_, String>(4)?).unwrap_or_default(),
            installed: serde_json::from_str(&r.get::<_, String>(5)?).unwrap_or_default(),
            ts: r.get(6)?,
        })
    })?;
    r.collect()
}

fn lib_one(app: &AppHandle, family: &str) -> Result<LibFamily, String> {
    with(app, |c| read_lib(c, Some(family)))?.into_iter().next().ok_or_else(|| format!("“{family}” não está na biblioteca."))
}

// ---------------------------------------------------------------- comandos

#[tauri::command]
pub fn font_catalog(app: AppHandle) -> Result<Catalog, String> {
    let row: Option<(String, String, i64)> = with(&app, |c| c.query_row("SELECT json,source,ts FROM font_catalog WHERE id=1", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional())?;
    Ok(match row {
        Some((j, source, ts)) => Catalog { source, ts, families: serde_json::from_str(&j).unwrap_or_default() },
        None => Catalog { source: String::new(), ts: 0, families: Vec::new() },
    })
}

/// Baixa o catálogo (clique do usuário). Com a chave no Cofre desbloqueado usa a API oficial.
#[tauri::command]
pub async fn font_catalog_refresh(app: AppHandle, state: State<'_, AppState>) -> Result<Catalog, String> {
    let key = crate::vault::get_secret(&state, "google_fonts_key").ok().flatten().filter(|k| !k.trim().is_empty());
    let c = client(&state)?;
    let (families, source) = if let Some(k) = key {
        let mut u = reqwest::Url::parse("https://www.googleapis.com/webfonts/v1/webfonts").map_err(es)?;
        u.query_pairs_mut().append_pair("key", k.trim()).append_pair("sort", "popularity");
        let body = fetch(&c, u.as_str(), MAX_CATALOG).await?.ok_or("API do Google Fonts não encontrada.")?;
        (parse_api(&String::from_utf8_lossy(&body))?, "Google Fonts Developer API (sua chave)")
    } else {
        let body = fetch(&c, "https://fonts.google.com/metadata/fonts", MAX_CATALOG).await?.ok_or("Catálogo do Google Fonts não encontrado.")?;
        (parse_metadata(&String::from_utf8_lossy(&body))?, "lista pública do fonts.google.com")
    };
    if families.is_empty() {
        return Err("O catálogo veio vazio.".into());
    }
    let json = serde_json::to_string(&families).map_err(es)?;
    let ts = now_secs() as i64;
    with(&app, |db| db.execute("INSERT OR REPLACE INTO font_catalog(id,json,source,ts) VALUES(1,?1,?2,?3)", params![json, source, ts]).map(|_| ()))?;
    Ok(Catalog { source: source.into(), ts, families })
}

#[tauri::command]
pub fn font_library(app: AppHandle) -> Result<Vec<LibFamily>, String> {
    with(&app, |c| read_lib(c, None))
}

/// Baixa uma família do repositório google/fonts para a biblioteca local.
#[tauri::command]
pub async fn font_add(app: AppHandle, state: State<'_, AppState>, family: String, category: String) -> Result<LibFamily, String> {
    let family = family.trim().to_string();
    let s = slug(&family);
    if s.is_empty() || family.len() > 100 {
        return Err("Nome de família inválido.".into());
    }
    let c = client(&state)?;
    let mut found = None;
    for lic in ["ofl", "apache", "ufl"] {
        if let Some(pb) = fetch(&c, &format!("https://raw.githubusercontent.com/google/fonts/main/{lic}/{s}/METADATA.pb"), 1024 * 1024).await? {
            found = Some((lic, String::from_utf8_lossy(&pb).to_string()));
            break;
        }
    }
    let (dir_lic, pb) = found.ok_or_else(|| format!("“{family}” não foi encontrada no repositório google/fonts."))?;
    let (mut license, files) = parse_pb(&pb);
    if files.is_empty() {
        return Err("A família não tem arquivos TTF/OTF publicados.".into());
    }
    if files.len() > 40 {
        return Err("Família com arquivos demais.".into());
    }
    if license.is_empty() {
        license = dir_lic.to_uppercase();
    }
    let dest = fonts_dir(&app)?.join(&s);
    let tmp = fonts_dir(&app)?.join(format!(".{s}.baixando"));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).map_err(es)?;
    let mut total = 0;
    let base = format!("https://raw.githubusercontent.com/google/fonts/main/{dir_lic}/{s}");
    let res: Result<(), String> = async {
        for f in &files {
            // o nome vem do METADATA: codifica colchetes e vírgulas das fontes variáveis
            let enc: String = f.file.chars().map(|ch| match ch { '[' => "%5B".into(), ']' => "%5D".into(), ',' => "%2C".into(), ' ' => "%20".into(), c => c.to_string() }).collect();
            let bytes = fetch(&c, &format!("{base}/{enc}"), MAX_FILE).await?.ok_or_else(|| format!("Arquivo {} não encontrado.", f.file))?;
            total += bytes.len();
            if total > MAX_FAMILY {
                return Err("Família grande demais.".into());
            }
            if !(bytes.starts_with(&[0, 1, 0, 0]) || bytes.starts_with(b"OTTO") || bytes.starts_with(b"true")) {
                return Err(format!("{} não é uma fonte válida.", f.file));
            }
            std::fs::write(tmp.join(&f.file), bytes).map_err(es)?;
        }
        for lf in ["OFL.txt", "LICENSE.txt", "UFL.txt"] {
            if let Some(b) = fetch(&c, &format!("{base}/{lf}"), 512 * 1024).await? {
                std::fs::write(tmp.join(lf), b).map_err(es)?;
                break;
            }
        }
        Ok(())
    }
    .await;
    if let Err(e) = res {
        let _ = std::fs::remove_dir_all(&tmp);
        return Err(e);
    }
    let _ = std::fs::remove_dir_all(&dest);
    std::fs::rename(&tmp, &dest).map_err(es)?;
    let fj = serde_json::to_string(&files).map_err(es)?;
    let ts = now_secs() as i64;
    let category = if category.trim().is_empty() { "Outra".to_string() } else { category.chars().take(40).collect() };
    with(&app, |db| {
        db.execute(
            "INSERT INTO font_lib(family,slug,category,license,files,ts) VALUES(?1,?2,?3,?4,?5,?6)
             ON CONFLICT(family) DO UPDATE SET slug=?2,category=?3,license=?4,files=?5,ts=?6",
            params![family, s, category, license, fj, ts],
        )
        .map(|_| ())
    })?;
    lib_one(&app, &family)
}

/// Bytes de um arquivo da biblioteca (a interface registra com FontFace; nada é servido por URL).
#[tauri::command]
pub fn font_file(app: AppHandle, family: String, file: String) -> Result<tauri::ipc::Response, String> {
    let f = lib_one(&app, &family)?;
    if !f.files.iter().any(|x| x.file == file) || !safe_file(&file) {
        return Err("Arquivo fora da família.".into());
    }
    let bytes = std::fs::read(fonts_dir(&app)?.join(&f.slug).join(&file)).map_err(|_| "Arquivo da fonte não encontrado; baixe a família de novo.".to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Texto da licença baixada com a família.
#[tauri::command]
pub fn font_license(app: AppHandle, family: String) -> Result<String, String> {
    let f = lib_one(&app, &family)?;
    let d = fonts_dir(&app)?.join(&f.slug);
    for lf in ["OFL.txt", "LICENSE.txt", "UFL.txt"] {
        if let Ok(t) = std::fs::read_to_string(d.join(lf)) {
            return Ok(t);
        }
    }
    Ok(String::new())
}

/// Tira da biblioteca (a pasta vai para a Lixeira). Precisa remover do sistema antes.
#[tauri::command]
pub fn font_remove(app: AppHandle, family: String) -> Result<(), String> {
    let f = lib_one(&app, &family)?;
    if !f.installed.is_empty() {
        return Err("Remova a família do sistema antes de tirá-la da biblioteca.".into());
    }
    let d = fonts_dir(&app)?.join(&f.slug);
    if d.exists() {
        crate::files::trash_scoped(&d)?;
    }
    with(&app, |c| c.execute("DELETE FROM font_lib WHERE family=?1", [&family]).map(|_| ()))
}

#[derive(Serialize, Debug, PartialEq)]
pub struct InstallReport {
    pub installed: Vec<String>,
    pub skipped: Vec<String>,
}

/// Copia para `sys` os arquivos que ainda não existem lá (nunca sobrescreve).
pub fn install_into(src: &Path, sys: &Path, files: &[FontFile]) -> Result<InstallReport, String> {
    let mut rep = InstallReport { installed: vec![], skipped: vec![] };
    for f in files {
        let to = sys.join(&f.file);
        if to.exists() {
            rep.skipped.push(f.file.clone());
            continue;
        }
        std::fs::copy(src.join(&f.file), &to).map_err(es)?;
        rep.installed.push(f.file.clone());
    }
    Ok(rep)
}

/// Instala no sistema (a interface pede confirmação antes).
#[tauri::command]
pub fn font_install(app: AppHandle, family: String) -> Result<InstallReport, String> {
    let f = lib_one(&app, &family)?;
    let rep = install_into(&fonts_dir(&app)?.join(&f.slug), &system_fonts_dir()?, &f.files)?;
    let mut all = f.installed.clone();
    all.extend(rep.installed.iter().cloned());
    all.sort();
    all.dedup();
    let j = serde_json::to_string(&all).map_err(es)?;
    with(&app, |c| c.execute("UPDATE font_lib SET installed=?2 WHERE family=?1", params![family, j]).map(|_| ()))?;
    Ok(rep)
}

/// Remove do sistema só o que o Excalibur instalou (para a Lixeira).
#[tauri::command]
pub fn font_uninstall(app: AppHandle, family: String) -> Result<usize, String> {
    let f = lib_one(&app, &family)?;
    let sys = system_fonts_dir()?;
    let mut n = 0;
    for file in &f.installed {
        if !safe_file(file) {
            continue;
        }
        let p = sys.join(file);
        if p.exists() {
            crate::files::trash_scoped(&p)?;
            n += 1;
        }
    }
    with(&app, |c| c.execute("UPDATE font_lib SET installed='[]' WHERE family=?1", [&family]).map(|_| ()))?;
    Ok(n)
}

/// CSS @font-face para as famílias (arquivos ao lado do CSS, em `fonts/`).
pub fn css_for(fams: &[LibFamily]) -> String {
    let mut out = String::from("/* Gerado pelo Fonte (Excalibur). Licenças nas pastas de cada família. */\n");
    for f in fams {
        for x in &f.files {
            let w = if x.wmin != x.wmax { format!("{} {}", x.wmin, x.wmax) } else { x.weight.to_string() };
            out.push_str(&format!(
                "@font-face {{\n  font-family: \"{}\";\n  src: url(\"fonts/{}/{}\") format(\"{}\");\n  font-weight: {w};\n  font-style: {};\n  font-display: swap;\n}}\n",
                f.family.replace('"', ""),
                f.slug,
                x.file.replace('"', ""),
                if x.file.to_ascii_lowercase().ends_with(".otf") { "opentype" } else { "truetype" },
                x.style
            ));
        }
    }
    out
}

/// Exporta `fontes.css` + os arquivos para uma pasta nova dentro de `dest` (pasta do usuário).
#[tauri::command]
pub fn font_export_css(app: AppHandle, families: Vec<String>, dest: String) -> Result<String, String> {
    if families.is_empty() {
        return Err("Escolha ao menos uma família.".into());
    }
    let base = crate::files::scoped(&dest)?;
    if !base.is_dir() {
        return Err("Pasta de destino inexistente.".into());
    }
    let lib = with(&app, |c| read_lib(c, None))?;
    let fams: Vec<LibFamily> = lib.into_iter().filter(|f| families.contains(&f.family)).collect();
    if fams.is_empty() {
        return Err("Nenhuma dessas famílias está na biblioteca.".into());
    }
    let mut out = base.join("fontes-web");
    let mut i = 2;
    while out.exists() {
        out = base.join(format!("fontes-web {i}"));
        i += 1;
    }
    let src = fonts_dir(&app)?;
    for f in &fams {
        let d = out.join("fonts").join(&f.slug);
        std::fs::create_dir_all(&d).map_err(es)?;
        for x in &f.files {
            std::fs::copy(src.join(&f.slug).join(&x.file), d.join(&x.file)).map_err(es)?;
        }
        for lf in ["OFL.txt", "LICENSE.txt", "UFL.txt"] {
            let p = src.join(&f.slug).join(lf);
            if p.exists() {
                std::fs::copy(&p, d.join(lf)).map_err(es)?;
            }
        }
    }
    std::fs::write(out.join("fontes.css"), css_for(&fams)).map_err(es)?;
    Ok(out.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn font_favs(app: AppHandle) -> Result<Vec<String>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT family FROM font_fav ORDER BY family COLLATE NOCASE")?;
        let r = s.query_map([], |r| r.get(0))?;
        r.collect()
    })
}

#[tauri::command]
pub fn font_fav(app: AppHandle, family: String, on: bool) -> Result<(), String> {
    let f: String = family.trim().chars().take(100).collect();
    if f.is_empty() {
        return Err("Família inválida.".into());
    }
    with(&app, |c| if on { c.execute("INSERT OR IGNORE INTO font_fav(family) VALUES(?1)", [&f]) } else { c.execute("DELETE FROM font_fav WHERE family=?1", [&f]) }.map(|_| ()))
}

#[tauri::command]
pub fn font_collections(app: AppHandle) -> Result<Vec<Collection>, String> {
    with(&app, |c| {
        let mut s = c.prepare("SELECT id,name,families FROM font_collections ORDER BY name COLLATE NOCASE")?;
        let r = s.query_map([], |r| Ok(Collection { id: r.get(0)?, name: r.get(1)?, families: serde_json::from_str(&r.get::<_, String>(2)?).unwrap_or_default() }))?;
        r.collect()
    })
}

#[tauri::command]
pub fn font_collection_save(app: AppHandle, collection: Collection) -> Result<i64, String> {
    let name: String = collection.name.trim().chars().filter(|c| !c.is_control()).take(60).collect();
    if name.is_empty() {
        return Err("Dê um nome à coleção.".into());
    }
    let mut fams: Vec<String> = collection.families.iter().map(|f| f.trim().chars().take(100).collect::<String>()).filter(|f| !f.is_empty()).collect();
    fams.dedup();
    let j = serde_json::to_string(&fams).map_err(es)?;
    with(&app, |c| {
        if collection.id > 0 {
            c.execute("UPDATE font_collections SET name=?2,families=?3 WHERE id=?1", params![collection.id, name, j])?;
            Ok(collection.id)
        } else {
            c.execute("INSERT INTO font_collections(name,families) VALUES(?1,?2)", params![name, j])?;
            Ok(c.last_insert_rowid())
        }
    })
    .map_err(|e| if e.contains("UNIQUE") { "Já existe uma coleção com esse nome.".into() } else { e })
}

#[tauri::command]
pub fn font_collection_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM font_collections WHERE id=?1", [id]).map(|_| ()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PB: &str = r#"name: "Roboto Flex"
designer: "Font Bureau"
license: "OFL"
category: "SANS_SERIF"
fonts {
  name: "Roboto Flex"
  style: "normal"
  weight: 400
  filename: "RobotoFlex[GRAD,XOPQ,wdth,wght].ttf"
  post_script_name: "RobotoFlex-Regular"
}
fonts {
  name: "Roboto Flex"
  style: "italic"
  weight: 400
  filename: "../evil.ttf"
}
subsets: "latin"
axes {
  tag: "GRAD"
  min_value: -200.0
  max_value: 150.0
}
axes {
  tag: "wght"
  min_value: 100.0
  max_value: 1000.0
}
"#;

    #[test]
    fn metadata_pb() {
        let (lic, files) = parse_pb(PB);
        assert_eq!(lic, "OFL");
        assert_eq!(files.len(), 1, "o nome com ../ é descartado");
        assert_eq!(files[0], FontFile { file: "RobotoFlex[GRAD,XOPQ,wdth,wght].ttf".into(), style: "normal".into(), weight: 400, wmin: 100, wmax: 1000 });
        let (_, st) = parse_pb("license: \"APACHE2\"\nfonts {\n  style: \"italic\"\n  weight: 700\n  filename: \"Arimo-BoldItalic.ttf\"\n}\n");
        assert_eq!((st[0].wmin, st[0].wmax, st[0].style.as_str()), (700, 700, "italic"));
    }

    #[test]
    fn catalogo() {
        let meta = r#")]}'
{"familyMetadataList":[{"family":"Open Sans","category":"Sans Serif","fonts":{"700i":{},"400":{},"300":{}},"subsets":["menu","latin","cyrillic"],"popularity":2},
{"family":"Lora","category":"Serif","fonts":{"400":{}},"subsets":["latin"],"popularity":30}]}"#;
        let l = parse_metadata(meta).unwrap();
        assert_eq!(l[0].family, "Lora");
        assert_eq!(l[1].styles, vec!["300", "400", "700i"]);
        assert_eq!(l[1].subsets, vec!["latin", "cyrillic"]);
        assert_eq!(l[1].category, "Sem serifa");
        let api = r#"{"items":[{"family":"Caveat","category":"handwriting","variants":["regular","700","italic"],"subsets":["latin"]}]}"#;
        let a = parse_api(api).unwrap();
        assert_eq!(a[0].styles, vec!["400", "700", "400i"]);
        assert_eq!(a[0].category, "Manuscrita");
        assert!(parse_api(r#"{"error":{"message":"API key not valid"}}"#).unwrap_err().contains("API key not valid"));
        assert_eq!(slug("Open Sans"), "opensans");
        assert_eq!(slug("M PLUS 1p"), "mplus1p");
    }

    #[test]
    fn instalar_nunca_sobrescreve_e_css() {
        let base = std::env::temp_dir().join(format!("exc-fonte-{}", std::process::id()));
        let (src, sys) = (base.join("src"), base.join("sys"));
        std::fs::create_dir_all(&src).unwrap();
        std::fs::create_dir_all(&sys).unwrap();
        let f = |n: &str| FontFile { file: n.into(), style: "normal".into(), weight: 400, wmin: 400, wmax: 400 };
        std::fs::write(src.join("A.ttf"), b"nova").unwrap();
        std::fs::write(src.join("B.ttf"), b"nova").unwrap();
        std::fs::write(sys.join("B.ttf"), b"do usuario").unwrap();
        let rep = install_into(&src, &sys, &[f("A.ttf"), f("B.ttf")]).unwrap();
        assert_eq!(rep, InstallReport { installed: vec!["A.ttf".into()], skipped: vec!["B.ttf".into()] });
        assert_eq!(std::fs::read(sys.join("B.ttf")).unwrap(), b"do usuario");
        let _ = std::fs::remove_dir_all(&base);
        let lib = LibFamily { family: "Lora".into(), slug: "lora".into(), category: String::new(), license: "OFL".into(), files: vec![FontFile { file: "Lora[wght].ttf".into(), style: "italic".into(), weight: 400, wmin: 400, wmax: 700 }], installed: vec![], ts: 0 };
        let css = css_for(&[lib]);
        assert!(css.contains("font-family: \"Lora\";") && css.contains("url(\"fonts/lora/Lora[wght].ttf\")") && css.contains("font-weight: 400 700;") && css.contains("font-style: italic;"));
        assert!(!safe_file("x.woff") && !safe_file(".hidden.ttf") && safe_file("Lora-Bold.otf"));
    }
}
