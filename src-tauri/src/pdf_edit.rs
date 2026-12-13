//! Escritório › PDF (decisão #171): ler, juntar, girar/excluir/reordenar páginas, anotar e assinar (assinatura VISUAL).
//! Tudo com o `lopdf` que já estava no projeto. Todo caminho vindo da UI passa por `files::scoped()`, e o resultado
//! vai sempre para um arquivo novo: nunca sobrescreve a origem.
//! Coordenadas vindas da UI são frações da página (0..1) a partir do canto de cima à esquerda, sem considerar /Rotate.
//! A assinatura é uma imagem desenhada pelo usuário carimbada na página: não é assinatura digital com certificado.

use base64::Engine;
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// `Real` é f32 ou f64 conforme a versão do lopdf: `.into()` serve às duas.
#[allow(clippy::useless_conversion)]
fn real(x: f32) -> Object {
    Object::Real(x.into())
}

fn num(o: &Object) -> Option<f32> {
    match o {
        Object::Integer(i) => Some(*i as f32),
        Object::Real(r) => Some(*r),
        _ => None,
    }
}

const MAX_PAGINAS: usize = 5000;
const MAX_NOTAS: usize = 500;
const MAX_TEXTO: usize = 4000;
const MAX_PNG: usize = 8 * 1024 * 1024;

// ---------------------------------------------------------------- leitura e gravação

fn carregar(bytes: &[u8]) -> Result<Document, String> {
    if !bytes.starts_with(b"%PDF") {
        return Err("O arquivo não parece ser um PDF.".into());
    }
    let doc = Document::load_mem(bytes).map_err(|e| format!("Não consegui ler o PDF: {e}"))?;
    if doc.is_encrypted() {
        return Err("Este PDF é protegido por senha; abra e salve sem proteção antes de editar.".into());
    }
    if doc.get_pages().is_empty() {
        return Err("O PDF não tem páginas.".into());
    }
    Ok(doc)
}

fn ler(path: &str) -> Result<(PathBuf, Document), String> {
    let p = crate::files::scoped(path)?;
    let bytes = std::fs::read(&p).map_err(|e| format!("Não consegui abrir o arquivo: {e}"))?;
    Ok((p, carregar(&bytes)?))
}

/// Destino: dentro da pasta pessoal, terminando em .pdf e diferente de qualquer origem.
fn destino(saida: &str, origens: &[&Path]) -> Result<PathBuf, String> {
    let s = crate::files::scoped_gravar(saida)?;
    if !s.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("pdf")) {
        return Err("O arquivo de saída precisa terminar em .pdf.".into());
    }
    if origens.contains(&s.as_path()) {
        return Err("Salve num arquivo novo: o original não é sobrescrito.".into());
    }
    Ok(s)
}

fn gravar(doc: &mut Document, saida: &Path) -> Result<(), String> {
    let mut buf = Vec::new();
    doc.save_to(&mut buf).map_err(es)?;
    let tmp = saida.with_extension("pdf.parcial");
    std::fs::write(&tmp, &buf).map_err(es)?;
    std::fs::rename(&tmp, saida).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        es(e)
    })
}

// ---------------------------------------------------------------- árvore de páginas

fn raiz_paginas(doc: &Document) -> Result<ObjectId, String> {
    doc.catalog().map_err(es)?.get(b"Pages").and_then(Object::as_reference).map_err(|_| "PDF sem árvore de páginas.".to_string())
}

/// Atributo da página, herdado dos nós /Pages acima dela quando ela não tem (MediaBox, Resources, Rotate, CropBox).
fn herdado(doc: &Document, page: ObjectId, chave: &[u8]) -> Option<Object> {
    let mut id = page;
    for _ in 0..64 {
        let d = doc.get_dictionary(id).ok()?;
        if let Ok(v) = d.get(chave) {
            return Some(v.clone());
        }
        id = d.get(b"Parent").and_then(Object::as_reference).ok()?;
    }
    None
}

fn retangulo_de(doc: &Document, page: ObjectId, chave: &[u8]) -> Option<[f32; 4]> {
    let arr = match herdado(doc, page, chave)? {
        Object::Reference(r) => doc.get_object(r).ok()?.as_array().ok()?.clone(),
        Object::Array(a) => a,
        _ => return None,
    };
    let [a, b, c, d] = arr.as_slice() else { return None };
    let (x0, y0, x1, y1) = (num(a)?, num(b)?, num(c)?, num(d)?);
    Some([x0.min(x1), y0.min(y1), x0.max(x1), y0.max(y1)])
}

/// A parte da página que se vê (CropBox dentro da MediaBox), como nos leitores de PDF e em `pdf_ver.rs`. É sobre ela que
/// valem as frações vindas da interface.
fn caixa(doc: &Document, page: ObjectId) -> [f32; 4] {
    let m = retangulo_de(doc, page, b"MediaBox").unwrap_or([0.0, 0.0, 612.0, 792.0]); // Carta, o padrão da especificação
    match retangulo_de(doc, page, b"CropBox") {
        Some(c) => {
            let i = [c[0].max(m[0]), c[1].max(m[1]), c[2].min(m[2]), c[3].min(m[3])];
            if i[2] - i[0] > 1.0 && i[3] - i[1] > 1.0 { i } else { m }
        }
        None => m,
    }
}

fn rotacao(doc: &Document, page: ObjectId) -> i64 {
    herdado(doc, page, b"Rotate").and_then(|o| o.as_i64().ok()).unwrap_or(0).rem_euclid(360)
}

