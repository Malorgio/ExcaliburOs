//! Assistente de mudança para a árvore do Excalibur (decisão #243, etapa 4 de 4 da #238).
//!
//! Move **só o que o próprio Excalibur criou** em Documentos, Downloads e Imagens do Mac; arquivos da pessoa ficam onde
//! estão. É sempre `rename` no mesmo disco: nada é copiado nem apagado, e qualquer falha devolve tudo. O plano vai para
//! `<dados>/mudanca.json` antes do primeiro movimento, então uma queda no meio é desfeita na próxima abertura, e a
//! mudança pronta pode ser desfeita depois. Os caminhos guardados no banco mudam junto.

use crate::arvore;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::AppHandle;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Par {
    pub de: PathBuf,
    pub para: PathBuf,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
struct Registro {
    pronta: bool,
    ts: u64,
    /// pasta antiga → pasta nova
    pastas: Vec<Par>,
    /// cada item movido
    itens: Vec<Par>,
}

#[derive(Serialize)]
pub struct Origem {
    pub nome: &'static str,
    pub de: String,
    pub para: String,
    pub arquivos: usize,
    pub bytes: u64,
}
#[derive(Serialize)]
pub struct Plano {
    pub inicio: String,
    pub origens: Vec<Origem>,
    /// a mudança já foi feita por aqui e pode ser desfeita
    pub desfazivel: bool,
}
#[derive(Serialize, Debug)]
pub struct Feito {
    /// para a interface trocar os caminhos que ela mesma guarda
    pub pares: Vec<Par>,
    pub movidos: usize,
    /// itens que não voltaram ao desfazer, porque foram movidos ou apagados depois
    pub ficaram: usize,
}

/// (nome na tela, pasta antiga, pasta na árvore) das pastas que o Excalibur criou antes da árvore.
fn origens(inicio: &Path) -> Vec<(&'static str, PathBuf, PathBuf)> {
    let s = crate::contas::pasta_sistema;
    vec![
        ("Notas", s("documentos").join("ExcaliburVault"), inicio.join("Notas")),
        ("Scripts da Nova", s("documentos").join("Nova"), inicio.join("Documentos/Nova")),
        ("Downloads da Avalon", s("downloads").join("Excalibur"), inicio.join("Entrada")),
        ("Baixados do Dropbox", s("downloads").join("Excalibur-Dropbox"), inicio.join("Entrada")),
        ("Capturas de tela", s("imagens").join("Capturas do Excalibur"), inicio.join("Imagens/Capturas do Excalibur")),
        ("Quadros do Taliesin", s("imagens").join("Taliesin"), inicio.join("Imagens/Taliesin")),
    ]
}

fn itens_de(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir).map(|r| r.flatten().map(|e| e.path()).filter(|p| p.file_name().is_some_and(|n| n != ".DS_Store")).collect()).unwrap_or_default();
    v.sort();
    v
}

/// Nome livre no destino, contando também os destinos já reservados neste plano.
fn livre(p: PathBuf, usados: &[Par]) -> PathBuf {
    let ocupado = |c: &Path| c.symlink_metadata().is_ok() || usados.iter().any(|u| u.para == c);
    if !ocupado(&p) {
        return p;
    }
    let base = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    (2..).map(|i| p.with_file_name(format!("{base} ({i}){ext}"))).find(|c| !ocupado(c)).unwrap_or(p)
}

fn planejar(pastas: &[Par]) -> Vec<Par> {
    let mut v: Vec<Par> = vec![];
    for x in pastas {
        for de in itens_de(&x.de) {
            let Some(n) = de.file_name().map(|n| x.para.join(n)) else { continue };
            let para = livre(n, &v);
            v.push(Par { de, para });
        }
    }
    v
}

