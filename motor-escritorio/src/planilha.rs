//! Planilha: a sessão do motor (GridCraft, MIT/Apache-2.0) e o que a tela precisa para desenhar a grade.
use gridcraft_engine::{
    Selection, Session, cf::CfCache, display, numfmt,
    core::{CellRef, MAX_COLS, MAX_ROWS, RangeRef, Value},
    model::{BorderLine, BorderStyle, Color, HAlign, NumFmt, PatternType, PivotFunc, PivotTable, ShapeKind, Sheet, Style, Underline, VAlign, VertAlign, Workbook},
};
use serde_json::{Value as Json, json};
use std::{collections::HashMap, fmt::Write as _};

const MAX_CELULAS: usize = 20_000; // uma janela maior que isto é pedido errado, não tela

pub struct Planilha {
    s: Session,
}

impl Planilha {
    pub fn nova() -> Self {
        let mut s = Session::new();
        s.prefs.user_name = "Você".into();
        Planilha { s }
    }

    pub fn chamar(&mut self, metodo: &str, p: &Json) -> Result<Json, String> {
        match metodo {
            "comandos" => serde_json::to_value(self.s.commands()).map_err(|e| e.to_string()),
            "estado" => self.estado(),
            "janela" => self.janela(p),
            "celula" => self.celula(p),
            "objetos" => self.objetos(),
            "tela" => self.tela(p),
            "filtro" => self.filtro(p),
            "funcoes" => Ok(gridcraft_engine::functions::all().iter().map(|f| json!([f.name, format!("{:?}", f.category), assinatura(f.signature), pt(crate::funcoes_pt::DESCRIPTIONS, f.description)])).collect()),
            "lugar" => self.lugar(p),
            // pasta nova: nome da planilha em português, sem contar como alteração
            "novo" => {
                self.s.execute("sheet.rename", json!({ "name": "Planilha1" })).map_err(|e| e.to_string())?;
                // as cores do Excalibur como tema: gráficos e tabelas novos já nascem com elas
                self.s.execute("pageLayout.themeColors", json!({ "colors": ["FFFFFF", "20242B", "E9EBEF", "34496A", "536F96", "C0704D", "6A9E5B", "7C5FA0", "D9A441", "4C9AA8", "3B6FB5", "7C5FA0"] })).map_err(|e| e.to_string())?;
                let d = self.s.doc_mut().map_err(|e| e.to_string())?;
                d.saved = d.wb.clone();
                d.undo.clear();
                Ok(Json::Null)
            }
            // quem assina os comentários
            "usuario" => { self.s.prefs.user_name = p["nome"].as_str().filter(|n| !n.trim().is_empty()).unwrap_or("Você").into(); Ok(Json::Null) }
            "notas" => {
                let d = self.s.doc().map_err(|e| e.to_string())?;
                let sh = d.wb.sheet(d.wb.active_sheet.get()).ok_or("sem planilha")?;
                Ok(sh.comments.iter().map(|(c, n)| json!({ "celula": RangeRef::cell(*c).to_string(), "autor": n.author, "texto": n.text, "respostas": n.replies, "conversa": n.threaded, "resolvido": n.resolved })).collect())
            }
            // como um valor fica num formato, para a caixa Formatar células
            "amostra" => {
                let d = self.s.doc().map_err(|e| e.to_string())?;
                let sh = d.wb.sheet(d.wb.active_sheet.get()).ok_or("sem planilha")?;
                let v = p["valor"].as_f64().map_or_else(|| sh.value(d.selection.active).clone(), Value::Number);
                let mut st = d.wb.styles.get(sh.style_id(d.selection.active)).clone();
                st.num_fmt = NumFmt::new(p["codigo"].as_str().unwrap_or("General"));
                Ok(texto(&d.wb, sh, CellRef { row: MAX_ROWS - 1, col: MAX_COLS - 1 }, &v, &st, 400.0).0.into())
            }
            _ => {
                // "seg, ter, qua" e "janeiro, fevereiro" também continuam ao arrastar a alça
                if metodo == "edit.autoFill" || metodo.contains("ill") && !metodo.starts_with("home") {
                    let wb = std::sync::Arc::make_mut(&mut self.s.doc_mut().map_err(|e| e.to_string())?.wb);
                    if wb.custom_lists.is_empty() { wb.custom_lists = LISTAS.iter().map(|l| l.split(' ').map(String::from).collect()).collect(); }
                }
                if metodo == "home.insertSheet" || metodo == "insert.pivotTable" || metodo.starts_with("insert.") && metodo.ends_with("hart") || metodo.starts_with("pivot.") { return self.em_portugues(metodo, p); }
                self.s.execute(metodo, p.clone()).map_err(|e| e.to_string())
            }
        }
    }

