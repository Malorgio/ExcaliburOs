//! Biblioteca do Taliesin (decisão #114): pastas de Música e Filmes indexadas num SQLite local, com varredura
//! incremental (tamanho + data de modificação) numa thread própria, observador de pastas (FSEvents, só com o Taliesin
//! aberto), etiquetas lidas e gravadas com o `lofty` (MIT/Apache), capas reduzidas para o cache, listas de reprodução,
//! .m3u, estatísticas de audição, remux de MKV sob demanda e busca de capas/dados na internet **só sob clique**.
//!
//! Escopo de disco: tudo passa por `files::scoped` (pasta pessoal). Pastas fora dela (NAS, discos externos) só entram
//! quando o usuário as escolhe no seletor do sistema aberto **pelo Rust** (`tl_folder_pick`); daí `midia_scoped` aceita
//! caminhos dentro delas.

use crate::db::with;
use crate::state::{now_secs, AppState};
use rusqlite::{params, Connection, OptionalExtension, ToSql};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS tl_folder(path TEXT PRIMARY KEY, kind TEXT NOT NULL, externa INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tl_meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tl_media(id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, folder TEXT NOT NULL, kind TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0, mtime INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '', artist TEXT NOT NULL DEFAULT '', album_artist TEXT NOT NULL DEFAULT '', album TEXT NOT NULL DEFAULT '',
  year INTEGER, track INTEGER, disc INTEGER, genre TEXT NOT NULL DEFAULT '', composer TEXT NOT NULL DEFAULT '',
  dur REAL NOT NULL DEFAULT 0, director TEXT NOT NULL DEFAULT '', elenco TEXT NOT NULL DEFAULT '', synopsis TEXT NOT NULL DEFAULT '',
  rating REAL, cover TEXT NOT NULL DEFAULT '', thumb TEXT NOT NULL DEFAULT '', playable INTEGER NOT NULL DEFAULT 1,
  nota TEXT NOT NULL DEFAULT '', busca TEXT NOT NULL DEFAULT '', added INTEGER NOT NULL DEFAULT 0, edited INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS tl_media_kind ON tl_media(kind, folder);
CREATE TABLE IF NOT EXISTS tl_playlist(id INTEGER PRIMARY KEY, name TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tl_playlist_item(playlist INTEGER NOT NULL REFERENCES tl_playlist(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
  path TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', dur REAL NOT NULL DEFAULT 0, PRIMARY KEY(playlist, pos));
CREATE TABLE IF NOT EXISTS tl_play(id INTEGER PRIMARY KEY, path TEXT NOT NULL, kind TEXT NOT NULL, secs REAL NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS tl_play_ts ON tl_play(ts);
";

/// `visto` no histórico: marcado ao chegar perto do fim (ou à mão), separado de "parou no começo".
pub fn migrate(c: &Connection) -> rusqlite::Result<()> {
    if !c.prepare("SELECT 1 FROM pragma_table_info('tl_history') WHERE name='visto'")?.exists([])? {
        c.execute_batch("ALTER TABLE tl_history ADD COLUMN visto INTEGER NOT NULL DEFAULT 0;")?;
    }
    Ok(())
}

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

const VIDEO_OK: &[&str] = &["mp4", "m4v", "mov", "webm"];
const AUDIO_OK: &[&str] = &["mp3", "m4a", "aac", "wav", "flac", "aif", "aiff", "caf"];
/// Formatos que o `lofty` lê e grava.
const COM_ETIQUETA: &[&str] = &["mp3", "m4a", "aac", "wav", "flac", "aif", "aiff", "ogg", "oga", "opus", "mp4", "m4v", "mov"];
/// Pacotes de apps (bibliotecas do iMovie, Fotos, Música…) que não são pastas de mídia do usuário.
const PACOTES: &[&str] = &["imovielibrary", "fcpbundle", "photoslibrary", "photolibrary", "musiclibrary", "tvlibrary", "theater", "logicx", "band", "aplibrary", "app", "bundle", "rcproject"];

fn ext(p: &Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}
fn texto(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}
fn cache(sub: &str) -> PathBuf {
    let d = crate::contas::cache_excalibur().join("taliesin").join(sub);
    let _ = std::fs::create_dir_all(&d);
    d
}
fn hash16(s: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(s.as_bytes()).iter().take(8).map(|b| format!("{b:02x}")).collect()
}

// ---------------------------------------------------------------- funções puras

/// Minúsculas sem acento: o que a busca compara.
pub fn dobrar(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'å' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            c => c,
        })
        .collect()
}

/// "The.Matrix.1999.1080p.BluRay.x264" → ("The Matrix", Some(1999)). O ano é o último entre 1900 e 2099 que não é a
/// primeira palavra ("2001 Uma Odisseia no Espaço 1968" → 1968); marcas de qualidade e o que vem depois são cortados.
pub fn titulo_do_nome(nome: &str) -> (String, Option<i64>) {
    let limpo: String = nome.chars().map(|c| if matches!(c, '.' | '_' | '[' | ']' | '(' | ')' | '{' | '}') { ' ' } else { c }).collect();
    let toks: Vec<&str> = limpo.split_whitespace().collect();
    const QUALIDADE: &[&str] = &[
        "1080p", "720p", "2160p", "480p", "4k", "uhd", "bluray", "blu-ray", "brrip", "bdrip", "webrip", "web-dl", "webdl", "web", "hdtv", "dvdrip", "x264", "x265", "h264", "h265", "hevc", "remux", "hdr", "hdr10", "dts", "aac", "ac3", "dual", "dublado", "legendado", "proper", "repack", "extended", "unrated", "10bit",
    ];
    let mut fim = toks.len();
    if let Some(i) = toks.iter().enumerate().skip(1).position(|(_, t)| QUALIDADE.contains(&t.to_ascii_lowercase().as_str())) {
        fim = i + 1;
    }
    let mut ano = None;
    for (i, t) in toks[..fim].iter().enumerate().skip(1) {
        if t.len() == 4 {
            if let Ok(y) = t.parse::<i64>() {
                if (1900..=2099).contains(&y) {
                    ano = Some((i, y));
                }
            }
        }
    }
    let corte = ano.map(|(i, _)| i).unwrap_or(fim);
    let t = toks[..corte].join(" ").trim_matches(|c: char| c == '-' || c.is_whitespace()).to_string();
    (if t.is_empty() { nome.to_string() } else { t }, ano.map(|(_, y)| y))
}

/// "01 - Faixa", "1. Faixa", "01 Faixa" → "Faixa" (só quando sobra nome).
#[cfg(test)]
pub fn titulo_da_faixa(nome: &str) -> String {
    numero_e_titulo(nome).1
}

/// "03 Gama" → (Some(3), "Gama"); o número só conta quando há nome depois dele e tem até 3 dígitos.
pub fn numero_e_titulo(nome: &str) -> (Option<i64>, String) {
    let digitos = nome.len() - nome.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let t = nome.trim_start_matches(|c: char| c.is_ascii_digit());
    if t.len() < nome.len() {
        let t = t.trim_start_matches([' ', '-', '.', '_']).trim();
        if !t.is_empty() {
            let n = if digitos <= 3 { nome[..digitos].parse().ok() } else { None };
            return (n, t.to_string());
        }
    }
    (None, nome.trim().to_string())
}

fn xml_escapar(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}
fn xml_desescapar(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&").trim().to_string()
}

#[derive(Default, Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Campos {
    pub title: String,
    pub artist: String,
    pub album_artist: String,
    pub album: String,
    pub year: Option<i64>,
    pub track: Option<i64>,
    pub disc: Option<i64>,
    pub genre: String,
    pub composer: String,
    pub director: String,
    pub elenco: String,
    pub synopsis: String,
    pub rating: Option<f64>,
}

/// Lê um .nfo de filme (XML comum dos gerenciadores de mídia): título, sinopse, ano, gêneros, direção, elenco e nota.
pub fn ler_nfo(xml: &str) -> Campos {
    let tudo = |tag: &str| -> Vec<String> {
        let re = regex::Regex::new(&format!(r"(?s)<{tag}>(.*?)</{tag}>")).ok();
        re.map(|r| r.captures_iter(xml).map(|c| xml_desescapar(&c[1])).filter(|s| !s.is_empty() && !s.contains('<')).collect()).unwrap_or_default()
    };
    let um = |tag: &str| tudo(tag).into_iter().next().unwrap_or_default();
    let atores: Vec<String> = regex::Regex::new(r"(?s)<actor>.*?<name>(.*?)</name>")
        .map(|r| r.captures_iter(xml).map(|c| xml_desescapar(&c[1])).collect())
        .unwrap_or_default();
    let ano = um("year").parse().ok().or_else(|| um("premiered").get(..4).and_then(|s| s.parse().ok()));
    let nota = um("rating").replace(',', ".").parse().ok().or_else(|| um("value").replace(',', ".").parse().ok());
    Campos {
        title: um("title"),
        synopsis: if um("plot").is_empty() { um("outline") } else { um("plot") },
        year: ano,
        genre: tudo("genre").join(", "),
        director: tudo("director").join(", "),
        elenco: atores.join(", "),
        rating: nota,
        ..Default::default()
    }
}

/// Grava o .nfo de um filme (para MKV, AVI e outros formatos em que o Taliesin não grava etiquetas no arquivo).
pub fn escrever_nfo(c: &Campos) -> String {
    let mut x = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<movie>\n");
    let mut linha = |tag: &str, v: &str| {
        if !v.trim().is_empty() {
            x.push_str(&format!("  <{tag}>{}</{tag}>\n", xml_escapar(v.trim())));
        }
    };
    linha("title", &c.title);
    linha("plot", &c.synopsis);
    linha("year", &c.year.map(|y| y.to_string()).unwrap_or_default());
    linha("rating", &c.rating.map(|r| format!("{r:.1}")).unwrap_or_default());
    for g in lista(&c.genre) {
        linha("genre", &g);
    }
    for d in lista(&c.director) {
        linha("director", &d);
    }
    for a in lista(&c.elenco) {
        x.push_str(&format!("  <actor>\n    <name>{}</name>\n  </actor>\n", xml_escapar(&a)));
    }
    x.push_str("</movie>\n");
    x
}

/// "A, B; C / D" → ["A", "B", "C", "D"].
pub fn lista(s: &str) -> Vec<String> {
    s.split([',', ';', '/', '|']).map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ItemM3u {
    pub path: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub dur: f64,
}

pub fn m3u(itens: &[ItemM3u]) -> String {
    let mut s = String::from("#EXTM3U\n");
    for i in itens {
        let t = if i.title.is_empty() { Path::new(&i.path).file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default() } else { i.title.replace(['\n', '\r'], " ") };
        s.push_str(&format!("#EXTINF:{},{}\n{}\n", if i.dur > 0.0 { i.dur.round() as i64 } else { -1 }, t, i.path));
    }
    s
}

/// Caminhos de um .m3u/.m3u8 (relativos à pasta do arquivo; URLs ignoradas).
pub fn ler_m3u(txt: &str, base: &Path) -> Vec<PathBuf> {
    txt.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#') && !l.contains("://"))
        .map(|l| {
            let p = PathBuf::from(l.strip_prefix("file://").unwrap_or(l));
            if p.is_absolute() {
                p
            } else {
                base.join(p)
            }
        })
        .collect()
}

fn busca_de(c: &Campos, path: &str) -> String {
    let nome = Path::new(path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let ano = c.year.map(|y| y.to_string()).unwrap_or_default();
    dobrar(&[c.title.as_str(), &c.artist, &c.album_artist, &c.album, &c.genre, &c.composer, &c.director, &c.elenco, &nome, &ano].join(" "))
}

// ---------------------------------------------------------------- escopo (pasta pessoal + pastas externas escolhidas)

fn externas(app: &AppHandle) -> Vec<PathBuf> {
    with(app, |c| c.prepare("SELECT path FROM tl_folder WHERE externa=1")?.query_map([], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>())
        .unwrap_or_default()
        .into_iter()
        .map(PathBuf::from)
        .collect()
}

/// `midia_scoped` para gravar etiquetas no arquivo: dentro da pasta pessoal, exige permissão de gravação.
fn midia_gravar(app: &AppHandle, input: &str) -> Result<PathBuf, String> {
    let p = midia_scoped(app, input)?;
    if p.starts_with(crate::contas::raiz().canonicalize().unwrap_or_default()) {
        return crate::files::scoped_gravar(&texto(&p));
    }
    Ok(p)
}

/// `files::scoped` ou, fora da pasta pessoal, dentro de uma pasta que o usuário escolheu no seletor do sistema.
pub fn midia_scoped(app: &AppHandle, input: &str) -> Result<PathBuf, String> {
    match crate::files::scoped(input) {
        Ok(p) => Ok(p),
        Err(e) => {
            let raw = PathBuf::from(input);
            let p = raw.canonicalize().or_else(|_| raw.parent().ok_or(())?.canonicalize().map(|d| d.join(raw.file_name().unwrap_or_default())).map_err(|_| ())).map_err(|_| e.clone())?;
            if !crate::arvore::so_excalibur() && externas(app).iter().any(|x| p.starts_with(x)) {
                Ok(p)
            } else {
                Err(e)
            }
        }
    }
}

const SISTEMA: &[&str] = &["/System", "/Library", "/usr", "/bin", "/sbin", "/private", "/etc", "/var", "/dev", "/Applications", "/opt", "/cores", "/tmp"];

/// Pasta externa aceitável: não é a raiz nem do sistema, e não fica na pasta pessoal (lá vale `files::scoped`).
pub fn externa_valida(p: &Path, home: &Path) -> bool {
    p.is_absolute() && p.components().count() > 1 && !p.starts_with(home) && !SISTEMA.iter().any(|s| p.starts_with(s))
}

#[derive(Serialize)]
pub struct Pasta {
    pub path: String,
    pub kind: String,
    pub externa: bool,
    pub existe: bool,
    pub n: i64,
}

#[tauri::command]
pub fn tl_folders(app: AppHandle) -> Result<Vec<Pasta>, String> {
    garantir_padrao(&app)?;
    with(&app, |c| {
        c.prepare("SELECT f.path, f.kind, f.externa, (SELECT COUNT(*) FROM tl_media m WHERE m.folder=f.path) FROM tl_folder f ORDER BY f.kind, f.path")?
            .query_map([], |r| {
                let path: String = r.get(0)?;
                Ok(Pasta { existe: Path::new(&path).is_dir(), path, kind: r.get(1)?, externa: r.get::<_, i64>(2)? == 1, n: r.get(3)? })
            })?
            .collect()
    })
}

/// Música e Filmes entram sozinhas na primeira vez (se existirem); depois a lista é do usuário.
fn garantir_padrao(app: &AppHandle) -> Result<(), String> {
    let feito = with(app, |c| c.query_row("SELECT v FROM tl_meta WHERE k='padrao'", [], |r| r.get::<_, String>(0)).optional())?;
    if feito.is_some() {
        return Ok(());
    }
    // pastas da conta ativa (decisão #113): na principal, as do sistema; nas outras, as de ~/Excalibur/Contas/<id>
    let musica = crate::contas::pasta("musicas");
    let filmes = crate::contas::pasta("videos");
    with(app, |c| {
        for (p, k) in [(musica, "musica"), (filmes, "filmes")] {
            // a pasta pode ainda não existir (conta nova): entra assim mesmo e passa a ser varrida quando aparecer
            let p = p.canonicalize().unwrap_or(p);
            {
                c.execute("INSERT OR IGNORE INTO tl_folder(path, kind, externa, ts) VALUES(?1,?2,0,?3)", params![texto(&p), k, now_secs() as i64])?;
            }
        }
        c.execute("INSERT OR REPLACE INTO tl_meta(k, v) VALUES('padrao','1')", []).map(|_| ())
    })
}

/// Pasta da pasta pessoal (sem seletor; usada pelo autoteste e por "Adicionar pasta" quando o caminho já é da home).
#[tauri::command]
pub fn tl_folder_add(app: AppHandle, path: String, kind: String) -> Result<String, String> {
    let p = crate::files::scoped(&path)?;
    if !p.is_dir() {
        return Err("Escolha uma pasta.".into());
    }
    guardar_pasta(&app, &p, &kind, false)
}

fn guardar_pasta(app: &AppHandle, p: &Path, kind: &str, externa: bool) -> Result<String, String> {
    let kind = if kind == "filmes" { "filmes" } else { "musica" };
    garantir_padrao(app)?;
    with(app, |c| c.execute("INSERT OR REPLACE INTO tl_folder(path, kind, externa, ts) VALUES(?1,?2,?3,?4)", params![texto(p), kind, externa as i64, now_secs() as i64]))?;
    Ok(texto(p))
}

/// Abre o seletor de pastas **do sistema, pelo Rust**: é isso que libera uma pasta fora da pasta pessoal (NAS, disco
/// externo). O caminho nunca vem da interface.
#[tauri::command]
pub async fn tl_folder_pick(app: AppHandle, kind: String) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().set_title(if kind == "filmes" { "Pasta de filmes" } else { "Pasta de música" }).pick_folder(move |f| {
        let _ = tx.send(f);
    });
    let Some(fp) = rx.await.map_err(es)? else { return Ok(None) };
    let p = fp.into_path().map_err(es)?.canonicalize().map_err(|_| "Pasta inacessível.".to_string())?;
    if crate::files::scoped(&texto(&p)).is_ok() {
        return guardar_pasta(&app, &p, &kind, false).map(Some);
    }
    // a pasta pessoal do sistema inteira fica de fora (lá vale files::scoped, que já recusou), e também as pastas negadas à conta
    let casa = dirs::home_dir().and_then(|h| h.canonicalize().ok()).unwrap_or_default();
    if !externa_valida(&p, &casa) || crate::contas::negadas().iter().any(|n| p.starts_with(n)) {
        return Err("Essa pasta é do sistema ou protegida e não pode entrar na biblioteca.".into());
    }
    guardar_pasta(&app, &p, &kind, true).map(Some)
}

/// Tira a pasta da biblioteca (os arquivos ficam onde estão).
#[tauri::command]
pub fn tl_folder_remove(app: AppHandle, path: String) -> Result<(), String> {
    with(&app, |c| {
        c.execute("DELETE FROM tl_media WHERE folder=?1", [&path])?;
        c.execute("DELETE FROM tl_folder WHERE path=?1", [&path]).map(|_| ())
    })
}

/// Libera um arquivo de mídia no protocolo asset (pasta pessoal ou pasta externa escolhida).
#[tauri::command]
pub fn tl_asset(app: AppHandle, path: String) -> Result<String, String> {
    use tauri::Manager;
    let p = midia_scoped(&app, &path)?;
    if !p.is_file() {
        return Err("Arquivo não encontrado.".into());
    }
    app.asset_protocol_scope().allow_file(&p).map_err(es)?;
    crate::midia::liberar(&p); // tocar vai por excmidia:// (midia.rs); o asset:// fica para capas e miniaturas
    Ok(texto(&p))
}

// ---------------------------------------------------------------- leitura de etiquetas

pub struct Lido {
    pub campos: Campos,
    pub dur: f64,
    pub capa: Option<Vec<u8>>,
    pub playable: i64,
    pub nota: String,
}

fn ano_de(s: &str) -> Option<i64> {
    s.get(..4).and_then(|a| a.parse().ok()).filter(|y| (1000..=2999).contains(y))
}

/// Etiquetas, duração e capa embutida (lofty); .nfo e nome do arquivo para filmes; codec para MKV/AVI.
pub fn ler_arquivo(p: &Path) -> Lido {
    use lofty::prelude::*;
    let e = ext(p);
    let audio = crate::taliesin::AUDIO.contains(&e.as_str());
    let stem = p.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let mut c = Campos::default();
    let mut dur = 0.0;
    let mut capa = None;
    if COM_ETIQUETA.contains(&e.as_str()) {
        if let Ok(tf) = lofty::read_from_path(p) {
            dur = tf.properties().duration().as_secs_f64();
            if let Some(t) = tf.primary_tag().or_else(|| tf.first_tag()) {
                let s = |k: ItemKey| t.get_string(k).unwrap_or_default().trim().to_string();
                c.title = t.title().map(|x| x.trim().to_string()).unwrap_or_default();
                c.artist = t.artist().map(|x| x.trim().to_string()).unwrap_or_default();
                c.album = t.album().map(|x| x.trim().to_string()).unwrap_or_default();
                c.genre = t.genre().map(|x| x.trim().to_string()).unwrap_or_default();
                c.track = t.track().map(i64::from);
                c.disc = t.disk().map(i64::from);
                c.year = t.date().map(|d| d.year as i64).or_else(|| ano_de(&s(ItemKey::RecordingDate))).or_else(|| ano_de(&s(ItemKey::Year)));
                c.album_artist = s(ItemKey::AlbumArtist);
                c.composer = s(ItemKey::Composer);
                c.director = s(ItemKey::Director);
                c.synopsis = s(ItemKey::Description);
                capa = t
                    .pictures()
                    .iter()
                    .find(|x| x.pic_type() == lofty::picture::PictureType::CoverFront)
                    .or_else(|| t.pictures().first())
                    .map(|x| x.data().to_vec());
            }
        }
    }
    let mut playable = 1;
    let mut nota = String::new();
    if !audio {
        // .nfo ao lado preenche o que a etiqueta não tem
        for nfo in [p.with_extension("nfo"), p.with_file_name("movie.nfo")] {
            if let Ok(x) = std::fs::read(&nfo) {
                if x.len() < 512 * 1024 {
                    let n = ler_nfo(&crate::taliesin::decodificar(&x));
                    mesclar_vazios(&mut c, &n);
                    break;
                }
            }
        }
        let (t, y) = titulo_do_nome(&stem);
        if c.title.is_empty() {
            c.title = t;
        }
        if c.year.is_none() {
            c.year = y;
        }
        match e.as_str() {
            "mkv" => {
                let (pl, n, d) = sondar_mkv(p);
                playable = pl;
                nota = n;
                if dur == 0.0 {
                    dur = d;
                }
            }
            "avi" => {
                playable = 0;
                let mut cab = vec![0u8; 64 * 1024];
                let n = std::fs::File::open(p).and_then(|mut f| std::io::Read::read(&mut f, &mut cab)).unwrap_or(0);
                nota = crate::remux::codec_avi(&cab[..n]).unwrap_or_else(|| "AVI".into());
            }
            x if !VIDEO_OK.contains(&x) => {
                playable = 0;
                nota = x.to_ascii_uppercase();
            }
            _ => {}
        }
        if capa.is_none() {
            capa = imagem_vizinha(p, &[&format!("{stem}-poster"), &stem, "poster", "folder", "cover"]);
        }
    } else {
        let (n, t) = numero_e_titulo(&stem);
        if c.title.is_empty() {
            c.title = t;
        }
        if c.track.is_none() {
            c.track = n;
        }
        if !AUDIO_OK.contains(&e.as_str()) {
            playable = 0;
            nota = e.to_ascii_uppercase();
        }
        if capa.is_none() {
            capa = imagem_vizinha(p, &["cover", "folder", "front", "albumart", "capa"]);
        }
    }
    Lido { campos: c, dur, capa, playable, nota }
}

fn mesclar_vazios(c: &mut Campos, n: &Campos) {
    let f = |a: &mut String, b: &String| {
        if a.is_empty() {
            a.clone_from(b);
        }
    };
    f(&mut c.title, &n.title);
    f(&mut c.synopsis, &n.synopsis);
    f(&mut c.genre, &n.genre);
    f(&mut c.director, &n.director);
    f(&mut c.elenco, &n.elenco);
    c.year = c.year.or(n.year);
    c.rating = c.rating.or(n.rating);
}

/// MKV: 2 = dá para converter sem recodificar, 0 = codec sem suporte (com o nome), e a duração.
fn sondar_mkv(p: &Path) -> (i64, String, f64) {
    use matroska_demuxer::{MatroskaFile, TrackType};
    let Ok(f) = std::fs::File::open(p) else { return (0, "MKV ilegível".into(), 0.0) };
    let Ok(m) = MatroskaFile::open(std::io::BufReader::new(f)) else { return (0, "MKV danificado".into(), 0.0) };
    let dur = m.info().duration().unwrap_or(0.0) * m.info().timestamp_scale().get() as f64 / 1e9;
    let v = m.tracks().iter().find(|t| t.track_type() == TrackType::Video);
    match v.map(|t| t.codec_id()) {
        Some("V_MPEG4/ISO/AVC" | "V_MPEGH/ISO/HEVC") => (2, String::new(), dur),
        Some(id) => (0, crate::remux::nome_codec(id), dur),
        None => (0, "sem vídeo".into(), dur),
    }
}

fn imagem_vizinha(p: &Path, nomes: &[&str]) -> Option<Vec<u8>> {
    let dir = p.parent()?;
    for n in nomes {
        for e in ["jpg", "jpeg", "png", "JPG", "PNG"] {
            let f = dir.join(format!("{n}.{e}"));
            if let Ok(md) = std::fs::metadata(&f) {
                if md.len() < 15 * 1024 * 1024 {
                    return std::fs::read(&f).ok();
                }
            }
        }
    }
    None
}

/// Capa reduzida (até 300 px) em JPEG no cache; `chave` evita refazer a mesma capa de cada faixa do álbum.
fn salvar_capa(chave: &str, bytes: &[u8]) -> Option<String> {
    let f = cache("capas").join(format!("{}.jpg", hash16(chave)));
    if f.is_file() {
        return Some(texto(&f));
    }
    let img = image::load_from_memory(bytes).ok()?.thumbnail(300, 300).to_rgb8();
    let mut out = std::io::BufWriter::new(std::fs::File::create(&f).ok()?);
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85).encode_image(&img).ok()?;
    Some(texto(&f))
}

// ---------------------------------------------------------------- varredura

static VARRENDO: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Clone)]
struct Progresso {
    fase: &'static str,
    feitos: usize,
    total: usize,
    novos: usize,
    removidos: usize,
}

fn pular_dir(e: &walkdir::DirEntry) -> bool {
    let n = e.file_name().to_string_lossy();
    if e.depth() > 0 && n.starts_with('.') {
        return true;
    }
    e.file_type().is_dir() && n.rsplit_once('.').is_some_and(|(_, x)| PACOTES.contains(&x.to_ascii_lowercase().as_str()))
}

/// Varre todas as pastas: só lê etiquetas do que é novo ou mudou (tamanho ou data). Pasta que não existe agora (NAS
/// desligado) fica como está: nada é apagado da biblioteca por isso.
pub fn varrer(app: &AppHandle) -> Result<(usize, usize), String> {
    garantir_padrao(app)?;
    let pastas: Vec<(String, String)> = with(app, |c| c.prepare("SELECT path, kind FROM tl_folder")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect())?;
    let (mut novos, mut removidos) = (0, 0);
    for (pasta, _) in pastas {
        let raiz = Path::new(&pasta);
        if !raiz.is_dir() || midia_scoped(app, &pasta).is_err() {
            continue; // desligada, ou fora do que o usuário deixou o Excalibur ler
        }
        let antes: HashMap<String, (i64, i64)> =
            with(app, |c| c.prepare("SELECT path, size, mtime FROM tl_media WHERE folder=?1")?.query_map([&pasta], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?))))?.collect())?;
        let mut vistos = HashSet::new();
        let mut mudou = vec![];
        for e in walkdir::WalkDir::new(raiz).follow_links(false).into_iter().filter_entry(|e| !pular_dir(e)).flatten() {
            if !e.file_type().is_file() || !crate::taliesin::MIDIA.contains(&ext(e.path()).as_str()) {
                continue;
            }
            let Ok(md) = e.metadata() else { continue };
            let mtime = md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs() as i64).unwrap_or(0);
            let p = texto(e.path());
            if antes.get(&p) != Some(&(md.len() as i64, mtime)) {
                mudou.push((p.clone(), md.len() as i64, mtime));
            }
            vistos.insert(p);
        }
        let total = mudou.len();
        let mut lote = vec![];
        for (i, (p, size, mtime)) in mudou.into_iter().enumerate() {
            let l = ler_arquivo(Path::new(&p));
            let kind = if crate::taliesin::AUDIO.contains(&ext(Path::new(&p)).as_str()) { "audio" } else { "video" };
            let capa = l.capa.as_ref().and_then(|b| {
                let chave = if kind == "audio" && !l.campos.album.is_empty() { format!("album:{}|{}", if l.campos.album_artist.is_empty() { &l.campos.artist } else { &l.campos.album_artist }, l.campos.album) } else { format!("arquivo:{p}") };
                salvar_capa(&chave, b)
            });
            lote.push((p, size, mtime, kind, l, capa));
            if lote.len() >= 100 || i + 1 == total {
                novos += lote.len();
                gravar_lote(app, &pasta, std::mem::take(&mut lote))?;
                let _ = app.emit("tl-lib", Progresso { fase: "varrendo", feitos: i + 1, total, novos, removidos });
            }
        }
        let sumiram: Vec<&String> = antes.keys().filter(|p| !vistos.contains(*p)).collect();
        if !sumiram.is_empty() {
            removidos += sumiram.len();
            with(app, |c| {
                let tx = c.unchecked_transaction()?;
                for p in &sumiram {
                    tx.execute("DELETE FROM tl_media WHERE path=?1", [p])?;
                }
                tx.commit()
            })?;
        }
    }
    Ok((novos, removidos))
}

