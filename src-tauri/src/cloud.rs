//! Nuvem: encontra os serviços de nuvem do usuário e mostra cada um como uma pasta (Acervo › Nuvem).
//! Sem senhas e sem servidores do Excalibur: usa as pastas que os apps oficiais sincronizam no Mac
//! (iCloud Drive, ~/Library/CloudStorage/* do macOS, pastas antigas como ~/Dropbox e ~/MEGA) e, para o Dropbox,
//! também a API com token guardado no Cofre. Serviços não encontrados aparecem como "não instalado".
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::State;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Provider {
    /// "icloud" | "dropbox" | "gdrive" | "onedrive" | "box" | "mega" | "pcloud" | "nextcloud" | "proton" | "sync" | "dropbox-api"
    pub id: String,
    pub name: String,
    /// conta/organização quando o nome da pasta informa (ex.: e-mail do Google Drive)
    pub account: String,
    /// "pasta" (sincronizada pelo app oficial) | "api" (conectado por token) | "ausente"
    pub mode: String,
    pub path: String,
    pub site: String,
}

const KNOWN: &[(&str, &str, &str)] = &[
    ("icloud", "iCloud Drive", "https://support.apple.com/pt-br/109344"),
    ("dropbox", "Dropbox", "https://www.dropbox.com/install"),
    ("gdrive", "Google Drive", "https://www.google.com/drive/download/"),
    ("onedrive", "OneDrive", "https://www.microsoft.com/pt-br/microsoft-365/onedrive/download"),
    ("mega", "MEGA", "https://mega.io/pt-br/desktop"),
    ("box", "Box", "https://www.box.com/resources/downloads"),
    ("pcloud", "pCloud", "https://www.pcloud.com/pt/download-free-online-cloud-file-storage.html"),
    ("proton", "Proton Drive", "https://proton.me/pt-br/drive/download"),
    ("nextcloud", "Nextcloud", "https://nextcloud.com/install/#install-clients"),
    ("sync", "Sync.com", "https://www.sync.com/install/"),
];

fn site(id: &str) -> String {
    KNOWN.iter().find(|k| k.0 == id).map(|k| k.2.to_string()).unwrap_or_default()
}
fn name(id: &str) -> String {
    KNOWN.iter().find(|k| k.0 == id).map(|k| k.1.to_string()).unwrap_or_default()
}

/// Serviço e conta a partir do nome de uma pasta de ~/Library/CloudStorage (padrão do File Provider do macOS).
pub(crate) fn classify_cloud_storage(dir: &str) -> Option<(&'static str, String)> {
    let (head, account) = dir.split_once('-').map(|(h, a)| (h, a.to_string())).unwrap_or((dir, String::new()));
    let id = match head.to_ascii_lowercase().as_str() {
        "dropbox" => "dropbox",
        "googledrive" => "gdrive",
        "onedrive" => "onedrive",
        "box" => "box",
        "protondrive" => "proton",
        "pcloud" | "pclouddrive" => "pcloud",
        "mega" | "megasync" => "mega",
        "nextcloud" => "nextcloud",
        "sync" => "sync",
        _ => return None,
    };
    // "Box-Box" e "Dropbox" sem conta: não repetir o nome do serviço como conta
    let account = if account.eq_ignore_ascii_case(head) { String::new() } else { account.replace('-', " ").trim().to_string() };
    Some((id, account))
}

