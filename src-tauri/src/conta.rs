//! Conta do usuário (perfil local) e senha da tela de bloqueio.
//! O perfil (nome, e-mail, telefone) não é segredo e fica no SQLite da conta; a senha fica só como hash Argon2id (formato
//! PHC). Cada conta do computador (ver `contas.rs`) tem o próprio banco; a tela de bloqueio confere a senha de qualquer
//! uma delas abrindo o banco daquela conta. PINs numéricos antigos continuam valendo até serem trocados.
//! Limite honesto: a tela de bloqueio controla o acesso à interface; quem protege os dados em disco é o Cofre e o FileVault.
use argon2::password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::{Algorithm, Argon2, Params, Version};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS account(id INTEGER PRIMARY KEY CHECK(id = 1), name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '', pin_hash TEXT, lock_min INTEGER NOT NULL DEFAULT 10, fails INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO account(id) VALUES(1);
";

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Account {
    pub name: String,
    pub email: String,
    pub phone: String,
    pub has_pin: bool,
    /// Minutos parado até bloquear; 0 = só bloqueia ao abrir o app ou pelo menu.
    pub lock_min: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountPatch {
    pub name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub lock_min: Option<u32>,
}

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

// ------------------------------------------------------------------ validação (pura)

pub(crate) fn clean_name(s: &str) -> Result<String, String> {
    let t: String = s.trim().chars().filter(|c| !c.is_control()).collect();
    if t.chars().count() > 80 {
        return Err("Nome com mais de 80 caracteres.".into());
    }
    Ok(t)
}

pub(crate) fn clean_email(s: &str) -> Result<String, String> {
    let t = s.trim().to_lowercase();
    if t.is_empty() {
        return Ok(t);
    }
    let ok = t.len() <= 254
        && !t.chars().any(|c| c.is_whitespace() || c.is_control() || "<>(),;:\"[]\\".contains(c))
        && t.split_once('@').is_some_and(|(u, d)| !u.is_empty() && d.contains('.') && !d.starts_with('.') && !d.ends_with('.'));
    if ok { Ok(t) } else { Err("E-mail inválido.".into()) }
}

/// Telefone em formato internacional (E.164): "+55 (11) 98765-4321" → "+5511987654321".
/// Sem "+", assume Brasil (+55) quando tem 10 ou 11 dígitos.
pub(crate) fn clean_phone(s: &str) -> Result<String, String> {
    let t = s.trim();
    if t.is_empty() {
        return Ok(String::new());
    }
    if t.chars().any(|c| !(c.is_ascii_digit() || " +-().".contains(c))) {
        return Err("Telefone com caracteres inválidos.".into());
    }
    let digits: String = t.chars().filter(|c| c.is_ascii_digit()).collect();
    let full = if t.starts_with('+') {
        digits
    } else if digits.len() == 10 || digits.len() == 11 {
        format!("55{digits}")
    } else {
        digits
    };
    if !(8..=15).contains(&full.len()) || full.starts_with('0') {
        return Err("Telefone inválido: use o formato +55 11 98765-4321.".into());
    }
    Ok(format!("+{full}"))
}

/// Senha nova: de 6 a 128 caracteres, sem caracteres de controle. (PINs antigos de 4 a 8 números seguem conferindo.)
pub(crate) fn valid_pin(pin: &str) -> Result<(), String> {
    let n = pin.chars().count();
    if (6..=128).contains(&n) && !pin.chars().any(char::is_control) {
        Ok(())
    } else {
        Err("A senha precisa ter de 6 a 128 caracteres.".into())
    }
}

/// Espera depois de errar: as 4 primeiras tentativas são livres; depois 30 s, 1 min, 2 min… até 1 h.
pub(crate) fn backoff_secs(fails: u32) -> i64 {
    if fails < 5 {
        0
    } else {
        (30i64 << (fails - 5).min(7)).min(3600)
    }
}

fn argon() -> Result<Argon2<'static>, String> {
    // custo menor que o do Cofre: o PIN é verificado a cada desbloqueio; a força vem do limite de tentativas
    let p = Params::new(19 * 1024, 2, 1, None).map_err(|e| e.to_string())?;
    Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, p))
}

pub(crate) fn hash_pin(pin: &str) -> Result<String, String> {
    valid_pin(pin)?;
    let salt = SaltString::generate(&mut OsRng);
    Ok(argon()?.hash_password(pin.as_bytes(), &salt).map_err(|e| e.to_string())?.to_string())
}

