//! Importar e exportar CSV (RFC 4180).
//!
//! Importa exportações do 1Password (Title, Url, Username, Password, OTPAuth, Favorite, Archived, Tags, Notes),
//! Bitwarden (name, login_uri, login_username, login_password, login_totp, notes, favorite, folder),
//! Chrome/Edge/Brave (name, url, username, password, note) e Firefox (url, username, password).
//! O mapeamento é por nome de coluna, sem diferenciar maiúsculas.
//!
//! Exporta no formato de colunas do 1Password, para o caminho de volta também funcionar.

use super::model::{modelo, Campo, Categoria, Estado, Item, TipoCampo};

pub fn ler(texto: &str) -> Result<Vec<Vec<String>>, String> {
    let mut linhas = Vec::new();
    let mut linha: Vec<String> = Vec::new();
    let mut cel = String::new();
    let mut aspas = false;
    let mut cs = texto.trim_start_matches('\u{feff}').chars().peekable();
    while let Some(c) = cs.next() {
        if aspas {
            match c {
                '"' if cs.peek() == Some(&'"') => {
                    cs.next();
                    cel.push('"');
                }
                '"' => aspas = false,
                _ => cel.push(c),
            }
            continue;
        }
        match c {
            '"' if cel.is_empty() => aspas = true,
            ',' => linha.push(std::mem::take(&mut cel)),
            '\r' => {}
            '\n' => {
                linha.push(std::mem::take(&mut cel));
                if !(linha.len() == 1 && linha[0].is_empty()) {
                    linhas.push(std::mem::take(&mut linha));
                } else {
                    linha.clear();
                }
            }
            _ => cel.push(c),
        }
    }
    if aspas {
        return Err("CSV inválido: aspas sem fechar.".into());
    }
    if !cel.is_empty() || !linha.is_empty() {
        linha.push(cel);
        linhas.push(linha);
    }
    Ok(linhas)
}