type Linha = (String, i64, i64, &'static str, Lido, Option<String>);

fn gravar_lote(app: &AppHandle, pasta: &str, lote: Vec<Linha>) -> Result<(), String> {
    with(app, |c| {
        let tx = c.unchecked_transaction()?;
        for (p, size, mtime, kind, l, capa) in lote {
            // linha editada no Excalibur: o que o arquivo não tem continua vindo da biblioteca
            let velho: Option<(Campos, i64)> = tx
                .query_row("SELECT title, artist, album_artist, album, year, track, disc, genre, composer, director, elenco, synopsis, rating, edited FROM tl_media WHERE path=?1", [&p], |r| {
                    Ok((campos_de(r, 0)?, r.get(13)?))
                })
                .optional()?;
            let mut cps = l.campos;
            if let Some((v, 1)) = &velho {
                let titulo_auto = cps.title.clone();
                mesclar_vazios(&mut cps, v);
                if !v.title.is_empty() && titulo_auto == v.title {
                    cps.title.clone_from(&v.title);
                }
                for (a, b) in [(&mut cps.artist, &v.artist), (&mut cps.album_artist, &v.album_artist), (&mut cps.album, &v.album), (&mut cps.composer, &v.composer)] {
                    if a.is_empty() {
                        a.clone_from(b);
                    }
                }
            }
            let busca = busca_de(&cps, &p);
            tx.execute(
                "INSERT INTO tl_media(path, folder, kind, size, mtime, title, artist, album_artist, album, year, track, disc, genre, composer, dur, director, elenco, synopsis, rating, cover, playable, nota, busca, added)
                 VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,COALESCE(?20,''),?21,?22,?23,?24)
                 ON CONFLICT(path) DO UPDATE SET folder=?2, kind=?3, size=?4, mtime=?5, title=?6, artist=?7, album_artist=?8, album=?9, year=?10, track=?11, disc=?12,
                   genre=?13, composer=?14, dur=?15, director=?16, elenco=?17, synopsis=?18, rating=?19, cover=COALESCE(?20, cover), playable=?21, nota=?22, busca=?23",
                params![
                    p, pasta, kind, size, mtime, cps.title, cps.artist, cps.album_artist, cps.album, cps.year, cps.track, cps.disc, cps.genre, cps.composer, l.dur, cps.director, cps.elenco, cps.synopsis, cps.rating, capa, l.playable, l.nota, busca,
                    now_secs() as i64
                ],
            )?;
        }
        tx.commit()
    })
}

