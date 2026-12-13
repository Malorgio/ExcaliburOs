//! Escritório › Planilha: modelo de pasta de trabalho e conversão de/para .xlsx.
//!
//! Leitura: `calamine` (valores e fórmulas de .xlsx/.xlsm/.xls/.ods) + um leitor próprio de estilos
//! do .xlsx (negrito, itálico, sublinhado, cor, preenchimento, alinhamento, formato de número e
//! largura de coluna), porque o calamine não expõe estilos. Gravação: sempre .xlsx com
//! `rust_xlsxwriter`, com o resultado das fórmulas em cache (o Excel e o Quick Look mostram os
//! valores sem recalcular). O que o modelo não conhece (gráficos, tabelas dinâmicas, formatação
//! condicional, validação, mesclagem, macros, comentários) se perde ao salvar.

use calamine::{Data, Reader};
use rust_xlsxwriter::{Color, Format, FormatAlign, FormatUnderline, Formula, Workbook};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{Cursor, Read};

const MAX_BYTES: usize = 100 * 1024 * 1024;
const MAX_CELLS: usize = 2_000_000;
const MAX_ROWS: u32 = 1_048_576;
const MAX_COLS: u32 = 16_384;

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct Style {
    #[serde(default)]
    pub b: bool,
    #[serde(default)]
    pub i: bool,
    #[serde(default)]
    pub u: bool,
    /// "left" | "center" | "right"
    #[serde(default)]
    pub align: Option<String>,
    /// código de formato do Excel ("0.00", "dd/mm/yyyy", …); None = Geral
    #[serde(default)]
    pub fmt: Option<String>,
    /// "RRGGBB"
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub fill: Option<String>,
}

