//! Leitor de PDF: prepara arquivos (local ou web) e extrai texto para o Copilot IA.

use serde::Serialize;
use std::path::PathBuf;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn cache_dir() -> PathBuf {
    let d = crate::contas::cache_excalibur().join("pdf");
    let _ = std::fs::create_dir_all(&d);
    d
}

fn client(tor: bool) -> Result<reqwest::Client, String> {
    let mut b = reqwest::Client::builder().user_agent("Mozilla/5.0 Excalibur");
    if tor {
        // socks5h: a resolução DNS também passa pelo Tor
        b = b.proxy(reqwest::Proxy::all("socks5h://127.0.0.1:9050").map_err(es)?);
    }
    b.build().map_err(es)
}

const MAX_PDF: usize = 100 * 1024 * 1024;

/// Baixa em pedaços e para ao passar de 100 MB (não carrega um arquivo gigante inteiro na memória).
async fn download(url: &str, tor: bool) -> Result<Vec<u8>, String> {
    use futures_util::StreamExt;
    let resp = client(tor)?.get(url).send().await.map_err(es)?.error_for_status().map_err(es)?;
    if resp.content_length().is_some_and(|n| n as usize > MAX_PDF) {
        return Err("PDF acima de 100 MB".into());
    }
    let mut out = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        out.extend_from_slice(&chunk.map_err(es)?);
        if out.len() > MAX_PDF {
            return Err("PDF acima de 100 MB".into());
        }
    }
    Ok(out)
}

pub fn text_from_bytes(bytes: &[u8]) -> Result<String, String> {
    let doc = lopdf::Document::load_mem(bytes).map_err(es)?;
    let pages: Vec<u32> = doc.get_pages().keys().copied().take(40).collect();
    let text = doc.extract_text(&pages).map_err(es)?;
    let compact = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if compact.is_empty() {
        return Err("PDF sem camada de texto (provavelmente escaneado).".into());
    }
    Ok(compact)
}

#[derive(Serialize)]
pub struct PreparedPdf {
    /// Caminho local (dentro do cache) a ser exibido via protocolo `asset`.
    pub path: String,
    pub name: String,
}

/// Aceita URL http(s) ou caminho local; sempre devolve uma cópia no cache do app.
#[tauri::command]
pub async fn pdf_prepare(source: String, tor: bool) -> Result<PreparedPdf, String> {
    let bytes = if source.starts_with("http://") || source.starts_with("https://") {
        download(&source, tor).await?
    } else {
        std::fs::read(crate::files::scoped(&source)?).map_err(es)?
    };
    if !bytes.starts_with(b"%PDF") {
        return Err("O arquivo não parece ser um PDF.".into());
    }
    let stem = source
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("documento.pdf")
        .split('?')
        .next()
        .unwrap_or("documento.pdf");
    let safe: String = stem.chars().filter(|c| c.is_alphanumeric() || "._-".contains(*c)).collect();
    let name = if safe.is_empty() { "documento.pdf".to_string() } else { safe };
    let path = cache_dir().join(format!("{}-{name}", crate::state::now_secs()));
    std::fs::write(&path, &bytes).map_err(es)?;
    Ok(PreparedPdf { path: path.to_string_lossy().into(), name })
}

/// Só aceita arquivos que, depois de resolvidos (sem `..` nem symlinks), estejam dentro do cache.
fn in_cache(p: &std::path::Path, cache: &std::path::Path) -> Result<PathBuf, String> {
    let real = p.canonicalize().map_err(|_| "Arquivo não encontrado no cache.".to_string())?;
    let c = cache.canonicalize().map_err(es)?;
    if real.starts_with(&c) { Ok(real) } else { Err("Caminho fora do cache de PDFs.".into()) }
}

/// Bytes de um PDF do cache, para a interface montar um `blob:` e mostrar no `<embed>`. Mostrar por `asset://`
/// derrubava o app: o visualizador de PDF do WebKit pede o arquivo em pedaços e cancela muitos pedidos; o wry
/// confere se o pedido ainda vale numa thread e responde em seguida, e quando o WebKit cancela no meio disso a
/// resposta cai numa tarefa já parada → exceção do Objective-C → abort (panic = "abort"). Com `blob:` não há pedido.
#[tauri::command]
pub async fn pdf_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let p = in_cache(&PathBuf::from(&path), &cache_dir())?;
    Ok(tauri::ipc::Response::new(tokio::fs::read(&p).await.map_err(es)?))
}

#[tauri::command]
pub async fn pdf_text(path: String) -> Result<String, String> {
    let p = in_cache(&PathBuf::from(&path), &cache_dir())?;
    let bytes = tokio::fs::read(&p).await.map_err(es)?;
    tauri::async_runtime::spawn_blocking(move || text_from_bytes(&bytes)).await.map_err(es)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_text_rejects_paths_leaving_the_cache() {
        let root = std::env::temp_dir().join(format!("exc-pdf-{}", std::process::id()));
        let cache = root.join("cache");
        std::fs::create_dir_all(&cache).unwrap();
        std::fs::write(root.join("fora.pdf"), b"%PDF-1.4").unwrap();
        std::fs::write(cache.join("ok.pdf"), b"%PDF-1.4").unwrap();
        assert!(in_cache(&cache.join("../fora.pdf"), &cache).is_err(), "..");
        assert!(in_cache(&root.join("fora.pdf"), &cache).is_err(), "absoluto fora");
        #[cfg(unix)]
        {
            let _ = std::fs::remove_file(cache.join("link.pdf"));
            std::os::unix::fs::symlink(root.join("fora.pdf"), cache.join("link.pdf")).unwrap();
            assert!(in_cache(&cache.join("link.pdf"), &cache).is_err(), "symlink");
        }
        assert!(in_cache(&cache.join("ok.pdf"), &cache).is_ok());
    }
}
