//! Agenda: eventos (com repetição e aviso) e lembretes, 100% locais no SQLite; importa/exporta .ics.
//! Um verificador leve (a cada 30 s) dispara a notificação do sistema na hora do aviso, mesmo com a Agenda fechada.
//! Datas são locais e "ingênuas" ("AAAA-MM-DDTHH:MM"; dia inteiro = "AAAA-MM-DD"), como a pessoa vê no relógio.
use crate::db::with;
use crate::state::now_secs;
use chrono::{Duration, Local, Months, NaiveDate, NaiveDateTime, NaiveTime};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS agenda_events(id INTEGER PRIMARY KEY, title TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL DEFAULT '',
  all_day INTEGER NOT NULL DEFAULT 0, location TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '',
  remind INTEGER NOT NULL DEFAULT -1, freq TEXT NOT NULL DEFAULT '', until TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS agenda_reminders(id INTEGER PRIMARY KEY, title TEXT NOT NULL, at TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS agenda_fired(key TEXT PRIMARY KEY, ts INTEGER NOT NULL);
";

pub const COLORS: &[&str] = &["", "verde", "amarelo", "laranja", "vermelho", "roxo", "azul", "celeste", "rosa"];
pub const FREQS: &[&str] = &["", "daily", "weekly", "monthly", "yearly"];

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Event {
    #[serde(default)]
    pub id: i64,
    pub title: String,
    pub start: String,
    #[serde(default)]
    pub end: String,
    #[serde(default)]
    pub all_day: bool,
    #[serde(default)]
    pub location: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub color: String,
    /// minutos antes para avisar; -1 = sem aviso
    #[serde(default = "no_remind")]
    pub remind: i64,
    #[serde(default)]
    pub freq: String,
    #[serde(default)]
    pub until: String,
}
fn no_remind() -> i64 {
    -1
}

/// Uma ocorrência dentro do intervalo pedido (eventos repetidos geram várias).
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Occurrence {
    #[serde(flatten)]
    pub event: Event,
    pub occ_start: String,
    pub occ_end: String,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Reminder {
    #[serde(default)]
    pub id: i64,
    pub title: String,
    #[serde(default)]
    pub at: String,
    #[serde(default)]
    pub done: bool,
    #[serde(default)]
    pub notes: String,
}

// ---------------------------------------------------------------- datas (puras)

pub(crate) fn parse_dt(s: &str) -> Option<NaiveDateTime> {
    NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M").ok().or_else(|| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok().map(|d| d.and_time(NaiveTime::MIN)))
}
pub(crate) fn fmt_dt(d: NaiveDateTime, all_day: bool) -> String {
    if all_day { d.format("%Y-%m-%d").to_string() } else { d.format("%Y-%m-%dT%H:%M").to_string() }
}

fn step(d: NaiveDateTime, freq: &str, n: u32) -> Option<NaiveDateTime> {
    match freq {
        "daily" => d.checked_add_signed(Duration::days(n as i64)),
        "weekly" => d.checked_add_signed(Duration::weeks(n as i64)),
        "monthly" => d.checked_add_months(Months::new(n)),
        "yearly" => d.checked_add_months(Months::new(12 * n)),
        _ => None,
    }
}

/// Início de cada ocorrência que cruza [from, to). Mensal num dia 31 cai no último dia dos meses curtos (como o calendário do macOS).
pub fn occurrences(ev: &Event, from: NaiveDateTime, to: NaiveDateTime) -> Vec<(NaiveDateTime, NaiveDateTime)> {
    let Some(start) = parse_dt(&ev.start) else { return vec![] };
    // dia inteiro: o fim guardado é o último dia (inclusive); a ocorrência termina à meia-noite seguinte
    let end = if ev.all_day {
        parse_dt(&ev.end).map(|e| e + Duration::days(1)).filter(|e| *e > start).unwrap_or(start + Duration::days(1))
    } else {
        parse_dt(&ev.end).filter(|e| *e >= start).unwrap_or(start + Duration::hours(1))
    };
    let len = end - start;
    let until = parse_dt(&ev.until).map(|u| u + Duration::days(1)); // inclui o dia final
    let mut out = Vec::new();
    for n in 0..5000u32 {
        let s = if n == 0 { Some(start) } else { step(start, &ev.freq, n) };
        let Some(s) = s else { break };
        if s >= to || until.is_some_and(|u| s >= u) {
            break;
        }
        if s + len > from {
            out.push((s, s + len));
        }
        if ev.freq.is_empty() {
            break;
        }
    }
    out
}

fn clean(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control() || *c == '\n').take(max).collect::<String>().trim().to_string()
}

pub(crate) fn check_event(ev: &Event) -> Result<Event, String> {
    let title = clean(&ev.title, 200);
    if title.is_empty() {
        return Err("Informe o título do evento.".into());
    }
    let start = parse_dt(&ev.start).ok_or("Início inválido (AAAA-MM-DDTHH:MM).")?;
    let end = if ev.end.is_empty() { None } else { Some(parse_dt(&ev.end).ok_or("Fim inválido.")?) };
    if end.is_some_and(|e| e < start) {
        return Err("O fim não pode ser antes do início.".into());
    }
    if !COLORS.contains(&ev.color.as_str()) || !FREQS.contains(&ev.freq.as_str()) {
        return Err("Cor ou repetição inválida.".into());
    }
    if !(-1..=40320).contains(&ev.remind) {
        return Err("Aviso inválido.".into());
    }
    if !ev.until.is_empty() && parse_dt(&ev.until).is_none() {
        return Err("Data final da repetição inválida.".into());
    }
    Ok(Event {
        id: ev.id,
        title,
        start: fmt_dt(start, ev.all_day),
        end: end.map(|e| fmt_dt(e, ev.all_day)).unwrap_or_default(),
        all_day: ev.all_day,
        location: clean(&ev.location, 300),
        notes: clean(&ev.notes, 10_000),
        color: ev.color.clone(),
        remind: ev.remind,
        freq: ev.freq.clone(),
        until: ev.until.clone(),
    })
}

// ---------------------------------------------------------------- .ics (RFC 5545, o essencial)

fn ics_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace(';', "\\;").replace(',', "\\,").replace('\n', "\\n")
}
fn ics_unescape(s: &str) -> String {
    let mut out = String::new();
    let mut it = s.chars();
    while let Some(c) = it.next() {
        if c == '\\' {
            match it.next() {
                Some('n') | Some('N') => out.push('\n'),
                Some(o) => out.push(o),
                None => {}
            }
        } else {
            out.push(c);
        }
    }
    out
}

pub fn to_ics(events: &[Event]) -> String {
    let mut s = String::from("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Excalibur//Agenda//PT-BR\r\nCALSCALE:GREGORIAN\r\n");
    for e in events {
        let (Some(st), en) = (parse_dt(&e.start), parse_dt(&e.end)) else { continue };
        let dt = |d: NaiveDateTime| if e.all_day { format!(";VALUE=DATE:{}", d.format("%Y%m%d")) } else { format!(":{}", d.format("%Y%m%dT%H%M00")) };
        s.push_str("BEGIN:VEVENT\r\n");
        s.push_str(&format!("UID:excalibur-{}@local\r\n", e.id));
        s.push_str(&format!("SUMMARY:{}\r\n", ics_escape(&e.title)));
        s.push_str(&format!("DTSTART{}\r\n", dt(st)));
        if let Some(en) = en {
            s.push_str(&format!("DTEND{}\r\n", dt(en)));
        }
        if !e.location.is_empty() {
            s.push_str(&format!("LOCATION:{}\r\n", ics_escape(&e.location)));
        }
        if !e.notes.is_empty() {
            s.push_str(&format!("DESCRIPTION:{}\r\n", ics_escape(&e.notes)));
        }
        if !e.freq.is_empty() {
            let f = match e.freq.as_str() { "daily" => "DAILY", "weekly" => "WEEKLY", "monthly" => "MONTHLY", _ => "YEARLY" };
            let until = parse_dt(&e.until).map(|u| format!(";UNTIL={}", u.format("%Y%m%d"))).unwrap_or_default();
            s.push_str(&format!("RRULE:FREQ={f}{until}\r\n"));
        }
        if e.remind >= 0 {
            s.push_str(&format!("BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:{}\r\nTRIGGER:-PT{}M\r\nEND:VALARM\r\n", ics_escape(&e.title), e.remind));
        }
        s.push_str("END:VEVENT\r\n");
    }
    s.push_str("END:VCALENDAR\r\n");
    s
}

/// Lê VEVENTs de um .ics (linhas dobradas, DATE/DATE-TIME, horários em UTC "Z" convertidos para o local).
pub fn from_ics(text: &str) -> Vec<Event> {
    let mut lines: Vec<String> = Vec::new();
    for raw in text.split('\n') {
        let l = raw.trim_end_matches('\r');
        if (l.starts_with(' ') || l.starts_with('\t')) && !lines.is_empty() {
            if let Some(last) = lines.last_mut() {
                last.push_str(&l[1..]);
            }
        } else {
            lines.push(l.to_string());
        }
    }
    let parse_when = |params: &str, v: &str| -> Option<(NaiveDateTime, bool)> {
        let v = v.trim();
        if params.contains("VALUE=DATE") || v.len() == 8 {
            return NaiveDate::parse_from_str(v, "%Y%m%d").ok().map(|d| (d.and_time(NaiveTime::MIN), true));
        }
        let (body, utc) = v.strip_suffix('Z').map(|b| (b, true)).unwrap_or((v, false));
        let d = NaiveDateTime::parse_from_str(body, "%Y%m%dT%H%M%S").ok()?;
        Some((if utc { d.and_utc().with_timezone(&Local).naive_local() } else { d }, false))
    };
    let mut out = Vec::new();
    let mut cur: Option<Event> = None;
    let mut in_alarm = false;
    for l in lines {
        let Some((head, value)) = l.split_once(':') else { continue };
        let (name, params) = head.split_once(';').unwrap_or((head, ""));
        match (name.to_ascii_uppercase().as_str(), &mut cur) {
            ("BEGIN", _) if value.eq_ignore_ascii_case("VEVENT") => cur = Some(Event { remind: -1, ..Default::default() }),
            ("BEGIN", _) if value.eq_ignore_ascii_case("VALARM") => in_alarm = true,
            ("END", _) if value.eq_ignore_ascii_case("VALARM") => in_alarm = false,
            ("END", c) if value.eq_ignore_ascii_case("VEVENT") => {
                if let Some(e) = c.take() {
                    if let Ok(ok) = check_event(&e) {
                        out.push(ok);
                    }
                }
            }
            ("SUMMARY", Some(e)) if !in_alarm => e.title = ics_unescape(value),
            ("LOCATION", Some(e)) => e.location = ics_unescape(value),
            ("DESCRIPTION", Some(e)) if !in_alarm => e.notes = ics_unescape(value),
            ("DTSTART", Some(e)) => {
                if let Some((d, all)) = parse_when(params, value) {
                    e.all_day = all;
                    e.start = fmt_dt(d, all);
                }
            }
            ("DTEND", Some(e)) => {
                if let Some((d, all)) = parse_when(params, value) {
                    // no .ics o fim de dia inteiro é exclusivo; aqui guardamos o último dia
                    e.end = fmt_dt(if all { d - Duration::days(1) } else { d }, all);
                }
            }
            ("RRULE", Some(e)) => {
                for part in value.split(';') {
                    match part.split_once('=') {
                        Some(("FREQ", f)) => e.freq = match f { "DAILY" => "daily", "WEEKLY" => "weekly", "MONTHLY" => "monthly", "YEARLY" => "yearly", _ => "" }.into(),
                        Some(("UNTIL", u)) => {
                            if let Some((d, _)) = parse_when("", &u[..u.len().min(8)]) {
                                e.until = d.format("%Y-%m-%d").to_string();
                            }
                        }
                        _ => {}
                    }
                }
            }
            ("TRIGGER", Some(e)) if in_alarm => {
                // -PT15M, -PT1H, -P1D
                let v = value.trim_start_matches('-').trim_start_matches('P');
                let mins = if let Some(t) = v.strip_prefix('T') {
                    t.strip_suffix('M').and_then(|n| n.parse::<i64>().ok()).or_else(|| t.strip_suffix('H').and_then(|n| n.parse::<i64>().ok()).map(|h| h * 60))
                } else {
                    v.strip_suffix('D').and_then(|n| n.parse::<i64>().ok()).map(|d| d * 1440)
                };
                if let Some(m) = mins {
                    e.remind = m.clamp(0, 40320);
                }
            }
            _ => {}
        }
    }
    out
}

// ---------------------------------------------------------------- banco

fn row_event(r: &rusqlite::Row) -> rusqlite::Result<Event> {
    Ok(Event {
        id: r.get(0)?,
        title: r.get(1)?,
        start: r.get(2)?,
        end: r.get(3)?,
        all_day: r.get::<_, i64>(4)? != 0,
        location: r.get(5)?,
        notes: r.get(6)?,
        color: r.get(7)?,
        remind: r.get(8)?,
        freq: r.get(9)?,
        until: r.get(10)?,
    })
}
const EV_COLS: &str = "id, title, start, end, all_day, location, notes, color, remind, freq, until";

pub fn all_events(c: &Connection) -> rusqlite::Result<Vec<Event>> {
    c.prepare(&format!("SELECT {EV_COLS} FROM agenda_events"))?.query_map([], row_event)?.collect()
}

pub fn range(c: &Connection, from: &str, to: &str) -> Result<Vec<Occurrence>, String> {
    let (f, t) = (parse_dt(from).ok_or("Data inicial inválida.")?, parse_dt(to).ok_or("Data final inválida.")?);
    let mut out = Vec::new();
    for e in all_events(c).map_err(|e| e.to_string())? {
        for (s, en) in occurrences(&e, f, t) {
            out.push(Occurrence { occ_start: fmt_dt(s, e.all_day), occ_end: fmt_dt(en, e.all_day), event: e.clone() });
        }
    }
    out.sort_by(|a, b| (!a.event.all_day, &a.occ_start).cmp(&(!b.event.all_day, &b.occ_start)));
    Ok(out)
}

pub fn save_event(c: &Connection, ev: &Event) -> Result<i64, String> {
    let e = check_event(ev)?;
    let r = if e.id > 0 {
        c.execute(
            "UPDATE agenda_events SET title=?2, start=?3, end=?4, all_day=?5, location=?6, notes=?7, color=?8, remind=?9, freq=?10, until=?11 WHERE id=?1",
            params![e.id, e.title, e.start, e.end, e.all_day as i64, e.location, e.notes, e.color, e.remind, e.freq, e.until],
        )
        .map(|_| e.id)
    } else {
        c.execute(
            "INSERT INTO agenda_events(title, start, end, all_day, location, notes, color, remind, freq, until, ts) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
            params![e.title, e.start, e.end, e.all_day as i64, e.location, e.notes, e.color, e.remind, e.freq, e.until, now_secs() as i64],
        )
        .map(|_| c.last_insert_rowid())
    };
    r.map_err(|e| e.to_string())
}

pub fn save_reminder(c: &Connection, r: &Reminder) -> Result<i64, String> {
    let title = clean(&r.title, 200);
    if title.is_empty() {
        return Err("Informe o lembrete.".into());
    }
    let at = if r.at.is_empty() { String::new() } else { parse_dt(&r.at).map(|d| fmt_dt(d, r.at.len() == 10)).ok_or("Data do lembrete inválida.")? };
    let notes = clean(&r.notes, 4000);
    let res = if r.id > 0 {
        c.execute("UPDATE agenda_reminders SET title=?2, at=?3, done=?4, notes=?5 WHERE id=?1", params![r.id, title, at, r.done as i64, notes]).map(|_| r.id)
    } else {
        c.execute("INSERT INTO agenda_reminders(title, at, done, notes, ts) VALUES(?1,?2,?3,?4,?5)", params![title, at, r.done as i64, notes, now_secs() as i64]).map(|_| c.last_insert_rowid())
    };
    res.map_err(|e| e.to_string())
}

pub fn reminders(c: &Connection) -> rusqlite::Result<Vec<Reminder>> {
    c.prepare("SELECT id, title, at, done, notes FROM agenda_reminders ORDER BY done, at = '', at, id")?
        .query_map([], |r| Ok(Reminder { id: r.get(0)?, title: r.get(1)?, at: r.get(2)?, done: r.get::<_, i64>(3)? != 0, notes: r.get(4)? }))?
        .collect()
}

/// Avisos que vencem agora: (chave, título, corpo). Uma janela de 10 min cobre o computador acordando do repouso.
pub fn due(c: &Connection, now: NaiveDateTime) -> rusqlite::Result<Vec<(String, String, String)>> {
    let mut out = Vec::new();
    for e in all_events(c)?.into_iter().filter(|e| e.remind >= 0) {
        for (s, _) in occurrences(&e, now - Duration::days(1), now + Duration::days(29)) {
            let at = s - Duration::minutes(e.remind);
            if at <= now && at > now - Duration::minutes(10) {
                let when = if e.all_day { "hoje".to_string() } else if e.remind == 0 { format!("agora, {}", s.format("%H:%M")) } else { format!("às {}", s.format("%H:%M")) };
                out.push((format!("e:{}:{}", e.id, fmt_dt(s, e.all_day)), e.title.clone(), format!("{when}{}", if e.location.is_empty() { String::new() } else { format!(" · {}", e.location) })));
            }
        }
    }
    for r in reminders(c)?.into_iter().filter(|r| !r.done && !r.at.is_empty()) {
        if let Some(at) = parse_dt(&r.at) {
            if at <= now && at > now - Duration::hours(12) {
                out.push((format!("r:{}:{}", r.id, r.at), r.title.clone(), "Lembrete".into()));
            }
        }
    }
    let mut fresh = Vec::new();
    for (k, t, b) in out {
        if c.execute("INSERT OR IGNORE INTO agenda_fired(key, ts) VALUES(?1, ?2)", params![k, now_secs() as i64])? > 0 {
            fresh.push((k, t, b));
        }
    }
    Ok(fresh)
}

/// Verificador de avisos (iniciado no setup do app; leve: uma consulta a cada 30 s).
pub fn start_alerts(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(30)).await;
            let now = Local::now().naive_local();
            let Ok(list) = with(&app, |c| due(c, now)) else { continue };
            for (_, title, body) in list {
                use tauri_plugin_notification::NotificationExt;
                let _ = app.notification().builder().title(&title).body(&body).show();
                let _ = app.emit("agenda-alert", serde_json::json!({ "title": title, "body": body }));
            }
        }
    });
}

