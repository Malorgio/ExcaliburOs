//! Validação de caminhos vindos da interface (exportar CSV, salvar backup).
//! Mesma política do `files::scoped()` do Excalibur: só dentro da pasta do usuário, sem symlink escapando,
//! nunca em `.ssh`, `.gnupg`, Keychains nem na pasta de dados da própria Bainha.

use std::path::{Component, Path, PathBuf};

const PROIBIDAS: &[&str] = &[".ssh", ".gnupg", "Keychains"];

pub fn saida(pedido: &str, home: &Path, dados_app: &Path) -> Result<PathBuf, String> {
    let p = Path::new(pedido);
    if !p.is_absolute() {
        return Err("Caminho inválido.".into());
    }
    if p.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("Caminho inválido.".into());
    }
    let nome = p.file_name().ok_or("Escolha um nome de arquivo.")?;
    let pai = p.parent().ok_or("Caminho inválido.")?;
    let pai = pai.canonicalize().map_err(|_| "A pasta escolhida não existe.".to_string())?;
    let home = home.canonicalize().unwrap_or_else(|_| home.to_path_buf());
    if !pai.starts_with(&home) {
        return Err("Salve dentro da sua pasta de usuário.".into());
    }
    if let Ok(d) = dados_app.canonicalize() {
        if pai.starts_with(&d) {
            return Err("Não é permitido salvar na pasta de dados da Bainha.".into());
        }
    }
    if pai.components().any(|c| PROIBIDAS.iter().any(|x| c.as_os_str() == *x)) {
        return Err("Essa pasta é protegida.".into());
    }
    let final_ = pai.join(nome);
    if let Ok(m) = std::fs::symlink_metadata(&final_) {
        if m.file_type().is_symlink() {
            return Err("O destino é um atalho (symlink); escolha outro nome.".into());
        }
    }
    Ok(final_)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn politica() {
        let base = std::env::temp_dir().join(format!("bainha-caminho-{}", std::process::id()));
        let home = base.join("home");
        let app = home.join("dados/Bainha");
        std::fs::create_dir_all(&app).unwrap();
        std::fs::create_dir_all(home.join(".ssh")).unwrap();
        std::fs::create_dir_all(home.join("Documentos")).unwrap();
        let s = |p: PathBuf| p.to_string_lossy().into_owned();
        assert!(saida(&s(home.join("Documentos/export.csv")), &home, &app).is_ok());
        assert!(saida("relativo.csv", &home, &app).is_err());
        assert!(saida(&s(home.join("Documentos/../.ssh/x")), &home, &app).is_err());
        assert!(saida(&s(home.join(".ssh/x.csv")), &home, &app).is_err());
        assert!(saida(&s(app.join("x.csv")), &home, &app).is_err());
        assert!(saida(&s(base.join("fora.csv")), &home, &app).is_err());
        assert!(saida(&s(home.join("naoexiste/x.csv")), &home, &app).is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(base.join("fora.csv"), home.join("Documentos/link.csv")).unwrap();
            assert!(saida(&s(home.join("Documentos/link.csv")), &home, &app).is_err());
        }
        std::fs::remove_dir_all(&base).ok();
    }
}
