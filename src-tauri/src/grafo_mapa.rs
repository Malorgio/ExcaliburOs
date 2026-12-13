//! App Grafo (decisão #245): o mapa de tudo o que se liga no Excalibur, com as mesmas regras literais do grafo da nota.
//!
//! Calculado na hora, a cada abertura ou "Atualizar"; nada é guardado nem indexado em disco. Os nomes entram num índice
//! pela primeira palavra, então cada texto é lido uma vez só, em vez de comparar tudo com tudo. Uma etiqueta vira um
//! item do mapa, em vez de ligar dois a dois todo mundo que a usa.

use crate::grafo::{arquivos_em, PRAZO_ARQUIVOS};
use crate::notes;
use crate::taliesin_lib::dobrar;
use chrono::{Duration, Local, NaiveDateTime};
use rusqlite::Connection;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Instant;
use tauri::AppHandle;

/// Mais do que isto por tipo não se lê na tela: ficam os mais ligados, e a contagem do resto aparece.
const POR_TIPO: usize = 400;

#[derive(Serialize, Debug, Clone, PartialEq, Default)]
pub struct No {
    /// nota | pessoa | evento | lembrete | cartao | arquivo | etiqueta
    pub tipo: &'static str,
    pub id: i64,
    pub titulo: String,
    pub path: String,
    pub detalhe: String,
    pub quadro: i64,
}
#[derive(Serialize, Debug, PartialEq)]
pub struct Ligacao {
    pub de: usize,
    pub para: usize,
    pub motivo: &'static str,
}
#[derive(Serialize, Default)]
pub struct Mapa {
    pub nos: Vec<No>,
    pub ligacoes: Vec<Ligacao>,
    pub mais: BTreeMap<&'static str, usize>,
    pub parcial: bool,
}

/// Um item com o texto em que se procura quem ele cita.
#[derive(Default)]
struct Ente {
    no: No,
    texto: String,
    email: String,
    anexos: Vec<String>,
}

/// Nomes por primeira palavra. Os nomes e o texto vêm dobrados (minúsculas, sem acento).
#[derive(Default)]
struct Indice(HashMap<String, Vec<(String, usize)>>);

fn primeira(s: &str) -> &str {
    &s[..s.find(|c: char| !c.is_alphanumeric()).unwrap_or(s.len())]
}
impl Indice {
    fn por(&mut self, nome: &str, quem: usize) {
        let n = nome.trim().trim_start_matches(|c: char| !c.is_alphanumeric());
        if !n.is_empty() {
            self.0.entry(primeira(n).to_string()).or_default().push((n.to_string(), quem));
        }
    }
    /// Chama `f(quem, com_arroba)` para cada nome que aparece inteiro no texto.
    fn citados(&self, texto: &str, mut f: impl FnMut(usize, bool)) {
        let mut antes = ' ';
        for (i, c) in texto.char_indices() {
            if c.is_alphanumeric() && !antes.is_alphanumeric() {
                let resto = &texto[i..];
                for (n, q) in self.0.get(primeira(resto)).into_iter().flatten() {
                    if resto.strip_prefix(n.as_str()).is_some_and(|r| !r.chars().next().is_some_and(char::is_alphanumeric)) {
                        f(*q, antes == '@');
                    }
                }
            }
            antes = c;
        }
    }
}

fn das_notas() -> Vec<Ente> {
    let cofre = notes::vault_dir();
    notes::all_notes()
        .into_iter()
        .map(|(p, texto)| Ente { anexos: vec![cofre.join(notes::rel_of(&p)).to_string_lossy().into()], no: No { tipo: "nota", titulo: notes::stem(&p), path: notes::rel_of(&p), ..Default::default() }, texto, ..Default::default() })
        .collect()
}

