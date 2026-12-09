//! Protocolo `excmidia://` para áudio e vídeo do Taliesin, no lugar do `asset://`.
//!
//! Por quê: o `<video>`/`<audio>` do WebKit pede o arquivo em pedaços (Range) e cancela pedidos ao avançar/voltar.
//! O `asset://` do Tauri responde numa thread do tokio, e o wry confere se o pedido ainda vale e só depois responde;
//! se o WebKit cancela entre as duas coisas, a resposta cai numa tarefa já parada → exceção do Objective-C → abort
//! (é o que derrubava o app ao abrir PDF no Livreiro; ver pdf_bytes). Um protocolo SÍNCRONO responde dentro do próprio
//! pedido, na thread principal — a mesma em que o cancelamento acontece —, então as duas coisas nunca se cruzam.
//! Cada resposta lê no máximo `MAX_PEDACO` do disco, para não segurar a thread principal.
//!
//! Só serve arquivos liberados por `liberar` (chamado por `tl_asset`, que já passou por `midia_scoped`).
use once_cell::sync::Lazy;
use std::collections::HashSet;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::http::{header, Request, Response, StatusCode};

pub const ESQUEMA: &str = "excmidia";
const MAX_PEDACO: u64 = 1024 * 1024;

static LIBERADOS: Lazy<Mutex<HashSet<PathBuf>>> = Lazy::new(|| Mutex::new(HashSet::new()));

pub fn liberar(p: &Path) {
    if let Ok(mut s) = LIBERADOS.lock() {
        s.insert(p.to_path_buf());
    }
}

fn liberado(p: &Path) -> bool {
    LIBERADOS.lock().map(|s| s.contains(p)).unwrap_or(false)
}

fn mime(p: &Path) -> &'static str {
    match p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).as_deref() {
        Some("mp3") => "audio/mpeg",
        Some("m4a" | "aac" | "alac") => "audio/mp4",
        Some("wav") => "audio/wav",
        Some("flac") => "audio/flac",
        Some("ogg" | "oga" | "opus") => "audio/ogg",
        Some("mp4" | "m4v") => "video/mp4",
        Some("mov") => "video/quicktime",
        Some("webm") => "video/webm",
        _ => "application/octet-stream",
    }
}

/// "bytes=I-F" / "bytes=I-" / "bytes=-N" → (início, fim inclusivo) dentro de `len`; o fim fica limitado a um pedaço.
/// None se não dá para atender (fora do arquivo ou malformado). Só a primeira faixa de uma lista é atendida.
pub fn faixa(cabecalho: Option<&str>, len: u64) -> Option<(u64, u64)> {
    if len == 0 {
        return None;
    }
    let (ini, fim) = match cabecalho {
        None => (0, len - 1),
        Some(h) => {
            let r = h.trim().strip_prefix("bytes=")?.split(',').next()?.trim();
            let (a, b) = r.split_once('-')?;
            match (a.trim(), b.trim()) {
                ("", n) => {
                    let n: u64 = n.parse().ok()?;
                    if n == 0 {
                        return None;
                    }
                    (len.saturating_sub(n), len - 1)
                }
                (i, "") => (i.parse().ok()?, len - 1),
                (i, f) => (i.parse().ok()?, f.parse::<u64>().ok()?.min(len - 1)),
            }
        }
    };
    if ini > fim || ini >= len {
        return None;
    }
    Some((ini, fim.min(ini + MAX_PEDACO - 1)))
}

/// Atende um pedido do `excmidia://` (síncrono, na thread principal).
pub fn atender(req: &Request<Vec<u8>>, origem: &str) -> Response<Vec<u8>> {
    let resp = || Response::builder().header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origem);
    let vazio = |s: StatusCode| resp().status(s).body(Vec::new()).unwrap_or_default();
    let bruto = req.uri().path();
    let caminho = percent_encoding::percent_decode_str(bruto.strip_prefix('/').unwrap_or(bruto)).decode_utf8_lossy().into_owned();
    let p = PathBuf::from(if caminho.starts_with('/') { caminho } else { format!("/{caminho}") });
    if !liberado(&p) {
        return vazio(StatusCode::FORBIDDEN);
    }
    let Ok(mut f) = std::fs::File::open(&p) else { return vazio(StatusCode::NOT_FOUND) };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let pedido = req.headers().get(header::RANGE).and_then(|v| v.to_str().ok());
    let Some((ini, fim)) = faixa(pedido, len) else {
        return resp()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{len}"))
            .body(Vec::new())
            .unwrap_or_default();
    };
    let mut buf = vec![0u8; (fim - ini + 1) as usize];
    if f.seek(SeekFrom::Start(ini)).is_err() || f.read_exact(&mut buf).is_err() {
        return vazio(StatusCode::INTERNAL_SERVER_ERROR);
    }
    // sempre 206 com Content-Range: o player sabe o tamanho e pede o resto em pedaços
    resp()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(header::CONTENT_TYPE, mime(&p))
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_RANGE, format!("bytes {ini}-{fim}/{len}"))
        .header(header::CONTENT_LENGTH, buf.len().to_string())
        .body(buf)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn faixas() {
        let m = MAX_PEDACO;
        assert_eq!(faixa(None, 10), Some((0, 9)));
        assert_eq!(faixa(Some("bytes=0-"), 3 * m), Some((0, m - 1)), "limitado a um pedaço");
        assert_eq!(faixa(Some("bytes=5-7"), 10), Some((5, 7)));
        assert_eq!(faixa(Some("bytes=5-99"), 10), Some((5, 9)), "fim além do arquivo vira o último byte");
        assert_eq!(faixa(Some("bytes=-4"), 10), Some((6, 9)), "últimos 4");
        assert_eq!(faixa(Some("bytes=0-1, 4-5"), 10), Some((0, 1)), "só a primeira faixa");
        assert_eq!(faixa(Some("bytes=10-"), 10), None, "começa depois do fim");
        assert_eq!(faixa(Some("bytes=7-5"), 10), None);
        assert_eq!(faixa(Some("lixo"), 10), None);
        assert_eq!(faixa(Some("bytes=-0"), 10), None);
        assert_eq!(faixa(None, 0), None);
    }

    #[test]
    fn so_serve_o_que_foi_liberado() {
        let dir = std::env::temp_dir().join(format!("exc-midia-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("som.mp3");
        std::fs::write(&f, b"0123456789").unwrap();
        let url = format!("excmidia://localhost{}", percent_encoding::utf8_percent_encode(&f.to_string_lossy(), percent_encoding::NON_ALPHANUMERIC).to_string().replace("%2F", "/"));
        let pedido = |r: Option<&str>| {
            let mut b = Request::builder().uri(&url);
            if let Some(r) = r {
                b = b.header(header::RANGE, r);
            }
            atender(&b.body(Vec::new()).unwrap(), "*")
        };
        assert_eq!(pedido(None).status(), StatusCode::FORBIDDEN);
        liberar(&f);
        let r = pedido(Some("bytes=2-4"));
        assert_eq!(r.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(r.body(), b"234");
        assert_eq!(r.headers()[header::CONTENT_RANGE], "bytes 2-4/10");
        assert_eq!(r.headers()[header::CONTENT_TYPE], "audio/mpeg");
        assert_eq!(pedido(Some("bytes=20-")).status(), StatusCode::RANGE_NOT_SATISFIABLE);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
