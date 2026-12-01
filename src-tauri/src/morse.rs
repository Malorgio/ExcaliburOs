//! Morse: agenda de contatos (nome, telefone, e-mail, npub) e atalhos para os mensageiros do usuário.
//! WhatsApp, Telegram, Signal, Mensagens, telefone e FaceTime abrem pelos links públicos oficiais; a conversa
//! acontece nesses apps — o Excalibur não lê nem guarda essas mensagens. O canal cifrado próprio continua o Nostr (npub).
use crate::db::with;
use crate::state::now_secs;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS morse_people(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', npub TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS morse_people_npub ON morse_people(npub);
";

/// Contatos antigos (só npub) entram na agenda nova uma única vez.
pub fn migrate(c: &Connection) -> rusqlite::Result<()> {
    c.execute_batch(
        "INSERT INTO morse_people(name, npub, ts)
           SELECT name, npub, ts FROM contacts WHERE npub NOT IN (SELECT npub FROM morse_people WHERE npub <> '');",
    )
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Person {
    #[serde(default)]
    pub id: i64,
    pub name: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub npub: String,
    #[serde(default)]
    pub notes: String,
}

pub(crate) fn clean(p: &Person) -> Result<Person, String> {
    let name: String = p.name.trim().chars().filter(|c| !c.is_control()).collect();
    if name.is_empty() || name.chars().count() > 80 {
        return Err("Informe um nome de até 80 caracteres.".into());
    }
    let phone = crate::conta::clean_phone(&p.phone)?;
    let email = crate::conta::clean_email(&p.email)?;
    let npub = p.npub.trim().to_string();
    if !npub.is_empty() && !crate::db::valid_npub(&npub) {
        return Err("Chave pública inválida: use um endereço npub1… completo.".into());
    }
    if phone.is_empty() && email.is_empty() && npub.is_empty() {
        return Err("Informe ao menos um telefone, e-mail ou npub.".into());
    }
    if p.notes.len() > 4000 {
        return Err("Observações longas demais.".into());
    }
    Ok(Person { id: p.id, name, phone, email, npub, notes: p.notes.clone() })
}

pub fn list(c: &Connection) -> rusqlite::Result<Vec<Person>> {
    let mut st = c.prepare("SELECT id, name, phone, email, npub, notes FROM morse_people ORDER BY name COLLATE NOCASE")?;
    let rows = st.query_map([], |r| Ok(Person { id: r.get(0)?, name: r.get(1)?, phone: r.get(2)?, email: r.get(3)?, npub: r.get(4)?, notes: r.get(5)? }))?;
    rows.collect()
}

pub fn save(c: &Connection, p: &Person) -> Result<i64, String> {
    let p = clean(p)?;
    let dup: Option<i64> = if p.npub.is_empty() {
        None
    } else {
        c.query_row("SELECT id FROM morse_people WHERE npub = ?1 AND id <> ?2", params![p.npub, p.id], |r| r.get(0)).optional().map_err(|e| e.to_string())?
    };
    if dup.is_some() {
        return Err("Já existe um contato com essa npub.".into());
    }
    if p.id > 0 {
        let n = c
            .execute("UPDATE morse_people SET name=?2, phone=?3, email=?4, npub=?5, notes=?6 WHERE id=?1", params![p.id, p.name, p.phone, p.email, p.npub, p.notes])
            .map_err(|e| e.to_string())?;
        if n == 0 {
            return Err("Contato não encontrado.".into());
        }
        Ok(p.id)
    } else {
        c.execute(
            "INSERT INTO morse_people(name, phone, email, npub, notes, ts) VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
            params![p.name, p.phone, p.email, p.npub, p.notes, now_secs() as i64],
        )
        .map_err(|e| e.to_string())?;
        Ok(c.last_insert_rowid())
    }
}

/// Links oficiais para abrir a conversa no app do usuário. O primeiro abre o app instalado; o segundo, se houver,
/// é o endereço web do próprio serviço (usado só quando o app não está instalado).
pub(crate) fn links(app: &str, phone: &str) -> Result<(String, Option<String>), String> {
    let e164 = crate::conta::clean_phone(phone)?;
    if e164.is_empty() {
        return Err("Este contato não tem telefone.".into());
    }
    let digits = &e164[1..];
    Ok(match app {
        "whatsapp" => (format!("whatsapp://send?phone={digits}"), Some(format!("https://wa.me/{digits}"))),
        "telegram" => (format!("tg://resolve?phone={digits}"), Some(format!("https://t.me/{e164}"))),
        "signal" => (format!("sgnl://signal.me/#p/{e164}"), Some(format!("https://signal.me/#p/{e164}"))),
        "sms" => (format!("sms:{e164}"), None),
        "tel" => (format!("tel:{e164}"), None),
        "facetime" => (format!("facetime:{e164}"), None),
        _ => return Err("Aplicativo desconhecido.".into()),
    })
}

#[tauri::command]
pub fn people_list(app: AppHandle) -> Result<Vec<Person>, String> {
    with(&app, list)
}

#[tauri::command]
pub fn person_save(app: AppHandle, person: Person) -> Result<i64, String> {
    let mut out = Err(String::new());
    with(&app, |c| {
        out = save(c, &person);
        Ok(())
    })?;
    out
}

#[tauri::command]
pub fn person_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM morse_people WHERE id=?1", [id]).map(|_| ()))
}

/// Abre a conversa no app escolhido. Devolve qual link foi usado ("app" ou "web").
#[tauri::command]
pub fn morse_open(app: AppHandle, service: String, phone: String) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    let (native, web) = links(&service, &phone)?;
    match app.opener().open_url(&native, None::<&str>) {
        Ok(()) => Ok("app".into()),
        Err(e) => match web {
            Some(w) => app.opener().open_url(&w, None::<&str>).map(|_| "web".into()).map_err(|e| e.to_string()),
            None => Err(format!("Não foi possível abrir: {e}")),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE TABLE contacts(npub TEXT PRIMARY KEY, name TEXT NOT NULL, ts INTEGER NOT NULL);").unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c
    }
    const NPUB: &str = "npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6";

    #[test]
    fn links_oficiais() {
        assert_eq!(links("whatsapp", "(11) 98765-4321").unwrap(), ("whatsapp://send?phone=5511987654321".into(), Some("https://wa.me/5511987654321".into())));
        assert_eq!(links("telegram", "+5511987654321").unwrap().0, "tg://resolve?phone=5511987654321");
        assert_eq!(links("signal", "+5511987654321").unwrap().1.unwrap(), "https://signal.me/#p/+5511987654321");
        assert_eq!(links("sms", "+5511987654321").unwrap(), ("sms:+5511987654321".into(), None));
        assert!(links("whatsapp", "").is_err());
        assert!(links("x", "+5511987654321").is_err());
        assert!(links("tel", "11; rm -rf").is_err());
    }

    #[test]
    fn agenda_valida_e_migra() {
        let c = conn();
        c.execute("INSERT INTO contacts VALUES(?1, 'Ana Nostr', 1)", [NPUB]).unwrap();
        migrate(&c).unwrap();
        migrate(&c).unwrap();
        assert_eq!(list(&c).unwrap().len(), 1, "migração uma vez só");
        assert!(save(&c, &Person { name: "Sem contato".into(), ..Default::default() }).is_err());
        assert!(save(&c, &Person { name: "Dup".into(), npub: NPUB.into(), ..Default::default() }).is_err());
        let id = save(&c, &Person { name: "Bruno".into(), phone: "(21) 99999-0000".into(), email: "B@EX.com".into(), ..Default::default() }).unwrap();
        let b = list(&c).unwrap().into_iter().find(|p| p.id == id).unwrap();
        assert_eq!((b.phone.as_str(), b.email.as_str()), ("+5521999990000", "b@ex.com"));
        save(&c, &Person { id, name: "Bruno Lima".into(), phone: b.phone.clone(), ..Default::default() }).unwrap();
        assert_eq!(list(&c).unwrap()[1].name, "Bruno Lima");
    }
}
