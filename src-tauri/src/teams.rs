//! Chamada (estilo Teams): equipes com canais, conversas em grupo e convites de chamada sobre o Morse (Nostr NIP-17).
//! Aqui ficam o armazenamento local (SQLite) e a leitura/escrita das marcas que o Excalibur põe nas mensagens:
//!   ["exc","conv",<id>]            conversa em grupo ou canal ("team:<equipe>:<canal>")
//!   ["exc","call",<url>,<modo>]    convite de chamada: "tavola:<id>" (chamada própria) ou link de Teams/Meet/Zoom
//!   ["exc","sig",<id>,<tipo>,<para>] sinalização WebRTC da Tavola (join|offer|answer|bye|decline; SDP no texto)
//!   ["exc","team",<id>,<nome>]     convite/atualização de equipe, com os canais em ["exc","chan",<id>,<nome>]
//! Convites de equipe nunca entram sozinhos: aparecem como pendentes e o usuário aceita ou recusa.
use crate::db::with;
use crate::state::now_secs;
use rand::{distributions::Alphanumeric, Rng};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS tm_teams(id TEXT PRIMARY KEY, name TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tm_members(team TEXT NOT NULL REFERENCES tm_teams(id) ON DELETE CASCADE, npub TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(team, npub));
CREATE TABLE IF NOT EXISTS tm_channels(id TEXT NOT NULL, team TEXT NOT NULL REFERENCES tm_teams(id) ON DELETE CASCADE, name TEXT NOT NULL, ts INTEGER NOT NULL,
  PRIMARY KEY(team, id));
CREATE TABLE IF NOT EXISTS tm_dismissed(team TEXT PRIMARY KEY);
";

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Meta {
    /// "" = conversa 1:1 comum do Morse
    pub conv: String,
    pub subject: String,
    pub call: Option<Call>,
    pub team: Option<TeamInvite>,
    #[serde(default)]
    pub sig: Option<Signal>,
}

/// Sinal de uma chamada da Tavola. `to` vazio = para todos da chamada.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Signal {
    pub call: String,
    pub kind: String,
    pub to: String,
}

const SIG_KINDS: &[&str] = &["join", "offer", "answer", "bye", "decline"];

/// Endereço de chamada aceito: "tavola:<id>" ou link de Teams/Meet/Zoom.
pub fn call_url_ok(url: &str) -> bool {
    url.strip_prefix("tavola:").map(valid_id).unwrap_or(false) || crate::meet::room_url(url).is_ok()
}

