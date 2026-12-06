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

/// Memória residente deste processo, sem abrir processo do sistema (o Merlim e a Privacidade consultam a cada 5 s).
#[cfg(target_os = "macos")]
fn rss_kb() -> Option<u64> {
    let mut info: libc::proc_taskinfo = unsafe { std::mem::zeroed() };
    let tam = std::mem::size_of::<libc::proc_taskinfo>() as libc::c_int;
    // SAFETY: `info` tem exatamente `tam` bytes graváveis, como PROC_PIDTASKINFO pede
    let n = unsafe { libc::proc_pidinfo(std::process::id() as libc::c_int, libc::PROC_PIDTASKINFO, 0, (&mut info as *mut libc::proc_taskinfo).cast(), tam) };
    (n == tam).then_some(info.pti_resident_size / 1024)
}
#[cfg(target_os = "linux")]
fn rss_kb() -> Option<u64> {
    let s = std::fs::read_to_string("/proc/self/status").ok()?;
    s.lines().find_map(|l| l.strip_prefix("VmRSS:"))?.split_whitespace().next()?.parse().ok()
}
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn rss_kb() -> Option<u64> {
    None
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

/// Instante em que o processo começou a montar o app (para medir o boot; ver tools/perf.sh).
pub static INICIO: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

/// Marca de desempenho vinda da interface (ex.: "dock" = Dock e barra desenhadas). Só imprime com
/// `EXCALIBUR_PERF=1` no ambiente; sem isso não faz nada (custo: uma chamada no boot).
#[tauri::command]
pub fn perf_mark(name: String) {
    if std::env::var_os("EXCALIBUR_PERF").is_some() {
        let ms = INICIO.get().map(|t| t.elapsed().as_millis()).unwrap_or(0);
        let nome: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(24).collect();
        println!("PERF {nome} {ms}");
    }
}

/// Valor medido pela interface (ms), impresso como `PERF <nome> <ms>` só com `EXCALIBUR_PERF` definido.
#[tauri::command]
pub fn perf_valor(name: String, ms: f64) {
    if std::env::var_os("EXCALIBUR_PERF").is_some() {
        let nome: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(32).collect();
        println!("PERF {nome} {ms:.0}");
    }
}

/// Modo de medição pedido pelo tools/perf.sh (`EXCALIBUR_PERF=apps` mede a abertura dos apps); vazio fora dele.
#[tauri::command]
pub fn perf_modo() -> String {
    std::env::var("EXCALIBUR_PERF").unwrap_or_default().chars().filter(|c| c.is_ascii_alphanumeric()).take(16).collect()
}

#[cfg(test)]
mod tests {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn rss_sem_processo() {
        let kb = super::rss_kb().unwrap();
        assert!(kb > 1000 && kb < 50_000_000, "{kb}");
    }
}