pub(crate) fn check_pin(pin: &str, hash: &str) -> bool {
    match (PasswordHash::new(hash), argon()) {
        (Ok(h), Ok(a)) => a.verify_password(pin.as_bytes(), &h).is_ok(),
        _ => false,
    }
}

// ------------------------------------------------------------------ banco

/// Roda `f` no banco da conta `id`: o da conta ativa pelo `db::with`; o de outra conta, aberto só para isto.
fn com_banco<T>(app: &AppHandle, id: &str, f: impl FnOnce(&rusqlite::Connection) -> rusqlite::Result<T>) -> Result<T, String> {
    if id == crate::contas::id_ativa() {
        return crate::db::with(app, f);
    }
    let p = crate::contas::dados_de(app, id)?.join("excalibur.db");
    if !p.exists() {
        return Err("Conta não encontrada.".into());
    }
    let c = rusqlite::Connection::open(p).map_err(|e| e.to_string())?;
    c.execute_batch(SCHEMA).map_err(|e| e.to_string())?;
    f(&c).map_err(|e| e.to_string())
}

fn read_de(app: &AppHandle, id: &str) -> Result<(Account, Option<String>, u32, i64), String> {
    com_banco(app, id, |c| {
        c.query_row("SELECT name, email, phone, pin_hash, lock_min, fails, locked_until FROM account WHERE id = 1", [], |r| {
            let hash: Option<String> = r.get(3)?;
            Ok((
                Account { name: r.get(0)?, email: r.get(1)?, phone: r.get(2)?, has_pin: hash.is_some(), lock_min: r.get::<_, i64>(4)?.clamp(0, 240) as u32 },
                hash,
                r.get::<_, i64>(5)?.max(0) as u32,
                r.get(6)?,
            ))
        })
        .optional()
    })?
    .ok_or_else(|| "Conta indisponível.".to_string())
}

fn read(app: &AppHandle) -> Result<(Account, Option<String>, u32, i64), String> {
    read_de(app, crate::contas::id_ativa())
}

