//! Escritório › PDF: mostrar as páginas (decisão #229). Quem desenha, lê o texto, o sumário e busca é o PDFKit do macOS; a
//! interface recebe imagens das páginas que estão na tela e a posição das linhas, para selecionar e copiar. Nos outros
//! sistemas `pdf_visor` devolve `false` e a tela usa o visualizador do WebView, sem miniaturas, sumário nem busca.
//! Todo caminho passa por `files::scoped()`. Áreas são frações da página como ela aparece (já girada), de cima à esquerda.

use serde::Serialize;

#[derive(Serialize, Debug, Clone, Copy, PartialEq)]
pub struct Caixa {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}
#[derive(Serialize, Debug)]
pub struct Linha {
    pub t: String,
    #[serde(flatten)]
    pub c: Caixa,
}
#[derive(Serialize, Debug)]
pub struct Elo {
    #[serde(flatten)]
    pub c: Caixa,
    pub url: Option<String>,
    pub pagina: Option<u32>,
}
#[derive(Serialize, Debug, Default)]
pub struct Camada {
    pub linhas: Vec<Linha>,
    pub elos: Vec<Elo>,
}
#[derive(Serialize, Debug)]
pub struct Item {
    pub titulo: String,
    pub pagina: Option<u32>,
    pub nivel: u8,
}
#[derive(Serialize, Debug)]
pub struct Achado {
    pub pagina: u32,
    pub trecho: String,
    pub caixas: Vec<Caixa>,
}

/// O Excalibur desenha as páginas neste sistema?
#[tauri::command]
pub fn pdf_visor() -> bool {
    cfg!(target_os = "macos")
}

/// A página (a partir de 1) desenhada com `largura` pixels, em JPEG.
#[tauri::command]
pub async fn pdf_pagina(path: String, pagina: u32, largura: u32) -> Result<tauri::ipc::Response, String> {
    fora(move || mac::pagina(&path, pagina, largura.clamp(40, 3200))).await.map(tauri::ipc::Response::new)
}
/// Linhas de texto e ligações de uma página.
#[tauri::command]
pub async fn pdf_camada(path: String, pagina: u32) -> Result<Camada, String> {
    fora(move || mac::camada(&path, pagina)).await
}
#[tauri::command]
pub async fn pdf_sumario(path: String) -> Result<Vec<Item>, String> {
    fora(move || mac::sumario(&path)).await
}
/// Até 500 ocorrências, sem diferenciar maiúsculas nem acentos.
#[tauri::command]
pub async fn pdf_buscar(path: String, texto: String) -> Result<Vec<Achado>, String> {
    let t = texto.trim().to_string();
    if t.chars().count() < 2 {
        return Ok(vec![]);
    }
    fora(move || mac::buscar(&path, &t)).await
}

async fn fora<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[cfg(not(target_os = "macos"))]
mod mac {
    use super::*;
    const SEM: &str = "Este sistema mostra o PDF pelo visualizador do WebView.";
    pub fn pagina(_: &str, _: u32, _: u32) -> Result<Vec<u8>, String> {
        Err(SEM.into())
    }
    pub fn camada(_: &str, _: u32) -> Result<Camada, String> {
        Err(SEM.into())
    }
    pub fn sumario(_: &str) -> Result<Vec<Item>, String> {
        Err(SEM.into())
    }
    pub fn buscar(_: &str, _: &str) -> Result<Vec<Achado>, String> {
        Err(SEM.into())
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use objc2::rc::{autoreleasepool, Allocated, Retained};
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send, Encode, Encoding, RefEncode};
    use objc2_foundation::NSString;
    use std::ffi::c_void;
    use std::path::PathBuf;
    use std::sync::Mutex;

    type Obj = AnyObject;
    const CROP: isize = 1; // kPDFDisplayBoxCropBox

