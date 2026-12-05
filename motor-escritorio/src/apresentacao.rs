//! Apresentação: a sessão do motor de slides, com o que a tela precisa para desenhar e editar.
//! O motor desenha o slide (PNG); a tela desenha por cima a moldura da seleção, as alças e o cursor.

use base64::Engine as _;
use deckcraft_engine::render::shape_geometry;
use deckcraft_engine::tools::{Mods, PointerEvent, PointerKind, box_handles};
use deckcraft_anim::{ShowAction, ShowState, Timeline};
use deckcraft_engine::render::{ParaState, RenderOpts, ShapeState};
use deckcraft_engine::{Session, ToolKind, cmd};
use serde_json::{Value as Json, json};
use deckcraft_engine::model::text::{Align, Anchor, Bullet, Paragraph, TextBody};
use deckcraft_engine::model::{Master, PhType, Presentation};
use std::collections::HashMap;
use std::sync::Arc;

/// Miniaturas guardadas: só se redesenha o slide que mudou.
type Chave = (usize, usize, u64);

pub struct Apresentacao {
    s: Session,
    /// mestres com os avisos dos espaços reservados em português (só para desenhar; o arquivo não muda)
    avisos: Option<(usize, Vec<Arc<Master>>)>,
    /// a apresentação de slides em curso: onde está e a linha do tempo das animações do slide
    show: Option<(ShowState, usize, Timeline)>,
    /// slide → (chave do conteúdo, escala) do último PNG enviado
    enviados: HashMap<(usize, bool), (Chave, u32)>,
}

const MAX_ESCALA: f64 = 4.0;

fn b64(v: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(v)
}

fn mods(p: &Json) -> Mods {
    Mods { shift: p["shift"] == true, alt: p["alt"] == true, cmd: p["cmd"] == true }
}

impl Apresentacao {
    pub fn nova() -> Self {
        let mut s = Session::with_new();
        s.prefs.author = "Você".into();
        s.mac_keys = cfg!(target_os = "macos");
        if let Some(d) = s.active_mut() {
            d.saved_doc = d.doc.clone();
        }
        Apresentacao { s, avisos: None, show: None, enviados: HashMap::new() }
    }

    pub fn chamar(&mut self, metodo: &str, p: &Json) -> Result<Json, String> {
        match metodo {
            "estado" => Ok(self.estado()),
            "comandos" => Ok(json!(self.s.commands())),
            "slide" => self.slide(p),
            "ponteiro" => {
                let kind = match p["tipo"].as_str().unwrap_or("down") {
                    "drag" => PointerKind::Drag,
                    "up" => PointerKind::Up,
                    "move" => PointerKind::Move,
                    "duplo" => PointerKind::DoubleClick,
                    "triplo" => PointerKind::TripleClick,
                    "direito" => PointerKind::ContextClick,
                    _ => PointerKind::Down,
                };
                let ev = PointerEvent {
                    kind,
                    x: p["x"].as_f64().unwrap_or(0.0),
                    y: p["y"].as_f64().unwrap_or(0.0),
                    mods: mods(p),
                    tol: p["tol"].as_f64().unwrap_or(4.0),
                    pressure: None,
                };
                self.s.pointer(ev).map_err(|e| e.to_string())
            }
            "show.comecar" => {
                let doc = self.s.doc().map_err(|e| e.to_string())?.doc.clone();
                let st = match p["de"].as_u64() { Some(i) => ShowState::start_at(&doc, i as usize), None => ShowState::new(&doc) };
                let i = st.slide;
                self.show = Some((st, i, ShowState::timeline(&doc, i)));
                Ok(self.info_show(&ShowAction::Slide(i)))
            }
            "show.passo" => {
                let doc = self.s.doc().map_err(|e| e.to_string())?.doc.clone();
                let (st, _, _) = self.show.as_mut().ok_or("a apresentação não começou")?;
                let a = match p["dir"].as_str().unwrap_or("frente") {
                    "tras" => st.prev(&doc),
                    "feito" => st.step_done(&doc),
                    "fim" => { st.end(); ShowAction::End }
                    "ir" => st.goto(&doc, p["i"].as_u64().unwrap_or(0) as usize),
                    _ => st.next(&doc),
                };
                Ok(self.info_show(&a))
            }
            "show.quadro" => self.quadro(p),
            "show.sair" => {
                self.show = None;
                Ok(Json::Null)
            }
            // a ferramenta do ponteiro: selecionar, desenhar uma forma, caixa de texto ou tinta
            "ferramenta" => {
                let k = match p["tipo"].as_str().unwrap_or("select") {
                    "forma" => ToolKind::Shape { preset: p["preset"].as_str().unwrap_or("rect").to_string() },
                    "texto" => ToolKind::TextBox,
                    "tinta" => {
                        let h = p["cor"].as_str().unwrap_or("1F3A93").trim_start_matches('#');
                        let c = |i: usize| u8::from_str_radix(h.get(i..i + 2).unwrap_or("00"), 16).unwrap_or(0);
                        ToolKind::Ink { mode: p["modo"].as_str().unwrap_or("pen").to_string(), color: deckcraft_engine::model::Rgba::rgb(c(0), c(2), c(4)), width: p["largura"].as_f64().unwrap_or(2.0).clamp(0.5, 40.0) }
                    }
                    _ => ToolKind::Select,
                };
                self.s.set_tool(k);
                self.s.tool.sticky = p["fixa"] == true;
                Ok(Json::Null)
            }
            "tecla" => self.s.key(p["key"].as_str().unwrap_or(""), mods(p)).map_err(|e| e.to_string()),
            "usuario" => {
                let nome = p["nome"].as_str().map(str::trim).filter(|n| !n.is_empty()).unwrap_or("Você");
                self.s.prefs.author = nome.into();
                Ok(Json::Null)
            }
            "novo" => {
                let autor = self.s.prefs.author.clone();
                *self = Self::nova();
                self.s.prefs.author = autor;
                Ok(Json::Null)
            }
            _ => self.s.execute(metodo, p).map_err(|e| e.to_string()),
        }
    }

