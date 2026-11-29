//! Torrent via `librqbit`. A sessão só é criada no primeiro uso (lazy).

use serde::Serialize;

#[cfg(feature = "torrent")]
mod imp {
    use super::*;
    use librqbit::{AddTorrent, AddTorrentOptions, Session};
    use std::sync::Arc;
    use tokio::sync::Mutex;

    static SESSION: once_cell::sync::Lazy<Mutex<Option<Arc<Session>>>> =
        once_cell::sync::Lazy::new(|| Mutex::new(None));

    fn es<E: std::fmt::Display>(e: E) -> String {
        e.to_string()
    }

    pub fn download_dir() -> std::path::PathBuf {
        let d = dirs::download_dir().unwrap_or_else(std::env::temp_dir).join("Excalibur");
        let _ = std::fs::create_dir_all(&d);
        d
    }

    async fn session() -> Result<Arc<Session>, String> {
        let mut g = SESSION.lock().await;
        if let Some(s) = g.as_ref() {
            return Ok(s.clone());
        }
        let s = Session::new(download_dir()).await.map_err(es)?;
        *g = Some(s.clone());
        Ok(s)
    }

    pub async fn add(source: String) -> Result<(), String> {
        let s = session().await?;
        let add = if source.starts_with("magnet:") || source.starts_with("http://") || source.starts_with("https://") {
            AddTorrent::from_url(source)
        } else {
            let bytes = tokio::fs::read(&source).await.map_err(es)?;
            AddTorrent::from_bytes(bytes)
        };
        s.add_torrent(add, Some(AddTorrentOptions { overwrite: true, ..Default::default() }))
            .await
            .map_err(es)?;
        Ok(())
    }

    pub async fn list() -> Result<Vec<TorrentRow>, String> {
        let guard = SESSION.lock().await;
        let Some(s) = guard.as_ref() else { return Ok(vec![]) };
        let rows = s.with_torrents(|iter| {
            let mut rows = Vec::new();
            for (id, handle) in iter {
                let stats = handle.stats();
                let pct = if stats.total_bytes > 0 {
                    stats.progress_bytes as f64 / stats.total_bytes as f64 * 100.0
                } else {
                    0.0
                };
                rows.push(TorrentRow {
                    id,
                    name: handle.name().unwrap_or_else(|| "(obtendo metadados…)".into()),
                    progress: pct,
                    finished: stats.finished,
                    total_bytes: stats.total_bytes,
                    state: stats.state.to_string(),
                });
            }
            rows
        });
        Ok(rows)
    }
}

#[derive(Serialize)]
pub struct TorrentRow {
    pub id: usize,
    pub name: String,
    pub progress: f64,
    pub finished: bool,
    pub total_bytes: u64,
    pub state: String,
}

#[tauri::command]
pub async fn torrent_add(source: String) -> Result<(), String> {
    #[cfg(feature = "torrent")]
    {
        imp::add(source).await
    }
    #[cfg(not(feature = "torrent"))]
    {
        let _ = source;
        Err("Compilado sem a feature `torrent`.".into())
    }
}

#[tauri::command]
pub async fn torrent_list() -> Result<Vec<TorrentRow>, String> {
    #[cfg(feature = "torrent")]
    {
        imp::list().await
    }
    #[cfg(not(feature = "torrent"))]
    {
        Ok(vec![])
    }
}