/// Copia para a própria página o que ela herdava, para poder mudar a árvore sem perder tamanho, recursos e giro.
fn materializar(doc: &mut Document, page: ObjectId) -> Result<(), String> {
    let mut faltam = Vec::new();
    for k in [&b"MediaBox"[..], b"Resources", b"Rotate", b"CropBox"] {
        let tem = doc.get_dictionary(page).map_err(es)?.has(k);
        if !tem {
            if let Some(v) = herdado(doc, page, k) {
                faltam.push((k.to_vec(), v));
            }
        }
    }
    let d = doc.get_dictionary_mut(page).map_err(es)?;
    for (k, v) in faltam {
        d.set(k, v);
    }
    Ok(())
}

/// Deixa a árvore plana: um nó /Pages com as páginas na ordem dada.
fn reconstruir(doc: &mut Document, paginas: &[ObjectId]) -> Result<(), String> {
    let raiz = raiz_paginas(doc)?;
    for &p in paginas {
        materializar(doc, p)?;
    }
    for &p in paginas {
        doc.get_dictionary_mut(p).map_err(es)?.set("Parent", Object::Reference(raiz));
    }
    let r = doc.get_dictionary_mut(raiz).map_err(es)?;
    r.set("Kids", Object::Array(paginas.iter().map(|&p| Object::Reference(p)).collect()));
    r.set("Count", Object::Integer(paginas.len() as i64));
    for k in [&b"MediaBox"[..], b"Resources", b"Rotate", b"CropBox"] {
        r.remove(k);
    }
    Ok(())
}

fn pagina_id(doc: &Document, n: u32) -> Result<ObjectId, String> {
    doc.get_pages().get(&n).copied().ok_or_else(|| format!("A página {n} não existe."))
}

// ---------------------------------------------------------------- informações

#[derive(Serialize, Debug, PartialEq)]
pub struct PaginaInfo {
    pub largura: f32,
    pub altura: f32,
    pub rotacao: i64,
    pub notas: usize,
}

#[derive(Serialize, Debug)]
pub struct PdfInfo {
    pub paginas: Vec<PaginaInfo>,
    pub titulo: String,
}

fn annots_len(doc: &Document, page: ObjectId) -> usize {
    match doc.get_dictionary(page).ok().and_then(|d| d.get(b"Annots").ok()) {
        Some(Object::Array(a)) => a.len(),
        Some(Object::Reference(r)) => doc.get_object(*r).ok().and_then(|o| o.as_array().ok()).map_or(0, |a| a.len()),
        _ => 0,
    }
}

fn texto_de(o: &Object) -> Option<String> {
    let b = o.as_str().ok()?;
    if b.starts_with(&[0xFE, 0xFF]) {
        let u: Vec<u16> = b[2..].chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
        Some(String::from_utf16_lossy(&u))
    } else {
        Some(b.iter().map(|&c| c as char).collect())
    }
}

pub fn info_de(doc: &Document) -> PdfInfo {
    let paginas = doc
        .get_pages()
        .values()
        .map(|&id| {
            let [x0, y0, x1, y1] = caixa(doc, id);
            PaginaInfo { largura: x1 - x0, altura: y1 - y0, rotacao: rotacao(doc, id), notas: annots_len(doc, id) }
        })
        .collect();
    let titulo = doc
        .trailer
        .get(b"Info")
        .and_then(Object::as_reference)
        .ok()
        .and_then(|r| doc.get_dictionary(r).ok())
        .and_then(|d| d.get(b"Title").ok())
        .and_then(texto_de)
        .unwrap_or_default();
    PdfInfo { paginas, titulo }
}

#[tauri::command]
pub async fn pdf_info(path: String) -> Result<PdfInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (_, doc) = ler(&path)?;
        Ok(info_de(&doc))
    })
    .await
    .map_err(es)?
}

// ---------------------------------------------------------------- juntar

/// Junta `outros` ao fim de `base`, na ordem. As páginas ficam numa árvore plana.
pub fn juntar_docs(mut base: Document, outros: Vec<Document>) -> Result<Document, String> {
    let mut ordem: Vec<ObjectId> = base.get_pages().values().copied().collect();
    for mut d in outros {
        d.renumber_objects_with(base.max_id + 1);
        let paginas: Vec<ObjectId> = d.get_pages().values().copied().collect();
        for &p in &paginas {
            materializar(&mut d, p)?;
        }
        // o catálogo e a raiz de páginas do outro documento não entram: só as páginas e o que elas usam
        let cat = d.trailer.get(b"Root").and_then(Object::as_reference).ok();
        let raiz = raiz_paginas(&d).ok();
        for (id, obj) in std::mem::take(&mut d.objects) {
            if Some(id) == cat || Some(id) == raiz {
                continue;
            }
            base.objects.insert(id, obj);
        }
        base.max_id = base.max_id.max(d.max_id);
        ordem.extend(paginas);
        if ordem.len() > MAX_PAGINAS {
            return Err(format!("O resultado passaria de {MAX_PAGINAS} páginas."));
        }
    }
    reconstruir(&mut base, &ordem)?;
    Ok(base)
}

#[derive(Serialize, Debug)]
pub struct Resultado {
    pub path: String,
    pub paginas: usize,
}

#[tauri::command]
pub async fn pdf_juntar(paths: Vec<String>, saida: String) -> Result<Resultado, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if paths.len() < 2 {
            return Err("Escolha pelo menos dois PDFs para juntar.".to_string());
        }
        if paths.len() > 100 {
            return Err("Junte no máximo 100 PDFs de uma vez.".to_string());
        }
        let mut docs = Vec::new();
        let mut origens = Vec::new();
        for p in &paths {
            let (caminho, d) = ler(p)?;
            origens.push(caminho);
            docs.push(d);
        }
        let s = destino(&saida, &origens.iter().map(PathBuf::as_path).collect::<Vec<_>>())?;
        let base = docs.remove(0);
        let mut doc = juntar_docs(base, docs)?;
        let n = doc.get_pages().len();
        gravar(&mut doc, &s)?;
        Ok(Resultado { path: s.to_string_lossy().into(), paginas: n })
    })
    .await
    .map_err(es)?
}