    /// Um slide desenhado pelo motor. `edit`: com as caixas vazias dos espaços reservados.
    /// Devolve `null` quando o slide não mudou desde o último envio na mesma escala.
    fn slide(&mut self, p: &Json) -> Result<Json, String> {
        let i = p["i"].as_u64().ok_or("falta o slide")? as usize;
        let escala = p["escala"].as_f64().unwrap_or(1.0).clamp(0.05, MAX_ESCALA);
        let edit = p["edit"] != false;
        let st = self.s.doc().map_err(|e| e.to_string())?;
        let sl = st.doc.slides.get(i).ok_or("esse slide não existe")?;
        // o slide, o tema e o tamanho: se nada disso mudou, a imagem é a mesma
        let chave = (std::sync::Arc::as_ptr(sl) as usize, st.doc.masters.as_ptr() as usize ^ st.doc.masters.iter().map(|m| std::sync::Arc::as_ptr(m) as usize).fold(0usize, |a, b| a.rotate_left(7) ^ b), st.doc.slide_size.width.to_bits() ^ st.doc.slide_size.height.to_bits());
        let e = (escala * 1000.0) as u32;
        if p["tudo"] != true && self.enviados.get(&(i, edit)) == Some(&(chave, e)) {
            return Ok(Json::Null);
        }
        let doc = if edit { self.com_avisos() } else { None };
        let st = self.s.doc().map_err(|e| e.to_string())?;
        let (png, w, h) = cmd::file::render_png_with(doc.as_ref().unwrap_or(&st.doc), i, escala, edit, false);
        self.enviados.insert((i, edit), (chave, e));
        Ok(json!({ "w": w, "h": h, "png": b64(&png) }))
    }

    /// Onde a apresentação está depois de um passo, e quanto dura o que a tela vai tocar.
    fn info_show(&mut self, a: &ShowAction) -> Json {
        let Ok(st) = self.s.doc() else { return Json::Null };
        let doc = st.doc.clone();
        let Some((sh, i, tl)) = self.show.as_mut() else { return Json::Null };
        if *i != sh.slide {
            *i = sh.slide;
            *tl = ShowState::timeline(&doc, sh.slide);
        }
        let acao = match a {
            ShowAction::None => "nada",
            ShowAction::PlayStep(_) => "toca",
            ShowAction::FinishStep(_) => "termina",
            ShowAction::StepBack(_) => "volta",
            ShowAction::Slide(_) => "slide",
            ShowAction::End => "fim",
            ShowAction::Exit => "sair",
        };
        let trans = match a {
            ShowAction::Slide(n) => doc.slides.get(*n).and_then(|s| s.transition.as_ref()).filter(|t| t.kind != "none" && !t.kind.is_empty()).map(|t| t.duration_ms.max(1)),
            _ => None,
        };
        json!({
            "acao": acao, "slide": sh.slide, "passo": sh.step, "tocando": sh.playing, "fim": sh.ended,
            "passos": ShowState::steps(&doc, sh.slide), "dur": sh.playing.then(|| tl.step_duration(sh.step)),
            "trans": trans, "depois": sh.advance_after(&doc), "total": doc.slides.len(),
        })
    }

