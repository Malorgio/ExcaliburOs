//! Livreiro: biblioteca de livros (EPUB e PDF) estilo Kindle. Os arquivos ficam onde estão; a biblioteca guarda a
//! referência, capa (miniatura), progresso, coleções e destaques no SQLite.
//! EPUB: lido aqui (zip + XML): metadados, capa, capítulos da espinha e sumário. Cada capítulo vai para a interface
//! com as imagens do próprio livro embutidas (data:) — a interface o mostra num iframe sem scripts e com CSP
//! que bloqueia qualquer carregamento externo.
use crate::db::with;
use crate::state::now_secs;
use base64::Engine;
use quick_xml::events::Event as XmlEvent;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS lv_books(id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, format TEXT NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL DEFAULT '',
  cover BLOB, collection TEXT NOT NULL DEFAULT '', progress REAL NOT NULL DEFAULT 0, position TEXT NOT NULL DEFAULT '', chapters INTEGER NOT NULL DEFAULT 0,
  added INTEGER NOT NULL, opened INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS lv_highlights(id INTEGER PRIMARY KEY, book INTEGER NOT NULL REFERENCES lv_books(id) ON DELETE CASCADE, chapter INTEGER NOT NULL,
  text TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT 'amarelo', ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lv_collections(name TEXT PRIMARY KEY, created INTEGER NOT NULL);
";

const MAX_BOOK: u64 = 400 * 1024 * 1024;

// ---------------------------------------------------------------- XML mínimo

#[derive(Debug, Default, Clone)]
pub(crate) struct Node {
    pub name: String,
    pub attrs: HashMap<String, String>,
    pub text: String,
    pub kids: Vec<Node>,
}
impl Node {
    fn find_all<'a>(&'a self, name: &str, out: &mut Vec<&'a Node>) {
        for k in &self.kids {
            if k.name == name {
                out.push(k);
            }
            k.find_all(name, out);
        }
    }
    fn all(&self, name: &str) -> Vec<&Node> {
        let mut v = Vec::new();
        self.find_all(name, &mut v);
        v
    }
    fn first(&self, name: &str) -> Option<&Node> {
        self.all(name).into_iter().next()
    }
    fn text_deep(&self) -> String {
        let mut s = self.text.clone();
        for k in &self.kids {
            s.push_str(&k.text_deep());
        }
        s
    }
}

/// Árvore com nomes locais (sem prefixo de namespace).
pub(crate) fn parse_xml(xml: &str) -> Node {
    let mut r = quick_xml::Reader::from_str(xml);
    r.config_mut().trim_text(false);
    let mut stack: Vec<Node> = vec![Node { name: "#doc".into(), ..Default::default() }];
    let local = |n: &[u8]| String::from_utf8_lossy(n).rsplit(':').next().unwrap_or("").to_string();
    let dec = r.decoder();
    let attrs = |e: &quick_xml::events::BytesStart| -> HashMap<String, String> {
        e.attributes().flatten().map(|a| (local(a.key.as_ref()), a.decode_and_unescape_value(dec).map(|v| v.into_owned()).unwrap_or_default())).collect()
    };
    loop {
        match r.read_event() {
            Ok(XmlEvent::Start(e)) => stack.push(Node { name: local(e.name().as_ref()), attrs: attrs(&e), ..Default::default() }),
            Ok(XmlEvent::Empty(e)) => {
                let n = Node { name: local(e.name().as_ref()), attrs: attrs(&e), ..Default::default() };
                if let Some(top) = stack.last_mut() {
                    top.kids.push(n);
                }
            }
            Ok(XmlEvent::End(_)) => {
                if stack.len() > 1 {
                    let n = stack.pop().unwrap_or_default();
                    if let Some(top) = stack.last_mut() {
                        top.kids.push(n);
                    }
                }
            }
            Ok(XmlEvent::Text(t)) => {
                if let Some(top) = stack.last_mut() {
                    top.text.push_str(&t.unescape().map(|s| s.into_owned()).unwrap_or_default());
                }
            }
            Ok(XmlEvent::CData(t)) => {
                if let Some(top) = stack.last_mut() {
                    top.text.push_str(&String::from_utf8_lossy(&t));
                }
            }
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
    }
    while stack.len() > 1 {
        let n = stack.pop().unwrap_or_default();
        if let Some(top) = stack.last_mut() {
            top.kids.push(n);
        }
    }
    stack.pop().unwrap_or_default()
}

// ---------------------------------------------------------------- EPUB

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Chapter {
    pub href: String,
    pub title: String,
}

#[derive(Debug, Clone)]
pub struct Epub {
    pub title: String,
    pub author: String,
    pub cover: Option<Vec<u8>>,
    pub chapters: Vec<Chapter>,
}

fn read_entry<R: std::io::Read + std::io::Seek>(z: &mut zip::ZipArchive<R>, name: &str) -> Option<Vec<u8>> {
    let mut f = z.by_name(name).ok()?;
    if f.size() > 64 * 1024 * 1024 {
        return None;
    }
    let mut v = Vec::new();
    f.read_to_end(&mut v).ok()?;
    Some(v)
}

/// Junta `base` + `rel` dentro do zip, resolvendo `./` e `../` (sem sair da raiz).
pub(crate) fn join_zip(base: &str, rel: &str) -> String {
    let rel = rel.split('#').next().unwrap_or("");
    let rel = percent_encoding::percent_decode_str(rel).decode_utf8_lossy().to_string();
    let mut parts: Vec<&str> = if rel.starts_with('/') { vec![] } else { base.split('/').filter(|s| !s.is_empty()).collect() };
    for seg in rel.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            s => parts.push(s),
        }
    }
    parts.join("/")
}