// ---------------------------------------------------------------- comandos

#[tauri::command]
pub fn agenda_range(app: AppHandle, from: String, to: String) -> Result<Vec<Occurrence>, String> {
    let mut out = Err(String::new());
    with(&app, |c| {
        out = range(c, &from, &to);
        Ok(())
    })?;
    out
}

#[tauri::command]
pub fn agenda_event_save(app: AppHandle, event: Event) -> Result<i64, String> {
    let mut out = Err(String::new());
    with(&app, |c| {
        out = save_event(c, &event);
        Ok(())
    })?;
    out
}

#[tauri::command]
pub fn agenda_event_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM agenda_events WHERE id=?1", [id]).map(|_| ()))
}

#[tauri::command]
pub fn reminders_list(app: AppHandle) -> Result<Vec<Reminder>, String> {
    with(&app, reminders)
}

#[tauri::command]
pub fn reminder_save(app: AppHandle, reminder: Reminder) -> Result<i64, String> {
    let mut out = Err(String::new());
    with(&app, |c| {
        out = save_reminder(c, &reminder);
        Ok(())
    })?;
    out
}

#[tauri::command]
pub fn reminder_delete(app: AppHandle, id: i64) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM agenda_reminders WHERE id=?1", [id]).map(|_| ()))
}