    /// Planilhas novas e tabelas dinâmicas saem com nomes em português, num passo só do Desfazer.
    fn em_portugues(&mut self, metodo: &str, p: &Json) -> Result<Json, String> {
        if matches!(metodo, "pivot.fields" | "pivot.fieldList" | "pivot.list") { return self.s.execute(metodo, p.clone()).map_err(|e| e.to_string()); }
        let havia: Vec<String> = self.s.doc().map_err(|e| e.to_string())?.wb.sheets.iter().map(|s| s.name.clone()).collect();
        self.s.grouped(metodo, |s| {
            let r = s.execute(metodo, p.clone())?;
            let novas: Vec<(usize, String)> = s.doc()?.wb.sheets.iter().enumerate().filter(|(_, x)| !havia.contains(&x.name) && x.name.starts_with("Sheet")).map(|(i, x)| (i, x.name.clone())).collect();
            for (i, _) in novas {
                let nome = (1..).map(|n| format!("Planilha{n}")).find(|n| s.doc().is_ok_and(|d| d.wb.sheet_index(n).is_none())).unwrap_or_default();
                s.execute("sheet.rename", json!({ "sheet": i, "name": nome }))?;
            }
            let wb = std::sync::Arc::make_mut(&mut s.doc_mut()?.wb);
            // o estilo 1 do Excel é em tons de cinza; gráfico novo usa as cores do tema
            let (aba, novo) = (wb.active_sheet.get(), r["chart"].as_u64());
            if let Some(g) = wb.sheet_mut(aba).filter(|_| metodo.starts_with("insert.")).and_then(|s| s.charts.iter_mut().find(|g| Some(u64::from(g.id)) == novo)) && g.style == 1 { g.style = 2; }
            let mut refazer = Vec::new();
            for i in 0..wb.sheets.len() {
                if wb.sheets[i].pivots.is_empty() { continue; }
                let Some(sh) = wb.sheet_mut(i) else { continue };
                for t in &mut sh.pivots { if rotulos(t) { refazer.push(t.id); } }
            }
            for id in refazer { s.execute("pivot.refresh", json!({ "pivot": id, "replace": true }))?; }
            Ok(r)
        }).map_err(|e| e.to_string())
    }

