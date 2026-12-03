//! Torrent via `librqbit`. A sessão só é criada no primeiro uso (lazy).
//! Arquivos baixados ficam em ~/Downloads/Excalibur. Remover "com arquivos" manda os arquivos
//! para a Lixeira do Excalibur (restauráveis), nunca apaga direto.
#![cfg_attr(not(feature = "torrent"), allow(dead_code))]

use serde::Serialize;
use std::path::{Component, Path, PathBuf};

#[derive(Serialize)]
pub struct TorrentRow {
    pub id: usize,
    pub name: String,
    pub progress: f64,
    pub finished: bool,
    pub paused: bool,
    pub total_bytes: u64,
    /// "initializing" | "live" | "paused" | "error" (a UI traduz)
    pub state: String,
    pub error: Option<String>,
}

/// Primeiro componente de cada caminho relativo (o que fica direto na pasta de downloads), sem
/// repetição. Caminhos com `..`, absolutos ou vazios são ignorados (um .torrent malicioso não
/// pode fazer a remoção alcançar fora da pasta).
pub fn top_entries<'a>(rel: impl IntoIterator<Item = &'a Path>) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    for p in rel {
        if p.components().any(|c| !matches!(c, Component::Normal(_))) {
            continue;
        }
        if let Some(Component::Normal(first)) = p.components().next() {
            let t = PathBuf::from(first);
            if !out.contains(&t) {
                out.push(t);
            }
        }
    }
    out
}

pub fn download_dir() -> PathBuf {
    let d = dirs::download_dir().unwrap_or_else(std::env::temp_dir).join("Excalibur");
    let _ = std::fs::create_dir_all(&d);
    d
}

#[cfg(feature = "torrent")]
mod imp {
    use super::*;
    use librqbit::api::TorrentIdOrHash;
    use librqbit::{AddTorrent, AddTorrentOptions, ManagedTorrent, Session};
    use std::sync::Arc;
    use tokio::sync::Mutex;

    static SESSION: once_cell::sync::Lazy<Mutex<Option<Arc<Session>>>> =
        once_cell::sync::Lazy::new(|| Mutex::new(None));

