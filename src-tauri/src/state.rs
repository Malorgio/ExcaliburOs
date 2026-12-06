//! Estado global leve. Módulos pesados (torrent, nostr, mail, IA) só nascem no primeiro uso.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::{Arc, Mutex};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TabInfo {
    pub id: String,
    pub url: String,
    pub title: String,
    /// WebView descarregado (só URL/título ficam em cache).
    pub hibernated: bool,
    /// Mídia tocando (informado pela página): a aba não é hibernada.
    pub playing: bool,
    pub last_active: u64,
    /// Favicon do próprio site (PNG 32×32 em data URL), lido pela página ao carregar; sem ícone, nada (decisão #141).
    #[serde(default)]
    pub icon: Option<String>,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

pub struct AppState {
    pub tabs: Mutex<Vec<TabInfo>>,
    pub active: Mutex<Option<String>>,
    /// Retângulo (px lógicos) da área de conteúdo da janela do navegador e se deve aparecer.
    pub rect: Mutex<Rect>,
    pub visible: AtomicBool,
    /// A janela do navegador está aberta (UI montada). Fechada = nenhuma aba pode ter WebView.
    pub browser_open: AtomicBool,
    pub tor_on: AtomicBool,
    pub clean_mode: AtomicBool,
    pub blocked: AtomicU64,
    pub seq: AtomicU64,
    pub tor_child: Mutex<Option<std::process::Child>>,
    /// Bainha (senhas do usuário + segredos internos dos outros apps). Substituiu o Cofre antigo.
    pub bainha: crate::bainha::comandos::Bainha,
    pub db: Mutex<Option<rusqlite::Connection>>,
    /// Gerações de IA em andamento: conv_id -> flag de cancelamento.
    pub ai_jobs: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            tabs: Mutex::new(Vec::new()),
            active: Mutex::new(None),
            rect: Mutex::new(Rect::default()),
            visible: AtomicBool::new(false),
            browser_open: AtomicBool::new(false),
            tor_on: AtomicBool::new(false),
            clean_mode: AtomicBool::new(false),
            blocked: AtomicU64::new(0),
            seq: AtomicU64::new(1),
            tor_child: Mutex::new(None),
            bainha: Default::default(),
            db: Mutex::new(None),
            ai_jobs: Mutex::new(HashMap::new()),
        }
    }
}

pub fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}