    /// Um quadro da apresentação: `t` segundos no passo em curso, ou `trans` (0..1) da transição.
    fn quadro(&mut self, p: &Json) -> Result<Json, String> {
        let st = self.s.doc().map_err(|e| e.to_string())?;
        let doc = &st.doc;
        let (sh, _, tl) = self.show.as_ref().ok_or("a apresentação não começou")?;
        let w = p["w"].as_f64().unwrap_or(1280.0).clamp(64.0, 3840.0);
        let escala = w / doc.slide_size.width.max(1.0);
        let tamanho = (w.round() as u32, (doc.slide_size.height * escala).round() as u32);
        if sh.ended {
            return Ok(json!({ "fim": true }));
        }
        let img = if let Some(tr) = p["trans"].as_f64().filter(|t| *t < 1.0) {
            let o = RenderOpts { scale: escala, size: Some(tamanho), ..Default::default() };
            deckcraft_engine::render::render_transition(doc, sh.slide, tr.max(0.0), &o)
        } else {
            let (passo, t) = (sh.step, if sh.playing { p["t"].as_f64().unwrap_or(0.0) } else { 0.0 });
            let f = |id| {
                let a = tl.state(id, None, passo, t);
                ShapeState {
                    visible: a.visible,
                    opacity: a.opacity,
                    offset: deckcraft_engine::geom::Vec2::new(a.offset_x, a.offset_y),
                    scale: (a.scale_x, a.scale_y),
                    rotate: a.rotate,
                    clip: a.clip,
                    tint: a.tint,
                    paras: tl
                        .paragraph_targets(id)
                        .into_iter()
                        .map(|q| {
                            let a = tl.state(id, Some(q), passo, t);
                            (q, ParaState { visible: a.visible, opacity: a.opacity, offset: deckcraft_engine::geom::Vec2::new(a.offset_x, a.offset_y) })
                        })
                        .collect(),
                }
            };
            let o = RenderOpts { scale: escala, size: Some(tamanho), state: Some(&f), ..Default::default() };
            deckcraft_engine::render::render_slide(doc, sh.slide, &o)
        };
        Ok(json!({ "w": img.width, "h": img.height, "png": b64(&img.to_png()) }))
    }

    /// A apresentação com os avisos de "Clique para adicionar…" em português nos espaços vazios.
    fn com_avisos(&mut self) -> Option<Presentation> {
        let st = self.s.doc().ok()?;
        let chave = st.doc.masters.iter().map(|m| Arc::as_ptr(m) as usize).fold(st.doc.masters.len(), |a, b| a.rotate_left(7) ^ b);
        if self.avisos.as_ref().map(|a| a.0) != Some(chave) {
            let mut ms = st.doc.masters.clone();
            for m in &mut ms {
                for l in &mut Arc::make_mut(m).layouts {
                    for sh in &mut l.shapes {
                        let Some(ph) = sh.ph.as_mut() else { continue };
                        let t = aviso(ph.kind);
                        if ph.has_custom_prompt || t.is_empty() {
                            continue;
                        }
                        ph.has_custom_prompt = true;
                        let icone = matches!(ph.kind, PhType::Picture | PhType::Chart | PhType::Table | PhType::Media | PhType::Diagram | PhType::ClipArt);
                        let mut corpo = sh.text.clone().unwrap_or_else(|| TextBody::from_text(""));
                        let mut p = Paragraph::new(t);
                        if let Some(antes) = corpo.paragraphs.first() {
                            p.props = antes.props.clone();
                        }
                        if icone {
                            corpo.body.anchor = Some(Anchor::Bottom);
                            p.props.align = Some(Align::Center);
                            p.props.bullet = Some(Bullet::None);
                            p.props.margin_left = Some(0.0);
                            p.props.indent = Some(0.0);
                            for r in &mut p.runs {
                                r.props.size = Some(14.0);
                            }
                        }
                        corpo.paragraphs = vec![p];
                        sh.text = Some(corpo);
                    }
                }
            }
            self.avisos = Some((chave, ms));
        }
        let mut d = st.doc.as_ref().clone();
        d.masters = self.avisos.as_ref()?.1.clone();
        Some(d)
    }

