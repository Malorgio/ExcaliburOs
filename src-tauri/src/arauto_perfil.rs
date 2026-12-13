//! Perfil no Arauto (decisão #257): a conta do Excalibur é o perfil. Nome, avatar e cor vêm de Ajustes › Conta; cargo e
//! status são opcionais; e-mail e telefone só saem daqui se a pessoa ligar a chave daquele servidor. Tudo viaja dentro
//! do evento `member`, que já é assinado por quem o escreve — versões antigas ignoram os campos novos.
//!
//! Limite honesto: o registro de eventos é copiado para todos os membros. Desligar o e-mail tira o contato do cartão,
//! mas quem já tinha recebido pode ter guardado (a tela diz isso).
use crate::arauto::{atuando, eu};
use crate::db::with;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::AppHandle;

pub const MAX_CARGO: usize = 60;
pub const MAX_STATUS: usize = 80;
pub const MAX_DESCRICAO: usize = 250;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// O que a equipe vê de um membro, além do nome. Vazio = não informado.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct Perfil {
    pub avatar: String,
    /// matiz (0–359) das iniciais
    pub color: u16,
    pub role: String,
    pub status: String,
    pub email: String,
    pub phone: String,
}

/// Uma linha sem caracteres de controle, até `max` caracteres.
pub fn linha(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string()
}

/// Lê o perfil de um evento `member` (meu ou de outro computador): o que não passa na validação some, sem recusar o resto.
pub fn de_evento(b: &Value) -> Perfil {
    let t = |k: &str| b.get(k).and_then(Value::as_str).unwrap_or("");
    let avatar = t("avatar");
    Perfil {
        avatar: if crate::contas::avatar_valido(avatar) { avatar.to_string() } else { String::new() },
        color: (b.get("color").and_then(Value::as_u64).unwrap_or(0) % 360) as u16,
        role: linha(t("role"), MAX_CARGO),
        status: linha(t("status"), MAX_STATUS),
        email: crate::conta::clean_email(t("email")).unwrap_or_default(),
        phone: crate::conta::clean_phone(t("phone")).unwrap_or_default(),
    }
}

/// Corpo do evento `member`: só os campos preenchidos.
pub fn corpo(nome: &str, pubkey: &str, p: &Perfil) -> Value {
    let mut b = json!({ "name": nome, "pubkey": pubkey });
    for (k, v) in [("avatar", &p.avatar), ("role", &p.role), ("status", &p.status), ("email", &p.email), ("phone", &p.phone)] {
        if !v.is_empty() {
            b[k] = json!(v);
        }
    }
    if p.color != 0 {
        b["color"] = json!(p.color);
    }
    b
}

pub fn guardar(c: &Connection, server: &str, membro: &str, p: &Perfil) -> Result<(), String> {
    let t = serde_json::to_string(p).map_err(es)?;
    c.execute("INSERT INTO ar_profiles(server, member, body) VALUES(?1, ?2, ?3) ON CONFLICT(server, member) DO UPDATE SET body=?3", params![server, membro, t]).map_err(es)?;
    Ok(())
}