/// Procura os serviços a partir de uma pasta pessoal (injetável para testes).
pub(crate) fn detect_in(home: &Path) -> Vec<Provider> {
    let mut out: Vec<Provider> = Vec::new();
    let mut push = |id: &str, account: String, path: PathBuf| {
        if path.is_dir() && !out.iter().any(|p| Path::new(&p.path) == path) {
            out.push(Provider { id: id.into(), name: name(id), account, mode: "pasta".into(), path: path.to_string_lossy().into_owned(), site: site(id) });
        }
    };
    push("icloud", String::new(), home.join("Library/Mobile Documents/com~apple~CloudDocs"));
    if let Ok(rd) = std::fs::read_dir(home.join("Library/CloudStorage")) {
        let mut dirs: Vec<_> = rd.flatten().filter(|e| e.path().is_dir()).collect();
        dirs.sort_by_key(|e| e.file_name());
        for e in dirs {
            if let Some((id, account)) = classify_cloud_storage(&e.file_name().to_string_lossy()) {
                push(id, account, e.path());
            }
        }
    }
    for (id, rel) in [("dropbox", "Dropbox"), ("gdrive", "Google Drive"), ("onedrive", "OneDrive"), ("mega", "MEGA"), ("mega", "MEGAsync"), ("pcloud", "pCloud Drive"), ("nextcloud", "Nextcloud"), ("box", "Box"), ("sync", "Sync")] {
        push(id, String::new(), home.join(rel));
    }
    out
}

/// Lista completa: encontrados, Dropbox por API (se conectado) e os conhecidos que faltam.
pub(crate) fn all(home: &Path, dropbox_api: bool) -> Vec<Provider> {
    let mut v = detect_in(home);
    if dropbox_api {
        v.push(Provider { id: "dropbox-api".into(), name: "Dropbox (API)".into(), account: String::new(), mode: "api".into(), path: "/".into(), site: site("dropbox") });
    }
    for (id, n, s) in KNOWN {
        let present = v.iter().any(|p| p.id == *id || (*id == "dropbox" && p.id == "dropbox-api"));
        if !present {
            v.push(Provider { id: id.to_string(), name: n.to_string(), account: String::new(), mode: "ausente".into(), path: String::new(), site: s.to_string() });
        }
    }
    v
}

#[tauri::command]
pub fn cloud_providers(state: State<'_, crate::state::AppState>) -> Vec<Provider> {
    let home = crate::contas::raiz();
    let mut v = all(&home, crate::files::dropbox_connected(state));
    // pasta de nuvem fora do que o usuário compartilhou não abre no Acervo: não aparece como disponível
    v.retain(|p| p.mode != "pasta" || crate::files::scoped(&p.path).is_ok());
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nomes_do_cloudstorage() {
        assert_eq!(classify_cloud_storage("GoogleDrive-ana@exemplo.com"), Some(("gdrive", "ana@exemplo.com".into())));
        assert_eq!(classify_cloud_storage("OneDrive-Empresa XYZ"), Some(("onedrive", "Empresa XYZ".into())));
        assert_eq!(classify_cloud_storage("Box-Box"), Some(("box", String::new())));
        assert_eq!(classify_cloud_storage("Dropbox"), Some(("dropbox", String::new())));
        assert_eq!(classify_cloud_storage("ProtonDrive-ana@proton.me-folder"), Some(("proton", "ana@proton.me folder".into())));
        assert_eq!(classify_cloud_storage("QualquerOutra"), None);
    }

    #[test]
    fn detecta_pastas_e_lista_o_que_falta() {
        let home = std::env::temp_dir().join(format!("exc-cloud-{}", rand::random::<u32>()));
        for d in ["Library/Mobile Documents/com~apple~CloudDocs", "Library/CloudStorage/GoogleDrive-ana@exemplo.com", "Library/CloudStorage/Dropbox", "MEGA"] {
            std::fs::create_dir_all(home.join(d)).unwrap();
        }
        let found = detect_in(&home);
        let ids: Vec<_> = found.iter().map(|p| (p.id.as_str(), p.account.as_str())).collect();
        assert_eq!(ids, [("icloud", ""), ("dropbox", ""), ("gdrive", "ana@exemplo.com"), ("mega", "")]);
        let a = all(&home, false);
        assert!(a.iter().any(|p| p.id == "onedrive" && p.mode == "ausente" && p.site.starts_with("https://")));
        assert!(!a.iter().any(|p| p.id == "dropbox" && p.mode == "ausente"), "Dropbox encontrado não aparece como ausente");
        assert!(all(&home, true).iter().any(|p| p.mode == "api"));
        let _ = std::fs::remove_dir_all(home);
    }
}