pub fn tem_senha(app: &AppHandle, id: &str) -> bool {
    read_de(app, id).map(|r| r.0.has_pin).unwrap_or(false)
}
pub fn nome_de(app: &AppHandle, id: &str) -> Option<String> {
    read_de(app, id).ok().map(|r| r.0.name)
}
pub fn renomear(app: &AppHandle, id: &str, nome: &str) -> Result<(), String> {
    com_banco(app, id, |c| c.execute("UPDATE account SET name = ?1 WHERE id = 1", params![nome]).map(|_| ()))
}
/// Banco de uma conta nova: só a tabela da conta, com nome e senha (o resto do esquema nasce no primeiro uso).
pub fn preparar(dados: &std::path::Path, nome: &str, hash: &str) -> Result<(), String> {
    std::fs::create_dir_all(dados).map_err(|e| e.to_string())?;
    let c = rusqlite::Connection::open(dados.join("excalibur.db")).map_err(|e| e.to_string())?;
    c.execute_batch(SCHEMA).map_err(|e| e.to_string())?;
    c.execute("UPDATE account SET name = ?1, pin_hash = ?2 WHERE id = 1", params![nome, hash]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn account_get(app: AppHandle) -> Result<Account, String> {
    Ok(read(&app)?.0)
}

#[tauri::command]
pub fn account_set(app: AppHandle, patch: AccountPatch) -> Result<Account, String> {
    let (cur, ..) = read(&app)?;
    let name = patch.name.as_deref().map(clean_name).transpose()?.unwrap_or(cur.name);
    let email = patch.email.as_deref().map(clean_email).transpose()?.unwrap_or(cur.email);
    let phone = patch.phone.as_deref().map(clean_phone).transpose()?.unwrap_or(cur.phone);
    let lock_min = patch.lock_min.unwrap_or(cur.lock_min);
    if lock_min > 240 {
        return Err("Bloqueio automático: até 240 minutos.".into());
    }
    crate::db::with(&app, |c| {
        c.execute("UPDATE account SET name = ?1, email = ?2, phone = ?3, lock_min = ?4 WHERE id = 1", params![name, email, phone, lock_min as i64])
    })?;
    // o nome também aparece na tela de bloqueio de todas as contas
    if let Ok(base) = crate::contas::dados_de(&app, crate::contas::PRINCIPAL) {
        let mut reg = crate::contas::ler(&base);
        if let Some(c) = reg.contas.iter_mut().find(|c| c.id == crate::contas::id_ativa()) {
            if c.nome != name {
                c.nome = name.clone();
                let _ = crate::contas::gravar(&base, &reg);
            }
        }
    }
    account_get(app)
}

/// Confere a senha da conta `id` respeitando o limite de tentativas; conta acertos e erros no banco dela.
/// Conta sem senha: confere sempre. Chamar só de threads de bloqueio (Argon2).
pub fn conferir(app: &AppHandle, id: &str, pin: &str) -> Result<bool, String> {
    let (_, hash, fails, until) = read_de(app, id)?;
    let Some(hash) = hash else { return Ok(true) };
    let wait = until - now();
    if wait > 0 {
        return Err(format!("Muitas tentativas. Tente de novo em {}.", if wait >= 60 { format!("{} min", (wait + 59) / 60) } else { format!("{wait} s") }));
    }
    let ok = check_pin(pin, &hash); // chamado só de threads de bloqueio (spawn_blocking)
    let (f, u) = if ok { (0, 0) } else { (fails + 1, now() + backoff_secs(fails + 1)) };
    com_banco(app, id, |c| c.execute("UPDATE account SET fails = ?1, locked_until = ?2 WHERE id = 1", params![f as i64, u]))?;
    Ok(ok)
}

fn verify_counted(app: &AppHandle, pin: &str) -> Result<bool, String> {
    conferir(app, crate::contas::id_ativa(), pin)
}

#[tauri::command]
pub async fn pin_verify(app: AppHandle, pin: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || verify_counted(&app, &pin)).await.map_err(|e| e.to_string())?
}

/// Define ou troca o PIN. Se já existe um, `current` precisa conferir.
#[tauri::command]
pub async fn pin_set(app: AppHandle, current: Option<String>, pin: String) -> Result<Account, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (acc, ..) = read(&app)?;
        if acc.has_pin && !verify_counted(&app, current.as_deref().unwrap_or(""))? {
            return Err("Senha atual incorreta.".into());
        }
        let h = hash_pin(&pin)?;
        crate::db::with(&app, |c| c.execute("UPDATE account SET pin_hash = ?1, fails = 0, locked_until = 0 WHERE id = 1", params![h]))?;
        account_get(app)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pin_clear(app: AppHandle, current: String) -> Result<Account, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base = crate::contas::dados_de(&app, crate::contas::PRINCIPAL)?;
        if crate::contas::ler(&base).contas.len() > 1 {
            return Err("Com mais de uma conta neste computador, toda conta precisa de senha.".into());
        }
        if !verify_counted(&app, &current)? {
            return Err("Senha incorreta.".into());
        }
        crate::db::with(&app, |c| c.execute("UPDATE account SET pin_hash = NULL, fails = 0, locked_until = 0 WHERE id = 1", []))?;
        account_get(app)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn telefone_vira_e164() {
        assert_eq!(clean_phone("+55 (11) 98765-4321").unwrap(), "+5511987654321");
        assert_eq!(clean_phone("(11) 98765-4321").unwrap(), "+5511987654321");
        assert_eq!(clean_phone("+1 415 555 2671").unwrap(), "+14155552671");
        assert_eq!(clean_phone("").unwrap(), "");
        assert!(clean_phone("abc").is_err());
        assert!(clean_phone("123").is_err());
    }

    #[test]
    fn email_e_nome() {
        assert_eq!(clean_email(" Felipe@Exemplo.com.br ").unwrap(), "felipe@exemplo.com.br");
        assert!(clean_email("sem-arroba").is_err());
        assert!(clean_email("a@b").is_err());
        assert!(clean_email("a b@c.com").is_err());
        assert_eq!(clean_name("  Ana\u{0007} ").unwrap(), "Ana");
        assert!(clean_name(&"x".repeat(81)).is_err());
    }

    #[test]
    fn pin_hash_e_limite_de_tentativas() {
        assert!(valid_pin("12345").is_err() && valid_pin("abc\u{7}def").is_err() && valid_pin(&"x".repeat(129)).is_err());
        assert!(valid_pin("céu azul").is_ok());
        let h = hash_pin("céu azul 7").unwrap();
        assert!(h.starts_with("$argon2id$"));
        assert!(check_pin("céu azul 7", &h));
        assert!(!check_pin("céu azul 8", &h));
        assert!(!check_pin("2468", "lixo"));
        assert_eq!((0..5).map(backoff_secs).collect::<Vec<_>>(), vec![0, 0, 0, 0, 0]);
        assert_eq!(backoff_secs(5), 30);
        assert_eq!(backoff_secs(6), 60);
        assert_eq!(backoff_secs(40), 3600);
    }
}
