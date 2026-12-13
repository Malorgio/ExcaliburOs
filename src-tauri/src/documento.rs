//! Escritório › Documento: modelo de documento (parágrafos, estilos, listas, tabelas, imagens, quebras)
//! e conversão de/para .docx (formato do Word) com `docx-rs`. A interface edita o modelo; o disco guarda .docx.
//!
//! Leitura: o `docx-rs` interpreta o arquivo e expõe uma árvore JSON estável, que percorremos aqui.
//! Escrita: montamos o .docx com o construtor da própria biblioteca (estilos de título e numeração inclusos,
//! para o Word reconhecer "Título 1", listas etc.).

use base64::Engine;
use docx_rs::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;

const BULLET_NUM: usize = 10;
const DECIMAL_NUM: usize = 11;
/// 1 px (96 dpi) em EMU (unidade de medida do Office).
const EMU_PER_PX: u32 = 9525;

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Doc {
    pub blocks: Vec<Block>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Block {
    P(Para),
    Table(TableB),
    Image(Img),
    PageBreak,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Para {
    /// "p" | "h1" | "h2" | "h3" | "quote"
    #[serde(default = "p_style")]
    pub style: String,
    /// "left" | "center" | "right" | "justify"
    #[serde(default = "left")]
    pub align: String,
    #[serde(default)]
    pub list: Option<ListInfo>,
    #[serde(default)]
    pub runs: Vec<RunB>,
}
fn p_style() -> String {
    "p".into()
}
fn left() -> String {
    "left".into()
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct ListInfo {
    pub ordered: bool,
    #[serde(default)]
    pub level: u8,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct RunB {
    pub text: String,
    #[serde(default)]
    pub b: bool,
    #[serde(default)]
    pub i: bool,
    #[serde(default)]
    pub u: bool,
    #[serde(default)]
    pub s: bool,
    /// "RRGGBB" sem #
    #[serde(default)]
    pub color: Option<String>,
    /// em pontos
    #[serde(default)]
    pub size: Option<f32>,
    #[serde(default)]
    pub font: Option<String>,
    #[serde(default)]
    pub link: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct TableB {
    pub rows: Vec<Vec<Cell>>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Cell {
    pub paras: Vec<Para>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Img {
    /// PNG/JPEG em base64 (sem o prefixo data:)
    pub data: String,
    pub width: u32,
    pub height: u32,
}

// ---------------------------------------------------------------- escrita (.docx)

fn style_id(s: &str) -> Option<&'static str> {
    match s {
        "h1" => Some("Heading1"),
        "h2" => Some("Heading2"),
        "h3" => Some("Heading3"),
        "quote" => Some("Quote"),
        _ => None,
    }
}

fn valid_hex(c: &str) -> bool {
    c.len() == 6 && c.chars().all(|x| x.is_ascii_hexdigit())
}

fn run_of(r: &RunB) -> Run {
    // "\n" dentro do run = quebra de linha (Shift+Enter), não um caractere solto
    let mut run = Run::new();
    for (i, part) in r.text.split('\n').enumerate() {
        if i > 0 {
            run = run.add_break(BreakType::TextWrapping);
        }
        if !part.is_empty() {
            run = run.add_text(part);
        }
    }
    if r.b {
        run = run.bold();
    }
    if r.i {
        run = run.italic();
    }
    if r.u {
        run = run.underline("single");
    }
    if r.s {
        run = run.strike();
    }
    if let Some(c) = r.color.as_deref().filter(|c| valid_hex(c)) {
        run = run.color(c);
    }
    if let Some(sz) = r.size.filter(|s| *s >= 1.0 && *s <= 400.0) {
        run = run.size((sz * 2.0).round() as usize); // meio-pontos
    }
    if let Some(f) = r.font.as_deref().filter(|f| !f.is_empty()) {
        run = run.fonts(RunFonts::new().ascii(f).hi_ansi(f).east_asia(f).cs(f));
    }
    run
}

fn para_of(p: &Para) -> Paragraph {
    let mut para = Paragraph::new();
    if let Some(sid) = style_id(&p.style) {
        para = para.style(sid);
    }
    para = para.align(match p.align.as_str() {
        "center" => AlignmentType::Center,
        "right" => AlignmentType::Right,
        "justify" => AlignmentType::Both,
        _ => AlignmentType::Left,
    });
    if let Some(l) = &p.list {
        let id = if l.ordered { DECIMAL_NUM } else { BULLET_NUM };
        para = para.numbering(NumberingId::new(id), IndentLevel::new(l.level.min(8) as usize));
    }
    for r in &p.runs {
        match r.link.as_deref().filter(|u| u.starts_with("http://") || u.starts_with("https://") || u.starts_with("mailto:")) {
            Some(url) => para = para.add_hyperlink(Hyperlink::new(url, HyperlinkType::External).add_run(run_of(r).style("Hyperlink"))),
            None => para = para.add_run(run_of(r)),
        }
    }
    para
}

fn numbering_levels(ordered: bool) -> AbstractNumbering {
    let mut a = AbstractNumbering::new(if ordered { DECIMAL_NUM } else { BULLET_NUM });
    for lvl in 0..9usize {
        let (fmt, text) = if ordered { ("decimal", format!("%{}.", lvl + 1)) } else { ("bullet", ["•", "◦", "▪"][lvl % 3].to_string()) };
        a = a.add_level(
            Level::new(lvl, Start::new(1), NumberFormat::new(fmt), LevelText::new(text), LevelJc::new("left"))
                .indent(Some(720 * (lvl as i32 + 1)), Some(SpecialIndentType::Hanging(360)), None, None),
        );
    }
    a
}

pub fn to_docx(doc: &Doc) -> Result<Vec<u8>, String> {
    let mut d = Docx::new()
        .add_style(Style::new("Heading1", StyleType::Paragraph).name("Heading 1").size(36).bold())
        .add_style(Style::new("Heading2", StyleType::Paragraph).name("Heading 2").size(30).bold())
        .add_style(Style::new("Heading3", StyleType::Paragraph).name("Heading 3").size(26).bold())
        .add_style(Style::new("Quote", StyleType::Paragraph).name("Quote").italic().color("595959"))
        .add_style(Style::new("Hyperlink", StyleType::Character).name("Hyperlink").color("0563C1").underline("single"))
        .add_abstract_numbering(numbering_levels(false))
        .add_numbering(Numbering::new(BULLET_NUM, BULLET_NUM))
        .add_abstract_numbering(numbering_levels(true))
        .add_numbering(Numbering::new(DECIMAL_NUM, DECIMAL_NUM));
    for b in &doc.blocks {
        d = match b {
            Block::P(p) => d.add_paragraph(para_of(p)),
            Block::PageBreak => d.add_paragraph(Paragraph::new().add_run(Run::new().add_break(BreakType::Page))),
            Block::Image(img) => {
                let bytes = base64::engine::general_purpose::STANDARD.decode(&img.data).map_err(|e| format!("Imagem inválida: {e}"))?;
                let w = img.width.clamp(8, 2000) * EMU_PER_PX;
                let h = img.height.clamp(8, 3000) * EMU_PER_PX;
                d.add_paragraph(Paragraph::new().add_run(Run::new().add_image(Pic::new(&bytes).size(w, h))))
            }
            Block::Table(t) => {
                let rows = t
                    .rows
                    .iter()
                    .map(|r| TableRow::new(r.iter().map(|c| c.paras.iter().fold(TableCell::new(), |cell, p| cell.add_paragraph(para_of(p)))).collect()))
                    .collect();
                d.add_table(Table::new(rows))
            }
        };
    }
    let mut buf = std::io::Cursor::new(Vec::new());
    d.build().pack(&mut buf).map_err(|e| e.to_string())?;
    Ok(buf.into_inner())
}

// ---------------------------------------------------------------- leitura (.docx)

struct Ctx<'a> {
    /// numId -> é numerada (true) ou marcador (false)
    ordered: std::collections::HashMap<u64, bool>,
    links: std::collections::HashMap<String, String>,
    images: std::collections::HashMap<String, &'a [u8]>,
}

fn style_from(id: &str) -> &'static str {
    let s = id.to_ascii_lowercase();
    let digit = s.chars().last().filter(|c| c.is_ascii_digit());
    if s == "title" || s == "titulo" || s == "título" {
        return "h1";
    }
    if s.starts_with("heading") || s.starts_with("ttulo") || s.starts_with("titulo") || s.starts_with("título") {
        return match digit { Some('1') => "h1", Some('2') => "h2", Some(_) => "h3", None => "h1" };
    }
    // o Word em pt-BR grava ids sem acento: "Citação" vira "Citao", "Título 1" vira "Ttulo1"
    if s.contains("quote") || s.contains("citação") || s.contains("citacao") || s.contains("citao") {
        return "quote";
    }
    "p"
}

fn run_props(rp: &Value) -> RunB {
    let flag = |k: &str| rp.get(k).map(|v| v.as_bool().unwrap_or(true)).unwrap_or(false);
    RunB {
        text: String::new(),
        b: flag("bold"),
        i: flag("italic"),
        u: rp.get("underline").and_then(Value::as_str).map(|u| u != "none").unwrap_or(false),
        s: flag("strike") || flag("dstrike"),
        color: rp.get("color").and_then(Value::as_str).filter(|c| valid_hex(c) && *c != "000000").map(|c| c.to_ascii_uppercase()),
        size: rp.get("sz").and_then(Value::as_f64).map(|v| (v / 2.0) as f32),
        font: rp.get("fonts").and_then(|f| f.get("ascii").or_else(|| f.get("hiAnsi"))).and_then(Value::as_str).map(String::from),
        link: None,
    }
}

/// Junta os textos de um run e devolve (run, quebra de página?, imagens encontradas).
fn read_run(run: &Value, link: Option<&str>, cx: &Ctx, imgs: &mut Vec<Img>) -> (Option<RunB>, bool) {
    let d = &run["data"];
    let mut r = run_props(&d["runProperty"]);
    r.link = link.map(String::from);
    let mut page_break = false;
    for ch in d["children"].as_array().into_iter().flatten() {
        match ch["type"].as_str() {
            Some("text") => r.text.push_str(ch["data"]["text"].as_str().unwrap_or("")),
            Some("tab") => r.text.push('\t'),
            Some("break") => {
                if ch["data"]["breakType"].as_str() == Some("page") {
                    page_break = true;
                } else {
                    r.text.push('\n');
                }
            }
            Some("drawing") => {
                let pic = &ch["data"]["data"];
                if let (Some(id), Some(size)) = (pic["id"].as_str(), pic["size"].as_array()) {
                    if let Some(bytes) = cx.images.get(id) {
                        let px = |i: usize| size.get(i).and_then(Value::as_u64).unwrap_or(914400) as u32 / EMU_PER_PX;
                        imgs.push(Img { data: base64::engine::general_purpose::STANDARD.encode(bytes), width: px(0).max(8), height: px(1).max(8) });
                    }
                }
            }
            _ => {}
        }
    }
    (if r.text.is_empty() { None } else { Some(r) }, page_break)
}

/// Um parágrafo do .docx pode virar parágrafo + imagens + quebra de página no nosso modelo.
fn read_para(p: &Value, cx: &Ctx) -> Vec<Block> {
    let d = &p["data"];
    let prop = &d["property"];
    let mut para = Para {
        style: prop["style"].as_str().map(style_from).unwrap_or("p").to_string(),
        align: match prop["alignment"].as_str() { Some("center") => "center", Some("right" | "end") => "right", Some("both" | "distribute") => "justify", _ => "left" }.into(),
        list: prop["numberingProperty"]["id"].as_u64().filter(|id| *id != 0).map(|id| ListInfo {
            ordered: *cx.ordered.get(&id).unwrap_or(&false),
            level: prop["numberingProperty"]["level"].as_u64().unwrap_or(0).min(8) as u8,
        }),
        runs: vec![],
    };
    let mut imgs = Vec::new();
    let mut page_break = prop["pageBreakBefore"].as_bool().unwrap_or(false);
    let mut out = Vec::new();
    if page_break {
        out.push(Block::PageBreak);
        page_break = false;
    }
    for ch in d["children"].as_array().into_iter().flatten() {
        match ch["type"].as_str() {
            Some("run") => {
                let (r, pb) = read_run(ch, None, cx, &mut imgs);
                para.runs.extend(r);
                page_break |= pb;
            }
            Some("hyperlink") => {
                let url = ch["data"]["rid"].as_str().and_then(|rid| cx.links.get(rid)).map(String::as_str);
                for r in ch["data"]["children"].as_array().into_iter().flatten() {
                    let (r, pb) = read_run(r, url, cx, &mut imgs);
                    para.runs.extend(r);
                    page_break |= pb;
                }
            }
            Some("insert") => {
                for r in ch["data"]["children"].as_array().into_iter().flatten() {
                    if r["type"].as_str() == Some("run") {
                        let (r, _) = read_run(r, None, cx, &mut imgs);
                        para.runs.extend(r);
                    }
                }
            }
            _ => {}
        }
    }
    let has_text = !para.runs.is_empty();
    if has_text || (imgs.is_empty() && !page_break) {
        out.push(Block::P(para));
    }
    out.extend(imgs.into_iter().map(Block::Image));
    if page_break {
        out.push(Block::PageBreak);
    }
    out
}

fn read_table(t: &Value, cx: &Ctx) -> Block {
    let rows = t["data"]["rows"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|row| {
            row["data"]["cells"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|cell| Cell {
                    paras: cell["data"]["children"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|c| c["type"].as_str() == Some("paragraph"))
                        .flat_map(|p| read_para(p, cx))
                        .filter_map(|b| if let Block::P(p) = b { Some(p) } else { None })
                        .collect(),
                })
                .collect()
        })
        .collect();
    Block::Table(TableB { rows })
}

pub fn from_docx(bytes: &[u8]) -> Result<Doc, String> {
    let d = read_docx(bytes).map_err(|e| format!("Não foi possível ler o .docx: {e}"))?;
    let v: Value = serde_json::from_str(&d.json()).map_err(|e| e.to_string())?;
    // numeração: numId -> abstractNumId -> formato do nível 0
    let mut abstract_fmt = std::collections::HashMap::new();
    for a in v["numberings"]["abstractNums"].as_array().into_iter().flatten() {
        let fmt = a["levels"].as_array().and_then(|l| l.first()).and_then(|l| l["format"].as_str()).unwrap_or("bullet");
        abstract_fmt.insert(a["id"].as_u64().unwrap_or(0), fmt != "bullet" && fmt != "none");
    }
    let mut ordered = std::collections::HashMap::new();
    for n in v["numberings"]["numberings"].as_array().into_iter().flatten() {
        let abs = n["abstractNumId"].as_u64().unwrap_or(0);
        ordered.insert(n["id"].as_u64().unwrap_or(0), *abstract_fmt.get(&abs).unwrap_or(&false));
    }
    let links = v["hyperlinks"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|h| Some((h.get(0)?.as_str()?.to_string(), h.get(1)?.as_str()?.to_string())))
        .collect();
    let images = d.images.iter().map(|(id, _, _, png)| (id.clone(), png.0.as_slice())).collect();
    let cx = Ctx { ordered, links, images };
    let mut blocks = Vec::new();
    for ch in v["document"]["children"].as_array().into_iter().flatten() {
        match ch["type"].as_str() {
            Some("paragraph") => blocks.extend(read_para(ch, &cx)),
            Some("table") => blocks.push(read_table(ch, &cx)),
            _ => {}
        }
    }
    Ok(Doc { blocks })
}

// ---------------------------------------------------------------- comandos

fn docx_path(path: &str) -> Result<std::path::PathBuf, String> {
    eh_docx(crate::files::scoped(path)?)
}
fn eh_docx(p: std::path::PathBuf) -> Result<std::path::PathBuf, String> {
    if !p.extension().map(|e| e.eq_ignore_ascii_case("docx")).unwrap_or(false) {
        return Err("O Documento abre e salva arquivos .docx.".into());
    }
    Ok(p)
}

/// Abre um .docx (mesma barreira de caminhos do Acervo) e devolve o modelo.
#[tauri::command]
pub async fn doc_open(path: String) -> Result<Doc, String> {
    let p = docx_path(&path)?;
    let bytes = tokio::fs::read(&p).await.map_err(|e| e.to_string())?;
    if bytes.len() > 200 * 1024 * 1024 {
        return Err("Arquivo grande demais (limite de 200 MB).".into());
    }
    tauri::async_runtime::spawn_blocking(move || from_docx(&bytes)).await.map_err(|e| e.to_string())?
}

/// Salva o modelo como .docx (gravação atômica).
#[tauri::command]
pub async fn doc_save(path: String, doc: Doc) -> Result<(), String> {
    let p = eh_docx(crate::files::scoped_gravar(&path)?)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || to_docx(&doc)).await.map_err(|e| e.to_string())??;
    let tmp = p.with_file_name(format!(".{}.excalibur-tmp", p.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()));
    tokio::fs::write(&tmp, bytes).await.map_err(|e| e.to_string())?;
    tokio::fs::rename(tmp, &p).await.map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct LoadedImage {
    pub data: String,
    pub mime: String,
}

/// Lê uma imagem local para inserir no documento (PNG/JPEG/GIF/WebP, até 20 MB).
#[tauri::command]
pub async fn doc_image(path: String) -> Result<LoadedImage, String> {
    let p = crate::files::scoped(&path)?;
    let ext = p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => return Err("Use uma imagem PNG, JPEG, GIF ou WebP.".into()),
    };
    let bytes = tokio::fs::read(&p).await.map_err(|e| e.to_string())?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("Imagem acima de 20 MB.".into());
    }
    Ok(LoadedImage { data: base64::engine::general_purpose::STANDARD.encode(bytes), mime: mime.into() })
}

/// Abre a impressão do sistema para a interface (o CSS de impressão mostra só a folha do documento);
/// no diálogo do macOS, "PDF" › "Salvar como PDF" gera o arquivo com a paginação certa.
#[tauri::command]
pub fn doc_print(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    app.get_webview("ui").ok_or("interface ausente")?.print().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(text: &str) -> RunB {
        RunB { text: text.into(), ..Default::default() }
    }

    fn sample() -> Doc {
        let png = base64::engine::general_purpose::STANDARD.encode([
            137u8, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 144, 119, 83, 222, 0, 0, 0, 12, 73, 68, 65, 84, 8, 215, 99, 248, 207,
            192, 0, 0, 3, 1, 1, 0, 24, 221, 141, 176, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
        ]);
        Doc {
            blocks: vec![
                Block::P(Para { style: "h1".into(), align: "center".into(), list: None, runs: vec![run("Relatório anual")] }),
                Block::P(Para {
                    style: "p".into(),
                    align: "justify".into(),
                    list: None,
                    runs: vec![
                        RunB { b: true, ..run("Negrito ") },
                        RunB { i: true, u: true, color: Some("C00000".into()), size: Some(14.0), font: Some("Georgia".into()), ..run("estilizado ") },
                        RunB { s: true, ..run("riscado\ncom quebra ") },
                        RunB { link: Some("https://example.com/".into()), ..run("um link") },
                    ],
                }),
                Block::P(Para { style: "p".into(), align: "left".into(), list: Some(ListInfo { ordered: false, level: 0 }), runs: vec![run("item com marcador")] }),
                Block::P(Para { style: "p".into(), align: "left".into(), list: Some(ListInfo { ordered: true, level: 1 }), runs: vec![run("item numerado, nível 2")] }),
                Block::PageBreak,
                Block::Table(TableB {
                    rows: vec![
                        vec![Cell { paras: vec![Para { runs: vec![RunB { b: true, ..run("Mês") }], ..Default::default() }] }, Cell { paras: vec![Para { runs: vec![run("Total")], ..Default::default() }] }],
                        vec![Cell { paras: vec![Para { runs: vec![run("Janeiro")], ..Default::default() }] }, Cell { paras: vec![Para { runs: vec![run("R$ 10,00")], ..Default::default() }] }],
                    ],
                }),
                Block::Image(Img { data: png, width: 120, height: 60 }),
                Block::P(Para { style: "quote".into(), align: "left".into(), list: None, runs: vec![run("Uma citação.")] }),
            ],
        }
    }

    fn norm(mut d: Doc) -> Doc {
        // células lidas vêm com estilo/alinhamento padrão preenchidos; o modelo de teste usa Default
        for b in &mut d.blocks {
            if let Block::Table(t) = b {
                for row in &mut t.rows {
                    for c in row {
                        for p in &mut c.paras {
                            p.style = "p".into();
                            p.align = "left".into();
                        }
                    }
                }
            }
        }
        d
    }

    #[test]
    fn docx_roundtrip_keeps_structure_and_formatting() {
        let original = sample();
        let bytes = to_docx(&original).unwrap();
        assert!(bytes.starts_with(b"PK"), "um .docx é um zip");
        let back = from_docx(&bytes).unwrap();
        assert_eq!(norm(back), norm(original));
    }

    #[test]
    fn reads_portuguese_word_styles_and_rejects_garbage() {
        assert_eq!(style_from("Ttulo1"), "h1");
        assert_eq!(style_from("Ttulo2"), "h2");
        assert_eq!(style_from("Heading3"), "h3");
        assert_eq!(style_from("Title"), "h1");
        assert_eq!(style_from("Citao"), "quote");
        assert_eq!(style_from("Normal"), "p");
        assert_eq!(style_from("IntenseQuote"), "quote");
        assert!(from_docx(b"isto nao e um docx").is_err());
    }

    #[test]
    fn unsafe_values_are_not_written() {
        let d = Doc {
            blocks: vec![Block::P(Para {
                runs: vec![RunB { color: Some("red\"/><x".into()), link: Some("javascript:alert(1)".into()), size: Some(9999.0), ..run("x") }],
                ..Default::default()
            })],
        };
        let back = from_docx(&to_docx(&d).unwrap()).unwrap();
        let Block::P(p) = &back.blocks[0] else { panic!() };
        assert_eq!(p.runs[0], run("x"), "cor, link javascript: e tamanho absurdo descartados");
    }
}
