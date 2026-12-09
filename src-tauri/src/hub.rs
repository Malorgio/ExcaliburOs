//! Hub (CRM): contas, contatos, leads, oportunidades (funil de vendas) e atividades. Tudo no SQLite local;
//! valores em centavos (inteiros).
//!
//! O modelo segue o do SuiteCRM 7 (Accounts, Contacts, Leads, Opportunities, Calls/Meetings/Tasks/Notes e a
//! conversão de lead), mas foi **reescrito do zero**: nenhum código PHP do SuiteCRM é usado (decisão #40).
//! As classes de falha que o SuiteCRM corrigiu em 2026 não têm onde acontecer aqui:
//! - todo SQL é fixo e parametrizado — nenhum texto do usuário vira pedaço de consulta (as injeções de SQL dos
//!   relatórios e da autenticação do SuiteCRM vinham de campos concatenados);
//! - nenhum código é gerado, avaliado ou instalado em tempo de execução (o RCE do Module Loader não tem análogo);
//! - nenhum arquivo é recebido e nenhum pedido de rede é feito;
//! - a interface só mostra texto (`textContent`), nunca HTML guardado; site da conta só `http(s)://`.

use crate::db::with;
use crate::state::now_secs;
use chrono::Datelike;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS hub_accounts(id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'cliente',
  industry TEXT NOT NULL DEFAULT '', doc TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  op_party INTEGER REFERENCES op_parties(id) ON DELETE SET NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS hub_contacts(id INTEGER PRIMARY KEY, account INTEGER REFERENCES hub_accounts(id) ON DELETE SET NULL,
  name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS hub_contacts_account ON hub_contacts(account);
CREATE TABLE IF NOT EXISTS hub_opps(id INTEGER PRIMARY KEY, title TEXT NOT NULL,
  account INTEGER REFERENCES hub_accounts(id) ON DELETE SET NULL, contact INTEGER REFERENCES hub_contacts(id) ON DELETE SET NULL,
  stage TEXT NOT NULL DEFAULT 'prospeccao', amount INTEGER NOT NULL DEFAULT 0, probability INTEGER NOT NULL DEFAULT 10,
  close_date TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', op_proposal INTEGER REFERENCES op_proposals(id) ON DELETE SET NULL,
  closed INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS hub_opps_account ON hub_opps(account);
CREATE TABLE IF NOT EXISTS hub_leads(id INTEGER PRIMARY KEY, name TEXT NOT NULL, company TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'outro', status TEXT NOT NULL DEFAULT 'novo',
  notes TEXT NOT NULL DEFAULT '', account INTEGER REFERENCES hub_accounts(id) ON DELETE SET NULL,
  contact INTEGER REFERENCES hub_contacts(id) ON DELETE SET NULL, opp INTEGER REFERENCES hub_opps(id) ON DELETE SET NULL,
  created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS hub_activities(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, due TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0, parent_kind TEXT NOT NULL DEFAULT '', parent_id INTEGER, notes TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL, updated INTEGER NOT NULL, in_agenda INTEGER NOT NULL DEFAULT 1, agenda_event INTEGER, agenda_reminder INTEGER);
CREATE INDEX IF NOT EXISTS hub_activities_parent ON hub_activities(parent_kind, parent_id);
";

/// Colunas que chegaram depois da primeira versão do Hub (bancos criados por ela ganham as colunas na abertura).
pub fn migrate(c: &Connection) -> rusqlite::Result<()> {
    let mut st = c.prepare("PRAGMA table_info(hub_activities)")?;
    let names: Vec<String> = st.query_map([], |r| r.get(1))?.collect::<Result<_, _>>()?;
    for (col, ddl) in [
        ("in_agenda", "ALTER TABLE hub_activities ADD COLUMN in_agenda INTEGER NOT NULL DEFAULT 1"),
        ("agenda_event", "ALTER TABLE hub_activities ADD COLUMN agenda_event INTEGER"),
        ("agenda_reminder", "ALTER TABLE hub_activities ADD COLUMN agenda_reminder INTEGER"),
    ] {
        if !names.iter().any(|n| n == col) {
            c.execute_batch(ddl)?;
        }
    }
    Ok(())
}

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Roda `f` com a conexão; erros de validação (String) e de banco saem como a mesma mensagem.
fn run<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    with(app, |c| Ok(f(c)))?
}

// ---------------------------------------------------------------- vocabulário (chaves fixas; rótulos na interface)

/// Etapas do funil e a probabilidade padrão de cada uma (mesma ideia da tabela de etapas do SuiteCRM, enxugada).
pub const STAGES: &[(&str, i64)] = &[("prospeccao", 10), ("qualificacao", 20), ("proposta", 65), ("negociacao", 80), ("ganha", 100), ("perdida", 0)];
pub const ACCOUNT_KINDS: &[&str] = &["cliente", "prospect", "parceiro", "fornecedor", "outro"];
pub const LEAD_STATUS: &[&str] = &["novo", "contato", "qualificado", "descartado", "convertido"];
pub const LEAD_SOURCES: &[&str] = &["site", "indicacao", "evento", "telefone", "email", "redes", "outro"];
pub const ACTIVITY_KINDS: &[&str] = &["tarefa", "ligacao", "reuniao", "nota", "email"];

fn kind_label(k: &str) -> &'static str {
    match k {
        "tarefa" => "Tarefa",
        "ligacao" => "Ligação",
        "reuniao" => "Reunião",
        "nota" => "Nota",
        "email" => "E-mail",
        _ => "Atividade",
    }
}

fn parent_label(k: &str) -> &'static str {
    match k {
        "conta" => "Conta",
        "contato" => "Contato",
        "lead" => "Lead",
        "oportunidade" => "Oportunidade",
        _ => "",
    }
}
pub const PARENT_KINDS: &[&str] = &["", "conta", "contato", "lead", "oportunidade"];

pub fn stage_probability(stage: &str) -> Option<i64> {
    STAGES.iter().find(|s| s.0 == stage).map(|s| s.1)
}

pub fn is_closed(stage: &str) -> bool {
    stage == "ganha" || stage == "perdida"
}

fn stage_rank(stage: &str) -> usize {
    STAGES.iter().position(|s| s.0 == stage).unwrap_or(0)
}

/// Previsão ponderada (centavos): soma de valor × probabilidade das oportunidades em aberto. A tela calcula com
/// `forecast()` de hub-core.js; esta versão fixa o arredondamento nos testes (os dois lados precisam bater).
#[cfg_attr(not(test), allow(dead_code))]
pub fn forecast(opps: &[(i64, i64, &str)]) -> i64 {
    opps.iter().filter(|o| !is_closed(o.2)).map(|o| (o.0 as i128 * o.1 as i128 + 50).div_euclid(100) as i64).sum()
}

// ---------------------------------------------------------------- validação

fn clean(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control() || *c == '\n').take(max).collect::<String>().trim().to_string()
}

fn one_of(v: &str, list: &[&str], what: &str) -> Result<(), String> {
    if list.contains(&v) {
        Ok(())
    } else {
        Err(format!("{what} inválido."))
    }
}

/// Vazio ou um e-mail plausível (uma @, sem espaços, domínio com ponto).
pub fn check_email(s: &str) -> Result<String, String> {
    let s = clean(s, 160);
    if s.is_empty() {
        return Ok(s);
    }
    let ok = match s.split_once('@') {
        Some((user, domain)) => {
            !user.is_empty()
                && !domain.contains('@')
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
                && !s.chars().any(|c| c.is_whitespace() || c == '<' || c == '>' || c == '"')
        }
        None => false,
    };
    if ok {
        Ok(s)
    } else {
        Err("E-mail inválido.".into())
    }
}

/// Vazio ou endereço `http(s)://` (sem esquema vira `https://`). Outros esquemas (`javascript:`, `file:`…) são recusados.
pub fn check_website(s: &str) -> Result<String, String> {
    let s = clean(s, 300);
    if s.is_empty() {
        return Ok(s);
    }
    if s.chars().any(char::is_whitespace) {
        return Err("Site inválido.".into());
    }
    let lower = s.to_ascii_lowercase();
    // "algo:" sem ponto antes dos dois-pontos é um esquema (javascript:, data:, file:, mailto:…), não um domínio
    let has_other_scheme = lower.split_once(':').is_some_and(|(head, _)| !head.contains('.'));
    let full = if lower.starts_with("https://") || lower.starts_with("http://") {
        s
    } else if has_other_scheme {
        return Err("Use um endereço http:// ou https://.".into());
    } else {
        format!("https://{s}")
    };
    match url::Url::parse(&full) {
        Ok(u) if (u.scheme() == "https" || u.scheme() == "http") && u.host_str().is_some_and(|h| h.contains('.')) => Ok(full),
        _ => Err("Site inválido.".into()),
    }
}