fn campos_de(r: &rusqlite::Row, i: usize) -> rusqlite::Result<Campos> {
    Ok(Campos {
        title: r.get(i)?,
        artist: r.get(i + 1)?,
        album_artist: r.get(i + 2)?,
        album: r.get(i + 3)?,
        year: r.get(i + 4)?,
        track: r.get(i + 5)?,
        disc: r.get(i + 6)?,
        genre: r.get(i + 7)?,
        composer: r.get(i + 8)?,
        director: r.get(i + 9)?,
        elenco: r.get(i + 10)?,
        synopsis: r.get(i + 11)?,
        rating: r.get(i + 12)?,
    })
}

fn varrer_em_fundo(app: AppHandle) -> bool {
    if VARRENDO.swap(true, Ordering::SeqCst) {
        return false;
    }
    std::thread::spawn(move || {
        let r = varrer(&app);
        VARRENDO.store(false, Ordering::SeqCst);
        let (novos, removidos) = r.as_ref().map(|x| *x).unwrap_or((0, 0));
        let _ = app.emit("tl-lib", serde_json::json!({ "fase": "fim", "novos": novos, "removidos": removidos, "erro": r.err() }));
    });
    true
}

/// Varre em segundo plano; o progresso chega pelo evento `tl-lib`. `false` = já havia uma varredura em andamento.
#[tauri::command]
pub fn tl_lib_scan(app: AppHandle) -> bool {
    varrer_em_fundo(app)
}

