//! Leitor de PDF: prepara arquivos (local ou web) e extrai texto para o Copilot IA.

use serde::Serialize;
use std::path::PathBuf;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn cache_dir() -> PathBuf {
    let d = dirs::cache_dir().unwrap_or_else(std::env::temp_dir).join("excalibur").join("pdf");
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

async fn download(url: &str, tor: bool) -> Result<Vec<u8>, String> {
    let resp = client(tor)?.get(url).send().await.map_err(es)?.error_for_status().map_err(es)?;
    let bytes = resp.bytes().await.map_err(es)?;
    if bytes.len() > 100 * 1024 * 1024 {
        return Err("PDF acima de 100 MB".into());
    }
    Ok(bytes.to_vec())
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

#[tauri::command]
pub async fn pdf_text(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    if !p.starts_with(cache_dir()) {
        return Err("Caminho fora do cache de PDFs.".into());
    }
    let bytes = tokio::fs::read(&p).await.map_err(es)?;
    tauri::async_runtime::spawn_blocking(move || text_from_bytes(&bytes)).await.map_err(es)?
}
