//! Documento: a sessão do motor de texto (WordCraft, MIT/Apache-2.0). O motor diagrama e desenha as
//! páginas; a tela recebe só o retângulo que mudou em cada página, em PNG.
use base64::Engine as _;
use serde_json::{Value as Json, json};
use std::collections::HashMap;
use wordcraft_engine::{Region, Selection, Session, blank_document, doc::StoryRef, render};

pub struct Documento {
    s: Session,
    /// A última imagem de cada página mandada à tela: (escala, chave, pixels).
    vistas: HashMap<usize, (f32, String, render::Rendered)>,
    /// Arraste por palavras, linhas ou parágrafos depois de um clique duplo, triplo ou na margem.
    unidade: Option<(&'static str, Json, Json)>,
}

const MAX_ESCALA: f32 = 5.0;
const MAX_GUARDADAS: usize = 8;

impl Documento {
    pub fn novo() -> Self {
        wordcraft_engine::set_system_locale("pt-BR");
        let regiao = Region::from_tag("pt-BR");
        let mut s = Session::new(blank_document(&regiao));
        s.system_region = regiao;
        s.author = "Você".into();
        s.set_editing_language(Some("pt-BR"));
        s.dirty = false;
        Documento { s, vistas: HashMap::new(), unidade: None }
    }

    pub fn chamar(&mut self, metodo: &str, p: &Json) -> Result<Json, String> {
        match metodo {
            "estado" => Ok(self.estado()),
            "comandos" => Ok(self.s.registry.describe()),
            "pagina" => self.pagina(p),
            "clique" => self.clique(p),
            "arrasta" => self.arrasta(p),
            "copiar" => {
                self.s.run(if p["cortar"] == true { "edit.cut" } else { "edit.copy" }, &json!({})).map_err(|e| e.to_string())?;
                Ok(json!({ "text": self.s.clipboard_text, "html": self.s.clipboard_html }))
            }
            "usuario" => {
                let nome = p["nome"].as_str().map(str::trim).filter(|n| !n.is_empty()).unwrap_or("Você");
                self.s.author = nome.into();
                self.s.initials = nome.split_whitespace().filter_map(|w| w.chars().next()).take(2).collect::<String>().to_uppercase();
                Ok(Json::Null)
            }
            "novo" => {
                let regiao = self.s.system_region.clone();
                let autor = (self.s.author.clone(), self.s.initials.clone());
                self.s = Session::new(blank_document(&regiao));
                self.s.system_region = regiao;
                (self.s.author, self.s.initials) = autor;
                self.s.set_editing_language(Some("pt-BR"));
                self.s.dirty = false;
                self.vistas.clear();
                Ok(Json::Null)
            }
            "insert.header" | "insert.footer" if p.get("text").is_none() => self.cabecalho_pt(metodo, p),
            _ => {
                let r = self.s.run(metodo, p).map_err(|e| e.to_string())?;
                Ok(r)
            }
        }
    }

    /// Os modelos de cabeçalho do motor escrevem "[Type here]" e "[Document title]" em inglês:
    /// o modelo em branco começa vazio e o de título usa um texto em português.
    fn cabecalho_pt(&mut self, metodo: &str, p: &Json) -> Result<Json, String> {
        let preset = p["preset"].as_str().unwrap_or("blank");
        if matches!(preset, "pageNumber" | "blankThree") {
            return self.s.run(metodo, p).map_err(|e| e.to_string());
        }
        let titulo = preset == "title";
        let texto = if titulo {
            let t = self.s.doc.core.title.trim();
            if t.is_empty() { "[Título do documento]".to_string() } else { t.to_string() }
        } else {
            String::new()
        };
        let mut q = p.clone();
        if let Some(o) = q.as_object_mut() {
            o.remove("preset");
            o.insert("text".into(), json!(texto));
        }
        let r = self.s.run(metodo, &q).map_err(|e| e.to_string())?;
        if titulo {
            self.s.run("para.set", &json!({ "props": { "align": "center" } })).map_err(|e| e.to_string())?;
        }
        Ok(r)
    }

