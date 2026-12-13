//! Arauto, Etapa 3 (decisão #153): registro de eventos assinados, a base da cópia em cada membro.
//!
//! Toda mudança num servidor (nome, membro, canal, mensagem, edição, apagar, reação) vira um evento com autor, número
//! de sequência e assinatura Ed25519 do autor. As mudanças locais e as que chegam pela rede passam pela mesma
//! `aplicar`, então os dois caminhos não divergem. Conflitos: o último a escrever vence (`ar_lww`, por horário e autor).
//!
//! Um quadro compartilhado do Fluxo (decisão #233, `fluxo_rede.rs`) também é um escopo: o tipo `fluxo`.
//!
//! Sequências por (autor, escopo): o escopo é "" para o que todos os membros veem e o id do canal para canais privados
//! e mensagens diretas. Quem não participa de um canal privado nunca recebe o escopo dele, então não fica com buraco na
//! sequência. Nada aqui fala com a rede (isso é `arauto_rede.rs`).
use crate::arauto::{agora_ms, emoji_ok, eu, gravar_mencoes, id_ok, nome_canal, nome_servidor, normalizar, novo_id, texto_legivel, texto_ok};
use crate::arauto_perfil as perfil;
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;

// As tabelas (ar_events, ar_keys, ar_lww) estão no SCHEMA de arauto.rs, aplicado na abertura do banco.