    #[repr(C)]
    #[derive(Clone, Copy, Debug, Default)]
    struct Ponto {
        x: f64,
        y: f64,
    }
    #[repr(C)]
    #[derive(Clone, Copy, Debug, Default)]
    struct Tam {
        w: f64,
        h: f64,
    }
    #[repr(C)]
    #[derive(Clone, Copy, Debug, Default)]
    struct Ret {
        o: Ponto,
        t: Tam,
    }
    /// CGAffineTransform: x' = a·x + c·y + tx, y' = b·x + d·y + ty
    #[repr(C)]
    #[derive(Clone, Copy, Debug)]
    struct Afim {
        a: f64,
        b: f64,
        c: f64,
        d: f64,
        tx: f64,
        ty: f64,
    }
    #[repr(C)]
    struct Contexto([u8; 0]);
    // SAFETY: mesma disposição e mesmo nome dos tipos do CoreGraphics.
    unsafe impl Encode for Ponto {
        const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]);
    }
    unsafe impl Encode for Tam {
        const ENCODING: Encoding = Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]);
    }
    unsafe impl Encode for Ret {
        const ENCODING: Encoding = Encoding::Struct("CGRect", &[Ponto::ENCODING, Tam::ENCODING]);
    }
    unsafe impl Encode for Afim {
        const ENCODING: Encoding = Encoding::Struct("CGAffineTransform", &[f64::ENCODING, f64::ENCODING, f64::ENCODING, f64::ENCODING, f64::ENCODING, f64::ENCODING]);
    }
    unsafe impl RefEncode for Contexto {
        const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("CGContext", &[]));
    }

    #[link(name = "PDFKit", kind = "framework")]
    extern "C" {}
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGColorSpaceCreateDeviceRGB() -> *mut c_void;
        fn CGColorSpaceRelease(s: *mut c_void);
        fn CGBitmapContextCreate(dados: *mut c_void, w: usize, h: usize, bits: usize, linha: usize, cor: *mut c_void, info: u32) -> *mut Contexto;
        fn CGContextRelease(c: *mut Contexto);
        fn CGContextScaleCTM(c: *mut Contexto, x: f64, y: f64);
    }

    /// O documento aberto por último: rolar um PDF pede dezenas de páginas do mesmo arquivo. Um pedido por vez (o Mutex).
    struct Aberto {
        arq: PathBuf,
        mudou: Option<std::time::SystemTime>,
        doc: Retained<Obj>,
    }
    // SAFETY: o PDFDocument só é usado com o Mutex travado, por uma thread de cada vez; não é um objeto de interface.
    unsafe impl Send for Aberto {}
    static ABERTO: Mutex<Option<Aberto>> = Mutex::new(None);

    fn com<T>(path: &str, f: impl FnOnce(&Obj) -> Result<T, String>) -> Result<T, String> {
        let arq = crate::files::scoped(path)?;
        let mudou = std::fs::metadata(&arq).and_then(|m| m.modified()).ok();
        let mut g = ABERTO.lock().unwrap_or_else(|e| e.into_inner());
        autoreleasepool(|_| {
            if !g.as_ref().is_some_and(|a| a.arq == arq && a.mudou == mudou) {
                *g = None;
                let s = NSString::from_str(&arq.to_string_lossy());
                // SAFETY: construtores públicos do NSURL e do PDFDocument; o documento pode vir nulo (arquivo inválido).
                let doc: Option<Retained<Obj>> = unsafe {
                    let url: Retained<Obj> = msg_send![class!(NSURL), fileURLWithPath: &*s];
                    let a: Allocated<Obj> = msg_send![class!(PDFDocument), alloc];
                    msg_send![a, initWithURL: &*url]
                };
                let doc = doc.ok_or("Não foi possível ler este PDF.")?;
                let trancado: bool = unsafe { msg_send![&*doc, isLocked] };
                if trancado {
                    return Err("Este PDF tem senha de abertura e ainda não pode ser lido aqui.".into());
                }
                *g = Some(Aberto { arq, mudou, doc });
            }
            f(&g.as_ref().expect("acabou de abrir").doc)
        })
    }
    fn pagina_de(doc: &Obj, n: u32) -> Result<Retained<Obj>, String> {
        let total: usize = unsafe { msg_send![doc, pageCount] };
        if n == 0 || n as usize > total {
            return Err(format!("A página {n} não existe."));
        }
        let p: Option<Retained<Obj>> = unsafe { msg_send![doc, pageAtIndex: n as usize - 1] };
        p.ok_or_else(|| format!("A página {n} não abriu."))
    }
    fn numero(doc: &Obj, p: &Obj) -> Option<u32> {
        let i: usize = unsafe { msg_send![doc, indexForPage: p] };
        (i != isize::MAX as usize).then_some(i as u32 + 1) // NSNotFound
    }
    /// Tamanho da página como aparece (com o giro).
    fn tamanho(p: &Obj) -> Tam {
        let (b, giro): (Ret, isize) = unsafe { (msg_send![p, boundsForBox: CROP], msg_send![p, rotation]) };
        if giro.rem_euclid(180) == 90 { Tam { w: b.t.h, h: b.t.w } } else { b.t }
    }
    /// Retângulo em pontos da página → fração da página como aparece.
    fn fracao(p: &Obj, r: Ret) -> Caixa {
        let m: Afim = unsafe { msg_send![p, transformForBox: CROP] };
        let t = tamanho(p);
        let v = |x: f64, y: f64| (m.a * x + m.c * y + m.tx, m.b * x + m.d * y + m.ty);
        let ((x0, y0), (x1, y1)) = (v(r.o.x, r.o.y), v(r.o.x + r.t.w, r.o.y + r.t.h));
        let (esq, dir, baixo, cima) = (x0.min(x1), x0.max(x1), y0.min(y1), y0.max(y1));
        let a = |v: f64| (v.clamp(0.0, 1.0) * 1e5).round() / 1e5;
        Caixa { x: a(esq / t.w), y: a(1.0 - cima / t.h), w: a((dir - esq) / t.w), h: a((cima - baixo) / t.h) }
    }
    fn itens(l: &Obj) -> Vec<Retained<Obj>> {
        let n: usize = unsafe { msg_send![l, count] };
        (0..n).map(|i| unsafe { msg_send![l, objectAtIndex: i] }).collect()
    }
    fn texto(o: Option<Retained<NSString>>) -> String {
        o.map(|s| s.to_string()).unwrap_or_default()
    }

    pub fn pagina(path: &str, n: u32, largura: u32) -> Result<Vec<u8>, String> {
        let (w, h, px) = com(path, |doc| {
            let p = pagina_de(doc, n)?;
            let t = tamanho(&p);
            if !(t.w > 0.0 && t.h > 0.0) {
                return Err("Página sem tamanho.".into());
            }
            let w = largura as usize;
            let h = ((largura as f64 * t.h / t.w).round() as usize).clamp(1, 8000);
            let mut px = vec![255u8; w * h * 4]; // papel branco
            // SAFETY: o contexto escreve em `px`, que vive até CGContextRelease; 4 bytes por pixel, sem folga por linha;
            // kCGImageAlphaNoneSkipLast (5) ignora o quarto byte.
            unsafe {
                let cor = CGColorSpaceCreateDeviceRGB();
                let c = CGBitmapContextCreate(px.as_mut_ptr().cast(), w, h, 8, w * 4, cor, 5);
                CGColorSpaceRelease(cor);
                if c.is_null() {
                    return Err("Sem memória para desenhar a página.".into());
                }
                CGContextScaleCTM(c, w as f64 / t.w, h as f64 / t.h);
                let _: () = msg_send![&*p, drawWithBox: CROP, toContext: c];
                CGContextRelease(c);
            }
            Ok((w as u32, h as u32, px))
        })?;
        // fora da trava: comprimir não usa o documento
        let rgb: Vec<u8> = px.chunks_exact(4).flat_map(|c| [c[0], c[1], c[2]]).collect();
        let mut out = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 88).encode(&rgb, w, h, image::ExtendedColorType::Rgb8).map_err(|e| e.to_string())?;
        Ok(out)
    }

    pub fn camada(path: &str, n: u32) -> Result<Camada, String> {
        com(path, |doc| {
            let p = pagina_de(doc, n)?;
            let mut r = Camada::default();
            let b: Ret = unsafe { msg_send![&*p, boundsForBox: CROP] };
            let tudo: Option<Retained<Obj>> = unsafe { msg_send![&*p, selectionForRect: b] };
            if let Some(s) = tudo {
                let l: Retained<Obj> = unsafe { msg_send![&*s, selectionsByLine] };
                for s in itens(&l).into_iter().take(2000) {
                    let t = texto(unsafe { msg_send![&*s, string] });
                    let c = fracao(&p, unsafe { msg_send![&*s, boundsForPage: &*p] });
                    if !t.trim().is_empty() && c.w > 0.0 && c.h > 0.0 {
                        r.linhas.push(Linha { t: t.trim_end().to_string(), c });
                    }
                }
            }
            let l: Retained<Obj> = unsafe { msg_send![&*p, annotations] };
            for a in itens(&l).into_iter().take(500) {
                let tipo = texto(unsafe { msg_send![&*a, type] });
                if tipo != "Link" {
                    continue;
                }
                let url: Option<Retained<Obj>> = unsafe { msg_send![&*a, URL] };
                let url = url.map(|u| texto(unsafe { msg_send![&*u, absoluteString] })).filter(|u| u.starts_with("http://") || u.starts_with("https://") || u.starts_with("mailto:"));
                let pagina = if url.is_some() { None } else { destino(doc, unsafe { msg_send![&*a, destination] }) };
                if url.is_some() || pagina.is_some() {
                    r.elos.push(Elo { c: fracao(&p, unsafe { msg_send![&*a, bounds] }), url, pagina });
                }
            }
            Ok(r)
        })
    }
    fn destino(doc: &Obj, d: Option<Retained<Obj>>) -> Option<u32> {
        let p: Option<Retained<Obj>> = unsafe { msg_send![&*d?, page] };
        numero(doc, &*p?)
    }

    pub fn sumario(path: &str) -> Result<Vec<Item>, String> {
        fn descer(doc: &Obj, no: &Obj, nivel: u8, out: &mut Vec<Item>) {
            let n: usize = unsafe { msg_send![no, numberOfChildren] };
            for i in 0..n {
                if out.len() >= 3000 {
                    return;
                }
                let f: Option<Retained<Obj>> = unsafe { msg_send![no, childAtIndex: i] };
                let Some(f) = f else { continue };
                let titulo = texto(unsafe { msg_send![&*f, label] }).split_whitespace().collect::<Vec<_>>().join(" ");
                let pagina = destino(doc, unsafe { msg_send![&*f, destination] });
                if !titulo.is_empty() {
                    out.push(Item { titulo, pagina, nivel });
                }
                if nivel < 6 {
                    descer(doc, &f, nivel + 1, out);
                }
            }
        }
        com(path, |doc| {
            let mut out = Vec::new();
            let raiz: Option<Retained<Obj>> = unsafe { msg_send![doc, outlineRoot] };
            if let Some(r) = raiz {
                descer(doc, &r, 0, &mut out);
            }
            Ok(out)
        })
    }

    pub fn buscar(path: &str, t: &str) -> Result<Vec<Achado>, String> {
        com(path, |doc| {
            let q = NSString::from_str(t);
            // NSCaseInsensitiveSearch (1) | NSDiacriticInsensitiveSearch (128)
            let l: Retained<Obj> = unsafe { msg_send![doc, findString: &*q, withOptions: 129usize] };
            let mut out = Vec::new();
            for s in itens(&l).into_iter().take(500) {
                let pgs: Retained<Obj> = unsafe { msg_send![&*s, pages] };
                let Some(p) = itens(&pgs).into_iter().next() else { continue };
                let Some(pagina) = numero(doc, &p) else { continue };
                let linhas: Retained<Obj> = unsafe { msg_send![&*s, selectionsByLine] };
                let caixas = itens(&linhas).iter().map(|x| fracao(&p, unsafe { msg_send![&**x, boundsForPage: &*p] })).filter(|c| c.w > 0.0 && c.h > 0.0).collect();
                // o trecho em volta: estende uma cópia da seleção
                let v: Retained<Obj> = unsafe { msg_send![&*s, copy] };
                unsafe {
                    let _: () = msg_send![&*v, extendSelectionAtStart: 32isize];
                    let _: () = msg_send![&*v, extendSelectionAtEnd: 48isize];
                }
                let trecho = texto(unsafe { msg_send![&*v, string] }).split_whitespace().collect::<Vec<_>>().join(" ");
                out.push(Achado { pagina, trecho, caixas });
            }
            Ok(out)
        })
    }

    #[cfg(test)]
    mod testes {
        use super::*;

        /// PDF de duas páginas A5: a primeira com texto e metade de cima cinza, a segunda girada 90°; sumário com um item.
        fn exemplo() -> PathBuf {
            let c1 = "0.2 g 0 298 420 297 re f 0 g BT /F1 20 Tf 40 100 Td (Ola Mundo) Tj ET";
            let c2 = "BT /F1 20 Tf 40 540 Td (Segunda) Tj ET";
            let objs = [
                "<</Type/Catalog/Pages 2 0 R/Outlines 8 0 R>>".to_string(),
                "<</Type/Pages/Kids[3 0 R 5 0 R]/Count 2/MediaBox[0 0 420 595]/Resources<</Font<</F1 7 0 R>>>>>>".into(),
                "<</Type/Page/Parent 2 0 R/Contents 4 0 R>>".into(),
                format!("<</Length {}>>stream\n{c1}\nendstream", c1.len()),
                "<</Type/Page/Parent 2 0 R/Contents 6 0 R/Rotate 90>>".into(),
                format!("<</Length {}>>stream\n{c2}\nendstream", c2.len()),
                "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>".into(),
                "<</Type/Outlines/First 9 0 R/Last 9 0 R/Count 1>>".into(),
                "<</Title(Parte dois)/Parent 8 0 R/Dest[5 0 R/Fit]>>".into(),
            ];
            let mut pdf = String::from("%PDF-1.4\n");
            let mut pos = Vec::new();
            for (i, o) in objs.iter().enumerate() {
                pos.push(pdf.len());
                pdf += &format!("{} 0 obj{o}endobj\n", i + 1);
            }
            let x = pdf.len();
            pdf += "xref\n0 10\n0000000000 65535 f \n";
            for p in pos {
                pdf += &format!("{p:010} 00000 n \n");
            }
            pdf += &format!("trailer<</Size 10/Root 1 0 R>>startxref\n{x}\n%%EOF");
            let dir = dirs::home_dir().unwrap().join("Library/Caches");
            let arq = dir.join(format!("exc-pdfver-{}-{:?}.pdf", std::process::id(), std::thread::current().id()).replace(['(', ')'], ""));
            std::fs::write(&arq, pdf).unwrap();
            arq
        }

        #[test]
        fn desenha_le_busca_e_acha_o_sumario() {
            let arq = exemplo();
            let p = arq.to_string_lossy().to_string();
            let im = image::load_from_memory(&pagina(&p, 1, 420).unwrap()).unwrap().to_rgb8();
            assert_eq!(im.dimensions(), (420, 595));
            assert!(im.get_pixel(210, 100)[0] < 90 && im.get_pixel(210, 400)[0] > 230, "cinza em cima, papel embaixo");
            let im2 = image::load_from_memory(&pagina(&p, 2, 595).unwrap()).unwrap().to_rgb8();
            assert_eq!(im2.dimensions(), (595, 420), "página girada sai deitada");
            let c = camada(&p, 1).unwrap();
            assert_eq!(c.linhas[0].t, "Ola Mundo");
            assert!((c.linhas[0].c.x - 40.0 / 420.0).abs() < 0.02 && c.linhas[0].c.y > 0.75, "{:?}", c.linhas[0]);
            // a segunda linha fica perto do alto antes do giro; girada 90° para a direita, vai para a direita
            let g = camada(&p, 2).unwrap().linhas[0].c;
            assert!(g.x > 0.8 && g.h > g.w, "{g:?}");
            let s = sumario(&p).unwrap();
            assert_eq!((s[0].titulo.as_str(), s[0].pagina, s[0].nivel), ("Parte dois", Some(2), 0));
            let b = buscar(&p, "mundo").unwrap();
            assert_eq!((b.len(), b[0].pagina), (1, 1));
            assert!(b[0].trecho.contains("Ola") && b[0].caixas[0].x > c.linhas[0].c.x, "{b:?}");
            assert!(pagina(&p, 3, 100).is_err() && pagina("/etc/hosts", 1, 100).is_err());
            let _ = std::fs::remove_file(&arq);
        }
    }
}
