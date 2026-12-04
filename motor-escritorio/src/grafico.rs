//! Gráfico do motor como SVG. Adaptado de `gridcraft/crates/engine/src/chart_svg.rs`
//! (Copyright 2026 ArtCraft Team e colaboradores do GridCraft; MIT ou Apache-2.0).
use gridcraft_chart::{HAlign, Prim, Rgba, VAlign};
use gridcraft_engine::model::{Chart, Workbook};
use std::fmt::Write as _;

pub fn svg(wb: &Workbook, sheet: usize, chart: &Chart) -> Option<String> {
    let (w, h) = (chart.anchor.width.min(16_384.0), chart.anchor.height.min(16_384.0));
    if !(w >= 1.0 && h >= 1.0) { return None; }
    let dados = gridcraft_chart::resolve(wb, sheet, chart);
    let prims = gridcraft_chart::render(chart, &dados, w, h, &gridcraft_chart::ApproxMeasure);
    desenhar(&prims, w, h, 8 * 1024 * 1024)
}

/// Minigráfico de uma célula.
pub fn mini(wb: &Workbook, si: usize, s: &gridcraft_engine::model::Sparkline, w: f32, h: f32) -> Option<String> {
    let valores: Vec<Option<f64>> = match gridcraft_engine::calc::evaluate(wb, si, s.cell, &s.source) {
        gridcraft_engine::core::Value::Array(a) => a.iter().take(10_000).map(gridcraft_engine::core::Value::as_f64).collect(),
        v => vec![v.as_f64()],
    };
    let [r, g, b] = s.color.resolve(&wb.theme).unwrap_or([0x53, 0x6f, 0x96]);
    desenhar(&gridcraft_chart::render_sparkline(s.kind, &valores, [r, g, b, 255], s.markers, w, h), w, h, 64 * 1024)
}

/// Equação em SVG; `None` quando o texto não é LaTeX válido. As medidas do motor são em "em".
pub fn equacao(latex: &str, pt: f32) -> Option<String> {
    use gridcraft_engine::math::{Face, Item, PathCmd};
    let m = gridcraft_engine::math::layout(latex).ok()?;
    let (w, h) = (m.width.max(0.1), (m.height + m.depth).max(0.1));
    let tam = pt * 96.0 / 72.0;
    let cor = |c: Option<[u8; 3]>| c.map_or("currentColor".into(), |[r, g, b]| format!("#{r:02x}{g:02x}{b:02x}"));
    let mut s = format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\" font-family=\"STIX Two Math,STIX Two Text,Times New Roman,serif\">", num(w * tam), num(h * tam), num(w * 100.0), num(h * 100.0));
    for i in &m.items {
        match i {
            Item::Glyph(g) => {
                let estilo = match g.face {
                    Face::Italic | Face::SansItalic => " font-style=\"italic\"",
                    Face::Bold | Face::SansBold => " font-weight=\"bold\"",
                    Face::BoldItalic => " font-style=\"italic\" font-weight=\"bold\"",
                    _ => "",
                };
                let _ = write!(s, "<text x=\"{}\" y=\"{}\" font-size=\"{}\" textLength=\"{}\" lengthAdjust=\"spacingAndGlyphs\" fill=\"{}\"{estilo}>{}</text>", num(g.x * 100.0), num(g.y * 100.0), num(g.size * 100.0), num((g.width * 100.0).max(1.0)), cor(g.color), esc(&g.alt.unwrap_or(g.ch).to_string()));
            }
            Item::Rule(r) => {
                let _ = write!(s, "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"{}\"/>", num(r.x * 100.0), num(r.y * 100.0), num(r.width * 100.0), num((r.height * 100.0).max(3.0)), cor(r.color));
            }
            Item::Path(p) => {
                let (ox, oy) = (p.x, p.y);
                let xy = |x: f32, y: f32| format!("{} {}", num((ox + x) * 100.0), num((oy + y) * 100.0));
                let d: String = p.commands.iter().map(|c| match *c {
                    PathCmd::MoveTo(x, y) => format!("M{}", xy(x, y)),
                    PathCmd::LineTo(x, y) => format!("L{}", xy(x, y)),
                    PathCmd::QuadTo(a, b, x, y) => format!("Q{} {}", xy(a, b), xy(x, y)),
                    PathCmd::CubicTo(a, b, c, e, x, y) => format!("C{} {} {}", xy(a, b), xy(c, e), xy(x, y)),
                    PathCmd::Close => "Z".into(),
                }).collect();
                let c = cor(p.color);
                let _ = if p.fill { write!(s, "<path d=\"{d}\" fill=\"{c}\"/>") } else { write!(s, "<path d=\"{d}\" fill=\"none\" stroke=\"{c}\" stroke-width=\"4\"/>") };
            }
        }
    }
    s.push_str("</svg>");
    Some(s)
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}
fn desenhar(prims: &[Prim], w: f32, h: f32, budget: usize) -> Option<String> {
    let mut out = String::new();
    let _ = write!(
        out,
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\" font-family=\"Helvetica,Arial,sans-serif\">"
    );
    for p in prims {
        if out.len() > budget {
            return None;
        }
        match p {
            Prim::Rect { x, y, w, h, fill, stroke, radius } => {
                let _ = write!(out, "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\"", num(*x), num(*y), num(*w), num(*h));
                if *radius > 0.0 {
                    let _ = write!(out, " rx=\"{}\"", num(*radius));
                }
                paint(&mut out, *fill, *stroke);
                out.push_str("/>");
            }
            Prim::Line { pts, color, width, dash } => {
                let _ = write!(out, "<polyline points=\"{}\"", points(pts));
                paint(&mut out, None, Some((*color, *width)));
                if *dash {
                    out.push_str(" stroke-dasharray=\"3 2\"");
                }
                out.push_str("/>");
            }
            Prim::Polygon { pts, fill, stroke } => {
                let _ = write!(out, "<polygon points=\"{}\"", points(pts));
                paint(&mut out, Some(*fill), *stroke);
                out.push_str("/>");
            }
            Prim::Wedge { cx, cy, r_outer, r_inner, a0, a1, fill, stroke } => {
                let _ = write!(out, "<path d=\"{}\"", wedge_path(*cx, *cy, *r_outer, *r_inner, *a0, *a1));
                paint(&mut out, Some(*fill), *stroke);
                out.push_str("/>");
            }
            Prim::Circle { cx, cy, r, fill, stroke } => {
                let _ = write!(out, "<circle cx=\"{}\" cy=\"{}\" r=\"{}\"", num(*cx), num(*cy), num(*r));
                paint(&mut out, *fill, *stroke);
                out.push_str("/>");
            }
            Prim::Text { x, y, text, size, color, bold, align, valign, rotation } => {
                // Baseline offsets as in the PDF export.
                let dy = match valign {
                    VAlign::Top => size * 0.78,
                    VAlign::Middle => size * 0.35,
                    VAlign::Bottom => -size * 0.21,
                };
                let anchor = match align {
                    HAlign::Left => "start",
                    HAlign::Center => "middle",
                    HAlign::Right => "end",
                };
                let _ = write!(out, "<text x=\"{}\" y=\"{}\" font-size=\"{}\" text-anchor=\"{anchor}\"", num(*x), num(y + dy), num(*size));
                if *bold {
                    out.push_str(" font-weight=\"bold\"");
                }
                if rotation.is_finite() && *rotation != 0.0 {
                    let _ = write!(out, " transform=\"rotate({} {} {})\"", num(rotation.to_degrees()), num(*x), num(*y));
                }
                let _ = write!(out, " fill=\"{}\"{}>{}</text>", hex(*color), opacity("fill", *color), esc(&crate::planilha::numero_br(text)));
            }
        }
    }
    out.push_str("</svg>");
    (out.len() <= budget).then_some(out)
}