    /// Tudo o que a tela precisa depois de um comando: páginas, cursor, seleção e formatação.
    fn estado(&mut self) -> Json {
        let l = self.s.layout();
        let sel = self.s.sel_ends().clone();
        let hint = self.s.page_hint;
        let caret = l.caret_on(&sel.focus, hint).map(|c| json!([c.page, c.x, c.top, c.height])).and_then(|v| v.as_array().cloned());
        let (a, b) = sel.ordered();
        let faixas: Vec<Json> = if sel.is_collapsed() { vec![] } else { l.selection_rects(&self.s.doc, &a, &b, hint).into_iter().map(|(pg, r)| json!([pg, r.x, r.y, r.w, r.h])).collect() };
        let pp = self.s.doc.para_at(&sel.focus).map(|p| p.props.clone());
        json!({
            "rev": self.s.rev(), "vista": self.chave_vista(),
            "paginas": l.pages.iter().map(|p| [p.w, p.h]).collect::<Vec<_>>(),
            "cursor": caret, "faixas": faixas, "vazia": sel.is_collapsed(),
            "historia": format!("{:?}", sel.focus.story), "corpo": sel.focus.story == StoryRef::Body,
            "fmt": self.s.run("format.state", &json!({})).unwrap_or_default(),
            "ver": self.s.run("view.state", &json!({})).unwrap_or_default(),
            "estilo": pp.as_ref().and_then(|p| p.style.clone()), "alinhamento": pp.as_ref().and_then(|p| p.align.map(|a| format!("{a:?}"))),
            "palavras": self.s.word_count(), "titulo": self.s.file_name, "caminho": self.s.path, "alterado": self.s.dirty,
            "marcas": self.s.view.marks, "modo": format!("{:?}", self.s.view.mode), "selecionado": if sel.is_collapsed() { String::new() } else { self.s.selected_text().chars().take(200).collect() },
            "status": self.s.status,
            "desfazer": self.s.can_undo(), "refazer": self.s.can_redo(),
            "tabela": sel.focus.path.cell().is_some(), "equacao": self.s.math.is_some(),
            "cabecalho": matches!(sel.focus.story, StoryRef::Part(_)),
            "objeto": self.objeto(&l, hint),
            "par": self.paragrafo(pp.as_ref()), "lista": self.lista(pp.as_ref()),
            "margens": caret.as_ref().and_then(|c| l.pages.get(c[0].as_u64().unwrap_or(0) as usize)).map(|pg| [pg.body.x, pg.w - pg.body.x - pg.body.w]),
        })
    }

    /// Recuos e espaçamento do parágrafo do cursor, já com o estilo (o que a caixa Parágrafo e a régua mostram).
    fn paragrafo(&self, pp: Option<&wordcraft_engine::doc::props::ParaProps>) -> Json {
        let Some(pp) = pp else { return Json::Null };
        let r = self.s.doc.styles.resolve_para(pp);
        let (tipo, linha) = match r.line_spacing {
            wordcraft_engine::doc::props::LineSpacing::Multiple(v) => ("multiple", v),
            wordcraft_engine::doc::props::LineSpacing::AtLeast(v) => ("atLeast", v),
            wordcraft_engine::doc::props::LineSpacing::Exactly(v) => ("exactly", v),
        };
        json!({ "esquerda": r.indent_left, "direita": r.indent_right, "primeira": r.indent_first, "antes": r.space_before, "depois": r.space_after,
            "tipoLinha": tipo, "linha": linha, "keepNext": r.keep_next, "keepLines": r.keep_lines, "pageBreakBefore": r.page_break_before, "widowControl": r.widow_control })
    }

    /// "bullet", "number" ou nada: o que marca os botões Marcadores e Numeração.
    fn lista(&self, pp: Option<&wordcraft_engine::doc::props::ParaProps>) -> Json {
        let Some(n) = pp.and_then(|p| self.s.doc.styles.resolve_para(p).numbering) else { return Json::Null };
        match self.s.doc.numbering.level(n.num, n.level) {
            Some(l) if l.format == wordcraft_engine::doc::section::NumFormat::Bullet => json!("bullet"),
            Some(_) => json!("number"),
            None => Json::Null,
        }
    }

    /// O objeto selecionado (imagem, forma, caixa de texto, gráfico ou grupo) e onde ele está.
    fn objeto(&self, l: &wordcraft_engine::layout::DocLayout, hint: usize) -> Json {
        use wordcraft_engine::doc::para::InlineObject as O;
        let Some((pos, o)) = wordcraft_engine::cmd::objects::object_selection(&self.s) else { return Json::Null };
        let tipo = match o {
            O::Image { .. } => "imagem",
            O::Shape { story: Some(_), .. } => "caixa",
            O::Shape { .. } => "forma",
            O::Graphic { .. } => "grafico",
            O::Group { .. } => "grupo",
            _ => "objeto",
        };
        match l.object(&pos, hint) {
            Some(h) => json!({ "tipo": tipo, "pagina": h.page, "rect": [h.rect.x, h.rect.y, h.rect.w, h.rect.h], "flutuante": h.floating() }),
            None => json!({ "tipo": tipo }),
        }
    }