    fn estado(&self) -> Result<Json, String> {
        let d = self.s.doc().map_err(|e| e.to_string())?;
        let atual = d.wb.active_sheet.get();
        let sh = d.wb.sheet(atual).ok_or("a pasta não tem planilhas")?;
        let usado = sh.used_range();
        let caixa = |r: &RangeRef| {
            let (x, y) = (sh.col_left(r.start.col), sh.row_top(r.start.row));
            [x, y, sh.col_left(r.end.col + 1) - x, sh.row_top(r.end.row + 1) - y]
        };
        let ativa = sh.merge_at(d.selection.active).unwrap_or(RangeRef::cell(d.selection.active));
        let (fl, fc) = sh.freeze.unwrap_or((0, 0));
        let (ul, uc) = usado.map_or((0, 0), |r| (r.end.row, r.end.col));
        Ok(json!({
            "caixas": d.selection.ranges.iter().map(caixa).collect::<Vec<_>>(), "caixaAtiva": caixa(&ativa),
            "congeladoPx": [sh.row_top(fl), sh.col_left(fc)],
            "fim": [sh.row_top((ul + 60).min(MAX_ROWS)), sh.col_left((uc + 16).min(MAX_COLS))],
            "tabela": sh.table_at(d.selection.active).map(|t| &t.name),
            "dinamica": !sh.pivots.is_empty(),
            "titulo": d.title, "caminho": d.path, "revisao": d.revision,
            "alterado": !std::sync::Arc::ptr_eq(&d.wb, &d.saved),
            "abas": d.wb.sheets.iter().map(|s| json!({
                "nome": s.name, "cor": s.tab_color.and_then(|c| c.hex(&d.wb.theme)), "visivel": format!("{:?}", s.visibility) == "Visible",
            })).collect::<Vec<_>>(),
            "aba": atual,
            "selecao": sel(&d.selection),
            "congelado": sh.freeze, "zoom": sh.zoom, "grade": sh.show_gridlines, "titulos": sh.show_headings, "protegida": sh.is_protected(),
            "modo": format!("{:?}", sh.view), "mostraFormulas": sh.show_formulas, "filtrada": sh.autofilter.is_some(),
            "usado": usado.map(|r| [r.end.row, r.end.col]),
            "resumo": display::stats(sh, &d.selection.ranges),
            "desfazer": d.undo.last().map(|h| &h.label), "refazer": d.redo.last().map(|h| &h.label),
        }))
    }

    /// Tudo o que a tela precisa depois de uma ação, numa resposta só: estado, painéis e a célula ativa.
    fn tela(&self, p: &Json) -> Result<Json, String> {
        let paineis = p["paineis"].as_array().into_iter().flatten().take(4).map(|j| self.janela(j)).collect::<Result<Vec<_>, _>>()?;
        Ok(json!({ "estado": self.estado()?, "celula": self.celula(&Json::Null)?, "paineis": paineis }))
    }

    /// Posição em pixels de intervalos da planilha atual (setas, referências da fórmula, área copiada).
    fn lugar(&self, p: &Json) -> Result<Json, String> {
        let d = self.s.doc().map_err(|e| e.to_string())?;
        let sh = d.wb.sheet(d.wb.active_sheet.get()).ok_or("sem planilha")?;
        Ok(p["areas"].as_array().into_iter().flatten().take(200).map(|a| a.as_str().and_then(|t| RangeRef::parse(&t.replace('$', ""))).map(|r| {
            let (x, y) = (sh.col_left(r.start.col), sh.row_top(r.start.row));
            json!([x, y, sh.col_left((r.end.col + 1).min(MAX_COLS)) - x, sh.row_top((r.end.row + 1).min(MAX_ROWS)) - y])
        })).collect())
    }

    /// Valores da coluna filtrada, com o que está marcado. Com `marcados`, aplica o filtro.
    fn filtro(&mut self, p: &Json) -> Result<Json, String> {
        let e = |e: gridcraft_engine::EngineError| e.to_string();
        let n = |k: &str| p[k].as_u64().and_then(|v| u32::try_from(v).ok()).ok_or("falta a célula");
        let (l, c) = (n("l")?, n("c")?.min(MAX_COLS - 1));
        let letra = gridcraft_engine::core::col_to_letters(c);
        let dentro = |s: &Session| s.doc().ok().and_then(|d| d.wb.sheet(d.wb.active_sheet.get())).and_then(|sh| sh.autofilter.as_ref()).is_some_and(|f| c >= f.range.start.col && c <= f.range.end.col && l == f.range.start.row);
        if !dentro(&self.s) {
            // filtro de tabela: o motor só o cria quando alguém o usa
            self.s.execute("selection.set", json!({ "range": RangeRef::cell(CellRef { row: l + 1, col: c }).to_string() })).map_err(e)?;
            self.s.execute("data.filterBy", json!({ "column": letra, "clear": true })).map_err(e)?;
        }
        let d = self.s.doc().map_err(e)?;
        let op = gridcraft_engine::cmd::data::filter_choices(&d.wb, d.wb.active_sheet.get(), c);
        let Some(m) = p["marcados"].as_array() else { return Ok(op.iter().map(|o| json!([o.label, o.checked])).collect()) };
        let par = gridcraft_engine::cmd::data::filter_choices_params(&letra, &op.iter().zip(m).map(|(o, v)| (o, v == true)).collect::<Vec<_>>());
        self.s.execute("data.filterBy", par).map_err(e)
    }