/// Move tudo ou nada.
fn mover(itens: &[Par]) -> Result<(), String> {
    for (i, x) in itens.iter().enumerate() {
        let r = x.para.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|()| {
            // `rename` passaria por cima de um arquivo criado depois do plano
            if x.para.symlink_metadata().is_ok() { Err(std::io::ErrorKind::AlreadyExists.into()) } else { std::fs::rename(&x.de, &x.para) }
        });
        if let Err(e) = r {
            let presos = devolver(&itens[..i]).1;
            let nota = if presos == 0 { "Nada mudou de lugar.".to_string() } else { format!("{presos} item(ns) não voltaram.") };
            return Err(format!("Não consegui mover “{}”: {e}. {nota}", x.de.file_name().unwrap_or_default().to_string_lossy()));
        }
    }
    Ok(())
}

/// Leva cada item de volta. Devolve o que voltou (de = lugar na árvore) e quantos ficaram.
fn devolver(itens: &[Par]) -> (Vec<Par>, usize) {
    let (mut v, mut ficaram) = (vec![], 0);
    for x in itens.iter().rev() {
        if x.para.symlink_metadata().is_err() {
            // não chegou a sair do lugar, ou foi movido ou apagado depois
            ficaram += usize::from(x.de.symlink_metadata().is_err());
            continue;
        }
        let volta = livre(x.de.clone(), &[]);
        let _ = volta.parent().map(std::fs::create_dir_all);
        if std::fs::rename(&x.para, &volta).is_ok() {
            v.push(Par { de: x.para.clone(), para: volta });
        } else {
            ficaram += 1;
        }
    }
    (v, ficaram)
}

/// Troca o começo de um caminho pelo par mais específico; `None` se nenhum vale.
pub fn trocar(valor: &str, pares: &[Par]) -> Option<String> {
    pares
        .iter()
        .filter_map(|p| {
            let (de, para) = (p.de.to_string_lossy(), p.para.to_string_lossy());
            let resto = valor.strip_prefix(de.as_ref()).filter(|r| r.is_empty() || r.starts_with('/'))?;
            Some((de.len(), format!("{para}{resto}")))
        })
        .max_by_key(|(n, _)| *n)
        .map(|(_, s)| s)
}

/// Atualiza, numa transação, toda coluna de texto do banco que guarda caminho.
fn trocar_no_banco(c: &Connection, pares: &[Par]) -> rusqlite::Result<usize> {
    const COLUNAS: [&str; 10] = ["path", "folder", "src", "dst", "dest", "cover", "thumb", "file", "pasta", "arquivo"];
    let tx = c.unchecked_transaction()?;
    let tabelas: Vec<String> = tx.prepare("SELECT name FROM sqlite_master WHERE type='table' AND sql NOT LIKE 'CREATE VIRTUAL%' AND name NOT LIKE 'sqlite_%'")?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    let mut n = 0;
    for t in tabelas {
        let cols: Vec<String> = tx.prepare("SELECT name FROM pragma_table_info(?1) WHERE upper(type)='TEXT'")?.query_map([&t], |r| r.get(0))?.collect::<Result<_, _>>()?;
        for col in cols.iter().filter(|c| COLUNAS.iter().any(|k| c.contains(k))) {
            let (t, col) = (t.replace('"', "\"\""), col.replace('"', "\"\""));
            let valores: Vec<String> = tx.prepare(&format!("SELECT DISTINCT \"{col}\" FROM \"{t}\" WHERE \"{col}\" LIKE '/%'"))?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
            for v in valores {
                if let Some(novo) = trocar(&v, pares) {
                    n += tx.execute(&format!("UPDATE OR IGNORE \"{t}\" SET \"{col}\" = ?2 WHERE \"{col}\" = ?1"), [&v, &novo])?;
                }
            }
        }
    }
    tx.commit()?;
    Ok(n)
}

