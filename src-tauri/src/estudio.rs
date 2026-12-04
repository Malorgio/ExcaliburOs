//! Estúdio: leitura e gravação binária para os módulos criativos (Vetor, Foto, Página, Som, Filme, Efeitos).
//! A interface monta os arquivos (PNG, JPEG, WebP, WAV…) e o Rust só valida o caminho e a extensão e grava.
use base64::Engine;

/// Extensões que o Estúdio pode gravar e ler. Nada executável, nada fora da home (ver `files::scoped`).
const WRITE_EXT: &[&str] = &["png", "jpg", "jpeg", "webp", "wav", "webm", "mp4"];
const READ_EXT: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp", "wav", "mp3", "ogg", "m4a", "flac", "aac", "webm", "mp4", "mov", "m4v"];
/// Documentos dos editores (Foto, Vetor e Página) e o que eles importam e exportam.
const GRAVAR_DOC: &[&str] = &["psd", "png", "jpg", "jpeg", "webp", "svg", "pdf", "pagina", "txt", "cube", "aco", "gif", "bmp"];
const LER_DOC: &[&str] = &["psd", "png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "pagina", "txt", "md", "cube", "aco"];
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

/// Menu nativo enquanto uma janela do Estúdio está em foco. No macOS o menu nativo pega ⌘Z, ⌘A, ⌘T, ⌘L, ⌘K e ⌘W antes
/// do JavaScript; os editores usam essas teclas (Transformação livre, Níveis…). Fica só o que o sistema precisa, e o
/// menu normal volta quando o foco sai (decisão #100).
static MENU_NORMAL: std::sync::Mutex<Option<tauri::menu::Menu<tauri::Wry>>> = std::sync::Mutex::new(None);

#[tauri::command]
pub fn studio_menu(app: tauri::AppHandle, ativo: bool) -> Result<(), String> {
    use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    let mut guardado = MENU_NORMAL.lock().map_err(|e| e.to_string())?;
    let erro = |e: tauri::Error| e.to_string();
    if ativo && guardado.is_none() {
        let geral = Submenu::with_items(
            &app,
            "Excalibur",
            true,
            &[&PredefinedMenuItem::about(&app, None, None).map_err(erro)?, &PredefinedMenuItem::hide(&app, None).map_err(erro)?, &PredefinedMenuItem::quit(&app, None).map_err(erro)?],
        )
        .map_err(erro)?;
        let editar = Submenu::with_items(&app, "Editar", true, &[&PredefinedMenuItem::paste(&app, None).map_err(erro)?]).map_err(erro)?;
        let menu = Menu::with_items(&app, &[&geral, &editar]).map_err(erro)?;
        *guardado = app.set_menu(menu).map_err(erro)?;
    } else if !ativo {
        if let Some(m) = guardado.take() {
            app.set_menu(m).map_err(erro)?;
        }
    }
    Ok(())
}

/// Lê um arquivo do Estúdio como corpo binário (sem base64): documentos e imagens grandes.
#[tauri::command]
pub async fn studio_ler(path: String) -> Result<tauri::ipc::Response, String> {
    let p = crate::files::scoped(&path)?;
    check_ext(&p, LER_DOC)?;
    let meta = tokio::fs::metadata(&p).await.map_err(|e| e.to_string())?;
    if meta.len() as usize > MAX_BYTES {
        return Err("Arquivo grande demais (limite de 500 MB).".into());
    }
    Ok(tauri::ipc::Response::new(tokio::fs::read(&p).await.map_err(|e| e.to_string())?))
}

/// Grava o corpo binário da chamada no caminho do cabeçalho `caminho` (codificado em URI), de forma atômica.
#[tauri::command]
pub async fn studio_gravar(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let cab = request.headers().get("caminho").and_then(|v| v.to_str().ok()).ok_or("Sem caminho.")?;
    let path = urldecode(cab)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Corpo binário ausente.".into());
    };
    let p = crate::files::scoped(&path)?;
    check_ext(&p, GRAVAR_DOC)?;
    if bytes.len() > MAX_BYTES {
        return Err("Arquivo grande demais (limite de 500 MB).".into());
    }
    let tmp = p.with_file_name(format!(".{}.excalibur-tmp", p.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()));
    tokio::fs::write(&tmp, bytes).await.map_err(|e| e.to_string())?;
    tokio::fs::rename(tmp, &p).await.map_err(|e| e.to_string())
}

/// `%C3%A9` → `é` (o caminho vem num cabeçalho HTTP, que só aceita ASCII).
fn urldecode(s: &str) -> Result<String, String> {
    let b = s.as_bytes();
    let (mut out, mut i) = (Vec::with_capacity(b.len()), 0);
    while i < b.len() {
        if b[i] == b'%' {
            let h = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()).ok_or("Caminho inválido.")?;
            out.push(h);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "Caminho inválido.".to_string())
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

    #[test]
    fn caminho_no_cabecalho_e_extensoes_de_documento() {
        assert_eq!(urldecode("/Users/a/Cart%C3%A3o%20100%25.psd").unwrap(), "/Users/a/Cartão 100%.psd");
        assert!(urldecode("%C3").is_err() && urldecode("%zz").is_err());
        assert!(check_ext(Path::new("/h/a.pagina"), GRAVAR_DOC).is_ok());
        assert!(check_ext(Path::new("/h/a.command"), GRAVAR_DOC).is_err());
        assert!(check_ext(Path::new("/h/a.pdf"), LER_DOC).is_err());
    }
}