    /// Gráficos (SVG), imagens, formas, segmentações e controles da planilha atual, com a posição em pixels.
    fn objetos(&self) -> Result<Json, String> {
        use base64::Engine as _;
        let d = self.s.doc().map_err(|e| e.to_string())?;
        let si = d.wb.active_sheet.get();
        let sh = d.wb.sheet(si).ok_or("sem planilha")?;
        let lugar = |a: &gridcraft_engine::model::Anchor| json!([sh.col_left(a.cell.col) + f64::from(a.dx), sh.row_top(a.cell.row) + f64::from(a.dy), a.width, a.height]);
        let cor = |c: Color| c.hex(&d.wb.theme);
        let mut v: Vec<Json> = sh.images.iter().map(|i| json!({
            "tipo": "image", "id": i.id, "lugar": lugar(&i.anchor), "alt": i.alt, "mime": i.mime,
            "dados": base64::engine::general_purpose::STANDARD.encode(i.data.as_slice()),
        })).collect();
        v.extend(sh.shapes.iter().map(|f| {
            let g = &f.format;
            let mut o = json!({
                "tipo": if matches!(f.kind, ShapeKind::Equation) { "equation" } else { "shape" }, "id": f.id, "lugar": lugar(&f.anchor),
                "forma": format!("{:?}", f.kind), "texto": f.text, "fundo": cor(f.fill), "linha": if g.no_line { None } else { cor(f.line) }, "giro": f.rotation,
                "letra": { "tamanho": g.font_size, "negrito": g.bold, "italico": g.italic, "fonte": g.font, "cor": g.text_color.and_then(cor),
                    "contorno": g.text_outline.and_then(|(c, w)| cor(c).map(|c| (c, w))), "sombra": g.text_shadow.and_then(cor),
                    "h": g.align.map(|a| format!("{a:?}")), "v": g.anchor.map(|a| format!("{a:?}")) },
            });
            match f.kind {
                ShapeKind::Ink => { o["pontos"] = json!(gridcraft_engine::cmd::draw::ink_points(f)); o["grossura"] = json!(gridcraft_engine::cmd::draw::ink_width(f)); }
                ShapeKind::Equation => o["svg"] = json!(crate::grafico::equacao(&f.text, f.format.font_size.unwrap_or(18.0))),
                _ => {}
            }
            o
        }));
        v.extend(sh.slicers.iter().map(|s| json!({
            "tipo": "slicer", "id": s.id, "lugar": lugar(&s.anchor), "titulo": s.caption, "colunas": s.columns,
            "filtrado": s.selected.is_some(), "itens": gridcraft_engine::cmd::slicer::slicer_items(&d.wb, si, s),
        })));
        v.extend(sh.controls.iter().map(|c| json!({
            "tipo": "control", "id": c.id, "lugar": lugar(&c.anchor), "forma": format!("{:?}", c.kind), "texto": c.text,
            "valor": c.value, "min": c.min, "max": c.max, "passo": c.step, "deitado": c.horizontal,
        })));
        v.extend(sh.charts.iter().filter_map(|c| Some(json!({ "tipo": "chart", "id": c.id, "lugar": lugar(&c.anchor), "svg": crate::grafico::svg(&d.wb, si, c)? }))));
        Ok(Json::Array(v))
    }

