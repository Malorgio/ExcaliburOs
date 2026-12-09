//! Menu "Excalibur OS": versão, verificação de atualização (só quando o usuário pede) e energia do Mac
//! (suspender, reiniciar, desligar) pelos mecanismos do próprio macOS.

use crate::state::AppState;
use serde::Serialize;
use std::sync::atomic::Ordering;
use tauri::State;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const RELEASES: &str = "https://api.github.com/repos/Malorgio/ExcaliburOs/releases/latest";

#[derive(Serialize)]
pub struct About {
    pub version: String,
    pub os: String,
    pub arch: String,
    pub features: Vec<String>,
}

#[tauri::command]
pub fn system_about() -> About {
    let mut features = Vec::new();
    if cfg!(feature = "nostr") {
        features.push("Tavola (Nostr)".to_string());
    }
    if cfg!(feature = "torrent") {
        features.push("Torrents".to_string());
    }
    if cfg!(feature = "mail") {
        features.push("Courier (e-mail)".to_string());
    }
    if cfg!(feature = "code") {
        features.push("Código (Monaco)".to_string());
    }
    About { version: VERSION.into(), os: std::env::consts::OS.into(), arch: std::env::consts::ARCH.into(), features }
}

/// Apps (ids do registro) que esta compilação não tem: a interface os tira da Dock, do Merlim e da busca.
/// Arauto e Tavola ficam mesmo sem Nostr: o Arauto é local e as reuniões por link (Teams, Meet, Zoom) não dependem dele.
#[tauri::command]
pub fn apps_ausentes() -> Vec<&'static str> {
    [("mail", cfg!(feature = "mail")), ("torrents", cfg!(feature = "torrent")), ("code", cfg!(feature = "code"))]
        .into_iter()
        .filter(|(_, tem)| !tem)
        .map(|(id, _)| id)
        .collect()
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Update {
    pub current: String,
    /// vazio = nenhuma versão publicada
    pub latest: String,
    pub newer: bool,
    pub url: String,
    pub notes: String,
}

/// "v1.2.10" > "1.2.9"? Compara números; o que não for número conta como 0.
pub fn is_newer(latest: &str, current: &str) -> bool {
    let parse = |s: &str| -> Vec<u64> { s.trim().trim_start_matches(['v', 'V']).split(['.', '-', '+']).take(3).map(|p| p.parse().unwrap_or(0)).collect() };
    let (a, b) = (parse(latest), parse(current));
    for i in 0..3 {
        let (x, y) = (a.get(i).copied().unwrap_or(0), b.get(i).copied().unwrap_or(0));
        if x != y {
            return x > y;
        }
    }
    false
}

/// Consulta a última versão publicada no GitHub. Só roda quando o usuário clica (sem verificação automática).
#[tauri::command]
pub async fn update_check(state: State<'_, AppState>) -> Result<Update, String> {
    consultar_versao(state.tor_on.load(Ordering::Relaxed)).await
}

/// A consulta em si, sem o estado do app (o teste ao vivo chama direto).
async fn consultar_versao(tor: bool) -> Result<Update, String> {
    let mut cb = reqwest::Client::builder().timeout(std::time::Duration::from_secs(15)).user_agent(format!("Excalibur/{VERSION}"));
    if tor {
        cb = cb.proxy(reqwest::Proxy::all(crate::tor::SOCKS_REMOTE_DNS).map_err(|e| e.to_string())?);
    }
    let r = cb.build().map_err(|e| e.to_string())?.get(RELEASES).header("Accept", "application/vnd.github+json").send().await.map_err(|_| "Sem conexão com o GitHub.".to_string())?;
    let none = Update { current: VERSION.into(), latest: String::new(), newer: false, url: String::new(), notes: String::new() };
    if r.status().as_u16() == 404 {
        return Ok(none);
    }
    if !r.status().is_success() {
        return Err(format!("O GitHub respondeu {}.", r.status().as_u16()));
    }
    let v: serde_json::Value = r.json().await.map_err(|e| e.to_string())?;
    let latest = v.get("tag_name").and_then(|x| x.as_str()).unwrap_or_default().to_string();
    let url = v.get("html_url").and_then(|x| x.as_str()).filter(|u| u.starts_with("https://github.com/")).unwrap_or_default().to_string();
    let notes: String = v.get("body").and_then(|x| x.as_str()).unwrap_or_default().chars().take(2000).collect();
    Ok(Update { newer: is_newer(&latest, VERSION), current: VERSION.into(), latest, url, notes })
}

/// Energia do Mac: "sleep" (suspender) | "restart" | "shutdown". Reiniciar e desligar passam pelo macOS,
/// que pede para salvar documentos abertos nos outros apps (e pode pedir permissão de Automação na 1ª vez).
#[tauri::command]
pub fn system_power(action: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        let st = match action.as_str() {
            "sleep" => Command::new("/usr/bin/pmset").arg("sleepnow").status(),
            "restart" => Command::new("/usr/bin/osascript").args(["-e", "tell application \"System Events\" to restart"]).status(),
            "shutdown" => Command::new("/usr/bin/osascript").args(["-e", "tell application \"System Events\" to shut down"]).status(),
            _ => return Err("Ação inválida.".into()),
        }
        .map_err(|e| e.to_string())?;
        if st.success() {
            Ok(())
        } else {
            Err("O macOS não permitiu. Confira Ajustes do Sistema › Privacidade e Segurança › Automação.".into())
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = action;
        Err("Disponível só no macOS por enquanto.".into())
    }
}

/// Notificação de teste (Ajustes › Notificações): confere se o macOS deixa o Excalibur avisar.
#[tauri::command]
pub fn notify_test(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;
    app.notification().builder().title("Excalibur").body("As notificações estão funcionando.").show().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versoes() {
        assert!(is_newer("v0.2.0", "0.1.9"));
        assert!(is_newer("1.10.0", "1.9.3"));
        assert!(!is_newer("v0.1.0", "0.1.0"));
        assert!(!is_newer("", "0.1.0"));
        assert!(!is_newer("0.0.9", "0.1.0"));
    }

    /// Ao vivo (rede): `cargo test atualizacao_ao_vivo -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn atualizacao_ao_vivo() {
        let u = consultar_versao(false).await.unwrap();
        println!("{u:?}");
        assert_eq!(u.current, VERSION);
        if u.latest.is_empty() {
            assert!(!u.newer && u.url.is_empty(), "sem versão publicada não pode haver novidade");
        } else {
            assert!(u.url.starts_with("https://github.com/Malorgio/ExcaliburOs/"), "{}", u.url);
            assert_eq!(u.newer, is_newer(&u.latest, VERSION));
        }
    }
}