fn dir_of(p: &str) -> String {
    p.rsplit_once('/').map(|(d, _)| d.to_string()).unwrap_or_default()
}

/// Imagem que o app sabe mostrar (o conteúdo manda, não o tipo declarado).
fn e_imagem(b: &[u8]) -> bool {
    image::guess_format(b).is_ok_and(|f| f.can_read())
}

/// Muitos EPUB não declaram a capa direito. Na ordem: imagem chamada "cover"/"capa", a página indicada como capa no guia,
/// as três primeiras páginas do livro e, por fim, a maior imagem do arquivo. Enfeites pequenos (< 8 KB) não contam.
fn capa_provavel<R: std::io::Read + std::io::Seek>(z: &mut zip::ZipArchive<R>, opf: &Node, items: &HashMap<String, (String, String, String)>, base: &str) -> Option<Vec<u8>> {
    let mut imgs: Vec<&String> = items.iter().filter(|(_, v)| v.1.starts_with("image/")).map(|(_, v)| &v.0).collect();
    imgs.sort();
    let nomes = items.iter().filter(|(id, v)| {
        let n = format!("{} {}", id, v.0.rsplit('/').next().unwrap_or("")).to_lowercase();
        v.1.starts_with("image/") && (n.contains("cover") || n.contains("capa"))
    });
    let mut nomes: Vec<&String> = nomes.map(|(_, v)| &v.0).collect();
    nomes.sort_by_key(|h| (h.len(), h.to_string()));
    for h in nomes {
        if let Some(b) = read_entry(z, h).filter(|b| e_imagem(b)) {
            return Some(b);
        }
    }
    let guia = opf.all("reference").into_iter().filter(|r| r.attrs.get("type").is_some_and(|t| t.eq_ignore_ascii_case("cover"))).filter_map(|r| r.attrs.get("href")).map(|h| join_zip(base, h));
    let inicio = opf.all("itemref").into_iter().filter_map(|r| r.attrs.get("idref").and_then(|id| items.get(id))).map(|v| v.0.clone()).take(3);
    for pag in guia.chain(inicio).collect::<Vec<_>>() {
        let Some(raw) = read_entry(z, &pag) else { continue };
        let n = parse_xml(&String::from_utf8_lossy(&raw));
        let fontes = n.all("img").into_iter().filter_map(|i| i.attrs.get("src").cloned());
        let svg = n.all("image").into_iter().filter_map(|i| i.attrs.get("href").or_else(|| i.attrs.get("xlink:href")).cloned());
        for src in fontes.chain(svg).collect::<Vec<_>>() {
            if let Some(b) = read_entry(z, &join_zip(&dir_of(&pag), &src)).filter(|b| b.len() >= 8 * 1024 && e_imagem(b)) {
                return Some(b);
            }
        }
    }
    let maior = imgs.into_iter().filter_map(|h| z.by_name(h).ok().map(|f| (f.size(), h.clone()))).filter(|(t, _)| *t >= 8 * 1024).max()?;
    read_entry(z, &maior.1).filter(|b| e_imagem(b))
}

/// Primeira página do PDF, desenhada pelo próprio macOS sobre papel branco. Nos outros sistemas ainda não há quem desenhe.
#[cfg(target_os = "macos")]
fn capa_do_pdf(p: &Path) -> Option<Vec<u8>> {
    use objc2::AnyThread;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDictionary, NSString};
    let png = objc2::rc::autoreleasepool(|_| {
        let img = NSImage::initWithContentsOfFile(NSImage::alloc(), &NSString::from_str(&p.to_string_lossy()))?;
        let rep = NSBitmapImageRep::imageRepWithData(&*img.TIFFRepresentation()?)?;
        // SAFETY: dicionário de propriedades vazio é aceito para PNG.
        unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) }.map(|d| d.to_vec())
    })?;
    let mut im = image::load_from_memory(&png).ok()?.to_rgba8();
    for px in im.pixels_mut() {
        let a = px[3] as u16;
        for c in 0..3 {
            px[c] = ((px[c] as u16 * a + 255 * (255 - a)) / 255) as u8;
        }
        px[3] = 255;
    }
    let mut out = Vec::new();
    image::DynamicImage::ImageRgba8(im).write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png).ok()?;
    Some(out)
}
#[cfg(not(target_os = "macos"))]
fn capa_do_pdf(_: &Path) -> Option<Vec<u8>> {
    None
}