    /// O que muda a aparência das páginas além do texto.
    fn chave_vista(&self) -> String {
        let v = &self.s.view;
        format!("{}|{}|{:?}|{}|{:?}", self.s.rev(), v.marks, v.mode, v.show_markup, self.s.sel.focus.story)
    }

    fn opcoes(&self) -> render::RenderOptions {
        let mut o = render::RenderOptions { text_darkening: true, ..Default::default() };
        o.display.marks = self.s.view.marks;
        o.display.always = self.s.prefs.marks;
        o.display.placeholders = true;
        o.display.markup = self.s.view.show_markup;
        o.display.revisions = self.s.prefs.markup.clone();
        let corpo = self.s.sel.focus.story == StoryRef::Body || !matches!(self.s.sel.focus.story, StoryRef::Part(_));
        o.display.dim_header = corpo;
        o.display.dim_body = !corpo;
        o
    }

    /// A página `i` na escala pedida. Volta só o retângulo que mudou desde a última vez (nada, se nada mudou).
    fn pagina(&mut self, p: &Json) -> Result<Json, String> {
        let i = p["i"].as_u64().ok_or("falta a página")? as usize;
        let escala = (p["escala"].as_f64().unwrap_or(1.0) as f32).clamp(0.1, MAX_ESCALA);
        let tudo = p["tudo"] == true;
        let chave = self.chave_vista();
        if !tudo && let Some((e, k, _)) = self.vistas.get(&i) && *e == escala && *k == chave {
            return Ok(Json::Null);
        }
        let l = self.s.layout();
        let pg = l.pages.get(i).ok_or("essa página não existe")?;
        let img = render::render_page(&self.s.doc, pg, escala, &self.opcoes());
        let (w, h) = (img.width as usize, img.height as usize);
        let caixa = match self.vistas.get(&i) {
            Some((e, _, velha)) if !tudo && *e == escala && velha.width == img.width && velha.height == img.height => diferenca(&velha.pixels, &img.pixels, w, h),
            _ => Some((0, 0, w, h)),
        };
        let r = match caixa {
            None => Json::Null,
            Some((x0, y0, x1, y1)) => {
                let mut px = Vec::with_capacity((x1 - x0) * (y1 - y0) * 4);
                for y in y0..y1 { px.extend_from_slice(&img.pixels[(y * w + x0) * 4..(y * w + x1) * 4]); }
                let png = render::Rendered { width: (x1 - x0) as u32, height: (y1 - y0) as u32, pixels: px }.to_png();
                json!({ "w": w, "h": h, "x": x0, "y": y0, "png": base64::engine::general_purpose::STANDARD.encode(png) })
            }
        };
        self.vistas.insert(i, (escala, chave, img));
        // guarda só as páginas perto da que está na tela (cada uma ocupa dezenas de MB em escala alta)
        while self.vistas.len() > MAX_GUARDADAS {
            let Some(&longe) = self.vistas.keys().max_by_key(|k| k.abs_diff(i)) else { break };
            self.vistas.remove(&longe);
        }
        Ok(r)
    }

    fn ponto(p: &Json) -> (usize, f32, f32) {
        (p["pagina"].as_u64().unwrap_or(0) as usize, p["x"].as_f64().unwrap_or(0.0) as f32, p["y"].as_f64().unwrap_or(0.0) as f32)
    }

