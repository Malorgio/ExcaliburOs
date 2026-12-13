//! Mesa (decisão #220): o que a área de trabalho precisa além dos comandos do Acervo — observar a pasta, receber
//! arquivos soltos por outro programa, compactar, extrair e informar tamanho. Todo caminho passa por `files::scoped`.

use crate::files::{scoped, scoped_gravar, unique_target, valid_name};
use serde::Serialize;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use walkdir::WalkDir;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

const MAX_RECEBER: usize = 500 * 1024 * 1024;
/// Limites da extração: um .zip pequeno pode declarar terabytes.
const MAX_EXTRAIR: u64 = 8 * 1024 * 1024 * 1024;
const MAX_ITENS: usize = 100_000;

static OBSERVADOR: Mutex<Option<notify::RecommendedWatcher>> = Mutex::new(None);

/// Liga ou desliga o observador da pasta Mesa da conta ativa. Sem laço: o sistema avisa quando algo muda, e o evento
/// `mesa-mudou` sai uma vez, 300 ms depois da última mudança.
#[tauri::command]
pub fn mesa_vigiar(app: AppHandle, on: bool) -> Result<(), String> {
    use notify::{EventKind, RecursiveMode, Watcher};
    let mut g = OBSERVADOR.lock().map_err(es)?;
    *g = None; // derruba o anterior e a thread dele, que vê o canal fechado
    let pasta = crate::contas::pasta("mesa");
    if !on || !pasta.is_dir() {
        return Ok(());
    }
    let (tx, rx) = std::sync::mpsc::channel::<()>();
    let mut w = notify::recommended_watcher(move |r: notify::Result<notify::Event>| {
        if r.is_ok_and(|ev| !matches!(ev.kind, EventKind::Access(_))) {
            let _ = tx.send(());
        }
    })
    .map_err(es)?;
    w.watch(&pasta, RecursiveMode::NonRecursive).map_err(es)?;
    *g = Some(w);
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_millis(300)).is_ok() {}
            let _ = app.emit_to("ui", "mesa-mudou", ());
        }
    });
    Ok(())
}

/// Grava o corpo binário da chamada como um arquivo novo. Cabeçalhos `pasta` e `nome`, codificados em URI. É como um
/// arquivo arrastado do Finder entra: o WebView entrega o conteúdo, nunca o caminho de origem. Nunca sobrescreve.
#[tauri::command]
pub async fn fs_receber(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let cab = |k: &str| -> Result<String, String> {
        crate::estudio::urldecode(request.headers().get(k).and_then(|v| v.to_str().ok()).ok_or("Cabeçalho ausente.")?)
    };
    let dir = scoped_gravar(&cab("pasta")?)?;
    let nome = cab("nome")?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Corpo binário ausente.".into());
    };
    if bytes.len() > MAX_RECEBER {
        return Err("Arquivo grande demais para soltar aqui (limite de 500 MB).".into());
    }
    let alvo = unique_target(&dir, std::ffi::OsStr::new(valid_name(&nome)?));
    tokio::fs::write(&alvo, bytes).await.map_err(es)?;
    Ok(alvo.to_string_lossy().into())
}

#[derive(Serialize)]
pub struct Info {
    pub itens: u64,
    pub tamanho: u64,
    pub criado: u64,
    pub modificado: u64,
}

fn segundos(t: std::io::Result<std::time::SystemTime>) -> u64 {
    t.ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0)
}

/// Tamanho e datas; numa pasta, soma o que há dentro (sem seguir atalhos).
fn medir(p: &Path) -> Result<Info, String> {
    let m = std::fs::metadata(p).map_err(es)?;
    let (mut itens, mut tamanho) = (0, if m.is_dir() { 0 } else { m.len() });
    if m.is_dir() {
        for e in WalkDir::new(p).min_depth(1).into_iter().filter_map(Result::ok).take(500_000) {
            itens += 1;
            if e.file_type().is_file() {
                tamanho += e.metadata().map(|m| m.len()).unwrap_or(0);
            }
        }
    }
    Ok(Info { itens, tamanho, criado: segundos(m.created()), modificado: segundos(m.modified()) })
}

#[tauri::command(async)]
pub fn fs_info(path: String) -> Result<Info, String> {
    medir(&scoped(&path)?)
}