fn arquivo(dados: &Path) -> PathBuf {
    dados.join("mudanca.json")
}
fn ler(dados: &Path) -> Option<Registro> {
    serde_json::from_slice(&std::fs::read(arquivo(dados)).ok()?).ok()
}
fn guardar(dados: &Path, r: &Registro) -> Result<(), String> {
    let (f, tmp) = (arquivo(dados), arquivo(dados).with_extension("json.tmp"));
    std::fs::write(&tmp, serde_json::to_vec(r).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, f).map_err(|e| e.to_string())
}

/// Uma queda no meio da mudança: devolve o que já tinha saído do lugar. Chamado antes de qualquer app abrir.
pub fn recuperar(dados: &Path) {
    if let Some(r) = ler(dados).filter(|r| !r.pronta) {
        let (v, ficaram) = devolver(&r.itens);
        eprintln!("mudança interrompida: {} item(ns) devolvidos, {ficaram} sem volta", v.len());
        let _ = std::fs::remove_file(arquivo(dados));
    }
}

// ---------------------------------------------------------------- comandos

fn medir(dir: &Path) -> (usize, u64) {
    walkdir::WalkDir::new(dir).follow_links(false).into_iter().flatten().filter(|e| e.file_type().is_file() && e.file_name() != ".DS_Store").fold((0, 0), |(n, b), e| (n + 1, b + e.metadata().map(|m| m.len()).unwrap_or(0)))
}

#[tauri::command]
pub async fn mudanca_plano(app: AppHandle) -> Result<Plano, String> {
    let c = arvore::config().ok_or("Esta conta já usa só a própria pasta.")?;
    let dados = crate::contas::dados(&app)?;
    tauri::async_runtime::spawn_blocking(move || Plano {
        desfazivel: c.arvore && ler(&dados).is_some_and(|r| r.pronta),
        origens: if c.arvore {
            vec![]
        } else {
            origens(&c.inicio)
                .into_iter()
                .map(|(nome, de, para)| {
                    let (arquivos, bytes) = medir(&de);
                    Origem { nome, de: de.to_string_lossy().into(), para: para.to_string_lossy().into(), arquivos, bytes }
                })
                .filter(|o| o.arquivos > 0)
                .collect()
        },
        inicio: c.inicio.to_string_lossy().into(),
    })
    .await
    .map_err(|e| e.to_string())
}

/// Nada pode estar gravando nas pastas antigas enquanto elas mudam.
async fn parado() -> Result<(), String> {
    if crate::downloads::list_snapshot().iter().any(|d| d.status == "baixando") {
        return Err("Há um download em andamento. Espere terminar ou cancele, e tente de novo.".into());
    }
    if !crate::torrent::torrent_list().await?.is_empty() {
        return Err("Há torrents na lista. Remova-os (os arquivos podem ficar) e tente de novo.".into());
    }
    Ok(())
}

/// Passa a usar a árvore e leva para ela o que o Excalibur já tinha criado.
#[tauri::command]
pub async fn mudanca_aplicar(app: AppHandle) -> Result<Feito, String> {
    parado().await?;
    let c = arvore::config().ok_or("Esta conta já usa só a própria pasta.")?;
    if c.arvore {
        return Err("O Excalibur já usa a própria árvore de pastas.".into());
    }
    let dados = crate::contas::dados(&app)?;
    arvore::criar_pastas(&c.inicio)?;
    let pastas: Vec<Par> = origens(&c.inicio).into_iter().filter(|(_, de, _)| de.is_dir()).map(|(_, de, para)| Par { de, para }).collect();
    let mut r = Registro { pronta: false, ts: crate::state::now_secs(), itens: planejar(&pastas), pastas };
    guardar(&dados, &r)?;
    if let Err(e) = mover(&r.itens) {
        let _ = std::fs::remove_file(arquivo(&dados));
        return Err(e);
    }
    let pares: Vec<Par> = r.itens.iter().chain(&r.pastas).cloned().collect();
    let feito = crate::db::with(&app, |c| trocar_no_banco(c, &pares)).and_then(|_| {
        arvore::mudar(&app, |c| c.arvore = true).inspect_err(|_| {
            let volta: Vec<Par> = r.itens.iter().map(|p| Par { de: p.para.clone(), para: p.de.clone() }).collect();
            let _ = crate::db::with(&app, |c| trocar_no_banco(c, &volta));
        })
    });
    if let Err(e) = feito {
        devolver(&r.itens);
        let _ = std::fs::remove_file(arquivo(&dados));
        return Err(format!("{e} Nada mudou de lugar."));
    }
    r.pastas.iter().for_each(|p| limpar_vazia(&p.de));
    r.pronta = true;
    guardar(&dados, &r)?;
    Ok(Feito { movidos: r.itens.len(), pares, ficaram: 0 })
}