pub fn open_epub(bytes: &[u8]) -> Result<Epub, String> {
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|_| "Arquivo EPUB inválido.".to_string())?;
    let container = read_entry(&mut z, "META-INF/container.xml").ok_or("EPUB sem META-INF/container.xml.")?;
    let c = parse_xml(&String::from_utf8_lossy(&container));
    let opf_path = c.first("rootfile").and_then(|r| r.attrs.get("full-path")).cloned().ok_or("EPUB sem arquivo OPF.")?;
    let opf_raw = read_entry(&mut z, &opf_path).ok_or("OPF não encontrado no EPUB.")?;
    let opf = parse_xml(&String::from_utf8_lossy(&opf_raw));
    let base = dir_of(&opf_path);
    let title = opf.first("title").map(|n| n.text_deep().trim().to_string()).filter(|s| !s.is_empty()).unwrap_or_else(|| "Sem título".into());
    let author = opf.all("creator").iter().map(|n| n.text_deep().trim().to_string()).filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ");
    // manifesto
    let mut items: HashMap<String, (String, String, String)> = HashMap::new(); // id -> (href, media-type, properties)
    for it in opf.all("item") {
        if let (Some(id), Some(href)) = (it.attrs.get("id"), it.attrs.get("href")) {
            items.insert(id.clone(), (join_zip(&base, href), it.attrs.get("media-type").cloned().unwrap_or_default(), it.attrs.get("properties").cloned().unwrap_or_default()));
        }
    }
    // capa: EPUB3 (properties="cover-image") ou EPUB2 (<meta name="cover" content="id">)
    let cover_id = items.iter().find(|(_, v)| v.2.split_whitespace().any(|p| p == "cover-image")).map(|(k, _)| k.clone()).or_else(|| {
        opf.all("meta").into_iter().find(|m| m.attrs.get("name").map(String::as_str) == Some("cover")).and_then(|m| m.attrs.get("content").cloned())
    });
    let cover = cover_id.and_then(|id| items.get(&id).cloned()).filter(|(_, mt, _)| mt.starts_with("image/")).and_then(|(h, _, _)| read_entry(&mut z, &h));
    let cover = cover.filter(|b| e_imagem(b)).or_else(|| capa_provavel(&mut z, &opf, &items, &base));
    // sumário (nav.xhtml do EPUB3 ou toc.ncx do EPUB2): href → título
    let mut toc: HashMap<String, String> = HashMap::new();
    if let Some((nav, _, _)) = items.values().find(|v| v.2.split_whitespace().any(|p| p == "nav")).cloned() {
        if let Some(raw) = read_entry(&mut z, &nav) {
            let n = parse_xml(&String::from_utf8_lossy(&raw));
            for a in n.all("a") {
                if let Some(h) = a.attrs.get("href") {
                    toc.entry(join_zip(&dir_of(&nav), h)).or_insert_with(|| a.text_deep().split_whitespace().collect::<Vec<_>>().join(" "));
                }
            }
        }
    }
    if toc.is_empty() {
        if let Some((ncx, _, _)) = items.values().find(|v| v.1 == "application/x-dtbncx+xml").cloned() {
            if let Some(raw) = read_entry(&mut z, &ncx) {
                let n = parse_xml(&String::from_utf8_lossy(&raw));
                for p in n.all("navPoint") {
                    let label = p.first("text").map(|t| t.text_deep().trim().to_string()).unwrap_or_default();
                    if let Some(src) = p.first("content").and_then(|c| c.attrs.get("src")) {
                        toc.entry(join_zip(&dir_of(&ncx), src)).or_insert(label);
                    }
                }
            }
        }
    }
    let mut chapters = Vec::new();
    for (i, r) in opf.all("itemref").into_iter().enumerate() {
        if r.attrs.get("linear").map(String::as_str) == Some("no") {
            continue;
        }
        if let Some((href, mt, _)) = r.attrs.get("idref").and_then(|id| items.get(id)) {
            if mt.contains("html") {
                let t = toc.get(href).cloned().filter(|s| !s.is_empty()).unwrap_or_else(|| format!("Seção {}", i + 1));
                chapters.push(Chapter { href: href.clone(), title: t });
            }
        }
    }
    if chapters.is_empty() {
        return Err("O EPUB não tem capítulos legíveis.".into());
    }
    Ok(Epub { title, author, cover, chapters })
}

/// Imagens embutidas no capítulo: até aqui cada uma ia inteira (até 12 MB) como `data:` em base64, e um capítulo de
/// quadrinho ou livro ilustrado chegava a centenas de MB na interface, o que derrubava o WebView do Excalibur ao abrir o
/// livro. Agora a imagem pesada é reduzida (lado maior 1600 px, com limite de memória na decodificação) e o capítulo
/// tem teto total; o que passar do teto fica sem imagem em vez de travar.
const IMG_LEVE: usize = 400 * 1024;
const IMG_LADO: u32 = 1600;
const IMG_ORIGINAL_MAX: usize = 4 * 1024 * 1024;
const CAPITULO_MAX: usize = 40 * 1024 * 1024;

fn imagem_para_tela(b: Vec<u8>, mime: &'static str) -> Option<(Vec<u8>, &'static str)> {
    // leve, vetorial ou animada: vai como está
    if b.len() <= IMG_LEVE || mime == "image/svg+xml" || mime == "image/gif" {
        return (b.len() <= IMG_ORIGINAL_MAX).then_some((b, mime));
    }
    match reduzir(&b) {
        Some((r, m)) if r.len() < b.len() => Some((r, m)),
        _ => (b.len() <= IMG_ORIGINAL_MAX).then_some((b, mime)),
    }
}

fn reduzir(b: &[u8]) -> Option<(Vec<u8>, &'static str)> {
    let mut r = image::ImageReader::new(std::io::Cursor::new(b)).with_guessed_format().ok()?;
    let mut lim = image::Limits::default();
    lim.max_image_width = Some(16_000);
    lim.max_image_height = Some(16_000);
    lim.max_alloc = Some(256 * 1024 * 1024);
    r.limits(lim);
    let img = r.decode().ok()?;
    let img = if img.width() > IMG_LADO || img.height() > IMG_LADO { img.resize(IMG_LADO, IMG_LADO, image::imageops::FilterType::Triangle) } else { img };
    let mut out = Vec::new();
    if img.color().has_alpha() {
        img.write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png).ok()?;
        Some((out, "image/png"))
    } else {
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 82).encode_image(&img.to_rgb8()).ok()?;
        Some((out, "image/jpeg"))
    }
}

