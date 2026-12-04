//! Planilha: a sessão do motor (GridCraft, MIT/Apache-2.0) e o que a tela precisa para desenhar a grade.
use gridcraft_engine::{
    Selection, Session, cf::CfCache, display, numfmt,
    core::{CellRef, MAX_COLS, MAX_ROWS, RangeRef, Value},
    model::{BorderLine, BorderStyle, Color, HAlign, PatternType, Sheet, Style, Underline, VAlign, VertAlign, Workbook},
};
use serde_json::{Value as Json, json};
use std::{collections::HashMap, fmt::Write as _};

const MAX_CELULAS: usize = 20_000; // uma janela maior que isto é pedido errado, não tela

pub struct Planilha {
    s: Session,
}

impl Planilha {
    pub fn nova() -> Self {
        Planilha { s: Session::new() }
    }

    pub fn chamar(&mut self, metodo: &str, p: &Json) -> Result<Json, String> {
        match metodo {
            "comandos" => serde_json::to_value(self.s.commands()).map_err(|e| e.to_string()),
            "estado" => self.estado(),
            "janela" => self.janela(p),
            "celula" => self.celula(p),
            _ => self.s.execute(metodo, p.clone()).map_err(|e| e.to_string()),
        }
    }

    fn estado(&self) -> Result<Json, String> {
        let d = self.s.doc().map_err(|e| e.to_string())?;
        let atual = d.wb.active_sheet;
        let sh = d.wb.sheet(atual).ok_or("a pasta não tem planilhas")?;
        let usado = sh.used_range();
        Ok(json!({
            "titulo": d.title, "caminho": d.path, "revisao": d.revision,
            "alterado": !std::sync::Arc::ptr_eq(&d.wb, &d.saved),
            "abas": d.wb.sheets.iter().map(|s| json!({
                "nome": s.name, "cor": s.tab_color.and_then(|c| c.hex(&d.wb.theme)), "visivel": format!("{:?}", s.visibility) == "Visible",
            })).collect::<Vec<_>>(),
            "aba": atual,
            "selecao": sel(&d.selection),
            "congelado": sh.freeze, "zoom": sh.zoom, "grade": sh.show_gridlines, "titulos": sh.show_headings, "protegida": sh.is_protected(),
            "usado": usado.map(|r| [r.end.row, r.end.col]),
            "resumo": display::stats(sh, &d.selection.ranges),
            "desfazer": d.undo.last().map(|h| &h.label), "refazer": d.redo.last().map(|h| &h.label),
        }))
    }

    fn celula(&self, p: &Json) -> Result<Json, String> {
        let d = self.s.doc().map_err(|e| e.to_string())?;
        let sh = d.wb.sheet(d.wb.active_sheet).ok_or("sem planilha")?;
        let n = |k: &str, pad: u32| p[k].as_u64().and_then(|v| u32::try_from(v).ok()).unwrap_or(pad);
        let c = CellRef { row: n("l", d.selection.active.row).min(MAX_ROWS - 1), col: n("c", d.selection.active.col).min(MAX_COLS - 1) };
        let st = d.wb.styles.get(sh.style_id(c));
        Ok(json!({ "l": c.row, "c": c.col, "editar": display::edit_text(&d.wb, sh, c), "texto": display::cell_text(&d.wb, sh, c), "estilo": st }))
    }

