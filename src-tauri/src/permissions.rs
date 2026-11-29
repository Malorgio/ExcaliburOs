//! Permissões por site para as abas do navegador (câmera e microfone).
//!
//! Sem um tratador, o wry CONCEDE câmera/microfone a qualquer página automaticamente.
//! Aqui: decisão salva por site ("allow" | "block") no SQLite; sem decisão = perguntar, o que
//! nega o pedido na hora (a resposta do WebKit é síncrona) e avisa a interface, que mostra
//! "Permitir / Bloquear". Se o usuário permitir, a aba recarrega e o site pede de novo.

use crate::db;
use crate::state::now_secs;
use once_cell::sync::Lazy;
use rusqlite::params;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{AppHandle, Emitter, Runtime, Webview};

/// Nome estável do recurso (vai para o banco e para a interface).
pub fn kind_name(k: &PermissionKind) -> Option<&'static str> {
    match k {
        PermissionKind::Camera => Some("camera"),
        PermissionKind::Microphone => Some("microphone"),
        _ => None,
    }
}

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Decision {
    Allow,
    Block,
    Ask,
}

/// Regra pura: o que fazer com um pedido, dada a decisão salva (se houver).
pub fn decide(kind: Option<&str>, saved: Option<&str>) -> Decision {
    match (kind, saved) {
        (None, _) => Decision::Block, // geolocalização, notificações etc.: negados (nenhum app do Excalibur precisa)
        (Some(_), Some("allow")) => Decision::Allow,
        (Some(_), Some("block")) => Decision::Block,
        (Some(_), _) => Decision::Ask,
    }
}

/// Origem que a interface mostra e que identifica a regra: só esquema https + host (+ porta não padrão).
pub fn site_of(url: &tauri::Url) -> Option<String> {
    if url.scheme() != "https" {
        return None; // câmera/microfone exigem contexto seguro; o resto não recebe nada
    }
    let host = url.host_str()?.to_ascii_lowercase();
    Some(match url.port() {
        Some(p) => format!("{host}:{p}"),
        None => host,
    })
}

fn saved(app: &AppHandle, site: &str, kind: &str) -> Option<String> {
    db::with(app, |c| {
        c.query_row("SELECT decision FROM site_perms WHERE site=?1 AND kind=?2", params![site, kind], |r| r.get::<_, String>(0))
    })
    .ok()
}

/// Evita mandar o mesmo aviso várias vezes seguidas (o WebKit pede câmera e microfone separados).
static LAST_ASK: Lazy<Mutex<HashMap<(String, String), u64>>> = Lazy::new(|| Mutex::new(HashMap::new()));

#[derive(Serialize, Clone)]
pub struct Ask {
    pub tab: String,
    pub site: String,
    pub kind: String,
}

/// Tratador instalado em cada WebView de aba.
pub fn handle<R: Runtime>(app: &AppHandle, wv: &Webview<R>, kind: PermissionKind) -> PermissionResponse {
    let name = kind_name(&kind);
    let site = wv.url().ok().as_ref().and_then(site_of);
    let Some(site) = site else { return PermissionResponse::Deny };
    let rec = name.and_then(|n| saved(app, &site, n));
    match decide(name, rec.as_deref()) {
        Decision::Allow => PermissionResponse::Allow,
        Decision::Block => PermissionResponse::Deny,
        Decision::Ask => {
            let k = name.unwrap_or_default().to_string();
            let fresh = LAST_ASK.lock().map(|mut m| {
                let now = now_secs();
                let prev = m.insert((site.clone(), k.clone()), now);
                prev.map(|t| now.saturating_sub(t) > 5).unwrap_or(true)
            }).unwrap_or(true);
            if fresh {
                let tab = wv.label().strip_prefix("tab-").unwrap_or_default().to_string();
                let _ = app.emit("permission-request", Ask { tab, site, kind: k });
            }
            PermissionResponse::Deny
        }
    }
}

#[derive(Serialize)]
pub struct SitePerm {
    pub site: String,
    pub kind: String,
    pub decision: String,
}

#[tauri::command]
pub fn site_perms_list(app: AppHandle) -> Result<Vec<SitePerm>, String> {
    db::with(&app, |c| {
        let mut st = c.prepare("SELECT site, kind, decision FROM site_perms ORDER BY site, kind")?;
        let rows = st.query_map([], |r| Ok(SitePerm { site: r.get(0)?, kind: r.get(1)?, decision: r.get(2)? }))?;
        rows.collect()
    })
}

#[tauri::command]
pub fn site_perm_set(app: AppHandle, site: String, kind: String, decision: String) -> Result<(), String> {
    if !matches!(kind.as_str(), "camera" | "microphone") || !matches!(decision.as_str(), "allow" | "block") {
        return Err("Permissão inválida.".into());
    }
    let site = site.trim().to_ascii_lowercase();
    if site.is_empty() || site.len() > 253 || !site.chars().all(|c| c.is_ascii_alphanumeric() || ".-:".contains(c)) {
        return Err("Site inválido.".into());
    }
    db::with(&app, |c| {
        c.execute(
            "INSERT INTO site_perms(site,kind,decision,ts) VALUES(?1,?2,?3,?4) ON CONFLICT(site,kind) DO UPDATE SET decision=excluded.decision, ts=excluded.ts",
            params![site, kind, decision, now_secs() as i64],
        )
        .map(|_| ())
    })
}

#[tauri::command]
pub fn site_perm_delete(app: AppHandle, site: String, kind: String) -> Result<(), String> {
    db::with(&app, |c| c.execute("DELETE FROM site_perms WHERE site=?1 AND kind=?2", params![site, kind]).map(|_| ()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decisions() {
        assert_eq!(decide(Some("camera"), None), Decision::Ask);
        assert_eq!(decide(Some("camera"), Some("allow")), Decision::Allow);
        assert_eq!(decide(Some("microphone"), Some("block")), Decision::Block);
        assert_eq!(decide(None, Some("allow")), Decision::Block, "tipos não suportados nunca são concedidos");
    }

    #[test]
    fn sites() {
        let u = |s: &str| tauri::Url::parse(s).unwrap();
        assert_eq!(site_of(&u("https://Meet.Jit.Si/sala#x")).as_deref(), Some("meet.jit.si"));
        assert_eq!(site_of(&u("https://example.com:8443/")).as_deref(), Some("example.com:8443"));
        assert_eq!(site_of(&u("http://example.com/")), None, "sem https não há câmera");
        assert_eq!(site_of(&u("data:text/html,oi")), None);
    }
}