pub fn ler(c: &Connection, server: &str, membro: &str) -> Perfil {
    c.query_row("SELECT body FROM ar_profiles WHERE server=?1 AND member=?2", params![server, membro], |r| r.get::<_, String>(0))
        .optional()
        .ok()
        .flatten()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

// ---------------------------------------------------------------- o meu perfil

/// O que vale para todos os servidores (nome, e-mail e telefone continuam na tabela `account`).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
struct Geral {
    avatar: String,
    color: u16,
    role: String,
    status: String,
}

/// O que eu liberei neste servidor. `seen`: já vi "É assim que a equipe vai ver você".
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
struct Escolha {
    email: bool,
    phone: bool,
    seen: bool,
}

fn ajuste<T: for<'a> Deserialize<'a> + Default>(c: &Connection, k: &str) -> T {
    c.query_row("SELECT value FROM ar_settings WHERE key=?1", [k], |r| r.get::<_, String>(0))
        .optional()
        .ok()
        .flatten()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn gravar_ajuste<T: Serialize>(c: &Connection, k: &str, v: &T) -> Result<(), String> {
    let t = serde_json::to_string(v).map_err(es)?;
    c.execute("INSERT OR REPLACE INTO ar_settings(key, value) VALUES(?1, ?2)", params![k, t]).map_err(es)?;
    Ok(())
}

fn k_escolha(server: &str) -> String {
    format!("perfil:{server}")
}

/// E-mail e telefone da Conta (mesmo banco).
fn contatos(c: &Connection) -> (String, String) {
    c.query_row("SELECT email, phone FROM account WHERE id=1", [], |r| Ok((r.get(0)?, r.get(1)?))).optional().ok().flatten().unwrap_or_default()
}

/// O meu perfil como este servidor deve vê-lo agora. Agindo por um membro do navegador, é o que ele escreveu na web.
pub fn meu(c: &Connection, server: &str) -> Result<Perfil, String> {
    let me = eu(c).map_err(es)?;
    if atuando() {
        return Ok(ler(c, server, &me));
    }
    let g: Geral = ajuste(c, "perfil");
    let e: Escolha = ajuste(c, &k_escolha(server));
    let (email, phone) = contatos(c);
    Ok(Perfil { avatar: g.avatar, color: g.color, role: g.role, status: g.status, email: if e.email { email } else { String::new() }, phone: if e.phone { phone } else { String::new() } })
}

/// Traz nome, avatar e cor da conta e refaz o meu cartão em cada servidor (a rede espalha depois, `garantir_membro`).
/// Devolve se algo mudou.
pub fn sincronizar(c: &Connection, nome: &str, avatar: &str, color: u16) -> Result<bool, String> {
    let nome_mudou = crate::arauto::meu_nome(c, nome).map_err(es)?;
    let mut g: Geral = ajuste(c, "perfil");
    if g.avatar != avatar || g.color != color {
        g.avatar = avatar.to_string();
        g.color = color;
        gravar_ajuste(c, "perfil", &g)?;
    }
    Ok(refazer(c)? || nome_mudou)
}

fn refazer(c: &Connection) -> Result<bool, String> {
    let mut mudou = false;
    let me = eu(c).map_err(es)?;
    let servs: Vec<String> = c.prepare("SELECT server FROM ar_members WHERE id=?1").map_err(es)?.query_map([&me], |r| r.get(0)).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    for s in servs {
        let p = meu(c, &s)?;
        if ler(c, &s, &me) != p {
            guardar(c, &s, &me, &p)?;
            mudou = true;
        }
    }
    Ok(mudou)
}

// ---------------------------------------------------------------- cara do servidor (ícone, cor, descrição)

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Cara {
    /// uma ou duas letras, ou um emoji; vazio = iniciais do nome
    pub icon: String,
    pub color: u16,
    pub description: String,
}

impl Default for Cara {
    fn default() -> Self {
        Cara { icon: String::new(), color: 180, description: String::new() }
    }
}

pub fn cara(c: &Connection, server: &str) -> Cara {
    c.query_row("SELECT icon, color, description FROM ar_server_info WHERE server=?1", [server], |r| Ok(Cara { icon: r.get(0)?, color: r.get(1)?, description: r.get(2)? }))
        .optional()
        .ok()
        .flatten()
        .unwrap_or_default()
}

/// Letras ou emoji do ícone: sem espaços nem controles. Um emoji composto (família, bandeira) pode ter até 8 pontos.
pub fn icone_ok(s: &str) -> String {
    let t: String = s.chars().filter(|c| !c.is_control() && !c.is_whitespace()).collect();
    let max = if t.chars().any(|c| c as u32 > 0x2000) { 8 } else { 2 };
    t.chars().take(max).collect()
}

/// Um campo do evento `server` (só quando ele veio: renomear numa versão antiga não apaga o ícone).
pub fn guardar_cara(c: &Connection, server: &str, campo: &str, b: &Value) -> Result<(), String> {
    c.execute("INSERT OR IGNORE INTO ar_server_info(server) VALUES(?1)", [server]).map_err(es)?;
    match campo {
        "icon" => c.execute("UPDATE ar_server_info SET icon=?2 WHERE server=?1", params![server, icone_ok(b["icon"].as_str().unwrap_or(""))]),
        "color" => c.execute("UPDATE ar_server_info SET color=?2 WHERE server=?1", params![server, (b["color"].as_u64().unwrap_or(180) % 360) as u16]),
        _ => c.execute("UPDATE ar_server_info SET description=?2 WHERE server=?1", params![server, linha(b["description"].as_str().unwrap_or(""), MAX_DESCRICAO)]),
    }
    .map_err(es)?;
    Ok(())
}

// ---------------------------------------------------------------- comandos

#[derive(Serialize)]
pub struct MeuPerfil {
    pub name: String,
    pub avatar: String,
    pub color: u16,
    pub role: String,
    pub status: String,
    pub email: String,
    pub phone: String,
    pub share_email: bool,
    pub share_phone: bool,
    /// já viu como a equipe o vê neste servidor
    pub seen: bool,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct MudancaPerfil {
    pub role: Option<String>,
    pub status: Option<String>,
    pub share_email: Option<bool>,
    pub share_phone: Option<bool>,
    pub seen: Option<bool>,
}

fn run<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    with(app, |c| Ok(f(c)))?
}

fn ler_meu(c: &Connection, server: &str, nome: String) -> MeuPerfil {
    let g: Geral = ajuste(c, "perfil");
    let e: Escolha = ajuste(c, &k_escolha(server));
    let (email, phone) = contatos(c);
    MeuPerfil { name: nome, avatar: g.avatar, color: g.color, role: g.role, status: g.status, email, phone, share_email: e.email, share_phone: e.phone, seen: e.seen }
}

pub fn mudar(c: &Connection, server: &str, m: &MudancaPerfil) -> Result<(), String> {
    crate::arauto::servidor_existe(c, server)?;
    let mut g: Geral = ajuste(c, "perfil");
    let mut e: Escolha = ajuste(c, &k_escolha(server));
    if let Some(r) = &m.role {
        g.role = linha(r, MAX_CARGO);
    }
    if let Some(s) = &m.status {
        g.status = linha(s, MAX_STATUS);
    }
    e.email = m.share_email.unwrap_or(e.email);
    e.phone = m.share_phone.unwrap_or(e.phone);
    e.seen = m.seen.unwrap_or(e.seen);
    gravar_ajuste(c, "perfil", &g)?;
    gravar_ajuste(c, &k_escolha(server), &e)?;
    refazer(c).map(|_| ())
}

/// O meu perfil neste servidor: o que a conta tem e o que eu liberei.
#[tauri::command]
pub fn ar_profile(app: AppHandle, server: String) -> Result<MeuPerfil, String> {
    crate::arauto::atualizar_conta(&app)?;
    let nome = crate::arauto::nome_da_conta(&app);
    run(&app, |c| Ok(ler_meu(c, &server, nome)))
}

#[tauri::command]
pub fn ar_profile_save(app: AppHandle, server: String, change: MudancaPerfil) -> Result<MeuPerfil, String> {
    run(&app, |c| mudar(c, &server, &change))?;
    crate::arauto_rede::perfil_mudou(&app)?;
    ar_profile(app, server)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::arauto::{criar_servidor, visao_servidor};

    fn banco() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        for s in [crate::arauto::SCHEMA, crate::conta::SCHEMA] {
            c.execute_batch(s).unwrap();
        }
        c.execute("UPDATE account SET email='ana@exemplo.com', phone='+5511987654321'", []).unwrap();
        c
    }

    #[test]
    fn contatos_so_saem_com_a_chave_ligada() {
        let c = banco();
        let (a, b) = (criar_servidor(&c, "A", "Ana").unwrap(), criar_servidor(&c, "B", "Ana").unwrap());
        sincronizar(&c, "Ana", "robo-3", 200).unwrap();
        let p = meu(&c, &a).unwrap();
        assert_eq!((p.avatar.as_str(), p.color, p.email.as_str(), p.phone.as_str()), ("robo-3", 200, "", ""));
        mudar(&c, &a, &MudancaPerfil { role: Some(" Design\n ".into()), share_email: Some(true), ..Default::default() }).unwrap();
        let p = meu(&c, &a).unwrap();
        assert_eq!((p.role.as_str(), p.email.as_str(), p.phone.as_str()), ("Design", "ana@exemplo.com", ""));
        assert_eq!(meu(&c, &b).unwrap().email, "", "a chave vale só naquele servidor");
        assert!(!corpo("Ana", "00", &meu(&c, &b).unwrap()).to_string().contains("exemplo.com"));
        mudar(&c, &a, &MudancaPerfil { share_email: Some(false), ..Default::default() }).unwrap();
        let eu = visao_servidor(&c, &a).unwrap().members.into_iter().find(|m| m.me).unwrap();
        assert_eq!((eu.perfil.email.as_str(), eu.perfil.role.as_str()), ("", "Design"));
    }

    #[test]
    fn evento_de_fora_e_validado() {
        let p = de_evento(&json!({ "avatar": "../../etc", "color": 999, "role": "x".repeat(200), "email": "não é e-mail", "phone": "abc", "status": "ok\u{7}" }));
        assert_eq!((p.avatar.as_str(), p.color, p.role.len(), p.email.as_str(), p.phone.as_str(), p.status.as_str()), ("", 279, 60, "", "", "ok"));
        assert_eq!(de_evento(&json!({ "name": "versão antiga" })), Perfil::default());
        let q = Perfil { avatar: "robo-1".into(), color: 10, email: "a@b.co".into(), ..Default::default() };
        assert_eq!(de_evento(&corpo("A", "00", &q)), q, "ida e volta");
    }

    #[test]
    fn icone_do_servidor() {
        assert_eq!(icone_ok(" ab c"), "ab");
        assert_eq!(icone_ok("🚀"), "🚀");
        assert_eq!(icone_ok(""), "");
    }
}
