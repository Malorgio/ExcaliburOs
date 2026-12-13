//! Arauto (decisão #152): conversas em equipe no estilo do Slack, 100% locais, no lugar do Morse (mesmo id `chat` e
//! mesmo ícone). Qualquer pessoa cria um servidor com um clique, sem administrador: quem cria é só o primeiro membro.
//!
//! Etapa 2 (este arquivo): o motor num computador só — servidores, #canais públicos e privados, mensagens diretas,
//! fios de resposta, reações, @menções, edição, apagar, não lidas e busca. Tudo no SQLite da conta.
//! O modelo já serve à Etapa 3 (rede local, cópia em cada membro): ids aleatórios de 128 bits em vez de autoincremento,
//! cada mensagem com o autor, menções guardadas como `<@id>` (o nome pode mudar), horário em milissegundos.
//!
//! Etapa 3 (decisão #153): toda mudança vira um evento assinado (`arauto_eventos.rs`) aplicado pelo mesmo caminho que
//! os eventos vindos dos outros membros; a rede local fica em `arauto_rede.rs`. Aqui continuam as validações e a leitura.
//!
//! Nada aqui fala com a rede. Não existe conector para WhatsApp, Telegram ou qualquer serviço de terceiros.
use crate::arauto_eventos as ev;
use crate::db::with;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS ar_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ar_servers(id TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ar_members(server TEXT NOT NULL REFERENCES ar_servers(id) ON DELETE CASCADE, id TEXT NOT NULL,
  name TEXT NOT NULL, joined INTEGER NOT NULL, PRIMARY KEY(server, id));
CREATE TABLE IF NOT EXISTS ar_channels(id TEXT PRIMARY KEY, server TEXT NOT NULL REFERENCES ar_servers(id) ON DELETE CASCADE,
  name TEXT NOT NULL, kind TEXT NOT NULL, topic TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0, last_read INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ar_channels_server ON ar_channels(server);
CREATE TABLE IF NOT EXISTS ar_channel_members(channel TEXT NOT NULL REFERENCES ar_channels(id) ON DELETE CASCADE,
  member TEXT NOT NULL, PRIMARY KEY(channel, member));
CREATE TABLE IF NOT EXISTS ar_messages(id TEXT PRIMARY KEY, channel TEXT NOT NULL REFERENCES ar_channels(id) ON DELETE CASCADE,
  author TEXT NOT NULL, parent TEXT, text TEXT NOT NULL, busca TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL,
  edited INTEGER, deleted INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ar_messages_channel ON ar_messages(channel, ts);
CREATE INDEX IF NOT EXISTS ar_messages_parent ON ar_messages(parent, ts);
CREATE TABLE IF NOT EXISTS ar_reactions(message TEXT NOT NULL REFERENCES ar_messages(id) ON DELETE CASCADE,
  member TEXT NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY(message, member, emoji));
CREATE TABLE IF NOT EXISTS ar_mentions(message TEXT NOT NULL REFERENCES ar_messages(id) ON DELETE CASCADE,
  member TEXT NOT NULL, PRIMARY KEY(message, member));
-- Etapa 3 (arauto_eventos.rs): registro de eventos assinados, chaves públicas dos membros e \"o último vence\"
CREATE TABLE IF NOT EXISTS ar_events(id TEXT PRIMARY KEY, server TEXT NOT NULL, author TEXT NOT NULL, scope TEXT NOT NULL DEFAULT '',
  seq INTEGER NOT NULL, ts INTEGER NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, channel TEXT, sig TEXT,
  applied INTEGER NOT NULL DEFAULT 1, UNIQUE(server, author, scope, seq));
CREATE INDEX IF NOT EXISTS ar_events_pend ON ar_events(server, applied);
CREATE TABLE IF NOT EXISTS ar_keys(server TEXT NOT NULL, member TEXT NOT NULL, pubkey TEXT NOT NULL, PRIMARY KEY(server, member));
CREATE TABLE IF NOT EXISTS ar_lww(obj TEXT NOT NULL, field TEXT NOT NULL, ts INTEGER NOT NULL, author TEXT NOT NULL, PRIMARY KEY(obj, field));
-- até onde cada pessoa do navegador leu (o `last_read` do canal é do dono deste computador)
CREATE TABLE IF NOT EXISTS ar_web_lido(member TEXT NOT NULL, channel TEXT NOT NULL REFERENCES ar_channels(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL, PRIMARY KEY(member, channel));
-- perfil dos membros (JSON) e cara do servidor (arauto_perfil.rs, decisão #257)
CREATE TABLE IF NOT EXISTS ar_profiles(server TEXT NOT NULL REFERENCES ar_servers(id) ON DELETE CASCADE, member TEXT NOT NULL,
  body TEXT NOT NULL, PRIMARY KEY(server, member));
CREATE TABLE IF NOT EXISTS ar_server_info(server TEXT PRIMARY KEY REFERENCES ar_servers(id) ON DELETE CASCADE,
  icon TEXT NOT NULL DEFAULT '', color INTEGER NOT NULL DEFAULT 180, description TEXT NOT NULL DEFAULT '');
";

pub const MAX_TEXTO: usize = 40_000;
const PAGINA: i64 = 60;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn run<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    with(app, |c| Ok(f(c)))?
}

pub fn agora_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Id aleatório de 128 bits em hexadecimal (o mesmo formato vale entre computadores na Etapa 3).
pub fn novo_id() -> String {
    let b: [u8; 16] = rand::random();
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub(crate) fn id_ok(s: &str) -> bool {
    s.len() == 32 && s.chars().all(|c| c.is_ascii_hexdigit())
}

// ---------------------------------------------------------------- validação

/// Nome de servidor: 1 a 60 caracteres, sem controle.
pub fn nome_servidor(s: &str) -> Result<String, String> {
    let n: String = s.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string();
    if n.is_empty() || n.chars().count() > 60 {
        return Err("Dê ao servidor um nome de até 60 caracteres.".into());
    }
    Ok(n)
}

/// Nome de canal como no Slack: minúsculas, sem espaços (viram hífen), letras, números, - e _; até 80.
pub fn nome_canal(s: &str) -> Result<String, String> {
    let mut out = String::new();
    for ch in s.trim().trim_start_matches('#').chars().flat_map(char::to_lowercase) {
        if ch.is_alphanumeric() || ch == '_' {
            out.push(ch);
        } else if (ch == '-' || ch.is_whitespace()) && !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    let out = out.trim_end_matches('-').to_string();
    if out.is_empty() || out.chars().count() > 80 {
        return Err("Use um nome de canal com letras ou números, até 80 caracteres.".into());
    }
    Ok(out)
}

/// Texto da mensagem: sem caracteres de controle (exceto quebra de linha e tabulação), não vazio, até 40 mil.
pub fn texto_ok(s: &str) -> Result<String, String> {
    let t: String = s.chars().filter(|c| !c.is_control() || *c == '\n' || *c == '\t').collect();
    let t = t.trim().to_string();
    if t.is_empty() {
        return Err("Escreva a mensagem.".into());
    }
    if t.chars().count() > MAX_TEXTO {
        return Err(format!("Mensagem longa demais (até {MAX_TEXTO} caracteres)."));
    }
    Ok(t)
}

pub fn emoji_ok(e: &str) -> Result<String, String> {
    let e = e.trim();
    if e.is_empty() || e.len() > 32 || e.chars().any(|c| c.is_control() || c.is_whitespace() || c.is_ascii_alphanumeric()) {
        return Err("Reação inválida.".into());
    }
    Ok(e.to_string())
}

/// Texto para a busca: minúsculo e sem acento (cobre o português e o espanhol sem crate de normalização).
pub fn normalizar(s: &str) -> String {
    s.chars()
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            x => x,
        })
        .collect()
}

/// Ids mencionados no texto (`<@id>`), sem repetir.
pub fn mencoes(texto: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut resto = texto;
    while let Some(i) = resto.find("<@") {
        let depois = &resto[i + 2..];
        match depois.find('>') {
            Some(j) if id_ok(&depois[..j]) => {
                let id = depois[..j].to_string();
                if !out.contains(&id) {
                    out.push(id);
                }
                resto = &depois[j + 1..];
            }
            _ => resto = depois,
        }
    }
    out
}

/// Troca `<@id>` pelo nome do membro (para a busca achar pelo nome).
pub(crate) fn texto_legivel(c: &Connection, server: &str, texto: &str) -> rusqlite::Result<String> {
    let mut t = texto.to_string();
    for id in mencoes(texto) {
        let nome: Option<String> = c.query_row("SELECT name FROM ar_members WHERE server=?1 AND id=?2", params![server, id], |r| r.get(0)).optional()?;
        if let Some(n) = nome {
            t = t.replace(&format!("<@{id}>"), &format!("@{n}"));
        }
    }
    Ok(t)
}

// ---------------------------------------------------------------- identidade

thread_local! {
    /// Membro em nome de quem esta thread age agora (Arauto pelo navegador, arauto_web.rs). Vazio = o dono deste Mac.
    static ATUANDO: std::cell::RefCell<Option<String>> = const { std::cell::RefCell::new(None) };
}

/// Roda `f` agindo como `membro` (todas as funções deste módulo usam `eu()`, então permissões, canais privados e
/// autoria valem para ele). A sobreposição vale só nesta thread e acaba ao sair, mesmo se `f` falhar.
pub fn como<T>(membro: &str, f: impl FnOnce() -> T) -> T {
    struct Volta(Option<String>);
    impl Drop for Volta {
        fn drop(&mut self) {
            let antes = self.0.take();
            ATUANDO.with(|a| *a.borrow_mut() = antes);
        }
    }
    let _volta = Volta(ATUANDO.with(|a| a.borrow_mut().replace(membro.to_string())));
    f()
}

/// Agindo em nome de outro membro (navegador)? Aí não se mexe no que é só do dono deste Mac (ex.: lido/não lido).
pub fn atuando() -> bool {
    ATUANDO.with(|a| a.borrow().is_some())
}

/// Meu id de membro nesta conta (criado no primeiro uso). Na Etapa 3 ele ganha a chave de assinatura (Ed25519).
/// Dentro de `como(membro, …)` é o membro do navegador.
pub fn eu(c: &Connection) -> rusqlite::Result<String> {
    if let Some(m) = ATUANDO.with(|a| a.borrow().clone()) {
        return Ok(m);
    }
    if let Some(v) = c.query_row("SELECT value FROM ar_settings WHERE key='me'", [], |r| r.get::<_, String>(0)).optional()? {
        return Ok(v);
    }
    let id = novo_id();
    c.execute("INSERT INTO ar_settings(key, value) VALUES('me', ?1)", [&id])?;
    Ok(id)
}

/// Mantém meu nome igual ao da Conta em todos os servidores.
pub fn meu_nome(c: &Connection, nome: &str) -> rusqlite::Result<bool> {
    let me = eu(c)?;
    let n = if nome.trim().is_empty() { "Você" } else { nome.trim() };
    c.execute("UPDATE ar_members SET name=?2 WHERE id=?1 AND name<>?2", params![me, n]).map(|n| n > 0)
}

// ---------------------------------------------------------------- estruturas

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Servidor {
    pub id: String,
    pub name: String,
    pub created: i64,
    pub unread: i64,
    pub mentions: i64,
    /// Servidor com chave de rede (convidou ou entrou por convite): sincroniza na rede local.
    pub shared: bool,
    #[serde(flatten)]
    pub cara: crate::arauto_perfil::Cara,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Canal {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub topic: String,
    pub archived: bool,
    pub unread: i64,
    pub mentions: i64,
    pub members: Vec<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Membro {
    pub id: String,
    pub name: String,
    pub me: bool,
    #[serde(flatten)]
    pub perfil: crate::arauto_perfil::Perfil,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Reacao {
    pub emoji: String,
    pub count: i64,
    pub mine: bool,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Msg {
    pub id: String,
    pub channel: String,
    pub author: String,
    pub author_name: String,
    pub parent: Option<String>,
    pub text: String,
    pub ts: i64,
    pub edited: Option<i64>,
    pub deleted: bool,
    pub mine: bool,
    pub replies: i64,
    pub last_reply: Option<i64>,
    pub reactions: Vec<Reacao>,
}

#[derive(Debug, Serialize)]
pub struct Visao {
    pub me: String,
    pub servers: Vec<Servidor>,
}

#[derive(Debug, Serialize)]
pub struct VisaoServidor {
    pub server: Servidor,
    pub channels: Vec<Canal>,
    pub members: Vec<Membro>,
}

#[derive(Debug, Serialize)]
pub struct Achado {
    pub server: String,
    pub channel_name: String,
    pub channel_kind: String,
    pub msg: Msg,
}

#[derive(Debug, Deserialize, Default)]
pub struct MudancaCanal {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub topic: Option<String>,
    #[serde(default)]
    pub archived: Option<bool>,
}

// ---------------------------------------------------------------- servidores e canais

/// Cria um servidor com #geral e eu como primeiro membro. Não há dono nem papel de administrador.
pub fn criar_servidor(c: &Connection, nome: &str, meu_nome: &str) -> Result<String, String> {
    let nome = nome_servidor(nome)?;
    let me = eu(c).map_err(es)?;
    let (id, agora) = (novo_id(), agora_ms());
    let tx = c.unchecked_transaction().map_err(es)?;
    let e = ev::registrar(&tx, &id, "server", None, "", json!({ "name": nome, "created": agora }))?;
    ev::aplicar_local(&tx, &e)?;
    // meu registro de membro entra direto; o evento `member` (com a chave pública) sai quando a rede ligar
    let n = if meu_nome.trim().is_empty() { "Você" } else { meu_nome.trim() };
    tx.execute("INSERT INTO ar_members(server, id, name, joined) VALUES(?1, ?2, ?3, ?4)", params![id, me, n, agora]).map_err(es)?;
    let geral = novo_id();
    let e = ev::registrar(&tx, &id, "channel", Some(&geral), "", json!({ "id": geral, "name": "geral", "kind": "public", "topic": "Conversa de todo o servidor.", "created": agora }))?;
    ev::aplicar_local(&tx, &e)?;
    tx.commit().map_err(es)?;
    Ok(id)
}

pub(crate) fn servidor_existe(c: &Connection, id: &str) -> Result<(), String> {
    let n: i64 = c.query_row("SELECT COUNT(*) FROM ar_servers WHERE id=?1", [id], |r| r.get(0)).map_err(es)?;
    if n == 0 {
        return Err("Servidor não encontrado.".into());
    }
    Ok(())
}

pub fn renomear_servidor(c: &Connection, id: &str, nome: &str) -> Result<(), String> {
    let nome = nome_servidor(nome)?;
    servidor_existe(c, id)?;
    let criado: i64 = c.query_row("SELECT created FROM ar_servers WHERE id=?1", [id], |r| r.get(0)).map_err(es)?;
    let tx = c.unchecked_transaction().map_err(es)?;
    let e = ev::registrar(&tx, id, "server", None, "", json!({ "name": nome, "created": criado }))?;
    ev::aplicar_local(&tx, &e)?;
    tx.commit().map_err(es)
}

/// Painel "Editar servidor": nome, ícone, cor e descrição. Qualquer membro edita (não há administrador do conteúdo).
pub fn editar_servidor(c: &Connection, id: &str, nome: &str, cara: &crate::arauto_perfil::Cara) -> Result<(), String> {
    let nome = nome_servidor(nome)?;
    servidor_existe(c, id)?;
    let criado: i64 = c.query_row("SELECT created FROM ar_servers WHERE id=?1", [id], |r| r.get(0)).map_err(es)?;
    let tx = c.unchecked_transaction().map_err(es)?;
    let corpo = json!({
        "name": nome, "created": criado, "icon": crate::arauto_perfil::icone_ok(&cara.icon), "color": cara.color % 360,
        "description": crate::arauto_perfil::linha(&cara.description, crate::arauto_perfil::MAX_DESCRICAO),
    });
    let e = ev::registrar(&tx, id, "server", None, "", corpo)?;
    ev::aplicar_local(&tx, &e)?;
    tx.commit().map_err(es)
}

/// Apaga o servidor deste computador (canais, mensagens, reações, registro). Os outros membros continuam com a cópia deles.
pub fn apagar_servidor(c: &Connection, id: &str) -> Result<(), String> {
    servidor_existe(c, id)?;
    let tx = c.unchecked_transaction().map_err(es)?;
    tx.execute("DELETE FROM ar_servers WHERE id=?1", [id]).map_err(es)?;
    ev::esquecer_servidor(&tx, id)?;
    crate::fluxo_rede::esquecer_servidor(&tx, id)?;
    tx.commit().map_err(es)
}

fn servidor_de_canal(c: &Connection, canal: &str) -> Result<(String, String, bool), String> {
    c.query_row("SELECT server, kind, archived FROM ar_channels WHERE id=?1", [canal], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? != 0)))
        .optional()
        .map_err(es)?
        .ok_or_else(|| "Canal não encontrado.".into())
}

/// Cria um #canal público ou privado (privado: só os membros escolhidos, sempre comigo).
pub fn criar_canal(c: &Connection, server: &str, nome: &str, privado: bool, topico: &str, membros: &[String]) -> Result<String, String> {
    servidor_existe(c, server)?;
    let nome = nome_canal(nome)?;
    let ja: i64 = c.query_row("SELECT COUNT(*) FROM ar_channels WHERE server=?1 AND name=?2 AND kind<>'dm'", params![server, nome], |r| r.get(0)).map_err(es)?;
    if ja > 0 {
        return Err(format!("Já existe um canal #{nome} neste servidor."));
    }
    let topico: String = topico.chars().filter(|c| !c.is_control()).take(250).collect();
    let me = eu(c).map_err(es)?;
    let (id, agora) = (novo_id(), agora_ms());
    let mut todos: Vec<String> = Vec::new();
    if privado {
        todos.push(me);
        for m in membros {
            membro_do_servidor(c, server, m)?;
            if !todos.contains(m) {
                todos.push(m.clone());
            }
        }
    }
    let corpo = json!({ "id": id, "name": nome, "kind": if privado { "private" } else { "public" }, "topic": topico.trim(), "created": agora, "members": todos });
    let tx = c.unchecked_transaction().map_err(es)?;
    let e = ev::registrar(&tx, server, "channel", Some(&id), if privado { id.as_str() } else { "" }, corpo)?;
    ev::aplicar_local(&tx, &e)?;
    tx.commit().map_err(es)?;
    Ok(id)
}

fn membro_do_servidor(c: &Connection, server: &str, membro: &str) -> Result<(), String> {
    let n: i64 = c.query_row("SELECT COUNT(*) FROM ar_members WHERE server=?1 AND id=?2", params![server, membro], |r| r.get(0)).map_err(es)?;
    if n == 0 {
        return Err("Essa pessoa não está no servidor.".into());
    }
    Ok(())
}

/// Abre (ou reaproveita) a mensagem direta com essas pessoas. Comigo só = anotações para mim mesmo, como no Slack.
pub fn abrir_dm(c: &Connection, server: &str, membros: &[String]) -> Result<String, String> {
    servidor_existe(c, server)?;
    let me = eu(c).map_err(es)?;
    let mut todos: Vec<String> = membros.iter().filter(|m| **m != me).cloned().collect();
    todos.sort();
    todos.dedup();
    if todos.len() > 8 {
        return Err("Mensagem direta em grupo vai até 9 pessoas; para mais, crie um canal privado.".into());
    }
    for m in &todos {
        membro_do_servidor(c, server, m)?;
    }
    todos.push(me);
    todos.sort();
    // já existe uma DM com exatamente essas pessoas?
    let mut st = c.prepare("SELECT id FROM ar_channels WHERE server=?1 AND kind='dm'").map_err(es)?;
    let dms: Vec<String> = st.query_map([server], |r| r.get(0)).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    for d in dms {
        let mut ms = membros_do_canal(c, &d)?;
        ms.sort();
        if ms == todos {
            return Ok(d);
        }
    }
    let (id, agora) = (novo_id(), agora_ms());
    let tx = c.unchecked_transaction().map_err(es)?;
    let e = ev::registrar(&tx, server, "channel", Some(&id), &id, json!({ "id": id, "name": "", "kind": "dm", "topic": "", "created": agora, "members": todos }))?;
    ev::aplicar_local(&tx, &e)?;
    tx.commit().map_err(es)?;
    Ok(id)
}

fn membros_do_canal(c: &Connection, canal: &str) -> Result<Vec<String>, String> {
    let mut st = c.prepare("SELECT member FROM ar_channel_members WHERE channel=?1 ORDER BY member").map_err(es)?;
    let v = st.query_map([canal], |r| r.get(0)).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    Ok(v)
}

pub fn mudar_canal(c: &Connection, canal: &str, m: &MudancaCanal) -> Result<(), String> {
    let me = eu(c).map_err(es)?;
    let (server, kind, _) = pode_ver(c, canal, &me)?;
    let mut corpo = serde_json::Map::new();
    if let Some(n) = &m.name {
        if kind == "dm" {
            return Err("Mensagem direta não tem nome.".into());
        }
        let n = nome_canal(n)?;
        let ja: i64 =
            c.query_row("SELECT COUNT(*) FROM ar_channels WHERE server=?1 AND name=?2 AND kind<>'dm' AND id<>?3", params![server, n, canal], |r| r.get(0)).map_err(es)?;
        if ja > 0 {
            return Err(format!("Já existe um canal #{n} neste servidor."));
        }
        corpo.insert("name".into(), json!(n));
    }
    if let Some(t) = &m.topic {
        let t: String = t.chars().filter(|c| !c.is_control()).take(250).collect();
        corpo.insert("topic".into(), json!(t.trim()));
    }
    if let Some(a) = m.archived {
        if a {
            let ativos: i64 =
                c.query_row("SELECT COUNT(*) FROM ar_channels WHERE server=?1 AND kind<>'dm' AND archived=0 AND id<>?2", params![server, canal], |r| r.get(0)).map_err(es)?;
            if ativos == 0 && kind != "dm" {
                return Err("O servidor precisa de ao menos um canal aberto.".into());
            }
        }
        corpo.insert("archived".into(), json!(a));
    }
    if corpo.is_empty() {
        return Ok(());
    }
    let escopo = ev::escopo_de_canal(c, canal)?;
    let tx = c.unchecked_transaction().map_err(es)?;
    let e = ev::registrar(&tx, &server, "channel_update", Some(canal), &escopo, serde_json::Value::Object(corpo))?;
    ev::aplicar_local(&tx, &e)?;
    tx.commit().map_err(es)
}

// ---------------------------------------------------------------- leitura

fn contagens(c: &Connection, canal: &str, me: &str) -> rusqlite::Result<(i64, i64)> {
    let lido: i64 = if atuando() {
        // pelo navegador: até onde ele leu; canal nunca aberto conta desde que ele entrou
        c.query_row(
            "SELECT COALESCE((SELECT ts FROM ar_web_lido WHERE member=?1 AND channel=?2),
               (SELECT joined FROM ar_members m JOIN ar_channels k ON k.server=m.server WHERE m.id=?1 AND k.id=?2), 0)",
            params![me, canal],
            |r| r.get(0),
        )?
    } else {
        c.query_row("SELECT last_read FROM ar_channels WHERE id=?1", [canal], |r| r.get(0))?
    };
    let novas: i64 = c.query_row(
        "SELECT COUNT(*) FROM ar_messages WHERE channel=?1 AND parent IS NULL AND deleted=0 AND author<>?2 AND ts>?3",
        params![canal, me, lido],
        |r| r.get(0),
    )?;
    let mencoes: i64 = c.query_row(
        "SELECT COUNT(*) FROM ar_messages m JOIN ar_mentions x ON x.message=m.id WHERE m.channel=?1 AND x.member=?2 AND m.author<>?2 AND m.deleted=0 AND m.ts>?3",
        params![canal, me, lido],
        |r| r.get(0),
    )?;
    Ok((novas, mencoes))
}

/// Quem usa o navegador leu o canal até a última mensagem.
pub fn lido_web(c: &Connection, canal: &str, me: &str) -> Result<(), String> {
    c.execute(
        "INSERT INTO ar_web_lido(member, channel, ts) SELECT ?1, ?2, COALESCE(MAX(ts), 0) FROM ar_messages WHERE channel=?2
         ON CONFLICT(member, channel) DO UPDATE SET ts=MAX(ts, excluded.ts)",
        params![me, canal],
    )
    .map_err(es)?;
    Ok(())
}

/// (id, nome, tipo, tópico, arquivado)
type CanalLinha = (String, String, String, String, bool);

/// Canais que eu vejo: públicos, e privados ou DMs dos quais faço parte.
fn canais_visiveis(c: &Connection, server: &str, me: &str) -> rusqlite::Result<Vec<CanalLinha>> {
    let mut st = c.prepare(
        "SELECT id, name, kind, topic, archived FROM ar_channels WHERE server=?1
           AND (kind='public' OR EXISTS(SELECT 1 FROM ar_channel_members WHERE channel=ar_channels.id AND member=?2))
         ORDER BY kind='dm', name COLLATE NOCASE, created",
    )?;
    let v = st.query_map(params![server, me], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get::<_, i64>(4)? != 0)))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(v)
}

pub fn visao(c: &Connection) -> Result<Visao, String> {
    let me = eu(c).map_err(es)?;
    let mut st = c.prepare("SELECT id, name, created FROM ar_servers ORDER BY created").map_err(es)?;
    let base: Vec<(String, String, i64)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    let mut servers = Vec::new();
    for (id, name, created) in base {
        let (mut unread, mut mentions) = (0, 0);
        for (cid, _, kind, _, arq) in canais_visiveis(c, &id, &me).map_err(es)? {
            if arq {
                continue;
            }
            let (n, m) = contagens(c, &cid, &me).map_err(es)?;
            // DM conta como menção (é para mim), como no Slack
            unread += n;
            mentions += if kind == "dm" { n } else { m };
        }
        let shared = ev::em_rede(c, &id)?;
        let cara = crate::arauto_perfil::cara(c, &id);
        servers.push(Servidor { id, name, created, unread, mentions, shared, cara });
    }
    Ok(Visao { me, servers })
}

pub fn visao_servidor(c: &Connection, server: &str) -> Result<VisaoServidor, String> {
    let me = eu(c).map_err(es)?;
    let s = visao(c)?.servers.into_iter().find(|s| s.id == server).ok_or("Servidor não encontrado.")?;
    let mut channels = Vec::new();
    for (id, name, kind, topic, archived) in canais_visiveis(c, server, &me).map_err(es)? {
        let (unread, mentions) = contagens(c, &id, &me).map_err(es)?;
        let members = if kind == "public" { Vec::new() } else { membros_do_canal(c, &id)? };
        channels.push(Canal { id, name, kind, topic, archived, unread, mentions, members });
    }
    let mut st = c.prepare("SELECT id, name FROM ar_members WHERE server=?1 ORDER BY name COLLATE NOCASE").map_err(es)?;
    let members = st
        .query_map([server], |r| {
            let id: String = r.get(0)?;
            Ok(Membro { me: id == me, name: r.get(1)?, perfil: crate::arauto_perfil::ler(c, server, &id), id })
        })
        .map_err(es)?
        .collect::<Result<_, _>>()
        .map_err(es)?;
    Ok(VisaoServidor { server: s, channels, members })
}

fn pode_ver(c: &Connection, canal: &str, me: &str) -> Result<(String, String, bool), String> {
    let (server, kind, arq) = servidor_de_canal(c, canal)?;
    if kind != "public" {
        let n: i64 = c.query_row("SELECT COUNT(*) FROM ar_channel_members WHERE channel=?1 AND member=?2", params![canal, me], |r| r.get(0)).map_err(es)?;
        if n == 0 {
            return Err("Você não participa deste canal.".into());
        }
    }
    Ok((server, kind, arq))
}

const CAMPOS_MSG: &str = "m.id, m.channel, m.author, COALESCE(p.name, 'Alguém'), m.parent, m.text, m.ts, m.edited, m.deleted,
  (SELECT COUNT(*) FROM ar_messages r WHERE r.parent=m.id AND r.deleted=0), (SELECT MAX(ts) FROM ar_messages r WHERE r.parent=m.id AND r.deleted=0)";

fn msg_de(r: &rusqlite::Row, me: &str) -> rusqlite::Result<Msg> {
    let author: String = r.get(2)?;
    let deleted = r.get::<_, i64>(8)? != 0;
    Ok(Msg {
        id: r.get(0)?,
        channel: r.get(1)?,
        mine: author == me,
        author,
        author_name: r.get(3)?,
        parent: r.get(4)?,
        text: if deleted { String::new() } else { r.get(5)? },
        ts: r.get(6)?,
        edited: r.get(7)?,
        deleted,
        replies: r.get(9)?,
        last_reply: r.get(10)?,
        reactions: Vec::new(),
    })
}

fn com_reacoes(c: &Connection, mut l: Vec<Msg>, me: &str) -> Result<Vec<Msg>, String> {
    let mut st = c
        .prepare("SELECT emoji, COUNT(*), SUM(member=?2), MIN(rowid) FROM ar_reactions WHERE message=?1 GROUP BY emoji ORDER BY MIN(rowid)")
        .map_err(es)?;
    for m in &mut l {
        m.reactions = st
            .query_map(params![m.id, me], |r| Ok(Reacao { emoji: r.get(0)?, count: r.get(1)?, mine: r.get::<_, i64>(2)? > 0 }))
            .map_err(es)?
            .collect::<Result<_, _>>()
            .map_err(es)?;
    }
    Ok(l)
}

/// Mensagens do canal (só as raízes; respostas ficam no fio), da mais antiga para a mais nova. `antes` pagina para trás.
pub fn mensagens(c: &Connection, canal: &str, antes: Option<i64>) -> Result<Vec<Msg>, String> {
    let me = eu(c).map_err(es)?;
    let (server, ..) = pode_ver(c, canal, &me)?;
    let sql = format!(
        "SELECT {CAMPOS_MSG} FROM ar_messages m LEFT JOIN ar_members p ON p.server=?1 AND p.id=m.author
         WHERE m.channel=?2 AND m.parent IS NULL AND m.ts<?3
           AND (m.deleted=0 OR EXISTS(SELECT 1 FROM ar_messages r WHERE r.parent=m.id AND r.deleted=0))
         ORDER BY m.ts DESC LIMIT ?4"
    );
    let mut st = c.prepare(&sql).map_err(es)?;
    let mut l: Vec<Msg> =
        st.query_map(params![server, canal, antes.unwrap_or(i64::MAX), PAGINA], |r| msg_de(r, &me)).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    l.reverse();
    com_reacoes(c, l, &me)
}

/// O fio: a mensagem e as respostas, em ordem.
pub fn fio(c: &Connection, raiz: &str) -> Result<Vec<Msg>, String> {
    let me = eu(c).map_err(es)?;
    let canal: String = c.query_row("SELECT channel FROM ar_messages WHERE id=?1", [raiz], |r| r.get(0)).optional().map_err(es)?.ok_or("Mensagem não encontrada.")?;
    let (server, ..) = pode_ver(c, &canal, &me)?;
    let sql = format!(
        "SELECT {CAMPOS_MSG} FROM ar_messages m LEFT JOIN ar_members p ON p.server=?1 AND p.id=m.author
         WHERE m.id=?2 OR (m.parent=?2 AND m.deleted=0) ORDER BY m.parent IS NOT NULL, m.ts LIMIT 2000"
    );
    let mut st = c.prepare(&sql).map_err(es)?;
    let l = st.query_map(params![server, raiz], |r| msg_de(r, &me)).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    com_reacoes(c, l, &me)
}

fn msg(c: &Connection, id: &str) -> Result<Msg, String> {
    let me = eu(c).map_err(es)?;
    let sql = format!("SELECT {CAMPOS_MSG} FROM ar_messages m JOIN ar_channels k ON k.id=m.channel LEFT JOIN ar_members p ON p.server=k.server AND p.id=m.author WHERE m.id=?1");
    let m = c.query_row(&sql, [id], |r| msg_de(r, &me)).optional().map_err(es)?.ok_or("Mensagem não encontrada.")?;
    Ok(com_reacoes(c, vec![m], &me)?.remove(0))
}

// ---------------------------------------------------------------- escrita

pub(crate) fn gravar_mencoes(c: &Connection, server: &str, id: &str, texto: &str) -> Result<(), String> {
    c.execute("DELETE FROM ar_mentions WHERE message=?1", [id]).map_err(es)?;
    for m in mencoes(texto) {
        let n: i64 = c.query_row("SELECT COUNT(*) FROM ar_members WHERE server=?1 AND id=?2", params![server, m], |r| r.get(0)).map_err(es)?;
        if n > 0 {
            c.execute("INSERT OR IGNORE INTO ar_mentions(message, member) VALUES(?1, ?2)", params![id, m]).map_err(es)?;
        }
    }
    Ok(())
}

/// Envia uma mensagem no canal, ou uma resposta no fio (`pai`). Respostas de respostas vão para o mesmo fio.
pub fn enviar(c: &Connection, canal: &str, texto: &str, pai: Option<&str>) -> Result<Msg, String> {
    let me = eu(c).map_err(es)?;
    let (server, _, arq) = pode_ver(c, canal, &me)?;
    if arq {
        return Err("Este canal está arquivado.".into());
    }
    let texto = texto_ok(texto)?;
    let raiz = match pai {
        None => None,
        Some(p) => {
            let (ch, pp): (String, Option<String>) =
                c.query_row("SELECT channel, parent FROM ar_messages WHERE id=?1", [p], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(es)?.ok_or("Mensagem não encontrada.")?;
            if ch != canal {
                return Err("A resposta precisa ser no mesmo canal.".into());
            }
            Some(pp.unwrap_or_else(|| p.to_string()))
        }
    };
    let id = novo_id();
    // horário estritamente crescente no canal: duas mensagens no mesmo milissegundo não trocam de ordem
    let ultimo: i64 = c.query_row("SELECT COALESCE(MAX(ts), 0) FROM ar_messages WHERE channel=?1", [canal], |r| r.get(0)).map_err(es)?;
    let ts = agora_ms().max(ultimo + 1);
    let escopo = ev::escopo_de_canal(c, canal)?;
    let tx = c.unchecked_transaction().map_err(es)?;
    let e = ev::registrar(&tx, &server, "msg", Some(canal), &escopo, json!({ "id": id, "parent": raiz, "text": texto, "ts": ts }))?;
    ev::aplicar_local(&tx, &e)?;
    // o que eu escrevo não fica como não lido para mim (o "lido" é do dono deste Mac: quem escreve pelo navegador não mexe)
    if !atuando() {
        tx.execute("UPDATE ar_channels SET last_read=MAX(last_read, ?2) WHERE id=?1", params![canal, ts]).map_err(es)?;
    }
    tx.commit().map_err(es)?;
    msg(c, &id)
}

fn minha(c: &Connection, id: &str) -> Result<(String, String), String> {
    let me = eu(c).map_err(es)?;
    let (author, canal, deleted): (String, String, i64) =
        c.query_row("SELECT author, channel, deleted FROM ar_messages WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional().map_err(es)?.ok_or("Mensagem não encontrada.")?;
    if author != me {
        return Err("Só quem escreveu pode mudar a mensagem.".into());
    }
    if deleted != 0 {
        return Err("Essa mensagem foi apagada.".into());
    }
    let (server, ..) = servidor_de_canal(c, &canal)?;
    Ok((server, canal))
}

/// Registra e aplica um evento sobre uma mensagem existente (editar, apagar, reagir).
fn sobre_mensagem(c: &Connection, server: &str, canal: &str, kind: &str, corpo: serde_json::Value) -> Result<(), String> {
    let escopo = ev::escopo_de_canal(c, canal)?;
    let tx = c.unchecked_transaction().map_err(es)?;
    let e = ev::registrar(&tx, server, kind, Some(canal), &escopo, corpo)?;
    ev::aplicar_local(&tx, &e)?;
    tx.commit().map_err(es)
}

pub fn editar(c: &Connection, id: &str, texto: &str) -> Result<Msg, String> {
    let (server, canal) = minha(c, id)?;
    let texto = texto_ok(texto)?;
    sobre_mensagem(c, &server, &canal, "edit", json!({ "id": id, "text": texto }))?;
    msg(c, id)
}

/// Apaga a minha mensagem: o texto some; se ela abriu um fio, fica o aviso "mensagem apagada" com as respostas.
pub fn apagar(c: &Connection, id: &str) -> Result<(), String> {
    let (server, canal) = minha(c, id)?;
    sobre_mensagem(c, &server, &canal, "delete", json!({ "id": id }))
}

/// Põe ou tira a minha reação.
pub fn reagir(c: &Connection, id: &str, emoji: &str) -> Result<Msg, String> {
    let me = eu(c).map_err(es)?;
    let emoji = emoji_ok(emoji)?;
    let (canal, deleted): (String, i64) =
        c.query_row("SELECT channel, deleted FROM ar_messages WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(es)?.ok_or("Mensagem não encontrada.")?;
    let (server, ..) = pode_ver(c, &canal, &me)?;
    if deleted != 0 {
        return Err("Essa mensagem foi apagada.".into());
    }
    let tenho: i64 = c.query_row("SELECT COUNT(*) FROM ar_reactions WHERE message=?1 AND member=?2 AND emoji=?3", params![id, me, emoji], |r| r.get(0)).map_err(es)?;
    if tenho == 0 {
        let n: i64 = c.query_row("SELECT COUNT(DISTINCT emoji) FROM ar_reactions WHERE message=?1", [id], |r| r.get(0)).map_err(es)?;
        if n >= 24 {
            return Err("Reações demais nesta mensagem.".into());
        }
    }
    sobre_mensagem(c, &server, &canal, "react", json!({ "id": id, "emoji": emoji, "on": tenho == 0 }))?;
    msg(c, id)
}

pub fn marcar_lido(c: &Connection, canal: &str) -> Result<(), String> {
    let me = eu(c).map_err(es)?;
    pode_ver(c, canal, &me)?;
    c.execute("UPDATE ar_channels SET last_read=MAX(last_read, (SELECT COALESCE(MAX(ts), 0) FROM ar_messages WHERE channel=?1)) WHERE id=?1", [canal]).map_err(es)?;
    Ok(())
}

/// Busca pelas palavras (todas precisam aparecer, sem acento e sem diferença de maiúsculas) nos canais que eu vejo.
pub fn buscar(c: &Connection, server: Option<&str>, consulta: &str) -> Result<Vec<Achado>, String> {
    let me = eu(c).map_err(es)?;
    let palavras: Vec<String> = normalizar(consulta).split_whitespace().filter(|p| !p.is_empty()).take(8).map(|p| p.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")).collect();
    if palavras.is_empty() {
        return Ok(Vec::new());
    }
    let mut sql = String::from(
        "SELECT m.id, k.server, k.name, k.kind FROM ar_messages m JOIN ar_channels k ON k.id=m.channel
         WHERE m.deleted=0 AND (k.kind='public' OR EXISTS(SELECT 1 FROM ar_channel_members x WHERE x.channel=k.id AND x.member=?1))
           AND (?2 = '' OR k.server=?2)",
    );
    for i in 0..palavras.len() {
        sql.push_str(&format!(" AND m.busca LIKE '%' || ?{} || '%' ESCAPE '\\'", i + 3));
    }
    sql.push_str(" ORDER BY m.ts DESC LIMIT 50");
    let mut args: Vec<String> = vec![me, server.unwrap_or("").to_string()];
    args.extend(palavras);
    let mut st = c.prepare(&sql).map_err(es)?;
    let base: Vec<(String, String, String, String)> =
        st.query_map(rusqlite::params_from_iter(args.iter()), |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    let mut out = Vec::new();
    for (id, server, channel_name, channel_kind) in base {
        out.push(Achado { server, channel_name, channel_kind, msg: msg(c, &id)? });
    }
    Ok(out)
}

// ---------------------------------------------------------------- comandos

/// Nome da Conta (Ajustes › Conta), lido fora do banco do Arauto.
pub(crate) fn nome_da_conta(app: &AppHandle) -> String {
    crate::conta::account_get(app.clone()).map(|a| a.name).unwrap_or_default()
}

/// Depois de uma mudança local: a rede (se ligada) assina o evento e avisa os outros membros na hora.
fn mudando<T>(app: &AppHandle, r: Result<T, String>) -> Result<T, String> {
    if r.is_ok() {
        crate::arauto_rede::mudou(app);
    }
    r
}

/// Nome, avatar e cor da conta do Excalibur valem em todos os servidores (arauto_perfil.rs).
pub(crate) fn atualizar_conta(app: &AppHandle) -> Result<(), String> {
    let nome = nome_da_conta(app);
    let (avatar, cor) = crate::contas::rosto(app);
    if run(app, |c| crate::arauto_perfil::sincronizar(c, &nome, &avatar, cor))? {
        crate::arauto_rede::perfil_mudou(app)?;
    }
    Ok(())
}

#[tauri::command]
pub fn ar_state(app: AppHandle) -> Result<Visao, String> {
    atualizar_conta(&app)?;
    run(&app, visao)
}

#[tauri::command]
pub fn ar_server(app: AppHandle, id: String) -> Result<VisaoServidor, String> {
    run(&app, |c| visao_servidor(c, &id))
}

#[tauri::command]
pub fn ar_server_create(app: AppHandle, name: String) -> Result<String, String> {
    let nome = nome_da_conta(&app);
    mudando(&app, run(&app, |c| criar_servidor(c, &name, &nome)))
}

#[tauri::command]
pub fn ar_server_rename(app: AppHandle, id: String, name: String) -> Result<(), String> {
    mudando(&app, run(&app, |c| renomear_servidor(c, &id, &name)))
}

#[tauri::command]
pub fn ar_server_edit(app: AppHandle, id: String, name: String, icon: String, color: u16, description: String) -> Result<(), String> {
    mudando(&app, run(&app, |c| editar_servidor(c, &id, &name, &crate::arauto_perfil::Cara { icon, color, description })))
}

#[tauri::command]
pub fn ar_server_delete(app: AppHandle, id: String) -> Result<(), String> {
    run(&app, |c| apagar_servidor(c, &id))?;
    crate::arauto_rede::esquecer(&app, &id);
    Ok(())
}

#[tauri::command]
pub fn ar_channel_create(app: AppHandle, server: String, name: String, private: bool, topic: Option<String>, members: Option<Vec<String>>) -> Result<String, String> {
    mudando(&app, run(&app, |c| criar_canal(c, &server, &name, private, topic.as_deref().unwrap_or(""), &members.unwrap_or_default())))
}

#[tauri::command]
pub fn ar_channel_update(app: AppHandle, id: String, change: MudancaCanal) -> Result<(), String> {
    mudando(&app, run(&app, |c| mudar_canal(c, &id, &change)))
}

#[tauri::command]
pub fn ar_dm_open(app: AppHandle, server: String, members: Vec<String>) -> Result<String, String> {
    mudando(&app, run(&app, |c| abrir_dm(c, &server, &members)))
}

#[tauri::command]
pub fn ar_messages(app: AppHandle, channel: String, before: Option<i64>) -> Result<Vec<Msg>, String> {
    run(&app, |c| mensagens(c, &channel, before))
}

#[tauri::command]
pub fn ar_thread(app: AppHandle, id: String) -> Result<Vec<Msg>, String> {
    run(&app, |c| fio(c, &id))
}

#[tauri::command]
pub fn ar_send(app: AppHandle, channel: String, text: String, parent: Option<String>) -> Result<Msg, String> {
    mudando(&app, run(&app, |c| enviar(c, &channel, &text, parent.as_deref())))
}

#[tauri::command]
pub fn ar_edit(app: AppHandle, id: String, text: String) -> Result<Msg, String> {
    mudando(&app, run(&app, |c| editar(c, &id, &text)))
}

#[tauri::command]
pub fn ar_delete(app: AppHandle, id: String) -> Result<(), String> {
    mudando(&app, run(&app, |c| apagar(c, &id)))
}

#[tauri::command]
pub fn ar_react(app: AppHandle, id: String, emoji: String) -> Result<Msg, String> {
    mudando(&app, run(&app, |c| reagir(c, &id, &emoji)))
}

#[tauri::command]
pub fn ar_read(app: AppHandle, channel: String) -> Result<(), String> {
    run(&app, |c| marcar_lido(c, &channel))
}

#[tauri::command]
pub fn ar_search(app: AppHandle, server: Option<String>, query: String) -> Result<Vec<Achado>, String> {
    run(&app, |c| buscar(c, server.as_deref(), &query))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn banco() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute_batch(crate::fluxo::SCHEMA).unwrap();
        c.execute_batch(crate::fluxo_rede::SCHEMA).unwrap();
        c
    }

    /// Outro membro no servidor (na Etapa 3 ele chega pela rede; aqui entra direto no banco).
    fn outro(c: &Connection, server: &str, nome: &str) -> String {
        let id = novo_id();
        c.execute("INSERT INTO ar_members(server, id, name, joined) VALUES(?1, ?2, ?3, 1)", params![server, id, nome]).unwrap();
        id
    }

    /// Mensagem escrita por outra pessoa (simula o que a Etapa 3 recebe).
    fn dele(c: &Connection, canal: &str, autor: &str, texto: &str, pai: Option<&str>) -> String {
        let id = novo_id();
        let ts = agora_ms() + 10_000;
        c.execute("INSERT INTO ar_messages(id, channel, author, parent, text, busca, ts) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)", params![id, canal, autor, pai, texto, normalizar(texto), ts]).unwrap();
        let server: String = c.query_row("SELECT server FROM ar_channels WHERE id=?1", [canal], |r| r.get(0)).unwrap();
        gravar_mencoes(c, &server, &id, texto).unwrap();
        id
    }

    #[test]
    fn validacoes_e_mencoes() {
        assert_eq!(nome_canal(" #Vendas Sul ").unwrap(), "vendas-sul");
        assert_eq!(nome_canal("Ação  & Reação!").unwrap(), "ação-reação");
        assert!(nome_canal("###").is_err());
        assert!(nome_servidor("   ").is_err());
        assert!(texto_ok(" \n ").is_err());
        assert_eq!(texto_ok("oi\u{7}\nmundo ").unwrap(), "oi\nmundo");
        assert!(emoji_ok("👍").is_ok() && emoji_ok("abc").is_err() && emoji_ok("").is_err());
        assert_eq!(normalizar("AÇÃO Única"), "acao unica");
        let a = "0123456789abcdef0123456789abcdef";
        assert_eq!(mencoes(&format!("oi <@{a}> e <@{a}>, <@zz> <@")), vec![a.to_string()]);
        assert_eq!(novo_id().len(), 32);
    }

    #[test]
    fn servidor_canais_e_dm_sem_administrador() {
        let c = banco();
        let s = criar_servidor(&c, "Távola", "Ana").unwrap();
        let v = visao_servidor(&c, &s).unwrap();
        assert_eq!(v.channels.iter().map(|k| k.name.as_str()).collect::<Vec<_>>(), vec!["geral"]);
        assert_eq!(v.members.len(), 1);
        assert!(v.members[0].me && v.members[0].name == "Ana");
        let vendas = criar_canal(&c, &s, "Vendas", false, "metas", &[]).unwrap();
        assert!(criar_canal(&c, &s, "#vendas", false, "", &[]).is_err(), "nome repetido");
        let bruno = outro(&c, &s, "Bruno");
        let carla = outro(&c, &s, "Carla");
        let priv_ = criar_canal(&c, &s, "diretoria", true, "", std::slice::from_ref(&bruno)).unwrap();
        assert!(criar_canal(&c, &s, "x", true, "", &["ffffffffffffffffffffffffffffffff".into()]).is_err(), "só membros do servidor");
        let dm = abrir_dm(&c, &s, &[bruno.clone(), carla.clone()]).unwrap();
        assert_eq!(abrir_dm(&c, &s, &[carla.clone(), bruno.clone()]).unwrap(), dm, "mesma DM reaproveitada");
        let eu_so = abrir_dm(&c, &s, &[]).unwrap();
        assert_ne!(eu_so, dm);
        let v = visao_servidor(&c, &s).unwrap();
        assert_eq!(v.channels.len(), 5);
        assert_eq!(v.channels.iter().find(|k| k.id == priv_).unwrap().members.len(), 2);
        // canal privado do qual não participo não aparece
        let oculto = novo_id();
        // (arquivado, para não contar como "canal aberto" na regra do último canal abaixo)
        c.execute("INSERT INTO ar_channels(id, server, name, kind, created, archived) VALUES(?1, ?2, 'segredo', 'private', 1, 1)", params![oculto, s]).unwrap();
        assert!(visao_servidor(&c, &s).unwrap().channels.iter().all(|k| k.id != oculto));
        assert!(mensagens(&c, &oculto, None).is_err());
        // renomear e arquivar; o último canal aberto não arquiva
        mudar_canal(&c, &vendas, &MudancaCanal { name: Some("vendas-sul".into()), topic: Some("metas 2027".into()), archived: None }).unwrap();
        mudar_canal(&c, &vendas, &MudancaCanal { archived: Some(true), ..Default::default() }).unwrap();
        assert!(enviar(&c, &vendas, "oi", None).is_err(), "arquivado não recebe");
        let geral = visao_servidor(&c, &s).unwrap().channels.into_iter().find(|k| k.name == "geral").unwrap().id;
        mudar_canal(&c, &priv_, &MudancaCanal { archived: Some(true), ..Default::default() }).unwrap();
        assert!(mudar_canal(&c, &geral, &MudancaCanal { archived: Some(true), ..Default::default() }).is_err());
        apagar_servidor(&c, &s).unwrap();
        let n: i64 = c.query_row("SELECT COUNT(*) FROM ar_channels", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0, "canais e mensagens saem junto com o servidor");
    }

    #[test]
    fn mensagens_fios_reacoes_mencoes_e_nao_lidas() {
        let c = banco();
        let s = criar_servidor(&c, "Equipe", "Ana").unwrap();
        let geral = visao_servidor(&c, &s).unwrap().channels[0].id.clone();
        let bruno = outro(&c, &s, "Bruno Lima");
        let me = eu(&c).unwrap();
        let m1 = enviar(&c, &geral, &format!("Bom dia <@{bruno}>"), None).unwrap();
        assert!(m1.mine && m1.author_name == "Ana" && m1.text.contains(&bruno));
        let m2 = enviar(&c, &geral, "segunda", None).unwrap();
        assert!(m2.ts > m1.ts, "ordem garantida");
        // resposta no fio, e resposta de resposta vai para a mesma raiz
        let r1 = enviar(&c, &geral, "no fio", Some(&m1.id)).unwrap();
        let r2 = enviar(&c, &geral, "também", Some(&r1.id)).unwrap();
        assert_eq!(r2.parent.as_deref(), Some(m1.id.as_str()));
        let l = mensagens(&c, &geral, None).unwrap();
        assert_eq!(l.len(), 2, "respostas não poluem o canal");
        assert_eq!((l[0].replies, l[0].last_reply), (2, Some(r2.ts)));
        assert_eq!(fio(&c, &m1.id).unwrap().iter().map(|m| m.text.as_str()).collect::<Vec<_>>(), vec![m1.text.as_str(), "no fio", "também"]);
        // reações: põe, conta, tira
        let x = reagir(&c, &m2.id, "👍").unwrap();
        assert_eq!(x.reactions, vec![Reacao { emoji: "👍".into(), count: 1, mine: true }]);
        assert!(reagir(&c, &m2.id, "👍").unwrap().reactions.is_empty());
        // não lidas e menções vindas de outra pessoa
        assert_eq!(visao(&c).unwrap().servers[0].unread, 0, "o que eu escrevo já está lido");
        dele(&c, &geral, &bruno, &format!("<@{me}> pode ver?"), None);
        dele(&c, &geral, &bruno, "outra", None);
        let s0 = &visao(&c).unwrap().servers[0];
        assert_eq!((s0.unread, s0.mentions), (2, 1));
        marcar_lido(&c, &geral).unwrap();
        assert_eq!(visao(&c).unwrap().servers[0].unread, 0);
        // editar e apagar só o que é meu
        let e = editar(&c, &m2.id, "segunda (corrigida)").unwrap();
        assert!(e.edited.is_some());
        let dele_id = dele(&c, &geral, &bruno, "minha", None);
        assert!(editar(&c, &dele_id, "x").is_err() && apagar(&c, &dele_id).is_err());
        apagar(&c, &m1.id).unwrap();
        let l = mensagens(&c, &geral, None).unwrap();
        let raiz = l.iter().find(|m| m.id == m1.id).unwrap();
        assert!(raiz.deleted && raiz.text.is_empty() && raiz.replies == 2, "apagada com fio fica como aviso");
        apagar(&c, &m2.id).unwrap();
        assert!(mensagens(&c, &geral, None).unwrap().iter().all(|m| m.id != m2.id), "apagada sem fio some");
        // busca sem acento, pelo nome mencionado, e respeitando canal privado
        let k = criar_canal(&c, &s, "projetos", false, "", &[]).unwrap();
        enviar(&c, &k, &format!("Reunião de AÇÃO com <@{bruno}>"), None).unwrap();
        let a = buscar(&c, Some(&s), "acao bruno").unwrap();
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].channel_name, "projetos");
        assert!(buscar(&c, None, "100%").unwrap().is_empty());
        assert!(buscar(&c, None, "   ").unwrap().is_empty());
        // paginação para trás
        for i in 0..70 {
            enviar(&c, &k, &format!("msg {i}"), None).unwrap();
        }
        let p1 = mensagens(&c, &k, None).unwrap();
        assert_eq!(p1.len(), PAGINA as usize);
        let p2 = mensagens(&c, &k, Some(p1[0].ts)).unwrap();
        assert_eq!(p2.len(), 11);
    }
}