/// Um item vira `<nome>.zip`; vários viram `Arquivos.zip`, na pasta do primeiro. Devolve o caminho.
#[tauri::command(async)]
pub fn fs_compactar(paths: Vec<String>) -> Result<String, String> {
    let itens = paths.iter().map(|p| scoped(p)).collect::<Result<Vec<_>, _>>()?;
    if let Some(pai) = itens.first().and_then(|p| p.parent()) {
        scoped_gravar(&pai.to_string_lossy())?; // o .zip nasce ao lado do primeiro
    }
    compactar(&itens).map(|p| p.to_string_lossy().into())
}

fn compactar(itens: &[PathBuf]) -> Result<PathBuf, String> {
    let primeiro = itens.first().ok_or("Nada para compactar.")?;
    let dir = primeiro.parent().ok_or("Sem pasta pai")?;
    let nome = match itens {
        [um] if um.is_dir() => um.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        [um] => um.file_stem().unwrap_or_default().to_string_lossy().into_owned(),
        _ => "Arquivos".to_string(),
    };
    let tmp = dir.join(format!(".{nome}.zip.excalibur-tmp"));
    let feito = escrever_zip(itens, &tmp);
    if let Err(e) = feito {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    let alvo = unique_target(dir, std::ffi::OsStr::new(&format!("{nome}.zip")));
    std::fs::rename(&tmp, &alvo).map_err(es)?;
    Ok(alvo)
}

fn escrever_zip(itens: &[PathBuf], tmp: &Path) -> Result<(), String> {
    let mut z = zip::ZipWriter::new(std::fs::File::create(tmp).map_err(es)?);
    let op = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).large_file(true);
    for item in itens {
        let base = item.parent().ok_or("Sem pasta pai")?;
        for e in WalkDir::new(item) {
            let e = e.map_err(es)?; // um arquivo ilegível interrompe: um .zip incompleto pareceria completo
            let rel = e.path().strip_prefix(base).map_err(es)?.to_string_lossy().replace('\\', "/");
            if e.file_type().is_dir() {
                z.add_directory(rel, op).map_err(es)?;
            } else if e.file_type().is_file() {
                z.start_file(rel, op).map_err(es)?;
                std::io::copy(&mut std::fs::File::open(e.path()).map_err(es)?, &mut z).map_err(es)?;
            }
        }
    }
    z.finish().map_err(es)?.flush().map_err(es)
}

/// Extrai um .zip ao lado dele. Um único item na raiz sai direto; vários saem numa pasta com o nome do .zip.
#[tauri::command(async)]
pub fn fs_extrair(path: String) -> Result<String, String> {
    let zip = scoped(&path)?;
    scoped_gravar(&zip.parent().ok_or("Caminho inválido")?.to_string_lossy())?;
    extrair(&zip, MAX_EXTRAIR).map(|p| p.to_string_lossy().into())
}

fn extrair(zip: &Path, limite: u64) -> Result<PathBuf, String> {
    let dir = zip.parent().ok_or("Sem pasta pai")?;
    let nome = zip.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let tmp = unique_target(dir, std::ffi::OsStr::new(&format!(".{nome}.excalibur-tmp")));
    std::fs::create_dir(&tmp).map_err(es)?;
    let r = extrair_em(zip, &tmp, limite).and_then(|()| {
        let raiz: Vec<PathBuf> = std::fs::read_dir(&tmp).map_err(es)?.filter_map(Result::ok).map(|e| e.path()).collect();
        let (de, como) = match raiz.as_slice() {
            [] => return Err("O arquivo compactado está vazio.".to_string()),
            [um] => (um.clone(), um.file_name().unwrap_or_default().to_os_string()),
            _ => (tmp.clone(), std::ffi::OsString::from(&nome)),
        };
        let alvo = unique_target(dir, &como);
        std::fs::rename(de, &alvo).map_err(es)?;
        Ok(alvo)
    });
    let _ = std::fs::remove_dir_all(&tmp);
    r
}