    fn celula(&self, p: &Json) -> Result<Json, String> {
        let d = self.s.doc().map_err(|e| e.to_string())?;
        let sh = d.wb.sheet(d.wb.active_sheet.get()).ok_or("sem planilha")?;
        let n = |k: &str, pad: u32| p[k].as_u64().and_then(|v| u32::try_from(v).ok()).unwrap_or(pad);
        let c = CellRef { row: n("l", d.selection.active.row).min(MAX_ROWS - 1), col: n("c", d.selection.active.col).min(MAX_COLS - 1) };
        let st = d.wb.styles.get(sh.style_id(c));
        Ok(json!({ "l": c.row, "c": c.col, "editar": editar(&d.wb, sh, c, st), "texto": display::cell_text(&d.wb, sh, c), "estilo": st,
            "nota": sh.comments.get(&c).map(|n| json!({ "autor": n.author, "texto": n.text, "respostas": n.replies, "resolvido": n.resolved, "conversa": n.threaded })),
            "link": sh.hyperlinks.get(&c).map(|l| &l.target),
            "validacao": sh.validations.iter().find(|v| v.ranges.iter().any(|r| r.contains(c))).map(|v| json!({
                "lista": v.in_cell_dropdown && format!("{:?}", v.kind) == "List", "titulo": v.input_title, "mensagem": if v.show_input { v.input_message.as_str() } else { "" },
            })),
        }))
    }

    /// As células visíveis de um retângulo em pixels (96 dpi, sem zoom). Estilos iguais viram um índice só.
    fn janela(&self, p: &Json) -> Result<Json, String> {
        let d = self.s.doc().map_err(|e| e.to_string())?;
        let si = p["aba"].as_u64().map_or(d.wb.active_sheet.get(), |v| v as usize);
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
        let area = RangeRef::new(CellRef { row: l0, col: c0 }, CellRef { row: l1, col: c1 });
        let mut desenha = |r: CellRef, cf: &mut CfCache| -> Option<Json> {
            let (css, extra, st) = aparencia(wb, si, sh, r, cf);
            let v = sh.value(r);
            let larg = sh.merge_at(r).map_or(sh.col_width(r.col), |m| (m.start.col..=m.end.col).map(|k| sh.col_width(k)).sum());
            let (texto, cor, num) = if extra["esconde"] == true { Default::default() } else { texto(wb, sh, r, &v, &st, larg) };
            let mini = sh.sparklines.iter().find(|s| s.cell == r).and_then(|s| crate::grafico::mini(wb, si, s, larg, sh.row_height(r.row)));
            let imagem = sh.cell_pictures.get(&r);
            if css.is_empty() && texto.is_empty() && extra.is_null() && mini.is_none() && imagem.is_none() && !sh.comments.contains_key(&r) && !sh.has_filter_button(r) {
                return None;
            }
            let k = *indice.entry(css).or_insert_with_key(|k| {
                estilos.push(k.clone());
                estilos.len() - 1
            });
            let mut o = json!({ "l": r.row, "c": r.col, "t": texto, "e": k });
            if let Some(m) = sh.merge_at(r) {
                let (x, y) = (sh.col_left(m.start.col), sh.row_top(m.start.row));
                o["m"] = json!([x, y, sh.col_left(m.end.col + 1) - x, sh.row_top(m.end.row + 1) - y]);
            }
            if let Some(x) = cor { o["cor"] = json!(x); }
            if matches!(st.align.h, HAlign::General) {
                match v {
                    Value::Bool(_) | Value::Error(_) => o["al"] = json!("center"),
                    _ if num => o["al"] = json!("right"),
                    _ => {}
                }
            }
            if st.num_fmt.as_str() == "checkbox" { o["marca"] = json!(matches!(v, Value::Bool(true))); }
            if let Some(i) = imagem {
                use base64::Engine as _;
                o["img"] = json!([i.mime, base64::engine::general_purpose::STANDARD.encode(&i.data), i.alt]);
            }
            if !extra.is_null() { o["x"] = extra; }
            if let Some(s) = mini { o["mini"] = json!(s); }
            if let Some(n) = sh.comments.get(&r) { o["nota"] = json!(if n.threaded { "conversa" } else { "nota" }); }
            if sh.has_filter_button(r) { o["filtro"] = json!(true); }
            if sh.hyperlinks.contains_key(&r) { o["link"] = json!(true); }
            Some(o)
        };
        for &l in &linhas {
            for &c in &colunas {
                let r = CellRef { row: l, col: c };
                let mescla = sh.merge_at(r);
                if mescla.is_some_and(|m| m.start != r) { continue; }
                celulas.extend(desenha(r, &mut cf));
            }
        }
        // mesclas que começam antes da área visível
        for m in sh.merges.iter().filter(|m| m.intersection(&area).is_some() && !(linhas.contains(&m.start.row) && colunas.contains(&m.start.col))) {
            celulas.extend(desenha(m.start, &mut cf));
        }
        Ok(json!({
            "linhas": linhas.iter().map(|&l| json!([l, sh.row_top(l), sh.row_height(l), sh.rows.get(&l).map_or(0, |i| i.outline)])).collect::<Vec<_>>(),
            "colunas": colunas.iter().map(|&c| json!([c, sh.col_left(c), sh.col_width(c), sh.cols.get(&c).map_or(0, |i| i.outline)])).collect::<Vec<_>>(),
            "celulas": celulas, "estilos": estilos,
            "mesclas": sh.merges.iter().filter(|m| m.intersection(&area).is_some()).map(ret).collect::<Vec<_>>(),
        }))
    }
}