    /// Clique na página (pontos da página). `n`: 1, 2 ou 3 cliques.
    fn clique(&mut self, p: &Json) -> Result<Json, String> {
        let (pg, x, y) = Self::ponto(p);
        let (n, shift) = (p["n"].as_u64().unwrap_or(1), p["shift"] == true);
        self.unidade = None;
        let l = self.s.layout();
        if self.s.math.is_some() { let _ = self.s.run("equation.exit", &json!({})); }
        let historia = self.s.sel.focus.story;
        // cabeçalho e rodapé: clique duplo entra; clique duplo no corpo volta
        if n == 2 && let Some((_, cab)) = l.header_footer_zone(pg, y) && historia == StoryRef::Body {
            self.s.run(if cab { "insert.editHeader" } else { "insert.editFooter" }, &json!({ "page": pg })).map_err(|e| e.to_string())?;
            return Ok(Json::Null);
        }
        if n == 2 && matches!(historia, StoryRef::Part(_)) && l.header_footer_zone(pg, y).is_none() {
            let _ = self.s.run("insert.closeHeader", &json!({}));
        }
        let l = self.s.layout();
        let historia = self.s.sel.focus.story;
        if !shift && let Some((em, dentro)) = l.equation_hit(pg, x, y, historia) {
            self.s.set_selection(Selection::caret(em));
            let _ = self.s.run("equation.edit", &json!({ "pos": dentro }));
            return Ok(Json::Null);
        }
        // margem esquerda: linha, parágrafo ou documento
        if historia == StoryRef::Body && let Some(linha) = l.selection_bar_at(pg, x, y) {
            let lj = serde_json::to_value(&linha).unwrap_or_default();
            let unidade = match n { 1 => "line", 2 => "paragraph", _ => "document" };
            if unidade == "document" { self.s.run("select.all", &json!({})).map_err(|e| e.to_string())?; return Ok(Json::Null); }
            self.s.run("select.dragUnit", &json!({ "unit": unidade, "start": lj, "end": lj, "pos": lj })).map_err(|e| e.to_string())?;
            let (a, b) = self.s.sel.ordered();
            self.unidade = Some((unidade, serde_json::to_value(&a).unwrap_or_default(), serde_json::to_value(&b).unwrap_or_default()));
            return Ok(Json::Null);
        }
        // imagem, forma ou caixa: o clique seleciona o objeto inteiro
        if !shift && n == 1 && let Some(o) = l.object_at_in(pg, x, y, 0.0, historia) && o.text_box.is_none() {
            let a = o.pos();
            let b = wordcraft_engine::doc::Pos::new(a.story, a.path.clone(), a.off + wordcraft_engine::doc::para::OBJ.len_utf8());
            self.s.page_hint = pg;
            self.s.run("select.range", &json!({ "anchor": a, "focus": b })).map_err(|e| e.to_string())?;
            return Ok(Json::Null);
        }
        let Some(pos) = l.hit(pg, x, y, historia) else { return Ok(Json::Null) };
        let pj = serde_json::to_value(&pos).map_err(|e| e.to_string())?;
        self.s.page_hint = pg;
        self.s.run("caret.set", &json!({ "pos": pj, "extend": shift })).map_err(|e| e.to_string())?;
        if n >= 2 {
            self.s.run(if n == 2 { "select.word" } else { "select.paragraph" }, &json!({})).map_err(|e| e.to_string())?;
            let (a, b) = self.s.sel.ordered();
            self.unidade = Some((if n == 2 { "word" } else { "paragraph" }, serde_json::to_value(&a).unwrap_or_default(), serde_json::to_value(&b).unwrap_or_default()));
        }
        Ok(Json::Null)
    }

    fn arrasta(&mut self, p: &Json) -> Result<Json, String> {
        let (pg, x, y) = Self::ponto(p);
        let l = self.s.layout();
        let historia = self.s.sel.focus.story;
        if let Some((u, a, b)) = &self.unidade {
            let alvo = if *u == "line" { l.body_line_at(pg, y) } else { l.hit(pg, x, y, historia) };
            if let Some(pos) = alvo { self.s.run("select.dragUnit", &json!({ "unit": u, "start": a, "end": b, "pos": pos })).map_err(|e| e.to_string())?; }
        } else if let Some(pos) = l.hit(pg, x, y, historia) && pos != self.s.sel_ends().focus {
            self.s.run("caret.set", &json!({ "pos": pos, "extend": true })).map_err(|e| e.to_string())?;
        }
        self.s.page_hint = pg;
        Ok(Json::Null)
    }
}

/// O menor retângulo [x0, y0, x1, y1) onde as duas imagens diferem.
fn diferenca(a: &[u8], b: &[u8], w: usize, h: usize) -> Option<(usize, usize, usize, usize)> {
    let linha = |y: usize| a[y * w * 4..(y + 1) * w * 4] != b[y * w * 4..(y + 1) * w * 4];
    let y0 = (0..h).find(|&y| linha(y))?;
    let y1 = (y0..h).rev().find(|&y| linha(y)).map_or(h, |y| y + 1);
    let coluna = |x: usize| (y0..y1).any(|y| a[(y * w + x) * 4..(y * w + x) * 4 + 4] != b[(y * w + x) * 4..(y * w + x) * 4 + 4]);
    let x0 = (0..w).find(|&x| coluna(x)).unwrap_or(0);
    let x1 = (x0..w).rev().find(|&x| coluna(x)).map_or(w, |x| x + 1);
    Some((x0, y0, x1, y1))
}