fn extrair_em(zip: &Path, dest: &Path, limite: u64) -> Result<(), String> {
    let mut z = zip::ZipArchive::new(std::fs::File::open(zip).map_err(es)?).map_err(|_| "Este arquivo não é um .zip válido.".to_string())?;
    if z.len() > MAX_ITENS {
        return Err("O arquivo compactado tem itens demais.".into());
    }
    let mut resta = limite;
    for i in 0..z.len() {
        let f = z.by_index(i).map_err(|e| match e {
            zip::result::ZipError::UnsupportedArchive(_) => "Este .zip tem senha ou um formato que o Excalibur não abre.".to_string(),
            e => e.to_string(),
        })?;
        // nomes que sairiam da pasta de destino (../, caminho absoluto) recusam o arquivo inteiro
        let rel = f.enclosed_name().ok_or("O .zip tenta gravar fora da pasta; nada foi extraído.")?;
        if rel.starts_with("__MACOSX") || f.is_symlink() {
            continue;
        }
        let alvo = dest.join(&rel);
        if f.is_dir() {
            std::fs::create_dir_all(&alvo).map_err(es)?;
            continue;
        }
        if let Some(p) = alvo.parent() {
            std::fs::create_dir_all(p).map_err(es)?;
        }
        // conta o que sai de verdade, não o tamanho declarado
        let n = std::io::copy(&mut f.take(resta + 1), &mut std::fs::File::create(&alvo).map_err(es)?).map_err(es)?;
        if n > resta {
            return Err("O conteúdo do .zip é grande demais; nada foi extraído.".into());
        }
        resta -= n;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn caixa(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("exc-mesa-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d.canonicalize().unwrap()
    }

    #[test]
    fn compacta_e_extrai_pasta_sem_sobrescrever() {
        let d = caixa("zip");
        std::fs::create_dir_all(d.join("Projeto/sub")).unwrap();
        std::fs::write(d.join("Projeto/a.txt"), "olá").unwrap();
        std::fs::write(d.join("Projeto/sub/b.txt"), "ação").unwrap();
        let z = compactar(&[d.join("Projeto")]).unwrap();
        assert_eq!(z, d.join("Projeto.zip"));
        let fora = extrair(&z, MAX_EXTRAIR).unwrap();
        assert_eq!(fora, d.join("Projeto cópia 1"), "a pasta original continua intacta");
        assert_eq!(std::fs::read_to_string(fora.join("sub/b.txt")).unwrap(), "ação");
        // vários itens: Arquivos.zip, que sai numa pasta com o nome dele
        std::fs::write(d.join("x.txt"), "x").unwrap();
        let z2 = compactar(&[d.join("x.txt"), d.join("Projeto")]).unwrap();
        assert_eq!(z2, d.join("Arquivos.zip"));
        let f2 = extrair(&z2, MAX_EXTRAIR).unwrap();
        assert_eq!(f2, d.join("Arquivos"));
        assert!(f2.join("x.txt").is_file() && f2.join("Projeto/sub/b.txt").is_file());
        assert!(std::fs::read_dir(&d).unwrap().all(|e| !e.unwrap().file_name().to_string_lossy().starts_with('.')), "sobrou temporário");
        let i = medir(&d.join("Projeto")).unwrap();
        assert_eq!((i.itens, i.tamanho), (3, 4 + 6));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn extrair_recusa_fuga_bomba_e_lixo() {
        let d = caixa("fuga");
        let mut z = zip::ZipWriter::new(std::fs::File::create(d.join("mau.zip")).unwrap());
        z.start_file("../fora.txt", zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(b"x").unwrap();
        z.finish().unwrap();
        assert!(extrair(&d.join("mau.zip"), MAX_EXTRAIR).is_err());
        assert!(!d.parent().unwrap().join("fora.txt").exists());
        std::fs::write(d.join("grande.txt"), vec![0u8; 5000]).unwrap();
        let g = compactar(&[d.join("grande.txt")]).unwrap();
        assert!(extrair(&g, 1000).unwrap_err().contains("grande demais"));
        std::fs::write(d.join("lixo.zip"), "nada").unwrap();
        assert!(extrair(&d.join("lixo.zip"), MAX_EXTRAIR).is_err());
        let nomes: Vec<String> = std::fs::read_dir(&d).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into()).collect();
        assert_eq!(nomes.len(), 4, "nada parcial fica para trás: {nomes:?}");
        std::fs::remove_dir_all(&d).unwrap();
    }
}