/// Vazio, `AAAA-MM-DD` ou `AAAA-MM-DDTHH:MM`.
pub fn check_due(s: &str) -> Result<String, String> {
    let s = s.trim();
    if s.is_empty()
        || chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").is_ok()
        || chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M").is_ok()
    {
        Ok(s.to_string())
    } else {
        Err("Data inválida.".into())
    }
}

fn check_date(s: &str) -> Result<String, String> {
    let s = s.trim();
    if s.is_empty() || chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").is_ok() {
        Ok(s.to_string())
    } else {
        Err("Data de fechamento inválida.".into())
    }
}

fn need(name: String, msg: &str) -> Result<String, String> {
    if name.is_empty() {
        Err(msg.into())
    } else {
        Ok(name)
    }
}

// ---------------------------------------------------------------- tipos

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Account {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub industry: String,
    pub doc: String,
    pub email: String,
    pub phone: String,
    pub website: String,
    pub city: String,
    pub notes: String,
    pub op_party: Option<i64>,
    pub created: i64,
    pub updated: i64,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Contact {
    pub id: i64,
    pub account: Option<i64>,
    pub name: String,
    pub role: String,
    pub email: String,
    pub phone: String,
    pub notes: String,
    pub created: i64,
    pub updated: i64,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Lead {
    pub id: i64,
    pub name: String,
    pub company: String,
    pub email: String,
    pub phone: String,
    pub source: String,
    pub status: String,
    pub notes: String,
    pub account: Option<i64>,
    pub contact: Option<i64>,
    pub opp: Option<i64>,
    pub created: i64,
    pub updated: i64,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Opp {
    pub id: i64,
    pub title: String,
    pub account: Option<i64>,
    pub contact: Option<i64>,
    pub stage: String,
    pub amount: i64,
    pub probability: i64,
    pub close_date: String,
    pub notes: String,
    pub op_proposal: Option<i64>,
    /// quando foi ganha/perdida (segundos); 0 = em aberto
    pub closed: i64,
    pub created: i64,
    pub updated: i64,
    /// número e situação da proposta no Operador (só leitura)
    pub proposal_number: String,
    pub proposal_status: String,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Activity {
    pub id: i64,
    pub kind: String,
    pub subject: String,
    pub due: String,
    pub done: bool,
    pub parent_kind: String,
    pub parent_id: Option<i64>,
    pub notes: String,
    pub created: i64,
    pub updated: i64,
    /// espelhar na Agenda (evento ou lembrete); desliga sozinho se a pessoa apagar o item na Agenda
    #[serde(default = "yes")]
    pub in_agenda: bool,
    /// vínculos com a Agenda (só leitura)
    pub agenda_event: Option<i64>,
    pub agenda_reminder: Option<i64>,
}

fn yes() -> bool {
    true
}

#[derive(Serialize, Default)]
pub struct HubData {
    pub accounts: Vec<Account>,
    pub contacts: Vec<Contact>,
    pub leads: Vec<Lead>,
    pub opps: Vec<Opp>,
    pub activities: Vec<Activity>,
}

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct ImportRow {
    /// linha no arquivo (para a mensagem de erro); 0 = calcular pela posição
    pub line: usize,
    pub name: String,
    pub company: String,
    pub role: String,
    pub email: String,
    pub phone: String,
    pub notes: String,
    pub source: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct ImportResult {
    pub imported: usize,
    pub accounts: usize,
    /// (linha, motivo)
    pub skipped: Vec<(usize, String)>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Converted {
    pub account: Option<i64>,
    pub contact: i64,
    pub opp: Option<i64>,
}

// ---------------------------------------------------------------- leitura

const ACCOUNT_COLS: &str = "id,name,kind,industry,doc,email,phone,website,city,notes,op_party,created,updated";
const CONTACT_COLS: &str = "id,account,name,role,email,phone,notes,created,updated";
const LEAD_COLS: &str = "id,name,company,email,phone,source,status,notes,account,contact,opp,created,updated";
const OPP_SELECT: &str = "SELECT o.id,o.title,o.account,o.contact,o.stage,o.amount,o.probability,o.close_date,o.notes,o.op_proposal,o.closed,o.created,o.updated,\
  COALESCE(p.number,''),COALESCE(p.status,'') FROM hub_opps o LEFT JOIN op_proposals p ON p.id=o.op_proposal";
const ACTIVITY_COLS: &str = "id,kind,subject,due,done,parent_kind,parent_id,notes,created,updated,in_agenda,agenda_event,agenda_reminder";

fn account_row(r: &rusqlite::Row) -> rusqlite::Result<Account> {
    Ok(Account {
        id: r.get(0)?,
        name: r.get(1)?,
        kind: r.get(2)?,
        industry: r.get(3)?,
        doc: r.get(4)?,
        email: r.get(5)?,
        phone: r.get(6)?,
        website: r.get(7)?,
        city: r.get(8)?,
        notes: r.get(9)?,
        op_party: r.get(10)?,
        created: r.get(11)?,
        updated: r.get(12)?,
    })
}

fn contact_row(r: &rusqlite::Row) -> rusqlite::Result<Contact> {
    Ok(Contact { id: r.get(0)?, account: r.get(1)?, name: r.get(2)?, role: r.get(3)?, email: r.get(4)?, phone: r.get(5)?, notes: r.get(6)?, created: r.get(7)?, updated: r.get(8)? })
}

fn lead_row(r: &rusqlite::Row) -> rusqlite::Result<Lead> {
    Ok(Lead {
        id: r.get(0)?,
        name: r.get(1)?,
        company: r.get(2)?,
        email: r.get(3)?,
        phone: r.get(4)?,
        source: r.get(5)?,
        status: r.get(6)?,
        notes: r.get(7)?,
        account: r.get(8)?,
        contact: r.get(9)?,
        opp: r.get(10)?,
        created: r.get(11)?,
        updated: r.get(12)?,
    })
}

fn opp_row(r: &rusqlite::Row) -> rusqlite::Result<Opp> {
    Ok(Opp {
        id: r.get(0)?,
        title: r.get(1)?,
        account: r.get(2)?,
        contact: r.get(3)?,
        stage: r.get(4)?,
        amount: r.get(5)?,
        probability: r.get(6)?,
        close_date: r.get(7)?,
        notes: r.get(8)?,
        op_proposal: r.get(9)?,
        closed: r.get(10)?,
        created: r.get(11)?,
        updated: r.get(12)?,
        proposal_number: r.get(13)?,
        proposal_status: r.get(14)?,
    })
}

fn activity_row(r: &rusqlite::Row) -> rusqlite::Result<Activity> {
    Ok(Activity {
        id: r.get(0)?,
        kind: r.get(1)?,
        subject: r.get(2)?,
        due: r.get(3)?,
        done: r.get::<_, i64>(4)? != 0,
        parent_kind: r.get(5)?,
        parent_id: r.get(6)?,
        notes: r.get(7)?,
        created: r.get(8)?,
        updated: r.get(9)?,
        in_agenda: r.get::<_, i64>(10)? != 0,
        agenda_event: r.get(11)?,
        agenda_reminder: r.get(12)?,
    })
}

fn all<T>(c: &Connection, sql: &str, f: fn(&rusqlite::Row) -> rusqlite::Result<T>) -> rusqlite::Result<Vec<T>> {
    let mut s = c.prepare(sql)?;
    let rows = s.query_map([], f)?;
    rows.collect()
}

/// Tudo do Hub. Antes, traz da Agenda o "feito" dos lembretes espelhados (marcar lá conclui aqui, e vice-versa).
pub fn load_all(c: &Connection) -> rusqlite::Result<HubData> {
    c.execute(
        "UPDATE hub_activities SET done=(SELECT r.done FROM agenda_reminders r WHERE r.id=hub_activities.agenda_reminder), updated=?1
         WHERE agenda_reminder IS NOT NULL AND done <> (SELECT r.done FROM agenda_reminders r WHERE r.id=hub_activities.agenda_reminder)",
        [now_secs() as i64],
    )?;
    Ok(HubData {
        accounts: all(c, &format!("SELECT {ACCOUNT_COLS} FROM hub_accounts ORDER BY name COLLATE NOCASE"), account_row)?,
        contacts: all(c, &format!("SELECT {CONTACT_COLS} FROM hub_contacts ORDER BY name COLLATE NOCASE"), contact_row)?,
        leads: all(c, &format!("SELECT {LEAD_COLS} FROM hub_leads ORDER BY created DESC, id DESC"), lead_row)?,
        opps: all(c, &format!("{OPP_SELECT} ORDER BY CASE o.close_date WHEN '' THEN 1 ELSE 0 END, o.close_date, o.id"), opp_row)?,
        activities: all(c, &format!("SELECT {ACTIVITY_COLS} FROM hub_activities ORDER BY done, CASE due WHEN '' THEN 1 ELSE 0 END, due, id"), activity_row)?,
    })
}

fn get_account(c: &Connection, id: i64) -> Result<Account, String> {
    c.query_row(&format!("SELECT {ACCOUNT_COLS} FROM hub_accounts WHERE id=?1"), [id], account_row).optional().map_err(es)?.ok_or_else(|| "Conta não encontrada.".into())
}

fn get_lead(c: &Connection, id: i64) -> Result<Lead, String> {
    c.query_row(&format!("SELECT {LEAD_COLS} FROM hub_leads WHERE id=?1"), [id], lead_row).optional().map_err(es)?.ok_or_else(|| "Lead não encontrado.".into())
}

fn get_activity(c: &Connection, id: i64) -> Result<Activity, String> {
    c.query_row(&format!("SELECT {ACTIVITY_COLS} FROM hub_activities WHERE id=?1"), [id], activity_row).optional().map_err(es)?.ok_or_else(|| "Atividade não encontrada.".into())
}

fn get_opp(c: &Connection, id: i64) -> Result<Opp, String> {
    c.query_row(&format!("{OPP_SELECT} WHERE o.id=?1"), [id], opp_row).optional().map_err(es)?.ok_or_else(|| "Oportunidade não encontrada.".into())
}

/// Confere se o registro existe. `sql` é sempre uma das constantes abaixo (nunca texto do usuário).
fn exists(c: &Connection, sql: &'static str, id: i64) -> Result<bool, String> {
    c.query_row(sql, [id], |_| Ok(())).optional().map(|o| o.is_some()).map_err(es)
}
const HAS_ACCOUNT: &str = "SELECT 1 FROM hub_accounts WHERE id=?1";
const HAS_CONTACT: &str = "SELECT 1 FROM hub_contacts WHERE id=?1";
const HAS_LEAD: &str = "SELECT 1 FROM hub_leads WHERE id=?1";
const HAS_OPP: &str = "SELECT 1 FROM hub_opps WHERE id=?1";
const HAS_PROPOSAL: &str = "SELECT 1 FROM op_proposals WHERE id=?1";
const HAS_EVENT: &str = "SELECT 1 FROM agenda_events WHERE id=?1";
const HAS_REMINDER: &str = "SELECT 1 FROM agenda_reminders WHERE id=?1";

fn check_ref(c: &Connection, sql: &'static str, id: Option<i64>, msg: &str) -> Result<Option<i64>, String> {
    match id {
        Some(i) if i > 0 => {
            if exists(c, sql, i)? {
                Ok(Some(i))
            } else {
                Err(msg.into())
            }
        }
        _ => Ok(None),
    }
}

fn updated_one(n: usize) -> Result<(), String> {
    if n == 1 {
        Ok(())
    } else {
        Err("Registro não encontrado (talvez já tenha sido excluído).".into())
    }
}

// ---------------------------------------------------------------- gravação

pub fn save_account(c: &Connection, a: &Account) -> Result<i64, String> {
    let name = need(clean(&a.name, 160), "Informe o nome da conta.")?;
    let kind = if a.kind.is_empty() { "cliente".to_string() } else { a.kind.clone() };
    one_of(&kind, ACCOUNT_KINDS, "Tipo de conta")?;
    let doc = crate::operador::check_doc(&a.doc)?;
    let email = check_email(&a.email)?;
    let website = check_website(&a.website)?;
    let (industry, phone, city, notes) = (clean(&a.industry, 80), clean(&a.phone, 40), clean(&a.city, 80), clean(&a.notes, 4000));
    let now = now_secs() as i64;
    // cadastro único (#149): nome, documento, e-mail e telefone também vão para o parceiro ligado à conta
    let tx = c.unchecked_transaction().map_err(es)?;
    let id = if a.id > 0 {
        let parte: Option<i64> = tx.query_row("SELECT op_party FROM hub_accounts WHERE id=?1", [a.id], |r| r.get(0)).optional().map_err(es)?.flatten();
        crate::parceiros::conferir_doc(&tx, &doc, parte)?;
        let n = tx
            .execute(
                "UPDATE hub_accounts SET name=?2,kind=?3,industry=?4,doc=?5,email=?6,phone=?7,website=?8,city=?9,notes=?10,updated=?11 WHERE id=?1",
                params![a.id, name, kind, industry, doc, email, phone, website, city, notes, now],
            )
            .map_err(es)?;
        updated_one(n)?;
        resync_parent(&tx, "conta", a.id)?;
        a.id
    } else {
        // documento já cadastrado: a conta nova se liga ao parceiro que existe (vincular_conta)
        tx.execute(
            "INSERT INTO hub_accounts(name,kind,industry,doc,email,phone,website,city,notes,created,updated) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)",
            params![name, kind, industry, doc, email, phone, website, city, notes, now],
        )
        .map_err(es)?;
        tx.last_insert_rowid()
    };
    crate::parceiros::da_conta(&tx, id)?;
    tx.commit().map_err(es)?;
    Ok(id)
}

pub fn save_contact(c: &Connection, x: &Contact) -> Result<i64, String> {
    let name = need(clean(&x.name, 160), "Informe o nome do contato.")?;
    let account = check_ref(c, HAS_ACCOUNT, x.account, "A conta escolhida não existe mais.")?;
    let email = check_email(&x.email)?;
    let (role, phone, notes) = (clean(&x.role, 80), clean(&x.phone, 40), clean(&x.notes, 4000));
    let now = now_secs() as i64;
    if x.id > 0 {
        let n = c
            .execute(
                "UPDATE hub_contacts SET account=?2,name=?3,role=?4,email=?5,phone=?6,notes=?7,updated=?8 WHERE id=?1",
                params![x.id, account, name, role, email, phone, notes, now],
            )
            .map_err(es)?;
        updated_one(n)?;
        resync_parent(c, "contato", x.id)?;
        Ok(x.id)
    } else {
        c.execute(
            "INSERT INTO hub_contacts(account,name,role,email,phone,notes,created,updated) VALUES(?1,?2,?3,?4,?5,?6,?7,?7)",
            params![account, name, role, email, phone, notes, now],
        )
        .map_err(es)?;
        Ok(c.last_insert_rowid())
    }
}

pub fn save_lead(c: &Connection, l: &Lead) -> Result<i64, String> {
    let name = need(clean(&l.name, 160), "Informe o nome do lead.")?;
    let source = if l.source.is_empty() { "outro".to_string() } else { l.source.clone() };
    let status = if l.status.is_empty() { "novo".to_string() } else { l.status.clone() };
    one_of(&source, LEAD_SOURCES, "Origem")?;
    one_of(&status, LEAD_STATUS, "Situação")?;
    let email = check_email(&l.email)?;
    let (company, phone, notes) = (clean(&l.company, 160), clean(&l.phone, 40), clean(&l.notes, 4000));
    let now = now_secs() as i64;
    if l.id > 0 {
        let old = get_lead(c, l.id)?;
        // "convertido" só pela conversão (que cria conta, contato e oportunidade); um lead convertido não volta atrás
        if status == "convertido" && old.status != "convertido" {
            return Err("Use “Converter” para transformar o lead em conta e contato.".into());
        }
        let status = if old.status == "convertido" { old.status } else { status };
        let n = c
            .execute(
                "UPDATE hub_leads SET name=?2,company=?3,email=?4,phone=?5,source=?6,status=?7,notes=?8,updated=?9 WHERE id=?1",
                params![l.id, name, company, email, phone, source, status, notes, now],
            )
            .map_err(es)?;
        updated_one(n)?;
        resync_parent(c, "lead", l.id)?;
        Ok(l.id)
    } else {
        if status == "convertido" {
            return Err("Um lead novo não pode nascer convertido.".into());
        }
        c.execute(
            "INSERT INTO hub_leads(name,company,email,phone,source,status,notes,created,updated) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?8)",
            params![name, company, email, phone, source, status, notes, now],
        )
        .map_err(es)?;
        Ok(c.last_insert_rowid())
    }
}

/// Situação de fechamento: entra em ganha/perdida → agora; sai → 0; continua → mantém.
fn closed_at(stage: &str, before: i64, now: i64) -> i64 {
    if !is_closed(stage) {
        0
    } else if before > 0 {
        before
    } else {
        now
    }
}

pub fn save_opp(c: &Connection, o: &Opp) -> Result<i64, String> {
    let title = need(clean(&o.title, 200), "Informe o título da oportunidade.")?;
    let stage = if o.stage.is_empty() { "prospeccao".to_string() } else { o.stage.clone() };
    let default_prob = stage_probability(&stage).ok_or("Etapa inválida.")?;
    if o.amount < 0 {
        return Err("O valor não pode ser negativo.".into());
    }
    if !(0..=100).contains(&o.probability) {
        return Err("Probabilidade deve ficar entre 0 e 100%.".into());
    }
    // ganha = 100%, perdida = 0%: o resto o usuário pode ajustar
    let probability = if is_closed(&stage) { default_prob } else { o.probability };
    let account = check_ref(c, HAS_ACCOUNT, o.account, "A conta escolhida não existe mais.")?;
    let contact = check_ref(c, HAS_CONTACT, o.contact, "O contato escolhido não existe mais.")?;
    let close_date = check_date(&o.close_date)?;
    let notes = clean(&o.notes, 4000);
    let now = now_secs() as i64;
    if o.id > 0 {
        let old = get_opp(c, o.id)?;
        let closed = closed_at(&stage, if old.stage == stage { old.closed } else { 0 }, now);
        c.execute(
            "UPDATE hub_opps SET title=?2,account=?3,contact=?4,stage=?5,amount=?6,probability=?7,close_date=?8,notes=?9,closed=?10,updated=?11 WHERE id=?1",
            params![o.id, title, account, contact, stage, o.amount, probability, close_date, notes, closed, now],
        )
        .map_err(es)?;
        resync_parent(c, "oportunidade", o.id)?;
        Ok(o.id)
    } else {
        c.execute(
            "INSERT INTO hub_opps(title,account,contact,stage,amount,probability,close_date,notes,closed,created,updated) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)",
            params![title, account, contact, stage, o.amount, probability, close_date, notes, closed_at(&stage, 0, now), now],
        )
        .map_err(es)?;
        Ok(c.last_insert_rowid())
    }
}

/// Move no funil (arrastar no quadro): a probabilidade volta à padrão da etapa.
pub fn set_stage(c: &Connection, id: i64, stage: &str) -> Result<(), String> {
    let prob = stage_probability(stage).ok_or("Etapa inválida.")?;
    let old = get_opp(c, id)?;
    if old.stage == stage {
        return Ok(());
    }
    let now = now_secs() as i64;
    c.execute(
        "UPDATE hub_opps SET stage=?2, probability=?3, closed=?4, updated=?5 WHERE id=?1",
        params![id, stage, prob, closed_at(stage, 0, now), now],
    )
    .map_err(es)
    .map(|_| ())
}

fn parent_sql(kind: &str) -> Option<&'static str> {
    match kind {
        "conta" => Some(HAS_ACCOUNT),
        "contato" => Some(HAS_CONTACT),
        "lead" => Some(HAS_LEAD),
        "oportunidade" => Some(HAS_OPP),
        _ => None,
    }
}

pub fn save_activity(c: &Connection, a: &Activity) -> Result<i64, String> {
    one_of(&a.kind, ACTIVITY_KINDS, "Tipo de atividade")?;
    one_of(&a.parent_kind, PARENT_KINDS, "Vínculo")?;
    let subject = need(clean(&a.subject, 200), "Informe o assunto.")?;
    let due = check_due(&a.due)?;
    let notes = clean(&a.notes, 8000);
    let (parent_kind, parent_id) = match (parent_sql(&a.parent_kind), a.parent_id) {
        (Some(sql), Some(id)) => {
            if !exists(c, sql, id)? {
                return Err("O registro vinculado não existe mais.".into());
            }
            (a.parent_kind.clone(), Some(id))
        }
        (Some(_), None) => return Err("O registro vinculado não existe mais.".into()),
        (None, _) => (String::new(), None),
    };
    let now = now_secs() as i64;
    let tx = c.unchecked_transaction().map_err(es)?;
    let id = if a.id > 0 {
        let n = tx
            .execute(
                "UPDATE hub_activities SET kind=?2,subject=?3,due=?4,done=?5,parent_kind=?6,parent_id=?7,notes=?8,in_agenda=?9,updated=?10 WHERE id=?1",
                params![a.id, a.kind, subject, due, a.done as i64, parent_kind, parent_id, notes, a.in_agenda as i64, now],
            )
            .map_err(es)?;
        updated_one(n)?;
        a.id
    } else {
        tx.execute(
            "INSERT INTO hub_activities(kind,subject,due,done,parent_kind,parent_id,notes,in_agenda,created,updated) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?9)",
            params![a.kind, subject, due, a.done as i64, parent_kind, parent_id, notes, a.in_agenda as i64, now],
        )
        .map_err(es)?;
        tx.last_insert_rowid()
    };
    sync_agenda(&tx, id)?;
    tx.commit().map_err(es)?;
    Ok(id)
}

/// Concluir/reabrir (caixa na lista); o lembrete espelhado na Agenda acompanha.
pub fn set_done(c: &Connection, id: i64, done: bool) -> Result<(), String> {
    let tx = c.unchecked_transaction().map_err(es)?;
    let n = tx.execute("UPDATE hub_activities SET done=?2, updated=?3 WHERE id=?1", params![id, done as i64, now_secs() as i64]).map_err(es)?;
    updated_one(n)?;
    sync_agenda(&tx, id)?;
    tx.commit().map_err(es)
}

/// Exclui o registro e as atividades ligadas a ele (contatos e oportunidades de uma conta ficam, sem conta).
pub fn delete(c: &Connection, kind: &str, id: i64) -> Result<(), String> {
    let del: &'static str = match kind {
        "conta" => "DELETE FROM hub_accounts WHERE id=?1",
        "contato" => "DELETE FROM hub_contacts WHERE id=?1",
        "lead" => "DELETE FROM hub_leads WHERE id=?1",
        "oportunidade" => "DELETE FROM hub_opps WHERE id=?1",
        "atividade" => "DELETE FROM hub_activities WHERE id=?1",
        _ => return Err("Tipo inválido.".into()),
    };
    let tx = c.unchecked_transaction().map_err(es)?;
    if kind == "atividade" {
        tx.execute("DELETE FROM agenda_events WHERE id=(SELECT agenda_event FROM hub_activities WHERE id=?1)", [id]).map_err(es)?;
        tx.execute("DELETE FROM agenda_reminders WHERE id=(SELECT agenda_reminder FROM hub_activities WHERE id=?1)", [id]).map_err(es)?;
    } else {
        tx.execute("DELETE FROM agenda_events WHERE id IN (SELECT agenda_event FROM hub_activities WHERE parent_kind=?1 AND parent_id=?2)", params![kind, id]).map_err(es)?;
        tx.execute("DELETE FROM agenda_reminders WHERE id IN (SELECT agenda_reminder FROM hub_activities WHERE parent_kind=?1 AND parent_id=?2)", params![kind, id]).map_err(es)?;
        tx.execute("DELETE FROM hub_activities WHERE parent_kind=?1 AND parent_id=?2", params![kind, id]).map_err(es)?;
    }
    tx.execute(del, [id]).map_err(es)?;
    tx.commit().map_err(es)
}

/// Conta pelo nome (sem diferenciar maiúsculas) ou uma nova como "prospect". Devolve (id, criada?).
fn find_or_create_account(c: &Connection, name: &str, now: i64) -> Result<(i64, bool), String> {
    let found: Option<i64> = c.query_row("SELECT id FROM hub_accounts WHERE name=?1 COLLATE NOCASE ORDER BY id LIMIT 1", [name], |r| r.get(0)).optional().map_err(es)?;
    if let Some(a) = found {
        return Ok((a, false));
    }
    c.execute("INSERT INTO hub_accounts(name,kind,created,updated) VALUES(?1,'prospect',?2,?2)", params![name, now]).map_err(es)?;
    let id = c.last_insert_rowid();
    crate::parceiros::vincular_conta(c, id).map_err(es)?; // cadastro único (#149)
    Ok((id, true))
}

/// Conversão de lead (como no SuiteCRM): cria o contato, a conta (ou reaproveita a de mesmo nome) e, se pedido,
/// a oportunidade; as atividades do lead passam para o contato; o lead fica "convertido" com os vínculos.
pub fn convert_lead(c: &Connection, id: i64, create_opp: bool, opp_title: &str, amount: i64) -> Result<Converted, String> {
    let lead = get_lead(c, id)?;
    if lead.status == "convertido" {
        return Err("Este lead já foi convertido.".into());
    }
    if amount < 0 {
        return Err("O valor não pode ser negativo.".into());
    }
    let now = now_secs() as i64;
    let tx = c.unchecked_transaction().map_err(es)?;
    let account = if lead.company.is_empty() { None } else { Some(find_or_create_account(&tx, &lead.company, now)?.0) };
    tx.execute(
        "INSERT INTO hub_contacts(account,name,email,phone,notes,created,updated) VALUES(?1,?2,?3,?4,?5,?6,?6)",
        params![account, lead.name, lead.email, lead.phone, lead.notes, now],
    )
    .map_err(es)?;
    let contact = tx.last_insert_rowid();
    let opp = if create_opp {
        let t = clean(opp_title, 200);
        let title = if !t.is_empty() {
            t
        } else if !lead.company.is_empty() {
            lead.company.clone()
        } else {
            lead.name.clone()
        };
        tx.execute(
            "INSERT INTO hub_opps(title,account,contact,stage,amount,probability,created,updated) VALUES(?1,?2,?3,'prospeccao',?4,10,?5,?5)",
            params![title, account, contact, amount, now],
        )
        .map_err(es)?;
        Some(tx.last_insert_rowid())
    } else {
        None
    };
    tx.execute("UPDATE hub_activities SET parent_kind='contato', parent_id=?2 WHERE parent_kind='lead' AND parent_id=?1", params![id, contact]).map_err(es)?;
    resync_parent(&tx, "contato", contact)?;
    tx.execute(
        "UPDATE hub_leads SET status='convertido', account=?2, contact=?3, opp=?4, updated=?5 WHERE id=?1",
        params![id, account, contact, opp, now],
    )
    .map_err(es)?;
    tx.commit().map_err(es)?;
    Ok(Converted { account, contact, opp })
}

// ---------------------------------------------------------------- espelho na Agenda

/// O que a atividade vira na Agenda (o Hub é o dono do dado; a Agenda mostra e avisa).
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Mirror {
    Nothing,
    /// reunião ou ligação com horário: evento com aviso 15 min antes
    Event,
    /// o resto com data (tarefa, ou reunião/ligação só com o dia): lembrete
    Reminder,
}

pub fn mirror_kind(kind: &str, due: &str, in_agenda: bool) -> Mirror {
    if !in_agenda || due.is_empty() || kind == "email" || kind == "nota" {
        Mirror::Nothing
    } else if (kind == "reuniao" || kind == "ligacao") && due.contains('T') {
        Mirror::Event
    } else {
        Mirror::Reminder
    }
}

fn parent_title(c: &Connection, kind: &str, id: Option<i64>) -> Result<String, String> {
    let Some(id) = id else { return Ok(String::new()) };
    let sql = match kind {
        "conta" => "SELECT name FROM hub_accounts WHERE id=?1",
        "contato" => "SELECT name FROM hub_contacts WHERE id=?1",
        "lead" => "SELECT name FROM hub_leads WHERE id=?1",
        "oportunidade" => "SELECT title FROM hub_opps WHERE id=?1",
        _ => return Ok(String::new()),
    };
    c.query_row(sql, [id], |r| r.get::<_, String>(0)).optional().map_err(es).map(Option::unwrap_or_default)
}

fn drop_event(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM agenda_events WHERE id=?1", [id]).map_err(es).map(|_| ())
}

fn drop_reminder(c: &Connection, id: i64) -> Result<(), String> {
    c.execute("DELETE FROM agenda_reminders WHERE id=?1", [id]).map_err(es).map(|_| ())
}

/// Cria, atualiza ou tira da Agenda o espelho da atividade. Se a pessoa apagou o item na Agenda, o Hub
/// respeita: desliga "Mostrar na Agenda" dessa atividade em vez de recriar.
pub fn sync_agenda(c: &Connection, id: i64) -> Result<(), String> {
    let a = get_activity(c, id)?;
    let ev_ok = match a.agenda_event {
        Some(e) => exists(c, HAS_EVENT, e)?,
        None => false,
    };
    let rem_ok = match a.agenda_reminder {
        Some(r) => exists(c, HAS_REMINDER, r)?,
        None => false,
    };
    if (a.agenda_event.is_some() && !ev_ok) || (a.agenda_reminder.is_some() && !rem_ok) {
        if let (true, Some(e)) = (ev_ok, a.agenda_event) {
            drop_event(c, e)?;
        }
        if let (true, Some(r)) = (rem_ok, a.agenda_reminder) {
            drop_reminder(c, r)?;
        }
        c.execute("UPDATE hub_activities SET in_agenda=0, agenda_event=NULL, agenda_reminder=NULL WHERE id=?1", [id]).map_err(es)?;
        return Ok(());
    }
    let parent = parent_title(c, &a.parent_kind, a.parent_id)?;
    let title = format!("{}: {}", kind_label(&a.kind), a.subject);
    let origin = if parent.is_empty() { "Do Hub".to_string() } else { format!("Do Hub · {}: {}", parent_label(&a.parent_kind), parent) };
    let notes = if a.notes.is_empty() { origin } else { format!("{origin}\n\n{}", a.notes) };
    let (mut ev, mut rem) = (a.agenda_event, a.agenda_reminder);
    match mirror_kind(&a.kind, &a.due, a.in_agenda) {
        Mirror::Event => {
            // não cria evento novo para o que já foi feito; o que já existe continua como histórico
            if !(a.done && ev.is_none()) {
                let start = crate::agenda::parse_dt(&a.due).ok_or("Data inválida.")?;
                let end = start + chrono::Duration::minutes(if a.kind == "reuniao" { 60 } else { 30 });
                let e = crate::agenda::Event {
                    id: ev.unwrap_or(0),
                    title,
                    start: a.due.clone(),
                    end: crate::agenda::fmt_dt(end, false),
                    all_day: false,
                    location: parent,
                    notes,
                    color: "roxo".into(),
                    remind: 15,
                    freq: String::new(),
                    until: String::new(),
                };
                ev = Some(crate::agenda::save_event(c, &e)?);
            }
            if let Some(r) = rem.take() {
                drop_reminder(c, r)?;
            }
        }
        Mirror::Reminder => {
            if !(a.done && rem.is_none()) {
                let r = crate::agenda::Reminder { id: rem.unwrap_or(0), title, at: a.due.clone(), done: a.done, notes };
                rem = Some(crate::agenda::save_reminder(c, &r)?);
            }
            if let Some(e) = ev.take() {
                drop_event(c, e)?;
            }
        }
        Mirror::Nothing => {
            if let Some(e) = ev.take() {
                drop_event(c, e)?;
            }
            if let Some(r) = rem.take() {
                drop_reminder(c, r)?;
            }
        }
    }
    c.execute("UPDATE hub_activities SET agenda_event=?2, agenda_reminder=?3 WHERE id=?1", params![id, ev, rem]).map_err(es)?;
    Ok(())
}

/// Atualiza o texto na Agenda das atividades de um registro (renomeado, convertido…).
pub(crate) fn resync_parent(c: &Connection, kind: &str, id: i64) -> Result<(), String> {
    let ids: Vec<i64> = {
        let mut st = c
            .prepare("SELECT id FROM hub_activities WHERE parent_kind=?1 AND parent_id=?2 AND (agenda_event IS NOT NULL OR agenda_reminder IS NOT NULL)")
            .map_err(es)?;
        let rows = st.query_map(params![kind, id], |r| r.get(0)).map_err(es)?;
        rows.collect::<rusqlite::Result<_>>().map_err(es)?
    };
    for a in ids {
        sync_agenda(c, a)?;
    }
    Ok(())
}

// ---------------------------------------------------------------- integração com o Operador

/// Parceiro da conta (cadastro único, #149) marcado como cliente: quem recebe proposta é cliente. Devolve o id.
pub fn ensure_party(c: &Connection, account_id: i64) -> Result<i64, String> {
    get_account(c, account_id)?;
    let p = crate::parceiros::vincular_conta(c, account_id).map_err(es)?;
    crate::parceiros::marcar(c, p, true, false).map_err(es)?;
    Ok(p)
}

/// Rascunho de proposta no Operador a partir da oportunidade (uma linha com o valor), reaproveitado se já existir.
/// A oportunidade avança para "proposta" se ainda estava antes dela.
pub fn opp_to_proposal(c: &Connection, id: i64, year: i32) -> Result<i64, String> {
    let o = get_opp(c, id)?;
    if let Some(p) = o.op_proposal {
        if exists(c, HAS_PROPOSAL, p)? {
            return Ok(p);
        }
    }
    let tx = c.unchecked_transaction().map_err(es)?;
    let client = match o.account {
        Some(a) => Some(ensure_party(&tx, a)?),
        None => None,
    };
    let number = crate::operador::next_number(&tx, year).map_err(es)?;
    let now = now_secs() as i64;
    tx.execute(
        "INSERT INTO op_proposals(number,client,title,status,created,valid_days,discount,terms,notes) VALUES(?1,?2,?3,'rascunho',?4,15,0,?5,'')",
        params![number, client, o.title, now, "Pagamento: 30 dias após o aceite.\nPrazo de entrega: a combinar."],
    )
    .map_err(es)?;
    let proposal = tx.last_insert_rowid();
    tx.execute("INSERT INTO op_lines(proposal,pos,description,qty,unit,price) VALUES(?1,0,?2,1.0,'un',?3)", params![proposal, o.title, o.amount]).map_err(es)?;
    let (stage, prob) = if !is_closed(&o.stage) && stage_rank(&o.stage) < stage_rank("proposta") { ("proposta".to_string(), 65) } else { (o.stage.clone(), o.probability) };
    tx.execute("UPDATE hub_opps SET op_proposal=?2, stage=?3, probability=?4, updated=?5 WHERE id=?1", params![id, proposal, stage, prob, now]).map_err(es)?;
    tx.commit().map_err(es)?;
    Ok(proposal)
}

/// Chamado pelo Operador quando a proposta muda de situação: aceita → oportunidade ganha (com o total da proposta);
/// recusada → perdida (se ainda não tinha sido ganha). As outras situações não mexem no funil.
pub(crate) fn on_proposal_status(c: &Connection, proposal: i64, status: &str, total: Option<i64>) -> rusqlite::Result<()> {
    let now = now_secs() as i64;
    match status {
        "aceita" => {
            c.execute(
                "UPDATE hub_opps SET stage='ganha', probability=100, amount=COALESCE(?2, amount),
                   closed=CASE WHEN stage='ganha' AND closed>0 THEN closed ELSE ?3 END, updated=?3 WHERE op_proposal=?1",
                params![proposal, total, now],
            )?;
        }
        "recusada" => {
            c.execute(
                "UPDATE hub_opps SET stage='perdida', probability=0, closed=CASE WHEN stage='perdida' AND closed>0 THEN closed ELSE ?2 END, updated=?2
                 WHERE op_proposal=?1 AND stage<>'ganha'",
                params![proposal, now],
            )?;
        }
        _ => {}
    }
    Ok(())
}

// ---------------------------------------------------------------- Courier

/// Registra no Hub um e-mail enviado pelo Courier (atividade "E-mail", concluída, fora da Agenda).
pub fn log_email(c: &Connection, parent_kind: &str, parent_id: i64, to: &str, subject: &str, when: &str) -> Result<i64, String> {
    if parent_sql(parent_kind).is_none() {
        return Err("Vínculo inválido.".into());
    }
    let subject = clean(subject, 180);
    let a = Activity {
        kind: "email".into(),
        subject: format!("E-mail: {}", if subject.is_empty() { "(sem assunto)" } else { subject.as_str() }),
        due: when.into(),
        done: true,
        parent_kind: parent_kind.into(),
        parent_id: Some(parent_id),
        notes: format!("Para: {}", clean(to, 1000)),
        in_agenda: false,
        ..Default::default()
    };
    save_activity(c, &a)
}

// ---------------------------------------------------------------- importar CSV (a leitura do arquivo e o mapeamento de colunas ficam na tela)

const MAX_IMPORT: usize = 5000;

/// Importa contatos ou leads. Linha sem nome, com e-mail inválido ou com e-mail já cadastrado é pulada (com o motivo);
/// o resto entra numa transação só. Contatos com "empresa" ficam na conta de mesmo nome (criada se não existir).
pub fn import_rows(c: &Connection, target: &str, rows: &[ImportRow]) -> Result<ImportResult, String> {
    let dup_sql = match target {
        "contatos" => "SELECT 1 FROM hub_contacts WHERE email=?1 COLLATE NOCASE LIMIT 1",
        "leads" => "SELECT 1 FROM hub_leads WHERE email=?1 COLLATE NOCASE LIMIT 1",
        _ => return Err("Destino inválido.".into()),
    };
    if rows.len() > MAX_IMPORT {
        return Err(format!("Arquivo grande demais: até {MAX_IMPORT} linhas por vez."));
    }
    let now = now_secs() as i64;
    let mut out = ImportResult { imported: 0, accounts: 0, skipped: Vec::new() };
    let tx = c.unchecked_transaction().map_err(es)?;
    for (i, r) in rows.iter().enumerate() {
        let line = if r.line > 0 { r.line } else { i + 2 };
        let name = clean(&r.name, 160);
        if name.is_empty() {
            out.skipped.push((line, "sem nome".into()));
            continue;
        }
        let Ok(email) = check_email(&r.email) else {
            out.skipped.push((line, "e-mail inválido".into()));
            continue;
        };
        if !email.is_empty() && tx.query_row(dup_sql, [&email], |_| Ok(())).optional().map_err(es)?.is_some() {
            out.skipped.push((line, format!("{email} já está cadastrado")));
            continue;
        }
        let (company, phone, notes) = (clean(&r.company, 160), clean(&r.phone, 40), clean(&r.notes, 4000));
        if target == "contatos" {
            let account = if company.is_empty() {
                None
            } else {
                let (id, created) = find_or_create_account(&tx, &company, now)?;
                out.accounts += usize::from(created);
                Some(id)
            };
            tx.execute(
                "INSERT INTO hub_contacts(account,name,role,email,phone,notes,created,updated) VALUES(?1,?2,?3,?4,?5,?6,?7,?7)",
                params![account, name, clean(&r.role, 80), email, phone, notes, now],
            )
            .map_err(es)?;
        } else {
            let source = if LEAD_SOURCES.contains(&r.source.as_str()) { r.source.as_str() } else { "outro" };
            tx.execute(
                "INSERT INTO hub_leads(name,company,email,phone,source,status,notes,created,updated) VALUES(?1,?2,?3,?4,?5,'novo',?6,?7,?7)",
                params![name, company, email, phone, source, notes, now],
            )
            .map_err(es)?;
        }
        out.imported += 1;
    }
    tx.commit().map_err(es)?;
    Ok(out)
}

// ---------------------------------------------------------------- comandos

#[tauri::command]
pub fn hub_all(app: AppHandle) -> Result<HubData, String> {
    with(&app, load_all)
}

#[tauri::command]
pub fn hub_account_save(app: AppHandle, account: Account) -> Result<i64, String> {
    run(&app, |c| save_account(c, &account))
}

#[tauri::command]
pub fn hub_contact_save(app: AppHandle, contact: Contact) -> Result<i64, String> {
    run(&app, |c| save_contact(c, &contact))
}

#[tauri::command]
pub fn hub_lead_save(app: AppHandle, lead: Lead) -> Result<i64, String> {
    run(&app, |c| save_lead(c, &lead))
}

#[tauri::command]
pub fn hub_lead_convert(app: AppHandle, id: i64, create_opp: bool, opp_title: Option<String>, amount: Option<i64>) -> Result<Converted, String> {
    run(&app, |c| convert_lead(c, id, create_opp, &opp_title.unwrap_or_default(), amount.unwrap_or(0)))
}

#[tauri::command]
pub fn hub_opp_save(app: AppHandle, opp: Opp) -> Result<i64, String> {
    run(&app, |c| save_opp(c, &opp))
}

#[tauri::command]
pub fn hub_opp_stage(app: AppHandle, id: i64, stage: String) -> Result<(), String> {
    run(&app, |c| set_stage(c, id, &stage))
}

#[tauri::command]
pub fn hub_activity_save(app: AppHandle, activity: Activity) -> Result<i64, String> {
    run(&app, |c| save_activity(c, &activity))
}

#[tauri::command]
pub fn hub_activity_done(app: AppHandle, id: i64, done: bool) -> Result<(), String> {
    run(&app, |c| set_done(c, id, done))
}

/// Chamado pelo Courier depois de enviar um e-mail aberto pelo Hub.
#[tauri::command]
pub fn hub_log_email(app: AppHandle, parent_kind: String, parent_id: i64, to: String, subject: String) -> Result<i64, String> {
    let when = chrono::Local::now().format("%Y-%m-%dT%H:%M").to_string();
    run(&app, |c| log_email(c, &parent_kind, parent_id, &to, &subject, &when))
}

#[tauri::command]
pub fn hub_import(app: AppHandle, target: String, rows: Vec<ImportRow>) -> Result<ImportResult, String> {
    run(&app, |c| import_rows(c, &target, &rows))
}

#[tauri::command]
pub fn hub_delete(app: AppHandle, kind: String, id: i64) -> Result<(), String> {
    run(&app, |c| delete(c, &kind, id))
}

#[tauri::command]
pub fn hub_account_to_operador(app: AppHandle, id: i64) -> Result<i64, String> {
    run(&app, |c| ensure_party(c, id))
}

#[tauri::command]
pub fn hub_opp_to_proposal(app: AppHandle, id: i64) -> Result<i64, String> {
    let year = chrono::Local::now().year();
    run(&app, |c| opp_to_proposal(c, id, year))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
        c.execute_batch(crate::operador::SCHEMA).unwrap();
        c.execute_batch(crate::agenda::SCHEMA).unwrap();
        c.execute_batch(SCHEMA).unwrap();
        crate::parceiros::colunas(&c).unwrap();
        c
    }

    #[test]
    fn validacoes() {
        assert_eq!(check_email(" ana@empresa.com.br ").unwrap(), "ana@empresa.com.br");
        assert_eq!(check_email("").unwrap(), "");
        for bad in ["ana", "ana@", "@x.com", "a@b", "a b@x.com", "a@x.com@y.com", "<a@x.com>"] {
            assert!(check_email(bad).is_err(), "{bad}");
        }
        assert_eq!(check_website("empresa.com.br").unwrap(), "https://empresa.com.br");
        assert_eq!(check_website("http://empresa.com/x").unwrap(), "http://empresa.com/x");
        for bad in ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "ftp://x.com", "localhost", "a b.com"] {
            assert!(check_website(bad).is_err(), "{bad}");
        }
        assert!(check_due("2026-12-01").is_ok() && check_due("2026-12-01T09:30").is_ok() && check_due("").is_ok());
        assert!(check_due("01/12/2026").is_err() && check_due("2026-13-01").is_err());
        assert_eq!(stage_probability("proposta"), Some(65));
        assert_eq!(stage_probability("x"), None);
        // 10.000,00 a 10% + 5.000,00 a 65% (+ ganha e perdida fora da previsão)
        assert_eq!(forecast(&[(1_000_000, 10, "prospeccao"), (500_000, 65, "proposta"), (900_000, 100, "ganha"), (1, 0, "perdida")]), 100_000 + 325_000);
    }

    #[test]
    fn texto_malicioso_vira_dado() {
        // o mesmo tipo de entrada que abriu as injeções de SQL do SuiteCRM: aqui é só texto guardado
        let c = db();
        let evil = "x'); DROP TABLE hub_accounts; --";
        let id = save_account(&c, &Account { name: evil.into(), ..Default::default() }).unwrap();
        let d = load_all(&c).unwrap();
        assert_eq!(d.accounts.len(), 1);
        assert_eq!(d.accounts[0].id, id);
        assert_eq!(d.accounts[0].name, evil);
        assert!(save_account(&c, &Account { name: "A".into(), kind: "admin".into(), ..Default::default() }).is_err(), "tipo fora da lista");
        assert!(delete(&c, "hub_accounts; --", id).is_err(), "tipo de exclusão fora da lista");
    }

    #[test]
    fn conversao_de_lead() {
        let c = db();
        let lead = save_lead(&c, &Lead { name: "Bia Souza".into(), company: "ACME".into(), email: "bia@acme.com".into(), source: "site".into(), ..Default::default() }).unwrap();
        save_activity(&c, &Activity { kind: "ligacao".into(), subject: "Retornar".into(), parent_kind: "lead".into(), parent_id: Some(lead), ..Default::default() }).unwrap();
        // conta de mesmo nome (sem diferenciar maiúsculas) é reaproveitada
        let acme = save_account(&c, &Account { name: "acme".into(), ..Default::default() }).unwrap();
        assert!(save_lead(&c, &Lead { id: lead, name: "Bia Souza".into(), status: "convertido".into(), ..Default::default() }).is_err(), "só pela conversão");
        let r = convert_lead(&c, lead, true, "", 1_500_000).unwrap();
        assert_eq!(r.account, Some(acme));
        let d = load_all(&c).unwrap();
        assert_eq!(d.accounts.len(), 1);
        let ct = d.contacts.iter().find(|x| x.id == r.contact).unwrap();
        assert_eq!((ct.account, ct.email.as_str()), (Some(acme), "bia@acme.com"));
        let o = d.opps.iter().find(|x| Some(x.id) == r.opp).unwrap();
        assert_eq!((o.title.as_str(), o.amount, o.stage.as_str(), o.contact), ("ACME", 1_500_000, "prospeccao", Some(r.contact)));
        assert_eq!(d.activities[0].parent_kind, "contato");
        assert_eq!(d.activities[0].parent_id, Some(r.contact));
        let l = &d.leads[0];
        assert_eq!((l.status.as_str(), l.contact, l.opp), ("convertido", Some(r.contact), r.opp));
        assert!(convert_lead(&c, lead, false, "", 0).is_err(), "não converte duas vezes");
        // editar um lead convertido não desfaz a conversão
        save_lead(&c, &Lead { id: lead, name: "Bia S.".into(), status: "novo".into(), ..Default::default() }).unwrap();
        assert_eq!(get_lead(&c, lead).unwrap().status, "convertido");
    }

    #[test]
    fn funil_e_exclusao() {
        let c = db();
        let a = save_account(&c, &Account { name: "Loja".into(), ..Default::default() }).unwrap();
        let o = save_opp(&c, &Opp { title: "Site".into(), account: Some(a), amount: 300_000, probability: 30, close_date: "2026-12-20".into(), ..Default::default() }).unwrap();
        assert_eq!(get_opp(&c, o).unwrap().probability, 30, "ajuste manual mantido");
        set_stage(&c, o, "ganha").unwrap();
        let g = get_opp(&c, o).unwrap();
        assert_eq!((g.probability, g.closed > 0), (100, true));
        set_stage(&c, o, "negociacao").unwrap();
        assert_eq!(get_opp(&c, o).unwrap().closed, 0, "reaberta");
        assert!(set_stage(&c, o, "fechada").is_err());
        assert!(save_opp(&c, &Opp { title: "x".into(), account: Some(999), ..Default::default() }).is_err(), "conta inexistente");
        assert!(save_opp(&c, &Opp { title: "x".into(), probability: 120, ..Default::default() }).is_err());
        save_activity(&c, &Activity { kind: "tarefa".into(), subject: "Enviar contrato".into(), parent_kind: "conta".into(), parent_id: Some(a), ..Default::default() }).unwrap();
        assert!(save_activity(&c, &Activity { kind: "tarefa".into(), subject: "x".into(), parent_kind: "conta".into(), parent_id: Some(999), ..Default::default() }).is_err());
        delete(&c, "conta", a).unwrap();
        let d = load_all(&c).unwrap();
        assert!(d.accounts.is_empty() && d.activities.is_empty());
        assert_eq!(d.opps[0].account, None, "oportunidade fica, sem conta");
    }

    #[test]
    fn proposta_no_operador() {
        let c = db();
        let a = save_account(&c, &Account { name: "Padaria Pão".into(), doc: "11.222.333/0001-81".into(), email: "contato@pao.com".into(), ..Default::default() }).unwrap();
        let o = save_opp(&c, &Opp { title: "Cardápio digital".into(), account: Some(a), amount: 250_000, probability: 20, stage: "qualificacao".into(), ..Default::default() }).unwrap();
        let p = opp_to_proposal(&c, o, 2026).unwrap();
        assert_eq!(opp_to_proposal(&c, o, 2026).unwrap(), p, "reaproveita a proposta");
        let (number, client, title): (String, Option<i64>, String) = c.query_row("SELECT number, client, title FROM op_proposals WHERE id=?1", [p], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap();
        assert_eq!((number.as_str(), title.as_str()), ("2026-001", "Cardápio digital"));
        let party = get_account(&c, a).unwrap().op_party;
        assert_eq!(client, party);
        let doc: String = c.query_row("SELECT doc FROM op_parties WHERE id=?1", [party.unwrap()], |r| r.get(0)).unwrap();
        assert_eq!(doc, "11222333000181");
        let price: i64 = c.query_row("SELECT price FROM op_lines WHERE proposal=?1", [p], |r| r.get(0)).unwrap();
        assert_eq!(price, 250_000);
        let g = get_opp(&c, o).unwrap();
        assert_eq!((g.stage.as_str(), g.probability, g.op_proposal), ("proposta", 65, Some(p)));
        assert_eq!(ensure_party(&c, a).unwrap(), party.unwrap(), "não duplica o cliente");
    }

    fn agenda_counts(c: &Connection) -> (i64, i64) {
        let e: i64 = c.query_row("SELECT COUNT(*) FROM agenda_events", [], |r| r.get(0)).unwrap();
        let r: i64 = c.query_row("SELECT COUNT(*) FROM agenda_reminders", [], |r| r.get(0)).unwrap();
        (e, r)
    }

    #[test]
    fn espelho_na_agenda() {
        assert_eq!(mirror_kind("reuniao", "2026-12-10T14:00", true), Mirror::Event);
        assert_eq!(mirror_kind("reuniao", "2026-12-10", true), Mirror::Reminder);
        assert_eq!(mirror_kind("tarefa", "2026-12-10T14:00", true), Mirror::Reminder);
        assert_eq!(mirror_kind("nota", "2026-12-10", true), Mirror::Nothing);
        assert_eq!(mirror_kind("email", "2026-12-10T14:00", true), Mirror::Nothing);
        assert_eq!(mirror_kind("tarefa", "", true), Mirror::Nothing);
        assert_eq!(mirror_kind("reuniao", "2026-12-10T14:00", false), Mirror::Nothing);

        let c = db();
        let acc = save_account(&c, &Account { name: "ACME".into(), ..Default::default() }).unwrap();
        let base = Activity { kind: "reuniao".into(), subject: "Kickoff".into(), due: "2026-12-10T14:00".into(), parent_kind: "conta".into(), parent_id: Some(acc), in_agenda: true, ..Default::default() };
        let id = save_activity(&c, &base).unwrap();
        let ev = crate::agenda::all_events(&c).unwrap();
        assert_eq!(ev.len(), 1);
        assert_eq!((ev[0].title.as_str(), ev[0].start.as_str(), ev[0].end.as_str(), ev[0].location.as_str(), ev[0].remind), ("Reunião: Kickoff", "2026-12-10T14:00", "2026-12-10T15:00", "ACME", 15));
        assert!(ev[0].notes.starts_with("Do Hub · Conta: ACME"));
        // vira tarefa: sai o evento, entra o lembrete
        save_activity(&c, &Activity { id, kind: "tarefa".into(), ..base.clone() }).unwrap();
        assert_eq!(agenda_counts(&c), (0, 1));
        // renomear a conta atualiza o texto na Agenda
        save_account(&c, &Account { id: acc, name: "ACME Ltda".into(), ..Default::default() }).unwrap();
        let rem = crate::agenda::reminders(&c).unwrap();
        assert!(rem[0].notes.contains("ACME Ltda"), "{}", rem[0].notes);
        // concluir no Hub conclui na Agenda; reabrir na Agenda reabre no Hub
        set_done(&c, id, true).unwrap();
        assert!(crate::agenda::reminders(&c).unwrap()[0].done);
        c.execute("UPDATE agenda_reminders SET done=0", []).unwrap();
        assert!(!load_all(&c).unwrap().activities[0].done);
        // sem data ou "não mostrar": sai da Agenda
        save_activity(&c, &Activity { id, kind: "tarefa".into(), due: String::new(), ..base.clone() }).unwrap();
        assert_eq!(agenda_counts(&c), (0, 0));
        // apagado na Agenda pela pessoa: o Hub não recria e desliga o espelho
        save_activity(&c, &Activity { id, ..base.clone() }).unwrap();
        assert_eq!(agenda_counts(&c), (1, 0));
        c.execute("DELETE FROM agenda_events", []).unwrap();
        save_activity(&c, &Activity { id, subject: "Kickoff v2".into(), ..base.clone() }).unwrap();
        assert_eq!(agenda_counts(&c), (0, 0));
        assert!(!get_activity(&c, id).unwrap().in_agenda);
        // excluir a conta leva junto as atividades e o que estava na Agenda
        let t = save_activity(&c, &Activity { kind: "tarefa".into(), subject: "Ligar".into(), due: "2026-12-11".into(), parent_kind: "conta".into(), parent_id: Some(acc), in_agenda: true, ..Default::default() }).unwrap();
        assert!(t > 0 && agenda_counts(&c) == (0, 1));
        delete(&c, "conta", acc).unwrap();
        assert_eq!(agenda_counts(&c), (0, 0));
    }

    #[test]
    fn proposta_aceita_ou_recusada_mexe_no_funil() {
        let c = db();
        let a = save_account(&c, &Account { name: "Loja".into(), ..Default::default() }).unwrap();
        let o = save_opp(&c, &Opp { title: "Site".into(), account: Some(a), amount: 100_000, probability: 20, stage: "qualificacao".into(), ..Default::default() }).unwrap();
        let p = opp_to_proposal(&c, o, 2026).unwrap();
        let g = get_opp(&c, o).unwrap();
        assert_eq!((g.proposal_number.as_str(), g.proposal_status.as_str()), ("2026-001", "rascunho"));
        on_proposal_status(&c, p, "recusada", None).unwrap();
        assert_eq!(get_opp(&c, o).unwrap().stage, "perdida");
        on_proposal_status(&c, p, "aceita", Some(123_456)).unwrap();
        let g = get_opp(&c, o).unwrap();
        assert_eq!((g.stage.as_str(), g.probability, g.amount, g.closed > 0), ("ganha", 100, 123_456, true));
        on_proposal_status(&c, p, "recusada", None).unwrap();
        assert_eq!(get_opp(&c, o).unwrap().stage, "ganha", "ganha não volta a perdida");
    }

    #[test]
    fn email_do_courier_vira_atividade() {
        let c = db();
        let ct = save_contact(&c, &Contact { name: "Bia".into(), email: "bia@x.com".into(), ..Default::default() }).unwrap();
        let id = log_email(&c, "contato", ct, "bia@x.com", "Proposta", "2026-12-01T19:30").unwrap();
        let a = get_activity(&c, id).unwrap();
        assert_eq!((a.kind.as_str(), a.subject.as_str(), a.done, a.in_agenda), ("email", "E-mail: Proposta", true, false));
        assert_eq!(agenda_counts(&c), (0, 0), "e-mail enviado não vai para a Agenda");
        assert!(log_email(&c, "contato", 999, "x@x.com", "", "2026-12-01T19:30").is_err());
        assert!(log_email(&c, "usuarios", ct, "x@x.com", "", "2026-12-01T19:30").is_err());
    }

    #[test]
    fn importacao_de_csv() {
        let c = db();
        save_contact(&c, &Contact { name: "Já existe".into(), email: "ja@x.com".into(), ..Default::default() }).unwrap();
        let row = |name: &str, company: &str, email: &str| ImportRow { name: name.into(), company: company.into(), email: email.into(), ..Default::default() };
        let rows = vec![row("Ana", "ACME", "ana@acme.com"), row("", "ACME", ""), row("Beto", "acme", "beto@"), row("Caio", "", "JA@x.com"), row("Duda", "Loja", ""), row("Ana 2", "", "ana@acme.com")];
        let r = import_rows(&c, "contatos", &rows).unwrap();
        assert_eq!((r.imported, r.accounts), (2, 2));
        assert_eq!(r.skipped.iter().map(|s| s.0).collect::<Vec<_>>(), vec![3, 4, 5, 7], "linhas do arquivo (cabeçalho = 1)");
        let d = load_all(&c).unwrap();
        assert_eq!(d.accounts.len(), 2);
        let leads = vec![ImportRow { name: "Lia".into(), source: "evento".into(), ..Default::default() }, ImportRow { name: "Rui".into(), source: "panfleto".into(), ..Default::default() }];
        assert_eq!(import_rows(&c, "leads", &leads).unwrap().imported, 2);
        let d = load_all(&c).unwrap();
        let src: Vec<&str> = d.leads.iter().map(|l| l.source.as_str()).collect();
        assert!(src.contains(&"evento") && src.contains(&"outro"));
        assert!(import_rows(&c, "hub_accounts", &leads).is_err());
    }

    #[test]
    fn migracao_da_primeira_versao() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "CREATE TABLE hub_activities(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, due TEXT NOT NULL DEFAULT '',
             done INTEGER NOT NULL DEFAULT 0, parent_kind TEXT NOT NULL DEFAULT '', parent_id INTEGER, notes TEXT NOT NULL DEFAULT '',
             created INTEGER NOT NULL, updated INTEGER NOT NULL);
             INSERT INTO hub_activities(kind,subject,created,updated) VALUES('tarefa','x',1,1);",
        )
        .unwrap();
        migrate(&c).unwrap();
        migrate(&c).unwrap();
        let v: i64 = c.query_row("SELECT in_agenda FROM hub_activities", [], |r| r.get(0)).unwrap();
        assert_eq!(v, 1);
    }
}