/// Exporta todos os eventos em .ics para ~/Downloads/Excalibur.
#[tauri::command]
pub fn agenda_export(app: AppHandle) -> Result<String, String> {
    let evs = with(&app, all_events)?;
    crate::downloads::save_bytes("Agenda.ics", to_ics(&evs).as_bytes()).map(|p| p.to_string_lossy().into_owned())
}

/// Importa um .ics (caminho via files::scoped). Devolve quantos eventos entraram.
#[tauri::command]
pub fn agenda_import(app: AppHandle, path: String) -> Result<usize, String> {
    let p = crate::files::scoped(&path)?;
    if p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()) != Some("ics".into()) {
        return Err("Escolha um arquivo .ics.".into());
    }
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    if meta.len() > 10 * 1024 * 1024 {
        return Err("Arquivo .ics grande demais (limite de 10 MB).".into());
    }
    let text = std::fs::read_to_string(&p).map_err(|e| e.to_string())?;
    let evs = from_ics(&text);
    let mut n = 0;
    with(&app, |c| {
        for e in &evs {
            if save_event(c, &Event { id: 0, ..e.clone() }).is_ok() {
                n += 1;
            }
        }
        Ok(())
    })?;
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn dt(s: &str) -> NaiveDateTime {
        parse_dt(s).unwrap()
    }
    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c
    }

    #[test]
    fn repeticoes() {
        let e = Event { title: "Aluguel".into(), start: "2026-01-31T09:00".into(), freq: "monthly".into(), until: "2026-05-31".into(), remind: -1, ..Default::default() };
        let occ: Vec<String> = occurrences(&e, dt("2026-01-01T00:00"), dt("2027-01-01T00:00")).iter().map(|(s, _)| fmt_dt(*s, false)).collect();
        assert_eq!(occ, ["2026-01-31T09:00", "2026-02-28T09:00", "2026-03-31T09:00", "2026-04-30T09:00", "2026-05-31T09:00"]);
        let w = Event { title: "Ioga".into(), start: "2026-12-01T07:00".into(), end: "2026-12-01T08:00".into(), freq: "weekly".into(), ..Default::default() };
        assert_eq!(occurrences(&w, dt("2026-12-10T00:00"), dt("2026-12-20T00:00")).len(), 1, "só o dia 15 cai no intervalo");
        let d = Event { title: "Feriado".into(), start: "2026-12-25".into(), all_day: true, ..Default::default() };
        assert_eq!(occurrences(&d, dt("2026-12-25T12:00"), dt("2026-12-26T00:00")).len(), 1, "dia inteiro cruza o meio-dia");
        let multi = Event { title: "Viagem".into(), start: "2026-12-20".into(), end: "2026-12-22".into(), all_day: true, ..Default::default() };
        let o = occurrences(&multi, dt("2026-12-01T00:00"), dt("2027-01-01T00:00"));
        assert_eq!(fmt_dt(o[0].1, true), "2026-12-23", "termina à meia-noite depois do último dia (22 incluso)");
    }

    #[test]
    fn validacao() {
        assert!(check_event(&Event { title: " ".into(), start: "2026-01-01T09:00".into(), ..Default::default() }).is_err());
        assert!(check_event(&Event { title: "x".into(), start: "01/01/2026".into(), ..Default::default() }).is_err());
        assert!(check_event(&Event { title: "x".into(), start: "2026-01-02T09:00".into(), end: "2026-01-01T09:00".into(), ..Default::default() }).is_err());
        assert!(check_event(&Event { title: "x".into(), start: "2026-01-01T09:00".into(), color: "url(x)".into(), ..Default::default() }).is_err());
        let ok = check_event(&Event { title: "Dia".into(), start: "2026-01-01T15:00".into(), all_day: true, remind: -1, ..Default::default() }).unwrap();
        assert_eq!(ok.start, "2026-01-01");
    }

    #[test]
    fn ics_ida_e_volta() {
        let evs = vec![
            Event { id: 1, title: "Reunião, com vírgula; e ponto".into(), start: "2026-12-10T14:30".into(), end: "2026-12-10T15:30".into(), location: "Sala 2".into(), notes: "linha 1\nlinha 2".into(), remind: 15, ..Default::default() },
            Event { id: 2, title: "Férias".into(), start: "2026-12-20".into(), end: "2026-12-31".into(), all_day: true, freq: "yearly".into(), remind: -1, ..Default::default() },
        ];
        let back = from_ics(&to_ics(&evs));
        assert_eq!(back.len(), 2);
        assert_eq!((back[0].title.as_str(), back[0].start.as_str(), back[0].end.as_str(), back[0].remind), ("Reunião, com vírgula; e ponto", "2026-12-10T14:30", "2026-12-10T15:30", 15));
        assert_eq!(back[0].notes, "linha 1\nlinha 2");
        assert!(back[1].all_day && back[1].freq == "yearly" && back[1].end == "2026-12-30", "{:?}", back[1]);
        // linha dobrada e horário UTC
        let z = from_ics("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Linha mui\r\n to longa\r\nDTSTART:20261210T120000Z\r\nEND:VEVENT\r\nEND:VCALENDAR");
        assert_eq!(z[0].title, "Linha muito longa");
    }

    #[test]
    fn avisos_disparam_uma_vez() {
        let c = conn();
        save_event(&c, &Event { title: "Dentista".into(), start: "2026-12-10T15:00".into(), remind: 30, ..Default::default() }).unwrap();
        save_reminder(&c, &Reminder { title: "Pagar luz".into(), at: "2026-12-10T14:31".into(), ..Default::default() }).unwrap();
        assert!(due(&c, dt("2026-12-10T14:20")).unwrap().is_empty(), "cedo demais");
        let a = due(&c, dt("2026-12-10T14:32")).unwrap();
        assert_eq!(a.iter().map(|x| x.1.as_str()).collect::<Vec<_>>(), ["Dentista", "Pagar luz"]);
        assert_eq!(a[0].2, "às 15:00");
        assert!(due(&c, dt("2026-12-10T14:33")).unwrap().is_empty(), "não repete o mesmo aviso");
    }
}