// ---------------------------------------------------------------- observador (só com o Taliesin aberto)

static OBSERVADOR: Mutex<Option<notify::RecommendedWatcher>> = Mutex::new(None);

/// Liga (ao abrir o Taliesin) ou desliga (ao fechar) o observador das pastas da biblioteca. Mudanças no disco disparam
/// uma varredura incremental 2 s depois do último evento.
#[tauri::command]
pub fn tl_watch(app: AppHandle, on: bool) -> Result<(), String> {
    use notify::{EventKind, RecursiveMode, Watcher};
    let mut g = OBSERVADOR.lock().map_err(es)?;
    *g = None; // derruba o anterior (e a thread dele, que vê o canal fechado)
    if !on {
        return Ok(());
    }
    let pastas: Vec<String> = with(&app, |c| c.prepare("SELECT path FROM tl_folder")?.query_map([], |r| r.get(0))?.collect())?;
    let (tx, rx) = std::sync::mpsc::channel::<()>();
    let mut w = notify::recommended_watcher(move |r: notify::Result<notify::Event>| {
        if let Ok(ev) = r {
            let midia = ev.paths.iter().any(|p| crate::taliesin::MIDIA.contains(&ext(p).as_str()) || p.extension().is_none());
            if midia && !matches!(ev.kind, EventKind::Access(_)) {
                let _ = tx.send(());
            }
        }
    })
    .map_err(es)?;
    for p in pastas.iter().filter(|p| Path::new(p).is_dir()) {
        let _ = w.watch(Path::new(p), RecursiveMode::Recursive);
    }
    *g = Some(w);
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_secs(2)).is_ok() {}
            varrer_em_fundo(app.clone());
        }
    });
    Ok(())
}

// ---------------------------------------------------------------- consultas

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Filtro {
    pub kind: String,
    pub q: String,
    pub artist: String,
    pub album: String,
    pub genre: String,
    pub year: Option<i64>,
    pub director: String,
    pub elenco: String,
    pub folder: String,
    /// "", continuar, naovistos, vistos
    pub estado: String,
    /// titulo, artista, album, ano, recentes, duracao
    pub ordem: String,
    pub ids: Option<Vec<i64>>,
    pub limite: Option<u32>,
}

#[derive(Serialize)]
pub struct Item {
    pub id: i64,
    pub path: String,
    pub kind: String,
    pub title: String,
    pub artist: String,
    pub album_artist: String,
    pub album: String,
    pub year: Option<i64>,
    pub track: Option<i64>,
    pub disc: Option<i64>,
    pub genre: String,
    pub dur: f64,
    pub director: String,
    pub elenco: String,
    pub rating: Option<f64>,
    pub cover: String,
    pub thumb: String,
    pub playable: i64,
    pub nota: String,
    pub pos: f64,
    pub visto: bool,
}

const ARTISTA: &str = "COALESCE(NULLIF(m.album_artist,''), NULLIF(m.artist,''), 'Artista desconhecido')";