    /// As células visíveis de um retângulo em pixels (96 dpi, sem zoom). Estilos iguais viram um índice só.
    fn janela(&self, p: &Json) -> Result<Json, String> {
        let d = self.s.doc().map_err(|e| e.to_string())?;
        let si = p["aba"].as_u64().map_or(d.wb.active_sheet, |v| v as usize);
        let wb: &Workbook = &d.wb;
        let sh = wb.sheet(si).ok_or("essa planilha não existe")?;
        let f = |k: &str| p[k].as_f64().filter(|v| v.is_finite()).unwrap_or(0.0).max(0.0);
        let (l0, c0) = (sh.row_at(f("y")), sh.col_at(f("x")));
        let (l1, c1) = (sh.row_at(f("y") + f("a")), sh.col_at(f("x") + f("w")));
        // linhas e colunas escondidas não contam: numa planilha filtrada a faixa pode ter milhares delas
        let linhas: Vec<u32> = (l0..=l1.min(MAX_ROWS - 1)).filter(|&l| sh.row_height(l) > 0.0).collect();
        let colunas: Vec<u32> = (c0..=c1.min(MAX_COLS - 1)).filter(|&c| sh.col_width(c) > 0.0).collect();
        if linhas.len().saturating_mul(colunas.len()) > MAX_CELULAS {
            return Err("área grande demais para uma tela".into());
        }
        let mut cf = CfCache::new();
        let (mut estilos, mut indice, mut celulas) = (Vec::<String>::new(), HashMap::<String, usize>::new(), Vec::new());
        for &l in &linhas {
            for &c in &colunas {
                let r = CellRef { row: l, col: c };
                let (css, extra, st) = aparencia(wb, si, sh, r, &mut cf);
                let v = sh.value(r);
                let larg = sh.merge_at(r).map_or(sh.col_width(c), |m| (m.start.col..=m.end.col).map(|k| sh.col_width(k)).sum());
                let (texto, cor, num) = if extra["esconde"] == true { Default::default() } else { texto(wb, sh, r, &v, &st, larg) };
                if css.is_empty() && texto.is_empty() && extra.is_null() {
                    continue;
                }
                let k = *indice.entry(css).or_insert_with_key(|k| {
                    estilos.push(k.clone());
                    estilos.len() - 1
                });
                let mut o = json!({ "l": l, "c": c, "t": texto, "e": k });
                if let Some(x) = cor { o["cor"] = json!(x); }
                if matches!(st.align.h, HAlign::General) {
                    match v {
                        Value::Bool(_) | Value::Error(_) => o["al"] = json!("center"),
                        _ if num => o["al"] = json!("right"),
                        _ => {}
                    }
                }
                if !extra.is_null() { o["x"] = extra; }
                if sh.comments.contains_key(&r) { o["nota"] = json!(true); }
                if sh.has_filter_button(r) { o["filtro"] = json!(true); }
                celulas.push(o);
            }
        }
        let area = RangeRef::new(CellRef { row: l0, col: c0 }, CellRef { row: l1, col: c1 });
        Ok(json!({
            "linhas": linhas.iter().map(|&l| json!([l, sh.row_top(l), sh.row_height(l)])).collect::<Vec<_>>(),
            "colunas": colunas.iter().map(|&c| json!([c, sh.col_left(c), sh.col_width(c)])).collect::<Vec<_>>(),
            "celulas": celulas, "estilos": estilos,
            "mesclas": sh.merges.iter().filter(|m| m.intersection(&area).is_some()).map(ret).collect::<Vec<_>>(),
        }))
    }
}