fn esc(s: &str) -> String {
    if s.contains([',', '"', '\n', '\r']) || s.starts_with(' ') || s.ends_with(' ') {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

fn verdade(s: &str) -> bool {
    matches!(s.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes" | "sim" | "x")
}

#[derive(Debug, Default, PartialEq)]
pub struct Importacao {
    pub itens: Vec<Item>,
    pub ignoradas: usize,
}

/// Converte as linhas do CSV em itens (ainda sem id/cofre/datas — quem chama aplica `aplicar_edicao`).
pub fn importar(texto: &str) -> Result<Importacao, String> {
    let linhas = ler(texto)?;
    let (cab, corpo) = linhas.split_first().ok_or("O arquivo está vazio.")?;
    let cab: Vec<String> = cab.iter().map(|h| h.trim().to_ascii_lowercase()).collect();
    let col = |nomes: &[&str]| cab.iter().position(|h| nomes.contains(&h.as_str()));
    let c_titulo = col(&["title", "name", "título", "titulo", "nome"]);
    let c_url = col(&["url", "login_uri", "website", "site", "endereço"]);
    let c_user = col(&["username", "login_username", "user", "usuário", "usuario", "email", "login"]);
    let c_senha = col(&["password", "login_password", "senha"]);
    let c_otp = col(&["otpauth", "login_totp", "totp", "otp"]);
    let c_fav = col(&["favorite", "favorito"]);
    let c_arq = col(&["archived", "arquivado"]);
    let c_tags = col(&["tags", "folder", "pasta"]);
    let c_notas = col(&["notes", "note", "notas", "extra"]);
    if c_senha.is_none() && c_user.is_none() && c_notas.is_none() {
        return Err("Não reconheci as colunas. Esperado algo como Title, Url, Username, Password, Notes.".into());
    }
    let mut out = Importacao::default();
    for l in corpo {
        let v = |c: Option<usize>| c.and_then(|i| l.get(i)).map(|s| s.trim().to_string()).unwrap_or_default();
        // a senha não é aparada: espaço no começo/fim pode fazer parte dela
        let senha = c_senha.and_then(|i| l.get(i)).cloned().unwrap_or_default();
        let (usuario, url, notas, otp) = (v(c_user), v(c_url), v(c_notas), v(c_otp));
        let mut titulo = v(c_titulo);
        if usuario.is_empty() && senha.is_empty() && notas.is_empty() {
            out.ignoradas += 1;
            continue;
        }
        if titulo.is_empty() {
            titulo = url.split("://").nth(1).unwrap_or(&url).split('/').next().unwrap_or("").to_string();
        }
        if titulo.is_empty() {
            titulo = "Importado".into();
        }
        let nota = usuario.is_empty() && senha.is_empty();
        let categoria = if nota { Categoria::Nota } else { Categoria::Login };
        let mut campos: Vec<Campo> = modelo(categoria);
        if !nota {
            campos[0].valor = usuario;
            campos[1].valor = senha;
        }
        if !otp.is_empty() && super::totp::parse(&otp).is_ok() {
            campos.push(Campo { id: "otp".into(), rotulo: "senha de uso único".into(), tipo: TipoCampo::Totp, valor: otp, secao: String::new() });
        }
        out.itens.push(Item {
            categoria,
            titulo,
            campos,
            urls: if url.is_empty() { vec![] } else { vec![url] },
            notas,
            tags: v(c_tags).split([',', ';', '/']).map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect(),
            favorito: verdade(&v(c_fav)),
            estado: if verdade(&v(c_arq)) { Estado::Arquivado } else { Estado::Ativo },
            ..Default::default()
        });
    }
    Ok(out)
}

/// Exporta Logins, Senhas e Notas (os outros tipos não cabem nas colunas do 1Password e ficam de fora — a UI avisa).
/// Itens excluídos não são exportados.
pub fn exportar(itens: &[Item]) -> (String, usize) {
    let mut s = String::from("Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\n");
    let mut n = 0;
    for i in itens.iter().filter(|i| i.estado != Estado::Excluido && matches!(i.categoria, Categoria::Login | Categoria::Senha | Categoria::Nota)) {
        let v = |id: &str| i.campo(id).map(|c| c.valor.as_str()).unwrap_or("");
        let cols = [
            i.titulo.as_str(),
            i.urls.first().map(String::as_str).unwrap_or(""),
            v("usuario"),
            v("senha"),
            i.totp().unwrap_or(""),
            if i.favorito { "true" } else { "false" },
            if i.estado == Estado::Arquivado { "true" } else { "false" },
            &i.tags.join(","),
            i.notas.as_str(),
        ];
        s.push_str(&cols.iter().map(|c| esc(c)).collect::<Vec<_>>().join(","));
        s.push('\n');
        n += 1;
    }
    (s, n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc4180() {
        let l = ler("a,\"b,1\",\"c \"\"d\"\"\"\r\n\"multi\nlinha\",,x\n\n").unwrap();
        assert_eq!(l, vec![vec!["a", "b,1", "c \"d\""], vec!["multi\nlinha", "", "x"]]);
        assert!(ler("a,\"b").is_err());
        assert_eq!(ler("\u{feff}x,y").unwrap(), vec![vec!["x", "y"]]);
    }

    #[test]
    fn importa_1password_e_chrome() {
        let op = "Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\n\
                  Banco,https://banco.com,felipe,s3nh@,otpauth://totp/B:f?secret=JBSWY3DPEHPK3PXP,true,false,\"fin,casa\",obs\n\
                  Vazio,,,,,,,,\n\
                  Nota solta,,,,,,true,,texto da nota\n";
        let r = importar(op).unwrap();
        assert_eq!(r.ignoradas, 1);
        assert_eq!(r.itens.len(), 2);
        let b = &r.itens[0];
        assert_eq!((b.titulo.as_str(), b.senha(), b.favorito, b.tags.clone()), ("Banco", Some("s3nh@"), true, vec!["fin".to_string(), "casa".to_string()]));
        assert!(b.totp().is_some());
        assert_eq!((r.itens[1].categoria, r.itens[1].estado), (Categoria::Nota, Estado::Arquivado));

        let ch = importar("name,url,username,password,note\n,https://www.site.com.br/login,ana,pw,\n").unwrap();
        assert_eq!(ch.itens[0].titulo, "www.site.com.br");
        assert!(importar("a,b\n1,2\n").is_err());
    }

    #[test]
    fn ida_e_volta() {
        let r = importar("Title,Url,Username,Password,Notes\n\"Com, vírgula\",https://x.com,u,\"p\"\"q\",\"l1\nl2\"\n").unwrap();
        let (csv, n) = exportar(&r.itens);
        assert_eq!(n, 1);
        let de_novo = importar(&csv).unwrap();
        assert_eq!(de_novo.itens[0].titulo, "Com, vírgula");
        assert_eq!(de_novo.itens[0].senha(), Some("p\"q"));
        assert_eq!(de_novo.itens[0].notas, "l1\nl2");
    }
}
