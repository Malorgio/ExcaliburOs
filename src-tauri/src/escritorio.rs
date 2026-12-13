//! Ponte do Escritório com o motor (`motor-escritorio`, outro processo). Um motor por janela, aberto só com o app e
//! morto com ela. Ele roda isolado pelo macOS: sem rede, sem ler a pasta do usuário e gravando só na própria pasta
//! temporária. Quem lê e grava os arquivos de verdade é este módulo, sempre por `files::scoped`. Decisão #77.
use serde_json::{json, Value};
use std::{collections::HashMap, path::{Path, PathBuf}, process::Stdio, sync::Arc, time::Duration};
use tokio::{io::{AsyncBufReadExt, AsyncWriteExt, BufReader}, process::{Child, ChildStdin, ChildStdout, Command}, sync::Mutex};

const ABRE: &[&str] = &[
    "xlsx", "xlsm", "xltx", "xlsb", "xls", "ods", "csv", "tsv", "docx", "docm", "dotx", "doc", "odt", "rtf", "txt", "md", "html", "pptx", "potx", "ppt",
    "png", "jpg", "jpeg", "gif", "bmp", "webp", "svg", "tif", "tiff", "json",
    "mp4", "mov", "m4v", "mp3", "m4a", "wav",
];
const GRAVA: &[&str] = &["xlsx", "csv", "tsv", "ods", "html", "pdf", "docx", "odt", "rtf", "txt", "md", "pptx", "png", "gif"];
const LIMITE: u64 = 300 * 1024 * 1024;
const PERFIL: &str = r#"(version 1)
(allow default)
(deny network*)
(deny file-write*)
(allow file-write* (subpath (param "PASTA")) (literal "/dev/null"))
(deny file-read* (subpath "/Users") (subpath "/Volumes"))
(allow file-read-metadata (subpath "/Users"))
(allow file-read* (subpath (param "PASTA")) (subpath (param "FONTES")) (literal (param "MOTOR")))
(deny process-exec*)
(allow process-exec (literal (param "MOTOR")))"#;

struct Motor {
    filho: Child,
    entra: ChildStdin,
    sai: BufReader<ChildStdout>,
    pasta: PathBuf,
    n: u64,
}
impl Drop for Motor {
    fn drop(&mut self) {
        let _ = self.filho.start_kill();
        let _ = std::fs::remove_dir_all(&self.pasta);
    }
}