fn ret(r: &RangeRef) -> [u32; 4] {
    [r.start.row, r.start.col, r.end.row, r.end.col]
}
fn sel(s: &Selection) -> Json {
    json!({ "ativa": [s.active.row, s.active.col], "areas": s.ranges.iter().map(ret).collect::<Vec<_>>(), "nome": s.a1() })
}
fn hex([r, g, b]: [u8; 3]) -> String {
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// CSS da célula, o que não cabe em CSS (barra, ícone) e o estilo já somado (tabela + condicional).
fn aparencia(wb: &Workbook, si: usize, sh: &Sheet, c: CellRef, cf: &mut CfCache) -> (String, Json, Style) {
    let mut st = wb.styles.get(sh.style_id(c)).clone();
    if let Some(t) = sh.table_at(c) {
        let bordas = cf.table_edges(sh, t);
        st = gridcraft_engine::tables::table_cell_shown_style(wb, si, t, bordas, c);
    }
    let (mut extra, mut escala) = (Json::Null, None);
    if let Some(l) = cf.look(wb, si, c) {
        if let Some(d) = &l.style {
            if d.fill.pattern != PatternType::None { st.fill = d.fill; }
            if d.font.color != Color::Auto { st.font.color = d.font.color; }
            st.font.bold |= d.font.bold;
            st.font.italic |= d.font.italic;
            st.font.strike |= d.font.strike;
            if d.font.underline != Underline::None { st.font.underline = d.font.underline; }
            if d.num_fmt.as_str() != "General" { st.num_fmt = d.num_fmt.clone(); }
            for (a, b) in [(&mut st.borders.left, d.borders.left), (&mut st.borders.right, d.borders.right), (&mut st.borders.top, d.borders.top), (&mut st.borders.bottom, d.borders.bottom)] {
                if !b.is_none() { *a = b; }
            }
        }
        escala = l.scale_fill;
        if l.bar.is_some() || l.icon.is_some() || l.hide_value {
            extra = json!({ "barra": l.bar.map(|(f, cor, g)| json!([f, hex(cor), g])), "icone": l.icon, "esconde": l.hide_value });
        }
    }
    let mut s = String::new();
    let cor = |c: Color| c.resolve(&wb.theme);
    let fundo = escala.or(match st.fill.pattern {
        PatternType::None => None,
        PatternType::Solid => cor(st.fill.fg),
        _ => {
            let (f, b) = (cor(st.fill.fg).unwrap_or([0; 3]), cor(st.fill.bg).unwrap_or([255; 3]));
            Some(std::array::from_fn(|i| ((u16::from(f[i]) + u16::from(b[i]) * 3) / 4) as u8))
        }
    });
    if let Some(f) = fundo { let _ = write!(s, "background:{};", hex(f)); }
    let (pad, ft) = (Style::default(), &st.font);
    if ft.name != pad.font.name {
        // o nome vem do arquivo: só letras, números, espaço e hífen chegam ao CSS
        let nome: String = ft.name.chars().filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-')).collect();
        let _ = write!(s, "font-family:'{nome}',sans-serif;");
    }
    if ft.size != pad.font.size { let _ = write!(s, "font-size:{}pt;", ft.size); }
    if ft.bold { s += "font-weight:700;"; }
    if ft.italic { s += "font-style:italic;"; }
    if let Some(c) = cor(ft.color) { let _ = write!(s, "color:{};", hex(c)); }
    let sub = match ft.underline { Underline::None => "", Underline::Double | Underline::DoubleAccounting => "underline double", _ => "underline" };
    if ft.strike || !sub.is_empty() { let _ = write!(s, "text-decoration:{}{};", if ft.strike { "line-through " } else { "" }, sub); }
    match ft.vert { VertAlign::Superscript => s += "font-variant-position:super;", VertAlign::Subscript => s += "font-variant-position:sub;", VertAlign::Baseline => {} }
    let a = &st.align;
    match a.h {
        HAlign::General => {}
        HAlign::Left | HAlign::Fill => s += "text-align:left;",
        HAlign::Center | HAlign::CenterAcross => s += "text-align:center;",
        HAlign::Right => s += "text-align:right;",
        HAlign::Justify | HAlign::Distributed => s += "text-align:justify;",
    }
    match a.v { VAlign::Bottom => {} VAlign::Top => s += "--v:flex-start;", _ => s += "--v:center;" }
    if a.wrap || matches!(a.h, HAlign::Justify | HAlign::Distributed) { s += "white-space:pre-wrap;overflow-wrap:anywhere;"; }
    if a.indent > 0 { let _ = write!(s, "--recuo:{}px;", u32::from(a.indent) * 9); }
    if a.rotation == 255 { s += "--empilhado:1;"; } else if a.rotation != 0 { let _ = write!(s, "--giro:{}deg;", -a.rotation); }
    for (lado, b) in [("left", st.borders.left), ("right", st.borders.right), ("top", st.borders.top), ("bottom", st.borders.bottom)] {
        if !b.is_none() { let _ = write!(s, "border-{lado}:{};", borda(b, wb)); }
    }
    (s, extra, st)
}

fn borda(b: BorderLine, wb: &Workbook) -> String {
    let tipo = match b.style {
        BorderStyle::Double => "double",
        BorderStyle::Dotted | BorderStyle::Hair => "dotted",
        BorderStyle::None | BorderStyle::Thin | BorderStyle::Medium | BorderStyle::Thick => "solid",
        _ => "dashed",
    };
    format!("{}px {tipo} {}", b.style.width(), hex(b.color.resolve(&wb.theme).unwrap_or([0; 3])))
}

fn texto(wb: &Workbook, sh: &Sheet, c: CellRef, v: &Value, st: &Style, larg: f32) -> (String, Option<String>, bool) {
    if sh.show_formulas && let Some(f) = sh.cell(c).and_then(|x| x.formula.as_ref()) {
        return (format!("={}", f.text), None, false);
    }
    if !sh.show_zeros && v.as_f64() == Some(0.0) { return Default::default(); }
    if st.num_fmt.as_str() == "General" && let Value::Number(n) = v {
        let cabe = ((larg - 4.0) / (st.font.size * 0.66)).floor().max(1.0) as usize;
        return (numfmt::format_general_fit(*n, cabe.min(11)).unwrap_or_else(|| "#".repeat(cabe)), None, true);
    }
    let f = display::format(v, st.num_fmt.as_str(), wb);
    (f.text, f.color.and_then(|c| c.rgb()).map(hex), f.numeric)
}