/// Monta o WHERE do filtro (palavras da busca em E, sem acento) — puro para testar.
pub fn onde(f: &Filtro) -> (String, Vec<Box<dyn ToSql>>) {
    // por ids sem tipo (a Nova pede itens de qualquer tipo): não filtra o tipo
    let mut w = vec!["1".to_string()];
    let mut a: Vec<Box<dyn ToSql>> = Vec::new();
    if !(f.kind.is_empty() && f.ids.is_some()) {
        w.push("m.kind = ?".into());
        a.push(Box::new(if f.kind == "video" { "video".to_string() } else { "audio".to_string() }));
    }
    for palavra in dobrar(&f.q).split_whitespace().take(8) {
        w.push("m.busca LIKE ? ESCAPE '\\'".into());
        a.push(Box::new(format!("%{}%", palavra.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"))));
    }
    if !f.artist.is_empty() {
        w.push(format!("({ARTISTA} = ? OR m.artist = ?)"));
        a.push(Box::new(f.artist.clone()));
        a.push(Box::new(f.artist.clone()));
    }
    let mut igual = |col: &str, v: &String| {
        if !v.is_empty() {
            w.push(format!("m.{col} = ?"));
            a.push(Box::new(v.clone()));
        }
    };
    igual("album", &f.album);
    igual("genre", &f.genre);
    if let Some(y) = f.year {
        w.push("m.year = ?".into());
        a.push(Box::new(y));
    }
    for (col, v) in [("director", &f.director), ("elenco", &f.elenco)] {
        if !v.is_empty() {
            w.push(format!("(',' || m.{col} || ',') LIKE ?"));
            a.push(Box::new(format!("%{}%", v.replace('%', ""))));
        }
    }
    if !f.folder.is_empty() {
        w.push("m.path LIKE ? ESCAPE '\\'".into());
        a.push(Box::new(format!("{}/%", f.folder.trim_end_matches('/').replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"))));
    }
    match f.estado.as_str() {
        "continuar" => w.push("COALESCE(h.pos,0) > 0".into()),
        "vistos" => w.push("COALESCE(h.visto,0) = 1".into()),
        "naovistos" => w.push("COALESCE(h.visto,0) = 0".into()),
        _ => {}
    }
    if let Some(ids) = &f.ids {
        w.push(format!("m.id IN ({})", ids.iter().take(5000).map(|i| i.to_string()).collect::<Vec<_>>().join(",").chars().filter(|c| c.is_ascii_digit() || *c == ',').collect::<String>().trim_matches(',')));
        if ids.is_empty() {
            w.push("0".into());
        }
    }
    (w.join(" AND "), a)
}

fn ordem_sql(f: &Filtro) -> &'static str {
    match f.ordem.as_str() {
        "titulo" => "m.title COLLATE NOCASE, m.path",
        "album" => "m.album COLLATE NOCASE, m.disc, m.track, m.path",
        "ano" => "m.year DESC, m.title COLLATE NOCASE",
        "recentes" => "m.added DESC, m.id DESC",
        "duracao" => "m.dur DESC",
        "continuar" => "h.ts DESC",
        _ if f.kind == "video" => "m.title COLLATE NOCASE, m.path",
        _ => "COALESCE(NULLIF(m.album_artist,''), m.artist) COLLATE NOCASE, m.album COLLATE NOCASE, m.disc, m.track, m.path",
    }
}

#[tauri::command]
pub fn tl_lib_list(app: AppHandle, filtro: Filtro) -> Result<Vec<Item>, String> {
    let (w, a) = onde(&filtro);
    let sql = format!(
        "SELECT m.id, m.path, m.kind, m.title, m.artist, m.album_artist, m.album, m.year, m.track, m.disc, m.genre, m.dur, m.director, m.elenco, m.rating,
           m.cover, m.thumb, m.playable, m.nota, COALESCE(h.pos,0), COALESCE(h.visto,0)
         FROM tl_media m LEFT JOIN tl_history h ON h.path = m.path WHERE {w} ORDER BY {} LIMIT {}",
        ordem_sql(&filtro),
        filtro.limite.unwrap_or(100_000).min(100_000)
    );
    with(&app, |c| {
        c.prepare(&sql)?
            .query_map(rusqlite::params_from_iter(a.iter()), |r| {
                Ok(Item {
                    id: r.get(0)?,
                    path: r.get(1)?,
                    kind: r.get(2)?,
                    title: r.get(3)?,
                    artist: r.get(4)?,
                    album_artist: r.get(5)?,
                    album: r.get(6)?,
                    year: r.get(7)?,
                    track: r.get(8)?,
                    disc: r.get(9)?,
                    genre: r.get(10)?,
                    dur: r.get(11)?,
                    director: r.get(12)?,
                    elenco: r.get(13)?,
                    rating: r.get(14)?,
                    cover: r.get(15)?,
                    thumb: r.get(16)?,
                    playable: r.get(17)?,
                    nota: r.get(18)?,
                    pos: r.get(19)?,
                    visto: r.get::<_, i64>(20)? == 1,
                })
            })?
            .collect()
    })
}

#[derive(Serialize)]
pub struct Grupo {
    pub nome: String,
    pub sub: String,
    pub n: i64,
    pub cover: String,
    pub ano: Option<i64>,
    pub dur: f64,
}

/// Grupos para a barra lateral e a grade de álbuns: artist, album, genre, year, director, elenco, folder.
#[tauri::command]
pub fn tl_lib_groups(app: AppHandle, kind: String, by: String) -> Result<Vec<Grupo>, String> {
    let k = if kind == "video" { "video" } else { "audio" };
    let g = |sql: &str| -> Result<Vec<Grupo>, String> {
        with(&app, |c| {
            c.prepare(sql)?
                .query_map([k], |r| Ok(Grupo { nome: r.get(0)?, sub: r.get(1)?, n: r.get(2)?, cover: r.get(3)?, ano: r.get(4)?, dur: r.get(5)? }))?
                .collect()
        })
    };
    match by.as_str() {
        "artist" => g(&format!("SELECT {ARTISTA} a, '', COUNT(*), MAX(m.cover), MIN(m.year), SUM(m.dur) FROM tl_media m WHERE m.kind=?1 GROUP BY a ORDER BY a COLLATE NOCASE")),
        "album" => g(&format!(
            "SELECT m.album, {ARTISTA} a, COUNT(*), MAX(m.cover), MAX(m.year), SUM(m.dur) FROM tl_media m WHERE m.kind=?1 AND m.album<>'' GROUP BY m.album, a ORDER BY a COLLATE NOCASE, MAX(m.year), m.album COLLATE NOCASE"
        )),
        "genre" => g("SELECT m.genre, '', COUNT(*), MAX(m.cover), NULL, SUM(m.dur) FROM tl_media m WHERE m.kind=?1 AND m.genre<>'' GROUP BY m.genre ORDER BY m.genre COLLATE NOCASE"),
        "year" => g("SELECT CAST(m.year AS TEXT), '', COUNT(*), MAX(m.cover), m.year, SUM(m.dur) FROM tl_media m WHERE m.kind=?1 AND m.year IS NOT NULL GROUP BY m.year ORDER BY m.year DESC"),
        "director" | "elenco" | "folder" => {
            let col = match by.as_str() {
                "director" => "director",
                "elenco" => "elenco",
                _ => "path",
            };
            let linhas: Vec<(String, String, f64)> =
                with(&app, |c| c.prepare(&format!("SELECT m.{col}, m.cover, m.dur FROM tl_media m WHERE m.kind=?1"))?.query_map([k], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect())?;
            let mut mapa: HashMap<String, Grupo> = HashMap::new();
            for (v, cover, dur) in linhas {
                let nomes = if col == "path" { Path::new(&v).parent().map(|d| vec![texto(d)]).unwrap_or_default() } else { lista(&v) };
                for n in nomes {
                    let e = mapa.entry(n.clone()).or_insert(Grupo { nome: n, sub: String::new(), n: 0, cover: String::new(), ano: None, dur: 0.0 });
                    e.n += 1;
                    e.dur += dur;
                    if e.cover.is_empty() {
                        e.cover = cover.clone();
                    }
                }
            }
            let mut v: Vec<Grupo> = mapa.into_values().collect();
            v.sort_by(|a, b| if col == "elenco" { b.n.cmp(&a.n).then_with(|| a.nome.cmp(&b.nome)) } else { dobrar(&a.nome).cmp(&dobrar(&b.nome)) });
            Ok(v)
        }
        _ => Err("Agrupamento desconhecido.".into()),
    }
}

#[derive(Serialize)]
pub struct Detalhe {
    pub id: i64,
    pub path: String,
    pub kind: String,
    pub campos: Campos,
    pub cover: String,
    pub externa: bool,
    pub grava: String,
}

/// O que o editor de etiquetas mostra; `grava` diz onde as etiquetas vão parar (arquivo, .nfo ou só biblioteca).
#[tauri::command]
pub fn tl_media_get(app: AppHandle, ids: Vec<i64>) -> Result<Vec<Detalhe>, String> {
    let ext_ = externas(&app);
    let mut v = vec![];
    for id in ids.into_iter().take(5000) {
        let d = with(&app, |c| {
            c.query_row(
                "SELECT id, path, kind, title, artist, album_artist, album, year, track, disc, genre, composer, director, elenco, synopsis, rating, cover FROM tl_media WHERE id=?1",
                [id],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, campos_de(r, 3)?, r.get::<_, String>(16)?)),
            )
            .optional()
        })?;
        if let Some((id, path, kind, campos, cover)) = d {
            let e = ext(Path::new(&path));
            let grava = if COM_ETIQUETA.contains(&e.as_str()) { "arquivo" } else if kind == "video" { "nfo" } else { "biblioteca" };
            v.push(Detalhe { externa: ext_.iter().any(|x| Path::new(&path).starts_with(x)), id, path, kind, campos, cover, grava: grava.into() });
        }
    }
    Ok(v)
}

// ---------------------------------------------------------------- gravação de etiquetas

fn aplicar(c: &mut Campos, k: &str, v: &Value) {
    let s = || v.as_str().map(|x| x.trim().to_string()).unwrap_or_else(|| if v.is_number() { v.to_string() } else { String::new() });
    let n = || v.as_i64().or_else(|| v.as_str().and_then(|x| x.trim().parse().ok()));
    match k {
        "title" => c.title = s(),
        "artist" => c.artist = s(),
        "album_artist" => c.album_artist = s(),
        "album" => c.album = s(),
        "year" => c.year = n().filter(|y| (1000..=2999).contains(y)),
        "track" => c.track = n().filter(|t| *t > 0),
        "disc" => c.disc = n().filter(|t| *t > 0),
        "genre" => c.genre = s(),
        "composer" => c.composer = s(),
        "director" => c.director = s(),
        "elenco" => c.elenco = s(),
        "synopsis" => c.synopsis = s(),
        "rating" => c.rating = v.as_f64().or_else(|| v.as_str().and_then(|x| x.replace(',', ".").trim().parse().ok())).map(|r| r.clamp(0.0, 10.0)),
        _ => {}
    }
}

/// Grava as etiquetas no arquivo. Devolve o aviso do que ficou só na biblioteca (ou num .nfo).
pub fn gravar_nativo(p: &Path, kind: &str, c: &Campos, capa: Option<&[u8]>) -> Result<String, String> {
    use lofty::config::WriteOptions;
    use lofty::prelude::*;
    use lofty::tag::Tag;
    let e = ext(p);
    if !COM_ETIQUETA.contains(&e.as_str()) {
        if kind == "video" {
            let nfo = p.with_extension("nfo");
            std::fs::write(&nfo, escrever_nfo(c)).map_err(es)?;
            return Ok(format!("O .{e} não guarda essas etiquetas pelo Taliesin: foram para {} ao lado do arquivo.", nfo.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
        }
        return Err(format!("O formato .{e} não aceita etiquetas: ficaram só na biblioteca do Excalibur."));
    }
    let mut tf = lofty::read_from_path(p).map_err(|x| format!("Não consegui abrir as etiquetas: {x}"))?;
    if tf.primary_tag().is_none() {
        let tt = tf.primary_tag_type();
        tf.insert_tag(Tag::new(tt));
    }
    let t = tf.primary_tag_mut().ok_or("Formato sem etiqueta gravável.")?;
    let txt = |t: &mut Tag, k: ItemKey, v: &str| {
        if v.is_empty() {
            t.remove_key(k);
        } else {
            t.insert_text(k, v.to_string());
        }
    };
    if c.title.is_empty() { t.remove_title() } else { t.set_title(c.title.clone()) }
    if c.genre.is_empty() { t.remove_genre() } else { t.set_genre(c.genre.clone()) }
    txt(t, ItemKey::RecordingDate, &c.year.map(|y| y.to_string()).unwrap_or_default());
    let mut aviso = String::new();
    if kind == "audio" {
        if c.artist.is_empty() { t.remove_artist() } else { t.set_artist(c.artist.clone()) }
        if c.album.is_empty() { t.remove_album() } else { t.set_album(c.album.clone()) }
        match c.track { Some(n) => t.set_track(n as u32), None => t.remove_track() }
        match c.disc { Some(n) => t.set_disk(n as u32), None => t.remove_disk() }
        txt(t, ItemKey::AlbumArtist, &c.album_artist);
        txt(t, ItemKey::Composer, &c.composer);
    } else {
        txt(t, ItemKey::Director, &c.director);
        txt(t, ItemKey::Description, &c.synopsis);
        if !c.elenco.is_empty() || c.rating.is_some() {
            aviso = "Elenco e nota ficam só na biblioteca do Excalibur (o MP4 não tem campo padrão para eles).".into();
        }
    }
    if let Some(b) = capa {
        let mut pic = lofty::picture::Picture::from_reader(&mut &b[..]).map_err(|_| "Imagem de capa inválida (use JPEG ou PNG).".to_string())?;
        pic.set_pic_type(lofty::picture::PictureType::CoverFront);
        t.remove_picture_type(lofty::picture::PictureType::CoverFront);
        t.push_picture(pic);
    }
    tf.save_to_path(p, WriteOptions::default()).map_err(|x| format!("Não consegui gravar: {x}"))?;
    Ok(aviso)
}

#[derive(Deserialize)]
pub struct Edicao {
    pub ids: Vec<i64>,
    pub campos: serde_json::Map<String, Value>,
    /// imagem nova (caminho no cache ou na pasta pessoal)
    #[serde(default)]
    pub capa: Option<String>,
    /// gravar também no arquivo (a interface já pediu confirmação)
    #[serde(default)]
    pub arquivo: bool,
}

#[derive(Serialize)]
pub struct Gravacao {
    pub path: String,
    pub ok: bool,
    pub msg: String,
}

const MAX_CAPA: u64 = 10 * 1024 * 1024;

/// Aplica os campos (só os enviados; em lote, os que o usuário mudou) na biblioteca e, se pedido, no arquivo.
#[tauri::command]
pub async fn tl_tags_save(app: AppHandle, ed: Edicao) -> Result<Vec<Gravacao>, String> {
    tauri::async_runtime::spawn_blocking(move || gravar_edicao(&app, ed)).await.map_err(es)?
}

fn gravar_edicao(app: &AppHandle, ed: Edicao) -> Result<Vec<Gravacao>, String> {
    let capa = match &ed.capa {
        Some(c) => {
            let p = crate::files::scoped(c)?;
            if std::fs::metadata(&p).map_err(es)?.len() > MAX_CAPA {
                return Err("Imagem de capa grande demais (máx. 10 MB).".into());
            }
            let b = std::fs::read(&p).map_err(es)?;
            image::load_from_memory(&b).map_err(|_| "Imagem de capa inválida.".to_string())?;
            Some(b)
        }
        None => None,
    };
    let mut out = vec![];
    for d in tl_media_get(app.clone(), ed.ids.clone())? {
        let mut c = d.campos.clone();
        for (k, v) in &ed.campos {
            aplicar(&mut c, k, v);
        }
        let cover = capa.as_ref().and_then(|b| salvar_capa(&format!("editada:{}:{}", d.path, now_secs()), b));
        let mut msg = String::new();
        let mut ok = true;
        if ed.arquivo {
            match midia_gravar(app, &d.path).and_then(|p| gravar_nativo(&p, &d.kind, &c, capa.as_deref())) {
                Ok(a) => msg = a,
                Err(e) => {
                    ok = d.grava == "biblioteca";
                    msg = e;
                }
            }
        }
        let (size, mtime) = std::fs::metadata(&d.path)
            .map(|m| (m.len() as i64, m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|x| x.as_secs() as i64).unwrap_or(0)))
            .unwrap_or((0, 0));
        let busca = busca_de(&c, &d.path);
        with(app, |db| {
            db.execute(
                "UPDATE tl_media SET title=?2, artist=?3, album_artist=?4, album=?5, year=?6, track=?7, disc=?8, genre=?9, composer=?10, director=?11, elenco=?12,
                 synopsis=?13, rating=?14, cover=COALESCE(?15, cover), busca=?16, edited=1, size=CASE WHEN ?17>0 THEN ?17 ELSE size END, mtime=CASE WHEN ?18>0 THEN ?18 ELSE mtime END WHERE id=?1",
                params![d.id, c.title, c.artist, c.album_artist, c.album, c.year, c.track, c.disc, c.genre, c.composer, c.director, c.elenco, c.synopsis, c.rating, cover, busca, size, mtime],
            )
            .map(|_| ())
        })?;
        out.push(Gravacao { path: d.path, ok, msg });
    }
    Ok(out)
}

/// Miniatura de filme (JPEG desenhado pelo `<video>`), por corpo binário com o id no cabeçalho `x-id`.
#[tauri::command]
pub fn tl_thumb_save(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(jpg) = request.body() else { return Err("Imagem inválida.".into()) };
    let id: i64 = request.headers().get("x-id").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).ok_or("Sem id.")?;
    if jpg.len() > 4 * 1024 * 1024 || !jpg.starts_with(&[0xFF, 0xD8]) {
        return Err("Imagem inválida.".into());
    }
    let f = cache("miniaturas").join(format!("{id}.jpg"));
    std::fs::write(&f, jpg).map_err(es)?;
    let s = texto(&f);
    with(&app, |c| c.execute("UPDATE tl_media SET thumb=?2 WHERE id=?1", params![id, s]))?;
    Ok(s)
}

/// Marca como visto / não visto (histórico).
#[tauri::command]
pub fn tl_mark(app: AppHandle, path: String, visto: bool) -> Result<(), String> {
    let p = midia_scoped(&app, &path)?;
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let kind = if crate::taliesin::AUDIO.contains(&ext(&p).as_str()) { "audio" } else { "video" };
    with(&app, |c| {
        c.execute(
            "INSERT INTO tl_history(path, name, kind, pos, dur, ts, visto) VALUES(?1,?2,?3,0,0,?4,?5) ON CONFLICT(path) DO UPDATE SET pos=0, visto=?5, ts=?4",
            params![texto(&p), name, kind, now_secs() as i64, visto as i64],
        )
        .map(|_| ())
    })
}

// ---------------------------------------------------------------- listas de reprodução e .m3u

#[derive(Serialize)]
pub struct Lista {
    pub id: i64,
    pub name: String,
    pub n: i64,
    pub dur: f64,
}

#[tauri::command]
pub fn tl_playlists(app: AppHandle) -> Result<Vec<Lista>, String> {
    with(&app, |c| {
        c.prepare("SELECT p.id, p.name, COUNT(i.pos), COALESCE(SUM(i.dur),0) FROM tl_playlist p LEFT JOIN tl_playlist_item i ON i.playlist=p.id GROUP BY p.id ORDER BY p.name COLLATE NOCASE")?
            .query_map([], |r| Ok(Lista { id: r.get(0)?, name: r.get(1)?, n: r.get(2)?, dur: r.get(3)? }))?
            .collect()
    })
}

/// Cria (sem `id`) ou substitui o conteúdo de uma lista. Devolve o id.
#[tauri::command]
pub fn tl_playlist_save(app: AppHandle, id: Option<i64>, name: String, itens: Vec<ItemM3u>) -> Result<i64, String> {
    let name = name.trim().chars().take(120).collect::<String>();
    if name.is_empty() {
        return Err("Dê um nome à lista.".into());
    }
    with(&app, |c| {
        let tx = c.unchecked_transaction()?;
        let id = match id {
            Some(i) => {
                tx.execute("UPDATE tl_playlist SET name=?2, ts=?3 WHERE id=?1", params![i, name, now_secs() as i64])?;
                tx.execute("DELETE FROM tl_playlist_item WHERE playlist=?1", [i])?;
                i
            }
            None => {
                tx.execute("INSERT INTO tl_playlist(name, ts) VALUES(?1,?2)", params![name, now_secs() as i64])?;
                tx.last_insert_rowid()
            }
        };
        for (k, it) in itens.iter().take(20_000).enumerate() {
            tx.execute("INSERT INTO tl_playlist_item(playlist, pos, path, title, dur) VALUES(?1,?2,?3,?4,?5)", params![id, k as i64, it.path, it.title, it.dur])?;
        }
        tx.commit()?;
        Ok(id)
    })
}

#[tauri::command]
pub fn tl_playlist_get(app: AppHandle, id: i64) -> Result<Vec<ItemM3u>, String> {
    with(&app, |c| {
        c.prepare("SELECT path, title, dur FROM tl_playlist_item WHERE playlist=?1 ORDER BY pos")?.query_map([id], |r| Ok(ItemM3u { path: r.get(0)?, title: r.get(1)?, dur: r.get(2)? }))?.collect()
    })
}

#[tauri::command]
pub fn tl_playlist_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM tl_playlist WHERE id=?1", [id]).map(|_| ()))
}

#[tauri::command]
pub fn tl_m3u_save(path: String, itens: Vec<ItemM3u>) -> Result<String, String> {
    let mut p = crate::files::scoped_gravar(&path)?;
    if !matches!(ext(&p).as_str(), "m3u" | "m3u8") {
        p.set_extension("m3u8");
    }
    std::fs::write(&p, m3u(&itens)).map_err(es)?;
    Ok(texto(&p))
}

#[tauri::command]
pub fn tl_m3u_load(app: AppHandle, path: String) -> Result<Vec<String>, String> {
    let p = midia_scoped(&app, &path)?;
    if std::fs::metadata(&p).map_err(es)?.len() > 4 * 1024 * 1024 {
        return Err("Lista grande demais.".into());
    }
    let txt = crate::taliesin::decodificar(&std::fs::read(&p).map_err(es)?);
    let base = p.parent().map(Path::to_path_buf).unwrap_or_default();
    Ok(ler_m3u(&txt, &base).into_iter().filter(|x| x.is_file() && crate::taliesin::MIDIA.contains(&ext(x).as_str())).map(|x| texto(&x)).take(20_000).collect())
}

// ---------------------------------------------------------------- estatísticas

/// Registra tempo ouvido/assistido (a interface manda de tempos em tempos, só com mídia tocando).
#[tauri::command]
pub fn tl_play_log(app: AppHandle, path: String, secs: f64) -> Result<(), String> {
    if !secs.is_finite() || secs < 1.0 {
        return Ok(());
    }
    let p = midia_scoped(&app, &path)?;
    let kind = if crate::taliesin::AUDIO.contains(&ext(&p).as_str()) { "audio" } else { "video" };
    with(&app, |c| c.execute("INSERT INTO tl_play(path, kind, secs, ts) VALUES(?1,?2,?3,?4)", params![texto(&p), kind, secs.min(36_000.0), now_secs() as i64]).map(|_| ()))
}

#[derive(Serialize, Default)]
pub struct Estat {
    pub audio_secs: f64,
    pub video_secs: f64,
    pub artistas: Vec<(String, f64, i64)>,
    pub faixas: Vec<(String, String, f64, i64)>,
    pub generos: Vec<(String, f64)>,
    pub filmes: Vec<(String, f64)>,
    pub dias: Vec<(String, f64)>,
}

#[tauri::command]
pub fn tl_stats(app: AppHandle, dias: Option<i64>) -> Result<Estat, String> {
    let desde = now_secs() as i64 - dias.unwrap_or(30).clamp(1, 3650) * 86_400;
    with(&app, |c| {
        let mut e = Estat::default();
        let (a, v): (f64, f64) = c.query_row(
            "SELECT COALESCE(SUM(CASE WHEN kind='audio' THEN secs END),0), COALESCE(SUM(CASE WHEN kind='video' THEN secs END),0) FROM tl_play WHERE ts>=?1",
            [desde],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        e.audio_secs = a;
        e.video_secs = v;
        e.artistas = c
            .prepare(&format!("SELECT {ARTISTA} a, SUM(p.secs), COUNT(*) FROM tl_play p JOIN tl_media m ON m.path=p.path WHERE p.ts>=?1 AND p.kind='audio' GROUP BY a ORDER BY 2 DESC LIMIT 10"))?
            .query_map([desde], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<Result<_, _>>()?;
        e.faixas = c
            .prepare("SELECT m.title, m.artist, SUM(p.secs), COUNT(*) FROM tl_play p JOIN tl_media m ON m.path=p.path WHERE p.ts>=?1 AND p.kind='audio' GROUP BY p.path ORDER BY 3 DESC LIMIT 10")?
            .query_map([desde], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<Result<_, _>>()?;
        e.generos = c
            .prepare("SELECT m.genre, SUM(p.secs) FROM tl_play p JOIN tl_media m ON m.path=p.path WHERE p.ts>=?1 AND m.genre<>'' GROUP BY m.genre ORDER BY 2 DESC LIMIT 8")?
            .query_map([desde], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?;
        e.filmes = c
            .prepare("SELECT COALESCE(NULLIF(m.title,''), p.path), SUM(p.secs) FROM tl_play p LEFT JOIN tl_media m ON m.path=p.path WHERE p.ts>=?1 AND p.kind='video' GROUP BY p.path ORDER BY MAX(p.ts) DESC LIMIT 10")?
            .query_map([desde], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?;
        e.dias = c
            .prepare("SELECT date(ts, 'unixepoch', 'localtime') d, SUM(secs) FROM tl_play WHERE ts>=?1 GROUP BY d ORDER BY d")?
            .query_map([desde], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?;
        Ok(e)
    })
}

// ---------------------------------------------------------------- remux sob demanda

static REMUX: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);

#[derive(Serialize)]
pub struct Remux {
    pub mp4: String,
    pub aviso: Option<String>,
    pub legendas: Vec<String>,
}

/// MKV → MP4 no cache sem recodificar (decisão #114). Progresso no evento `tl-remux` {path, p (0..1)}. Um de cada vez:
/// começar outro cancela o anterior. O cache guarda no máximo 2 conversões.
#[tauri::command]
pub async fn tl_remux(app: AppHandle, path: String) -> Result<Remux, String> {
    let p = midia_scoped(&app, &path)?;
    let e = ext(&p);
    if e == "avi" {
        let mut cab = vec![0u8; 64 * 1024];
        let n = std::fs::File::open(&p).and_then(|mut f| std::io::Read::read(&mut f, &mut cab)).map_err(es)?;
        let c = crate::remux::codec_avi(&cab[..n]).unwrap_or_else(|| "um codec desconhecido".into());
        return Err(format!("Este AVI usa {c}, que o motor do macOS não decodifica. Converter exigiria recodificar, e o Taliesin não recodifica."));
    }
    if e != "mkv" {
        return Err(format!("O Taliesin só converte MKV sem recodificar; .{e} não."));
    }
    let md = std::fs::metadata(&p).map_err(es)?;
    let mtime = md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    let dir = cache("remux");
    let chave = hash16(&format!("{}|{}|{mtime}", texto(&p), md.len()));
    let destino = dir.join(format!("{chave}.mp4"));
    let legendas = |d: &Path| -> Vec<String> {
        let mut v: Vec<String> = std::fs::read_dir(d)
            .map(|rd| rd.flatten().map(|x| x.path()).filter(|x| x.file_name().is_some_and(|n| n.to_string_lossy().starts_with(&format!("{chave}."))) && ext(x) == "srt").map(|x| texto(&x)).collect())
            .unwrap_or_default();
        v.sort();
        v
    };
    if destino.is_file() {
        let _ = filetime_agora(&destino);
        crate::midia::liberar(&destino);
        return Ok(Remux { mp4: texto(&destino), aviso: None, legendas: legendas(&dir) });
    }
    let cancelar = Arc::new(AtomicBool::new(false));
    if let Some(velho) = REMUX.lock().map_err(es)?.replace(cancelar.clone()) {
        velho.store(true, Ordering::Relaxed);
    }
    let (app2, orig, dest2) = (app.clone(), texto(&p), destino.clone());
    let r = tauri::async_runtime::spawn_blocking(move || {
        crate::remux::mkv_para_mp4(&p, &dest2, &|n| {
            let _ = app2.emit("tl-remux", serde_json::json!({ "path": orig, "p": n as f64 / 1000.0 }));
        }, &cancelar)
    })
    .await
    .map_err(es)?;
    limpar_remux(&dir, 2);
    let r = r?;
    crate::midia::liberar(&destino);
    Ok(Remux { mp4: texto(&destino), aviso: r.aviso, legendas: r.legendas })
}

#[tauri::command]
pub fn tl_remux_cancel() -> Result<(), String> {
    if let Some(c) = REMUX.lock().map_err(es)?.take() {
        c.store(true, Ordering::Relaxed);
    }
    Ok(())
}

fn filetime_agora(p: &Path) -> std::io::Result<()> {
    std::fs::File::options().append(true).open(p)?.set_modified(std::time::SystemTime::now())
}

/// Mantém só as `n` conversões mais recentes (e as legendas delas).
fn limpar_remux(dir: &Path, n: usize) {
    let mut mp4: Vec<(std::time::SystemTime, PathBuf)> = std::fs::read_dir(dir)
        .map(|rd| rd.flatten().map(|e| e.path()).filter(|p| ext(p) == "mp4").filter_map(|p| Some((std::fs::metadata(&p).ok()?.modified().ok()?, p))).collect())
        .unwrap_or_default();
    mp4.sort_by_key(|a| std::cmp::Reverse(a.0));
    for (_, p) in mp4.into_iter().skip(n) {
        let pre = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let _ = std::fs::remove_file(&p);
        if let Ok(rd) = std::fs::read_dir(dir) {
            for e in rd.flatten() {
                if e.file_name().to_string_lossy().starts_with(&format!("{pre}.")) {
                    let _ = std::fs::remove_file(e.path());
                }
            }
        }
    }
}

// ---------------------------------------------------------------- internet, só sob clique

fn cliente(state: &AppState) -> Result<reqwest::Client, String> {
    let mut cb = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent("ExcaliburOS-Taliesin/0.1 ( https://github.com/Malorgio/ExcaliburOs )");
    if state.tor_on.load(Ordering::Relaxed) {
        cb = cb.proxy(reqwest::Proxy::all(crate::tor::SOCKS_REMOTE_DNS).map_err(es)?);
    }
    cb.build().map_err(es)
}

async fn baixar(c: &reqwest::Client, url: &str, max: usize) -> Result<Option<Vec<u8>>, String> {
    let r = c.get(url).send().await.map_err(|_| "Sem conexão com o serviço.".to_string())?;
    if r.status().as_u16() == 404 {
        return Ok(None);
    }
    if !r.status().is_success() {
        return Err(format!("O serviço respondeu {}.", r.status().as_u16()));
    }
    let b = r.bytes().await.map_err(es)?;
    if b.len() > max {
        return Err("Resposta grande demais.".into());
    }
    Ok(Some(b.to_vec()))
}

#[derive(Serialize)]
pub struct Lancamento {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub year: Option<i64>,
    pub pais: String,
    /// miniatura (250 px) já no cache, para a prévia
    pub thumb: Option<String>,
}

/// Busca o álbum no MusicBrainz e as capas no Cover Art Archive (serviços abertos). Só roda pelo botão.
#[tauri::command]
pub async fn tl_online_capas(state: State<'_, AppState>, artist: String, album: String) -> Result<Vec<Lancamento>, String> {
    if album.trim().is_empty() {
        return Err("Preencha o álbum para buscar a capa.".into());
    }
    let c = cliente(&state)?;
    let q = format!("release:\"{}\"{}", album.replace('"', ""), if artist.trim().is_empty() { String::new() } else { format!(" AND artist:\"{}\"", artist.replace('"', "")) });
    let url = url::Url::parse_with_params("https://musicbrainz.org/ws/2/release/", &[("query", q.as_str()), ("fmt", "json"), ("limit", "8")]).map_err(es)?;
    let b = baixar(&c, url.as_str(), 2 * 1024 * 1024).await?.ok_or("Nada encontrado.")?;
    let v: Value = serde_json::from_slice(&b).map_err(es)?;
    let mut out = vec![];
    for r in v["releases"].as_array().cloned().unwrap_or_default() {
        let id = r["id"].as_str().unwrap_or_default().to_string();
        if id.is_empty() || !id.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '-') {
            continue;
        }
        let artista = r["artist-credit"].as_array().map(|a| a.iter().filter_map(|x| x["name"].as_str()).collect::<Vec<_>>().join(", ")).unwrap_or_default();
        out.push(Lancamento { title: r["title"].as_str().unwrap_or_default().into(), artist: artista, year: r["date"].as_str().and_then(ano_de), pais: r["country"].as_str().unwrap_or_default().into(), thumb: None, id });
    }
    let dir = cache("online");
    let futs = out.iter().map(|l| {
        let (c, f) = (c.clone(), dir.join(format!("{}-250.jpg", l.id)));
        let url = format!("https://coverartarchive.org/release/{}/front-250", l.id);
        async move {
            if f.is_file() {
                return Some(texto(&f));
            }
            let b = baixar(&c, &url, 4 * 1024 * 1024).await.ok().flatten()?;
            std::fs::write(&f, b).ok()?;
            Some(texto(&f))
        }
    });
    let thumbs = futures_util::future::join_all(futs).await;
    for (l, t) in out.iter_mut().zip(thumbs) {
        l.thumb = t;
    }
    Ok(out)
}

/// Baixa a capa escolhida (500 px) para o cache e devolve o caminho (a gravação é outro passo, com confirmação).
#[tauri::command]
pub async fn tl_online_capa(state: State<'_, AppState>, id: String) -> Result<String, String> {
    if id.is_empty() || !id.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '-') {
        return Err("Identificador inválido.".into());
    }
    let f = cache("online").join(format!("{id}-500.jpg"));
    if !f.is_file() {
        let b = baixar(&cliente(&state)?, &format!("https://coverartarchive.org/release/{id}/front-500"), 8 * 1024 * 1024).await?.ok_or("Esse lançamento não tem capa no arquivo aberto.")?;
        std::fs::write(&f, b).map_err(es)?;
    }
    Ok(texto(&f))
}

#[derive(Serialize)]
pub struct FilmeOnline {
    pub id: String,
    pub title: String,
    pub year: Option<i64>,
    pub genre: String,
    pub director: String,
    pub elenco: String,
    pub synopsis: String,
}

const FILMES: &[&str] = &["Q11424", "Q24869", "Q202866", "Q506240", "Q226730", "Q229390", "Q17123180", "Q93204", "Q319221", "Q1259759"];

fn ids_de(claims: &Value, prop: &str, max: usize) -> Vec<String> {
    claims[prop].as_array().map(|a| a.iter().filter_map(|x| x["mainsnak"]["datavalue"]["value"]["id"].as_str().map(String::from)).take(max).collect()).unwrap_or_default()
}

/// Dados de filme no Wikidata (aberto, sem chave): título, ano, gêneros, direção, elenco e descrição curta.
#[tauri::command]
pub async fn tl_online_filme(state: State<'_, AppState>, titulo: String, ano: Option<i64>) -> Result<Vec<FilmeOnline>, String> {
    if titulo.trim().is_empty() {
        return Err("Preencha o título para buscar.".into());
    }
    let c = cliente(&state)?;
    let api = "https://www.wikidata.org/w/api.php";
    let u = url::Url::parse_with_params(api, &[("action", "wbsearchentities"), ("search", titulo.trim()), ("language", "pt"), ("uselang", "pt"), ("type", "item"), ("limit", "12"), ("format", "json")]).map_err(es)?;
    let v: Value = serde_json::from_slice(&baixar(&c, u.as_str(), 2 << 20).await?.ok_or("Nada encontrado.")?).map_err(es)?;
    let ids: Vec<String> = v["search"].as_array().map(|a| a.iter().filter_map(|x| x["id"].as_str().map(String::from)).collect()).unwrap_or_default();
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let u = url::Url::parse_with_params(api, &[("action", "wbgetentities"), ("ids", &ids.join("|")), ("props", "labels|descriptions|claims"), ("languages", "pt|pt-br|en"), ("format", "json")]).map_err(es)?;
    let v: Value = serde_json::from_slice(&baixar(&c, u.as_str(), 8 << 20).await?.ok_or("Nada encontrado.")?).map_err(es)?;
    let rotulo = |e: &Value, k: &str| -> String {
        ["pt-br", "pt", "en"].iter().find_map(|l| e[k][l]["value"].as_str()).unwrap_or_default().to_string()
    };
    let mut achados = vec![];
    let mut refs: Vec<String> = vec![];
    for id in &ids {
        let e = &v["entities"][id];
        let tipos = ids_de(&e["claims"], "P31", 20);
        if !tipos.iter().any(|t| FILMES.contains(&t.as_str())) {
            continue;
        }
        let y = e["claims"]["P577"].as_array().and_then(|a| a.iter().find_map(|x| x["mainsnak"]["datavalue"]["value"]["time"].as_str())).and_then(|t| ano_de(t.trim_start_matches('+')));
        let (g, d, el) = (ids_de(&e["claims"], "P136", 4), ids_de(&e["claims"], "P57", 3), ids_de(&e["claims"], "P161", 8));
        refs.extend(g.iter().chain(&d).chain(&el).cloned());
        achados.push((id.clone(), rotulo(e, "labels"), y, g, d, el, rotulo(e, "descriptions")));
    }
    refs.sort();
    refs.dedup();
    let mut nomes: HashMap<String, String> = HashMap::new();
    for bloco in refs.chunks(50) {
        let u = url::Url::parse_with_params(api, &[("action", "wbgetentities"), ("ids", &bloco.join("|")), ("props", "labels"), ("languages", "pt|pt-br|en"), ("format", "json")]).map_err(es)?;
        if let Some(b) = baixar(&c, u.as_str(), 4 << 20).await? {
            let v: Value = serde_json::from_slice(&b).map_err(es)?;
            for id in bloco {
                nomes.insert(id.clone(), rotulo(&v["entities"][id], "labels"));
            }
        }
    }
    let juntar = |v: &[String]| v.iter().filter_map(|i| nomes.get(i).filter(|n| !n.is_empty()).cloned()).collect::<Vec<_>>().join(", ");
    let mut out: Vec<FilmeOnline> = achados
        .into_iter()
        .map(|(id, title, year, g, d, el, desc)| FilmeOnline { id, title, year, genre: juntar(&g), director: juntar(&d), elenco: juntar(&el), synopsis: desc })
        .collect();
    if let Some(a) = ano {
        out.sort_by_key(|f| f.year.map(|y| (y - a).abs()).unwrap_or(9999));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titulos_de_filmes() {
        assert_eq!(titulo_do_nome("The.Matrix.1999.1080p.BluRay.x264"), ("The Matrix".into(), Some(1999)));
        assert_eq!(titulo_do_nome("2001 Uma Odisseia no Espaço (1968)"), ("2001 Uma Odisseia no Espaço".into(), Some(1968)));
        assert_eq!(titulo_do_nome("Cidade de Deus"), ("Cidade de Deus".into(), None));
        assert_eq!(titulo_do_nome("Blade_Runner_2049_2017_2160p_HDR"), ("Blade Runner 2049".into(), Some(2017)));
        assert_eq!(titulo_do_nome("1917"), ("1917".into(), None));
        assert_eq!(titulo_da_faixa("01 - Garota de Ipanema"), "Garota de Ipanema");
        assert_eq!(titulo_da_faixa("7. Águas de Março"), "Águas de Março");
        assert_eq!(titulo_da_faixa("1999"), "1999");
        assert_eq!(titulo_da_faixa("01 Alfa"), "Alfa");
        assert_eq!(numero_e_titulo("03 Gama"), (Some(3), "Gama".into()));
        assert_eq!(numero_e_titulo("2049 Blade"), (None, "Blade".into()));
        assert_eq!(numero_e_titulo("1999"), (None, "1999".into()));
    }

    #[test]
    fn busca_sem_acento() {
        assert_eq!(dobrar("Águas de MARÇO"), "aguas de marco");
        let (w, a) = onde(&Filtro { kind: "audio".into(), q: "Ção 50%".into(), artist: "Elis".into(), ..Default::default() });
        assert!(w.starts_with("1 AND m.kind = ?"));
        assert_eq!(w.matches("m.busca LIKE").count(), 2);
        assert_eq!(a.len(), 5);
        let (w, _) = onde(&Filtro { kind: "video".into(), estado: "continuar".into(), ids: Some(vec![3, 4]), ..Default::default() });
        assert!(w.contains("h.pos") && w.contains("m.id IN (3,4)"));
        // por ids e sem tipo (a Nova): não restringe o tipo
        let (w, a) = onde(&Filtro { ids: Some(vec![1]), ..Default::default() });
        assert!(!w.contains("m.kind") && a.is_empty());
    }

    #[test]
    fn nfo_ida_e_volta() {
        let c = Campos { title: "O Auto da Compadecida".into(), synopsis: "João Grilo & Chicó".into(), year: Some(2000), genre: "Comédia, Aventura".into(), director: "Guel Arraes".into(), elenco: "Matheus Nachtergaele, Selton Mello".into(), rating: Some(8.7), ..Default::default() };
        let x = escrever_nfo(&c);
        assert!(x.contains("&amp;") && x.contains("<actor>"));
        assert_eq!(ler_nfo(&x), c);
        let k = ler_nfo("<movie><title>X</title><premiered>1994-06-10</premiered><ratings><rating><value>7,5</value></rating></ratings></movie>");
        assert_eq!((k.year, k.rating), (Some(1994), Some(7.5)));
    }

    #[test]
    fn m3u_ida_e_volta() {
        let s = m3u(&[ItemM3u { path: "/Música/a.mp3".into(), title: "Faixa A".into(), dur: 61.4 }, ItemM3u { path: "/Música/b.flac".into(), title: String::new(), dur: 0.0 }]);
        assert_eq!(s, "#EXTM3U\n#EXTINF:61,Faixa A\n/Música/a.mp3\n#EXTINF:-1,b\n/Música/b.flac\n");
        let v = ler_m3u("#EXTM3U\nsub/c.mp3\n\nhttp://x/y.mp3\n/abs/d.mp3\n", Path::new("/base"));
        assert_eq!(v, [PathBuf::from("/base/sub/c.mp3"), PathBuf::from("/abs/d.mp3")]);
        assert_eq!(lista("A, B;C / D|"), ["A", "B", "C", "D"]);
    }

    #[test]
    fn pastas_externas() {
        let h = Path::new("/Users/ana");
        assert!(externa_valida(Path::new("/Volumes/NAS/Filmes"), h));
        assert!(!externa_valida(Path::new("/"), h));
        assert!(!externa_valida(Path::new("/System/Library"), h));
        assert!(!externa_valida(Path::new("/private/var"), h));
        assert!(!externa_valida(Path::new("/Users/ana/.ssh"), h));
    }

    #[test]
    fn etiquetas_gravadas_e_lidas_de_volta() {
        // WAV mínimo (1 s de silêncio, 8 kHz, 8 bits): o lofty grava ID3v2 dentro dele
        let d = std::env::temp_dir().join(format!("tl-lib-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let f = d.join("01 - faixa.wav");
        let n = 8000u32;
        let mut w = b"RIFF".to_vec();
        w.extend_from_slice(&(36 + n).to_le_bytes());
        w.extend_from_slice(b"WAVEfmt ");
        w.extend_from_slice(&[16, 0, 0, 0, 1, 0, 1, 0]);
        w.extend_from_slice(&8000u32.to_le_bytes());
        w.extend_from_slice(&8000u32.to_le_bytes());
        w.extend_from_slice(&[1, 0, 8, 0]);
        w.extend_from_slice(b"data");
        w.extend_from_slice(&n.to_le_bytes());
        w.extend(std::iter::repeat_n(128u8, n as usize));
        std::fs::write(&f, &w).unwrap();
        let l = ler_arquivo(&f);
        assert_eq!(l.campos.title, "faixa");
        assert!((l.dur - 1.0).abs() < 0.05, "duração {}", l.dur);
        let c = Campos { title: "Garota de Ipanema".into(), artist: "Tom Jobim".into(), album_artist: "Vários".into(), album: "Bossa".into(), year: Some(1963), track: Some(3), disc: Some(1), genre: "MPB".into(), composer: "Vinicius".into(), ..Default::default() };
        let mut png = vec![];
        image::DynamicImage::new_rgb8(4, 4).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        gravar_nativo(&f, "audio", &c, Some(&png)).unwrap();
        let l = ler_arquivo(&f);
        assert_eq!(l.campos.title, c.title);
        assert_eq!(l.campos.artist, c.artist);
        assert_eq!(l.campos.album_artist, c.album_artist);
        assert_eq!((l.campos.year, l.campos.track, l.campos.disc), (Some(1963), Some(3), Some(1)));
        assert_eq!(l.campos.composer, "Vinicius");
        assert!(l.capa.is_some());
        // vídeo sem etiqueta gravável → .nfo ao lado
        let v = d.join("Filme.2010.mkv");
        std::fs::write(&v, b"x").unwrap();
        let aviso = gravar_nativo(&v, "video", &Campos { title: "Filme".into(), director: "Alguém".into(), ..Default::default() }, None).unwrap();
        assert!(aviso.contains(".nfo"));
        let l = ler_arquivo(&v);
        assert_eq!((l.campos.title.as_str(), l.campos.director.as_str(), l.campos.year, l.playable), ("Filme", "Alguém", Some(2010), 0));
        let _ = std::fs::remove_dir_all(d);
    }
}