// ---------------------------------------------------------------- páginas: ordem, exclusão e giro

#[derive(Deserialize, Debug, Clone)]
pub struct Giro {
    pub pagina: u32,
    pub graus: i64,
}

fn girar(doc: &mut Document, giros: &[Giro]) -> Result<(), String> {
    for g in giros {
        if g.graus % 90 != 0 {
            return Err("Gire em múltiplos de 90 graus.".into());
        }
        let id = pagina_id(doc, g.pagina)?;
        let atual = rotacao(doc, id);
        doc.get_dictionary_mut(id).map_err(es)?.set("Rotate", Object::Integer((atual + g.graus).rem_euclid(360)));
    }
    Ok(())
}

/// `ordem`: números das páginas (1..n) na ordem nova; as que ficarem de fora são excluídas.
/// `giros`: graus somados ao giro atual (múltiplos de 90), pela numeração original.
pub fn reorganizar(doc: &mut Document, ordem: &[u32], giros: &[Giro]) -> Result<(), String> {
    let total = doc.get_pages().len() as u32;
    if ordem.is_empty() {
        return Err("O PDF precisa ficar com pelo menos uma página.".into());
    }
    let mut vistas = std::collections::HashSet::new();
    for &n in ordem {
        if n == 0 || n > total {
            return Err(format!("A página {n} não existe."));
        }
        if !vistas.insert(n) {
            return Err(format!("A página {n} aparece duas vezes."));
        }
    }
    girar(doc, giros)?;
    let ids: Vec<ObjectId> = ordem.iter().map(|&n| pagina_id(doc, n)).collect::<Result<_, _>>()?;
    reconstruir(doc, &ids)?;
    doc.prune_objects();
    Ok(())
}

#[tauri::command]
pub async fn pdf_paginas(path: String, saida: String, ordem: Vec<u32>, giros: Vec<Giro>) -> Result<Resultado, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (origem, mut doc) = ler(&path)?;
        let s = destino(&saida, &[origem.as_path()])?;
        reorganizar(&mut doc, &ordem, &giros)?;
        let n = doc.get_pages().len();
        gravar(&mut doc, &s)?;
        Ok(Resultado { path: s.to_string_lossy().into(), paginas: n })
    })
    .await
    .map_err(es)?
}

// ---------------------------------------------------------------- anotações

#[derive(Deserialize, Debug, Clone, Copy)]
pub struct Area {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Deserialize, Debug, Clone)]
pub struct Nota {
    pub pagina: u32,
    /// "nota" (ícone de comentário), "texto" (texto livre na página) ou "realce"
    pub tipo: String,
    pub area: Area,
    #[serde(default)]
    pub texto: String,
    #[serde(default)]
    pub cor: Option<String>,
}

/// Fração da página (de cima à esquerda) → retângulo em pontos do PDF (de baixo à esquerda).
fn retangulo(doc: &Document, page: ObjectId, a: Area) -> Result<[f32; 4], String> {
    let ok = |v: f32| v.is_finite() && (0.0..=1.0).contains(&v);
    if !(ok(a.x) && ok(a.y) && ok(a.w) && ok(a.h)) || a.w <= 0.0 || a.h <= 0.0 || a.x + a.w > 1.0001 || a.y + a.h > 1.0001 {
        return Err("A área precisa ficar dentro da página.".into());
    }
    let [x0, y0, x1, y1] = caixa(doc, page);
    let (lw, lh) = (x1 - x0, y1 - y0);
    let llx = x0 + a.x * lw;
    let ury = y1 - a.y * lh;
    Ok([llx, ury - a.h * lh, llx + a.w * lw, ury])
}

fn cor(hex: Option<&str>, padrao: [f32; 3]) -> [f32; 3] {
    let h = hex.unwrap_or("").trim_start_matches('#');
    if h.len() == 6 && h.chars().all(|c| c.is_ascii_hexdigit()) {
        let v = |i: usize| u8::from_str_radix(&h[i..i + 2], 16).map(|b| b as f32 / 255.0).unwrap_or(0.0);
        [v(0), v(2), v(4)]
    } else {
        padrao
    }
}

/// Texto de PDF: ASCII como está; o resto em UTF-16BE com BOM (acentos aparecem certos nos leitores).
fn texto_pdf(s: &str) -> Object {
    if s.is_ascii() {
        Object::string_literal(s)
    } else {
        let mut b = vec![0xFE, 0xFF];
        for u in s.encode_utf16() {
            b.extend_from_slice(&u.to_be_bytes());
        }
        Object::String(b, lopdf::StringFormat::Hexadecimal)
    }
}

/// Para desenhar com a fonte padrão (WinAnsi): Latin-1 direto, o que não couber vira "?"; parênteses escapados.
fn winansi(s: &str) -> Vec<u8> {
    let mut out = Vec::new();
    for c in s.chars() {
        let b = if (c as u32) < 256 { c as u32 as u8 } else { b'?' };
        if matches!(b, b'(' | b')' | b'\\') {
            out.push(b'\\');
        }
        out.push(b);
    }
    out
}

fn fonte_padrao(doc: &mut Document) -> ObjectId {
    doc.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding" })
}