fn pt(tabela: &[(&str, &'static str)], t: &'static str) -> &'static str {
    tabela.iter().find(|(en, _)| *en == t).map_or(t, |(_, p)| p)
}
/// "SUM(number1, [number2], ...)" com os nomes dos argumentos em português.
fn assinatura(t: &'static str) -> String {
    let Some((nome, resto)) = t.split_once('(') else { return t.into() };
    let args: Vec<String> = resto.trim_end_matches(')').split(", ").map(|a| {
        let limpo = a.trim_matches(['[', ']']);
        a.replace(limpo, pt(crate::funcoes_pt::ARGUMENTS, limpo))
    }).collect();
    format!("{nome}({})", args.join("; "))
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
        return (numfmt::format_general_fit(*n, cabe.min(11)).map_or_else(|| "#".repeat(cabe), |t| numero_br(&t)), None, true);
    }
    if let Value::Bool(b) = v { return (if *b { "VERDADEIRO" } else { "FALSO" }.into(), None, false); }
    let codigo = st.num_fmt.as_str();
    let f = display::format(v, data_br(codigo), wb);
    if let Some(n) = f.text.strip_suffix(" — choose fields") { return (format!("{n}: escolha os campos ao lado"), None, false); }
    let t = if !matches!(v, Value::Number(_)) { f.text } else if tem_data(codigo) { meses_br(f.text) } else { numero_br(&f.text) };
    (t, f.color.and_then(|c| c.rgb()).map(hex), f.numeric)
}

/// Rótulos que o motor deixaria em inglês. Devolve se algo mudou.
fn rotulos(t: &mut PivotTable) -> bool {
    let mut mudou = false;
    for (c, pt) in [(&mut t.row_header_caption, "Rótulos de Linha"), (&mut t.col_header_caption, "Rótulos de Coluna"), (&mut t.grand_total_caption, "Total Geral"), (&mut t.data_caption, "Valores")] {
        if c.is_none() { *c = Some(pt.into()); mudou = true; }
    }
    for v in &mut t.values {
        let (en, pt) = match v.func {
            PivotFunc::Sum => ("Sum", "Soma"), PivotFunc::Count | PivotFunc::CountNumbers => ("Count", "Contagem"), PivotFunc::Average => ("Average", "Média"), PivotFunc::Max => ("Max", "Máx."), PivotFunc::Min => ("Min", "Mín."),
            PivotFunc::Product => ("Product", "Produto"), PivotFunc::DistinctCount => ("Distinct Count", "Contagem Distinta"), PivotFunc::StdDev => ("StdDev", "DesvPad"), PivotFunc::StdDevP => ("StdDevp", "DesvPadP"), PivotFunc::Var => ("Var", "Var"), PivotFunc::VarP => ("Varp", "VarP"),
        };
        let resto = v.name.strip_suffix(&format!(" de {}", v.source_col)).is_some_and(|x| ["Soma", "Contagem", "Média", "Máx.", "Mín.", "Produto", "Contagem Distinta", "DesvPad", "DesvPadP", "Var", "VarP"].contains(&x));
        let novo = format!("{pt} de {}", v.source_col);
        if v.name != novo && (resto || v.name == format!("{en} of {}", v.source_col)) { v.name = novo; mudou = true; }
    }
    mudou
}

