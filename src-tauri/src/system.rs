//! Monitoramento leve de consumo. Medimos apenas o que conseguimos medir de verdade.

use crate::state::AppState;
use serde::Serialize;
use std::sync::atomic::Ordering;
use tauri::State;

#[derive(Serialize)]
pub struct SysStats {
    /// Memória residente do processo principal do Excalibur (KB); None se `ps` não responder.
    pub rss_kb: Option<u64>,
    pub tabs_total: usize,
    pub tabs_live: usize,
    pub tabs_hibernated: usize,
    pub ai_jobs: usize,
    pub db_open: bool,
    pub tor_on: bool,
    pub blocked: u64,
    pub note: &'static str,
}

fn rss_kb() -> Option<u64> {
    let out = std::process::Command::new("ps").args(["-o", "rss=", "-p", &std::process::id().to_string()]).output().ok()?;
    String::from_utf8_lossy(&out.stdout).trim().parse().ok()
}

#[tauri::command]
pub fn system_stats(state: State<'_, AppState>) -> SysStats {
    let tabs = state.tabs.lock().map(|t| t.clone()).unwrap_or_default();
    SysStats {
        rss_kb: rss_kb(),
        tabs_total: tabs.len(),
        tabs_hibernated: tabs.iter().filter(|t| t.hibernated).count(),
        tabs_live: tabs.iter().filter(|t| !t.hibernated).count(),
        ai_jobs: state.ai_jobs.lock().map(|j| j.len()).unwrap_or(0),
        db_open: state.db.lock().map(|g| g.is_some()).unwrap_or(false),
        tor_on: state.tor_on.load(Ordering::Relaxed),
        blocked: state.blocked.load(Ordering::Relaxed),
        note: "A memória dos processos de WebView do sistema não está incluída; use o Monitor de Atividade para o total.",
    }
}