/// Matriz de giro que deixa o desenho em pé numa página com /Rotate: só a parte linear [a b c d].
fn em_pe(graus: i64) -> [f32; 4] {
    match graus.rem_euclid(360) {
        90 => [0.0, 1.0, -1.0, 0.0],
        180 => [-1.0, 0.0, 0.0, -1.0],
        270 => [0.0, -1.0, 1.0, 0.0],
        _ => [1.0, 0.0, 0.0, 1.0],
    }
}

fn forma(doc: &mut Document, w: f32, h: f32, giro: i64, recursos: Dictionary, conteudo: Vec<u8>) -> ObjectId {
    let m = em_pe(giro);
    let d = dictionary! {
        "Type" => "XObject", "Subtype" => "Form",
        "Matrix" => vec![real(m[0]), real(m[1]), real(m[2]), real(m[3]), real(0.0), real(0.0)],
        "BBox" => vec![real(0.0), real(0.0), real(w), real(h)],
        "Resources" => recursos,
    };
    doc.add_object(Stream::new(d, conteudo))
}

/// Quebra o texto em linhas que cabem na largura (estimativa da Helvetica: ~0,5 em por caractere).
fn linhas(texto: &str, largura: f32, corpo: f32) -> Vec<String> {
    let max = ((largura / (corpo * 0.5)).floor() as usize).max(1);
    let mut out = Vec::new();
    for par in texto.lines() {
        let mut atual = String::new();
        for palavra in par.split_whitespace() {
            if !atual.is_empty() && atual.chars().count() + 1 + palavra.chars().count() > max {
                out.push(std::mem::take(&mut atual));
            }
            if !atual.is_empty() {
                atual.push(' ');
            }
            atual.push_str(palavra);
        }
        out.push(atual);
    }
    out
}

fn anexar_annot(doc: &mut Document, page: ObjectId, annot: ObjectId) -> Result<(), String> {
    let atual = doc.get_dictionary(page).map_err(es)?.get(b"Annots").ok().cloned();
    match atual {
        Some(Object::Reference(r)) => {
            doc.get_object_mut(r).and_then(Object::as_array_mut).map_err(es)?.push(Object::Reference(annot));
        }
        Some(Object::Array(mut a)) => {
            a.push(Object::Reference(annot));
            doc.get_dictionary_mut(page).map_err(es)?.set("Annots", Object::Array(a));
        }
        _ => {
            doc.get_dictionary_mut(page).map_err(es)?.set("Annots", Object::Array(vec![Object::Reference(annot)]));
        }
    }
    Ok(())
}

pub fn anotar(doc: &mut Document, notas: &[Nota]) -> Result<usize, String> {
    if notas.is_empty() {
        return Err("Nenhuma anotação para gravar.".into());
    }
    if notas.len() > MAX_NOTAS {
        return Err(format!("No máximo {MAX_NOTAS} anotações de uma vez."));
    }
    let agora = chrono::Local::now().format("D:%Y%m%d%H%M%S").to_string();
    let mut fonte: Option<ObjectId> = None;
    for n in notas {
        if n.texto.chars().count() > MAX_TEXTO {
            return Err(format!("Texto de anotação acima de {MAX_TEXTO} caracteres."));
        }
        let page = pagina_id(doc, n.pagina)?;
        let r = retangulo(doc, page, n.area)?;
        let giro = rotacao(doc, page);
        // medidas como a pessoa vê: numa página deitada, largura e altura trocam
        let (w, h) = if giro.rem_euclid(180) == 90 { (r[3] - r[1], r[2] - r[0]) } else { (r[2] - r[0], r[3] - r[1]) };
        let rect = Object::Array(r.iter().map(|&v| real(v)).collect());
        let annot = match n.tipo.as_str() {
            "nota" => {
                let c = cor(n.cor.as_deref(), [1.0, 0.82, 0.2]);
                if n.texto.trim().is_empty() {
                    return Err("A nota precisa de um texto.".into());
                }
                // ícone de 20 pt no canto de cima à esquerda da área
                let rect = Object::Array(vec![real(r[0]), real(r[3] - 20.0), real(r[0] + 20.0), real(r[3])]);
                dictionary! {
                    "Type" => "Annot", "Subtype" => "Text", "Rect" => rect, "Contents" => texto_pdf(&n.texto),
                    "Name" => "Comment", "Open" => false, "F" => 4i64, "M" => Object::string_literal(agora.clone()),
                    "C" => vec![real(c[0]), real(c[1]), real(c[2])],
                }
            }
            "texto" => {
                if n.texto.trim().is_empty() {
                    return Err("O texto livre precisa de um texto.".into());
                }
                let c = cor(n.cor.as_deref(), [0.0, 0.0, 0.0]);
                let f = *fonte.get_or_insert_with(|| fonte_padrao(doc));
                let corpo = 12.0_f32;
                let mut s = format!("BT /Helv {corpo} Tf {} {} {} rg {} TL 4 {} Td\n", c[0], c[1], c[2], corpo * 1.25, h - corpo - 2.0).into_bytes();
                for (i, l) in linhas(&n.texto, (w - 8.0).max(10.0), corpo).iter().enumerate() {
                    if i > 0 {
                        s.extend_from_slice(b"T*\n");
                    }
                    s.push(b'(');
                    s.extend(winansi(l));
                    s.extend_from_slice(b") Tj\n");
                }
                s.extend_from_slice(b"ET\n");
                let ap = forma(doc, w, h, giro, dictionary! { "Font" => dictionary! { "Helv" => Object::Reference(f) } }, s);
                dictionary! {
                    "Type" => "Annot", "Subtype" => "FreeText", "Rect" => rect, "Contents" => texto_pdf(&n.texto),
                    "DA" => Object::string_literal(format!("/Helv {corpo} Tf {} {} {} rg", c[0], c[1], c[2])),
                    "F" => 4i64, "M" => Object::string_literal(agora.clone()),
                    "AP" => dictionary! { "N" => Object::Reference(ap) },
                }
            }
            "realce" => {
                let c = cor(n.cor.as_deref(), [1.0, 0.92, 0.23]);
                let gs = dictionary! { "Type" => "ExtGState", "ca" => real(0.4), "BM" => "Multiply" };
                let s = format!("q /GS0 gs {} {} {} rg 0 0 {w} {h} re f Q\n", c[0], c[1], c[2]).into_bytes();
                let ap = forma(doc, w, h, giro, dictionary! { "ExtGState" => dictionary! { "GS0" => gs } }, s);
                let quad: Vec<Object> = [r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]].iter().map(|&v| real(v)).collect();
                let mut d = dictionary! {
                    "Type" => "Annot", "Subtype" => "Highlight", "Rect" => rect, "QuadPoints" => quad,
                    "C" => vec![real(c[0]), real(c[1]), real(c[2])], "CA" => real(0.4), "F" => 4i64,
                    "M" => Object::string_literal(agora.clone()), "AP" => dictionary! { "N" => Object::Reference(ap) },
                };
                if !n.texto.trim().is_empty() {
                    d.set("Contents", texto_pdf(&n.texto));
                }
                d
            }
            outro => return Err(format!("Tipo de anotação desconhecido: {outro}")),
        };
        let mut annot = annot;
        annot.set("P", Object::Reference(page));
        let id = doc.add_object(annot);
        anexar_annot(doc, page, id)?;
    }
    Ok(notas.len())
}

