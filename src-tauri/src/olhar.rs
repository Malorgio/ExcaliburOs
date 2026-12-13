//! Visualização rápida (decisão #247): a primeira página de Word, Excel, PowerPoint, PSD e outros, desenhada pela prévia do
//! próprio macOS (`qlmanage`, a mesma do Finder). Um processo por pedido da pessoa, com prazo; nada fica guardado.

/// PNG da prévia de um arquivo. Só lê; o caminho passa por `files::scoped()`.
#[tauri::command]
pub async fn olhar_imagem(path: String) -> Result<tauri::ipc::Response, String> {
    let p = crate::files::scoped(&path)?;
    tauri::async_runtime::spawn_blocking(move || desenhar(&p)).await.map_err(|e| e.to_string())?.map(tauri::ipc::Response::new)
}

#[cfg(not(target_os = "macos"))]
fn desenhar(_: &std::path::Path) -> Result<Vec<u8>, String> {
    Err("Abra o arquivo para ver o conteúdo.".into())
}

#[cfg(target_os = "macos")]
fn desenhar(p: &std::path::Path) -> Result<Vec<u8>, String> {
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    const SEM: &str = "Sem prévia para este tipo de arquivo.";
    let tam = std::fs::metadata(p).map_err(|e| e.to_string())?;
    if !tam.is_file() || tam.len() > 300 * 1024 * 1024 {
        return Err(SEM.into());
    }
    let dir = std::env::temp_dir().join(format!("excalibur-olhar-{:016x}", rand::random::<u64>()));
    std::fs::create_dir(&dir).map_err(|e| e.to_string())?;
    let feito = (|| {
        let mut f = Command::new("/usr/bin/qlmanage")
            .args(["-t", "-s", "1600", "-o"])
            .arg(&dir)
            .arg(p) // absoluto, vindo de scoped(): nunca é lido como opção
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| e.to_string())?;
        let ate = Instant::now() + Duration::from_secs(10);
        while f.try_wait().map_err(|e| e.to_string())?.is_none() {
            if Instant::now() > ate {
                let _ = f.kill();
                let _ = f.wait();
                return Err("A prévia demorou demais. Abra o arquivo para ver o conteúdo.".to_string());
            }
            std::thread::sleep(Duration::from_millis(40));
        }
        let png = std::fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten().map(|e| e.path()).find(|x| x.extension().is_some_and(|x| x == "png"));
        std::fs::read(png.ok_or(SEM)?).map_err(|e| e.to_string())
    })();
    let _ = std::fs::remove_dir_all(&dir);
    feito
}

#[cfg(all(test, target_os = "macos"))]
mod testes {
    #[test]
    fn prazo_tipo_e_limpeza() {
        let d = std::env::temp_dir().join(format!("exc-olhar-{:08x}", rand::random::<u32>()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("t.rtf"), br"{\rtf1\ansi Teste}").unwrap();
        // a prévia depende dos serviços do macOS da máquina: quando vem, é PNG; quando não vem, é um erro legível
        match super::desenhar(&d.join("t.rtf")) {
            Ok(b) => assert!(b.starts_with(b"\x89PNG")),
            Err(e) => assert!(e.contains("prévia"), "{e}"),
        }
        assert!(super::desenhar(&d).is_err(), "pasta não tem prévia");
        assert!(super::desenhar(&d.join("nada.docx")).is_err());
        std::fs::remove_dir_all(d).unwrap();
    }
}