fn do_banco(c: &Connection, agora: NaiveDateTime) -> rusqlite::Result<Vec<Ente>> {
    let mut v = Vec::new();
    let mut s = c.prepare("SELECT id, name, email FROM morse_people ORDER BY name COLLATE NOCASE")?;
    for r in s.query_map([], |r| Ok((r.get(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))? {
        let (id, titulo, email) = r?;
        v.push(Ente { no: No { tipo: "pessoa", id, titulo, detalhe: email.clone(), ..Default::default() }, email, ..Default::default() });
    }
    for e in crate::agenda::all_events(c)? {
        let prox = crate::agenda::occurrences(&e, agora, agora + Duration::days(400)).into_iter().next().map(|(s, _)| s);
        let Some(quando) = prox.or_else(|| crate::agenda::parse_dt(&e.start)) else { continue };
        if prox.is_none() && quando < agora - Duration::days(365) {
            continue; // compromisso antigo e encerrado
        }
        let detalhe = crate::agenda::fmt_dt(quando, e.all_day);
        v.push(Ente { texto: format!("{}\n{}\n{}", e.title, e.location, e.notes), no: No { tipo: "evento", id: e.id, titulo: e.title, detalhe, ..Default::default() }, ..Default::default() });
    }
    let mut s = c.prepare("SELECT id, title, at, notes FROM agenda_reminders WHERE done = 0 ORDER BY at = '', at")?;
    for r in s.query_map([], |r| Ok((r.get(0)?, r.get::<_, String>(1)?, r.get(2)?, r.get::<_, String>(3)?)))? {
        let (id, titulo, detalhe, notas) = r?;
        v.push(Ente { texto: format!("{titulo}\n{notas}"), no: No { tipo: "lembrete", id, titulo, detalhe, ..Default::default() }, ..Default::default() });
    }
    let mut s = c.prepare(
        "SELECT k.id, k.title, k.notes, b.id, b.title, l.title, (SELECT group_concat(target, char(10)) FROM fluxo_attachments a WHERE a.card = k.id)
         FROM fluxo_cards k JOIN fluxo_lists l ON l.id = k.list JOIN fluxo_boards b ON b.id = l.board
         WHERE k.archived = 0 AND l.archived = 0 ORDER BY k.done, k.ts DESC",
    )?;
    for r in s.query_map([], |r| Ok((r.get(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get(3)?, r.get::<_, String>(4)?, r.get::<_, String>(5)?, r.get::<_, Option<String>>(6)?)))? {
        let (id, titulo, notas, quadro, b, l, anexos) = r?;
        v.push(Ente {
            texto: format!("{titulo}\n{notas}"),
            no: No { tipo: "cartao", id, titulo, quadro, detalhe: format!("{b} › {l}"), ..Default::default() },
            anexos: anexos.unwrap_or_default().lines().filter(|a| a.starts_with('/')).map(String::from).collect(),
            ..Default::default()
        });
    }
    Ok(v)
}

/// Liga tudo. `arquivos` são só candidatos: entram no mapa os que alguém cita, anexa ou que levam o nome de uma nota.
fn montar(mut entes: Vec<Ente>, arquivos: &[PathBuf]) -> Mapa {
    let n = entes.len();
    let mut pares: Vec<(usize, usize, &'static str)> = Vec::new();
    let mut por_nome: HashMap<String, Vec<usize>> = HashMap::new();
    let (mut nomes, mut das_notas, mut nomes_arq) = (Indice::default(), Indice::default(), Indice::default());
    let nomes_dobrados: Vec<String> = entes.iter().map(|e| dobrar(e.no.titulo.trim())).collect();
    for (i, e) in entes.iter().enumerate() {
        let t = &nomes_dobrados[i];
        por_nome.entry(t.clone()).or_default().push(i);
        nomes.por(t, i);
        if !e.email.is_empty() {
            nomes.por(&dobrar(&e.email), n + i); // o e-mail vale sempre, mesmo com uma palavra só
        }
        if e.no.tipo == "nota" && t.chars().count() >= 3 {
            das_notas.por(t, i);
        }
    }
    let nome_de = |p: &Path| p.file_name().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
    for (i, p) in arquivos.iter().enumerate().filter(|(_, p)| p.extension().is_some()) {
        nomes_arq.por(&dobrar(&nome_de(p)), i);
    }

    let (mut novos, mut do_arquivo, mut faltam) = (Vec::<Ente>::new(), HashMap::<PathBuf, usize>::new(), HashMap::<String, usize>::new());
    let mut etiquetas: BTreeMap<String, (String, Vec<usize>)> = BTreeMap::new();
    let mut arquivo = |p: &Path, novos: &mut Vec<Ente>| {
        *do_arquivo.entry(p.to_path_buf()).or_insert_with(|| {
            novos.push(Ente { no: No { tipo: "arquivo", titulo: nome_de(p), path: p.to_string_lossy().into(), ..Default::default() }, ..Default::default() });
            n + novos.len() - 1
        })
    };
    let notas_por_caminho: HashMap<&str, usize> = entes.iter().enumerate().filter(|(_, e)| e.no.tipo == "nota").filter_map(|(i, e)| e.anexos.first().map(|a| (a.as_str(), i))).collect();

    for (i, e) in entes.iter().enumerate().filter(|(_, e)| e.no.tipo != "pessoa") {
        let eu_nota = e.no.tipo == "nota";
        for l in notes::links_of(&e.texto) {
            let k = dobrar(&l);
            match por_nome.get(&k) {
                Some(v) => pares.extend(v.iter().map(|j| (i, *j, "Ligação [[ ]]"))),
                None if k.is_empty() => {}
                None => {
                    let j = *faltam.entry(k).or_insert_with(|| {
                        novos.push(Ente { no: No { tipo: "nota", titulo: l, detalhe: "Ainda não existe".into(), ..Default::default() }, ..Default::default() });
                        n + novos.len() - 1
                    });
                    pares.push((i, j, "Ligação [[ ]]"));
                }
            }
        }
        let texto = dobrar(&e.texto);
        nomes.citados(&texto, |q, arroba| {
            let (j, email) = if q >= n { (q - n, true) } else { (q, false) };
            let palavras = nomes_dobrados[j].split_whitespace().count();
            let vale = match (entes[j].no.tipo, eu_nota) {
                ("pessoa", _) => email || arroba || palavras >= 2,
                ("nota", false) => nomes_dobrados[j].chars().count() >= 3,
                ("nota", true) => false, // entre notas, só a ligação escrita
                (_, true) => palavras >= 2,
                _ => false,
            };
            if vale {
                pares.push((i, j, "Cita o nome"));
            }
        });
        nomes_arq.citados(&texto, |a, _| pares.push((i, arquivo(&arquivos[a], &mut novos), "Cita o arquivo")));
        for t in notes::tags_of(&e.texto) {
            etiquetas.entry(dobrar(&t)).or_insert_with(|| (t, vec![])).1.push(i);
        }
        if !eu_nota {
            for a in &e.anexos {
                let j = notas_por_caminho.get(a.as_str()).copied().unwrap_or_else(|| arquivo(Path::new(a), &mut novos));
                pares.push((i, j, "Anexo do cartão"));
            }
        }
    }
    for p in arquivos {
        let base = p.file_stem().map(|s| dobrar(&s.to_string_lossy())).unwrap_or_default();
        das_notas.citados(&base, |j, _| pares.push((arquivo(p, &mut novos), j, "O nome do arquivo cita a nota")));
    }
    // a nota e o contato da mesma pessoa
    for v in por_nome.values().filter(|v| v.len() > 1) {
        for &a in v.iter().filter(|i| entes[**i].no.tipo == "pessoa") {
            pares.extend(v.iter().filter(|b| entes[**b].no.tipo == "nota").map(|b| (a, *b, "Mesmo nome")));
        }
    }
    entes.append(&mut novos);
    for (_, (nome, mut quem)) in etiquetas {
        quem.dedup();
        if quem.len() > 1 {
            entes.push(Ente { no: No { tipo: "etiqueta", titulo: format!("#{nome}"), ..Default::default() }, ..Default::default() });
            pares.extend(quem.into_iter().map(|i| (i, entes.len() - 1, "Etiqueta")));
        }
    }
    let mut vistos = HashSet::new();
    pares.retain(|(a, b, _)| a != b && vistos.insert((*a.min(b), *a.max(b))));
    cortar(entes.into_iter().map(|e| e.no).collect(), pares, POR_TIPO)
}

/// Fica com os mais ligados de cada tipo, na ordem em que vieram.
fn cortar(nos: Vec<No>, pares: Vec<(usize, usize, &'static str)>, max: usize) -> Mapa {
    let mut grau = vec![0usize; nos.len()];
    for (a, b, _) in &pares {
        grau[*a] += 1;
        grau[*b] += 1;
    }
    let mut ordem: Vec<usize> = (0..nos.len()).collect();
    ordem.sort_by_key(|i| std::cmp::Reverse(grau[*i])); // estável
    let (mut n, mut mais, mut fica) = (HashMap::<&str, usize>::new(), BTreeMap::new(), vec![false; nos.len()]);
    for i in ordem {
        let k = n.entry(nos[i].tipo).or_default();
        *k += 1;
        if *k <= max {
            fica[i] = true;
        } else {
            *mais.entry(nos[i].tipo).or_default() += 1;
        }
    }
    let mut novo = vec![0usize; nos.len()];
    let mut i = 0;
    for (v, f) in fica.iter().enumerate() {
        novo[v] = i;
        i += usize::from(*f);
    }
    Mapa {
        ligacoes: pares.into_iter().filter(|(a, b, _)| fica[*a] && fica[*b]).map(|(a, b, motivo)| Ligacao { de: novo[a], para: novo[b], motivo }).collect(),
        nos: nos.into_iter().zip(&fica).filter(|(_, f)| **f).map(|(x, _)| x).collect(),
        mais,
        parcial: false,
    }
}

/// O mapa inteiro: notas, pessoas, compromissos, lembretes, cartões, arquivos citados e etiquetas em comum.
#[tauri::command]
pub async fn grafo_mapa(app: AppHandle) -> Result<Mapa, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut entes = das_notas();
        let agora = Local::now().naive_local();
        entes.extend(crate::db::with(&app, |c| do_banco(c, agora))?);
        let mut fora = crate::files::denied();
        fora.push(notes::vault_dir());
        let (arquivos, parcial) = arquivos_em(&crate::arvore::raizes(), &fora, Instant::now() + PRAZO_ARQUIVOS);
        Ok(Mapa { parcial, ..montar(entes, &arquivos) })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes {
    use super::*;

    fn e(tipo: &'static str, titulo: &str, texto: &str) -> Ente {
        Ente { no: No { tipo, titulo: titulo.into(), ..Default::default() }, texto: format!("{titulo}\n{texto}"), ..Default::default() }
    }
    fn nota(titulo: &str, texto: &str) -> Ente {
        Ente { anexos: vec![format!("/v/{titulo}.md")], ..Ente { texto: texto.into(), ..e("nota", titulo, "") } }
    }
    /// "de > para: motivo", em ordem, para comparar de uma vez.
    fn linhas(m: &Mapa) -> Vec<String> {
        let mut v: Vec<String> = m.ligacoes.iter().map(|l| format!("{} > {}: {}", m.nos[l.de].titulo, m.nos[l.para].titulo, l.motivo)).collect();
        v.sort();
        v
    }

    #[test]
    fn indice_acha_nome_inteiro() {
        let mut i = Indice::default();
        for (k, n) in ["ana", "ana ribeiro", "orcamento.xlsx", "(rascunho)"].iter().enumerate() { i.por(n, k); }
        let acha = |t: &str| { let mut v = vec![]; i.citados(t, |q, a| v.push((q, a))); v.sort(); v };
        assert_eq!(acha("a semana da ana."), [(0, false)]);
        assert_eq!(acha("@ana ribeiro e orcamento.xlsx"), [(0, true), (1, true), (2, false)]);
        assert_eq!(acha("orcamento.xlsxy semana"), []);
        assert_eq!(acha("um (rascunho)"), [(3, false)]);
        assert_eq!(acha(""), []);
    }

    #[test]
    fn regras_de_ligacao() {
        let mut ana = e("pessoa", "Ana Ribeiro", ""); ana.email = "ana@x.com".into();
        let mut cartao = e("cartao", "Logo final", "para o atlás #Verão"); cartao.anexos = vec!["/v/Solta.md".into(), "/d/contrato.pdf".into()];
        let m = montar(vec![
            nota("Atlas", "com Ana Ribeiro, ver [[Plano]] e [[Sumiu]] e [[sumiu]]; custos em Orçamento.xlsx #verao"),
            nota("Plano", "[[atlas]]. Escrever para ana@x.com. A entrega final é dia 20"),
            nota("Solta", "fala de Atlas sem ligar, e da Bruna"),
            ana, e("pessoa", "Bruna", ""), e("evento", "Entrega final", "sobre o Atlas"), e("lembrete", "Pagar", ""), cartao,
        ], &["/d/Orçamento.xlsx", "/d/Proposta Atlas.pdf", "/d/foto.png"].map(PathBuf::from));
        assert_eq!(linhas(&m), [
            "Atlas > #verao: Etiqueta", "Atlas > Ana Ribeiro: Cita o nome", "Atlas > Orçamento.xlsx: Cita o arquivo", "Atlas > Plano: Ligação [[ ]]", "Atlas > Sumiu: Ligação [[ ]]",
            "Entrega final > Atlas: Cita o nome", "Logo final > #verao: Etiqueta", "Logo final > Atlas: Cita o nome", "Logo final > Solta: Anexo do cartão", "Logo final > contrato.pdf: Anexo do cartão",
            "Plano > Ana Ribeiro: Cita o nome", "Plano > Entrega final: Cita o nome", "Proposta Atlas.pdf > Atlas: O nome do arquivo cita a nota",
        ]);
        assert!(m.nos.iter().any(|x| x.titulo == "Pagar") && !m.nos.iter().any(|x| x.titulo == "foto.png"), "soltos entram, arquivos sem ligação não");
        assert!(m.nos.iter().find(|x| x.titulo == "Sumiu").is_some_and(|x| x.path.is_empty()));
    }

    #[test]
    fn etiqueta_de_um_so_nao_entra_e_mesmo_nome_liga() {
        let m = montar(vec![nota("Ana Lima", "#sozinha #sozinha"), e("pessoa", "Ana Lima", "")], &[]);
        assert_eq!(linhas(&m), ["Ana Lima > Ana Lima: Mesmo nome"]);
        assert_eq!(m.nos.len(), 2);
    }

    #[test]
    fn corta_os_menos_ligados() {
        let no = |t: &str| No { tipo: "nota", titulo: t.into(), ..Default::default() };
        let m = cortar(vec![no("a"), no("b"), no("c"), no("d")], vec![(1, 3, "x"), (0, 3, "x"), (1, 2, "x")], 2);
        assert_eq!(m.nos.iter().map(|n| n.titulo.as_str()).collect::<Vec<_>>(), ["b", "d"]);
        assert_eq!((m.mais["nota"], m.ligacoes.as_slice()), (2, [Ligacao { de: 0, para: 1, motivo: "x" }].as_slice()));
    }

    #[test]
    fn milhares_de_notas_em_tempo_de_tela() {
        let v = (0..3000).map(|i| nota(&format!("Projeto numero {i}"), &format!("[[Projeto numero {}]] {}", (i * 7) % 3000, "palavra solta ".repeat(150)))).collect();
        let t = Instant::now();
        let m = montar(v, &[]);
        assert!(m.nos.len() == POR_TIPO && m.mais["nota"] == 2600);
        assert!(t.elapsed().as_secs() < 5, "{:?}", t.elapsed());
    }
}
