//! Grafo da nota aberta (decisão #239): o que se liga a ela nas Notas, na Agenda, no Fluxo, nos contatos e nos arquivos.
//!
//! Tudo é calculado na hora, aqui no computador, só quando a pessoa abre o grafo; nada é guardado nem indexado. Cada
//! ligação traz o motivo, porque uma linha sem explicação não ajuda. As regras são literais (nome inteiro, `[[ligação]]`,
//! `#etiqueta`): nenhuma adivinhação por assunto parecido.

use crate::notes;
use crate::taliesin_lib::dobrar;
use chrono::{Duration, Local, NaiveDateTime};
use rusqlite::Connection;
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;
use std::time::Instant;
use tauri::AppHandle;

const POR_TIPO: usize = 8;
/// Varrer arquivos para quando passa disto: o resto do grafo não espera um disco lento.
pub(crate) const PRAZO_ARQUIVOS: std::time::Duration = std::time::Duration::from_millis(1500);

#[derive(Serialize, Debug, Clone, PartialEq, Default)]
pub struct Item {
    /// nota | evento | lembrete | cartao | pessoa | arquivo
    pub tipo: &'static str,
    /// id do banco; 0 em notas e arquivos
    pub id: i64,
    pub titulo: String,
    /// por que está ligado, em texto para a pessoa
    pub motivo: String,
    /// caminho (nota, arquivo); vazio numa nota citada que ainda não existe
    pub path: String,
    /// data (evento, lembrete), "Quadro › Lista" (cartão), e-mail (pessoa)
    pub detalhe: String,
    /// quadro do cartão
    pub quadro: i64,
}

#[derive(Serialize, Default)]
pub struct Vizinhos {
    pub nome: String,
    pub itens: Vec<Item>,
    /// quantos ficaram de fora, por tipo
    pub mais: BTreeMap<&'static str, usize>,
    /// a busca de arquivos parou no prazo: pode faltar algum
    pub parcial: bool,
}

/// O centro do grafo, já pronto para comparar.
pub struct Alvo {
    nome: String,
    texto: String,
    ligados: HashSet<String>,
    etiquetas: Vec<String>,
}

impl Alvo {
    pub fn novo(nome: &str, texto: &str) -> Self {
        Alvo { nome: dobrar(nome.trim()), texto: dobrar(texto), ligados: notes::links_of(texto).iter().map(|l| dobrar(l)).collect(), etiquetas: notes::tags_of(texto) }
    }

    /// Motivo da ligação com algo que tem `titulo` e outros `campos` (observações, local…).
    pub fn relacao(&self, titulo: &str, campos: &str) -> Option<String> {
        let (t, tudo) = (dobrar(titulo.trim()), dobrar(&format!("{titulo}\n{campos}")));
        if self.nome.chars().count() >= 3 && cita(&tudo, &self.nome) {
            return Some(format!("Cita “{}”", if t == self.nome { titulo.trim().to_string() } else { self.nome_visivel(titulo, campos) }));
        }
        if self.ligados.contains(&t) || self.citado_no_texto(&t) {
            return Some("Citado nesta nota".into());
        }
        let delas: HashSet<String> = notes::tags_of(&format!("{titulo}\n{campos}")).iter().map(|x| dobrar(x)).collect();
        self.etiquetas.iter().find(|e| delas.contains(&dobrar(e))).map(|e| format!("Mesma etiqueta: #{e}"))
    }

    /// O nome como foi escrito do outro lado (com acento e maiúsculas); as duas formas têm o mesmo número de letras.
    fn nome_visivel(&self, titulo: &str, campos: &str) -> String {
        let cru = format!("{titulo}\n{campos}");
        let (a, n) = (cru.chars().collect::<Vec<_>>(), self.nome.chars().count());
        (0..a.len().saturating_sub(n - 1)).map(|i| a[i..i + n].iter().collect::<String>()).find(|s| dobrar(s) == self.nome).unwrap_or_else(|| self.nome.clone())
    }