#[derive(Default)]
pub struct Motores {
    prox: std::sync::atomic::AtomicU32,
    abertos: Mutex<HashMap<u32, Arc<Mutex<Motor>>>>,
}

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Ao lado do executável (app instalado: `tools/empacotar.sh` o põe em `Contents/MacOS`, decisão #142) ou na pasta de
/// compilação do motor (desenvolvimento).
fn achar() -> Option<PathBuf> {
    const NOME: &str = "excalibur-escritorio";
    let lado = std::env::current_exe().ok().and_then(|p| Some(p.parent()?.join(NOME)));
    // em desenvolvimento: `cargo build --release` sem alvo (target/release) ou o tools/empacotar.sh, que compila com
    // `--target <host>` (target/<host>/release) — sem este segundo caminho o autoteste não achava o motor e o passo da
    // Apresentação respondia "não se aplica"
    let raiz = Path::new(env!("CARGO_MANIFEST_DIR")).join("../motor-escritorio/target");
    let dev: Vec<PathBuf> = if cfg!(debug_assertions) {
        let mut v = vec![raiz.join("release").join(NOME)];
        if let Ok(d) = std::fs::read_dir(&raiz) {
            v.extend(d.filter_map(Result::ok).map(|e| e.path().join("release").join(NOME)));
        }
        v
    } else {
        Vec::new()
    };
    lado.into_iter().chain(dev).find(|p| p.is_file()).and_then(|p| p.canonicalize().ok())
}

pub(crate) fn extensao(p: &Path, aceitas: &[&str]) -> Result<String, String> {
    let e = p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    if aceitas.contains(&e.as_str()) { Ok(e) } else { Err(format!("O Escritório não trabalha com arquivos .{e}.")) }
}

impl Motor {
    fn abrir(qual: &str) -> Result<Self, String> {
        if !cfg!(target_os = "macos") {
            return Err("Este motor ainda só roda no macOS.".into());
        }
        let motor = achar().ok_or("O motor do Escritório não veio nesta versão do app.")?;
        let pasta = std::env::temp_dir().join(format!("excalibur-escritorio-{:016x}", rand::random::<u64>()));
        std::fs::create_dir(&pasta).map_err(es)?;
        let pasta = pasta.canonicalize().map_err(es)?;
        let fontes = dirs::home_dir().unwrap_or_default().join("Library/Fonts");
        let d = |k: &str, p: &Path| format!("{k}={}", p.display());
        let mut filho = Command::new("/usr/bin/sandbox-exec")
            .args(["-p", PERFIL, "-D", &d("PASTA", &pasta), "-D", &d("FONTES", &fontes), "-D", &d("MOTOR", &motor)])
            .arg(&motor).arg(qual)
            // HOME falso: preferências, recuperação e fontes baixadas do motor não saem desta pasta
            .env_clear().env("HOME", &pasta).env("TMPDIR", &pasta).env("LANG", "pt_BR.UTF-8")
            .current_dir(&pasta).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true)
            .spawn().map_err(|e| format!("Não consegui abrir o motor do Escritório: {e}"))?;
        let (entra, sai) = (filho.stdin.take().ok_or("sem entrada")?, filho.stdout.take().ok_or("sem saída")?);
        Ok(Motor { filho, entra, sai: BufReader::new(sai), pasta, n: 0 })
    }

    async fn chamar(&mut self, m: &str, p: Value) -> Result<Value, String> {
        const CAIU: &str = "O motor do Escritório parou. Feche e abra o documento.";
        self.n += 1;
        let pedido = format!("{}\n", json!({ "id": self.n, "m": m, "p": p }));
        let troca = async {
            self.entra.write_all(pedido.as_bytes()).await.map_err(|_| CAIU.to_string())?;
            let mut linha = String::new();
            loop {
                linha.clear();
                if self.sai.read_line(&mut linha).await.map_err(|_| CAIU.to_string())? == 0 {
                    return Err(CAIU.to_string());
                }
                let mut r: Value = serde_json::from_str(&linha).map_err(es)?;
                // resposta de um pedido que passou do tempo: descarta e espera a certa
                if r["id"].as_u64() != Some(self.n) { continue; }
                return match r["erro"].as_str() { Some(e) => Err(e.to_string()), None => Ok(r["ok"].take()) };
            }
        };
        tokio::time::timeout(Duration::from_secs(120), troca).await.map_err(|_| "O motor demorou demais para responder.".to_string())?
    }
}

impl Motores {
    async fn pegar(&self, id: u32) -> Result<Arc<Mutex<Motor>>, String> {
        self.abertos.lock().await.get(&id).cloned().ok_or_else(|| "Este documento já foi fechado.".into())
    }
}

#[tauri::command]
pub fn office_engine() -> bool {
    cfg!(target_os = "macos") && achar().is_some()
}

#[tauri::command]
pub async fn office_start(qual: String, m: tauri::State<'_, Motores>) -> Result<u32, String> {
    if !["planilha", "documento", "apresentacao"].contains(&qual.as_str()) {
        return Err("Módulo desconhecido.".into());
    }
    let id = m.prox.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    m.abertos.lock().await.insert(id, Arc::new(Mutex::new(Motor::abrir(&qual)?)));
    Ok(id)
}

#[tauri::command]
pub async fn office_call(id: u32, metodo: String, p: Value, m: tauri::State<'_, Motores>) -> Result<Value, String> {
    let motor = m.pegar(id).await?;
    let mut motor = motor.lock().await;
    motor.chamar(&metodo, p).await
}

#[tauri::command]
pub async fn office_close(id: u32, m: tauri::State<'_, Motores>) -> Result<(), String> {
    m.abertos.lock().await.remove(&id);
    Ok(())
}

/// Área de transferência com o texto e a versão formatada (colar em outro programa mantém a tabela).
#[tauri::command]
pub fn office_copy(text: String, html: Option<String>) -> Result<(), String> {
    let mut cb = arboard::Clipboard::new().map_err(es)?;
    match html { Some(h) => cb.set_html(h, Some(text)), None => cb.set_text(text) }.map_err(es)
}

#[tauri::command]
pub fn office_paste() -> Result<String, String> {
    arboard::Clipboard::new().and_then(|mut c| c.get_text()).map_err(es)
}