/// Tira uma pasta que ficou vazia (o Finder pode ter deixado só o `.DS_Store`).
fn limpar_vazia(d: &Path) {
    if d.is_dir() && itens_de(d).is_empty() {
        let _ = std::fs::remove_file(d.join(".DS_Store"));
        let _ = std::fs::remove_dir(d);
    }
}

/// Volta às pastas de antes. As notas criadas depois da mudança voltam junto, senão sumiriam do app.
#[tauri::command]
pub async fn mudanca_desfazer(app: AppHandle) -> Result<Feito, String> {
    parado().await?;
    let dados = crate::contas::dados(&app)?;
    let r = ler(&dados).filter(|r| r.pronta).ok_or("Não há mudança para desfazer.")?;
    let c = arvore::config().ok_or("Esta conta já usa só a própria pasta.")?;
    let (mut pares, mut ficaram) = devolver(&r.itens);
    if let Some((_, velha, nova)) = origens(&c.inicio).into_iter().next() {
        let novas = planejar(&[Par { de: nova, para: velha }]);
        match mover(&novas) {
            Ok(()) => pares.extend(novas),
            Err(_) => ficaram += novas.len(), // o resto já voltou: termina e conta o que ficou na árvore
        }
    }
    crate::db::with(&app, |c| trocar_no_banco(c, &pares))?;
    arvore::mudar(&app, |c| c.arvore = false)?;
    let _ = std::fs::remove_file(arquivo(&dados));
    Ok(Feito { movidos: pares.len(), pares, ficaram })
}

#[cfg(test)]
mod testes {
    use super::*;

