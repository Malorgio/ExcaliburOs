//! Scripts da Nova (decisão #197): a Nova escreve um script (shell ou Python) e, depois do "sim" do usuário com o
//! código na tela, ele roda aqui, sem abrir o app Código, numa caixa de areia do macOS (`sandbox-exec`):
//! sem rede; grava só na pasta da execução (Documentos › Nova › Scripts › <data-hora>); não lê chaves, chaveiros,
//! dados do Excalibur e do Cofre nem a Biblioteca da conta; 60 s no máximo; saída limitada. O script e a saída ficam
//! guardados na pasta da execução, para conferir depois.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;

const LIMITE_SAIDA: usize = 64 * 1024;
const PRAZO: Duration = Duration::from_secs(60);

/// Caminho dentro de uma regra do perfil (string entre aspas do SBPL).
fn sb(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\"")
}

/// Perfil da caixa de areia: tudo como o usuário, menos rede, escrita fora de `pasta` e leitura do que é sensível. Com
/// `so` (raízes ao alcance do Excalibur, decisão #238), as pastas de pessoas e outros discos ficam ilegíveis fora delas.
pub fn perfil(pasta: &Path, negadas: &[PathBuf], so: Option<&[PathBuf]>) -> String {
    let mut s = String::from("(version 1)\n(allow default)\n(deny network*)\n(deny file-write*)\n");
    if let Some(raizes) = so {
        s += "(deny file-read-data (subpath \"/Users\") (subpath \"/Volumes\"))\n"; // no SBPL vale a última regra que casa
        for r in raizes.iter().map(PathBuf::as_path).chain([pasta]) {
            s += &format!("(allow file-read-data (subpath \"{}\"))\n", sb(r));
        }
    }
    s += &format!("(allow file-write* (subpath \"{}\") (literal \"/dev/null\") (literal \"/dev/tty\"))\n", sb(pasta));
    for n in negadas {
        s += &format!("(deny file-read* file-write* (subpath \"{}\"))\n", sb(n));
    }
    s
}

pub fn corta(b: &[u8]) -> String {
    let t = String::from_utf8_lossy(&b[..b.len().min(LIMITE_SAIDA)]).into_owned();
    if b.len() > LIMITE_SAIDA { t + "\n… (saída cortada)" } else { t }
}

#[derive(Serialize)]
pub struct Execucao {
    pub codigo: Option<i32>,
    pub saida: String,
    pub erros: String,
    pub pasta: String,
    pub segundos: f32,
    pub estourou: bool,
}

#[tauri::command]
pub async fn nova_script(linguagem: String, codigo: String) -> Result<Execucao, String> {
    if codigo.trim().is_empty() || codigo.len() > 100_000 {
        return Err("Script vazio ou grande demais.".into());
    }
    let (arquivo, interprete): (&str, &str) = match linguagem.as_str() {
        "sh" | "shell" | "bash" | "zsh" => ("script.sh", "/bin/zsh"),
        "python" | "python3" | "py" => ("script.py", "/usr/bin/python3"),
        _ => return Err("Linguagens: shell ou python.".into()),
    };
    let casa = dirs::home_dir().ok_or("Sem pasta pessoal.")?;
    let carimbo = chrono::Local::now().format("%Y-%m-%d-%H%M%S").to_string();
    let base = crate::contas::pasta("documentos").join("Nova").join("Scripts");
    let mut pasta = base.join(&carimbo);
    let mut i = 2;
    while pasta.exists() {
        pasta = base.join(format!("{carimbo}-{i}"));
        i += 1;
    }
    std::fs::create_dir_all(&pasta).map_err(|e| e.to_string())?;
    let pasta = pasta.canonicalize().map_err(|e| e.to_string())?;
    std::fs::write(pasta.join(arquivo), &codigo).map_err(|e| e.to_string())?;
    let mut negadas = crate::files::denied();
    negadas.push(casa.join("Library"));
    let so = crate::arvore::config().filter(|c| c.modo != crate::arvore::Modo::Todo).map(|_| crate::arvore::raizes());
    let regras = perfil(&pasta, &negadas, so.as_deref());
    let inicio = std::time::Instant::now();
    let filho = tokio::process::Command::new("/usr/bin/sandbox-exec")
        .arg("-p")
        .arg(&regras)
        .arg(interprete)
        .arg(arquivo)
        .current_dir(&pasta)
        .env_clear()
        .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin")
        .env("HOME", &casa)
        .env("LANG", "pt_BR.UTF-8")
        .env("TMPDIR", &pasta)
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true)
        .output();
    let (codigo_saida, saida, erros, estourou) = match tokio::time::timeout(PRAZO, filho).await {
        Ok(Ok(o)) => (o.status.code(), corta(&o.stdout), corta(&o.stderr), false),
        Ok(Err(e)) => return Err(e.to_string()),
        Err(_) => (None, String::new(), "Passou de 60 segundos: parei o script.".into(), true),
    };
    let _ = std::fs::write(pasta.join("saida.txt"), format!("{saida}\n--- erros ---\n{erros}"));
    Ok(Execucao { codigo: codigo_saida, saida, erros, pasta: pasta.to_string_lossy().into_owned(), segundos: inicio.elapsed().as_secs_f32(), estourou })
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn perfil_fecha_rede_escrita_e_segredos() {
        let p = perfil(Path::new("/Users/x/Documents/Nova/Scripts/1"), &[PathBuf::from("/Users/x/.ssh"), PathBuf::from("/Users/x/a\"b")], None);
        assert!(p.contains("(deny network*)"));
        assert!(p.contains("(deny file-write*)"));
        assert!(p.contains("(allow file-write* (subpath \"/Users/x/Documents/Nova/Scripts/1\")"));
        assert!(p.contains("(deny file-read* file-write* (subpath \"/Users/x/.ssh\"))"));
        assert!(p.contains("a\\\"b"), "aspas escapadas");
    }

    /// Roda de verdade: lê o que está ao alcance, não lê o resto da pasta pessoal.
    #[cfg(target_os = "macos")]
    #[test]
    fn caixa_restrita_so_le_o_que_foi_compartilhado() {
        let casa = dirs::home_dir().unwrap();
        let d = casa.join(format!(".exc-teste-caixa-{}", rand::random::<u32>()));
        for p in ["dentro", "fora", "exec"] {
            std::fs::create_dir_all(d.join(p)).unwrap();
            std::fs::write(d.join(p).join("a.txt"), p).unwrap();
        }
        let d = d.canonicalize().unwrap();
        let regras = perfil(&d.join("exec"), &[], Some(&[d.join("dentro")]));
        let roda = |cmd: &str| std::process::Command::new("/usr/bin/sandbox-exec").args(["-p", &regras, "/bin/zsh", "-c", cmd]).current_dir(d.join("exec")).output().unwrap();
        let (dentro, fora, exec, lista) = (roda("cat ../dentro/a.txt"), roda("cat ../fora/a.txt"), roda("cat a.txt && echo ok > b.txt"), roda("ls ../fora"));
        std::fs::remove_dir_all(&d).unwrap();
        assert_eq!(String::from_utf8_lossy(&dentro.stdout), "dentro", "{}", String::from_utf8_lossy(&dentro.stderr));
        assert!(!fora.status.success() && fora.stdout.is_empty());
        assert!(exec.status.success(), "{}", String::from_utf8_lossy(&exec.stderr));
        assert!(!lista.status.success());
    }

    #[test]
    fn saida_cortada() {
        assert_eq!(corta(b"oi"), "oi");
        assert!(corta(&vec![b'a'; LIMITE_SAIDA + 10]).ends_with("(saída cortada)"));
    }
}