/// O motor gera o PDF e o Pré-Visualização do macOS o abre, com a janela de impressão do sistema a um ⌘P.
#[tauri::command]
pub async fn office_print(id: u32, metodo: String, p: Value, m: tauri::State<'_, Motores>) -> Result<(), String> {
    let pdf = std::env::temp_dir().join(format!("Impressão {:08x}.pdf", rand::random::<u32>()));
    let motor = m.pegar(id).await?;
    let mut motor = motor.lock().await;
    let feito = motor.pasta.join("impressao.pdf");
    let mut p = if p.is_object() { p } else { json!({}) };
    p["path"] = json!(feito.to_string_lossy());
    motor.chamar(&metodo, p).await?;
    if !tokio::fs::symlink_metadata(&feito).await.map_err(es)?.is_file() {
        return Err("O motor não gerou a impressão.".into());
    }
    tokio::fs::copy(&feito, &pdf).await.map_err(es)?;
    Command::new("/usr/bin/open").args(["-a", "Preview"]).arg(&pdf).spawn().map(drop).map_err(es)
}

/// Copia um arquivo do usuário para a pasta do motor e devolve o caminho de lá (abrir, inserir imagem, importar CSV).
#[tauri::command]
pub async fn office_import(id: u32, path: String, m: tauri::State<'_, Motores>) -> Result<String, String> {
    let de = crate::files::scoped(&path)?;
    extensao(&de, ABRE)?;
    if tokio::fs::metadata(&de).await.map_err(es)?.len() > LIMITE {
        return Err("Arquivo grande demais (limite de 300 MB).".into());
    }
    let motor = m.pegar(id).await?;
    let motor = motor.lock().await;
    let para = motor.pasta.join(de.file_name().ok_or("Nome inválido")?);
    tokio::fs::copy(&de, &para).await.map_err(es)?;
    Ok(para.to_string_lossy().into_owned())
}

/// Pede ao motor para gravar e leva o resultado ao destino escolhido, trocando o arquivo de uma vez só.
#[tauri::command]
pub async fn office_export(id: u32, metodo: String, p: Value, path: String, m: tauri::State<'_, Motores>) -> Result<Value, String> {
    let para = crate::files::scoped_gravar(&path)?;
    extensao(&para, GRAVA)?;
    let nome = para.file_name().ok_or("Nome inválido")?.to_owned();
    let motor = m.pegar(id).await?;
    let mut motor = motor.lock().await;
    let feito = motor.pasta.join(&nome);
    let mut p = if p.is_object() { p } else { json!({}) };
    p["path"] = json!(feito.to_string_lossy());
    let r = motor.chamar(&metodo, p).await?;
    // um link criado pelo motor apontaria para fora da pasta dele
    if !tokio::fs::symlink_metadata(&feito).await.map_err(es)?.is_file() {
        return Err("O motor não gravou o arquivo.".into());
    }
    let tmp = para.with_file_name(format!(".{}.excalibur-tmp", nome.to_string_lossy()));
    tokio::fs::copy(&feito, &tmp).await.map_err(es)?;
    tokio::fs::rename(&tmp, &para).await.map_err(es)?;
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn so_extensoes_conhecidas() {
        assert!(extensao(Path::new("/a/Contas.XLSX"), ABRE).is_ok());
        assert!(extensao(Path::new("/a/x.command"), GRAVA).is_err());
        assert!(extensao(Path::new("/a/.zshrc"), ABRE).is_err());
    }

    /// Com o motor compilado: calcula, grava na própria pasta e não alcança a pasta do usuário.
    #[tokio::test]
    async fn motor_calcula_e_fica_isolado() {
        if achar().is_none() { return; }
        let mut m = Motor::abrir("planilha").unwrap();
        m.chamar("file.new", json!({})).await.unwrap();
        let r = m.chamar("cell.set", json!({ "cell": "A1", "input": "=SUM(2,3)*4" })).await.unwrap();
        assert_eq!(r["value"], "20");
        let dentro = m.pasta.join("a.xlsx");
        m.chamar("file.saveAs", json!({ "path": dentro })).await.unwrap();
        assert!(dentro.is_file());
        let fora = dirs::home_dir().unwrap().join("excalibur-teste-isolamento.xlsx");
        assert!(m.chamar("file.saveAs", json!({ "path": fora })).await.is_err());
        assert!(!fora.exists());
        let alvo = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
        assert!(m.chamar("data.getData", json!({ "path": alvo })).await.is_err());
        let pasta = m.pasta.clone();
        drop(m);
        assert!(!pasta.exists());
    }
}
