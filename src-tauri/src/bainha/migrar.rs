//! Migração do Cofre antigo do Excalibur (`vault.rs`, removido) para o Cofre novo (`bainha`).
//!
//! Formato antigo `<dados>/Excalibur/.vault.enc`: `"EXV1"` + sal (16) + nonce (12) + JSON cifrado com
//! AES-256-GCM, chave = Argon2id(senha, sal; 64 MiB, t=3, p=1). O JSON tem `entries` (senhas do usuário)
//! e `secrets` (segredos nomeados dos outros apps). Só leitura: o arquivo antigo nunca é regravado,
//! e depois da migração é renomeado para `.vault.enc.migrado`.

use super::model::{self, Categoria, Dados, Item};
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use serde::Deserialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use zeroize::Zeroizing;

const MAGIC: &[u8; 4] = b"EXV1";

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct EntradaAntiga {
    pub title: String,
    pub username: String,
    pub password: String,
    pub url: String,
    pub notes: String,
    pub category: String,
    pub favorite: bool,
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct CofreAntigo {
    pub entries: Vec<EntradaAntiga>,
    pub secrets: HashMap<String, String>,
}

pub fn arquivo_antigo() -> PathBuf {
    dirs::data_dir().unwrap_or_else(std::env::temp_dir).join("Excalibur").join(".vault.enc")
}

/// Renomeia o arquivo antigo para `.vault.enc.migrado` (fica como cópia; o usuário apaga quando quiser).
pub fn marcar_migrado() -> Result<(), String> {
    let a = arquivo_antigo();
    std::fs::rename(&a, a.with_extension("enc.migrado")).map_err(|e| format!("Migrado, mas não foi possível renomear o arquivo antigo: {e}"))
}

/// Abre o Cofre antigo com a senha mestra dele.
pub fn abrir(path: &Path, senha: &str) -> Result<CofreAntigo, String> {
    let raw = std::fs::read(path).map_err(|_| "Não há Cofre antigo para migrar.".to_string())?;
    if raw.len() < 4 + 16 + 12 + 16 || &raw[..4] != MAGIC {
        return Err("Arquivo do Cofre antigo corrompido.".into());
    }
    let sal = &raw[4..20];
    let params = Params::new(64 * 1024, 3, 1, Some(32)).map_err(|e| e.to_string())?;
    let mut chave = Zeroizing::new([0u8; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params).hash_password_into(senha.as_bytes(), sal, &mut *chave).map_err(|e| e.to_string())?;
    let cifra = Aes256Gcm::new_from_slice(&*chave).map_err(|e| e.to_string())?;
    let claro = Zeroizing::new(cifra.decrypt(Nonce::from_slice(&raw[20..32]), &raw[32..]).map_err(|_| "Senha do Cofre antigo incorreta.".to_string())?);
    serde_json::from_slice(&claro).map_err(|e| format!("Conteúdo do Cofre antigo ilegível: {e}"))
}

/// Junta o Cofre antigo aos dados do Cofre novo. Devolve (itens criados, segredos trazidos).
/// Segredos que já existem no Cofre não são sobrescritos.
pub fn aplicar(d: &mut Dados, antigo: CofreAntigo, cofre: &str, novo_id: impl Fn() -> String, agora: u64) -> (usize, usize) {
    let mut itens = 0;
    for e in antigo.entries {
        let mut campos = model::modelo(Categoria::Login);
        for c in &mut campos {
            match c.id.as_str() {
                "usuario" => c.valor = e.username.clone(),
                "senha" => c.valor = e.password.clone(),
                _ => {}
            }
        }
        let titulo = if e.title.trim().is_empty() { "Sem título (Cofre antigo)".to_string() } else { e.title.clone() };
        let item = Item {
            cofre: cofre.to_string(),
            categoria: Categoria::Login,
            titulo,
            campos,
            urls: vec![e.url.clone()],
            notas: e.notes.clone(),
            tags: if e.category.trim().is_empty() { vec![] } else { vec![e.category.clone()] },
            favorito: e.favorite,
            ..Default::default()
        };
        if let Ok(novo) = model::aplicar_edicao(None, item, &novo_id(), agora) {
            d.itens.push(novo);
            itens += 1;
        }
    }
    let mut segredos = 0;
    for (k, v) in antigo.secrets {
        if v.is_empty() || d.segredos.contains_key(&k) {
            continue;
        }
        d.segredos.insert(k, v);
        segredos += 1;
    }
    (itens, segredos)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::{rngs::OsRng, RngCore};

    /// Grava um arquivo no formato exato do `vault.rs` removido.
    fn gravar_antigo(path: &Path, senha: &str, json: &str) {
        let mut sal = [0u8; 16];
        OsRng.fill_bytes(&mut sal);
        let params = Params::new(64 * 1024, 3, 1, Some(32)).unwrap();
        let mut k = [0u8; 32];
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params).hash_password_into(senha.as_bytes(), &sal, &mut k).unwrap();
        let nonce = [7u8; 12];
        let ct = Aes256Gcm::new_from_slice(&k).unwrap().encrypt(Nonce::from_slice(&nonce), json.as_bytes()).unwrap();
        let mut out = MAGIC.to_vec();
        out.extend_from_slice(&sal);
        out.extend_from_slice(&nonce);
        out.extend_from_slice(&ct);
        std::fs::write(path, out).unwrap();
    }

    #[test]
    fn migra_entradas_e_segredos_sem_sobrescrever() {
        let dir = std::env::temp_dir().join(format!("bainha-migrar-{}-{}", std::process::id(), OsRng.next_u32()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join(".vault.enc");
        let json = r#"{"entries":[{"id":"a","title":"Banco","username":"u","password":"S3gredo!","url":"https://banco.example","notes":"n","category":"finanças","favorite":true},{"id":"b","title":"","username":"","password":"x","url":"","notes":""}],"secrets":{"nostr_nsec":"nsec1abc","mail_a@b.c":"app","ai_api_key":"novo","vazio":""}}"#;
        gravar_antigo(&f, "senha-antiga-123", json);

        assert!(abrir(&f, "errada-errada").err().unwrap_or_default().contains("incorreta"));
        let antigo = abrir(&f, "senha-antiga-123").unwrap();

        let mut d = model::dados_iniciais("c1", 0);
        d.segredos.insert("ai_api_key".into(), "ja-existia".into());
        let n = std::cell::Cell::new(0);
        let (itens, segredos) = aplicar(&mut d, antigo, "c1", || { n.set(n.get() + 1); format!("i{}", n.get()) }, 100);

        assert_eq!((itens, segredos), (2, 2));
        let banco = d.itens.iter().find(|i| i.titulo == "Banco").unwrap();
        assert_eq!(banco.senha(), Some("S3gredo!"));
        assert_eq!(banco.campo("usuario").map(|c| c.valor.as_str()), Some("u"));
        assert_eq!(banco.urls, vec!["https://banco.example".to_string()]);
        assert!(banco.favorito && banco.cofre == "c1");
        assert!(d.itens.iter().any(|i| i.titulo.starts_with("Sem título")));
        assert_eq!(d.segredos.get("nostr_nsec").map(String::as_str), Some("nsec1abc"));
        assert_eq!(d.segredos.get("ai_api_key").map(String::as_str), Some("ja-existia"));
        assert!(!d.segredos.contains_key("vazio"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn arquivo_corrompido_e_recusado() {
        let dir = std::env::temp_dir().join(format!("bainha-migrar-c-{}-{}", std::process::id(), OsRng.next_u32()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join(".vault.enc");
        std::fs::write(&f, b"EXV1curto").unwrap();
        assert!(abrir(&f, "qualquer").err().unwrap_or_default().contains("corrompido"));
        assert!(abrir(&dir.join("nao-existe"), "x").is_err());
        let _ = std::fs::remove_dir_all(dir);
    }
}