fn sig_ok(call: &str, kind: &str, to: &str) -> bool {
    valid_id(call) && SIG_KINDS.contains(&kind) && (to.is_empty() || crate::db::valid_npub(to))
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Call {
    pub url: String,
    pub mode: String,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct TeamInvite {
    pub id: String,
    pub name: String,
    pub channels: Vec<(String, String)>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Member {
    pub npub: String,
    pub name: String,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Channel {
    pub id: String,
    pub name: String,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Team {
    pub id: String,
    pub name: String,
    pub owner: String,
    pub members: Vec<Member>,
    pub channels: Vec<Channel>,
}

pub(crate) fn valid_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 40 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

pub(crate) fn clean_name(s: &str, what: &str) -> Result<String, String> {
    let t: String = s.trim().chars().filter(|c| !c.is_control()).collect();
    if t.is_empty() || t.chars().count() > 80 {
        return Err(format!("{what}: informe um nome de até 80 caracteres."));
    }
    Ok(t)
}

pub(crate) fn new_id() -> String {
    rand::thread_rng().sample_iter(&Alphanumeric).take(16).map(char::from).collect::<String>().to_lowercase()
}

/// Lê as marcas do Excalibur de uma mensagem (tags já como listas de texto). O que for inválido é ignorado.
pub fn parse_meta(tags: &[Vec<String>]) -> Meta {
    let mut m = Meta::default();
    let mut chans = Vec::new();
    for t in tags {
        let v: Vec<&str> = t.iter().map(String::as_str).collect();
        match v.as_slice() {
            ["subject", s, ..] => m.subject = s.chars().filter(|c| !c.is_control()).take(120).collect(),
            ["exc", "conv", c, ..] if c.len() <= 120 && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == ':') => m.conv = c.to_string(),
            ["exc", "sig", call, kind, to, ..] if sig_ok(call, kind, to) => m.sig = Some(Signal { call: call.to_string(), kind: kind.to_string(), to: to.to_string() }),
            ["exc", "call", url, mode, ..] if call_url_ok(url) && (*mode == "video" || *mode == "audio") => {
                m.call = Some(Call { url: url.to_string(), mode: mode.to_string() })
            }
            ["exc", "team", id, name, ..] if valid_id(id) => {
                if let Ok(n) = clean_name(name, "Equipe") {
                    m.team = Some(TeamInvite { id: id.to_string(), name: n, channels: vec![] })
                }
            }
            ["exc", "chan", id, name, ..] if valid_id(id) => {
                if let Ok(n) = clean_name(name, "Canal") {
                    chans.push((id.to_string(), n))
                }
            }
            _ => {}
        }
    }
    if let Some(t) = m.team.as_mut() {
        t.channels = chans;
    }
    m
}

/// Marcas para enviar (o inverso de `parse_meta`).
pub fn meta_tags(m: &Meta) -> Vec<Vec<String>> {
    let s = |a: &[&str]| a.iter().map(|x| x.to_string()).collect::<Vec<_>>();
    let mut out = Vec::new();
    if !m.subject.is_empty() {
        out.push(s(&["subject", &m.subject]));
    }
    if !m.conv.is_empty() {
        out.push(s(&["exc", "conv", &m.conv]));
    }
    if let Some(c) = &m.call {
        out.push(s(&["exc", "call", &c.url, &c.mode]));
    }
    if let Some(g) = &m.sig {
        out.push(s(&["exc", "sig", &g.call, &g.kind, &g.to]));
    }
    if let Some(t) = &m.team {
        out.push(s(&["exc", "team", &t.id, &t.name]));
        for (id, name) in &t.channels {
            out.push(s(&["exc", "chan", id, name]));
        }
    }
    out
}

/// Valida o que vem da interface antes de enviar.
pub fn check_meta(m: &Meta) -> Result<(), String> {
    if let Some(g) = &m.sig {
        if !sig_ok(&g.call, &g.kind, &g.to) {
            return Err("Sinal de chamada inválido.".into());
        }
    }
    if let Some(c) = &m.call {
        if !call_url_ok(&c.url) {
            return Err("Chamada inválida: use uma chamada da Tavola ou um link do Teams, Meet ou Zoom.".into());
        }
        if c.mode != "video" && c.mode != "audio" {
            return Err("Tipo de chamada inválido.".into());
        }
    }
    if let Some(t) = &m.team {
        if !valid_id(&t.id) {
            return Err("Equipe inválida.".into());
        }
    }
    let back = parse_meta(&meta_tags(m));
    if back.conv != m.conv || back.team.as_ref().map(|t| &t.id) != m.team.as_ref().map(|t| &t.id) {
        return Err("Conversa inválida.".into());
    }
    Ok(())
}

// ---------------------------------------------------------------- armazenamento

pub fn list(c: &Connection) -> rusqlite::Result<Vec<Team>> {
    let mut st = c.prepare("SELECT id, name, owner FROM tm_teams ORDER BY name COLLATE NOCASE")?;
    let teams: Vec<(String, String, String)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_, _>>()?;
    let mut out = Vec::new();
    for (id, name, owner) in teams {
        let mut m = c.prepare("SELECT npub, name FROM tm_members WHERE team=?1 ORDER BY name COLLATE NOCASE")?;
        let members = m.query_map([&id], |r| Ok(Member { npub: r.get(0)?, name: r.get(1)? }))?.collect::<Result<_, _>>()?;
        let mut ch = c.prepare("SELECT id, name FROM tm_channels WHERE team=?1 ORDER BY id = 'geral' DESC, ts, name")?;
        let channels = ch.query_map([&id], |r| Ok(Channel { id: r.get(0)?, name: r.get(1)? }))?.collect::<Result<_, _>>()?;
        out.push(Team { id, name, owner, members, channels });
    }
    Ok(out)
}

/// Cria a equipe com o canal "Geral" e os membros (você incluso).
pub fn create(c: &Connection, name: &str, me: &Member, members: &[Member]) -> Result<String, String> {
    let name = clean_name(name, "Equipe")?;
    // valida tudo antes de gravar: nada de equipe pela metade
    if let Some(bad) = std::iter::once(me).chain(members.iter()).find(|m| !crate::db::valid_npub(&m.npub)) {
        return Err(format!("npub inválida para {}.", bad.name));
    }
    let id = new_id();
    let e = |e: rusqlite::Error| e.to_string();
    c.execute("INSERT INTO tm_teams(id, name, owner, ts) VALUES(?1, ?2, ?3, ?4)", params![id, name, me.npub, now_secs() as i64]).map_err(e)?;
    c.execute("INSERT INTO tm_channels(id, team, name, ts) VALUES('geral', ?1, 'Geral', ?2)", params![id, now_secs() as i64]).map_err(e)?;
    for m in std::iter::once(me).chain(members.iter()) {
        c.execute("INSERT OR REPLACE INTO tm_members(team, npub, name) VALUES(?1, ?2, ?3)", params![id, m.npub, m.name.chars().take(80).collect::<String>()]).map_err(e)?;
    }
    Ok(id)
}

pub fn channel_create(c: &Connection, team: &str, name: &str) -> Result<String, String> {
    let name = clean_name(name, "Canal")?;
    let id = new_id();
    c.execute("INSERT INTO tm_channels(id, team, name, ts) VALUES(?1, ?2, ?3, ?4)", params![id, team, name, now_secs() as i64]).map_err(|e| e.to_string())?;
    Ok(id)
}

/// Aceita (ou atualiza) uma equipe recebida por convite. `from` = quem convidou; `members` = destinatários da mensagem.
pub fn accept(c: &Connection, inv: &TeamInvite, from: &str, members: &[Member]) -> Result<(), String> {
    let e = |e: rusqlite::Error| e.to_string();
    c.execute(
        "INSERT INTO tm_teams(id, name, owner, ts) VALUES(?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET name = excluded.name",
        params![inv.id, inv.name, from, now_secs() as i64],
    )
    .map_err(e)?;
    c.execute("INSERT OR IGNORE INTO tm_channels(id, team, name, ts) VALUES('geral', ?1, 'Geral', ?2)", params![inv.id, now_secs() as i64]).map_err(e)?;
    for (id, name) in &inv.channels {
        c.execute("INSERT INTO tm_channels(id, team, name, ts) VALUES(?1, ?2, ?3, ?4) ON CONFLICT(team, id) DO UPDATE SET name = excluded.name", params![id, inv.id, name, now_secs() as i64]).map_err(e)?;
    }
    for m in members {
        if crate::db::valid_npub(&m.npub) {
            c.execute("INSERT OR IGNORE INTO tm_members(team, npub, name) VALUES(?1, ?2, ?3)", params![inv.id, m.npub, m.name]).map_err(e)?;
        }
    }
    c.execute("DELETE FROM tm_dismissed WHERE team = ?1", [&inv.id]).map_err(e)?;
    Ok(())
}

// ---------------------------------------------------------------- comandos

#[tauri::command]
pub fn teams_list(app: AppHandle) -> Result<Vec<Team>, String> {
    with(&app, list)
}

#[tauri::command]
pub fn teams_dismissed(app: AppHandle) -> Result<Vec<String>, String> {
    with(&app, |c| c.prepare("SELECT team FROM tm_dismissed")?.query_map([], |r| r.get(0))?.collect())
}

#[tauri::command]
pub fn team_create(app: AppHandle, name: String, me: Member, members: Vec<Member>) -> Result<String, String> {
    let mut out = Err(String::new());
    with(&app, |c| {
        out = create(c, &name, &me, &members);
        Ok(())
    })?;
    out
}

#[tauri::command]
pub fn team_channel_create(app: AppHandle, team: String, name: String) -> Result<String, String> {
    let mut out = Err(String::new());
    with(&app, |c| {
        out = channel_create(c, &team, &name);
        Ok(())
    })?;
    out
}

#[tauri::command]
pub fn team_accept(app: AppHandle, invite: TeamInvite, from: String, members: Vec<Member>) -> Result<(), String> {
    if !valid_id(&invite.id) {
        return Err("Convite inválido.".into());
    }
    let mut out = Err(String::new());
    with(&app, |c| {
        out = accept(c, &invite, &from, &members);
        Ok(())
    })?;
    out
}

#[tauri::command]
pub fn team_dismiss(app: AppHandle, team: String) -> Result<(), String> {
    with(&app, |c| c.execute("INSERT OR IGNORE INTO tm_dismissed(team) VALUES(?1)", [team]).map(|_| ()))
}

#[tauri::command]
pub fn team_leave(app: AppHandle, team: String) -> Result<(), String> {
    with(&app, |c| {
        c.execute("DELETE FROM tm_teams WHERE id=?1", [&team])?;
        c.execute("INSERT OR IGNORE INTO tm_dismissed(team) VALUES(?1)", [&team]).map(|_| ())
    })
}

/// Cria uma chamada da Tavola (o modo é validado aqui e vai no convite).
#[tauri::command]
pub fn call_room(mode: String) -> Result<String, String> {
    if mode != "audio" && mode != "video" {
        return Err("Tipo de chamada inválido.".into());
    }
    // chamada própria da Tavola (WebRTC ponto a ponto); o id identifica a sala nos sinais
    Ok(format!("tavola:{}", new_id()))
}

#[cfg(test)]
mod tests {
    use super::*;
    const A: &str = "npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6";

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c
    }

    #[test]
    fn marcas_vao_e_voltam() {
        let m = Meta {
            conv: "team:abc123:geral".into(),
            subject: "Projeto".into(),
            call: Some(Call { url: "tavola:k3x9abc".into(), mode: "audio".into() }),
            team: Some(TeamInvite { id: "abc123".into(), name: "Projeto".into(), channels: vec![("geral".into(), "Geral".into()), ("k9".into(), "Design".into())] }),
            sig: Some(Signal { call: "k3x9abc".into(), kind: "offer".into(), to: A.into() }),
        };
        assert_eq!(parse_meta(&meta_tags(&m)), m);
        assert!(check_meta(&m).is_ok());
    }

    #[test]
    fn marcas_invalidas_sao_ignoradas() {
        let t = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let m = parse_meta(&[
            t(&["exc", "call", "https://evil.example/x", "video"]),
            t(&["exc", "call", "https://meet.google.com/abc-defg-hij", "screen"]),
            t(&["exc", "call", "tavola:../x", "video"]),
            t(&["exc", "sig", "abc", "hack", ""]),
            t(&["exc", "sig", "abc", "offer", "npub1ruim"]),
            t(&["exc", "team", "../x", "Ruim"]),
            t(&["exc", "conv", "a b"]),
        ]);
        assert_eq!(m, Meta::default());
        assert!(check_meta(&Meta { call: Some(Call { url: "javascript:alert(1)".into(), mode: "video".into() }), ..Default::default() }).is_err());
        assert!(parse_meta(&[t(&["exc", "call", "https://teams.microsoft.com/l/meetup-join/x", "video"])]).call.is_some(), "link do Teams aceito");
    }

    #[test]
    fn equipe_canais_convite() {
        let c = conn();
        let me = Member { npub: A.into(), name: "Eu".into() };
        assert!(create(&c, "X", &me, &[Member { npub: "npub1ruim".into(), name: "R".into() }]).is_err());
        let id = create(&c, "Lançamento", &me, &[]).unwrap();
        channel_create(&c, &id, "Design").unwrap();
        let t = &list(&c).unwrap()[0];
        assert_eq!(t.channels.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), ["Geral", "Design"]);
        assert_eq!(t.members.len(), 1);
        let inv = TeamInvite { id: "zz9".into(), name: "Outra".into(), channels: vec![("c1".into(), "Vendas".into())] };
        accept(&c, &inv, A, std::slice::from_ref(&me)).unwrap();
        accept(&c, &inv, A, &[me]).unwrap(); // idempotente
        let all = list(&c).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all.iter().find(|x| x.id == "zz9").unwrap().channels.len(), 2, "Geral + Vendas");
    }
}
