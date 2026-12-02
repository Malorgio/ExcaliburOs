fn main() {
    // A interface (src/) é embutida no binário em tempo de compilação. Sem isto, mudar só JS/CSS não recompila e o
    // autoteste (tools/selftest.sh) roda com a interface antiga. Em diretórios o cargo verifica todos os arquivos.
    println!("cargo:rerun-if-changed=../src");
    tauri_build::build()
}