    fn base(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("exc-mudanca-{n}-{}", rand::random::<u32>()));
        std::fs::create_dir_all(&d).unwrap();
        d.canonicalize().unwrap()
    }
    fn arq(p: PathBuf, t: &str) {
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, t).unwrap();
    }
    fn ler_txt(p: PathBuf) -> String {
        std::fs::read_to_string(p).unwrap_or_default()
    }

    #[test]
    fn move_sem_sobrescrever_e_devolve() {
        let h = base("ida");
        arq(h.join("velha/a.md"), "a");
        arq(h.join("velha/Sub/b.md"), "b");
        arq(h.join("velha/.DS_Store"), "x");
        arq(h.join("outra/a.md"), "outra");
        arq(h.join("nova/a.md"), "já estava");
        let pastas = [Par { de: h.join("velha"), para: h.join("nova") }, Par { de: h.join("outra"), para: h.join("nova") }];
        let itens = planejar(&pastas);
        assert_eq!(itens.len(), 3, "{itens:?}");
        mover(&itens).unwrap();
        assert_eq!(ler_txt(h.join("nova/a.md")), "já estava");
        assert_eq!(ler_txt(h.join("nova/a (2).md")), "a");
        assert_eq!(ler_txt(h.join("nova/a (3).md")), "outra", "dois itens do plano com o mesmo nome");
        assert_eq!(ler_txt(h.join("nova/Sub/b.md")), "b");
        limpar_vazia(&h.join("velha"));
        assert!(!h.join("velha").exists(), "sobrou só o .DS_Store");
        // um foi apagado depois; o lugar de outro foi ocupado
        std::fs::remove_file(h.join("nova/a (3).md")).unwrap();
        arq(h.join("velha/a.md"), "nova de novo");
        let (v, ficaram) = devolver(&itens);
        assert_eq!((v.len(), ficaram), (2, 1));
        assert_eq!(ler_txt(h.join("velha/a.md")), "nova de novo");
        assert_eq!(ler_txt(h.join("velha/a (2).md")), "a");
        assert_eq!(ler_txt(h.join("velha/Sub/b.md")), "b");
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn falha_no_meio_nao_muda_nada() {
        let h = base("falha");
        arq(h.join("v/a"), "a");
        arq(h.join("v/b"), "b");
        let itens = planejar(&[Par { de: h.join("v"), para: h.join("n") }]);
        arq(h.join("n/b"), "chegou depois do plano");
        assert!(mover(&itens).unwrap_err().contains("Nada mudou de lugar"));
        assert_eq!((ler_txt(h.join("v/a")), ler_txt(h.join("v/b")), ler_txt(h.join("n/b"))), ("a".into(), "b".into(), "chegou depois do plano".into()));
        assert!(!h.join("n/a").exists());
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn queda_no_meio_e_desfeita_na_abertura() {
        let h = base("queda");
        arq(h.join("v/a"), "a");
        arq(h.join("v/b"), "b");
        let itens = planejar(&[Par { de: h.join("v"), para: h.join("n") }]);
        guardar(&h, &Registro { itens: itens.clone(), ..Default::default() }).unwrap();
        mover(&itens[..1]).unwrap();
        recuperar(&h);
        assert_eq!((ler_txt(h.join("v/a")), ler_txt(h.join("v/b"))), ("a".into(), "b".into()));
        assert!(!arquivo(&h).exists());
        // pronta não é mexida
        guardar(&h, &Registro { pronta: true, itens: itens.clone(), ..Default::default() }).unwrap();
        mover(&itens).unwrap();
        recuperar(&h);
        assert_eq!(ler_txt(h.join("n/a")), "a");
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn caminhos_no_banco() {
        let par = |a: &str, b: &str| Par { de: a.into(), para: b.into() };
        let pares = [par("/h/D/Excalibur", "/h/E/Entrada"), par("/h/D/Excalibur/a.pdf", "/h/E/Entrada/a (2).pdf")];
        assert_eq!(trocar("/h/D/Excalibur/x/y", &pares).as_deref(), Some("/h/E/Entrada/x/y"));
        assert_eq!(trocar("/h/D/Excalibur/a.pdf", &pares).as_deref(), Some("/h/E/Entrada/a (2).pdf"), "o mais específico");
        assert_eq!(trocar("/h/D/Excalibur-Dropbox/x", &pares), None, "prefixo de nome não vale");
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE TABLE l(path TEXT PRIMARY KEY, nome TEXT, capa_path BLOB); CREATE TABLE \"o g\"(src TEXT, dst TEXT, ts INTEGER);
            INSERT INTO l VALUES('/h/D/Excalibur/Ação/é.epub','/h/D/Excalibur/nome',NULL),('/h/D/fora.epub','x',NULL);
            INSERT INTO \"o g\" VALUES('/h/D/Excalibur','https://x/h/D/Excalibur/a',1);").unwrap();
        assert_eq!(trocar_no_banco(&c, &pares).unwrap(), 2);
        let v: Vec<(String, String)> = c.prepare("SELECT path, nome FROM l ORDER BY path").unwrap().query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(Result::unwrap).collect();
        assert_eq!(v, [("/h/D/fora.epub".into(), "x".into()), ("/h/E/Entrada/Ação/é.epub".into(), "/h/D/Excalibur/nome".into())], "só colunas de caminho");
    }
}