    /// Título solto no texto da nota: só com duas palavras ou mais ("Reunião" sozinha ligaria quase tudo).
    fn citado_no_texto(&self, t: &str) -> bool {
        t.split_whitespace().count() >= 2 && cita(&self.texto, t)
    }
}

/// `termo` aparece inteiro em `texto` (os dois já dobrados): "ana" não casa com "semana".
pub fn cita(texto: &str, termo: &str) -> bool {
    if termo.is_empty() {
        return false;
    }
    texto.match_indices(termo).any(|(i, _)| {
        let antes = texto[..i].chars().next_back().is_some_and(char::is_alphanumeric);
        let depois = texto[i + termo.len()..].chars().next().is_some_and(char::is_alphanumeric);
        !antes && !depois
    })
}

fn das_notas(nome: &str, alvo: &Alvo, pessoa: bool, todas: &[(String, String, String)]) -> Vec<Item> {
    let eu = dobrar(nome);
    let mut v = Vec::new();
    let mut vistos = HashSet::new();
    for (path, titulo, texto) in todas {
        let t = dobrar(titulo);
        if t == eu && !pessoa {
            continue;
        }
        let daqui = alvo.ligados.contains(&t);
        let de_la = if pessoa { cita(&dobrar(&format!("{titulo}\n{texto}")), &eu) } else { notes::links_of(texto).iter().any(|l| dobrar(l) == eu) };
        let motivo = match (daqui, de_la) {
            (true, true) => "Uma cita a outra",
            (true, false) => "Citada nesta nota",
            (false, true) if pessoa => "Cita esta pessoa",
            (false, true) => "Liga para esta nota",
            _ => continue,
        };
        vistos.insert(t);
        v.push(Item { tipo: "nota", titulo: titulo.clone(), motivo: motivo.into(), path: path.clone(), ..Default::default() });
    }
    v
}

/// Citadas com `[[ ]]` que ainda não existem, com o nome como foi escrito.
fn que_faltam(nome: &str, texto: &str, todas: &[(String, String, String)]) -> Vec<Item> {
    let ha: HashSet<String> = todas.iter().map(|(_, t, _)| dobrar(t)).chain([dobrar(nome)]).collect();
    let mut vistos = HashSet::new();
    notes::links_of(texto)
        .into_iter()
        .filter(|l| !ha.contains(&dobrar(l)) && vistos.insert(dobrar(l)))
        .map(|titulo| Item { tipo: "nota", titulo, motivo: "Citada, mas ainda não existe".into(), ..Default::default() })
        .collect()
}

fn da_agenda(c: &Connection, alvo: &Alvo, agora: NaiveDateTime) -> rusqlite::Result<Vec<Item>> {
    let mut v: Vec<(bool, i64, Item)> = Vec::new();
    for e in crate::agenda::all_events(c)? {
        let Some(motivo) = alvo.relacao(&e.title, &format!("{}\n{}", e.location, e.notes)) else { continue };
        // a próxima vez que acontece; se já passou de vez, a data original
        let prox = crate::agenda::occurrences(&e, agora, agora + Duration::days(400)).into_iter().next().map(|(s, _)| s);
        let quando = prox.or_else(|| crate::agenda::parse_dt(&e.start));
        let dist = quando.map(|q| (q - agora).num_minutes().abs()).unwrap_or(i64::MAX);
        let detalhe = quando.map(|q| crate::agenda::fmt_dt(q, e.all_day)).unwrap_or_default();
        v.push((prox.is_none(), dist, Item { tipo: "evento", id: e.id, titulo: e.title, motivo, detalhe, ..Default::default() }));
    }
    v.sort_by_key(|x| (x.0, x.1)); // os que vêm aí primeiro, do mais perto ao mais longe
    let mut out: Vec<Item> = v.into_iter().map(|x| x.2).collect();
    let mut s = c.prepare("SELECT id, title, at, notes FROM agenda_reminders WHERE done = 0 ORDER BY at = '', at")?;
    for r in s.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)))? {
        let (id, titulo, detalhe, notas) = r?;
        if let Some(motivo) = alvo.relacao(&titulo, &notas) {
            out.push(Item { tipo: "lembrete", id, titulo, motivo, detalhe, ..Default::default() });
        }
    }
    Ok(out)
}