impl Style {
    fn is_default(&self) -> bool {
        *self == Style::default()
    }
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct CellB {
    pub r: u32,
    pub c: u32,
    /// número, texto, booleano ou null; em célula com fórmula, o último resultado calculado
    #[serde(default)]
    pub v: Value,
    /// fórmula sem o "=" inicial, nomes de função em inglês e "," como separador
    #[serde(default)]
    pub f: Option<String>,
    #[serde(default)]
    pub st: Option<Style>,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct ColW {
    pub c: u32,
    /// largura em caracteres, como o Excel
    pub width: f64,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct Sheet {
    pub name: String,
    #[serde(default)]
    pub cells: Vec<CellB>,
    #[serde(default)]
    pub cols: Vec<ColW>,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct Book {
    pub sheets: Vec<Sheet>,
}

// ---------------------------------------------------------------- utilidades

fn hex6(s: &str) -> Option<String> {
    let s = s.trim().trim_start_matches('#');
    // ARGB do Excel ("FFC00000") → RGB
    let s = if s.len() == 8 { &s[2..] } else { s };
    (s.len() == 6 && s.chars().all(|c| c.is_ascii_hexdigit())).then(|| s.to_ascii_uppercase())
}

fn clean_style(st: &Style) -> Style {
    Style {
        b: st.b,
        i: st.i,
        u: st.u,
        align: st.align.clone().filter(|a| matches!(a.as_str(), "left" | "center" | "right")),
        fmt: st.fmt.clone().filter(|f| !f.is_empty() && f.len() <= 200 && f != "General"),
        color: st.color.as_deref().and_then(hex6).filter(|c| c != "000000"),
        fill: st.fill.as_deref().and_then(hex6),
    }
}

/// Nome de aba válido no Excel: até 31 caracteres, sem []:*?/\ nem apóstrofo nas pontas, único.
fn sheet_name(raw: &str, idx: usize, used: &mut HashSet<String>) -> String {
    let base: String = raw.chars().filter(|c| !matches!(c, '[' | ']' | ':' | '*' | '?' | '/' | '\\')).collect();
    let base = base.trim().trim_matches('\'').trim();
    let base: String = if base.is_empty() { format!("Planilha{}", idx + 1) } else { base.chars().take(31).collect() };
    let mut name = base.clone();
    let mut n = 2;
    while used.contains(&name.to_lowercase()) {
        let suffix = format!(" ({n})");
        name = base.chars().take(31 - suffix.chars().count()).collect::<String>() + &suffix;
        n += 1;
    }
    used.insert(name.to_lowercase());
    name
}

/// "B12" → (11, 1), 0-based.
fn parse_ref(r: &str) -> Option<(u32, u32)> {
    let mut col: u32 = 0;
    let mut row: u32 = 0;
    let mut seen_digit = false;
    for ch in r.chars() {
        if ch == '$' {
            continue;
        }
        if ch.is_ascii_alphabetic() && !seen_digit {
            col = col.checked_mul(26)?.checked_add(ch.to_ascii_uppercase() as u32 - 'A' as u32 + 1)?;
        } else if ch.is_ascii_digit() {
            seen_digit = true;
            row = row.checked_mul(10)?.checked_add(ch as u32 - '0' as u32)?;
        } else {
            return None;
        }
    }
    (col > 0 && row > 0).then(|| (row - 1, col - 1))
}

fn num_text(n: f64) -> String {
    if n.fract() == 0.0 && n.abs() < 1e15 {
        format!("{}", n as i64)
    } else {
        n.to_string()
    }
}

// ---------------------------------------------------------------- gravação

fn format_of(st: &Style) -> Format {
    let mut f = Format::new();
    if st.b {
        f = f.set_bold();
    }
    if st.i {
        f = f.set_italic();
    }
    if st.u {
        f = f.set_underline(FormatUnderline::Single);
    }
    match st.align.as_deref() {
        Some("left") => f = f.set_align(FormatAlign::Left),
        Some("center") => f = f.set_align(FormatAlign::Center),
        Some("right") => f = f.set_align(FormatAlign::Right),
        _ => {}
    }
    if let Some(code) = &st.fmt {
        f = f.set_num_format(code.as_str());
    }
    if let Some(c) = st.color.as_deref().and_then(|c| u32::from_str_radix(c, 16).ok()) {
        f = f.set_font_color(Color::RGB(c));
    }
    if let Some(c) = st.fill.as_deref().and_then(|c| u32::from_str_radix(c, 16).ok()) {
        f = f.set_background_color(Color::RGB(c));
    }
    f
}

pub fn to_xlsx(book: &Book) -> Result<Vec<u8>, String> {
    let e = |x: rust_xlsxwriter::XlsxError| x.to_string();
    let mut wb = Workbook::new();
    let mut used = HashSet::new();
    if book.sheets.is_empty() {
        wb.add_worksheet();
    }
    for (k, sh) in book.sheets.iter().enumerate() {
        let ws = wb.add_worksheet();
        ws.set_name(sheet_name(&sh.name, k, &mut used)).map_err(e)?;
        for col in &sh.cols {
            if col.c < MAX_COLS && col.width.is_finite() && col.width > 0.0 && col.width <= 255.0 {
                ws.set_column_width(col.c as u16, col.width).map_err(e)?;
            }
        }
        for cell in &sh.cells {
            if cell.r >= MAX_ROWS || cell.c >= MAX_COLS {
                continue;
            }
            let st = cell.st.as_ref().map(clean_style).unwrap_or_default();
            let fmt = format_of(&st);
            let (r, c) = (cell.r, cell.c as u16);
            if let Some(f) = cell.f.as_deref().map(|f| f.trim().trim_start_matches('=')).filter(|f| !f.is_empty()) {
                let result = match &cell.v {
                    Value::Number(n) => num_text(n.as_f64().unwrap_or(0.0)),
                    Value::String(s) => s.clone(),
                    Value::Bool(b) => (if *b { "TRUE" } else { "FALSE" }).to_string(),
                    _ => String::new(),
                };
                ws.write_formula_with_format(r, c, Formula::new(f).set_result(result), &fmt).map_err(e)?;
                continue;
            }
            match &cell.v {
                Value::Number(n) => {
                    ws.write_number_with_format(r, c, n.as_f64().unwrap_or(0.0), &fmt).map_err(e)?;
                }
                Value::Bool(b) => {
                    ws.write_boolean_with_format(r, c, *b, &fmt).map_err(e)?;
                }
                Value::String(s) if !s.is_empty() => {
                    let s: String = s.chars().take(32_767).collect(); // limite do Excel por célula
                    ws.write_string_with_format(r, c, s, &fmt).map_err(e)?;
                }
                _ if !st.is_default() => {
                    ws.write_blank(r, c, &fmt).map_err(e)?;
                }
                _ => {}
            }
        }
    }
    wb.save_to_buffer().map_err(e)
}

// ---------------------------------------------------------------- leitura de estilos (.xlsx)

#[derive(Default, Clone)]
struct FontS {
    b: bool,
    i: bool,
    u: bool,
    color: Option<String>,
}

#[derive(Default)]
struct XfS {
    num_fmt: u32,
    font: usize,
    fill: usize,
    align: Option<String>,
}

#[derive(Default)]
struct SheetStyles {
    cells: HashMap<(u32, u32), Style>,
    cols: Vec<ColW>,
}

fn builtin_fmt(id: u32) -> Option<&'static str> {
    Some(match id {
        1 => "0",
        2 => "0.00",
        3 => "#,##0",
        4 => "#,##0.00",
        9 => "0%",
        10 => "0.00%",
        11 => "0.00E+00",
        14 => "dd/mm/yyyy",
        15 => "d-mmm-yy",
        16 => "d-mmm",
        17 => "mmm-yy",
        18 => "h:mm AM/PM",
        19 => "h:mm:ss AM/PM",
        20 => "h:mm",
        21 => "h:mm:ss",
        22 => "dd/mm/yyyy hh:mm",
        49 => "@",
        _ => return None,
    })
}

fn zip_text(z: &mut zip::ZipArchive<Cursor<&[u8]>>, name: &str) -> Option<String> {
    let mut f = z.by_name(name).ok()?;
    if f.size() > MAX_BYTES as u64 * 4 {
        return None;
    }
    let mut s = String::new();
    f.read_to_string(&mut s).ok()?;
    Some(s)
}

/// Atributos de um elemento como (nome local → valor).
fn attrs(e: &quick_xml::events::BytesStart) -> HashMap<String, String> {
    e.attributes()
        .flatten()
        .map(|a| {
            let key = String::from_utf8_lossy(a.key.as_ref()).to_string();
            let local = key.rsplit(':').next().unwrap_or(&key).to_string();
            let local = if key.starts_with("r:") || key.ends_with(":id") && local == "id" { format!("r:{local}") } else { local };
            (local, { let raw = String::from_utf8_lossy(&a.value).to_string(); quick_xml::escape::unescape(&raw).map(|v| v.to_string()).unwrap_or(raw) })
        })
        .collect()
}

fn local(e: &quick_xml::events::BytesStart) -> String {
    String::from_utf8_lossy(e.local_name().as_ref()).to_string()
}

#[derive(PartialEq, Clone, Copy)]
enum Ev {
    Open,
    Empty,
    Close,
}

/// Percorre o XML chamando `f(nome_local, atributos, evento)` (no fechamento, sem atributos).
fn walk(xml: &str, mut f: impl FnMut(&str, &HashMap<String, String>, Ev)) {
    use quick_xml::events::Event;
    let mut rd = quick_xml::Reader::from_str(xml);
    let none = HashMap::new();
    loop {
        match rd.read_event() {
            Ok(Event::Start(e)) => f(&local(&e), &attrs(&e), Ev::Open),
            Ok(Event::Empty(e)) => f(&local(&e), &attrs(&e), Ev::Empty),
            Ok(Event::End(e)) => f(&String::from_utf8_lossy(e.local_name().as_ref()), &none, Ev::Close),
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
    }
}

fn truthy(a: &HashMap<String, String>) -> bool {
    !matches!(a.get("val").map(|s| s.as_str()), Some("0" | "false" | "none"))
}

fn read_styles(bytes: &[u8]) -> Option<HashMap<String, SheetStyles>> {
    let mut z = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;

    // aba → arquivo
    let mut sheets: Vec<(String, String)> = Vec::new();
    walk(&zip_text(&mut z, "xl/workbook.xml")?, |n, a, _| {
        if n == "sheet" {
            if let (Some(name), Some(id)) = (a.get("name"), a.get("r:id")) {
                sheets.push((name.clone(), id.clone()));
            }
        }
    });
    let mut rels: HashMap<String, String> = HashMap::new();
    walk(&zip_text(&mut z, "xl/_rels/workbook.xml.rels")?, |n, a, _| {
        if n == "Relationship" {
            if let (Some(id), Some(t)) = (a.get("Id"), a.get("Target")) {
                let path = if let Some(abs) = t.strip_prefix('/') { abs.to_string() } else { format!("xl/{t}") };
                rels.insert(id.clone(), path);
            }
        }
    });

    // styles.xml
    let mut custom: HashMap<u32, String> = HashMap::new();
    let mut fonts: Vec<FontS> = Vec::new();
    let mut fills: Vec<Option<String>> = Vec::new();
    let mut xfs: Vec<XfS> = Vec::new();
    if let Some(xml) = zip_text(&mut z, "xl/styles.xml") {
        let mut section = String::new();
        let mut solid = false;
        walk(&xml, |n, a, ev| {
            if ev == Ev::Close {
                if n == section {
                    section.clear();
                }
                return;
            }
            match n {
                "numFmts" | "fonts" | "fills" | "cellXfs" | "cellStyleXfs" | "dxfs" | "cellStyles" if ev == Ev::Open => section = n.to_string(),
                "numFmt" if section == "numFmts" => {
                    if let (Some(id), Some(code)) = (a.get("numFmtId").and_then(|s| s.parse().ok()), a.get("formatCode")) {
                        custom.insert(id, code.clone());
                    }
                }
                "font" if section == "fonts" => fonts.push(FontS::default()),
                "b" if section == "fonts" => { if let Some(f) = fonts.last_mut() { f.b = truthy(a) } }
                "i" if section == "fonts" => { if let Some(f) = fonts.last_mut() { f.i = truthy(a) } }
                "u" if section == "fonts" => { if let Some(f) = fonts.last_mut() { f.u = truthy(a) } }
                "color" if section == "fonts" => {
                    if let Some(f) = fonts.last_mut() { f.color = a.get("rgb").and_then(|c| hex6(c)) }
                }
                "fill" if section == "fills" => { fills.push(None); solid = false; }
                "patternFill" if section == "fills" => solid = a.get("patternType").map(|p| p == "solid").unwrap_or(false),
                "fgColor" if section == "fills" && solid => {
                    if let Some(f) = fills.last_mut() { *f = a.get("rgb").and_then(|c| hex6(c)) }
                }
                "xf" if section == "cellXfs" => xfs.push(XfS {
                    num_fmt: a.get("numFmtId").and_then(|s| s.parse().ok()).unwrap_or(0),
                    font: a.get("fontId").and_then(|s| s.parse().ok()).unwrap_or(0),
                    fill: a.get("fillId").and_then(|s| s.parse().ok()).unwrap_or(0),
                    align: None,
                }),
                "alignment" if section == "cellXfs" => {
                    if let Some(x) = xfs.last_mut() {
                        x.align = a.get("horizontal").filter(|h| matches!(h.as_str(), "left" | "center" | "right")).cloned();
                    }
                }
                _ => {}
            }
        });
    }
    let font0 = fonts.first().cloned().unwrap_or_default();
    let xf_styles: Vec<Style> = xfs
        .iter()
        .map(|x| {
            let font = fonts.get(x.font).cloned().unwrap_or_default();
            let fmt = if x.num_fmt == 0 { None } else { custom.get(&x.num_fmt).cloned().or_else(|| builtin_fmt(x.num_fmt).map(String::from)) };
            clean_style(&Style {
                // negrito/itálico da fonte padrão da pasta não é formatação da célula
                b: font.b && !font0.b,
                i: font.i && !font0.i,
                u: font.u && !font0.u,
                align: x.align.clone(),
                fmt,
                color: font.color.filter(|c| Some(c) != font0.color.as_ref()),
                fill: fills.get(x.fill).cloned().flatten(),
            })
        })
        .collect();

    let mut out = HashMap::new();
    for (name, id) in sheets {
        let Some(path) = rels.get(&id) else { continue };
        let Some(xml) = zip_text(&mut z, path) else { continue };
        let mut st = SheetStyles::default();
        walk(&xml, |n, a, _| match n {
            "col" => {
                let min: u32 = a.get("min").and_then(|s| s.parse().ok()).unwrap_or(0);
                let max: u32 = a.get("max").and_then(|s| s.parse().ok()).unwrap_or(0);
                let width: f64 = a.get("width").and_then(|s| s.parse().ok()).unwrap_or(0.0);
                // faixas enormes (a planilha inteira) não viram uma entrada por coluna
                if min >= 1 && max >= min && max - min < 1024 && width > 0.0 {
                    // o arquivo guarda largura + margem interna (5 px em Calibri 11); a interface usa caracteres
                    let px = (width * 7.0).round();
                    let chars = if px > 12.0 { (px - 5.0) / 7.0 } else { px / 12.0 };
                    let chars = (chars * 100.0).round() / 100.0;
                    st.cols.extend((min - 1..max).map(|c| ColW { c, width: chars }));
                }
            }
            "c" => {
                if let (Some(rc), Some(s)) = (a.get("r").and_then(|r| parse_ref(r)), a.get("s").and_then(|s| s.parse::<usize>().ok())) {
                    if let Some(style) = xf_styles.get(s).filter(|s| !s.is_default()) {
                        st.cells.insert(rc, style.clone());
                    }
                }
            }
            _ => {}
        });
        out.insert(name, st);
    }
    Some(out)
}

// ---------------------------------------------------------------- leitura

fn date_fmt(serial: f64) -> &'static str {
    if serial.fract() == 0.0 {
        "dd/mm/yyyy"
    } else if serial < 1.0 {
        "hh:mm:ss"
    } else {
        "dd/mm/yyyy hh:mm"
    }
}

pub fn from_bytes(bytes: &[u8], xlsx: bool) -> Result<Book, String> {
    let mut wb = calamine::open_workbook_auto_from_rs(Cursor::new(bytes)).map_err(|e| format!("Não foi possível ler a planilha: {e}"))?;
    let mut styles = if xlsx { read_styles(bytes).unwrap_or_default() } else { HashMap::new() };
    let mut total = 0usize;
    let mut book = Book::default();
    for name in wb.sheet_names() {
        let range = wb.worksheet_range(&name).map_err(|e| format!("Aba “{name}”: {e}"))?;
        let mut cells: BTreeMap<(u32, u32), CellB> = BTreeMap::new();
        let mut date_cells: HashMap<(u32, u32), &'static str> = HashMap::new();
        if let Some((r0, c0)) = range.start() {
            for (r, c, d) in range.used_cells() {
                let (r, c) = (r0 + r as u32, c0 + c as u32);
                let v = match d {
                    Data::Int(i) => Value::from(*i),
                    Data::Float(f) => serde_json::Number::from_f64(*f).map(Value::Number).unwrap_or(Value::Null),
                    Data::String(s) => Value::String(s.clone()),
                    Data::Bool(b) => Value::Bool(*b),
                    Data::DateTime(dt) => {
                        let n = dt.as_f64();
                        date_cells.insert((r, c), date_fmt(n));
                        serde_json::Number::from_f64(n).map(Value::Number).unwrap_or(Value::Null)
                    }
                    Data::DateTimeIso(s) | Data::DurationIso(s) => Value::String(s.clone()),
                    Data::Error(e) => Value::String(e.to_string()),
                    Data::Empty => continue,
                };
                cells.insert((r, c), CellB { r, c, v, ..Default::default() });
            }
        }
        if let Ok(fr) = wb.worksheet_formula(&name) {
            if let Some((r0, c0)) = fr.start() {
                for (r, c, f) in fr.used_cells() {
                    if f.is_empty() {
                        continue;
                    }
                    let (r, c) = (r0 + r as u32, c0 + c as u32);
                    let f = f.trim_start_matches('=').replace("_xlfn.", "");
                    cells.entry((r, c)).or_insert_with(|| CellB { r, c, ..Default::default() }).f = Some(f);
                }
            }
        }
        let sheet_st = styles.remove(&name).unwrap_or_default();
        for ((r, c), st) in sheet_st.cells {
            cells.entry((r, c)).or_insert_with(|| CellB { r, c, ..Default::default() }).st = Some(st);
        }
        for ((r, c), fmt) in date_cells {
            if let Some(cell) = cells.get_mut(&(r, c)) {
                let st = cell.st.get_or_insert_with(Style::default);
                if st.fmt.is_none() {
                    st.fmt = Some(fmt.into());
                }
            }
        }
        total += cells.len();
        if total > MAX_CELLS {
            return Err(format!("Planilha grande demais (mais de {MAX_CELLS} células)."));
        }
        book.sheets.push(Sheet { name, cells: cells.into_values().collect(), cols: sheet_st.cols });
    }
    if book.sheets.is_empty() {
        book.sheets.push(Sheet { name: "Planilha1".into(), ..Default::default() });
    }
    Ok(book)
}

// ---------------------------------------------------------------- comandos

fn ext_of(p: &std::path::Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}

/// Abre .xlsx, .xlsm, .xls ou .ods.
#[tauri::command]
pub async fn sheet_open(path: String) -> Result<Book, String> {
    let p = crate::files::scoped(&path)?;
    let ext = ext_of(&p);
    if !matches!(ext.as_str(), "xlsx" | "xlsm" | "xls" | "ods") {
        return Err("Use uma planilha .xlsx, .xlsm, .xls ou .ods.".into());
    }
    let bytes = tokio::fs::read(&p).await.map_err(|e| e.to_string())?;
    if bytes.len() > MAX_BYTES {
        return Err("Arquivo grande demais (limite de 100 MB).".into());
    }
    let xlsx = matches!(ext.as_str(), "xlsx" | "xlsm");
    tauri::async_runtime::spawn_blocking(move || from_bytes(&bytes, xlsx)).await.map_err(|e| e.to_string())?
}

/// Salva como .xlsx (gravação atômica).
#[tauri::command]
pub async fn sheet_save(path: String, book: Book) -> Result<(), String> {
    let p = crate::files::scoped_gravar(&path)?;
    if ext_of(&p) != "xlsx" {
        return Err("A planilha é salva como .xlsx.".into());
    }
    let bytes = tauri::async_runtime::spawn_blocking(move || to_xlsx(&book)).await.map_err(|e| e.to_string())??;
    let tmp = p.with_file_name(format!(".{}.excalibur-tmp", p.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()));
    tokio::fs::write(&tmp, bytes).await.map_err(|e| e.to_string())?;
    tokio::fs::rename(tmp, &p).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cell(r: u32, c: u32, v: Value) -> CellB {
        CellB { r, c, v, ..Default::default() }
    }

    fn find(sh: &Sheet, r: u32, c: u32) -> &CellB {
        sh.cells.iter().find(|x| x.r == r && x.c == c).unwrap_or_else(|| panic!("célula {r},{c} ausente"))
    }

    #[test]
    fn ida_e_volta_valores_formulas_estilos_datas_larguras() {
        let bold = Style { b: true, fill: Some("FFFF00".into()), align: Some("center".into()), ..Default::default() };
        let money = Style { fmt: Some("\"R$\" #,##0.00".into()), color: Some("C00000".into()), i: true, u: true, ..Default::default() };
        let book = Book {
            sheets: vec![
                Sheet {
                    name: "Vendas/2026?".into(),
                    cells: vec![
                        CellB { st: Some(bold.clone()), ..cell(0, 0, Value::from("Mês")) },
                        cell(0, 1, Value::from("Valor")),
                        cell(1, 0, Value::from("Jan")),
                        CellB { st: Some(money.clone()), ..cell(1, 1, Value::from(1234.5)) },
                        cell(2, 0, Value::from("Fev")),
                        cell(2, 1, Value::from(10)),
                        CellB { f: Some("SUM(B2:B3)".into()), ..cell(3, 1, Value::from(1244.5)) },
                        CellB { f: Some("CONCAT(A2,\"-\",A3)".into()), ..cell(3, 0, Value::from("Jan-Fev")) },
                        cell(4, 0, Value::Bool(true)),
                        CellB { st: Some(Style { fmt: Some("dd/mm/yyyy".into()), ..Default::default() }), ..cell(5, 0, Value::from(46000)) },
                        CellB { st: Some(Style { fill: Some("DDEEFF".into()), ..Default::default() }), ..cell(6, 2, Value::Null) },
                    ],
                    cols: vec![ColW { c: 0, width: 20.0 }, ColW { c: 1, width: 9.0 }],
                },
                Sheet { name: "vendas2026".into(), cells: vec![cell(0, 0, Value::from(1))], cols: vec![] },
            ],
        };
        let bytes = to_xlsx(&book).expect("gravar");
        let back = from_bytes(&bytes, true).expect("ler");
        assert_eq!(back.sheets.len(), 2);
        let s = &back.sheets[0];
        assert_eq!(s.name, "Vendas2026");
        assert_eq!(back.sheets[1].name, "vendas2026 (2)");
        assert_eq!(find(s, 0, 0).v, Value::from("Mês"));
        assert_eq!(find(s, 0, 0).st.as_ref(), Some(&bold));
        assert_eq!(find(s, 1, 1).v.as_f64(), Some(1234.5));
        assert_eq!(find(s, 1, 1).st.as_ref(), Some(&money));
        assert_eq!(find(s, 3, 1).f.as_deref(), Some("SUM(B2:B3)"));
        assert_eq!(find(s, 3, 1).v.as_f64(), Some(1244.5));
        assert_eq!(find(s, 3, 0).f.as_deref(), Some("CONCAT(A2,\"-\",A3)"));
        assert_eq!(find(s, 3, 0).v, Value::from("Jan-Fev"));
        assert_eq!(find(s, 4, 0).v, Value::Bool(true));
        assert_eq!(find(s, 5, 0).v.as_f64(), Some(46000.0));
        assert_eq!(find(s, 5, 0).st.as_ref().and_then(|x| x.fmt.as_deref()), Some("dd/mm/yyyy"));
        assert_eq!(find(s, 6, 2).st.as_ref().and_then(|x| x.fill.as_deref()), Some("DDEEFF"));
        assert_eq!(s.cols, vec![ColW { c: 0, width: 20.0 }, ColW { c: 1, width: 9.0 }]);
    }

    #[test]
    fn nomes_de_aba() {
        let mut used = HashSet::new();
        assert_eq!(sheet_name("  ", 0, &mut used), "Planilha1");
        assert_eq!(sheet_name("'a[b]:c*d?e/f\\g'", 1, &mut used), "abcdefg");
        let long = "x".repeat(40);
        assert_eq!(sheet_name(&long, 2, &mut used).chars().count(), 31);
        assert_eq!(sheet_name(&long, 3, &mut used), format!("{} (2)", "x".repeat(27)));
    }

    #[test]
    fn valores_inseguros_e_limites() {
        assert_eq!(parse_ref("$AB$12"), Some((11, 27)));
        assert_eq!(parse_ref("A0"), None);
        assert_eq!(parse_ref("1A"), None);
        let st = clean_style(&Style { align: Some("justify".into()), color: Some("javascript:".into()), fill: Some("#abc".into()), fmt: Some("General".into()), ..Default::default() });
        assert!(st.is_default());
        // células fora do limite do Excel são ignoradas, não derrubam a gravação
        let book = Book { sheets: vec![Sheet { name: "A".into(), cells: vec![cell(MAX_ROWS, 0, Value::from(1)), cell(0, MAX_COLS, Value::from(1))], cols: vec![] }] };
        assert!(to_xlsx(&book).is_ok());
        assert!(from_bytes(b"isto nao e uma planilha", true).is_err());
    }
}