    fn es<E: std::fmt::Display>(e: E) -> String {
        e.to_string()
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

    /// Sessão já existente (pausar/remover não devem criar uma sessão nova).
    async fn existing() -> Result<Arc<Session>, String> {
        SESSION.lock().await.clone().ok_or_else(|| "Nenhum torrent nesta sessão.".to_string())
    }

    fn handle(s: &Session, id: usize) -> Result<Arc<ManagedTorrent>, String> {
        s.get(TorrentIdOrHash::Id(id)).ok_or_else(|| "Torrent não encontrado.".to_string())
    }

    pub async fn add_to(s: &Arc<Session>, add: AddTorrent<'static>) -> Result<(), String> {
        s.add_torrent(add, Some(AddTorrentOptions { overwrite: true, ..Default::default() })).await.map_err(es)?;
        Ok(())
    }

    pub async fn add(source: String) -> Result<(), String> {
        let add = if source.starts_with("magnet:") || source.starts_with("http://") || source.starts_with("https://") {
            AddTorrent::from_url(source)
        } else {
            // arquivo local: mesma barreira do Acervo (home do usuário, sem pastas protegidas)
            let path = crate::files::scoped(&source)?;
            let bytes = tokio::fs::read(&path).await.map_err(es)?;
            AddTorrent::from_bytes(bytes)
        };
        add_to(&session().await?, add).await
    }

    pub fn rows(s: &Session) -> Vec<TorrentRow> {
        s.with_torrents(|iter| {
            let mut rows = Vec::new();
            for (id, h) in iter {
                let stats = h.stats();
                let pct = if stats.total_bytes > 0 { stats.progress_bytes as f64 / stats.total_bytes as f64 * 100.0 } else { 0.0 };
                rows.push(TorrentRow {
                    id,
                    name: h.name().unwrap_or_else(|| "(obtendo metadados…)".into()),
                    progress: pct,
                    finished: stats.finished,
                    paused: h.is_paused(),
                    total_bytes: stats.total_bytes,
                    state: stats.state.to_string(),
                    error: stats.error.clone(),
                });
            }
            rows
        })
    }

    pub async fn list() -> Result<Vec<TorrentRow>, String> {
        let guard = SESSION.lock().await;
        Ok(guard.as_ref().map(|s| rows(s)).unwrap_or_default())
    }

    pub async fn pause_in(s: &Arc<Session>, id: usize) -> Result<(), String> {
        let h = handle(s, id)?;
        if !h.is_paused() {
            s.pause(&h).await.map_err(es)?;
        }
        Ok(())
    }

    pub async fn resume_in(s: &Arc<Session>, id: usize) -> Result<(), String> {
        let h = handle(s, id)?;
        if h.is_paused() {
            s.unpause(&h).await.map_err(es)?;
        }
        Ok(())
    }

    /// Remove o torrent. Com `trash_files`, os arquivos dele (já baixados ou parciais) vão para a
    /// Lixeira do Excalibur. Devolve quantos itens foram para a Lixeira.
    pub async fn remove_in(s: &Arc<Session>, id: usize, trash_files: bool, out_dir: &Path, trash: impl Fn(&Path) -> Result<(), String>) -> Result<usize, String> {
        let h = handle(s, id)?;
        let tops = if trash_files {
            h.with_metadata(|m| {
                // mesma regra do librqbit: com 2+ arquivos, tudo fica numa subpasta com o nome do torrent
                let name_dir = m.name.as_deref().map(Path::new).filter(|n| top_entries([*n]).len() == 1 && n.components().count() == 1);
                match name_dir {
                    Some(n) if m.file_infos.len() >= 2 => vec![n.to_path_buf()],
                    _ => top_entries(m.file_infos.iter().filter(|f| !f.attrs.padding).map(|f| f.relative_filename.as_path())),
                }
            })
            .unwrap_or_default()
        } else {
            vec![]
        };
        drop(h);
        // nunca deixa o librqbit apagar: os arquivos vão para a Lixeira abaixo
        s.delete(TorrentIdOrHash::Id(id), false).await.map_err(es)?;
        let mut moved = 0;
        for t in tops {
            let p = out_dir.join(t);
            if p.exists() {
                trash(&p)?;
                moved += 1;
            }
        }
        Ok(moved)
    }

    pub async fn pause(id: usize) -> Result<(), String> {
        pause_in(&existing().await?, id).await
    }
    pub async fn resume(id: usize) -> Result<(), String> {
        resume_in(&existing().await?, id).await
    }
    pub async fn remove(id: usize, trash_files: bool) -> Result<usize, String> {
        let s = existing().await?;
        remove_in(&s, id, trash_files, &download_dir(), |p| crate::files::trash_scoped(&crate::files::scoped(&p.to_string_lossy())?)).await
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use librqbit::{create_torrent, CreateTorrentOptions, SessionOptions};

        /// Sessão local sem DHT, sem persistência e sem porta de escuta: nada sai para a rede.
        async fn offline_session(dir: &Path) -> Arc<Session> {
            Session::new_with_opts(
                dir.to_path_buf(),
                SessionOptions { disable_dht: true, disable_dht_persistence: true, persistence: None, listen_port_range: None, enable_upnp_port_forwarding: false, ..Default::default() },
            )
            .await
            .unwrap()
        }

        #[tokio::test]
        async fn pause_resume_and_remove_to_trash_offline() {
            let root = std::env::temp_dir().join(format!("exc-torrent-{}-{}", std::process::id(), crate::state::now_secs()));
            let out = root.join("Downloads");
            let pasta = out.join("Distro");
            std::fs::create_dir_all(&pasta).unwrap();
            std::fs::write(pasta.join("leia-me.txt"), "conteúdo de teste".repeat(500)).unwrap();
            std::fs::write(pasta.join("imagem.iso"), vec![7u8; 70_000]).unwrap();
            let t = create_torrent(&pasta, CreateTorrentOptions { name: None, piece_length: Some(16_384) }).await.unwrap();
            let bytes = t.as_bytes().unwrap();

            let s = offline_session(&out).await;
            add_to(&s, AddTorrent::from_bytes(bytes)).await.unwrap();
            // os arquivos já existem: a verificação inicial deve concluir 100% sem rede
            let mut row = None;
            for _ in 0..100 {
                let r = rows(&s);
                if r.first().map(|x| x.finished).unwrap_or(false) { row = r.into_iter().next(); break; }
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }
            let row = row.expect("torrent deveria ficar 100% com os arquivos locais");
            assert_eq!(row.name, "Distro");
            assert!((row.progress - 100.0).abs() < 0.01);

            pause_in(&s, row.id).await.unwrap();
            assert!(rows(&s)[0].paused, "pausado");
            resume_in(&s, row.id).await.unwrap();
            assert!(!rows(&s)[0].paused, "retomado");

            let trash = root.join("lixeira");
            std::fs::create_dir_all(&trash).unwrap();
            let moved = remove_in(&s, row.id, true, &out, |p| {
                std::fs::rename(p, trash.join(p.file_name().unwrap())).map_err(|e| e.to_string())
            })
            .await
            .unwrap();
            assert_eq!(moved, 1, "a pasta do torrent vai inteira para a Lixeira");
            assert!(rows(&s).is_empty(), "torrent saiu da lista");
            assert!(!pasta.exists(), "nada sobrou em Downloads");
            assert!(trash.join("Distro/imagem.iso").exists(), "arquivos preservados na Lixeira");
        }
    }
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
        Err("Torrents não vem na versão leve do Excalibur.".into())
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

#[tauri::command]
pub async fn torrent_pause(id: usize) -> Result<(), String> {
    #[cfg(feature = "torrent")]
    {
        imp::pause(id).await
    }
    #[cfg(not(feature = "torrent"))]
    {
        let _ = id;
        Err("Torrents não vem na versão leve do Excalibur.".into())
    }
}

#[tauri::command]
pub async fn torrent_resume(id: usize) -> Result<(), String> {
    #[cfg(feature = "torrent")]
    {
        imp::resume(id).await
    }
    #[cfg(not(feature = "torrent"))]
    {
        let _ = id;
        Err("Torrents não vem na versão leve do Excalibur.".into())
    }
}

/// Remove da lista; com `trashFiles`, os arquivos vão para a Lixeira do Excalibur. Devolve quantos itens foram.
#[tauri::command]
pub async fn torrent_remove(id: usize, trash_files: bool) -> Result<usize, String> {
    #[cfg(feature = "torrent")]
    {
        imp::remove(id, trash_files).await
    }
    #[cfg(not(feature = "torrent"))]
    {
        let _ = (id, trash_files);
        Err("Torrents não vem na versão leve do Excalibur.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn top_entries_ignore_traversal_and_dedupe() {
        let ps = ["Distro/a.iso", "Distro/sub/b.txt", "solto.txt", "../fora.txt", "/etc/passwd", "a/../../b"].map(Path::new);
        assert_eq!(top_entries(ps), vec![PathBuf::from("Distro"), PathBuf::from("solto.txt")]);
    }
}