const LISTAS: [&str; 4] = [
    "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro", "jan fev mar abr mai jun jul ago set out nov dez",
    "domingo segunda-feira terça-feira quarta-feira quinta-feira sexta-feira sábado", "dom seg ter qua qui sex sáb",
];

fn tem_data(codigo: &str) -> bool {
    display::number_format(codigo).is_date()
}

/// As datas curtas do Excel seguem o idioma do computador; o motor só conhece a ordem americana.
fn data_br(codigo: &str) -> &str {
    match codigo {
        "m/d/yyyy" | "m/d/yy" | "mm-dd-yy" | "mm/dd/yyyy" => "dd/mm/yyyy",
        "m/d/yyyy h:mm" | "m/d/yy h:mm" => "dd/mm/yyyy hh:mm",
        c => c,
    }
}

/// Troca ponto e vírgula só entre algarismos: o texto do formato fica como está.
pub(crate) fn numero_br(t: &str) -> String {
    let c: Vec<char> = t.chars().collect();
    let alg = |i: Option<usize>| i.and_then(|i| c.get(i)).is_some_and(char::is_ascii_digit);
    c.iter().enumerate().map(|(i, &x)| match x {
        '.' if alg(i.checked_sub(1)) || alg(Some(i + 1)) => ',',
        ',' if alg(i.checked_sub(1)) && alg(Some(i + 1)) => '.',
        _ => x,
    }).collect()
}

fn meses_br(t: String) -> String {
    const N: [(&str, &str); 38] = [
        ("January", "janeiro"), ("February", "fevereiro"), ("March", "março"), ("April", "abril"), ("June", "junho"), ("July", "julho"), ("August", "agosto"),
        ("September", "setembro"), ("October", "outubro"), ("November", "novembro"), ("December", "dezembro"), ("Jan", "jan"), ("Feb", "fev"), ("Mar", "mar"),
        ("Apr", "abr"), ("May", "mai"), ("Jun", "jun"), ("Jul", "jul"), ("Aug", "ago"), ("Sep", "set"), ("Oct", "out"), ("Nov", "nov"), ("Dec", "dez"),
        ("Monday", "segunda-feira"), ("Tuesday", "terça-feira"), ("Wednesday", "quarta-feira"), ("Thursday", "quinta-feira"), ("Friday", "sexta-feira"),
        ("Saturday", "sábado"), ("Sunday", "domingo"), ("Mon", "seg"), ("Tue", "ter"), ("Wed", "qua"), ("Thu", "qui"), ("Fri", "sex"), ("Sat", "sáb"), ("Sun", "dom"), ("AM", "AM"),
    ];
    if !t.contains(|c: char| c.is_ascii_alphabetic()) { return t; }
    N.iter().fold(t, |t, (a, b)| t.replace(a, b))
}