#[tauri::command]
pub async fn pdf_anotar(path: String, saida: String, notas: Vec<Nota>) -> Result<Resultado, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (origem, mut doc) = ler(&path)?;
        let s = destino(&saida, &[origem.as_path()])?;
        anotar(&mut doc, &notas)?;
        let n = doc.get_pages().len();
        gravar(&mut doc, &s)?;
        Ok(Resultado { path: s.to_string_lossy().into(), paginas: n })
    })
    .await
    .map_err(es)?
}

// ---------------------------------------------------------------- assinatura visual

/// Dicionário que a página usa (inline ou por referência), copiado para dentro dela para poder mudar só esta página.
fn dicionario_proprio(doc: &mut Document, page: ObjectId, chave: &[u8]) -> Result<Dictionary, String> {
    let v = doc.get_dictionary(page).map_err(es)?.get(chave).ok().cloned().or_else(|| herdado(doc, page, chave));
    Ok(match v {
        Some(Object::Dictionary(d)) => d,
        Some(Object::Reference(r)) => doc.get_dictionary(r).cloned().unwrap_or_else(|_| Dictionary::new()),
        _ => Dictionary::new(),
    })
}

fn sub_dicionario(doc: &Document, d: &Dictionary, chave: &[u8]) -> Dictionary {
    match d.get(chave) {
        Ok(Object::Dictionary(x)) => x.clone(),
        Ok(Object::Reference(r)) => doc.get_dictionary(*r).cloned().unwrap_or_else(|_| Dictionary::new()),
        _ => Dictionary::new(),
    }
}

/// Imagem RGBA → XObject RGB com máscara de transparência (o traço fica por cima do conteúdo, sem fundo branco).
fn imagem_xobject(doc: &mut Document, png: &[u8]) -> Result<(ObjectId, u32, u32), String> {
    let img = image::load_from_memory_with_format(png, image::ImageFormat::Png).map_err(|e| format!("Imagem da assinatura inválida: {e}"))?.to_rgba8();
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 || w > 3000 || h > 3000 {
        return Err("Imagem da assinatura com tamanho inválido.".into());
    }
    let mut rgb = Vec::with_capacity((w * h * 3) as usize);
    let mut alfa = Vec::with_capacity((w * h) as usize);
    for p in img.pixels() {
        rgb.extend_from_slice(&p.0[..3]);
        alfa.push(p.0[3]);
    }
    if alfa.iter().all(|&a| a == 0) {
        return Err("A assinatura está vazia: desenhe antes de aplicar.".into());
    }
    let mut mascara = Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Image", "Width" => w as i64, "Height" => h as i64, "ColorSpace" => "DeviceGray", "BitsPerComponent" => 8 }, alfa);
    let _ = mascara.compress();
    let smask = doc.add_object(mascara);
    let mut cor = Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Image", "Width" => w as i64, "Height" => h as i64, "ColorSpace" => "DeviceRGB", "BitsPerComponent" => 8, "SMask" => Object::Reference(smask) }, rgb);
    let _ = cor.compress();
    Ok((doc.add_object(cor), w, h))
}