/// Fill and stroke attributes of an open shape element; the caller closes it.
fn paint(out: &mut String, fill: Option<Rgba>, stroke: Option<(Rgba, f32)>) {
    match fill {
        Some(c) => {
            let _ = write!(out, " fill=\"{}\"{}", hex(c), opacity("fill", c));
        }
        None => out.push_str(" fill=\"none\""),
    }
    if let Some((c, w)) = stroke {
        let _ = write!(out, " stroke=\"{}\" stroke-width=\"{}\"{}", hex(c), num(w), opacity("stroke", c));
    }
}

/// A pie or doughnut sector. Angles run clockwise from 12 o'clock, like the chart crate's.
fn wedge_path(cx: f32, cy: f32, r_outer: f32, r_inner: f32, a0: f32, a1: f32) -> String {
    let span = (a1 - a0).clamp(-std::f32::consts::TAU + 0.001, std::f32::consts::TAU - 0.001);
    let a1 = a0 + span;
    let at = |a: f32, r: f32| format!("{} {}", num(cx + r * a.sin()), num(cy - r * a.cos()));
    let large = u8::from(span.abs() > std::f32::consts::PI);
    let sweep = u8::from(span >= 0.0);
    let mut d = format!("M{} A{r} {r} 0 {large} {sweep} {}", at(a0, r_outer), at(a1, r_outer), r = num(r_outer));
    if r_inner > 0.0 {
        let _ = write!(d, " L{} A{r} {r} 0 {large} {} {} Z", at(a1, r_inner), 1 - sweep, at(a0, r_inner), r = num(r_inner));
    } else {
        let _ = write!(d, " L{} {} Z", num(cx), num(cy));
    }
    d
}

fn points(pts: &[[f32; 2]]) -> String {
    pts.iter().map(|p| format!("{},{}", num(p[0]), num(p[1]))).collect::<Vec<_>>().join(" ")
}

fn hex(c: Rgba) -> String {
    format!("#{:02x}{:02x}{:02x}", c[0], c[1], c[2])
}

fn opacity(attr: &str, c: Rgba) -> String {
    if c[3] == 255 { String::new() } else { format!(" {attr}-opacity=\"{:.2}\"", f32::from(c[3]) / 255.0) }
}

/// A coordinate with two decimals; a non-finite value is 0 so the SVG stays well-formed.
fn num(v: f32) -> String {
    if !v.is_finite() {
        return "0".into();
    }
    let s = format!("{v:.2}");
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

