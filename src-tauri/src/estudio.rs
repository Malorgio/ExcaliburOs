//! Estúdio: leitura e gravação binária para os módulos criativos (Vetor, Foto, Página, Som, Filme, Efeitos).
//! A interface monta os arquivos (PNG, JPEG, WebP, WAV…) e o Rust só valida o caminho e a extensão e grava.
use base64::Engine;

/// Extensões que o Estúdio pode gravar e ler. Nada executável, nada fora da home (ver `files::scoped`).
const WRITE_EXT: &[&str] = &["png", "jpg", "jpeg", "webp", "wav", "webm", "mp4"];
const READ_EXT: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp", "wav", "mp3", "ogg", "m4a", "flac", "aac", "webm", "mp4", "mov", "m4v"];
const MAX_BYTES: usize = 500 * 1024 * 1024;

fn ext_of(p: &std::path::Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}

pub(crate) fn check_ext(p: &std::path::Path, allowed: &[&str]) -> Result<String, String> {
    let e = ext_of(p);
    if allowed.contains(&e.as_str()) {
        Ok(e)
    } else {
        Err(format!("Tipo de arquivo não permitido aqui (.{e}). Use: {}.", allowed.join(", ")))
    }
}

/// Grava bytes (base64) em um arquivo de mídia na home do usuário (gravação atômica).
#[tauri::command]
pub async fn studio_write_bytes(path: String, data: String) -> Result<(), String> {
    let p = crate::files::scoped(&path)?;
    check_ext(&p, WRITE_EXT)?;
    if data.len() / 4 * 3 > MAX_BYTES {
        return Err("Arquivo grande demais (limite de 500 MB).".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.as_bytes()).map_err(|_| "Dados inválidos.".to_string())?;
    let tmp = p.with_file_name(format!(".{}.excalibur-tmp", p.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()));
    tokio::fs::write(&tmp, bytes).await.map_err(|e| e.to_string())?;
    tokio::fs::rename(tmp, &p).await.map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
pub struct Media {
    pub data: String,
    pub mime: String,
    pub name: String,
}

fn mime_of(e: &str) -> &'static str {
    match e {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "m4a" | "aac" => "audio/mp4",
        "flac" => "audio/flac",
        "webm" => "video/webm",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        _ => "application/octet-stream",
    }
}

/// Lê um arquivo de imagem, áudio ou vídeo para um módulo do Estúdio (base64 + tipo).
#[tauri::command]
pub async fn studio_read_bytes(path: String) -> Result<Media, String> {
    let p = crate::files::scoped(&path)?;
    let e = check_ext(&p, READ_EXT)?;
    let meta = tokio::fs::metadata(&p).await.map_err(|e| e.to_string())?;
    if meta.len() as usize > MAX_BYTES {
        return Err("Arquivo grande demais (limite de 500 MB).".into());
    }
    let bytes = tokio::fs::read(&p).await.map_err(|e| e.to_string())?;
    Ok(Media {
        data: base64::engine::general_purpose::STANDARD.encode(bytes),
        mime: mime_of(&e).into(),
        name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn so_extensoes_de_midia() {
        assert_eq!(check_ext(Path::new("/h/a.PNG"), WRITE_EXT).unwrap(), "png");
        assert!(check_ext(Path::new("/h/a.sh"), WRITE_EXT).is_err());
        assert!(check_ext(Path::new("/h/a.svg"), WRITE_EXT).is_err()); // SVG é texto: fs_write_text
        assert!(check_ext(Path::new("/h/semext"), READ_EXT).is_err());
        assert!(check_ext(Path::new("/h/a.app"), READ_EXT).is_err());
        assert_eq!(mime_of("mp3"), "audio/mpeg");
    }
}