pub fn assinar(doc: &mut Document, pagina: u32, area: Area, png: &[u8]) -> Result<(), String> {
    let page = pagina_id(doc, pagina)?;
    let r = retangulo(doc, page, area)?;
    let (img, iw, ih) = imagem_xobject(doc, png)?;
    // mantém a proporção da imagem dentro da área, centralizada
    let giro = rotacao(doc, page);
    let (lw, lh) = (r[2] - r[0], r[3] - r[1]);
    let (aw, ah) = if giro.rem_euclid(180) == 90 { (lh, lw) } else { (lw, lh) };
    let escala = (aw / iw as f32).min(ah / ih as f32);
    let (w, h) = (iw as f32 * escala, ih as f32 * escala);
    // a imagem fica em pé para quem lê a página: eixos girados e o conjunto centralizado na área
    let m = em_pe(giro);
    let (a, b, c, d) = (m[0] * w, m[1] * w, m[2] * h, m[3] * h);
    let (x, y) = (r[0] + (lw - a - c) / 2.0, r[1] + (lh - b - d) / 2.0);

    let mut recursos = dicionario_proprio(doc, page, b"Resources")?;
    let mut xobjs = sub_dicionario(doc, &recursos, b"XObject");
    let mut nome = String::from("ExcAss");
    let mut i = 0;
    while xobjs.has(nome.as_bytes()) {
        i += 1;
        nome = format!("ExcAss{i}");
    }
    xobjs.set(nome.clone(), Object::Reference(img));
    recursos.set("XObject", Object::Dictionary(xobjs));

    // o conteúdo antigo vai entre q/Q, para um estado gráfico deixado aberto não deslocar a assinatura
    let antes = doc.add_object(Stream::new(Dictionary::new(), b"q\n".to_vec()));
    let depois = doc.add_object(Stream::new(Dictionary::new(), format!("\nQ\nq {a} {b} {c} {d} {x} {y} cm /{nome} Do Q\n").into_bytes()));
    let antigos: Vec<Object> = match doc.get_dictionary(page).map_err(es)?.get(b"Contents").ok().cloned() {
        Some(Object::Reference(r)) => match doc.get_object(r) {
            Ok(Object::Array(a)) => a.clone(),
            _ => vec![Object::Reference(r)],
        },
        Some(Object::Array(a)) => a,
        _ => Vec::new(),
    };
    let mut conteudo = vec![Object::Reference(antes)];
    conteudo.extend(antigos);
    conteudo.push(Object::Reference(depois));
    let d = doc.get_dictionary_mut(page).map_err(es)?;
    d.set("Resources", Object::Dictionary(recursos));
    d.set("Contents", Object::Array(conteudo));
    Ok(())
}

fn bytes_do_png(png: &str) -> Result<Vec<u8>, String> {
    let dados = png.strip_prefix("data:image/png;base64,").unwrap_or(png);
    if dados.len() > MAX_PNG * 4 / 3 + 4 {
        return Err("Imagem da assinatura grande demais.".into());
    }
    base64::engine::general_purpose::STANDARD.decode(dados).map_err(|_| "Imagem da assinatura inválida.".into())
}

#[derive(Deserialize, Debug, Clone)]
pub struct Assinatura {
    pub pagina: u32,
    pub area: Area,
    pub png: String,
}

/// Tudo o que mudou na tela num arquivo só (decisão #229): anotações e assinaturas, pela numeração original, e depois a
/// ordem, os giros e as páginas que saíram.
#[tauri::command]
pub async fn pdf_gravar(path: String, saida: String, notas: Vec<Nota>, assinaturas: Vec<Assinatura>, ordem: Vec<u32>, giros: Vec<Giro>) -> Result<Resultado, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (origem, mut doc) = ler(&path)?;
        let s = destino(&saida, &[origem.as_path()])?;
        gravar_tudo(&mut doc, &notas, &assinaturas, &ordem, &giros)?;
        let n = doc.get_pages().len();
        gravar(&mut doc, &s)?;
        Ok(Resultado { path: s.to_string_lossy().into(), paginas: n })
    })
    .await
    .map_err(es)?
}

pub fn gravar_tudo(doc: &mut Document, notas: &[Nota], assinaturas: &[Assinatura], ordem: &[u32], giros: &[Giro]) -> Result<(), String> {
    // os giros primeiro: o texto e a assinatura saem em pé na posição em que a pessoa os viu
    girar(doc, giros)?;
    if !notas.is_empty() {
        anotar(doc, notas)?;
    }
    if assinaturas.len() > 50 {
        return Err("No máximo 50 assinaturas de uma vez.".into());
    }
    for a in assinaturas {
        assinar(doc, a.pagina, a.area, &bytes_do_png(&a.png)?)?;
    }
    reorganizar(doc, ordem, &[])
}