fn do_fluxo(c: &Connection, alvo: &Alvo, caminho: &str) -> rusqlite::Result<Vec<Item>> {
    let mut s = c.prepare(
        "SELECT k.id, k.title, k.notes, b.id, b.title, l.title, (SELECT group_concat(target, char(10)) FROM fluxo_attachments a WHERE a.card = k.id)
         FROM fluxo_cards k JOIN fluxo_lists l ON l.id = k.list JOIN fluxo_boards b ON b.id = l.board
         WHERE k.archived = 0 AND l.archived = 0 ORDER BY k.done, k.due = '', k.due, k.ts DESC",
    )?;
    let mut v = Vec::new();
    for r in s.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?, r.get::<_, String>(4)?, r.get::<_, String>(5)?, r.get::<_, Option<String>>(6)?)))? {
        let (id, titulo, notas, quadro, b, l, anexos) = r?;
        let anexada = !caminho.is_empty() && anexos.unwrap_or_default().lines().any(|a| a == caminho);
        let motivo = if anexada { Some("Anexada ao cartão".to_string()) } else { alvo.relacao(&titulo, &notas) };
        let Some(motivo) = motivo else { continue };
        v.push(Item { tipo: "cartao", id, titulo, motivo, detalhe: format!("{b} › {l}"), quadro, ..Default::default() });
    }
    Ok(v)
}

fn dos_contatos(c: &Connection, alvo: &Alvo) -> rusqlite::Result<Vec<Item>> {
    let mut s = c.prepare("SELECT id, name, email FROM morse_people ORDER BY name COLLATE NOCASE")?;
    let mut v = Vec::new();
    for r in s.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))? {
        let (id, titulo, email) = r?;
        let n = dobrar(titulo.trim());
        if n == alvo.nome {
            continue;
        }
        // um nome só precisa de marca (@Bruna ou [[Bruna]]); nome e sobrenome valem soltos no texto
        let motivo = if alvo.ligados.contains(&n) || alvo.citado_no_texto(&n) || (!n.is_empty() && cita(&alvo.texto, &format!("@{n}"))) {
            "Pessoa citada nesta nota"
        } else if !email.is_empty() && cita(&alvo.texto, &dobrar(&email)) {
            "O e-mail dela está nesta nota"
        } else {
            continue;
        };
        v.push(Item { tipo: "pessoa", id, titulo, motivo: motivo.into(), detalhe: email, ..Default::default() });
    }
    Ok(v)
}

/// Os arquivos das raízes, sem ocultos nem as pastas de `fora`. `true`: parou no prazo, faltou olhar parte. Não lê conteúdo.
pub(crate) fn arquivos_em(raizes: &[PathBuf], fora: &[PathBuf], ate: Instant) -> (Vec<PathBuf>, bool) {
    // as raízes vêm sem atalhos no caminho; as pastas a pular precisam vir igual
    let fora: Vec<PathBuf> = fora.iter().map(|p| p.canonicalize().unwrap_or_else(|_| p.clone())).collect();
    let mut v = Vec::new();
    let pular = |e: &walkdir::DirEntry| {
        let n = e.file_name().to_string_lossy();
        e.depth() > 0 && (n.starts_with('.') || (e.file_type().is_dir() && (["Library", "node_modules", "target"].contains(&n.as_ref()) || fora.iter().any(|f| f == e.path()))))
    };
    for raiz in raizes {
        let raiz = raiz.canonicalize().unwrap_or_else(|_| raiz.clone());
        for (i, e) in walkdir::WalkDir::new(raiz).max_depth(6).into_iter().filter_entry(|e| !pular(e)).filter_map(Result::ok).enumerate() {
            if i % 256 == 0 && Instant::now() > ate {
                return (v, true);
            }
            if e.file_type().is_file() {
                v.push(e.into_path());
            }
        }
    }
    (v, false)
}