const TIPOS: [&str; 9] = ["server", "member", "channel", "channel_update", "msg", "edit", "delete", "react", "fluxo"];
/// Horário máximo aceito num evento do Fluxo (o próximo evento é sempre maior que os já vistos).
const MAX_TS: i64 = 1 << 52;
const MAX_CORPO: usize = 200_000;
const MAX_LOTE_BYTES: usize = 4 * 1024 * 1024;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Evento {
    pub id: String,
    pub server: String,
    pub author: String,
    #[serde(default)]
    pub scope: String,
    pub seq: i64,
    pub ts: i64,
    pub kind: String,
    pub body: String,
    #[serde(default)]
    pub channel: Option<String>,
    #[serde(default)]
    pub sig: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Estado {
    Feito,
    Pendente,
    Recusado,
}

// ---------------------------------------------------------------- bytes, chaves e assinaturas

pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn de_hex<const N: usize>(s: &str) -> Option<[u8; N]> {
    if s.len() != 2 * N {
        return None;
    }
    let mut o = [0u8; N];
    for (i, x) in o.iter_mut().enumerate() {
        *x = u8::from_str_radix(s.get(2 * i..2 * i + 2)?, 16).ok()?;
    }
    Some(o)
}

/// O que a assinatura cobre: tudo do evento menos a própria assinatura.
pub fn bytes_assinados(e: &Evento) -> Vec<u8> {
    format!("arauto1\n{}\n{}\n{}\n{}\n{}\n{}\n{}\n{}\n{}", e.id, e.server, e.author, e.scope, e.seq, e.ts, e.kind, e.channel.as_deref().unwrap_or(""), e.body).into_bytes()
}

/// Chave pública (hex) da chave de assinatura.
pub fn publica(chave: &[u8; 32]) -> String {
    hex(&SigningKey::from_bytes(chave).verifying_key().to_bytes())
}

pub fn assinar(chave: &[u8; 32], b: &[u8]) -> String {
    hex(&SigningKey::from_bytes(chave).sign(b).to_bytes())
}

pub fn verificar(pubhex: &str, b: &[u8], sighex: &str) -> bool {
    let (Some(p), Some(s)) = (de_hex::<32>(pubhex), de_hex::<64>(sighex)) else { return false };
    let Ok(vk) = VerifyingKey::from_bytes(&p) else { return false };
    vk.verify_strict(b, &Signature::from_bytes(&s)).is_ok()
}

fn texto_sessao(server: &str, nonce: &str) -> Vec<u8> {
    format!("arauto-sessao\n{server}\n{nonce}").into_bytes()
}

/// Prova, numa conexão, de que sou o dono da minha chave (o outro lado mandou o desafio `nonce`).
pub fn assinar_sessao(chave: &[u8; 32], server: &str, nonce: &str) -> String {
    assinar(chave, &texto_sessao(server, nonce))
}

/// Confere a prova do outro lado. Membro sem chave conhecida ainda (quem acabou de entrar) volta `false`: a conexão
/// segue, mas ele não recebe canais privados nem mensagens diretas nessa rodada.
pub fn confere_sessao(c: &Connection, server: &str, membro: &str, nonce: &str, sig: &str) -> Result<bool, String> {
    Ok(match chave_de(c, server, membro)? {
        Some(pk) => verificar(&pk, &texto_sessao(server, nonce), sig),
        None => false,
    })
}

fn chave_de(c: &Connection, server: &str, membro: &str) -> Result<Option<String>, String> {
    c.query_row("SELECT pubkey FROM ar_keys WHERE server=?1 AND member=?2", params![server, membro], |r| r.get(0)).optional().map_err(es)
}

// ---------------------------------------------------------------- escopo e registro local

/// Escopo de um canal: o próprio id para privado e mensagem direta; "" para canal público.
pub fn escopo_de_canal(c: &Connection, canal: &str) -> Result<String, String> {
    let tipo: Option<String> = c.query_row("SELECT kind FROM ar_channels WHERE id=?1", [canal], |r| r.get(0)).optional().map_err(es)?;
    Ok(match tipo.as_deref() {
        Some("public") | None => String::new(),
        Some(_) => canal.to_string(),
    })
}

/// Grava um evento meu (ainda sem assinatura: a rede assina quando a chave estiver disponível, `assinar_pendentes`).
pub fn registrar(c: &Connection, server: &str, kind: &str, channel: Option<&str>, scope: &str, body: Value) -> Result<Evento, String> {
    let me = eu(c).map_err(es)?;
    let seq: i64 = c.query_row("SELECT COALESCE(MAX(seq), 0) + 1 FROM ar_events WHERE server=?1 AND author=?2 AND scope=?3", params![server, me, scope], |r| r.get(0)).map_err(es)?;
    // horário estritamente crescente nos meus eventos: duas edições no mesmo milissegundo não empatam no "último vence"
    let mut ultimo: i64 = c.query_row("SELECT COALESCE(MAX(ts), 0) FROM ar_events WHERE author=?1", [&me], |r| r.get(0)).map_err(es)?;
    if kind == "fluxo" {
        // quem edita depois de ver a mudança do outro vence, mesmo com o relógio daqui atrasado
        let visto: i64 = c.query_row("SELECT COALESCE(MAX(ts), 0) FROM ar_events WHERE server=?1 AND scope=?2", params![server, scope], |r| r.get(0)).map_err(es)?;
        ultimo = ultimo.max(visto);
    }
    let e = Evento {
        id: novo_id(),
        server: server.to_string(),
        author: me,
        scope: scope.to_string(),
        seq,
        ts: agora_ms().max(ultimo + 1),
        kind: kind.to_string(),
        body: body.to_string(),
        channel: channel.map(String::from),
        sig: None,
    };
    inserir(c, &e, 1)?;
    Ok(e)
}

fn inserir(c: &Connection, e: &Evento, applied: i64) -> Result<(), String> {
    c.execute(
        "INSERT INTO ar_events(id, server, author, scope, seq, ts, kind, body, channel, sig, applied) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![e.id, e.server, e.author, e.scope, e.seq, e.ts, e.kind, e.body, e.channel, e.sig, applied],
    )
    .map_err(es)?;
    Ok(())
}

/// Aplica um evento meu que acabou de ser validado pela função de cima (falhar aqui é erro do programa).
pub fn aplicar_local(c: &Connection, e: &Evento) -> Result<(), String> {
    match aplicar(c, e)? {
        Estado::Feito => Ok(()),
        _ => Err("Não foi possível gravar a alteração.".into()),
    }
}

/// Assina os meus eventos ainda sem assinatura.
pub fn assinar_pendentes(c: &Connection, chave: &[u8; 32]) -> Result<usize, String> {
    let me = eu(c).map_err(es)?;
    let lista = eventos(c, "SELECT id, server, author, scope, seq, ts, kind, body, channel, sig FROM ar_events WHERE author=?1 AND sig IS NULL", &[&me])?;
    for e in &lista {
        c.execute("UPDATE ar_events SET sig=?2 WHERE id=?1", params![e.id, assinar(chave, &bytes_assinados(e))]).map_err(es)?;
    }
    Ok(lista.len())
}

/// Garante que o servidor conhece a minha chave pública e o meu nome atual (evento `member`).
pub fn garantir_membro(c: &Connection, server: &str, chave: &[u8; 32]) -> Result<(), String> {
    let me = eu(c).map_err(es)?;
    let pk = publica(chave);
    if let Some(k) = chave_de(c, server, &me)? {
        if k != pk {
            return Err("A chave do Arauto deste computador mudou (o Cofre foi recriado?). Saia e entre de novo neste servidor.".into());
        }
    }
    let nome: String = c.query_row("SELECT name FROM ar_members WHERE server=?1 AND id=?2", params![server, me], |r| r.get(0)).optional().map_err(es)?.unwrap_or_else(|| "Você".into());
    let corpo = perfil::corpo(&nome, &pk, &perfil::meu(c, server)?);
    let ultimo: Option<String> =
        c.query_row("SELECT body FROM ar_events WHERE server=?1 AND author=?2 AND kind='member' ORDER BY ts DESC LIMIT 1", params![server, me], |r| r.get(0)).optional().map_err(es)?;
    if ultimo.and_then(|b| serde_json::from_str::<Value>(&b).ok()).as_ref() != Some(&corpo) {
        let e = registrar(c, server, "member", None, "", corpo)?;
        aplicar_local(c, &e)?;
    }
    Ok(())
}

// ---------------------------------------------------------------- aplicar (local e recebido)

/// "O último a escrever vence": devolve true (e guarda) se este evento é mais novo que o último que mexeu no campo.
fn vence(c: &Connection, obj: &str, campo: &str, e: &Evento) -> Result<bool, String> {
    let atual: Option<(i64, String)> = c.query_row("SELECT ts, author FROM ar_lww WHERE obj=?1 AND field=?2", params![obj, campo], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(es)?;
    let novo = match &atual {
        None => true,
        Some((t, a)) => (e.ts, e.author.as_str()) > (*t, a.as_str()),
    };
    if novo {
        c.execute("INSERT OR REPLACE INTO ar_lww(obj, field, ts, author) VALUES(?1, ?2, ?3, ?4)", params![obj, campo, e.ts, e.author]).map_err(es)?;
    }
    Ok(novo)
}

fn membro_de(c: &Connection, canal: &str, membro: &str) -> Result<bool, String> {
    let n: i64 = c.query_row("SELECT COUNT(*) FROM ar_channel_members WHERE channel=?1 AND member=?2", params![canal, membro], |r| r.get(0)).map_err(es)?;
    Ok(n > 0)
}

/// Dados do canal do evento: (servidor, tipo). `None` = ainda não chegou.
fn canal(c: &Connection, id: &str) -> Result<Option<(String, String)>, String> {
    c.query_row("SELECT server, kind FROM ar_channels WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(es)
}

/// O escopo declarado bate com o canal? (privado e DM: o id do canal; público: vazio)
fn escopo_certo(e: &Evento, id: &str, tipo: &str) -> bool {
    if tipo == "public" {
        e.scope.is_empty()
    } else {
        e.scope == id
    }
}

fn nome_membro(s: &str) -> String {
    let n: String = s.chars().filter(|c| !c.is_control()).take(60).collect::<String>().trim().to_string();
    if n.is_empty() {
        "Alguém".into()
    } else {
        n
    }
}

/// Aplica um evento às tabelas do Arauto. Idempotente: aplicar duas vezes dá no mesmo.
pub fn aplicar(c: &Connection, e: &Evento) -> Result<Estado, String> {
    use Estado::*;
    let Ok(b) = serde_json::from_str::<Value>(&e.body) else { return Ok(Recusado) };
    let txt = |k: &str| b.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    let srv: i64 = c.query_row("SELECT COUNT(*) FROM ar_servers WHERE id=?1", [&e.server], |r| r.get(0)).map_err(es)?;
    if e.kind != "server" && srv == 0 {
        return Ok(Pendente);
    }
    let me = eu(c).map_err(es)?;
    match e.kind.as_str() {
        "server" => {
            let Ok(nome) = nome_servidor(&txt("name")) else { return Ok(Recusado) };
            let criado = b.get("created").and_then(Value::as_i64).unwrap_or(e.ts);
            c.execute("INSERT OR IGNORE INTO ar_servers(id, name, created) VALUES(?1, ?2, ?3)", params![e.server, nome, criado]).map_err(es)?;
            c.execute("UPDATE ar_servers SET created=MIN(created, ?2) WHERE id=?1", params![e.server, criado]).map_err(es)?;
            if vence(c, &e.server, "name", e)? {
                c.execute("UPDATE ar_servers SET name=?2 WHERE id=?1", params![e.server, nome]).map_err(es)?;
            }
            for campo in ["icon", "color", "description"] {
                if b.get(campo).is_some() && vence(c, &e.server, campo, e)? {
                    perfil::guardar_cara(c, &e.server, campo, &b)?;
                }
            }
        }
        "member" => {
            let pk = txt("pubkey");
            if de_hex::<32>(&pk).is_none() {
                return Ok(Recusado);
            }
            match chave_de(c, &e.server, &e.author)? {
                Some(k) if k != pk => return Ok(Recusado), // a primeira chave vista para este membro vale (TOFU)
                Some(_) => {}
                None => {
                    c.execute("INSERT INTO ar_keys(server, member, pubkey) VALUES(?1, ?2, ?3)", params![e.server, e.author, pk]).map_err(es)?;
                }
            }
            let nome = nome_membro(&txt("name"));
            c.execute("INSERT OR IGNORE INTO ar_members(server, id, name, joined) VALUES(?1, ?2, ?3, ?4)", params![e.server, e.author, nome, e.ts]).map_err(es)?;
            if vence(c, &format!("{}/{}", e.server, e.author), "name", e)? {
                c.execute("UPDATE ar_members SET name=?3 WHERE server=?1 AND id=?2", params![e.server, e.author, nome]).map_err(es)?;
                perfil::guardar(c, &e.server, &e.author, &perfil::de_evento(&b))?;
            }
        }
        "channel" => {
            let id = txt("id");
            let tipo = txt("kind");
            if !id_ok(&id) || e.channel.as_deref() != Some(id.as_str()) || !["public", "private", "dm"].contains(&tipo.as_str()) || !escopo_certo(e, &id, &tipo) {
                return Ok(Recusado);
            }
            if let Some((s, _)) = canal(c, &id)? {
                return Ok(if s == e.server { Feito } else { Recusado });
            }
            let nome = if tipo == "dm" {
                String::new()
            } else {
                match nome_canal(&txt("name")) {
                    Ok(n) => n,
                    Err(_) => return Ok(Recusado),
                }
            };
            let topico: String = txt("topic").chars().filter(|c| !c.is_control()).take(250).collect();
            let criado = b.get("created").and_then(Value::as_i64).unwrap_or(e.ts);
            let lido = if e.author == me { criado } else { 0 };
            c.execute(
                "INSERT INTO ar_channels(id, server, name, kind, topic, created, last_read) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![id, e.server, nome, tipo, topico.trim(), criado, lido],
            )
            .map_err(es)?;
            if tipo != "public" {
                let mut ms: Vec<String> =
                    b.get("members").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).filter(|x| id_ok(x)).take(64).map(String::from).collect()).unwrap_or_default();
                if !ms.contains(&e.author) {
                    ms.push(e.author.clone());
                }
                for m in ms {
                    c.execute("INSERT OR IGNORE INTO ar_channel_members(channel, member) VALUES(?1, ?2)", params![id, m]).map_err(es)?;
                }
            }
        }
        "channel_update" => {
            let id = e.channel.clone().unwrap_or_default();
            let Some((s, tipo)) = canal(c, &id)? else { return Ok(Pendente) };
            if s != e.server || !escopo_certo(e, &id, &tipo) || (tipo != "public" && !membro_de(c, &id, &e.author)?) {
                return Ok(Recusado);
            }
            if let Some(n) = b.get("name").and_then(Value::as_str) {
                if tipo != "dm" {
                    if let Ok(n) = nome_canal(n) {
                        if vence(c, &id, "name", e)? {
                            c.execute("UPDATE ar_channels SET name=?2 WHERE id=?1", params![id, n]).map_err(es)?;
                        }
                    }
                }
            }
            if let Some(t) = b.get("topic").and_then(Value::as_str) {
                let t: String = t.chars().filter(|c| !c.is_control()).take(250).collect();
                if vence(c, &id, "topic", e)? {
                    c.execute("UPDATE ar_channels SET topic=?2 WHERE id=?1", params![id, t.trim()]).map_err(es)?;
                }
            }
            if let Some(a) = b.get("archived").and_then(Value::as_bool) {
                if vence(c, &id, "archived", e)? {
                    c.execute("UPDATE ar_channels SET archived=?2 WHERE id=?1", params![id, a as i64]).map_err(es)?;
                }
            }
        }
        "msg" => {
            let id = txt("id");
            let k = e.channel.clone().unwrap_or_default();
            if !id_ok(&id) {
                return Ok(Recusado);
            }
            let Some((s, tipo)) = canal(c, &k)? else { return Ok(Pendente) };
            if s != e.server || !escopo_certo(e, &k, &tipo) || (tipo != "public" && !membro_de(c, &k, &e.author)?) {
                return Ok(Recusado);
            }
            let ja: Option<String> = c.query_row("SELECT author FROM ar_messages WHERE id=?1", [&id], |r| r.get(0)).optional().map_err(es)?;
            if let Some(a) = ja {
                return Ok(if a == e.author { Feito } else { Recusado });
            }
            let Ok(texto) = texto_ok(&txt("text")) else { return Ok(Recusado) };
            let pai = b.get("parent").and_then(Value::as_str).filter(|p| id_ok(p)).map(String::from);
            if let Some(p) = &pai {
                let r: Option<(String, Option<String>)> = c.query_row("SELECT channel, parent FROM ar_messages WHERE id=?1", [p], |r| Ok((r.get(0)?, r.get(1)?))).optional().map_err(es)?;
                match r {
                    None => return Ok(Pendente),
                    Some((ch, pp)) if ch != k || pp.is_some() => return Ok(Recusado),
                    Some(_) => {}
                }
            }
            let ts = b.get("ts").and_then(Value::as_i64).unwrap_or(e.ts);
            let busca = normalizar(&texto_legivel(c, &e.server, &texto).map_err(es)?);
            c.execute("INSERT INTO ar_messages(id, channel, author, parent, text, busca, ts) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)", params![id, k, e.author, pai, texto, busca, ts])
                .map_err(es)?;
            gravar_mencoes(c, &e.server, &id, &texto)?;
        }
        "edit" | "delete" | "react" => {
            let id = txt("id");
            let r: Option<(String, String, i64)> =
                c.query_row("SELECT channel, author, deleted FROM ar_messages WHERE id=?1", [&id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional().map_err(es)?;
            let Some((k, autor, apagada)) = r else { return Ok(Pendente) };
            if e.channel.as_deref() != Some(k.as_str()) {
                return Ok(Recusado);
            }
            let Some((s, tipo)) = canal(c, &k)? else { return Ok(Pendente) };
            if s != e.server || !escopo_certo(e, &k, &tipo) {
                return Ok(Recusado);
            }
            match e.kind.as_str() {
                "edit" => {
                    if autor != e.author {
                        return Ok(Recusado);
                    }
                    if apagada != 0 {
                        return Ok(Feito);
                    }
                    let Ok(texto) = texto_ok(&txt("text")) else { return Ok(Recusado) };
                    if vence(c, &id, "text", e)? {
                        let busca = normalizar(&texto_legivel(c, &e.server, &texto).map_err(es)?);
                        c.execute("UPDATE ar_messages SET text=?2, busca=?3, edited=?4 WHERE id=?1", params![id, texto, busca, e.ts]).map_err(es)?;
                        gravar_mencoes(c, &e.server, &id, &texto)?;
                    }
                }
                "delete" => {
                    if autor != e.author {
                        return Ok(Recusado);
                    }
                    c.execute("UPDATE ar_messages SET deleted=1, text='', busca='' WHERE id=?1", [&id]).map_err(es)?;
                    c.execute("DELETE FROM ar_reactions WHERE message=?1", [&id]).map_err(es)?;
                    c.execute("DELETE FROM ar_mentions WHERE message=?1", [&id]).map_err(es)?;
                }
                _ => {
                    if tipo != "public" && !membro_de(c, &k, &e.author)? {
                        return Ok(Recusado);
                    }
                    let Ok(emoji) = emoji_ok(&txt("emoji")) else { return Ok(Recusado) };
                    let on = b.get("on").and_then(Value::as_bool).unwrap_or(true);
                    if vence(c, &format!("{id}/{}/{emoji}", e.author), "on", e)? {
                        if on && apagada == 0 {
                            c.execute("INSERT OR IGNORE INTO ar_reactions(message, member, emoji) VALUES(?1, ?2, ?3)", params![id, e.author, emoji]).map_err(es)?;
                        } else {
                            c.execute("DELETE FROM ar_reactions WHERE message=?1 AND member=?2 AND emoji=?3", params![id, e.author, emoji]).map_err(es)?;
                        }
                    }
                }
            }
        }
        "fluxo" => return crate::fluxo_rede::aplicar(c, e, &b),
        _ => return Ok(Recusado),
    }
    Ok(Feito)
}

// ---------------------------------------------------------------- receber da rede

#[derive(Debug, PartialEq)]
enum Verif {
    Ok,
    Desconhecida,
    Falsa,
}

fn forma_ok(e: &Evento, server: &str) -> bool {
    e.server == server
        && id_ok(&e.id)
        && id_ok(&e.author)
        && e.seq > 0
        && e.seq < (1 << 40)
        && TIPOS.contains(&e.kind.as_str())
        && e.body.len() <= MAX_CORPO
        && (e.kind != "fluxo" || e.ts < MAX_TS)
        && (e.scope.is_empty() || id_ok(&e.scope))
        && e.channel.as_deref().map_or(true, id_ok)
        && e.sig.as_deref().is_some_and(|s| s.len() == 128)
}

fn verificacao(c: &Connection, e: &Evento) -> Result<Verif, String> {
    let sig = e.sig.as_deref().unwrap_or("");
    let pk = if e.kind == "member" {
        let b: Value = serde_json::from_str(&e.body).unwrap_or(Value::Null);
        let p = b["pubkey"].as_str().unwrap_or("").to_string();
        if let Some(k) = chave_de(c, &e.server, &e.author)? {
            if k != p {
                return Ok(Verif::Falsa);
            }
        }
        p
    } else {
        match chave_de(c, &e.server, &e.author)? {
            Some(k) => k,
            None => return Ok(Verif::Desconhecida),
        }
    };
    Ok(if verificar(&pk, &bytes_assinados(e), sig) { Verif::Ok } else { Verif::Falsa })
}

fn eventos(c: &Connection, sql: &str, args: &[&dyn rusqlite::ToSql]) -> Result<Vec<Evento>, String> {
    let mut st = c.prepare(sql).map_err(es)?;
    let v = st
        .query_map(args, |r| {
            Ok(Evento { id: r.get(0)?, server: r.get(1)?, author: r.get(2)?, scope: r.get(3)?, seq: r.get(4)?, ts: r.get(5)?, kind: r.get(6)?, body: r.get(7)?, channel: r.get(8)?, sig: r.get(9)? })
        })
        .map_err(es)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(es)?;
    Ok(v)
}

/// Recebe eventos de outro membro: confere forma e assinatura, guarda e aplica. Evento de quem ainda não tem chave
/// conhecida fica guardado, pendente, até o `member` dele chegar. Devolve quantos foram aplicados.
pub fn receber(c: &Connection, server: &str, lista: &[Evento]) -> Result<usize, String> {
    let tx = c.unchecked_transaction().map_err(es)?;
    for e in lista.iter().take(5000) {
        if !forma_ok(e, server) {
            continue;
        }
        let ja: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM ar_events WHERE id=?1 OR (server=?2 AND author=?3 AND scope=?4 AND seq=?5)",
                params![e.id, e.server, e.author, e.scope, e.seq],
                |r| r.get(0),
            )
            .map_err(es)?;
        if ja > 0 || verificacao(&tx, e)? == Verif::Falsa {
            continue;
        }
        inserir(&tx, e, 0)?;
    }
    let n = processar_pendentes(&tx, server)?;
    crate::fluxo_rede::projetar_mudados(&tx)?;
    tx.commit().map_err(es)?;
    Ok(n)
}

fn processar_pendentes(c: &Connection, server: &str) -> Result<usize, String> {
    let mut total = 0;
    loop {
        let pend = eventos(c, "SELECT id, server, author, scope, seq, ts, kind, body, channel, sig FROM ar_events WHERE server=?1 AND applied=0 ORDER BY ts, author, seq", &[&server])?;
        let mut feitos = 0;
        for e in &pend {
            match verificacao(c, e)? {
                Verif::Desconhecida => continue,
                Verif::Falsa => {
                    c.execute("DELETE FROM ar_events WHERE id=?1", [&e.id]).map_err(es)?;
                }
                Verif::Ok => match aplicar(c, e)? {
                    Estado::Feito => {
                        c.execute("UPDATE ar_events SET applied=1 WHERE id=?1", [&e.id]).map_err(es)?;
                        feitos += 1;
                    }
                    Estado::Recusado => {
                        c.execute("UPDATE ar_events SET applied=2 WHERE id=?1", [&e.id]).map_err(es)?;
                    }
                    Estado::Pendente => {}
                },
            }
        }
        total += feitos;
        if feitos == 0 {
            return Ok(total);
        }
    }
}

// ---------------------------------------------------------------- o que mandar na sincronização

/// O que eu tenho: para cada "autor\tescopo", até onde a sequência está completa.
pub fn vetor(c: &Connection, server: &str) -> Result<HashMap<String, i64>, String> {
    // Só a parte contínua da sequência (1, 2, 3… sem buracos) conta como "já tenho": um evento com seq
    // adiantada (ex.: 900, mesmo recusado) não pode esconder os que faltam antes dele.
    let mut st = c.prepare("SELECT author, scope, seq FROM ar_events WHERE server=?1 ORDER BY author, scope, seq").map_err(es)?;
    let linhas = st
        .query_map([server], |r| Ok((format!("{}\t{}", r.get::<_, String>(0)?, r.get::<_, String>(1)?), r.get::<_, i64>(2)?)))
        .map_err(es)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(es)?;
    Ok(prefixo_continuo(linhas))
}

/// (chave, seq) em ordem → maior n de cada chave tal que 1..=n estão todos presentes.
fn prefixo_continuo(linhas: Vec<(String, i64)>) -> HashMap<String, i64> {
    let mut v: HashMap<String, i64> = HashMap::new();
    let mut parado: std::collections::HashSet<String> = std::collections::HashSet::new();
    for (k, seq) in linhas {
        if parado.contains(&k) {
            continue;
        }
        let atual = v.get(&k).copied().unwrap_or(0);
        if seq == atual + 1 {
            v.insert(k, seq);
        } else if seq > atual + 1 {
            v.entry(k.clone()).or_insert(atual);
            parado.insert(k);
        }
    }
    v
}

/// Eventos assinados que o outro lado não tem. Escopo privado só vai para `membro` autenticado que participa do canal.
/// Devolve também se faltou mandar algo (limite de quantidade ou de ~4 MB): a sincronização faz outra rodada.
pub fn para_enviar(c: &Connection, server: &str, dele: &HashMap<String, i64>, membro: Option<&str>, limite: usize) -> Result<(Vec<Evento>, bool), String> {
    let meu = vetor(c, server)?;
    let mut out: Vec<Evento> = Vec::new();
    let (mut bytes, mut mais) = (0usize, false);
    for (k, max) in &meu {
        let tem = dele.get(k).copied().unwrap_or(0);
        if *max <= tem {
            continue;
        }
        let (autor, escopo) = k.split_once('\t').unwrap_or((k.as_str(), ""));
        let mut so = String::new();
        if !escopo.is_empty() {
            let Some(m) = membro else { continue };
            if !membro_de(c, escopo, m)? {
                // quadro do Fluxo: qualquer membro do servidor; encerrado, só o aviso de fim
                match crate::fluxo_rede::envio(c, server, escopo)? {
                    crate::fluxo_rede::Envio::Nada => continue,
                    crate::fluxo_rede::Envio::Tudo => {}
                    crate::fluxo_rede::Envio::SoFim(id) => so = id,
                }
            }
        }
        if out.len() >= limite || bytes >= MAX_LOTE_BYTES {
            mais = true;
            break;
        }
        let lista = eventos(
            c,
            "SELECT id, server, author, scope, seq, ts, kind, body, channel, sig FROM ar_events
             WHERE server=?1 AND author=?2 AND scope=?3 AND seq>?4 AND sig IS NOT NULL AND (?5='' OR id=?5) ORDER BY seq",
            &[&server, &autor, &escopo, &tem, &so],
        )?;
        for e in lista {
            if out.len() >= limite || bytes >= MAX_LOTE_BYTES {
                mais = true;
                break;
            }
            bytes += e.body.len() + 300;
            out.push(e);
        }
    }
    out.sort_by(|a, b| (a.ts, &a.author, a.seq).cmp(&(b.ts, &b.author, b.seq)));
    Ok((out, mais))
}

/// Número que muda sempre que entra um evento no servidor (vai no farol: quem vê o número mudar sincroniza).
pub fn marca(c: &Connection, server: &str) -> Result<i64, String> {
    c.query_row("SELECT COUNT(*) FROM ar_events WHERE server=?1", [server], |r| r.get(0)).map_err(es)
}

// ---------------------------------------------------------------- servidores na rede

pub fn marcar_em_rede(c: &Connection, server: &str) -> Result<(), String> {
    c.execute("INSERT OR REPLACE INTO ar_settings(key, value) VALUES(?1, '1')", [format!("rede:{server}")]).map_err(es)?;
    Ok(())
}

pub fn em_rede(c: &Connection, server: &str) -> Result<bool, String> {
    let n: i64 = c.query_row("SELECT COUNT(*) FROM ar_settings WHERE key=?1", [format!("rede:{server}")], |r| r.get(0)).map_err(es)?;
    Ok(n > 0)
}

pub fn servidores_em_rede(c: &Connection) -> Result<Vec<String>, String> {
    let mut st = c.prepare("SELECT substr(key, 6) FROM ar_settings WHERE key LIKE 'rede:%'").map_err(es)?;
    let v = st.query_map([], |r| r.get(0)).map_err(es)?.collect::<Result<Vec<String>, _>>().map_err(es)?;
    Ok(v)
}

/// Entrada por convite: o servidor aparece como "Entrando…" até a primeira sincronização trazer o nome e os canais.
pub fn entrar(c: &Connection, server: &str, nome: &str) -> Result<(), String> {
    if !id_ok(server) {
        return Err("Convite inválido.".into());
    }
    let me = eu(c).map_err(es)?;
    let agora = agora_ms();
    let n = if nome.trim().is_empty() { "Você" } else { nome.trim() };
    c.execute("INSERT OR IGNORE INTO ar_servers(id, name, created) VALUES(?1, 'Entrando…', ?2)", params![server, agora]).map_err(es)?;
    c.execute("INSERT OR IGNORE INTO ar_members(server, id, name, joined) VALUES(?1, ?2, ?3, ?4)", params![server, me, n, agora]).map_err(es)?;
    marcar_em_rede(c, server)
}

/// Apaga deste computador o registro do servidor (os outros membros continuam com a cópia deles).
pub fn esquecer_servidor(c: &Connection, server: &str) -> Result<(), String> {
    c.execute("DELETE FROM ar_events WHERE server=?1", [server]).map_err(es)?;
    c.execute("DELETE FROM ar_keys WHERE server=?1", [server]).map_err(es)?;
    c.execute("DELETE FROM ar_settings WHERE key IN (?1, ?2)", [format!("rede:{server}"), format!("perfil:{server}")]).map_err(es)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use crate::arauto::{abrir_dm, criar_canal, criar_servidor, editar, enviar, mensagens, reagir, visao, visao_servidor, SCHEMA as BASE};

    fn banco() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        c.execute_batch(BASE).unwrap();
        c.execute_batch(crate::fluxo::SCHEMA).unwrap();
        c.execute_batch(crate::fluxo_rede::SCHEMA).unwrap();
        c
    }

    /// Uma rodada de sincronização entre dois bancos, nos dois sentidos, como a rede faz.
    fn sinc(a: &Connection, ka: &[u8; 32], b: &Connection, kb: &[u8; 32], s: &str) {
        assinar_pendentes(a, ka).unwrap();
        assinar_pendentes(b, kb).unwrap();
        let (ma, mb) = (eu(a).unwrap(), eu(b).unwrap());
        for _ in 0..3 {
            let (pa, _) = para_enviar(a, s, &vetor(b, s).unwrap(), Some(&mb), 1000).unwrap();
            receber(b, s, &pa).unwrap();
            let (pb, _) = para_enviar(b, s, &vetor(a, s).unwrap(), Some(&ma), 1000).unwrap();
            receber(a, s, &pb).unwrap();
        }
    }

    #[test]
    fn vetor_so_conta_sequencia_continua() {
        let l = |v: &[(&str, i64)]| v.iter().map(|(k, s)| (k.to_string(), *s)).collect::<Vec<_>>();
        let v = prefixo_continuo(l(&[("a", 1), ("a", 2), ("a", 3), ("b", 1), ("b", 900), ("c", 2)]));
        assert_eq!(v.get("a"), Some(&3));
        assert_eq!(v.get("b"), Some(&1), "o 900 adiantado não conta");
        assert_eq!(v.get("c"), Some(&0), "sem o 1, nada conta");
    }

    #[test]
    fn assinatura_e_hex() {
        let k: [u8; 32] = rand::random();
        let pk = publica(&k);
        let s = assinar(&k, b"oi");
        assert!(verificar(&pk, b"oi", &s));
        assert!(!verificar(&pk, b"oi!", &s));
        assert!(!verificar(&pk, b"oi", &s.replace('a', "b").replace('0', "1")));
        assert_eq!(de_hex::<2>("0aff"), Some([10, 255]));
        assert!(de_hex::<2>("0g00").is_none() && de_hex::<2>("00").is_none());
    }

    #[test]
    fn dois_computadores_convergem_e_falsificacao_e_recusada() {
        let (a, b) = (banco(), banco());
        let (ka, kb): ([u8; 32], [u8; 32]) = (rand::random(), rand::random());
        let s = criar_servidor(&a, "Equipe", "Ana").unwrap();
        garantir_membro(&a, &s, &ka).unwrap();
        // Bruno entra pelo convite
        entrar(&b, &s, "Bruno").unwrap();
        garantir_membro(&b, &s, &kb).unwrap();
        sinc(&a, &ka, &b, &kb, &s);
        let vb = visao_servidor(&b, &s).unwrap();
        assert_eq!(vb.server.name, "Equipe", "nome chegou e venceu o 'Entrando…'");
        assert_eq!(vb.channels.iter().map(|k| k.name.as_str()).collect::<Vec<_>>(), vec!["geral"]);
        assert_eq!(vb.members.len(), 2);
        assert_eq!(visao_servidor(&a, &s).unwrap().members.len(), 2);
        // Bruno escreve mencionando Ana; Ana recebe com menção
        let (ma, mb) = (eu(&a).unwrap(), eu(&b).unwrap());
        let geral = vb.channels[0].id.clone();
        enviar(&b, &geral, &format!("oi <@{ma}>"), None).unwrap();
        sinc(&a, &ka, &b, &kb, &s);
        let s0 = &visao(&a).unwrap().servers[0];
        assert_eq!((s0.unread, s0.mentions), (1, 1));
        // Ana edita a dela; Bruno vê a edição
        let m = enviar(&a, &geral, "rascunho", None).unwrap();
        editar(&a, &m.id, "versão final").unwrap();
        sinc(&a, &ka, &b, &kb, &s);
        assert!(mensagens(&b, &geral, None).unwrap().iter().any(|x| x.id == m.id && x.text == "versão final" && x.edited.is_some()));
        // Bruno tenta editar a mensagem da Ana se passando por ela: assinatura não confere, nada muda
        let mut falsa = Evento {
            id: novo_id(),
            server: s.clone(),
            author: ma.clone(),
            scope: String::new(),
            seq: 999,
            ts: agora_ms() + 60_000,
            kind: "edit".into(),
            body: json!({ "id": m.id, "text": "hackeado" }).to_string(),
            channel: Some(geral.clone()),
            sig: None,
        };
        falsa.sig = Some(assinar(&kb, &bytes_assinados(&falsa)));
        receber(&a, &s, &[falsa.clone()]).unwrap();
        assert!(mensagens(&a, &geral, None).unwrap().iter().any(|x| x.id == m.id && x.text == "versão final"));
        // e assinando com a própria chave, mas editando a mensagem de outra pessoa: recusado
        let mut dele = falsa.clone();
        dele.author = mb.clone();
        dele.id = novo_id();
        dele.seq = 900;
        dele.sig = Some(assinar(&kb, &bytes_assinados(&dele)));
        receber(&a, &s, &[dele]).unwrap();
        assert!(mensagens(&a, &geral, None).unwrap().iter().any(|x| x.id == m.id && x.text == "versão final"));
        // reações convergem: põe e tira
        reagir(&b, &m.id, "👍").unwrap();
        sinc(&a, &ka, &b, &kb, &s);
        let r = mensagens(&a, &geral, None).unwrap().into_iter().find(|x| x.id == m.id).unwrap();
        assert_eq!(r.reactions.len(), 1);
        reagir(&b, &m.id, "👍").unwrap();
        sinc(&a, &ka, &b, &kb, &s);
        assert!(mensagens(&a, &geral, None).unwrap().into_iter().find(|x| x.id == m.id).unwrap().reactions.is_empty());
        // DM entre os dois chega; canal privado só da Ana não vai para o Bruno
        let dm = abrir_dm(&a, &s, std::slice::from_ref(&mb)).unwrap();
        enviar(&a, &dm, "só para você", None).unwrap();
        let so_ana = criar_canal(&a, &s, "diretoria", true, "", &[]).unwrap();
        enviar(&a, &so_ana, "segredo", None).unwrap();
        sinc(&a, &ka, &b, &kb, &s);
        let vb = visao_servidor(&b, &s).unwrap();
        assert!(vb.channels.iter().any(|k| k.id == dm));
        let n: i64 = b.query_row("SELECT COUNT(*) FROM ar_channels WHERE id=?1", [&so_ana], |r| r.get(0)).unwrap();
        assert_eq!(n, 0, "canal privado não sai para quem não participa");
        let n: i64 = b.query_row("SELECT COUNT(*) FROM ar_events WHERE scope=?1", [&so_ana], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
        // nada pendente nem recusado depois de tudo
        let n: i64 = b.query_row("SELECT COUNT(*) FROM ar_events WHERE applied<>1", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
        assert_eq!(vetor(&a, &s).unwrap().get(&format!("{mb}\t")), vetor(&b, &s).unwrap().get(&format!("{mb}\t")));
    }

    #[test]
    fn sessao_e_eventos_sem_chave_ficam_pendentes() {
        let (a, b) = (banco(), banco());
        let (ka, kb): ([u8; 32], [u8; 32]) = (rand::random(), rand::random());
        let s = criar_servidor(&a, "Equipe", "Ana").unwrap();
        garantir_membro(&a, &s, &ka).unwrap();
        assinar_pendentes(&a, &ka).unwrap();
        entrar(&b, &s, "Bruno").unwrap();
        // chegam os eventos sem o `member` (o último): ficam pendentes
        let (todos, _) = para_enviar(&a, &s, &HashMap::new(), None, 1000).unwrap();
        let sem_membro: Vec<Evento> = todos.iter().filter(|e| e.kind != "member").cloned().collect();
        assert_eq!(receber(&b, &s, &sem_membro).unwrap(), 0);
        assert_eq!(receber(&b, &s, &todos).unwrap(), todos.len());
        // prova de sessão
        let ma = eu(&a).unwrap();
        assert!(confere_sessao(&b, &s, &ma, "n1", &assinar_sessao(&ka, &s, "n1")).unwrap());
        assert!(!confere_sessao(&b, &s, &ma, "n2", &assinar_sessao(&ka, &s, "n1")).unwrap());
        assert!(!confere_sessao(&b, &s, &ma, "n1", &assinar_sessao(&kb, &s, "n1")).unwrap());
        assert!(!confere_sessao(&b, &s, &eu(&b).unwrap(), "n1", "00").unwrap(), "membro sem chave conhecida");
        assert_eq!(servidores_em_rede(&b).unwrap(), vec![s.clone()]);
        assert!(em_rede(&b, &s).unwrap() && !em_rede(&a, &s).unwrap());
    }
}
