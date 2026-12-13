//! Estúdio: leitura e gravação binária para os editores (Foto, Vetor e Página).
//! A interface monta os arquivos (PSD, SVG, PDF, PNG…) e o Rust só valida o caminho e a extensão e grava.

/// Documentos dos editores e o que eles importam e exportam. Nada executável, nada fora da home (ver `files::scoped`).
const GRAVAR_DOC: &[&str] = &["psd", "png", "jpg", "jpeg", "webp", "svg", "pdf", "pagina", "txt", "csv", "tsv", "cube", "aco", "gif", "bmp"];
const LER_DOC: &[&str] = &["psd", "png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "pagina", "txt", "csv", "tsv", "md", "cube", "aco"];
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
    let p = crate::files::scoped_gravar(&path)?;
    check_ext(&p, GRAVAR_DOC)?;
    if bytes.len() > MAX_BYTES {
        return Err("Arquivo grande demais (limite de 500 MB).".into());
    }
    let tmp = p.with_file_name(format!(".{}.excalibur-tmp", p.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()));
    tokio::fs::write(&tmp, bytes).await.map_err(|e| e.to_string())?;
    tokio::fs::rename(tmp, &p).await.map_err(|e| e.to_string())
}

/// Corretor ortográfico do sistema (sem rede). Posições em unidades UTF-16, como no JavaScript.
/// Comandos síncronos de propósito: o corretor do macOS só pode ser usado na linha principal.
#[cfg(target_os = "macos")]
mod ortografia {
    use objc2_app_kit::NSSpellChecker;
    use objc2_foundation::{NSRange, NSString};

    pub fn idiomas() -> Vec<String> {
        NSSpellChecker::sharedSpellChecker().availableLanguages().iter().map(|s| s.to_string()).collect()
    }

    /// Até `max` palavras desconhecidas: (início, tamanho).
    pub fn conferir(texto: &str, idioma: &str, max: usize) -> Vec<(usize, usize)> {
        let (c, t, l) = (NSSpellChecker::sharedSpellChecker(), NSString::from_str(texto), NSString::from_str(idioma));
        let (total, mut pos, mut out) = (t.length(), 0usize, vec![]);
        while pos < total && out.len() < max {
            // SAFETY: o ponteiro de contagem pode ser nulo (a documentação do AppKit permite).
            let r = unsafe { c.checkSpellingOfString_startingAt_language_wrap_inSpellDocumentWithTag_wordCount(&t, pos as isize, Some(&l), false, 0, std::ptr::null_mut()) };
            if r.length == 0 || r.location >= total {
                break;
            }
            out.push((r.location, r.length));
            pos = r.location + r.length;
        }
        out
    }

    pub fn sugestoes(palavra: &str, idioma: &str) -> Vec<String> {
        let (c, t, l) = (NSSpellChecker::sharedSpellChecker(), NSString::from_str(palavra), NSString::from_str(idioma));
        let r = NSRange::new(0, t.length());
        c.guessesForWordRange_inString_language_inSpellDocumentWithTag(r, &t, Some(&l), 0).map(|a| a.iter().take(12).map(|s| s.to_string()).collect()).unwrap_or_default()
    }
}

#[derive(serde::Serialize)]
pub struct Ortografia {
    erros: Vec<(usize, usize)>,
    idiomas: Vec<String>,
}

/// Arquivo › Mostrar na pasta: abre o Finder com o documento escolhido. Só o que `files::scoped` aceita.
#[tauri::command]
pub fn studio_revelar(path: String) -> Result<(), String> {
    let p = crate::files::scoped(&path)?;
    if !p.exists() {
        return Err("O arquivo não está mais nesse lugar.".into());
    }
    #[cfg(target_os = "macos")]
    {
        let ok = std::process::Command::new("/usr/bin/open").arg("-R").arg(&p).status().map_err(|e| e.to_string())?;
        if ok.success() { Ok(()) } else { Err("O Finder não abriu a pasta.".into()) }
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("Mostrar na pasta ainda só existe no macOS.".into())
    }
}

#[tauri::command]
pub fn studio_ortografia(texto: String, idioma: String) -> Result<Ortografia, String> {
    #[cfg(target_os = "macos")]
    {
        let idiomas = ortografia::idiomas();
        if !idiomas.contains(&idioma) {
            return Err(format!("O corretor do sistema não tem o idioma {idioma}."));
        }
        Ok(Ortografia { erros: ortografia::conferir(&texto, &idioma, 2000), idiomas })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (texto, idioma);
        Err("A verificação ortográfica ainda só existe no macOS.".into())
    }
}

#[tauri::command]
pub fn studio_sugestoes(palavra: String, idioma: String) -> Vec<String> {
    #[cfg(target_os = "macos")]
    return ortografia::sugestoes(&palavra, &idioma);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (palavra, idioma);
        vec![]
    }
}

/// `%C3%A9` → `é` (o caminho vem num cabeçalho HTTP, que só aceita ASCII).
pub(crate) fn urldecode(s: &str) -> Result<String, String> {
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
    fn caminho_no_cabecalho_e_extensoes_de_documento() {
        assert_eq!(urldecode("/Users/a/Cart%C3%A3o%20100%25.psd").unwrap(), "/Users/a/Cartão 100%.psd");
        assert!(urldecode("%C3").is_err() && urldecode("%zz").is_err());
        assert!(check_ext(Path::new("/h/a.pagina"), GRAVAR_DOC).is_ok());
        assert!(check_ext(Path::new("/h/medidas.csv"), GRAVAR_DOC).is_ok() && check_ext(Path::new("/h/dados.tsv"), LER_DOC).is_ok());
        assert!(check_ext(Path::new("/h/a.command"), GRAVAR_DOC).is_err());
        assert!(check_ext(Path::new("/h/semext"), LER_DOC).is_err());
        assert!(check_ext(Path::new("/h/a.pdf"), LER_DOC).is_err());
    }
}