/// Arquivos citados pelo nome completo ("Orçamento 2027.xlsx") ou com o nome da nota no nome.
fn dos_arquivos(alvo: &Alvo, raizes: &[PathBuf], fora: &[PathBuf], ate: Instant) -> (Vec<Item>, bool) {
    let (arquivos, parcial) = arquivos_em(raizes, fora, ate);
    let mut v = Vec::new();
    for p in arquivos {
        let (Some(base), Some(nome)) = (p.file_stem(), p.file_name()) else { continue };
        let (base, nome) = (dobrar(&base.to_string_lossy()), nome.to_string_lossy().into_owned());
        let motivo = if p.extension().is_some() && cita(&alvo.texto, &dobrar(&nome)) {
            "Arquivo citado nesta nota"
        } else if alvo.nome.chars().count() >= 3 && cita(&base, &alvo.nome) {
            "O nome do arquivo cita esta nota"
        } else {
            continue;
        };
        v.push(Item { tipo: "arquivo", titulo: nome, motivo: motivo.into(), path: p.to_string_lossy().into_owned(), ..Default::default() });
    }
    (v, parcial)
}

/// Corta cada tipo em `POR_TIPO` e conta o que sobrou.
fn cortar(itens: Vec<Item>) -> (Vec<Item>, BTreeMap<&'static str, usize>) {
    let (mut n, mut mais) = (BTreeMap::<&str, usize>::new(), BTreeMap::new());
    let v = itens
        .into_iter()
        .filter(|i| {
            let k = n.entry(i.tipo).or_default();
            *k += 1;
            if *k > POR_TIPO {
                *mais.entry(i.tipo).or_default() += 1;
            }
            *k <= POR_TIPO
        })
        .collect();
    (v, mais)
}