#[tauri::command]
pub async fn pdf_assinar(path: String, saida: String, pagina: u32, area: Area, png: String) -> Result<Resultado, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = bytes_do_png(&png)?;
        let (origem, mut doc) = ler(&path)?;
        let s = destino(&saida, &[origem.as_path()])?;
        assinar(&mut doc, pagina, area, &bytes)?;
        let n = doc.get_pages().len();
        gravar(&mut doc, &s)?;
        Ok(Resultado { path: s.to_string_lossy().into(), paginas: n })
    })
    .await
    .map_err(es)?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// PDF mínimo com `n` páginas A4, cada uma com um texto "Pagina k", e a árvore aninhada um nível
    /// (o MediaBox fica no nó /Pages, para testar a herança).
    fn pdf_minimo(n: usize) -> Document {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let meio_id = doc.new_object_id();
        let fonte = doc.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica" });
        let recursos = doc.add_object(dictionary! { "Font" => dictionary! { "F1" => Object::Reference(fonte) } });
        let mut kids = Vec::new();
        for k in 1..=n {
            let c = doc.add_object(Stream::new(Dictionary::new(), format!("BT /F1 24 Tf 72 720 Td (Pagina {k}) Tj ET").into_bytes()));
            let p = doc.add_object(dictionary! { "Type" => "Page", "Parent" => Object::Reference(meio_id), "Contents" => Object::Reference(c) });
            kids.push(Object::Reference(p));
        }
        doc.objects.insert(meio_id, Object::Dictionary(dictionary! { "Type" => "Pages", "Parent" => Object::Reference(pages_id), "Kids" => kids, "Count" => n as i64 }));
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages", "Kids" => vec![Object::Reference(meio_id)], "Count" => n as i64,
                "MediaBox" => vec![Object::Integer(0), Object::Integer(0), real(595.0), real(842.0)], "Resources" => Object::Reference(recursos),
            }),
        );
        let cat = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => Object::Reference(pages_id) });
        doc.trailer.set("Root", Object::Reference(cat));
        doc
    }

    fn ida_e_volta(doc: &mut Document) -> Document {
        let mut buf = Vec::new();
        doc.save_to(&mut buf).unwrap();
        carregar(&buf).unwrap()
    }

    fn png_ponto() -> Vec<u8> {
        let mut img = image::RgbaImage::new(40, 20);
        img.put_pixel(10, 10, image::Rgba([0, 0, 0, 255]));
        let mut out = std::io::Cursor::new(Vec::new());
        img.write_to(&mut out, image::ImageFormat::Png).unwrap();
        out.into_inner()
    }

    #[test]
    fn info_le_tamanho_herdado_e_giro() {
        let mut doc = pdf_minimo(2);
        let d = ida_e_volta(&mut doc);
        let i = info_de(&d);
        assert_eq!(i.paginas.len(), 2);
        assert_eq!(i.paginas[0], PaginaInfo { largura: 595.0, altura: 842.0, rotacao: 0, notas: 0 });
    }

    #[test]
    fn carregar_recusa_o_que_nao_e_pdf() {
        assert!(carregar(b"nada").is_err());
    }

    #[test]
    fn reorganiza_exclui_e_gira() {
        let mut doc = pdf_minimo(3);
        reorganizar(&mut doc, &[3, 1], &[Giro { pagina: 1, graus: 90 }, Giro { pagina: 3, graus: -90 }]).unwrap();
        let d = ida_e_volta(&mut doc);
        let i = info_de(&d);
        assert_eq!(i.paginas.len(), 2, "a página 2 saiu");
        assert_eq!(i.paginas[0].rotacao, 270, "a antiga 3 vem primeiro, girada -90");
        assert_eq!(i.paginas[1].rotacao, 90);
        assert_eq!(i.paginas[1].largura, 595.0, "o tamanho herdado foi copiado para a página");
        let texto = d.extract_text(&[1]).unwrap();
        assert!(texto.contains("Pagina 3"), "{texto}");
    }

    #[test]
    fn reorganizar_recusa_ordem_invalida() {
        let mut doc = pdf_minimo(2);
        assert!(reorganizar(&mut doc, &[], &[]).is_err());
        assert!(reorganizar(&mut doc, &[1, 1], &[]).is_err());
        assert!(reorganizar(&mut doc, &[3], &[]).is_err());
        assert!(reorganizar(&mut doc, &[1], &[Giro { pagina: 1, graus: 45 }]).is_err());
    }

    #[test]
    fn junta_na_ordem() {
        let a = pdf_minimo(2);
        let b = pdf_minimo(3);
        let mut doc = juntar_docs(a, vec![b]).unwrap();
        let d = ida_e_volta(&mut doc);
        assert_eq!(d.get_pages().len(), 5);
        assert!(d.extract_text(&[3]).unwrap().contains("Pagina 1"), "a 3ª página é a 1ª do segundo PDF");
        assert!(d.extract_text(&[5]).unwrap().contains("Pagina 3"));
        assert_eq!(info_de(&d).paginas[4].largura, 595.0);
    }

    #[test]
    fn anota_nota_texto_e_realce() {
        let mut doc = pdf_minimo(1);
        let area = Area { x: 0.1, y: 0.1, w: 0.4, h: 0.1 };
        let notas = vec![
            Nota { pagina: 1, tipo: "nota".into(), area, texto: "Revisar ação".into(), cor: None },
            Nota { pagina: 1, tipo: "texto".into(), area, texto: "Aprovado (com ressalvas)".into(), cor: Some("#1A8283".into()) },
            Nota { pagina: 1, tipo: "realce".into(), area, texto: String::new(), cor: None },
        ];
        assert_eq!(anotar(&mut doc, &notas).unwrap(), 3);
        let d = ida_e_volta(&mut doc);
        assert_eq!(info_de(&d).paginas[0].notas, 3);
        let p = *d.get_pages().get(&1).unwrap();
        let annots = d.get_dictionary(p).unwrap().get(b"Annots").unwrap().as_array().unwrap().clone();
        let tipos: Vec<Vec<u8>> = annots.iter().map(|a| d.get_dictionary(a.as_reference().unwrap()).unwrap().get(b"Subtype").unwrap().as_name().unwrap().to_vec()).collect();
        assert_eq!(tipos, vec![b"Text".to_vec(), b"FreeText".to_vec(), b"Highlight".to_vec()]);
        // retângulo em pontos, de baixo para cima: x de 59,5 a 297,5; y de 673,6 a 757,8
        let r = d.get_dictionary(annots[2].as_reference().unwrap()).unwrap().get(b"Rect").unwrap().as_array().unwrap().iter().map(|o| num(o).unwrap()).collect::<Vec<_>>();
        assert!((r[0] - 59.5).abs() < 0.1 && (r[3] - 757.8).abs() < 0.1, "{r:?}");
    }

    #[test]
    fn anotar_recusa_area_fora_e_tipo_desconhecido() {
        let mut doc = pdf_minimo(1);
        let fora = Area { x: 0.8, y: 0.1, w: 0.4, h: 0.1 };
        assert!(anotar(&mut doc, &[Nota { pagina: 1, tipo: "realce".into(), area: fora, texto: String::new(), cor: None }]).is_err());
        let ok = Area { x: 0.1, y: 0.1, w: 0.1, h: 0.1 };
        assert!(anotar(&mut doc, &[Nota { pagina: 1, tipo: "carimbo".into(), area: ok, texto: "x".into(), cor: None }]).is_err());
        assert!(anotar(&mut doc, &[Nota { pagina: 2, tipo: "nota".into(), area: ok, texto: "x".into(), cor: None }]).is_err());
        assert!(anotar(&mut doc, &[Nota { pagina: 1, tipo: "nota".into(), area: ok, texto: "  ".into(), cor: None }]).is_err());
    }

    #[test]
    fn assina_com_imagem_por_cima_do_conteudo() {
        let mut doc = pdf_minimo(2);
        assinar(&mut doc, 2, Area { x: 0.6, y: 0.85, w: 0.3, h: 0.1 }, &png_ponto()).unwrap();
        let d = ida_e_volta(&mut doc);
        let p = *d.get_pages().get(&2).unwrap();
        let pd = d.get_dictionary(p).unwrap();
        let res = pd.get(b"Resources").unwrap().as_dict().unwrap();
        let xo = res.get(b"XObject").unwrap().as_dict().unwrap();
        assert!(xo.has(b"ExcAss"));
        assert!(res.has(b"Font"), "os recursos herdados continuam");
        let conteudo = pd.get(b"Contents").unwrap().as_array().unwrap();
        assert_eq!(conteudo.len(), 3, "q, conteúdo antigo, Q + assinatura");
        let ultimo = d.get_object(conteudo[2].as_reference().unwrap()).unwrap().as_stream().unwrap();
        assert!(String::from_utf8_lossy(&ultimo.content).contains("/ExcAss Do"));
        // a página 1 não mudou
        let p1 = *d.get_pages().get(&1).unwrap();
        assert!(d.get_dictionary(p1).unwrap().get(b"Contents").unwrap().as_reference().is_ok());
        assert!(d.extract_text(&[2]).unwrap().contains("Pagina 2"));
    }

    #[test]
    fn grava_tudo_num_arquivo_e_deixa_em_pe_na_pagina_girada() {
        let mut doc = pdf_minimo(3);
        let png = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png_ponto()));
        let area = Area { x: 0.1, y: 0.1, w: 0.1, h: 0.3 };
        let nota = Nota { pagina: 2, tipo: "texto".into(), area, texto: "Em pé".into(), cor: None };
        gravar_tudo(&mut doc, &[nota], &[Assinatura { pagina: 2, area, png }], &[2, 1], &[Giro { pagina: 2, graus: 90 }]).unwrap();
        let d = ida_e_volta(&mut doc);
        assert_eq!(d.get_pages().len(), 2);
        let p = *d.get_pages().get(&1).unwrap();
        assert_eq!(rotacao(&d, p), 90);
        let pd = d.get_dictionary(p).unwrap();
        let fim = pd.get(b"Contents").unwrap().as_array().unwrap().last().unwrap().as_reference().unwrap();
        let s = String::from_utf8_lossy(&d.get_object(fim).unwrap().as_stream().unwrap().content).to_string();
        let m: Vec<f32> = s.split("q ").nth(1).unwrap().split(' ').take(6).map(|v| v.parse().unwrap()).collect();
        assert!(m[0].abs() < 1e-3 && m[3].abs() < 1e-3 && m[1] > 0.0 && m[2] < 0.0, "girada 90°: {m:?}");
        // cabe na área: x entre 10% e 20% da largura, mesmo com o eixo invertido
        assert!(m[4] + m[2] >= 59.4 && m[4] <= 119.2, "{m:?}");
        let an = pd.get(b"Annots").unwrap().as_array().unwrap()[0].as_reference().unwrap();
        let ap = d.get_dictionary(an).unwrap().get(b"AP").unwrap().as_dict().unwrap().get(b"N").unwrap().as_reference().unwrap();
        let bb = d.get_object(ap).unwrap().as_stream().unwrap().dict.get(b"BBox").unwrap().as_array().unwrap().clone();
        assert!(bb[2].as_float().unwrap() > bb[3].as_float().unwrap(), "o texto corre no lado comprido");
    }

    #[test]
    fn assinatura_vazia_e_recusada() {
        let mut doc = pdf_minimo(1);
        let mut out = std::io::Cursor::new(Vec::new());
        image::RgbaImage::new(10, 10).write_to(&mut out, image::ImageFormat::Png).unwrap();
        assert!(assinar(&mut doc, 1, Area { x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, &out.into_inner()).is_err());
        assert!(assinar(&mut doc, 1, Area { x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, b"nao e png").is_err());
    }

    #[test]
    fn texto_pdf_usa_utf16_com_acento() {
        assert!(matches!(texto_pdf("abc"), Object::String(ref b, _) if b == b"abc"));
        let Object::String(b, _) = texto_pdf("ação") else { panic!() };
        assert_eq!(&b[..2], &[0xFE, 0xFF]);
        assert_eq!(texto_de(&Object::String(b, lopdf::StringFormat::Hexadecimal)).unwrap(), "ação");
        assert_eq!(winansi("(a)é"), b"\\(a\\)\xe9".to_vec());
    }

    #[test]
    fn destino_recusa_sobrescrever_e_extensao_errada() {
        let casa = crate::contas::raiz();
        let origem = crate::files::scoped(&casa.join("exc-teste-origem.pdf").to_string_lossy()).unwrap();
        assert!(destino(&origem.to_string_lossy(), &[origem.as_path()]).is_err());
        assert!(destino(&casa.join("saida.txt").to_string_lossy(), &[]).is_err());
    }
}
