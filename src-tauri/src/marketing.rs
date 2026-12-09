//! Marketing do Hub (decisão #115): segmentos, e-mails em blocos, campanhas com teste A/B, envio por um provedor
//! de e-mail (Brevo) e eventos buscados só quando você pede. O público é a base do Hub (leads e contatos com e-mail).
//!
//! Regras que valem aqui:
//! - todo SQL é fixo; a regra do segmento vira SQL por uma lista fechada de campos e comparações, com valores
//!   sempre por parâmetro (`compilar`); nenhum texto do usuário vira pedaço de consulta;
//! - a chave do provedor só existe no Cofre (`marketing.brevo`); a interface nunca a recebe de volta;
//! - nenhum pedido de rede sem ação sua: enviar, enviar teste, agendar (dispara na hora marcada com o Excalibur
//!   aberto) e "Atualizar resultados". Não há webhook nem servidor;
//! - todo e-mail sai com o rodapé de descadastro (não removível) e o cabeçalho `List-Unsubscribe`; descadastro,
//!   spam e bounce permanente entram na lista de supressão e nunca mais recebem;
//! - todo texto entra escapado no HTML; imagens só `https://`; a prévia no app não carrega imagem remota.

use crate::bainha::comandos as segredos;
use crate::db::with;
use crate::mk_provedor::{self, Mensagem, Provedor};
use crate::state::{now_secs, AppState};
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS mk_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mk_segments(id INTEGER PRIMARY KEY, name TEXT NOT NULL, rule TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mk_emails(id INTEGER PRIMARY KEY, name TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', preheader TEXT NOT NULL DEFAULT '',
  blocks TEXT NOT NULL DEFAULT '[]', created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mk_campaigns(id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  segment INTEGER REFERENCES mk_segments(id) ON DELETE SET NULL,
  email_a INTEGER REFERENCES mk_emails(id) ON DELETE SET NULL, email_b INTEGER REFERENCES mk_emails(id) ON DELETE SET NULL,
  ab_pct INTEGER NOT NULL DEFAULT 0, winner TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'rascunho',
  scheduled INTEGER, started INTEGER, finished INTEGER, synced INTEGER, last_error TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mk_sends(id INTEGER PRIMARY KEY, campaign INTEGER NOT NULL REFERENCES mk_campaigns(id) ON DELETE CASCADE,
  variant TEXT NOT NULL, phase INTEGER NOT NULL DEFAULT 1, email TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', company TEXT NOT NULL DEFAULT '',
  lead_kind TEXT NOT NULL, lead_id INTEGER NOT NULL, message_id TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'fila',
  error TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS mk_sends_campaign ON mk_sends(campaign, status);
CREATE INDEX IF NOT EXISTS mk_sends_email ON mk_sends(email);
CREATE INDEX IF NOT EXISTS mk_sends_msg ON mk_sends(message_id);
CREATE TABLE IF NOT EXISTS mk_events(id INTEGER PRIMARY KEY, send INTEGER NOT NULL REFERENCES mk_sends(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, at INTEGER NOT NULL, url TEXT NOT NULL DEFAULT '', UNIQUE(send, kind, at, url));
CREATE INDEX IF NOT EXISTS mk_events_send ON mk_events(send, kind);
CREATE TABLE IF NOT EXISTS mk_unsubs(email TEXT PRIMARY KEY, at INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS mk_audit(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
";

const BREVO: &str = "https://api.brevo.com/v3";
const LOTE: usize = 4; // envios em paralelo
const MAX_BLOCOS: usize = 60;
const MAX_REGRA: usize = 60; // condições somadas em todos os grupos
const MAX_NIVEL: usize = 4;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn run<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    with(app, |c| Ok(f(c)))?
}

// ================================================================ segmentos: regra → SQL

/// Nó da regra: um grupo (`op` = "e" | "ou") com itens, ou uma condição.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum No {
    Grupo { op: String, itens: Vec<No> },
    Cond { campo: String, cmp: String, #[serde(default)] valor: String },
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Tipo {
    Texto,
    Lista,
    Data,
    SimNao,
    Campanha,
}

/// Campos que um segmento pode usar e a expressão SQL fixa de cada um (sobre a tabela derivada `aud`).
fn campo(nome: &str) -> Option<(&'static str, Tipo)> {
    Some(match nome {
        "tipo" => ("aud.kind", Tipo::Lista),
        "nome" => ("aud.name", Tipo::Texto),
        "email" => ("aud.email", Tipo::Texto),
        "dominio" => ("substr(aud.email, instr(aud.email, '@') + 1)", Tipo::Texto),
        "empresa" => ("aud.company", Tipo::Texto),
        "cidade" => ("aud.city", Tipo::Texto),
        "origem" => ("aud.source", Tipo::Lista),
        "status" => ("aud.status", Tipo::Lista),
        "criado" => ("aud.created", Tipo::Data),
        "oportunidade" => ("aud.has_opp", Tipo::SimNao),
        "recebeu" => ("EXISTS(SELECT 1 FROM mk_sends s WHERE s.email = aud.email AND s.status = 'enviado')", Tipo::SimNao),
        "abriu" => ("EXISTS(SELECT 1 FROM mk_sends s JOIN mk_events e ON e.send = s.id WHERE s.email = aud.email AND e.kind IN ('aberto','clique'))", Tipo::SimNao),
        "clicou" => ("EXISTS(SELECT 1 FROM mk_sends s JOIN mk_events e ON e.send = s.id WHERE s.email = aud.email AND e.kind = 'clique')", Tipo::SimNao),
        "abriu_campanha" => ("EXISTS(SELECT 1 FROM mk_sends s JOIN mk_events e ON e.send = s.id WHERE s.email = aud.email AND e.kind IN ('aberto','clique') AND s.campaign = ?)", Tipo::Campanha),
        "clicou_campanha" => ("EXISTS(SELECT 1 FROM mk_sends s JOIN mk_events e ON e.send = s.id WHERE s.email = aud.email AND e.kind = 'clique' AND s.campaign = ?)", Tipo::Campanha),
        _ => return None,
    })
}

fn like(v: &str) -> String {
    v.to_lowercase().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")
}

/// Data AAAA-MM-DD → segundos (meia-noite local).
fn dia(v: &str) -> Result<i64, String> {
    let d = chrono::NaiveDate::parse_from_str(v.trim(), "%Y-%m-%d").map_err(|_| format!("Data inválida: {v} (use AAAA-MM-DD)."))?;
    let t = d.and_hms_opt(0, 0, 0).ok_or("Data inválida.")?;
    Ok(t.and_local_timezone(chrono::Local).earliest().map(|x| x.timestamp()).unwrap_or_else(|| t.and_utc().timestamp()))
}

fn cond(campo_: &str, cmp: &str, valor: &str, agora: i64, args: &mut Vec<SqlValue>) -> Result<String, String> {
    let (expr, tipo) = campo(campo_).ok_or_else(|| format!("Campo desconhecido: {campo_}."))?;
    let txt = |args: &mut Vec<SqlValue>, v: String| args.push(SqlValue::Text(v));
    let s = match (tipo, cmp) {
        (Tipo::Texto, "igual") => { txt(args, valor.trim().to_lowercase()); format!("lower({expr}) = ?") }
        (Tipo::Texto, "diferente") => { txt(args, valor.trim().to_lowercase()); format!("lower({expr}) <> ?") }
        (Tipo::Texto, "contem") => { txt(args, format!("%{}%", like(valor.trim()))); format!("lower({expr}) LIKE ? ESCAPE '\\'") }
        (Tipo::Texto, "nao_contem") => { txt(args, format!("%{}%", like(valor.trim()))); format!("lower({expr}) NOT LIKE ? ESCAPE '\\'") }
        (Tipo::Texto, "comeca") => { txt(args, format!("{}%", like(valor.trim()))); format!("lower({expr}) LIKE ? ESCAPE '\\'") }
        (Tipo::Texto, "termina") => { txt(args, format!("%{}", like(valor.trim()))); format!("lower({expr}) LIKE ? ESCAPE '\\'") }
        (Tipo::Texto, "vazio") => format!("trim({expr}) = ''"),
        (Tipo::Texto, "nao_vazio") => format!("trim({expr}) <> ''"),
        (Tipo::Lista, "igual") => { txt(args, valor.trim().to_string()); format!("{expr} = ?") }
        (Tipo::Lista, "diferente") => { txt(args, valor.trim().to_string()); format!("{expr} <> ?") }
        (Tipo::Data, "antes") => { args.push(SqlValue::Integer(dia(valor)?)); format!("{expr} < ?") }
        (Tipo::Data, "depois") => { args.push(SqlValue::Integer(dia(valor)? + 86_400)); format!("{expr} >= ?") }
        (Tipo::Data, "ultimos_dias") => {
            let n: i64 = valor.trim().parse().ok().filter(|n| (1..=3650).contains(n)).ok_or("Número de dias inválido (1 a 3650).")?;
            args.push(SqlValue::Integer(agora - n * 86_400));
            format!("{expr} >= ?")
        }
        (Tipo::SimNao, "sim") => format!("({expr})"),
        (Tipo::SimNao, "nao") => format!("NOT ({expr})"),
        (Tipo::Campanha, "sim" | "nao") => {
            let id: i64 = valor.trim().parse().map_err(|_| "Escolha a campanha.".to_string())?;
            args.push(SqlValue::Integer(id));
            if cmp == "sim" { format!("({expr})") } else { format!("NOT ({expr})") }
        }
        _ => return Err(format!("Comparação “{cmp}” não vale para o campo {campo_}.")),
    };
    Ok(s)
}

fn compilar_no(no: &No, nivel: usize, conta: &mut usize, agora: i64, args: &mut Vec<SqlValue>) -> Result<String, String> {
    match no {
        No::Cond { campo, cmp, valor } => {
            *conta += 1;
            if *conta > MAX_REGRA {
                return Err(format!("Regra grande demais (até {MAX_REGRA} condições)."));
            }
            cond(campo, cmp, valor, agora, args)
        }
        No::Grupo { op, itens } => {
            if nivel > MAX_NIVEL {
                return Err(format!("Grupos aninhados demais (até {MAX_NIVEL} níveis)."));
            }
            let junta = match op.as_str() {
                "e" => " AND ",
                "ou" => " OR ",
                _ => return Err("Grupo deve ser E ou OU.".into()),
            };
            let partes = itens.iter().map(|i| compilar_no(i, nivel + 1, conta, agora, args)).collect::<Result<Vec<_>, _>>()?;
            Ok(if partes.is_empty() { "1".into() } else { format!("({})", partes.join(junta)) })
        }
    }
}

/// Regra → condição SQL (só texto fixo) e os valores dos parâmetros, na ordem.
pub fn compilar(no: &No, agora: i64) -> Result<(String, Vec<SqlValue>), String> {
    let mut args = Vec::new();
    let mut n = 0;
    let s = compilar_no(no, 0, &mut n, agora, &mut args)?;
    Ok((s, args))
}

/// Público: leads ainda não convertidos e contatos, com e-mail; quem está na supressão nunca entra.
const AUD: &str = "WITH aud AS (
  SELECT 'lead' AS kind, l.id AS id, l.name AS name, lower(trim(l.email)) AS email, l.company AS company, l.source AS source,
         l.status AS status, COALESCE(a.city, '') AS city, l.created AS created, (l.opp IS NOT NULL) AS has_opp
    FROM hub_leads l LEFT JOIN hub_accounts a ON a.id = l.account WHERE trim(l.email) <> '' AND l.status NOT IN ('convertido','descartado')
  UNION ALL
  SELECT 'contato', c.id, c.name, lower(trim(c.email)), COALESCE(a.name, ''), '', '', COALESCE(a.city, ''), c.created,
         EXISTS(SELECT 1 FROM hub_opps o WHERE o.contact = c.id)
    FROM hub_contacts c LEFT JOIN hub_accounts a ON a.id = c.account WHERE trim(c.email) <> ''
)";

#[derive(Debug, Clone, Serialize)]
pub struct Pessoa {
    pub kind: String,
    pub id: i64,
    pub name: String,
    pub email: String,
    pub company: String,
}

pub fn contar(c: &Connection, no: &No) -> Result<i64, String> {
    let (w, args) = compilar(no, now_secs() as i64)?;
    let sql = format!("{AUD} SELECT COUNT(DISTINCT aud.email) FROM aud WHERE {w} AND aud.email NOT IN (SELECT email FROM mk_unsubs)");
    c.query_row(&sql, params_from_iter(args), |r| r.get(0)).map_err(es)
}

/// Pessoas do segmento, uma por e-mail (o contato vence o lead com o mesmo e-mail).
pub fn publico(c: &Connection, no: &No, limite: Option<usize>) -> Result<Vec<Pessoa>, String> {
    let (w, args) = compilar(no, now_secs() as i64)?;
    let sql = format!(
        "{AUD} SELECT aud.kind, aud.id, aud.name, aud.email, aud.company FROM aud WHERE {w} AND aud.email NOT IN (SELECT email FROM mk_unsubs)
         ORDER BY aud.email, aud.kind, aud.id"
    );
    let mut st = c.prepare(&sql).map_err(es)?;
    let rows = st
        .query_map(params_from_iter(args), |r| Ok(Pessoa { kind: r.get(0)?, id: r.get(1)?, name: r.get(2)?, email: r.get(3)?, company: r.get(4)? }))
        .map_err(es)?;
    let mut out: Vec<Pessoa> = Vec::new();
    for p in rows {
        let p = p.map_err(es)?;
        if out.last().is_some_and(|u| u.email == p.email) || !email_ok(&p.email) {
            continue;
        }
        out.push(p);
        if limite.is_some_and(|l| out.len() >= l) {
            break;
        }
    }
    Ok(out)
}

fn email_ok(e: &str) -> bool {
    crate::hub::check_email(e).is_ok_and(|v| !v.is_empty())
}

// ================================================================ e-mail em blocos

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum Bloco {
    Titulo { texto: String },
    Texto { texto: String },
    Botao { texto: String, url: String },
    Imagem { url: String, #[serde(default)] alt: String },
    Divisor,
    Espaco,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Remetente {
    pub nome: String,
    pub email: String,
    pub endereco: String,
}

/// Dados de uma pessoa para as etiquetas `{{nome}}`, `{{primeiro_nome}}`, `{{empresa}}`, `{{email}}`.
#[derive(Debug, Clone, Default)]
pub struct Dados {
    pub nome: String,
    pub empresa: String,
    pub email: String,
}

pub const ETIQUETAS: &[&str] = &["nome", "primeiro_nome", "empresa", "email"];

/// Troca as etiquetas `{{x}}` ou `{{x|padrão}}` pelo valor (texto puro; o escape vem depois).
pub fn mesclar(s: &str, d: &Dados) -> String {
    let mut out = String::with_capacity(s.len());
    let mut resto = s;
    while let Some(i) = resto.find("{{") {
        out.push_str(&resto[..i]);
        let Some(j) = resto[i + 2..].find("}}") else {
            out.push_str(&resto[i..]);
            return out;
        };
        let dentro = &resto[i + 2..i + 2 + j];
        let (chave, padrao) = dentro.split_once('|').map(|(a, b)| (a.trim(), b.trim())).unwrap_or((dentro.trim(), ""));
        let v = match chave {
            "nome" => d.nome.trim().to_string(),
            "primeiro_nome" => d.nome.split_whitespace().next().unwrap_or("").to_string(),
            "empresa" => d.empresa.trim().to_string(),
            "email" => d.email.trim().to_string(),
            _ => format!("{{{{{dentro}}}}}"),
        };
        out.push_str(if v.is_empty() { padrao } else { &v });
        resto = &resto[i + 2 + j + 2..];
    }
    out.push_str(resto);
    out
}

/// Etiquetas usadas no texto que não existem (para avisar antes de enviar).
pub fn etiquetas_desconhecidas(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut resto = s;
    while let Some(i) = resto.find("{{") {
        let Some(j) = resto[i + 2..].find("}}") else { break };
        let chave = resto[i + 2..i + 2 + j].split('|').next().unwrap_or("").trim().to_string();
        if !ETIQUETAS.contains(&chave.as_str()) && !out.contains(&chave) {
            out.push(chave);
        }
        resto = &resto[i + 2 + j + 2..];
    }
    out
}

fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\'' => o.push_str("&#39;"),
            _ => o.push(ch),
        }
    }
    o
}

fn https(url: &str) -> Result<String, String> {
    let u = reqwest::Url::parse(url.trim()).map_err(|_| format!("Endereço inválido: {url}"))?;
    if u.scheme() != "https" || u.host_str().is_none() {
        return Err(format!("Use um endereço https:// ({url})."));
    }
    Ok(u.to_string())
}

pub(crate) fn mailto_descadastro(r: &Remetente) -> String {
    format!("mailto:{}?subject=Descadastrar", r.email.trim())
}

/// Confere o e-mail antes de salvar ou enviar.
pub fn validar(assunto: &str, blocos: &[Bloco]) -> Result<(), String> {
    if blocos.len() > MAX_BLOCOS {
        return Err(format!("E-mail com blocos demais (até {MAX_BLOCOS})."));
    }
    let mut textos = vec![assunto.to_string()];
    for b in blocos {
        match b {
            Bloco::Titulo { texto } | Bloco::Texto { texto } => textos.push(texto.clone()),
            Bloco::Botao { texto, url } => {
                textos.push(texto.clone());
                https(url)?;
            }
            Bloco::Imagem { url, .. } => {
                https(url)?;
            }
            _ => {}
        }
    }
    let ruins: Vec<String> = textos.iter().flat_map(|t| etiquetas_desconhecidas(t)).collect();
    if let Some(r) = ruins.first() {
        return Err(format!("Etiqueta desconhecida: {{{{{r}}}}}. Use {}.", ETIQUETAS.iter().map(|e| format!("{{{{{e}}}}}")).collect::<Vec<_>>().join(", ")));
    }
    Ok(())
}

pub struct Pronto {
    pub assunto: String,
    pub html: String,
    pub texto: String,
}

/// Monta o e-mail de uma pessoa. `previa` troca imagens remotas por um quadro (a prévia no app não busca nada).
pub fn render(assunto: &str, preheader: &str, blocos: &[Bloco], d: &Dados, r: &Remetente, previa: bool) -> Pronto {
    let m = |s: &str| mesclar(s, d);
    let mut h = String::new();
    let mut t = String::new();
    for b in blocos {
        match b {
            Bloco::Titulo { texto } => {
                h.push_str(&format!("<h1 style=\"margin:0 0 16px;font-size:24px;line-height:1.25;color:#14161a\">{}</h1>", esc(&m(texto))));
                t.push_str(&format!("{}\n\n", m(texto)));
            }
            Bloco::Texto { texto } => {
                for par in m(texto).split("\n\n").filter(|p| !p.trim().is_empty()) {
                    h.push_str(&format!("<p style=\"margin:0 0 14px;font-size:16px;line-height:1.55;color:#2a2d34\">{}</p>", esc(par.trim()).replace('\n', "<br>")));
                    t.push_str(&format!("{}\n\n", par.trim()));
                }
            }
            Bloco::Botao { texto, url } => {
                let u = https(url).unwrap_or_default();
                h.push_str(&format!(
                    "<p style=\"margin:8px 0 22px\"><a href=\"{}\" style=\"display:inline-block;padding:12px 22px;border-radius:8px;background:#b4232a;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px\">{}</a></p>",
                    esc(&u),
                    esc(&m(texto))
                ));
                t.push_str(&format!("{}: {}\n\n", m(texto), u));
            }
            Bloco::Imagem { url, alt } => {
                let u = https(url).unwrap_or_default();
                if previa {
                    let host = reqwest::Url::parse(&u).ok().and_then(|x| x.host_str().map(str::to_string)).unwrap_or_default();
                    h.push_str(&format!(
                        "<div style=\"margin:0 0 16px;padding:28px 12px;border:1px dashed #b9bec7;border-radius:8px;text-align:center;color:#5b616c;font-size:13px\">Imagem de {} — {} (não carregada na prévia)</div>",
                        esc(&host),
                        esc(&m(alt))
                    ));
                } else {
                    h.push_str(&format!("<p style=\"margin:0 0 16px\"><img src=\"{}\" alt=\"{}\" style=\"max-width:100%;height:auto;border:0;display:block\"></p>", esc(&u), esc(&m(alt))));
                }
            }
            Bloco::Divisor => {
                h.push_str("<hr style=\"border:0;border-top:1px solid #dfe2e7;margin:20px 0\">");
                t.push_str("----\n\n");
            }
            Bloco::Espaco => h.push_str("<div style=\"height:24px\"></div>"),
        }
    }
    // rodapé obrigatório: quem enviou, endereço e como sair da lista
    let sair = mailto_descadastro(r);
    h.push_str(&format!(
        "<hr style=\"border:0;border-top:1px solid #dfe2e7;margin:28px 0 14px\"><p style=\"margin:0;font-size:12px;line-height:1.5;color:#6b717c\">Você recebeu este e-mail de {} porque está na lista de contatos de {}.{}<br><a href=\"{}\" style=\"color:#6b717c\">Descadastrar</a> — responda com “Descadastrar” e você não recebe mais.</p>",
        esc(r.nome.trim()),
        esc(r.nome.trim()),
        if r.endereco.trim().is_empty() { String::new() } else { format!(" {}", esc(r.endereco.trim())) },
        esc(&sair)
    ));
    t.push_str(&format!(
        "--\nVocê recebeu este e-mail de {} porque está na lista de contatos de {}. {}\nDescadastrar: {}\n",
        r.nome.trim(),
        r.nome.trim(),
        r.endereco.trim(),
        sair
    ));
    let pre = m(preheader);
    let html = format!(
        "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>{}</title></head><body style=\"margin:0;padding:0;background:#f2f3f5\">{}<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"background:#f2f3f5\"><tr><td align=\"center\" style=\"padding:24px 12px\"><table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:600px;background:#ffffff;border-radius:10px\"><tr><td style=\"padding:32px 32px 24px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif\">{}</td></tr></table></td></tr></table></body></html>",
        esc(&m(assunto)),
        if pre.trim().is_empty() { String::new() } else { format!("<div style=\"display:none;max-height:0;overflow:hidden\">{}</div>", esc(pre.trim())) },
        h
    );
    Pronto { assunto: m(assunto), html, texto: t }
}

// ================================================================ banco: ajustes, segmentos, e-mails, campanhas

fn ajuste(c: &Connection, k: &str) -> String {
    c.query_row("SELECT value FROM mk_settings WHERE key=?1", [k], |r| r.get(0)).optional().ok().flatten().unwrap_or_default()
}

pub fn remetente(c: &Connection) -> Remetente {
    Remetente { nome: ajuste(c, "from_name"), email: ajuste(c, "from_email"), endereco: ajuste(c, "address") }
}

pub fn auditar(c: &Connection, actor: &str, action: &str, detail: &str) -> Result<(), String> {
    let actor = if actor == "nova" { "nova" } else { "voce" };
    c.execute("INSERT INTO mk_audit(at, actor, action, detail) VALUES(?1, ?2, ?3, ?4)", params![now_secs() as i64, actor, action, detail.chars().take(500).collect::<String>()])
        .map_err(es)?;
    c.execute("DELETE FROM mk_audit WHERE id <= (SELECT MAX(id) - 5000 FROM mk_audit)", []).map_err(es)?;
    Ok(())
}

fn ler_regra(s: &str) -> No {
    serde_json::from_str(s).unwrap_or(No::Grupo { op: "e".into(), itens: vec![] })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Segmento {
    pub id: i64,
    pub name: String,
    pub rule: No,
    #[serde(default)]
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Email {
    pub id: i64,
    pub name: String,
    #[serde(default)]
    pub subject: String,
    #[serde(default)]
    pub preheader: String,
    #[serde(default)]
    pub blocks: Vec<Bloco>,
    #[serde(default)]
    pub updated: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Campanha {
    pub id: i64,
    pub name: String,
    pub segment: Option<i64>,
    pub email_a: Option<i64>,
    pub email_b: Option<i64>,
    #[serde(default)]
    pub ab_pct: i64,
    #[serde(default)]
    pub winner: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub scheduled: Option<i64>,
    #[serde(default)]
    pub started: Option<i64>,
    #[serde(default)]
    pub finished: Option<i64>,
    #[serde(default)]
    pub synced: Option<i64>,
    #[serde(default)]
    pub last_error: String,
    #[serde(default)]
    pub created: i64,
}

#[derive(Debug, Serialize)]
pub struct Tudo {
    pub segments: Vec<Segmento>,
    pub emails: Vec<Email>,
    pub campaigns: Vec<Campanha>,
    pub sender: Remetente,
    pub has_key: Option<bool>,
    pub unsubs: i64,
    /// Provedor de envio escolhido e os dados não secretos dele (decisão #151).
    pub provider: AjustesProvedor,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AjustesProvedor {
    pub kind: String,
    #[serde(default)]
    pub mailgun_domain: String,
    #[serde(default)]
    pub mailgun_eu: bool,
    #[serde(default)]
    pub ses_region: String,
}

pub fn ajustes_provedor(c: &Connection) -> AjustesProvedor {
    let k = ajuste(c, "provider");
    AjustesProvedor {
        kind: if mk_provedor::PROVEDORES.contains(&k.as_str()) { k } else { "brevo".into() },
        mailgun_domain: ajuste(c, "mailgun_domain"),
        mailgun_eu: ajuste(c, "mailgun_region") == "eu",
        ses_region: ajuste(c, "ses_region"),
    }
}

fn campanha_de(r: &rusqlite::Row) -> rusqlite::Result<Campanha> {
    Ok(Campanha {
        id: r.get(0)?,
        name: r.get(1)?,
        segment: r.get(2)?,
        email_a: r.get(3)?,
        email_b: r.get(4)?,
        ab_pct: r.get(5)?,
        winner: r.get(6)?,
        status: r.get(7)?,
        scheduled: r.get(8)?,
        started: r.get(9)?,
        finished: r.get(10)?,
        synced: r.get(11)?,
        last_error: r.get(12)?,
        created: r.get(13)?,
    })
}
const CAMPOS_CAMPANHA: &str = "id, name, segment, email_a, email_b, ab_pct, winner, status, scheduled, started, finished, synced, last_error, created";

pub fn campanha(c: &Connection, id: i64) -> Result<Campanha, String> {
    c.query_row(&format!("SELECT {CAMPOS_CAMPANHA} FROM mk_campaigns WHERE id=?1"), [id], campanha_de).optional().map_err(es)?.ok_or_else(|| "Campanha não encontrada.".into())
}

pub fn email(c: &Connection, id: i64) -> Result<Email, String> {
    c.query_row("SELECT id, name, subject, preheader, blocks, updated FROM mk_emails WHERE id=?1", [id], |r| {
        let b: String = r.get(4)?;
        Ok(Email { id: r.get(0)?, name: r.get(1)?, subject: r.get(2)?, preheader: r.get(3)?, blocks: serde_json::from_str(&b).unwrap_or_default(), updated: r.get(5)? })
    })
    .optional()
    .map_err(es)?
    .ok_or_else(|| "E-mail não encontrado.".into())
}

pub fn segmento(c: &Connection, id: i64) -> Result<Segmento, String> {
    c.query_row("SELECT id, name, rule FROM mk_segments WHERE id=?1", [id], |r| {
        let s: String = r.get(2)?;
        Ok(Segmento { id: r.get(0)?, name: r.get(1)?, rule: ler_regra(&s), count: 0 })
    })
    .optional()
    .map_err(es)?
    .ok_or_else(|| "Segmento não encontrado.".into())
}

pub fn tudo(c: &Connection) -> Result<Tudo, String> {
    let mut st = c.prepare("SELECT id, name, rule FROM mk_segments ORDER BY name COLLATE NOCASE").map_err(es)?;
    let segs: Vec<(i64, String, String)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    let mut segments = Vec::new();
    for (id, name, rule) in segs {
        let rule = ler_regra(&rule);
        let count = contar(c, &rule).unwrap_or(-1);
        segments.push(Segmento { id, name, rule, count });
    }
    let mut st = c.prepare("SELECT id FROM mk_emails ORDER BY updated DESC").map_err(es)?;
    let ids: Vec<i64> = st.query_map([], |r| r.get(0)).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    let emails = ids.into_iter().map(|i| email(c, i)).collect::<Result<_, _>>()?;
    let mut st = c.prepare(&format!("SELECT {CAMPOS_CAMPANHA} FROM mk_campaigns ORDER BY created DESC")).map_err(es)?;
    let campaigns = st.query_map([], campanha_de).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    let unsubs = c.query_row("SELECT COUNT(*) FROM mk_unsubs", [], |r| r.get(0)).map_err(es)?;
    Ok(Tudo { segments, emails, campaigns, sender: remetente(c), has_key: None, unsubs, provider: ajustes_provedor(c) })
}

fn nome_ok(s: &str, o_que: &str) -> Result<String, String> {
    let n = s.trim();
    if n.is_empty() {
        return Err(format!("Dê um nome ao {o_que}."));
    }
    Ok(n.chars().take(120).collect())
}

pub fn salvar_segmento(c: &Connection, s: &Segmento, actor: &str) -> Result<i64, String> {
    let nome = nome_ok(&s.name, "segmento")?;
    compilar(&s.rule, 0)?;
    let regra = serde_json::to_string(&s.rule).map_err(es)?;
    let agora = now_secs() as i64;
    let id = if s.id > 0 {
        if c.execute("UPDATE mk_segments SET name=?1, rule=?2, updated=?3 WHERE id=?4", params![nome, regra, agora, s.id]).map_err(es)? == 0 {
            return Err("Segmento não encontrado.".into());
        }
        s.id
    } else {
        c.execute("INSERT INTO mk_segments(name, rule, created, updated) VALUES(?1, ?2, ?3, ?3)", params![nome, regra, agora]).map_err(es)?;
        c.last_insert_rowid()
    };
    auditar(c, actor, if s.id > 0 { "segmento alterado" } else { "segmento criado" }, &nome)?;
    Ok(id)
}

pub fn salvar_email(c: &Connection, e: &Email, actor: &str) -> Result<i64, String> {
    let nome = nome_ok(&e.name, "e-mail")?;
    validar(&e.subject, &e.blocks)?;
    let blocos = serde_json::to_string(&e.blocks).map_err(es)?;
    let agora = now_secs() as i64;
    let assunto: String = e.subject.trim().chars().take(200).collect();
    let pre: String = e.preheader.trim().chars().take(200).collect();
    let id = if e.id > 0 {
        if c.execute("UPDATE mk_emails SET name=?1, subject=?2, preheader=?3, blocks=?4, updated=?5 WHERE id=?6", params![nome, assunto, pre, blocos, agora, e.id]).map_err(es)? == 0 {
            return Err("E-mail não encontrado.".into());
        }
        e.id
    } else {
        c.execute("INSERT INTO mk_emails(name, subject, preheader, blocks, created, updated) VALUES(?1, ?2, ?3, ?4, ?5, ?5)", params![nome, assunto, pre, blocos, agora]).map_err(es)?;
        c.last_insert_rowid()
    };
    auditar(c, actor, if e.id > 0 { "e-mail alterado" } else { "e-mail criado" }, &nome)?;
    Ok(id)
}

pub fn salvar_campanha(c: &Connection, x: &Campanha, actor: &str) -> Result<i64, String> {
    let nome = nome_ok(&x.name, "campanha")?;
    if x.email_b.is_some() && !(5..=50).contains(&x.ab_pct) {
        return Err("No teste A/B, cada versão vai para 5% a 50% do público.".into());
    }
    let ab = if x.email_b.is_some() { x.ab_pct } else { 0 };
    let agora = now_secs() as i64;
    let id = if x.id > 0 {
        let atual = campanha(c, x.id)?;
        if atual.status != "rascunho" {
            return Err("Só dá para mudar uma campanha em rascunho.".into());
        }
        c.execute(
            "UPDATE mk_campaigns SET name=?1, segment=?2, email_a=?3, email_b=?4, ab_pct=?5, updated=?6 WHERE id=?7",
            params![nome, x.segment, x.email_a, x.email_b, ab, agora, x.id],
        )
        .map_err(es)?;
        x.id
    } else {
        c.execute(
            "INSERT INTO mk_campaigns(name, segment, email_a, email_b, ab_pct, created, updated) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            params![nome, x.segment, x.email_a, x.email_b, ab, agora],
        )
        .map_err(es)?;
        c.last_insert_rowid()
    };
    auditar(c, actor, if x.id > 0 { "campanha alterada" } else { "campanha criada" }, &nome)?;
    Ok(id)
}

pub fn apagar(c: &Connection, tipo: &str, id: i64, actor: &str) -> Result<(), String> {
    let (sql, rotulo) = match tipo {
        "segmento" => ("DELETE FROM mk_segments WHERE id=?1", "segmento apagado"),
        "email" => ("DELETE FROM mk_emails WHERE id=?1", "e-mail apagado"),
        "campanha" => {
            let x = campanha(c, id)?;
            if matches!(x.status.as_str(), "enviando" | "teste_ab") {
                return Err("Pause a campanha antes de apagar.".into());
            }
            ("DELETE FROM mk_campaigns WHERE id=?1", "campanha apagada")
        }
        _ => return Err("Tipo desconhecido.".into()),
    };
    c.execute(sql, [id]).map_err(es)?;
    auditar(c, actor, rotulo, &format!("id {id}"))
}

// ================================================================ fila de envio

/// Ordem estável e embaralhada do público (FNV-1a de campanha + e-mail): a amostra do A/B não depende da ordem
/// alfabética nem muda se você abrir a campanha de novo.
fn embaralho(campanha: i64, email: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in campanha.to_le_bytes().iter().chain(email.as_bytes()) {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// Tamanho de cada grupo de teste do A/B: `pct`% do público, ao menos 1, e os dois juntos nunca passam do total.
pub fn tamanho_ab(total: usize, pct: i64) -> usize {
    if total < 2 || pct <= 0 {
        return 0;
    }
    let n = (total * pct as usize).div_ceil(100).max(1);
    n.min(total / 2)
}

fn enfileirar(c: &Connection, campanha: i64, fase: i64, pessoas: &[(Pessoa, &str)]) -> Result<usize, String> {
    let agora = now_secs() as i64;
    let mut st = c
        .prepare("INSERT INTO mk_sends(campaign, variant, phase, email, name, company, lead_kind, lead_id, status, at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'fila', ?9)")
        .map_err(es)?;
    for (p, v) in pessoas {
        st.execute(params![campanha, v, fase, p.email, p.name, p.company, p.kind, p.id, agora]).map_err(es)?;
    }
    Ok(pessoas.len())
}

/// Prepara o envio: monta a fila (fase 1; com A/B, só os dois grupos de teste) e muda o estado.
pub fn preparar(c: &Connection, id: i64, actor: &str) -> Result<usize, String> {
    let x = campanha(c, id)?;
    if !matches!(x.status.as_str(), "rascunho" | "agendada") {
        return Err("Esta campanha já foi enviada ou está enviando.".into());
    }
    let seg = segmento(c, x.segment.ok_or("Escolha o segmento.")?)?;
    let a = email(c, x.email_a.ok_or("Escolha o e-mail.")?)?;
    validar(&a.subject, &a.blocks)?;
    if a.subject.trim().is_empty() {
        return Err("O e-mail precisa de assunto.".into());
    }
    if let Some(b) = x.email_b {
        let b = email(c, b)?;
        validar(&b.subject, &b.blocks)?;
    }
    let r = remetente(c);
    if r.nome.trim().is_empty() || !email_ok(&r.email) || r.endereco.trim().is_empty() {
        return Err("Preencha o remetente (nome, e-mail e endereço) em Marketing › Ajustes.".into());
    }
    let mut pessoas = publico(c, &seg.rule, None)?;
    if pessoas.is_empty() {
        return Err("O segmento está vazio.".into());
    }
    let tx = c.unchecked_transaction().map_err(es)?;
    let n = if x.email_b.is_some() {
        pessoas.sort_by_key(|p| embaralho(id, &p.email));
        let k = tamanho_ab(pessoas.len(), x.ab_pct);
        let lista: Vec<(Pessoa, &str)> = pessoas.into_iter().take(2 * k).enumerate().map(|(i, p)| (p, if i < k { "a" } else { "b" })).collect();
        let n = enfileirar(&tx, id, 1, &lista)?;
        tx.execute("UPDATE mk_campaigns SET status='teste_ab', started=?1, scheduled=NULL, last_error='' WHERE id=?2", params![now_secs() as i64, id]).map_err(es)?;
        n
    } else {
        let lista: Vec<(Pessoa, &str)> = pessoas.into_iter().map(|p| (p, "a")).collect();
        let n = enfileirar(&tx, id, 1, &lista)?;
        tx.execute("UPDATE mk_campaigns SET status='enviando', started=?1, scheduled=NULL, last_error='' WHERE id=?2", params![now_secs() as i64, id]).map_err(es)?;
        n
    };
    auditar(&tx, actor, "envio iniciado", &format!("{} — {n} destinatário(s)", x.name))?;
    tx.commit().map_err(es)?;
    Ok(n)
}

/// A/B: manda a versão vencedora para o restante do segmento (quem ainda não recebeu nada desta campanha).
pub fn preparar_vencedor(c: &Connection, id: i64, variante: &str, actor: &str) -> Result<usize, String> {
    let x = campanha(c, id)?;
    if x.status != "teste_ab" {
        return Err("Esta campanha não está no teste A/B.".into());
    }
    if !matches!(variante, "a" | "b") {
        return Err("Escolha A ou B.".into());
    }
    let pendentes: i64 = c.query_row("SELECT COUNT(*) FROM mk_sends WHERE campaign=?1 AND status='fila'", [id], |r| r.get(0)).map_err(es)?;
    if pendentes > 0 {
        return Err("Espere o envio dos grupos de teste terminar.".into());
    }
    let seg = segmento(c, x.segment.ok_or("A campanha perdeu o segmento.")?)?;
    let ja: HashSet<String> = {
        let mut st = c.prepare("SELECT email FROM mk_sends WHERE campaign=?1").map_err(es)?;
        let v = st.query_map([id], |r| r.get::<_, String>(0)).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
        v
    };
    let lista: Vec<(Pessoa, &str)> = publico(c, &seg.rule, None)?.into_iter().filter(|p| !ja.contains(&p.email)).map(|p| (p, variante)).collect();
    let tx = c.unchecked_transaction().map_err(es)?;
    let n = enfileirar(&tx, id, 2, &lista)?;
    tx.execute("UPDATE mk_campaigns SET winner=?1, status='enviando' WHERE id=?2", params![variante, id]).map_err(es)?;
    auditar(&tx, actor, "vencedor do A/B", &format!("{} — versão {} para {n} pessoa(s)", x.name, variante.to_uppercase()))?;
    tx.commit().map_err(es)?;
    Ok(n)
}

// ================================================================ provedor (Brevo aqui; Mailgun e SES em mk_provedor.rs)

/// Raiz do servidor do provedor no autoteste (http://127.0.0.1:porta); None = o servidor real.
static BASE_TESTE: Mutex<Option<String>> = Mutex::new(None);
static ENVIANDO: Mutex<Option<HashSet<i64>>> = Mutex::new(None);
static AGENDADOR: Mutex<bool> = Mutex::new(false);

fn raiz_teste() -> Option<String> {
    BASE_TESTE.lock().ok().and_then(|g| g.clone())
}

fn base() -> String {
    raiz_teste().map(|r| format!("{r}/v3")).unwrap_or_else(|| BREVO.to_string())
}

fn http(st: &AppState) -> Result<reqwest::Client, String> {
    let mut cb = reqwest::Client::builder().timeout(Duration::from_secs(30)).user_agent(concat!("Excalibur/", env!("CARGO_PKG_VERSION")));
    if st.tor_on.load(std::sync::atomic::Ordering::Relaxed) {
        cb = cb.proxy(reqwest::Proxy::all(crate::tor::SOCKS_REMOTE_DNS).map_err(es)?);
    }
    cb.build().map_err(es)
}

/// Provedor escolhido em Ajustes, com a chave do Cofre. Erro com mensagem útil se faltar algo.
fn provedor(app: &AppHandle) -> Result<Provedor, String> {
    let a = run(app, |c| Ok(ajustes_provedor(c)))?;
    let nome = mk_provedor::nome_de(&a.kind);
    let st = app.state::<AppState>();
    let k = match segredos::segredo(&st, mk_provedor::segredo_de(&a.kind)) {
        Ok(Some(k)) if !k.trim().is_empty() => k.trim().to_string(),
        Ok(_) => return Err(format!("Guarde a chave do {nome} em Marketing › Ajustes.")),
        Err(_) => return Err("Desbloqueie o Cofre para usar a chave do provedor de e-mail.".into()),
    };
    match a.kind.as_str() {
        "mailgun" => {
            if !mk_provedor::dominio_ok(&a.mailgun_domain) {
                return Err("Informe o domínio de envio do Mailgun em Marketing › Ajustes.".into());
            }
            Ok(Provedor::Mailgun { key: k, dominio: a.mailgun_domain.trim().to_lowercase(), eu: a.mailgun_eu })
        }
        "ses" => {
            if !mk_provedor::regiao_aws_ok(&a.ses_region) {
                return Err("Informe a região do Amazon SES em Marketing › Ajustes.".into());
            }
            let (id, segredo) = k.split_once(':').ok_or("A chave do Amazon SES guardada no Cofre está incompleta; guarde-a de novo em Marketing › Ajustes.")?;
            Ok(Provedor::Ses { id: id.to_string(), segredo: segredo.to_string(), regiao: a.ses_region.clone() })
        }
        _ => Ok(Provedor::Brevo { key: k }),
    }
}

/// Envia um e-mail pelo provedor; devolve o id da mensagem.
async fn enviar_por(cl: &reqwest::Client, p: &Provedor, m: &Mensagem<'_>) -> Result<String, String> {
    match p {
        Provedor::Brevo { key } => enviar_um(cl, key, &corpo_brevo(m.r, m.para, m.nome, m.pronto, m.tags)).await,
        _ => mk_provedor::enviar(cl, p, raiz_teste().as_deref(), m).await,
    }
}

/// Corpo do POST /smtp/email do Brevo.
pub fn corpo_brevo(r: &Remetente, para: &str, nome: &str, p: &Pronto, tags: &[String]) -> Value {
    json!({
        "sender": { "name": r.nome.trim(), "email": r.email.trim() },
        "to": [{ "email": para, "name": nome.trim() }],
        "replyTo": { "email": r.email.trim(), "name": r.nome.trim() },
        "subject": p.assunto,
        "htmlContent": p.html,
        "textContent": p.texto,
        "headers": { "List-Unsubscribe": format!("<{}>", mailto_descadastro(r)) },
        "tags": tags,
    })
}

fn erro_api(status: reqwest::StatusCode, v: &Value) -> String {
    let msg = v.get("message").and_then(Value::as_str).unwrap_or("");
    match status.as_u16() {
        401 => "O Brevo recusou a chave da API (confira em Marketing › Ajustes).".into(),
        402 => "Sem créditos de envio na conta do Brevo.".into(),
        429 => "O Brevo pediu para ir mais devagar (limite de envios). Tente de novo em alguns minutos.".into(),
        _ => format!("O Brevo respondeu {}{}", status.as_u16(), if msg.is_empty() { String::new() } else { format!(": {msg}") }),
    }
}

async fn enviar_um(cl: &reqwest::Client, key: &str, corpo: &Value) -> Result<String, String> {
    let resp = cl
        .post(format!("{}/smtp/email", base()))
        .header("api-key", key)
        .header("accept", "application/json")
        .json(corpo)
        .send()
        .await
        .map_err(|_| "Sem conexão com o Brevo.".to_string())?;
    let st = resp.status();
    let v: Value = resp.json().await.unwrap_or(Value::Null);
    if !st.is_success() {
        return Err(erro_api(st, &v));
    }
    v.get("messageId").and_then(Value::as_str).map(str::to_string).ok_or_else(|| "O Brevo não devolveu o id da mensagem.".into())
}

fn emitir(app: &AppHandle, id: i64) {
    let r = with(app, |c| {
        c.query_row(
            "SELECT COUNT(*), SUM(status='enviado'), SUM(status='erro'), SUM(status='fila') FROM mk_sends WHERE campaign=?1",
            [id],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<i64>>(1)?.unwrap_or(0), r.get::<_, Option<i64>>(2)?.unwrap_or(0), r.get::<_, Option<i64>>(3)?.unwrap_or(0))),
        )
    });
    if let Ok((total, ok, erro, fila)) = r {
        let _ = app.emit("mk-progresso", json!({ "campaign": id, "total": total, "sent": ok, "errors": erro, "queued": fila }));
    }
}

/// Envia o que estiver na fila da campanha, em lotes, gravando cada resultado na hora (um travamento retoma do ponto).
pub async fn processar(app: AppHandle, id: i64) -> Result<(), String> {
    {
        let mut g = ENVIANDO.lock().map_err(es)?;
        if !g.get_or_insert_with(HashSet::new).insert(id) {
            return Ok(()); // já está enviando
        }
    }
    let r = processar_fila(&app, id).await;
    if let Ok(mut g) = ENVIANDO.lock() {
        g.get_or_insert_with(HashSet::new).remove(&id);
    }
    if let Err(e) = &r {
        let _ = with(&app, |c| c.execute("UPDATE mk_campaigns SET last_error=?1 WHERE id=?2", params![e, id]));
    }
    emitir(&app, id);
    let _ = app.emit("mk-mudou", id);
    r
}

async fn processar_fila(app: &AppHandle, id: i64) -> Result<(), String> {
    let prov = std::sync::Arc::new(provedor(app)?);
    let cl = http(&app.state::<AppState>())?;
    let (x, r, versoes) = run(app, |c| {
        let x = campanha(c, id)?;
        let mut v = HashMap::new();
        if let Some(a) = x.email_a {
            v.insert("a".to_string(), email(c, a)?);
        }
        if let Some(b) = x.email_b {
            v.insert("b".to_string(), email(c, b)?);
        }
        Ok((x, remetente(c), v))
    })?;
    loop {
        let estado = run(app, |c| campanha(c, id).map(|x| x.status))?;
        if !matches!(estado.as_str(), "enviando" | "teste_ab") {
            return Ok(()); // pausada
        }
        let lote: Vec<(i64, String, String, String, String)> = run(app, |c| {
            let mut st = c.prepare("SELECT id, variant, email, name, company FROM mk_sends WHERE campaign=?1 AND status='fila' ORDER BY id LIMIT ?2").map_err(es)?;
            let v = st.query_map(params![id, (LOTE * 5) as i64], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
            Ok(v)
        })?;
        if lote.is_empty() {
            break;
        }
        for pedaco in lote.chunks(LOTE) {
            let mut tarefas = tokio::task::JoinSet::new();
            for (sid, var, para, nome, empresa) in pedaco.iter().cloned() {
                let Some(e) = versoes.get(&var) else { continue };
                let d = Dados { nome: nome.clone(), empresa, email: para.clone() };
                let pronto = render(&e.subject, &e.preheader, &e.blocks, &d, &r, false);
                let tags = [format!("exc-c{id}"), format!("exc-c{id}-{var}")];
                let (cl, prov, r) = (cl.clone(), prov.clone(), r.clone());
                tarefas.spawn(async move {
                    let descadastro = mailto_descadastro(&r);
                    let m = Mensagem { r: &r, para: &para, nome: &nome, pronto: &pronto, tags: &tags, descadastro: &descadastro };
                    (sid, enviar_por(&cl, &prov, &m).await)
                });
            }
            let mut parar: Option<String> = None;
            while let Some(res) = tarefas.join_next().await {
                let Ok((sid, res)) = res else { continue };
                let agora = now_secs() as i64;
                match res {
                    Ok(mid) => {
                        with(app, |c| c.execute("UPDATE mk_sends SET status='enviado', message_id=?1, error='', at=?2 WHERE id=?3", params![mid, agora, sid]))?;
                    }
                    Err(e) => {
                        // chave recusada, sem crédito ou limite: para tudo e deixa o resto na fila para retomar
                        if e.contains("chave") || e.contains("créditos") || e.contains("devagar") || e.contains("conexão") {
                            parar = Some(e);
                        } else {
                            with(app, |c| c.execute("UPDATE mk_sends SET status='erro', error=?1, at=?2 WHERE id=?3", params![e, agora, sid]))?;
                        }
                    }
                }
            }
            emitir(app, id);
            if let Some(e) = parar {
                run(app, |c| {
                    c.execute("UPDATE mk_campaigns SET status='pausada', last_error=?1 WHERE id=?2", params![e, id]).map_err(es)?;
                    auditar(c, "voce", "envio pausado", &format!("{} — {e}", x.name))
                })?;
                return Err(e);
            }
        }
    }
    run(app, |c| {
        let x = campanha(c, id)?;
        if x.status == "enviando" {
            c.execute("UPDATE mk_campaigns SET status='enviada', finished=?1 WHERE id=?2", params![now_secs() as i64, id]).map_err(es)?;
            auditar(c, "voce", "envio concluído", &x.name)?;
        }
        Ok(())
    })
}

/// Evento do Brevo → tipo local (o resto é ignorado). `loadedByProxy` (pré-carga do Mail do Apple) não conta como abertura.
pub fn tipo_evento(e: &str) -> Option<&'static str> {
    Some(match e {
        "delivered" => "entregue",
        "opened" | "uniqueOpened" => "aberto",
        "clicks" | "click" => "clique",
        "hardBounces" | "hardBounce" => "bounce",
        "softBounces" | "softBounce" => "bounce_temp",
        "spam" | "complaint" => "spam",
        "unsubscribed" => "descadastro",
        "blocked" | "invalid" | "error" => "erro",
        _ => return None,
    })
}

#[derive(Debug, PartialEq)]
pub struct Evento {
    pub message_id: String,
    pub email: String,
    pub kind: &'static str,
    pub at: i64,
    pub url: String,
}

pub fn ler_eventos(v: &Value) -> Vec<Evento> {
    v.get("events")
        .and_then(Value::as_array)
        .map(|l| {
            l.iter()
                .filter_map(|e| {
                    let kind = tipo_evento(e.get("event")?.as_str()?)?;
                    let at = chrono::DateTime::parse_from_rfc3339(e.get("date")?.as_str()?).ok()?.timestamp();
                    Some(Evento {
                        message_id: e.get("messageId")?.as_str()?.to_string(),
                        email: e.get("email").and_then(Value::as_str).unwrap_or("").trim().to_lowercase(),
                        kind,
                        at,
                        url: e.get("link").and_then(Value::as_str).unwrap_or("").chars().take(500).collect(),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Grava eventos; descadastro, spam e bounce permanente vão para a supressão. Devolve quantos eram novos.
pub fn gravar_eventos(c: &Connection, evs: &[Evento]) -> Result<usize, String> {
    let mut novos = 0;
    for e in evs {
        let Some(sid) = c.query_row("SELECT id FROM mk_sends WHERE message_id=?1", [&e.message_id], |r| r.get::<_, i64>(0)).optional().map_err(es)? else { continue };
        novos += c.execute("INSERT OR IGNORE INTO mk_events(send, kind, at, url) VALUES(?1, ?2, ?3, ?4)", params![sid, e.kind, e.at, e.url]).map_err(es)?;
        let motivo = match e.kind {
            "descadastro" => "descadastro",
            "spam" => "spam",
            "bounce" => "bounce",
            _ => continue,
        };
        let em: String = if e.email.is_empty() { c.query_row("SELECT email FROM mk_sends WHERE id=?1", [sid], |r| r.get(0)).map_err(es)? } else { e.email.clone() };
        c.execute("INSERT OR IGNORE INTO mk_unsubs(email, at, reason) VALUES(?1, ?2, ?3)", params![em, e.at, motivo]).map_err(es)?;
    }
    Ok(novos)
}

async fn buscar_eventos(app: &AppHandle, id: i64) -> Result<usize, String> {
    let prov = provedor(app)?;
    let cl = http(&app.state::<AppState>())?;
    let x = run(app, |c| campanha(c, id))?;
    let ini = x.started.ok_or("Esta campanha ainda não foi enviada.")?;
    let novos = match &prov {
        Provedor::Brevo { key } => eventos_brevo(app, &cl, key, id, ini).await?,
        Provedor::Mailgun { key, dominio, eu } => eventos_mailgun(app, &cl, (key.as_str(), dominio.as_str(), *eu), id, ini).await?,
        Provedor::Ses { .. } => return Err(mk_provedor::SEM_RESULTADOS_SES.into()),
    };
    run(app, |c| {
        c.execute("UPDATE mk_campaigns SET synced=?1 WHERE id=?2", params![now_secs() as i64, id]).map_err(es)?;
        auditar(c, "voce", "resultados atualizados", &format!("{} — {novos} evento(s) novo(s)", x.name))
    })?;
    Ok(novos)
}

/// Mailgun: `GET /v3/<domínio>/events` pela tag da campanha, seguindo `paging.next` (só no mesmo servidor).
async fn eventos_mailgun(app: &AppHandle, cl: &reqwest::Client, conta: (&str, &str, bool), id: i64, ini: i64) -> Result<usize, String> {
    let (key, dominio, eu) = conta;
    let raiz = raiz_teste().unwrap_or_else(|| mk_provedor::base_mailgun(eu).to_string());
    let mut url = format!("{raiz}/v3/{dominio}/events");
    let mut primeira = true;
    let mut novos = 0;
    for _ in 0..200 {
        let mut req = cl.get(&url).basic_auth("api", Some(key));
        if primeira {
            req = req.query(&[("tags", format!("exc-c{id}")), ("begin", (ini - 86_400).to_string()), ("ascending", "yes".into()), ("limit", "300".into())]);
        }
        let resp = req.send().await.map_err(|_| "Sem conexão com o Mailgun.".to_string())?;
        let st = resp.status().as_u16();
        let v: Value = resp.json().await.unwrap_or(Value::Null);
        if !(200..300).contains(&st) {
            return Err(mk_provedor::erro_mailgun(st, &v));
        }
        let (evs, prox) = mk_provedor::eventos_mailgun(&v, &raiz);
        novos += run(app, |c| gravar_eventos(c, &evs))?;
        match prox {
            Some(u) => {
                url = u;
                primeira = false;
            }
            None => break,
        }
    }
    Ok(novos)
}

/// Brevo: `GET /smtp/statistics/events` pela tag da campanha, em páginas.
async fn eventos_brevo(app: &AppHandle, cl: &reqwest::Client, key: &str, id: i64, ini: i64) -> Result<usize, String> {
    let fmt = |t: i64| chrono::DateTime::from_timestamp(t, 0).map(|d| d.with_timezone(&chrono::Local).format("%Y-%m-%d").to_string()).unwrap_or_default();
    let (de, ate) = (fmt(ini - 86_400), fmt(now_secs() as i64 + 86_400));
    let mut novos = 0;
    let limite = 2500;
    for pagina in 0..200 {
        let resp = cl
            .get(format!("{}/smtp/statistics/events", base()))
            .header("api-key", key)
            .header("accept", "application/json")
            .query(&[("tags", format!("exc-c{id}")), ("startDate", de.clone()), ("endDate", ate.clone()), ("limit", limite.to_string()), ("offset", (pagina * limite).to_string()), ("sort", "asc".into())])
            .send()
            .await
            .map_err(|_| "Sem conexão com o Brevo.".to_string())?;
        let st = resp.status();
        let v: Value = resp.json().await.unwrap_or(Value::Null);
        if !st.is_success() {
            return Err(erro_api(st, &v));
        }
        let n = v.get("events").and_then(Value::as_array).map_or(0, |a| a.len());
        let evs = ler_eventos(&v);
        novos += run(app, |c| gravar_eventos(c, &evs))?;
        if n < limite {
            break;
        }
    }
    Ok(novos)
}

// ================================================================ agendamento (só com o Excalibur aberto)

/// Liga o verificador de campanhas agendadas se houver alguma; ele se desliga quando não sobra nenhuma.
pub fn agendador(app: &AppHandle) {
    let tem: i64 = with(app, |c| c.query_row("SELECT COUNT(*) FROM mk_campaigns WHERE status='agendada'", [], |r| r.get(0))).unwrap_or(0);
    if tem == 0 {
        return;
    }
    {
        let Ok(mut g) = AGENDADOR.lock() else { return };
        if *g {
            return;
        }
        *g = true;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let agora = now_secs() as i64;
            let lista: Vec<(i64, String)> = with(&app, |c| {
                let mut st = c.prepare("SELECT id, name FROM mk_campaigns WHERE status='agendada' AND scheduled <= ?1")?;
                let v = st.query_map([agora], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<Vec<_>>>()?;
                Ok(v)
            })
            .unwrap_or_default();
            for (id, nome) in lista {
                // a chave vem do Cofre: bloqueado, avisa e tenta de novo no minuto seguinte
                if let Err(e) = provedor(&app) {
                    use tauri_plugin_notification::NotificationExt;
                    let _ = app.notification().builder().title(format!("Campanha “{nome}” agendada")).body(&e).show();
                    continue;
                }
                match run(&app, |c| preparar(c, id, "voce")) {
                    Ok(_) => {
                        let a = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = processar(a, id).await;
                        });
                    }
                    Err(e) => {
                        let _ = with(&app, |c| c.execute("UPDATE mk_campaigns SET status='rascunho', scheduled=NULL, last_error=?1 WHERE id=?2", params![e, id]));
                        let _ = app.emit("mk-mudou", id);
                    }
                }
            }
            let resta: i64 = with(&app, |c| c.query_row("SELECT COUNT(*) FROM mk_campaigns WHERE status='agendada'", [], |r| r.get(0))).unwrap_or(0);
            if resta == 0 {
                if let Ok(mut g) = AGENDADOR.lock() {
                    *g = false;
                }
                return;
            }
            tokio::time::sleep(Duration::from_secs(60)).await;
        }
    });
}

// ================================================================ números e relatórios

#[derive(Debug, Default, Serialize, Clone)]
pub struct Numeros {
    pub fila: i64,
    pub enviados: i64,
    pub erros: i64,
    pub entregues: i64,
    pub aberturas: i64,
    pub cliques: i64,
    pub bounces: i64,
    pub spam: i64,
    pub descadastros: i64,
}

#[derive(Debug, Serialize)]
pub struct Stats {
    pub total: Numeros,
    pub a: Numeros,
    pub b: Numeros,
    pub links: Vec<(String, i64)>,
    pub por_dia: Vec<(String, i64, i64)>,
    pub sugestao: String,
}

fn numeros(c: &Connection, id: i64, variante: Option<&str>) -> Result<Numeros, String> {
    let filtro = if variante.is_some() { " AND s.variant = ?2" } else { "" };
    let sql = format!(
        "SELECT SUM(s.status='fila'), SUM(s.status='enviado'), SUM(s.status='erro'),
           SUM(EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind='entregue')),
           SUM(EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind IN ('aberto','clique'))),
           SUM(EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind='clique')),
           SUM(EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind='bounce')),
           SUM(EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind='spam')),
           SUM(EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind='descadastro'))
         FROM mk_sends s WHERE s.campaign = ?1{filtro}"
    );
    let f = |r: &rusqlite::Row| {
        let g = |i: usize| r.get::<_, Option<i64>>(i).map(|v| v.unwrap_or(0));
        Ok(Numeros { fila: g(0)?, enviados: g(1)?, erros: g(2)?, entregues: g(3)?, aberturas: g(4)?, cliques: g(5)?, bounces: g(6)?, spam: g(7)?, descadastros: g(8)? })
    };
    match variante {
        Some(v) => c.query_row(&sql, params![id, v], f),
        None => c.query_row(&sql, params![id], f),
    }
    .map_err(es)
}

/// Taxa em décimos de ponto percentual (inteiro, para comparar sem ponto flutuante).
pub fn taxa(parte: i64, base: i64) -> i64 {
    if base <= 0 { 0 } else { (parte * 1000 + base / 2) / base }
}

/// Vencedor sugerido do A/B: maior taxa de cliques; empate → maior abertura; ainda empatado → nenhum.
pub fn sugerir(a: &Numeros, b: &Numeros) -> String {
    let (ca, cb) = (taxa(a.cliques, a.enviados), taxa(b.cliques, b.enviados));
    let (oa, ob) = (taxa(a.aberturas, a.enviados), taxa(b.aberturas, b.enviados));
    if a.enviados == 0 || b.enviados == 0 {
        return String::new();
    }
    match (ca.cmp(&cb), oa.cmp(&ob)) {
        (std::cmp::Ordering::Greater, _) | (std::cmp::Ordering::Equal, std::cmp::Ordering::Greater) => "a".into(),
        (std::cmp::Ordering::Less, _) | (std::cmp::Ordering::Equal, std::cmp::Ordering::Less) => "b".into(),
        _ => String::new(),
    }
}

pub fn stats(c: &Connection, id: i64) -> Result<Stats, String> {
    let (total, a, b) = (numeros(c, id, None)?, numeros(c, id, Some("a"))?, numeros(c, id, Some("b"))?);
    let mut st = c
        .prepare("SELECT e.url, COUNT(DISTINCT e.send) FROM mk_events e JOIN mk_sends s ON s.id=e.send WHERE s.campaign=?1 AND e.kind='clique' AND e.url<>'' GROUP BY e.url ORDER BY 2 DESC LIMIT 10")
        .map_err(es)?;
    let links = st.query_map([id], |r| Ok((r.get(0)?, r.get(1)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    let mut st = c
        .prepare(
            "SELECT date(e.at, 'unixepoch', 'localtime') d, COUNT(DISTINCT CASE WHEN e.kind IN ('aberto','clique') THEN e.send END), COUNT(DISTINCT CASE WHEN e.kind='clique' THEN e.send END)
             FROM mk_events e JOIN mk_sends s ON s.id=e.send WHERE s.campaign=?1 GROUP BY d ORDER BY d LIMIT 60",
        )
        .map_err(es)?;
    let por_dia = st.query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
    let sugestao = sugerir(&a, &b);
    Ok(Stats { total, a, b, links, por_dia, sugestao })
}

fn csv_campo(s: &str) -> String {
    // fórmulas abertas por planilhas (=, +, -, @) ganham um apóstrofo; aspas dobradas
    let s = if s.starts_with(['=', '+', '-', '@']) { format!("'{s}") } else { s.to_string() };
    if s.contains([',', '"', '\n', ';']) { format!("\"{}\"", s.replace('"', "\"\"")) } else { s }
}

pub fn csv_destinatarios(c: &Connection, id: i64) -> Result<String, String> {
    let mut out = String::from("email,nome,empresa,tipo,versao,fase,status,erro,entregue,abriu,clicou,bounce,spam,descadastro\n");
    let mut st = c
        .prepare(
            "SELECT s.email, s.name, s.company, s.lead_kind, s.variant, s.phase, s.status, s.error,
               EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind='entregue'),
               EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind IN ('aberto','clique')),
               EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind='clique'),
               EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind='bounce'),
               EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind='spam'),
               EXISTS(SELECT 1 FROM mk_events e WHERE e.send=s.id AND e.kind='descadastro')
             FROM mk_sends s WHERE s.campaign=?1 ORDER BY s.id",
        )
        .map_err(es)?;
    let mut rows = st.query([id]).map_err(es)?;
    while let Some(r) = rows.next().map_err(es)? {
        let mut cols: Vec<String> = Vec::new();
        for i in 0..8 {
            let v: rusqlite::types::Value = r.get(i).map_err(es)?;
            cols.push(match v {
                SqlValue::Integer(n) => n.to_string(),
                SqlValue::Text(t) => csv_campo(&t),
                _ => String::new(),
            });
        }
        cols[4] = cols[4].to_uppercase();
        for i in 8..14 {
            cols.push(if r.get::<_, bool>(i).map_err(es)? { "sim".into() } else { "não".into() });
        }
        out.push_str(&cols.join(","));
        out.push('\n');
    }
    Ok(out)
}

pub fn csv_supressao(c: &Connection) -> Result<String, String> {
    let mut out = String::from("email,motivo,data\n");
    let mut st = c.prepare("SELECT email, reason, datetime(at, 'unixepoch', 'localtime') FROM mk_unsubs ORDER BY at DESC").map_err(es)?;
    let mut rows = st.query([]).map_err(es)?;
    while let Some(r) = rows.next().map_err(es)? {
        out.push_str(&format!("{},{},{}\n", csv_campo(&r.get::<_, String>(0).map_err(es)?), csv_campo(&r.get::<_, String>(1).map_err(es)?), r.get::<_, String>(2).map_err(es)?));
    }
    Ok(out)
}

/// Cruzamento com o Hub: de quem clicou em cada campanha, quantos viraram oportunidade e quanto já foi ganho.
#[derive(Debug, Serialize)]
pub struct Insight {
    pub campaign: i64,
    pub name: String,
    pub enviados: i64,
    pub clicaram: i64,
    pub com_oportunidade: i64,
    pub ganho: i64,
}

pub fn insights(c: &Connection) -> Result<Vec<Insight>, String> {
    let mut st = c
        .prepare(
            "WITH cl AS (SELECT DISTINCT s.campaign, s.lead_kind, s.lead_id, s.email FROM mk_sends s JOIN mk_events e ON e.send=s.id WHERE e.kind='clique'),
             opp AS (
               SELECT cl.campaign, cl.email, o.id oid, o.amount, o.stage FROM cl JOIN hub_contacts ct ON cl.lead_kind='contato' AND ct.id=cl.lead_id JOIN hub_opps o ON o.contact=ct.id
               UNION SELECT cl.campaign, cl.email, o.id, o.amount, o.stage FROM cl JOIN hub_leads l ON cl.lead_kind='lead' AND l.id=cl.lead_id JOIN hub_opps o ON o.id=l.opp
             )
             SELECT m.id, m.name,
               (SELECT COUNT(*) FROM mk_sends s WHERE s.campaign=m.id AND s.status='enviado'),
               (SELECT COUNT(DISTINCT email) FROM cl WHERE cl.campaign=m.id),
               (SELECT COUNT(DISTINCT email) FROM opp WHERE opp.campaign=m.id),
               COALESCE((SELECT SUM(amount) FROM (SELECT DISTINCT oid, amount FROM opp WHERE opp.campaign=m.id AND stage='ganha')), 0)
             FROM mk_campaigns m WHERE m.started IS NOT NULL ORDER BY m.started DESC LIMIT 50",
        )
        .map_err(es)?;
    let v = st
        .query_map([], |r| Ok(Insight { campaign: r.get(0)?, name: r.get(1)?, enviados: r.get(2)?, clicaram: r.get(3)?, com_oportunidade: r.get(4)?, ganho: r.get(5)? }))
        .map_err(es)?
        .collect::<Result<_, _>>()
        .map_err(es)?;
    Ok(v)
}

// ================================================================ comandos

fn ator(a: &Option<String>) -> &str {
    a.as_deref().unwrap_or("voce")
}

#[tauri::command]
pub fn mk_all(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<Tudo, String> {
    let mut t = run(&app, tudo)?;
    t.has_key = segredos::segredo(&state, mk_provedor::segredo_de(&t.provider.kind)).ok().map(|k| k.is_some_and(|k| !k.trim().is_empty()));
    Ok(t)
}

#[tauri::command]
pub fn mk_count(app: AppHandle, rule: No) -> Result<i64, String> {
    run(&app, |c| contar(c, &rule))
}

#[tauri::command]
pub fn mk_preview_people(app: AppHandle, rule: No) -> Result<Vec<Pessoa>, String> {
    run(&app, |c| publico(c, &rule, Some(20)))
}

#[tauri::command]
pub fn mk_segment_save(app: AppHandle, segment: Segmento, actor: Option<String>) -> Result<i64, String> {
    run(&app, |c| salvar_segmento(c, &segment, ator(&actor)))
}

#[tauri::command]
pub fn mk_email_save(app: AppHandle, email: Email, actor: Option<String>) -> Result<i64, String> {
    run(&app, |c| salvar_email(c, &email, ator(&actor)))
}

#[tauri::command]
pub fn mk_campaign_save(app: AppHandle, campaign: Campanha, actor: Option<String>) -> Result<i64, String> {
    run(&app, |c| salvar_campanha(c, &campaign, ator(&actor)))
}

#[tauri::command]
pub fn mk_delete(app: AppHandle, kind: String, id: i64, actor: Option<String>) -> Result<(), String> {
    run(&app, |c| apagar(c, &kind, id, ator(&actor)))
}

/// Prévia do e-mail com os dados de alguém do segmento (ou de exemplo). HTML para `<iframe sandbox>` sem scripts.
#[tauri::command]
pub fn mk_render(app: AppHandle, email: Email, sample: Option<String>) -> Result<Value, String> {
    run(&app, |c| {
        let r = remetente(c);
        let d = match sample.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(e) => {
                let p = publico(c, &No::Cond { campo: "email".into(), cmp: "igual".into(), valor: e.into() }, Some(1))?;
                p.first().map(|p| Dados { nome: p.name.clone(), empresa: p.company.clone(), email: p.email.clone() }).unwrap_or_default()
            }
            None => Dados { nome: "Maria Exemplo".into(), empresa: "Empresa Exemplo".into(), email: "maria@exemplo.com".into() },
        };
        let p = render(&email.subject, &email.preheader, &email.blocks, &d, &if r.nome.is_empty() { Remetente { nome: "Seu nome".into(), ..r } } else { r }, true);
        let aviso = validar(&email.subject, &email.blocks).err();
        Ok(json!({ "subject": p.assunto, "html": p.html, "text": p.texto, "warning": aviso }))
    })
}

#[tauri::command]
pub fn mk_settings_save(app: AppHandle, sender: Remetente) -> Result<(), String> {
    let em = crate::hub::check_email(&sender.email)?;
    run(&app, |c| {
        for (k, v) in [("from_name", sender.nome.trim().to_string()), ("from_email", em.clone()), ("address", sender.endereco.trim().to_string())] {
            c.execute("INSERT INTO mk_settings(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![k, v.chars().take(300).collect::<String>()]).map_err(es)?;
        }
        auditar(c, "voce", "remetente alterado", &em)
    })
}

/// Escolhe o provedor de envio e guarda os dados não secretos dele (domínio e região).
#[tauri::command]
pub fn mk_provider_save(app: AppHandle, provider: AjustesProvedor) -> Result<(), String> {
    let kind = provider.kind.trim();
    if !mk_provedor::PROVEDORES.contains(&kind) {
        return Err("Provedor desconhecido.".into());
    }
    let dominio = provider.mailgun_domain.trim().to_lowercase();
    let regiao = provider.ses_region.trim().to_lowercase();
    if kind == "mailgun" && !mk_provedor::dominio_ok(&dominio) {
        return Err("Informe o domínio de envio do Mailgun (por exemplo, mg.suaempresa.com.br).".into());
    }
    if kind == "ses" && !mk_provedor::regiao_aws_ok(&regiao) {
        return Err("Informe a região do Amazon SES (por exemplo, sa-east-1).".into());
    }
    run(&app, |c| {
        let eu = if provider.mailgun_eu { "eu" } else { "us" };
        for (k, v) in [("provider", kind), ("mailgun_domain", dominio.as_str()), ("mailgun_region", eu), ("ses_region", regiao.as_str())] {
            c.execute("INSERT INTO mk_settings(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![k, v.chars().take(253).collect::<String>()]).map_err(es)?;
        }
        auditar(c, "voce", "provedor de envio alterado", mk_provedor::nome_de(kind))
    })
}

/// Guarda (ou apaga, com texto vazio) a chave do provedor no Cofre. Ela nunca volta para a interface.
/// `provider` ausente = o provedor escolhido em Ajustes. SES: "ID_DA_CHAVE:SEGREDO".
#[tauri::command]
pub fn mk_key_set(app: AppHandle, state: tauri::State<'_, AppState>, key: String, provider: Option<String>) -> Result<(), String> {
    let kind = match provider {
        Some(p) => p,
        None => run(&app, |c| Ok(ajustes_provedor(c).kind))?,
    };
    if !mk_provedor::PROVEDORES.contains(&kind.as_str()) {
        return Err("Provedor desconhecido.".into());
    }
    let k = key.trim();
    if !k.is_empty() {
        mk_provedor::validar_chave(&kind, k)?;
    }
    segredos::definir_segredo(&state, mk_provedor::segredo_de(&kind), k).map_err(|_| "Desbloqueie o Cofre para guardar a chave.".to_string())?;
    run(&app, |c| auditar(c, "voce", if k.is_empty() { "chave do provedor removida" } else { "chave do provedor guardada no Cofre" }, mk_provedor::nome_de(&kind)))
}

#[tauri::command]
pub async fn mk_test_send(app: AppHandle, email: Email, to: String) -> Result<(), String> {
    let to = crate::hub::check_email(&to)?;
    if to.is_empty() {
        return Err("Informe o e-mail de teste.".into());
    }
    validar(&email.subject, &email.blocks)?;
    let prov = provedor(&app)?;
    let r = run(&app, |c| Ok(remetente(c)))?;
    if r.nome.trim().is_empty() || !email_ok(&r.email) {
        return Err("Preencha o remetente em Marketing › Ajustes.".into());
    }
    let d = Dados { nome: "Maria Exemplo".into(), empresa: "Empresa Exemplo".into(), email: to.clone() };
    let mut p = render(&email.subject, &email.preheader, &email.blocks, &d, &r, false);
    p.assunto = format!("[Teste] {}", p.assunto);
    let cl = http(&app.state::<AppState>())?;
    let (tags, descadastro) = (["exc-teste".to_string()], mailto_descadastro(&r));
    enviar_por(&cl, &prov, &Mensagem { r: &r, para: &to, nome: "", pronto: &p, tags: &tags, descadastro: &descadastro }).await?;
    run(&app, |c| auditar(c, "voce", "envio de teste", &format!("{} → {to}", email.name)))
}

#[tauri::command]
pub async fn mk_send(app: AppHandle, id: i64) -> Result<usize, String> {
    provedor(&app)?;
    let n = run(&app, |c| preparar(c, id, "voce"))?;
    let a = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = processar(a, id).await;
    });
    Ok(n)
}

#[tauri::command]
pub async fn mk_send_winner(app: AppHandle, id: i64, variant: String) -> Result<usize, String> {
    provedor(&app)?;
    let n = run(&app, |c| preparar_vencedor(c, id, &variant, "voce"))?;
    let a = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = processar(a, id).await;
    });
    Ok(n)
}

/// Pausa (o lote em andamento termina) ou retoma o envio.
#[tauri::command]
pub async fn mk_pause(app: AppHandle, id: i64, resume: bool) -> Result<(), String> {
    if resume {
        provedor(&app)?;
        run(&app, |c| {
            let x = campanha(c, id)?;
            if x.status != "pausada" {
                return Err("A campanha não está pausada.".into());
            }
            let fase2: i64 = c.query_row("SELECT COUNT(*) FROM mk_sends WHERE campaign=?1 AND phase=2", [id], |r| r.get(0)).map_err(es)?;
            let volta = if x.email_b.is_some() && fase2 == 0 { "teste_ab" } else { "enviando" };
            c.execute("UPDATE mk_campaigns SET status=?1, last_error='' WHERE id=?2", params![volta, id]).map_err(es)?;
            auditar(c, "voce", "envio retomado", &x.name)
        })?;
        let a = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = processar(a, id).await;
        });
    } else {
        run(&app, |c| {
            let x = campanha(c, id)?;
            if !matches!(x.status.as_str(), "enviando" | "teste_ab") {
                return Err("A campanha não está enviando.".into());
            }
            c.execute("UPDATE mk_campaigns SET status='pausada' WHERE id=?1", [id]).map_err(es)?;
            auditar(c, "voce", "envio pausado", &x.name)
        })?;
    }
    let _ = app.emit("mk-mudou", id);
    Ok(())
}

/// Agenda (`at` em segundos) ou desmarca (`at` = null). Dispara só com o Excalibur aberto e o Cofre desbloqueado.
#[tauri::command]
pub fn mk_schedule(app: AppHandle, id: i64, at: Option<i64>) -> Result<(), String> {
    run(&app, |c| {
        let x = campanha(c, id)?;
        if !matches!(x.status.as_str(), "rascunho" | "agendada") {
            return Err("Só dá para agendar uma campanha em rascunho.".into());
        }
        match at {
            Some(t) => {
                if t < now_secs() as i64 + 60 {
                    return Err("Escolha um horário daqui a pelo menos um minuto.".into());
                }
                if x.segment.is_none() || x.email_a.is_none() {
                    return Err("Escolha o segmento e o e-mail antes de agendar.".into());
                }
                c.execute("UPDATE mk_campaigns SET status='agendada', scheduled=?1, last_error='' WHERE id=?2", params![t, id]).map_err(es)?;
                let quando = chrono::DateTime::from_timestamp(t, 0).map(|d| d.with_timezone(&chrono::Local).format("%d/%m/%Y %H:%M").to_string()).unwrap_or_default();
                auditar(c, "voce", "campanha agendada", &format!("{} — {quando}", x.name))
            }
            None => {
                c.execute("UPDATE mk_campaigns SET status='rascunho', scheduled=NULL WHERE id=?1", [id]).map_err(es)?;
                auditar(c, "voce", "agendamento desfeito", &x.name)
            }
        }
    })?;
    agendador(&app);
    Ok(())
}

#[tauri::command]
pub async fn mk_sync(app: AppHandle, id: i64) -> Result<usize, String> {
    buscar_eventos(&app, id).await
}

#[tauri::command]
pub fn mk_stats(app: AppHandle, id: i64) -> Result<Stats, String> {
    run(&app, |c| stats(c, id))
}

#[tauri::command]
pub fn mk_report_csv(app: AppHandle, what: String, id: Option<i64>) -> Result<String, String> {
    run(&app, |c| match what.as_str() {
        "destinatarios" => csv_destinatarios(c, id.ok_or("Campanha?")?),
        "supressao" => csv_supressao(c),
        "registro" => {
            let mut out = String::from("data,quem,acao,detalhe\n");
            let mut st = c.prepare("SELECT datetime(at, 'unixepoch', 'localtime'), actor, action, detail FROM mk_audit ORDER BY id DESC").map_err(es)?;
            let mut rows = st.query([]).map_err(es)?;
            while let Some(r) = rows.next().map_err(es)? {
                let quem: String = r.get(1).map_err(es)?;
                out.push_str(&format!(
                    "{},{},{},{}\n",
                    r.get::<_, String>(0).map_err(es)?,
                    if quem == "nova" { "Nova" } else { "Você" },
                    csv_campo(&r.get::<_, String>(2).map_err(es)?),
                    csv_campo(&r.get::<_, String>(3).map_err(es)?)
                ));
            }
            Ok(out)
        }
        _ => Err("Relatório desconhecido.".into()),
    })
}

#[tauri::command]
pub fn mk_unsubs_add(app: AppHandle, emails: Vec<String>, reason: Option<String>) -> Result<usize, String> {
    run(&app, |c| {
        let mut n = 0;
        let agora = now_secs() as i64;
        for e in emails.iter().take(50_000) {
            let Ok(e) = crate::hub::check_email(e).map(|e| e.to_lowercase()) else { continue };
            if e.is_empty() {
                continue;
            }
            n += c.execute("INSERT OR IGNORE INTO mk_unsubs(email, at, reason) VALUES(?1, ?2, ?3)", params![e, agora, reason.as_deref().unwrap_or("manual")]).map_err(es)?;
        }
        auditar(c, "voce", "descadastros adicionados", &format!("{n} endereço(s)"))?;
        Ok(n)
    })
}

#[tauri::command]
pub fn mk_unsubs_list(app: AppHandle) -> Result<Vec<(String, String, i64)>, String> {
    run(&app, |c| {
        let mut st = c.prepare("SELECT email, reason, at FROM mk_unsubs ORDER BY at DESC LIMIT 500").map_err(es)?;
        let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
        Ok(v)
    })
}

#[tauri::command]
pub fn mk_unsub_remove(app: AppHandle, email: String) -> Result<(), String> {
    run(&app, |c| {
        let motivo: Option<String> = c.query_row("SELECT reason FROM mk_unsubs WHERE email=?1", [&email], |r| r.get(0)).optional().map_err(es)?;
        if matches!(motivo.as_deref(), Some("descadastro" | "spam")) {
            return Err("Quem pediu para sair ou marcou como spam só volta se pedir de novo (LGPD).".into());
        }
        c.execute("DELETE FROM mk_unsubs WHERE email=?1", [&email]).map_err(es)?;
        auditar(c, "voce", "endereço liberado da supressão", &email)
    })
}

#[tauri::command]
pub fn mk_audit_list(app: AppHandle) -> Result<Vec<(i64, String, String, String)>, String> {
    run(&app, |c| {
        let mut st = c.prepare("SELECT at, actor, action, detail FROM mk_audit ORDER BY id DESC LIMIT 300").map_err(es)?;
        let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
        Ok(v)
    })
}

/// A Nova registra as consultas que faz (as mudanças já entram pelo `actor`).
#[tauri::command]
pub fn mk_audit_add(app: AppHandle, action: String, detail: String) -> Result<(), String> {
    run(&app, |c| auditar(c, "nova", &action.chars().take(80).collect::<String>(), &detail))
}

#[tauri::command]
pub fn mk_insights(app: AppHandle) -> Result<Vec<Insight>, String> {
    run(&app, insights)
}

/// Ao abrir o app: envio interrompido fica pausado (retomar é decisão sua) e o agendador volta se houver campanha agendada.
pub fn iniciar(app: &AppHandle) {
    let _ = with(app, |c| {
        c.execute(
            "UPDATE mk_campaigns SET status='pausada', last_error='O Excalibur fechou durante o envio. Retome quando quiser.'
             WHERE status IN ('enviando','teste_ab') AND EXISTS(SELECT 1 FROM mk_sends s WHERE s.campaign=mk_campaigns.id AND s.status='fila')",
            [],
        )?;
        c.execute("UPDATE mk_campaigns SET status='enviada', finished=?1 WHERE status='enviando'", [now_secs() as i64])
    });
    agendador(app);
}

// ================================================================ autoteste: Brevo de mentira em 127.0.0.1

#[cfg(not(feature = "selftest"))]
#[tauri::command]
pub fn mk_selftest_provider() -> Result<(), String> {
    Err("Só no autoteste.".into())
}

#[cfg(feature = "selftest")]
#[tauri::command]
pub fn mk_selftest_provider(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<(), String> {
    use std::io::{BufRead, BufReader, Read, Write};
    let l = std::net::TcpListener::bind("127.0.0.1:0").map_err(es)?;
    let porta = l.local_addr().map_err(es)?.port();
    *BASE_TESTE.lock().map_err(es)? = Some(format!("http://127.0.0.1:{porta}"));
    segredos::definir_segredo(&state, mk_provedor::segredo_de("brevo"), "xkeysib-autoteste-0000000000000000")?;
    with(&app, |c| c.execute("DELETE FROM mk_settings WHERE key='provider'", []))?;
    std::thread::spawn(move || {
        let mut enviados: Vec<(String, String, String)> = Vec::new(); // (messageId, email, tag)
        for s in l.incoming().flatten() {
            let mut r = BufReader::new(&s);
            let mut linha = String::new();
            if r.read_line(&mut linha).is_err() {
                continue;
            }
            let mut tam = 0usize;
            loop {
                let mut h = String::new();
                if r.read_line(&mut h).is_err() || h == "\r\n" || h.is_empty() {
                    break;
                }
                if let Some(v) = h.to_ascii_lowercase().strip_prefix("content-length:") {
                    tam = v.trim().parse().unwrap_or(0);
                }
            }
            let mut corpo = vec![0u8; tam];
            let _ = r.read_exact(&mut corpo);
            let (status, resp) = if linha.starts_with("POST /v3/smtp/email") {
                let v: Value = serde_json::from_slice(&corpo).unwrap_or(Value::Null);
                let para = v["to"][0]["email"].as_str().unwrap_or("").to_string();
                let tag = v["tags"][0].as_str().unwrap_or("").to_string();
                let ok = v["htmlContent"].as_str().is_some_and(|h| h.contains("Descadastrar")) && v["headers"]["List-Unsubscribe"].as_str().is_some();
                if !ok {
                    ("400 Bad Request", json!({ "message": "sem rodapé" }))
                } else {
                    let mid = format!("<{}.{}@autoteste>", enviados.len(), porta);
                    enviados.push((mid.clone(), para, tag));
                    ("201 Created", json!({ "messageId": mid }))
                }
            } else if linha.starts_with("GET /v3/smtp/statistics/events") {
                // todos entregues; os de índice par abrem; os múltiplos de 4 clicam; o último pede descadastro
                let mut evs = Vec::new();
                let n = enviados.len();
                for (i, (mid, em, tag)) in enviados.iter().enumerate() {
                    if !linha.contains(&format!("tags={tag}&")) {
                        continue;
                    }
                    evs.push(json!({ "email": em, "date": "2026-12-05T10:00:00+00:00", "messageId": mid, "event": "delivered", "tag": tag }));
                    if i % 2 == 0 {
                        evs.push(json!({ "email": em, "date": "2026-12-05T10:05:00+00:00", "messageId": mid, "event": "opened", "tag": tag }));
                    }
                    if i % 4 == 0 {
                        evs.push(json!({ "email": em, "date": "2026-12-05T10:06:00+00:00", "messageId": mid, "event": "clicks", "tag": tag, "link": "https://exemplo.com/oferta" }));
                    }
                    if i + 1 == n {
                        evs.push(json!({ "email": em, "date": "2026-12-05T10:07:00+00:00", "messageId": mid, "event": "unsubscribed", "tag": tag }));
                    }
                }
                ("200 OK", json!({ "events": if linha.contains("offset=0") { evs } else { vec![] } }))
            } else {
                ("404 Not Found", json!({ "message": "?" }))
            };
            let b = resp.to_string();
            let mut s = s;
            let _ = write!(s, "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{b}", b.len());
        }
    });
    Ok(())
}

// ================================================================ testes

#[cfg(test)]
mod tests {
    use super::*;

    fn banco() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        c.execute_batch("CREATE TABLE op_parties(id INTEGER PRIMARY KEY); CREATE TABLE op_proposals(id INTEGER PRIMARY KEY);").unwrap();
        c.execute_batch(crate::hub::SCHEMA).unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c
    }

    fn lead(c: &Connection, nome: &str, email: &str, origem: &str, criado: i64) -> i64 {
        c.execute("INSERT INTO hub_leads(name, email, source, company, created, updated) VALUES(?1, ?2, ?3, 'ACME', ?4, ?4)", params![nome, email, origem, criado]).unwrap();
        c.last_insert_rowid()
    }

    fn regra(j: &str) -> No {
        serde_json::from_str(j).unwrap()
    }

    #[test]
    fn regra_vira_sql_parametrizado() {
        let r = regra(r#"{"op":"e","itens":[{"campo":"nome","cmp":"contem","valor":"50%_'; DROP"},{"op":"ou","itens":[{"campo":"origem","cmp":"igual","valor":"site"},{"campo":"abriu","cmp":"sim"}]}]}"#);
        let (sql, args) = compilar(&r, 1000).unwrap();
        assert!(!sql.contains("DROP") && !sql.contains("50"), "valor nunca entra no SQL: {sql}");
        assert_eq!(args.len(), 2);
        assert_eq!(args[0], SqlValue::Text("%50\\%\\_'; drop%".into()));
        assert!(compilar(&regra(r#"{"campo":"senha","cmp":"igual","valor":"x"}"#), 0).is_err());
        assert!(compilar(&regra(r#"{"campo":"nome","cmp":"antes","valor":"x"}"#), 0).is_err());
        assert!(compilar(&regra(r#"{"op":"talvez","itens":[]}"#), 0).is_err());
        let fundo = r#"{"op":"e","itens":[{"op":"e","itens":[{"op":"e","itens":[{"op":"e","itens":[{"op":"e","itens":[{"op":"e","itens":[]}]}]}]}]}]}"#;
        assert!(compilar(&regra(fundo), 0).is_err(), "aninhamento limitado");
    }

    #[test]
    fn segmento_conta_e_lista_sem_repetir_nem_suprimidos() {
        let c = banco();
        lead(&c, "Ana Lima", "ana@a.com", "site", 100);
        lead(&c, "Bruno", "BRUNO@b.com ", "evento", 200);
        lead(&c, "Ana de novo", "ana@a.com", "site", 300);
        lead(&c, "Sem e-mail", "", "site", 300);
        c.execute("INSERT INTO hub_contacts(name, email, created, updated) VALUES('Ana Contato', 'ana@a.com', 1, 1)", []).unwrap();
        c.execute("INSERT INTO hub_contacts(name, email, created, updated) VALUES('Caio', 'caio@c.com', 1, 1)", []).unwrap();
        let todos = regra(r#"{"op":"e","itens":[]}"#);
        assert_eq!(contar(&c, &todos).unwrap(), 3);
        let p = publico(&c, &todos, None).unwrap();
        assert_eq!(p.iter().map(|p| p.email.as_str()).collect::<Vec<_>>(), ["ana@a.com", "bruno@b.com", "caio@c.com"]);
        assert_eq!(p[0].kind, "contato", "o contato vence o lead com o mesmo e-mail");
        c.execute("INSERT INTO mk_unsubs(email, at) VALUES('bruno@b.com', 1)", []).unwrap();
        assert_eq!(contar(&c, &todos).unwrap(), 2);
        let site = regra(r#"{"op":"ou","itens":[{"campo":"origem","cmp":"igual","valor":"evento"},{"campo":"dominio","cmp":"igual","valor":"C.COM"}]}"#);
        assert_eq!(publico(&c, &site, None).unwrap().iter().map(|p| p.email.clone()).collect::<Vec<_>>(), ["caio@c.com"]);
        let datas = regra(r#"{"campo":"criado","cmp":"ultimos_dias","valor":"1"}"#);
        assert_eq!(contar(&c, &datas).unwrap(), 0);
    }

    #[test]
    fn mesclar_e_escapar() {
        let d = Dados { nome: "Ana <b>Lima</b>".into(), empresa: "".into(), email: "ana@a.com".into() };
        assert_eq!(mesclar("Oi {{primeiro_nome}}, da {{empresa|sua empresa}} {{x}}", &d), "Oi Ana, da sua empresa {{x}}");
        assert_eq!(etiquetas_desconhecidas("{{nome}} {{x}} {{ y | z }} {{x}}"), ["x", "y"]);
        let r = Remetente { nome: "Loja".into(), email: "loja@l.com".into(), endereco: "Rua 1".into() };
        let blocos = vec![Bloco::Titulo { texto: "Olá {{nome}}".into() }, Bloco::Botao { texto: "Ver".into(), url: "https://l.com/?a=1&b=\"2\"".into() }, Bloco::Imagem { url: "https://img.l.com/x.png".into(), alt: "".into() }];
        let p = render("Oferta {{primeiro_nome}}", "", &blocos, &d, &r, false);
        assert!(p.html.contains("Olá Ana &lt;b&gt;Lima&lt;/b&gt;") && !p.html.contains("<b>Lima"));
        assert!(p.html.contains("Descadastrar") && p.html.contains("mailto:loja@l.com?subject=Descadastrar") && p.html.contains("Rua 1"));
        assert!(p.html.contains("<img src=\"https://img.l.com/x.png\""));
        assert!(p.texto.contains("Descadastrar: mailto:"));
        let pv = render("x", "", &blocos, &d, &r, true);
        assert!(!pv.html.contains("<img"), "a prévia não carrega imagem remota");
        assert!(validar("x", &[Bloco::Botao { texto: "a".into(), url: "javascript:alert(1)".into() }]).is_err());
        assert!(validar("x", &[Bloco::Imagem { url: "http://a.com/x.png".into(), alt: "".into() }]).is_err());
        assert!(validar("Oi {{sobrenome}}", &[]).is_err());
        let corpo = corpo_brevo(&r, "ana@a.com", "Ana", &p, &["exc-c1".into()]);
        assert_eq!(corpo["headers"]["List-Unsubscribe"], "<mailto:loja@l.com?subject=Descadastrar>");
        assert_eq!(corpo["tags"][0], "exc-c1");
    }

    #[test]
    fn ab_amostra_e_sugestao() {
        assert_eq!(tamanho_ab(1000, 10), 100);
        assert_eq!(tamanho_ab(3, 50), 1);
        assert_eq!(tamanho_ab(7, 10), 1);
        assert_eq!(tamanho_ab(1, 20), 0);
        let n = |env, ab, cl| Numeros { enviados: env, aberturas: ab, cliques: cl, ..Default::default() };
        assert_eq!(sugerir(&n(100, 30, 5), &n(100, 40, 3)), "a");
        assert_eq!(sugerir(&n(100, 30, 5), &n(100, 40, 5)), "b");
        assert_eq!(sugerir(&n(100, 30, 5), &n(100, 30, 5)), "");
        assert_eq!(taxa(1, 3), 333);
    }

    #[test]
    fn fila_ab_eventos_e_supressao() {
        let c = banco();
        for i in 0..40 {
            lead(&c, &format!("Pessoa {i}"), &format!("p{i}@x.com"), "site", 10);
        }
        let seg = salvar_segmento(&c, &Segmento { id: 0, name: "Todos".into(), rule: regra(r#"{"op":"e","itens":[]}"#), count: 0 }, "voce").unwrap();
        let mk = |n: &str| salvar_email(&c, &Email { id: 0, name: n.into(), subject: format!("Assunto {n}"), preheader: "".into(), blocks: vec![Bloco::Texto { texto: "Oi {{primeiro_nome}}".into() }], updated: 0 }, "nova").unwrap();
        let (a, b) = (mk("A"), mk("B"));
        let camp = Campanha { id: 0, name: "Natal".into(), segment: Some(seg), email_a: Some(a), email_b: Some(b), ab_pct: 10, winner: "".into(), status: "".into(), scheduled: None, started: None, finished: None, synced: None, last_error: "".into(), created: 0 };
        let id = salvar_campanha(&c, &camp, "voce").unwrap();
        assert!(preparar(&c, id, "voce").unwrap_err().contains("remetente"));
        for (k, v) in [("from_name", "Loja"), ("from_email", "loja@l.com"), ("address", "Rua 1, São Paulo")] {
            c.execute("INSERT INTO mk_settings VALUES(?1, ?2)", params![k, v]).unwrap();
        }
        assert_eq!(preparar(&c, id, "voce").unwrap(), 8, "4 + 4 no teste");
        assert_eq!(campanha(&c, id).unwrap().status, "teste_ab");
        assert!(preparar_vencedor(&c, id, "a", "voce").unwrap_err().contains("Espere"));
        c.execute("UPDATE mk_sends SET status='enviado', message_id='<m' || id || '>' WHERE campaign=?1", [id]).unwrap();
        let evs = ler_eventos(&json!({ "events": [
            { "email": "x", "date": "2026-12-05T10:00:00-03:00", "messageId": "<m1>", "event": "opened" },
            { "date": "2026-12-05T10:00:00-03:00", "messageId": "<m1>", "event": "opened" },
            { "email": "", "date": "2026-12-05T10:01:00-03:00", "messageId": "<m2>", "event": "clicks", "link": "https://l.com" },
            { "email": "", "date": "2026-12-05T10:02:00-03:00", "messageId": "<m3>", "event": "unsubscribed" },
            { "email": "", "date": "2026-12-05T10:02:00-03:00", "messageId": "<m3>", "event": "loadedByProxy" },
            { "email": "", "date": "ontem", "messageId": "<m3>", "event": "opened" },
        ]}));
        assert_eq!(evs.len(), 4);
        assert_eq!(gravar_eventos(&c, &evs).unwrap(), 3, "evento repetido não conta duas vezes");
        assert_eq!(gravar_eventos(&c, &evs).unwrap(), 0);
        let s = stats(&c, id).unwrap();
        assert_eq!((s.total.enviados, s.total.aberturas, s.total.cliques, s.total.descadastros), (8, 2, 1, 1));
        assert_eq!(s.links, vec![("https://l.com".to_string(), 1)]);
        let n = preparar_vencedor(&c, id, "b", "voce").unwrap();
        assert_eq!(n, 40 - 8, "o restante; quem saiu já não estava (mas recebeu antes)");
        let csv = csv_destinatarios(&c, id).unwrap();
        assert_eq!(csv.lines().count(), 41);
        assert!(csv.lines().nth(1).unwrap().contains(",A,1,enviado,"));
        assert_eq!(c.query_row("SELECT COUNT(*) FROM mk_audit WHERE actor='nova'", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
        // segmento "abriu a campanha"
        let abriu = regra(&format!(r#"{{"campo":"abriu_campanha","cmp":"sim","valor":"{id}"}}"#));
        assert_eq!(contar(&c, &abriu).unwrap(), 2);
    }

    #[test]
    fn csv_neutraliza_formulas() {
        assert_eq!(csv_campo("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
        assert_eq!(csv_campo("Ana, Lima"), "\"Ana, Lima\"");
        assert_eq!(csv_campo("ok"), "ok");
    }

    #[test]
    fn cinquenta_mil_leads_contam_rapido() {
        let c = banco();
        let tx = c.unchecked_transaction().unwrap();
        {
            let mut st = tx.prepare("INSERT INTO hub_leads(name, email, source, company, created, updated) VALUES(?1, ?2, ?3, 'ACME', ?4, ?4)").unwrap();
            for i in 0..50_000 {
                st.execute(params![format!("Pessoa {i}"), format!("p{i}@d{}.com", i % 50), ["site", "evento", "redes"][i % 3], i as i64]).unwrap();
            }
        }
        tx.commit().unwrap();
        let r = regra(r#"{"op":"e","itens":[{"campo":"origem","cmp":"igual","valor":"site"},{"op":"ou","itens":[{"campo":"dominio","cmp":"comeca","valor":"d1"},{"campo":"abriu","cmp":"nao"}]}]}"#);
        let t = std::time::Instant::now();
        let n = contar(&c, &r).unwrap();
        let ms = t.elapsed().as_millis();
        assert!(n > 16_000, "{n}");
        eprintln!("50 mil leads: contagem em {ms} ms");
        assert!(ms < 3000, "contagem lenta: {ms} ms");
    }
}