/// O texto da barra de fórmulas; constantes saem como se digita no Brasil, fórmulas a tela traduz.
fn editar(wb: &Workbook, sh: &Sheet, c: CellRef, st: &Style) -> String {
    let t = display::edit_text(wb, sh, c);
    if t.starts_with('=') { return t; }
    match sh.value(c) {
        Value::Number(n) if tem_data(st.num_fmt.as_str()) => {
            let code = if n < 1.0 { "hh:mm:ss" } else if n.fract() == 0.0 { "dd/mm/yyyy" } else { "dd/mm/yyyy hh:mm:ss" };
            display::format(&Value::Number(n), code, wb).text
        }
        Value::Number(_) => t.replace('.', ","),
        Value::Bool(b) => if b { "VERDADEIRO" } else { "FALSO" }.into(),
        _ => t,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p() -> Planilha {
        let mut p = Planilha::nova();
        p.chamar("file.new", &json!({})).unwrap();
        p
    }
    fn texto_de(p: &Planilha, l: u64, c: u64) -> String {
        let j = p.janela(&json!({ "x": 0, "y": 0, "w": 900, "a": 400 })).unwrap();
        j["celulas"].as_array().unwrap().iter().find(|o| o["l"] == l && o["c"] == c).map(|o| o["t"].as_str().unwrap().to_string()).unwrap_or_default()
    }

    #[test]
    fn mostra_numeros_e_datas_do_brasil() {
        let mut p = p();
        for (c, v, f) in [("A1", "1234.5", "#,##0.00"), ("A2", "2026-12-31", "m/d/yyyy"), ("A3", "TRUE", "General"), ("A4", "0.5", "General"), ("A5", "2026-03-02", "mmmm")] {
            p.chamar("cell.set", &json!({ "cell": c, "input": v })).unwrap();
            p.chamar("home.numberFormat", &json!({ "range": c, "format": f })).unwrap();
        }
        assert_eq!([0, 1, 2, 3, 4].map(|l| texto_de(&p, l, 0)), ["1.234,50", "31/12/2026", "VERDADEIRO", "0,5", "março"]);
        assert_eq!(p.chamar("celula", &json!({ "l": 1, "c": 0 })).unwrap()["editar"], "31/12/2026");
        assert_eq!(p.chamar("celula", &json!({ "l": 0, "c": 0 })).unwrap()["editar"], "1234,5");
    }

    #[test]
    fn tela_traz_objetos_mesclas_e_caixas() {
        let mut p = p();
        for (m, j) in [
            ("insert.checkbox", json!({ "range": "A1" })), ("cell.set", json!({ "cell": "B2", "input": "longe" })), ("home.mergeCells", json!({ "range": "B2:B40" })),
            ("insert.equation", json!({ "latex": "x = \\frac{a}{2}" })), ("insert.sparkline", json!({ "range": "D1:F1", "location": "G1", "type": "line" })),
            ("insert.slider", json!({})), ("draw.stroke", json!({ "points": [[10, 10], [40, 30], [60, 12]] })),
        ] {
            p.chamar(m, &j).unwrap_or_else(|e| panic!("{m}: {e}"));
        }
        let j = p.chamar("tela", &json!({ "paineis": [{ "x": 0, "y": 400, "w": 900, "a": 100 }, { "x": 0, "y": 0, "w": 900, "a": 100 }] })).unwrap();
        assert_eq!(j["paineis"][0]["celulas"][0]["t"], "longe");
        assert!(j["paineis"][1]["celulas"].as_array().unwrap().iter().any(|c| c["marca"] == false), "{j}");
        let o = p.chamar("objetos", &Json::Null).unwrap();
        let tipos: Vec<_> = o.as_array().unwrap().iter().map(|x| x["tipo"].as_str().unwrap()).collect();
        assert!(["equation", "shape", "control"].iter().all(|t| tipos.contains(t)), "{tipos:?}");
        assert!(o.to_string().contains("<svg"));
    }

    #[test]
    fn grafico_vira_svg() {
        let mut p = p();
        p.chamar("range.setValues", &json!({ "range": "A1", "values": [["Mês", "Valor"], ["Jan", 10], ["Fev", 20]] })).unwrap();
        p.chamar("insert.chart", &json!({ "range": "A1:B3", "type": "column" })).unwrap();
        let o = p.chamar("objetos", &Json::Null).unwrap();
        assert!(o[0]["svg"].as_str().unwrap().starts_with("<svg"), "{o}");
    }
}