    /// Tudo o que a tela precisa depois de um comando.
    fn estado(&mut self) -> Json {
        let fmt = self.s.execute("format.state", &json!({})).unwrap_or_default();
        let Ok(st) = self.s.doc() else { return json!({ "vazio": true }) };
        let sel = &st.selection;
        let tam = deckcraft_engine::page_size(st);
        let formas: Vec<Json> = sel
            .shapes
            .iter()
            .filter_map(|id| st.shape(*id))
            .map(|sh| {
                let x = cmd::xfrm_of(&st.doc, sel, sh);
                let (alcas, giro) = box_handles(&x);
                let a = x.affine();
                let ajustes: Vec<[f64; 2]> = shape_geometry(sh, x.w, x.h).handles.iter().map(|h| a * h.pos).map(|q| [q.x, q.y]).collect();
                json!({
                    "id": sh.id, "x": x.x, "y": x.y, "w": x.w, "h": x.h, "rot": x.rot,
                    "linha": sh.is_line(), "travada": sh.locked,
                    "alcas": alcas.iter().map(|q| [q.x, q.y]).collect::<Vec<_>>(), "giro": [giro.x, giro.y], "ajustes": ajustes,
                })
            })
            .collect();
        let texto = sel.text.as_ref().filter(|t| !t.notes);
        let cursor = texto.and_then(|t| cmd::text::caret_line(st, t)).map(|(a, b)| [a.x, a.y, b.x, b.y]);
        let faixas: Vec<Json> = texto
            .filter(|t| t.is_range())
            .and_then(|t| {
                let (l, m) = cmd::text::text_frame(st, t)?;
                let (a, b) = t.ordered();
                let r = l.selection_rects(deckcraft_text::Pos { para: a.0, ch: a.1 }, deckcraft_text::Pos { para: b.0, ch: b.1 });
                Some(r.into_iter().map(|r| {
                    let q = [(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1)].map(|(x, y)| m * deckcraft_engine::geom::Point::new(x, y));
                    json!(q.iter().map(|p| [p.x, p.y]).collect::<Vec<_>>())
                }).collect())
            })
            .unwrap_or_default();
        let t = &self.s.tool;
        let ret = |r: &deckcraft_engine::geom::Rect| [r.x0, r.y0, r.width(), r.height()];
        let desenho = json!({
            "marquee": t.marquee.as_ref().map(ret),
            "previa": t.preview.as_ref().map(|x| [x.x, x.y, x.w, x.h]),
            "guias": t.guides.iter().map(|g| json!([g.vertical, g.pos, g.from, g.to])).collect::<Vec<_>>(),
            "tinta": t.ink_preview.iter().map(|q| [q.0, q.1]).collect::<Vec<_>>(),
        });
        let notas = st.current_slide().map(|s| s.notes.text()).unwrap_or_default();
        json!({
            "rev": st.revision, "titulo": st.title(), "caminho": st.path, "alterado": st.is_dirty(),
            "slides": st.doc.slides.len(), "atual": sel.slide, "marcados": sel.slides.iter().filter_map(|id| st.doc.slides.iter().position(|s| s.id == *id)).collect::<Vec<_>>(),
            "tamanho": [tam.width, tam.height], "alvo": format!("{:?}", sel.target),
            "formas": formas, "editando": texto.map(|t| t.shape), "celula": texto.and_then(|t| t.cell),
            "tabela": sel.cells.is_some() || texto.is_some_and(|t| t.cell.is_some()),
            "cursor": cursor, "faixas": faixas, "notas": notas,
            "ocultos": st.doc.slides.iter().enumerate().filter(|(_, s)| s.hidden).map(|(i, _)| i).collect::<Vec<_>>(),
            "secoes": st.doc.sections.iter().map(|s| json!({ "nome": s.name, "inicio": st.doc.slides.iter().position(|x| Some(x.id) == s.slides.first().copied()) })).collect::<Vec<_>>(),
            "desfazer": !st.history.undo.is_empty(), "refazer": !st.history.redo.is_empty(),
            "ferramenta": json!(self.s.tool.kind),
            "fmt": fmt, "desenho": desenho,
        })
    }
}

/// O aviso de um espaço reservado vazio, como no PowerPoint em português.
fn aviso(k: PhType) -> &'static str {
    match k {
        PhType::Title | PhType::CtrTitle => "Clique para adicionar um título",
        PhType::SubTitle => "Clique para adicionar um subtítulo",
        PhType::Body | PhType::Obj => "Clique para adicionar texto",
        PhType::Chart => "Clique no ícone para adicionar um gráfico",
        PhType::Table => "Clique no ícone para adicionar uma tabela",
        PhType::Diagram => "Clique no ícone para adicionar um diagrama",
        PhType::Media => "Clique no ícone para adicionar mídia",
        PhType::Picture | PhType::ClipArt => "Clique no ícone para adicionar uma imagem",
        _ => "",
    }
}
