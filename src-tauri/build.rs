use std::{env, fs, io, path::Path};

/// Copia a interface (src/) sem `vendor/monaco`, para o build leve (sem a feature `code`).
fn copiar_sem_monaco(de: &Path, para: &Path) -> io::Result<()> {
    fs::create_dir_all(para)?;
    for item in fs::read_dir(de)? {
        let item = item?;
        let (origem, destino) = (item.path(), para.join(item.file_name()));
        if item.file_type()?.is_dir() {
            if !origem.ends_with("vendor/monaco") {
                copiar_sem_monaco(&origem, &destino)?;
            }
        } else {
            fs::copy(&origem, &destino)?;
        }
    }
    Ok(())
}

fn main() {
    // A interface (src/) é embutida no binário em tempo de compilação. Sem isto, mudar só JS/CSS não recompila e o
    // autoteste (tools/selftest.sh) roda com a interface antiga. Em diretórios o cargo verifica todos os arquivos.
    println!("cargo:rerun-if-changed=../src");
    // Build leve: o Tauri embute uma cópia da interface sem o Monaco. O TAURI_CONFIG é lido por este build.rs e também
    // pelo generate_context!, por isso vai para os dois. Se alguém já passou um TAURI_CONFIG, ele tem prioridade.
    if env::var_os("CARGO_FEATURE_CODE").is_none() && env::var_os("TAURI_CONFIG").is_none() {
        let ui = Path::new(&env::var("OUT_DIR").expect("OUT_DIR")).join("interface-leve");
        let _ = fs::remove_dir_all(&ui);
        copiar_sem_monaco(Path::new("../src"), &ui).expect("copiar a interface sem o Monaco");
        let config = format!("{{\"build\":{{\"frontendDist\":{:?}}}}}", ui.to_string_lossy());
        println!("cargo:rustc-env=TAURI_CONFIG={config}");
        env::set_var("TAURI_CONFIG", &config);
    }
    tauri_build::build()
}