/// O que se liga a uma nota (`path`, relativo às Notas) ou a uma pessoa (`pessoa`, o nome).
#[tauri::command]
pub async fn grafo_vizinhos(app: AppHandle, path: Option<String>, pessoa: Option<String>) -> Result<Vizinhos, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let todas: Vec<(String, String, String)> = notes::all_notes().into_iter().map(|(p, t)| (notes::rel_of(&p), notes::stem(&p), t)).collect();
        let (nome, texto, caminho) = match (&path, &pessoa) {
            (Some(p), _) => {
                let (_, n, t) = todas.iter().find(|x| x.0 == *p).ok_or("Esta nota não existe mais.")?;
                (n.clone(), t.clone(), notes::vault_dir().join(p).to_string_lossy().into_owned())
            }
            (None, Some(n)) if !n.trim().is_empty() => (n.trim().to_string(), String::new(), String::new()),
            _ => return Err("Abra uma nota primeiro.".into()),
        };
        let alvo = Alvo::novo(&nome, &texto);
        let mut itens = das_notas(&nome, &alvo, path.is_none(), &todas);
        let agora = Local::now().naive_local();
        itens.extend(crate::db::with(&app, |c| {
            let mut v = da_agenda(c, &alvo, agora)?;
            v.extend(do_fluxo(c, &alvo, &caminho)?);
            v.extend(dos_contatos(c, &alvo)?);
            Ok(v)
        })?);
        // uma ligação [[ ]] pode apontar para um cartão, compromisso ou contato: aí não é uma nota que falta
        let achados: HashSet<String> = itens.iter().map(|i| dobrar(i.titulo.trim())).collect();
        itens.extend(que_faltam(&nome, &texto, &todas).into_iter().filter(|i| !achados.contains(&dobrar(&i.titulo))));
        let mut fora = crate::files::denied();
        fora.push(notes::vault_dir());
        let (arqs, parcial) = dos_arquivos(&alvo, &crate::arvore::raizes(), &fora, Instant::now() + PRAZO_ARQUIVOS);
        itens.extend(arqs);
        let (itens, mais) = cortar(itens);
        Ok(Vizinhos { nome, itens, mais, parcial })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes {
    use super::*;

    fn banco() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        for s in [crate::agenda::SCHEMA, crate::fluxo::SCHEMA, crate::morse::SCHEMA] {
            c.execute_batch(s).unwrap();
        }
        crate::fluxo::migrate(&c).unwrap();
        c
    }
    fn titulos(v: &[Item]) -> Vec<&str> {
        v.iter().map(|i| i.titulo.as_str()).collect()
    }

    #[test]
    fn nome_inteiro_e_sem_acento() {
        assert!(cita("a semana da ana.", "ana") && !cita("a semana", "ana") && !cita("x", ""));
        let a = Alvo::novo("Atlás", "Falar da Entrega Final com a equipe.\n#cliente [[Plano]]");
        assert_eq!(a.relacao("Reunião ATLAS", "").unwrap(), "Cita “ATLAS”");
        assert_eq!(a.relacao("Reunião", "sala 2, sobre o Atlás").unwrap(), "Cita “Atlás”");
        assert!(a.relacao("Atlasville", "").is_none());
        assert_eq!(a.relacao("entrega final", "").unwrap(), "Citado nesta nota");
        assert!(a.relacao("equipe", "").is_none(), "uma palavra solta não liga");
        assert_eq!(a.relacao("Plano", "").unwrap(), "Citado nesta nota", "com [[ ]] uma palavra basta");
        assert_eq!(a.relacao("Almoço", "levar contrato #Cliente").unwrap(), "Mesma etiqueta: #cliente");
        assert!(Alvo::novo("ab", "").relacao("ab", "").is_none(), "nome curto demais");
    }

    #[test]
    fn notas_nos_dois_sentidos_e_as_que_faltam() {
        let n = |t: &str, x: &str| (format!("{t}.md"), t.to_string(), x.to_string());
        let texto = "ver [[Plano]] e [[Sumiu]] e [[sumiu]]";
        let todas = vec![n("Atlas", texto), n("Plano", "de [[atlas]]"), n("Volta", "[[Atlas]]"), n("Solta", "fala de Atlas sem ligar"), n("Bruna", "x")];
        let a = Alvo::novo("Atlas", texto);
        let v = das_notas("Atlas", &a, false, &todas);
        assert_eq!(v.iter().map(|i| (i.titulo.as_str(), i.motivo.as_str())).collect::<Vec<_>>(), [("Plano", "Uma cita a outra"), ("Volta", "Liga para esta nota")]);
        assert_eq!(titulos(&que_faltam("Atlas", texto, &todas)), ["Sumiu"]);
        assert_eq!(titulos(&das_notas("Atlas", &Alvo::novo("Atlas", ""), true, &todas)), ["Atlas", "Plano", "Volta", "Solta"], "pessoa: vale a menção");
    }

    #[test]
    fn agenda_fluxo_e_contatos() {
        let c = banco();
        c.execute_batch(
            "INSERT INTO agenda_events(id,title,start,end,ts) VALUES(1,'Atlas passado','2026-01-05T10:00','2026-01-05T11:00',0),(2,'Revisão Atlas','2026-12-20T10:00','2026-12-20T11:00',0),(3,'Dentista','2026-12-15T10:00','',0);
             INSERT INTO agenda_events(id,title,start,end,freq,ts) VALUES(4,'Semanal Atlas','2026-11-02T09:00','2026-11-02T09:30','weekly',0);
             INSERT INTO agenda_reminders(id,title,at,done,ts) VALUES(1,'Cobrar Atlas','',0,0),(2,'Atlas feito','',1,0);
             INSERT INTO fluxo_boards(id,title,ts) VALUES(7,'Clientes',0); INSERT INTO fluxo_lists(id,board,title,pos) VALUES(1,7,'Fazendo',0);
             INSERT INTO fluxo_cards(id,list,title,notes,pos,ts) VALUES(1,1,'Logo','para o Atlas',0,0),(2,1,'Outro','',1,0),(3,1,'Com anexo','',2,0);
             INSERT INTO fluxo_cards(id,list,title,pos,ts,archived) VALUES(4,1,'Atlas velho',3,0,1);
             INSERT INTO fluxo_attachments(card,name,target,ts) VALUES(3,'Atlas.md','/n/Atlas.md',0);
             INSERT INTO morse_people(id,name,phone,email,npub,notes,ts) VALUES(1,'Ana Ribeiro','','ana@x.com','','',0),(2,'Bruna','','','','',0),(3,'Rui','','rui@x.com','','',0);",
        ).unwrap();
        let agora = crate::agenda::parse_dt("2026-12-13T12:00").unwrap();
        let a = Alvo::novo("Atlas", "Com a ana ribeiro e a Bruna. Contato: rui@x.com");
        let ag = da_agenda(&c, &a, agora).unwrap();
        assert_eq!(titulos(&ag), ["Semanal Atlas", "Revisão Atlas", "Atlas passado", "Cobrar Atlas"]);
        assert_eq!(ag[0].detalhe, "2026-12-14T09:00", "a repetição mostra a próxima vez");
        let fl = do_fluxo(&c, &a, "/n/Atlas.md").unwrap();
        assert_eq!(titulos(&fl).into_iter().collect::<HashSet<_>>(), HashSet::from(["Logo", "Com anexo"]));
        assert!(fl.iter().all(|i| i.quadro == 7 && i.detalhe == "Clientes › Fazendo"));
        assert_eq!(titulos(&dos_contatos(&c, &a).unwrap()), ["Ana Ribeiro", "Rui"], "Bruna sem marca não liga");
        assert_eq!(titulos(&dos_contatos(&c, &Alvo::novo("x", "fala com @Bruna")).unwrap()), ["Bruna"]);
    }

    #[test]
    fn arquivos_e_corte() {
        let d = std::env::temp_dir().join(format!("exc-grafo-{}", rand::random::<u32>()));
        for p in ["a", "vault", ".oculta", "node_modules"] { std::fs::create_dir_all(d.join(p)).unwrap(); }
        for f in ["a/Orçamento.xlsx", "a/Proposta Atlas.pdf", "a/outro.txt", "vault/Atlas.md", ".oculta/Atlas.txt", "node_modules/Atlas.js"] { std::fs::write(d.join(f), b"x").unwrap(); }
        let a = Alvo::novo("Atlas", "veja o orcamento.xlsx");
        let longe = Instant::now() + std::time::Duration::from_secs(60);
        let (v, parcial) = dos_arquivos(&a, std::slice::from_ref(&d), &[d.join("vault")], longe);
        assert_eq!(titulos(&v).into_iter().collect::<HashSet<_>>(), HashSet::from(["Orçamento.xlsx", "Proposta Atlas.pdf"]));
        assert!(!parcial);
        assert!(dos_arquivos(&a, std::slice::from_ref(&d), &[], Instant::now() - std::time::Duration::from_millis(1)).1, "no prazo, avisa que parou");
        std::fs::remove_dir_all(d).unwrap();
        let (c, mais) = cortar((0..11).map(|_| Item { tipo: "nota", ..Default::default() }).collect());
        assert!(c.len() == 8 && mais["nota"] == 3);
    }
}