/// Corpo do capítulo pronto para o iframe sem scripts: só o <body>, imagens do livro como data:, sem <script>/<link>/<style>.
pub fn chapter_html(bytes: &[u8], epub: &Epub, index: usize) -> Result<String, String> {
    let ch = epub.chapters.get(index).ok_or("Capítulo inexistente.")?;
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let raw = read_entry(&mut z, &ch.href).ok_or("Capítulo não encontrado no EPUB.")?;
    let html = String::from_utf8_lossy(&raw).into_owned();
    let lower = html.to_ascii_lowercase();
    let body = match (lower.find("<body"), lower.rfind("</body>")) {
        (Some(s), Some(e)) if e > s => {
            // `lower` só troca letras ASCII, então os índices valem em `html`; o `>` da abertura pode cair depois do
            // `</body>` num capítulo malformado — aí fica o capítulo inteiro em vez de um corte impossível (que derrubava o app)
            let open_end = lower[s..].find('>').map(|i| s + i + 1).unwrap_or(s);
            if open_end <= e { html[open_end..e].to_string() } else { html.clone() }
        }
        _ => html,
    };
    // remove blocos perigosos ou que puxariam recursos (a CSP do iframe também bloqueia)
    let mut out = body;
    for tag in ["script", "style", "iframe", "object", "embed", "form", "video", "audio"] {
        let re = regex::Regex::new(&format!(r"(?is)<{tag}\b.*?</{tag}\s*>|<{tag}\b[^>]*/?>")).map_err(|e| e.to_string())?;
        out = re.replace_all(&out, "").into_owned();
    }
    let on = regex::Regex::new(r#"(?i)\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)"#).map_err(|e| e.to_string())?;
    out = on.replace_all(&out, "").into_owned();
    // imagens do próprio livro viram data:; externas somem
    let dir = dir_of(&ch.href);
    let mut embutido = 0usize; // bytes de imagem já postos neste capítulo
    let src = regex::Regex::new(r#"(?i)\b(src|xlink:href|href)\s*=\s*("([^"]*)"|'([^']*)')"#).map_err(|e| e.to_string())?;
    out = src
        .replace_all(&out, |c: &regex::Captures| {
            let attr = &c[1];
            let val = c.get(3).or_else(|| c.get(4)).map(|m| m.as_str()).unwrap_or("");
            let low = val.to_ascii_lowercase();
            if attr.eq_ignore_ascii_case("href") {
                // links: externos ficam marcados (a interface abre na Avalon); internos guardam o destino
                return if low.starts_with("http://") || low.starts_with("https://") { format!(r#"href="{val}" data-ext="1""#) } else if low.starts_with("javascript:") { String::new() } else { format!(r#"href="{}" data-int="1""#, join_zip(&dir, val)) };
            }
            if low.starts_with("data:image/") {
                return format!(r#"{attr}="{val}""#);
            }
            if low.contains(':') {
                return String::new(); // http(s), file:, javascript:…
            }
            let path = join_zip(&dir, val);
            let mime = match path.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
                "png" => "image/png",
                "gif" => "image/gif",
                "svg" => "image/svg+xml",
                "webp" => "image/webp",
                _ => "image/jpeg",
            };
            match read_entry(&mut z, &path).and_then(|b| imagem_para_tela(b, mime)) {
                Some((b, mime)) if embutido + b.len() <= CAPITULO_MAX => {
                    embutido += b.len();
                    format!(r#"{attr}="data:{mime};base64,{}""#, base64::engine::general_purpose::STANDARD.encode(b))
                }
                _ => String::new(),
            }
        })
        .into_owned();
    Ok(out)
}

// ---------------------------------------------------------------- biblioteca

#[derive(Serialize, Debug, Clone)]
pub struct Book {
    pub id: i64,
    pub path: String,
    pub format: String,
    pub title: String,
    pub author: String,
    pub cover: String,
    pub collection: String,
    pub progress: f64,
    pub position: String,
    pub chapters: i64,
    pub added: i64,
    pub opened: i64,
    pub missing: bool,
}

#[derive(Deserialize, Default)]
pub struct BookPatch {
    pub title: Option<String>,
    pub author: Option<String>,
    pub collection: Option<String>,
    pub progress: Option<f64>,
    pub position: Option<String>,
}

fn thumb(bytes: &[u8]) -> Option<Vec<u8>> {
    crate::mosaico::thumbnail(bytes).ok().map(|(t, _, _)| t)
}

fn clean(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string()
}

/// (formato, título, autor, miniatura da capa, número de capítulos)
type Described = (String, String, String, Option<Vec<u8>>, i64);

/// Lê um livro do disco (caminho já validado) e devolve os dados da biblioteca.
pub(crate) fn describe(p: &Path) -> Result<Described, String> {
    let ext = p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    let size = std::fs::metadata(p).map_err(|e| e.to_string())?.len();
    if size > MAX_BOOK {
        return Err("Livro grande demais (limite de 400 MB).".into());
    }
    let stem = p.file_stem().map(|s| s.to_string_lossy().replace(['_', '-'], " ")).unwrap_or_default();
    match ext.as_str() {
        "epub" => {
            let bytes = std::fs::read(p).map_err(|e| e.to_string())?;
            let e = open_epub(&bytes)?;
            Ok(("epub".into(), e.title, e.author, e.cover.as_deref().and_then(thumb), e.chapters.len() as i64))
        }
        "pdf" => {
            let mut head = [0u8; 5];
            std::fs::File::open(p).and_then(|mut f| f.read_exact(&mut head)).map_err(|e| e.to_string())?;
            if &head != b"%PDF-" {
                return Err("O arquivo não parece ser um PDF.".into());
            }
            Ok(("pdf".into(), stem.trim().to_string(), String::new(), capa_do_pdf(p).as_deref().and_then(thumb), 0))
        }
        _ => Err("O Livreiro abre EPUB e PDF.".into()),
    }
}

fn row(r: &rusqlite::Row) -> rusqlite::Result<Book> {
    let path: String = r.get(1)?;
    let cover: Option<Vec<u8>> = r.get(5)?;
    Ok(Book {
        id: r.get(0)?,
        missing: !Path::new(&path).exists(),
        path,
        format: r.get(2)?,
        title: r.get(3)?,
        author: r.get(4)?,
        cover: cover.filter(|c| !c.is_empty()).map(|c| format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(c))).unwrap_or_default(),
        collection: r.get(6)?,
        progress: r.get(7)?,
        position: r.get(8)?,
        chapters: r.get(9)?,
        added: r.get(10)?,
        opened: r.get(11)?,
    })
}
const COLS: &str = "id, path, format, title, author, cover, collection, progress, position, chapters, added, opened";

#[tauri::command]
pub fn lv_list(app: AppHandle) -> Result<Vec<Book>, String> {
    with(&app, |c| c.prepare(&format!("SELECT {COLS} FROM lv_books ORDER BY opened DESC, added DESC"))?.query_map([], row)?.collect())
}

/// Adiciona livros (caminhos via files::scoped). Devolve (adicionados, erros).
#[tauri::command]
pub async fn lv_add(app: AppHandle, paths: Vec<String>) -> Result<(usize, Vec<String>), String> {
    let mut ok = 0;
    let mut errs = Vec::new();
    for raw in paths.into_iter().take(2000) {
        let p = match crate::files::scoped(&raw) {
            Ok(p) => p,
            Err(e) => {
                errs.push(format!("{raw}: {e}"));
                continue;
            }
        };
        let pc = p.clone();
        let d = tauri::async_runtime::spawn_blocking(move || describe(&pc)).await.map_err(|e| e.to_string())?;
        match d {
            Ok((format, title, author, cover, chapters)) => {
                let path = p.to_string_lossy().into_owned();
                let r = with(&app, |c| {
                    c.execute(
                        "INSERT INTO lv_books(path, format, title, author, cover, chapters, added) VALUES(?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(path) DO NOTHING",
                        params![path, format, clean(&title, 300), clean(&author, 300), cover, chapters, now_secs() as i64],
                    )
                });
                match r {
                    Ok(1) => ok += 1,
                    Ok(_) => {}
                    Err(e) => errs.push(format!("{}: {e}", p.display())),
                }
            }
            Err(e) => errs.push(format!("{}: {e}", p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())),
        }
    }
    Ok((ok, errs))
}

/// Procura EPUB e PDF numa pasta (até 5 níveis).
#[tauri::command]
pub fn lv_scan(dir: String) -> Result<Vec<String>, String> {
    let root = crate::files::scoped(&dir)?;
    let mut out: Vec<PathBuf> = Vec::new();
    for e in walkdir::WalkDir::new(&root).max_depth(5).follow_links(false).into_iter().filter_entry(|e| !e.file_name().to_string_lossy().starts_with('.')).flatten() {
        let n = e.file_name().to_string_lossy().to_ascii_lowercase();
        if e.file_type().is_file() && (n.ends_with(".epub") || n.ends_with(".pdf")) {
            out.push(e.path().to_path_buf());
            if out.len() >= 2000 {
                break;
            }
        }
    }
    Ok(out.into_iter().map(|p| p.to_string_lossy().into_owned()).collect())
}

#[tauri::command]
pub fn lv_update(app: AppHandle, id: i64, patch: BookPatch) -> Result<(), String> {
    with(&app, |c| {
        if let Some(t) = &patch.title {
            c.execute("UPDATE lv_books SET title=?2 WHERE id=?1", params![id, clean(t, 300)])?;
        }
        if let Some(a) = &patch.author {
            c.execute("UPDATE lv_books SET author=?2 WHERE id=?1", params![id, clean(a, 300)])?;
        }
        if let Some(k) = &patch.collection {
            c.execute("UPDATE lv_books SET collection=?2 WHERE id=?1", params![id, clean(k, 80)])?;
        }
        if let Some(p) = patch.progress {
            c.execute("UPDATE lv_books SET progress=?2, opened=?3 WHERE id=?1", params![id, p.clamp(0.0, 1.0), now_secs() as i64])?;
        }
        if let Some(pos) = &patch.position {
            c.execute("UPDATE lv_books SET position=?2, opened=?3 WHERE id=?1", params![id, clean(pos, 200), now_secs() as i64])?;
        }
        Ok(())
    })
}

/// Procura a capa dos livros que entraram sem ela (PDF, ou EPUB que não a declara). Cada livro é tentado uma vez: quem não
/// tem imagem fica com a capa vazia (zero bytes) e não é lido de novo. Devolve quantas capas apareceram.
#[tauri::command]
pub async fn lv_capas(app: AppHandle) -> Result<usize, String> {
    let faltam: Vec<(i64, String)> = with(&app, |c| c.prepare("SELECT id, path FROM lv_books WHERE cover IS NULL")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect())?;
    let mut n = 0;
    for (id, path) in faltam {
        let Ok(p) = crate::files::scoped(&path) else { continue }; // fora do lugar agora: tenta de novo quando voltar
        let capa = tauri::async_runtime::spawn_blocking(move || describe(&p).ok().and_then(|d| d.3)).await.map_err(|e| e.to_string())?;
        n += usize::from(capa.is_some());
        with(&app, |c| c.execute("UPDATE lv_books SET cover=?2 WHERE id=?1 AND cover IS NULL", params![id, capa.unwrap_or_default()]))?;
    }
    Ok(n)
}

/// Troca a capa por uma imagem escolhida; sem `path`, volta à do arquivo.
#[tauri::command]
pub async fn lv_capa(app: AppHandle, id: i64, path: Option<String>) -> Result<(), String> {
    let capa = match path {
        Some(i) => {
            let i = crate::files::scoped(&i)?;
            if std::fs::metadata(&i).map_err(|e| e.to_string())?.len() > 40 * 1024 * 1024 {
                return Err("Imagem grande demais (limite de 40 MB).".into());
            }
            let b = std::fs::read(&i).map_err(|e| e.to_string())?;
            Some(thumb(&b).ok_or("Não consegui ler esta imagem.")?)
        }
        None => {
            let p = book_path(&app, id)?;
            tauri::async_runtime::spawn_blocking(move || describe(&p)).await.map_err(|e| e.to_string())??.3
        }
    };
    with(&app, |c| c.execute("UPDATE lv_books SET cover=?2 WHERE id=?1", params![id, capa.unwrap_or_default()]).map(|_| ()))
}

/// Tira da biblioteca (o arquivo não é apagado).
#[tauri::command]
pub fn lv_remove(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM lv_books WHERE id=?1", [id]).map(|_| ()))
}

fn book_path(app: &AppHandle, id: i64) -> Result<PathBuf, String> {
    let p: Option<String> = with(app, |c| c.query_row("SELECT path FROM lv_books WHERE id=?1", [id], |r| r.get(0)).optional())?;
    crate::files::scoped(&p.ok_or("Livro não encontrado na biblioteca.")?)
}

#[derive(Serialize)]
pub struct EpubInfo {
    pub title: String,
    pub author: String,
    pub chapters: Vec<Chapter>,
}

#[tauri::command]
pub async fn lv_epub_info(app: AppHandle, id: i64) -> Result<EpubInfo, String> {
    let p = book_path(&app, id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
        let e = open_epub(&bytes)?;
        Ok(EpubInfo { title: e.title, author: e.author, chapters: e.chapters })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn lv_epub_chapter(app: AppHandle, id: i64, index: usize) -> Result<String, String> {
    let p = book_path(&app, id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
        let e = open_epub(&bytes)?;
        chapter_html(&bytes, &e, index)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Highlight {
    #[serde(default)]
    pub id: i64,
    #[serde(default)]
    pub book: i64,
    pub chapter: i64,
    pub text: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub ts: i64,
}

#[tauri::command]
pub fn lv_highlights(app: AppHandle, book: i64) -> Result<Vec<Highlight>, String> {
    with(&app, |c| {
        c.prepare("SELECT id, book, chapter, text, note, color, ts FROM lv_highlights WHERE book=?1 ORDER BY chapter, id")?
            .query_map([book], |r| Ok(Highlight { id: r.get(0)?, book: r.get(1)?, chapter: r.get(2)?, text: r.get(3)?, note: r.get(4)?, color: r.get(5)?, ts: r.get(6)? }))?
            .collect()
    })
}

#[tauri::command]
pub fn lv_highlight_save(app: AppHandle, book: i64, h: Highlight) -> Result<i64, String> {
    let text = clean(&h.text, 4000);
    if text.is_empty() {
        return Err("Selecione um trecho.".into());
    }
    let color = if ["amarelo", "azul", "rosa", "laranja"].contains(&h.color.as_str()) { h.color.clone() } else { "amarelo".into() };
    let note = h.note.chars().take(4000).collect::<String>();
    with(&app, |c| {
        if h.id > 0 {
            c.execute("UPDATE lv_highlights SET note=?2, color=?3 WHERE id=?1", params![h.id, note, color]).map(|_| h.id)
        } else {
            c.execute("INSERT INTO lv_highlights(book, chapter, text, note, color, ts) VALUES(?1,?2,?3,?4,?5,?6)", params![book, h.chapter, text, note, color, now_secs() as i64])
                .map(|_| c.last_insert_rowid())
        }
    })
}

#[tauri::command]
pub fn lv_highlight_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM lv_highlights WHERE id=?1", [id]).map(|_| ()))
}

// ---------------------------------------------------------------- coleções (estante estilo Kindle)

/// Nome de coleção limpo: sem controles, 1–80 caracteres.
pub fn nome_colecao(s: &str) -> Result<String, String> {
    let n = clean(s, 80);
    if n.is_empty() {
        return Err("Dê um nome à coleção.".into());
    }
    Ok(n)
}

/// Coleções criadas pelo usuário + as que já estão em algum livro, em ordem alfabética.
#[tauri::command]
pub fn lv_collections(app: AppHandle) -> Result<Vec<String>, String> {
    let mut v: Vec<String> = with(&app, |c| {
        c.prepare("SELECT name FROM lv_collections UNION SELECT collection FROM lv_books WHERE collection <> ''")?
            .query_map([], |r| r.get(0))?
            .collect()
    })?;
    v.sort_by_key(|a| a.to_lowercase());
    v.dedup();
    Ok(v)
}

#[tauri::command]
pub fn lv_collection_create(app: AppHandle, name: String) -> Result<String, String> {
    let n = nome_colecao(&name)?;
    with(&app, |c| c.execute("INSERT OR IGNORE INTO lv_collections(name, created) VALUES(?1, ?2)", params![n, now_secs() as i64]))?;
    Ok(n)
}

/// Renomeia a coleção e leva os livros junto.
#[tauri::command]
pub fn lv_collection_rename(app: AppHandle, from: String, to: String) -> Result<String, String> {
    let n = nome_colecao(&to)?;
    with(&app, |c| {
        let tx = c.unchecked_transaction()?;
        tx.execute("DELETE FROM lv_collections WHERE name=?1", [&from])?;
        tx.execute("INSERT OR IGNORE INTO lv_collections(name, created) VALUES(?1, ?2)", params![n, now_secs() as i64])?;
        tx.execute("UPDATE lv_books SET collection=?2 WHERE collection=?1", params![from, n])?;
        tx.commit()
    })?;
    Ok(n)
}

/// Apaga a coleção; os livros continuam na biblioteca, sem coleção.
#[tauri::command]
pub fn lv_collection_delete(app: AppHandle, name: String) -> Result<(), String> {
    with(&app, |c| {
        let tx = c.unchecked_transaction()?;
        tx.execute("DELETE FROM lv_collections WHERE name=?1", [&name])?;
        tx.execute("UPDATE lv_books SET collection='' WHERE collection=?1", [&name])?;
        tx.commit()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn nome_de_colecao() {
        assert_eq!(nome_colecao("  Filosofia ").unwrap(), "Filosofia");
        assert!(nome_colecao("   ").is_err());
        assert!(nome_colecao("\u{7}").is_err());
        assert_eq!(nome_colecao(&"x".repeat(200)).unwrap().chars().count(), 80);
    }

    /// EPUB 3 mínimo com capa, nav, dois capítulos, imagem, script e link externo.
    pub(crate) fn sample_epub() -> Vec<u8> {
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(image::RgbImage::new(60, 90)).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        let mut buf = std::io::Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buf);
            let o = zip::write::SimpleFileOptions::default();
            let mut put = |n: &str, d: &[u8]| {
                z.start_file(n, o).unwrap();
                z.write_all(d).unwrap();
            };
            put("mimetype", b"application/epub+zip");
            put("META-INF/container.xml", br#"<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#);
            put("OEBPS/content.opf", br#"<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Dom Casmurro</dc:title><dc:creator>Machado de Assis</dc:creator></metadata>
              <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="text/c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/c2.xhtml" media-type="application/xhtml+xml"/>
              <item id="cov" href="img/capa.png" media-type="image/png" properties="cover-image"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>"#);
            put("OEBPS/nav.xhtml", br#"<html xmlns="http://www.w3.org/1999/xhtml"><body><nav><ol><li><a href="text/c1.xhtml">I. Do t&#237;tulo</a></li><li><a href="text/c2.xhtml#x">II. Do livro</a></li></ol></nav></body></html>"#);
            put("OEBPS/text/c1.xhtml", br#"<html><head><style>body{color:red}</style><script>alert(1)</script></head><body onload="x()"><h1>I</h1><p>Uma noite destas, <a href="https://exemplo.com">vindo</a> da cidade.</p><img src="../img/capa.png"/><img src="https://rastreador.example/p.gif"/><a href="c2.xhtml">seguir</a></body></html>"#);
            put("OEBPS/text/c2.xhtml", br#"<html><body><p>Agora que expliquei o t&#237;tulo.</p></body></html>"#);
            put("OEBPS/img/capa.png", &png);
            z.finish().unwrap();
        }
        buf.into_inner()
    }

    #[test]
    fn le_epub() {
        let b = sample_epub();
        let e = open_epub(&b).unwrap();
        assert_eq!((e.title.as_str(), e.author.as_str()), ("Dom Casmurro", "Machado de Assis"));
        assert_eq!(e.chapters.iter().map(|c| c.title.as_str()).collect::<Vec<_>>(), ["I. Do título", "II. Do livro"]);
        assert!(e.cover.is_some());
        assert!(open_epub(b"nao e zip").is_err());
    }

    #[test]
    fn capa_nao_declarada() {
        let mut img = image::RgbImage::new(120, 180);
        for (x, y, p) in img.enumerate_pixels_mut() {
            *p = image::Rgb([((x * 7) ^ (y * 13)) as u8, (x * y) as u8, (x + y * 3) as u8]);
        }
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(img).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        assert!(png.len() > 8 * 1024);
        // a capa só aparece como imagem da primeira página, por <img> ou por <svg><image xlink:href>
        for cap in [&br#"<html><body><img src="img/a.png"/></body></html>"#[..], br#"<html><body><svg><image xlink:href="img/a.png"/></svg></body></html>"#] {
            assert_eq!(open_epub(&epub_minimo(cap, &png)).unwrap().cover.as_deref(), Some(&png[..]));
        }
        assert!(open_epub(&epub_minimo(b"<html><body><p>a</p></body></html>", &png)).unwrap().cover.is_none());
        // enfeite pequeno não vira capa
        let mut pequena = Vec::new();
        image::DynamicImage::ImageRgb8(image::RgbImage::new(8, 8)).write_to(&mut std::io::Cursor::new(&mut pequena), image::ImageFormat::Png).unwrap();
        assert!(open_epub(&epub_minimo(br#"<html><body><img src="img/a.png"/></body></html>"#, &pequena)).unwrap().cover.is_none());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn capa_do_pdf_e_a_primeira_pagina() {
        // página A5 com metade de cima preta
        let corpo = "0 0 0 rg 0 298 420 297 re f";
        let mut pdf = String::from("%PDF-1.4\n");
        let mut pos = Vec::new();
        for o in ["<</Type/Catalog/Pages 2 0 R>>".to_string(), "<</Type/Pages/Kids[3 0 R]/Count 1>>".into(), "<</Type/Page/Parent 2 0 R/MediaBox[0 0 420 595]/Contents 4 0 R>>".into(), format!("<</Length {}>>stream\n{corpo}\nendstream", corpo.len())] {
            pos.push(pdf.len());
            pdf += &format!("{} 0 obj{o}endobj\n", pos.len());
        }
        let x = pdf.len();
        pdf += "xref\n0 5\n0000000000 65535 f \n";
        for p in pos {
            pdf += &format!("{p:010} 00000 n \n");
        }
        pdf += &format!("trailer<</Size 5/Root 1 0 R>>startxref\n{x}\n%%EOF");
        let arq = std::env::temp_dir().join(format!("exc-capa-{}.pdf", std::process::id()));
        std::fs::write(&arq, pdf).unwrap();
        let capa = describe(&arq).unwrap().3.expect("capa do PDF");
        let _ = std::fs::remove_file(&arq);
        let im = image::load_from_memory(&capa).unwrap().to_rgb8();
        let (w, h) = im.dimensions();
        assert!(h > w, "{w}x{h}");
        assert!(im.get_pixel(w / 2, h / 4)[0] < 40 && im.get_pixel(w / 2, h * 3 / 4)[0] > 220, "preto em cima, papel branco embaixo");
    }

    #[test]
    fn capitulo_seguro() {
        let b = sample_epub();
        let e = open_epub(&b).unwrap();
        let h = chapter_html(&b, &e, 0).unwrap();
        assert!(!h.contains("<script") && !h.contains("alert(1)") && !h.contains("<style"), "{h}");
        assert!(!h.contains("onload"), "atributos de evento saem");
        assert!(h.contains(r#"src="data:image/png;base64,"#), "imagem do livro embutida");
        assert!(!h.contains("rastreador.example"), "imagem externa sai");
        assert!(h.contains(r#"href="https://exemplo.com" data-ext="1""#));
        assert!(h.contains(r#"href="OEBPS/text/c2.xhtml" data-int="1""#), "{h}");
        assert!(chapter_html(&b, &e, 9).is_err());
    }

    /// EPUB de um capítulo só, com o HTML dado e uma imagem `img/a.png`.
    fn epub_minimo(cap: &[u8], png: &[u8]) -> Vec<u8> {
        let mut buf = std::io::Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buf);
            let o = zip::write::SimpleFileOptions::default();
            let mut put = |n: &str, d: &[u8]| {
                z.start_file(n, o).unwrap();
                z.write_all(d).unwrap();
            };
            put("META-INF/container.xml", br#"<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>"#);
            put("c.opf", br#"<package><metadata><title>X</title></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>"#);
            put("c.xhtml", cap);
            put("img/a.png", png);
            z.finish().unwrap();
        }
        buf.into_inner()
    }

    #[test]
    fn capitulo_malformado_nao_derruba() {
        // o primeiro `>` depois de `<body` está depois de `</body>`: antes, o corte html[open_end..e] entrava em pânico
        let b = epub_minimo(b"<p>a</p><body</body>", b"");
        let e = open_epub(&b).unwrap();
        assert!(chapter_html(&b, &e, 0).unwrap().contains("<p>a</p>"));
    }

    #[test]
    fn imagem_grande_vai_reduzida() {
        // 2400x1800 com ruído: o PNG passa de alguns MB e precisa chegar à tela reduzido
        let mut img = image::RgbImage::new(2400, 1800);
        for (x, y, p) in img.enumerate_pixels_mut() {
            *p = image::Rgb([((x * 7) ^ (y * 13)) as u8, (x * y) as u8, (x + y * 3) as u8]);
        }
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(img).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        assert!(png.len() > IMG_LEVE);
        let (r, mime) = imagem_para_tela(png.clone(), "image/png").unwrap();
        assert!(r.len() < png.len() && mime == "image/jpeg");
        let d = image::load_from_memory(&r).unwrap();
        assert_eq!((d.width(), d.height()), (1600, 1200));
        // o capítulo leva a versão reduzida
        let b = epub_minimo(br#"<body><img src="img/a.png"/></body>"#, &png);
        let e = open_epub(&b).unwrap();
        let h = chapter_html(&b, &e, 0).unwrap();
        assert!(h.contains("data:image/jpeg;base64,") && !h.contains("data:image/png"), "{}", h.len());
        // bytes que não são imagem e passam do limite não vão para a tela
        assert!(imagem_para_tela(vec![0u8; IMG_ORIGINAL_MAX + 1], "image/jpeg").is_none());
    }

    #[test]
    fn caminhos_no_zip() {
        assert_eq!(join_zip("OEBPS/text", "../img/a.png"), "OEBPS/img/a.png");
        assert_eq!(join_zip("OEBPS", "./c%201.xhtml#p"), "OEBPS/c 1.xhtml");
        assert_eq!(join_zip("a", "../../../../etc/passwd"), "etc/passwd", "não sai da raiz do zip");
    }
}
