//! Árvore de pastas do Excalibur e regra de acesso aos arquivos do computador (decisão #238, etapa 1 de 4).
//!
//! - **Árvore**: `~/Excalibur/<nome>/` com uma pasta por tipo de coisa, visível no Finder. Só a conta principal usa este
//!   módulo; as outras contas já ficam confinadas à própria pasta (`contas.rs`).
//! - **Regra**: "só o Excalibur", "pastas escolhidas" (cada uma só leitura ou com gravação) ou "todo o Mac". Quem aplica
//!   é `files::scoped*`, depois das barreiras de sempre (pasta pessoal, chaves, dados do app): a regra só restringe.
//! - **Instalação que já existia**: nada muda de lugar nem de alcance até o usuário escolher. Instalação nova começa na
//!   árvore, com Mesa, Documentos e Downloads do Mac compartilhados.
//!
//! Limite honesto: isto restringe o Excalibur, não o Mac. O Código e o Repositórios rodam programas (git, terminal)
//! que enxergam o que o usuário do sistema enxerga.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use tauri::{AppHandle, Emitter};

/// Pastas da árvore, na ordem do Acervo: (id usado por `files::fs_places`, nome no disco).
pub const PASTAS: [(&str, &str); 10] = [
    ("mesa", "Mesa"),
    ("downloads", "Entrada"),
    ("documentos", "Documentos"),
    ("notas", "Notas"),
    ("projetos", "Projetos"),
    ("livros", "Livros"),
    ("imagens", "Imagens"),
    ("musicas", "Músicas"),
    ("videos", "Vídeos"),
    ("modelos", "Modelos"),
];
const MAX_ARQUIVOS: usize = 200;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum Modo {
    /// só o que está na árvore do Excalibur
    Excalibur,
    /// a árvore e as pastas que o usuário compartilhou
    Escolhidas,
    /// a pasta pessoal inteira, menos o que é sempre protegido
    Todo,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Compartilhada {
    pub path: PathBuf,
    pub gravar: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Config {
    /// as pastas padrão dos apps são as da árvore (falso em quem já usava o Excalibur)
    pub arvore: bool,
    pub inicio: PathBuf,
    pub modo: Modo,
    #[serde(default)]
    pub pastas: Vec<Compartilhada>,
    /// arquivos soltos escolhidos no painel do sistema ("Abrir do Mac…", "Salvar como")
    #[serde(default)]
    pub arquivos: Vec<PathBuf>,
}

struct Estado {
    cfg: Config,
    arquivo: PathBuf,
}
static ESTADO: RwLock<Option<Estado>> = RwLock::new(None);

fn real(p: &Path) -> PathBuf {
    p.canonicalize().unwrap_or_else(|_| p.to_path_buf())
}

impl Config {
    /// Decide um caminho já resolvido (sem symlink). `proprias` são pastas do próprio Excalibur fora da árvore.
    pub fn permite(&self, p: &Path, gravar: bool, proprias: &[PathBuf]) -> Result<(), String> {
        if self.modo == Modo::Todo || p.starts_with(real(&self.inicio)) || self.arquivos.iter().any(|a| real(a) == p) {
            return Ok(());
        }
        if !self.arvore && proprias.iter().any(|d| p.starts_with(real(d))) {
            return Ok(());
        }
        if self.modo == Modo::Escolhidas {
            // vale a compartilhada mais específica: uma subpasta pode ser só leitura dentro de outra com gravação
            let dona = self.pastas.iter().map(|c| (real(&c.path), c.gravar)).filter(|(d, _)| p.starts_with(d)).max_by_key(|(d, _)| d.components().count());
            match dona {
                Some((_, pode)) if pode || !gravar => return Ok(()),
                Some((d, _)) => return Err(format!("A pasta “{}” está compartilhada só para leitura.", nome(&d))),
                None => {}
            }
        }
        Err("Esta pasta do Mac não está compartilhada com o Excalibur.".into())
    }

    /// Partes da estrutura que ninguém move, renomeia nem apaga pelo Excalibur.
    pub fn fixa(&self, p: &Path) -> bool {
        if !self.arvore && self.modo == Modo::Todo {
            return false;
        }
        let ini = real(&self.inicio);
        ini.starts_with(p) || PASTAS.iter().any(|(_, n)| ini.join(n) == p) || (self.modo == Modo::Escolhidas && self.pastas.iter().any(|c| real(&c.path).starts_with(p)))
    }
}

fn nome(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Nome da pasta Início: a primeira palavra do nome da pessoa; sem ele, o da pasta pessoal.
pub fn nome_inicio(completo: &str, casa: &Path) -> String {
    let limpo = |s: &str| s.chars().filter(|c| c.is_alphanumeric() || *c == '-').take(40).collect::<String>();
    let n = [completo.split_whitespace().next().map(limpo).unwrap_or_default(), limpo(&nome(casa))].into_iter().find(|s| !s.is_empty()).unwrap_or_else(|| "Pessoal".into());
    // ~/Excalibur/Contas já é a pasta das outras contas
    if n.to_lowercase() == "contas" { "Pessoal".into() } else { n }
}

/// Lê a configuração. Arquivo ausente: instalação nova começa na árvore, com as pastas do Mac dadas em `mac`; a que já
/// existia continua como estava. Arquivo estragado: modo mais restrito, nunca o mais aberto.
pub fn ler(arquivo: &Path, nova: bool, inicio: PathBuf, mac: Vec<PathBuf>) -> Config {
    match std::fs::read(arquivo) {
        Ok(b) => serde_json::from_slice(&b).unwrap_or(Config { arvore: true, inicio, modo: Modo::Excalibur, pastas: vec![], arquivos: vec![] }),
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Config { arvore: true, inicio, modo: Modo::Excalibur, pastas: vec![], arquivos: vec![] },
        Err(_) if nova => Config { arvore: true, inicio, modo: Modo::Escolhidas, pastas: mac.into_iter().map(|path| Compartilhada { path, gravar: true }).collect(), arquivos: vec![] },
        Err(_) => Config { arvore: false, inicio, modo: Modo::Todo, pastas: vec![], arquivos: vec![] },
    }
}

fn gravar(arquivo: &Path, cfg: &Config) -> Result<(), String> {
    let tmp = arquivo.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(cfg).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, arquivo).map_err(|e| e.to_string())
}

pub(crate) fn criar_pastas(inicio: &Path) -> Result<(), String> {
    for (_, n) in PASTAS {
        std::fs::create_dir_all(inicio.join(n)).map_err(|e| format!("Não consegui criar {}: {e}", inicio.join(n).display()))?;
    }
    Ok(())
}

/// Pastas do Mac que começam compartilhadas: Mesa, Documentos e Downloads.
fn pastas_de_partida() -> Vec<PathBuf> {
    ["mesa", "documentos", "downloads"].iter().map(|id| crate::contas::pasta_sistema(id)).collect()
}

/// Chamado por `contas::iniciar` na conta principal, antes de qualquer app tocar o disco.
pub fn iniciar(dados: &Path, nova: bool) -> Result<(), String> {
    let casa = dirs::home_dir().ok_or("Sem pasta pessoal.")?;
    let arquivo = dados.join("acesso.json");
    let havia = arquivo.exists();
    crate::mudanca::recuperar(dados);
    let inicio = casa.join("Excalibur").join(nome_inicio(&if havia { String::new() } else { nome_da_conta(dados).unwrap_or_else(nome_completo) }, &casa));
    let cfg = ler(&arquivo, nova, inicio, pastas_de_partida());
    // a regra vale desde já; disco cheio ou só leitura não pode impedir o Excalibur de abrir
    *ESTADO.write().map_err(|e| e.to_string())? = Some(Estado { cfg: cfg.clone(), arquivo: arquivo.clone() });
    if cfg.arvore || cfg.modo != Modo::Todo {
        criar_pastas(&cfg.inicio)?;
    }
    if !havia {
        // grava já: o nome da pasta Início não pode mudar depois, se a pessoa trocar o nome no sistema
        std::fs::create_dir_all(dados).map_err(|e| e.to_string())?;
        gravar(&arquivo, &cfg)?;
    }
    Ok(())
}

/// Nome que a pessoa deu à conta em Ajustes › Conta (o banco ainda não está aberto a esta altura: leitura à parte).
fn nome_da_conta(dados: &Path) -> Option<String> {
    let c = rusqlite::Connection::open_with_flags(dados.join("excalibur.db"), rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    c.query_row("SELECT name FROM account WHERE id = 1", [], |r| r.get::<_, String>(0)).ok().filter(|n| !n.trim().is_empty())
}

/// Nome completo da pessoa no sistema (`id -F` no macOS); vazio quando não dá para saber.
fn nome_completo() -> String {
    if !cfg!(target_os = "macos") {
        return String::new();
    }
    std::process::Command::new("/usr/bin/id").arg("-F").output().ok().filter(|o| o.status.success()).map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default()
}

/// Cópia da configuração; `None` nas outras contas e nos testes (aí valem só as barreiras de sempre).
pub fn config() -> Option<Config> {
    ESTADO.read().ok()?.as_ref().map(|e| e.cfg.clone())
}

/// Pastas que o próprio Excalibur criou fora da árvore, de antes dela: continuam dele em qualquer modo.
fn proprias() -> Vec<PathBuf> {
    let s = crate::contas::pasta_sistema;
    vec![
        s("documentos").join("ExcaliburVault"),
        s("documentos").join("Nova"),
        s("downloads").join("Excalibur"),
        s("downloads").join("Excalibur-Dropbox"),
        s("imagens").join("Capturas do Excalibur"),
        s("imagens").join("Taliesin"),
    ]
}

pub fn permite(p: &Path, gravar: bool) -> Result<(), String> {
    config().map_or(Ok(()), |c| c.permite(p, gravar, &proprias()))
}
/// Barra mover, renomear e apagar as pastas da estrutura.
pub fn livre(p: &Path) -> Result<(), String> {
    if config().is_some_and(|c| c.fixa(p)) {
        return Err("Esta pasta faz parte da organização do Excalibur e não pode ser movida, renomeada nem apagada.".into());
    }
    Ok(())
}
/// Ferramentas que mexem na Biblioteca do sistema (caches, restos de apps).
pub fn sistema_liberado() -> Result<(), String> {
    if config().is_some_and(|c| c.modo == Modo::Excalibur) {
        return Err("O Excalibur está restrito às próprias pastas. Esta ferramenta mexe em arquivos do Mac.".into());
    }
    Ok(())
}
pub fn so_excalibur() -> bool {
    config().is_some_and(|c| c.modo == Modo::Excalibur)
}

/// Pasta de um app dentro da árvore. `None` = use a do sistema.
pub fn pasta(id: &str) -> Option<PathBuf> {
    let c = config()?;
    let nome = PASTAS.iter().find(|(k, _)| *k == id).map(|(_, n)| *n)?;
    if c.arvore || c.permite(&real(&crate::contas::pasta_sistema(id)), true, &[]).is_err() {
        return Some(c.inicio.join(nome));
    }
    None
}

/// Pasta do que chega (downloads, anexos, exportações): na árvore, a Entrada, uma só para tudo (decisão #242); em quem
/// ainda usa as pastas do Mac, a subpasta de sempre em Downloads.
pub fn entrada(antiga: &str) -> PathBuf {
    let d = crate::contas::pasta("downloads");
    let na_arvore = config().map_or(true, |c| d.starts_with(&c.inicio));
    let d = if na_arvore { d } else { d.join(antiga) };
    let _ = std::fs::create_dir_all(&d);
    d
}

/// O organizador da Nova só atua dentro da árvore (decisão #242).
pub fn organizavel(p: &Path) -> Result<(), String> {
    match config() {
        None => Ok(()), // as outras contas já são só a própria pasta
        Some(c) if til().is_some() && p.starts_with(real(&c.inicio)) => Ok(()),
        Some(c) if til().is_some() => Err(format!("O organizador só mexe nas pastas do Excalibur ({}).", nome(&c.inicio))),
        Some(_) => Err("O organizador só mexe nas pastas do Excalibur. Crie a sua árvore em Ajustes › Arquivos.".into()),
    }
}

/// `~` da interface: a pasta Início quando a árvore está em uso.
pub fn til() -> Option<PathBuf> {
    config().filter(|c| c.arvore || c.modo != Modo::Todo).map(|c| c.inicio)
}

/// Onde a busca sem pasta procura: tudo o que está ao alcance, sem repetir uma pasta dentro da outra.
pub fn raizes() -> Vec<PathBuf> {
    let casa = real(&crate::contas::raiz());
    let Some(c) = config() else { return vec![casa] };
    if c.modo == Modo::Todo {
        return vec![casa];
    }
    let mut v = vec![real(&c.inicio)];
    if c.modo == Modo::Escolhidas {
        v.extend(c.pastas.iter().map(|x| real(&x.path)));
    }
    sem_repetir(v)
}
fn sem_repetir(v: Vec<PathBuf>) -> Vec<PathBuf> {
    v.iter().enumerate().filter(|(i, p)| !v.iter().enumerate().any(|(j, q)| j != *i && p.starts_with(q) && (*p != q || j < *i))).map(|(_, p)| p.clone()).collect()
}

/// Muda a regra e avisa a interface (`acesso-mudou`): a Mesa e quem mostra pastas precisam reler e vigiar o lugar certo.
pub(crate) fn mudar(app: &AppHandle, f: impl FnOnce(&mut Config)) -> Result<(), String> {
    trocar(f)?;
    let _ = app.emit_to("ui", "acesso-mudou", ());
    Ok(())
}
fn trocar(f: impl FnOnce(&mut Config)) -> Result<(), String> {
    let mut g = ESTADO.write().map_err(|e| e.to_string())?;
    let e = g.as_mut().ok_or("Esta conta já usa só a própria pasta.")?;
    let mut novo = e.cfg.clone();
    f(&mut novo);
    if novo.arvore || novo.modo != Modo::Todo {
        criar_pastas(&novo.inicio)?;
    }
    gravar(&e.arquivo, &novo)?; // só vale em memória depois de gravado
    e.cfg = novo;
    Ok(())
}

// ---------------------------------------------------------------- comandos

#[derive(Serialize)]
pub struct PastaPub {
    pub path: String,
    pub nome: String,
    pub gravar: bool,
    pub existe: bool,
}
#[derive(Serialize)]
pub struct AcessoPub {
    /// falso nas outras contas: elas sempre usam só a própria pasta
    pub ajustavel: bool,
    pub arvore: bool,
    pub modo: Modo,
    pub inicio: String,
    pub pastas: Vec<PastaPub>,
}

#[tauri::command]
pub fn acesso_estado() -> AcessoPub {
    match config() {
        None => AcessoPub { ajustavel: false, arvore: true, modo: Modo::Excalibur, inicio: crate::contas::raiz().to_string_lossy().into(), pastas: vec![] },
        Some(c) => AcessoPub {
            ajustavel: true,
            arvore: c.arvore,
            modo: c.modo,
            inicio: c.inicio.to_string_lossy().into(),
            pastas: c.pastas.iter().map(|x| PastaPub { path: x.path.to_string_lossy().into(), nome: rotulo(&x.path), gravar: x.gravar, existe: x.path.is_dir() }).collect(),
        },
    }
}

/// Nome de uma pasta do Mac na interface: as padrão em português, as outras como estão no disco.
pub fn rotulo(p: &Path) -> String {
    [("mesa", "Mesa"), ("documentos", "Documentos"), ("downloads", "Downloads"), ("imagens", "Imagens"), ("musicas", "Músicas"), ("videos", "Filmes")]
        .iter()
        .find(|(id, _)| crate::contas::pasta_sistema(id) == p)
        .map(|(_, n)| n.to_string())
        .unwrap_or_else(|| nome(p))
}

/// Ampliar o alcance pede um "sim" numa janela do sistema, aberta pelo Rust: a interface não consegue ampliar sozinha.
async fn confirmar(app: &AppHandle, titulo: &str, texto: String) -> Result<bool, String> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().message(texto).title(titulo).buttons(MessageDialogButtons::OkCancelCustom("Permitir".into(), "Cancelar".into())).show(move |ok| {
        let _ = tx.send(ok);
    });
    rx.await.map_err(|e| e.to_string())
}

/// Troca o modo. Devolve `false` se o usuário não confirmou.
#[tauri::command]
pub async fn acesso_definir(app: AppHandle, modo: Modo) -> Result<bool, String> {
    let atual = config().ok_or("Esta conta já usa só a própria pasta.")?.modo;
    if modo > atual {
        let t = match modo {
            Modo::Todo => "O Excalibur vai poder ler e gravar em toda a sua pasta pessoal, menos nas chaves e nos dados protegidos.",
            _ => "O Excalibur vai poder usar as pastas do Mac que você compartilhou.",
        };
        if !confirmar(&app, "Ampliar o acesso do Excalibur?", t.into()).await? {
            return Ok(false);
        }
    }
    mudar(&app, |c| restringir(c, modo, pastas_de_partida()))?;
    Ok(true)
}

/// De "todo o Mac" para "pastas escolhidas" sem lista ainda: começa com as de partida, para não cortar tudo de uma vez.
fn restringir(c: &mut Config, modo: Modo, partida: Vec<PathBuf>) {
    if c.modo == Modo::Todo && modo == Modo::Escolhidas && c.pastas.is_empty() {
        c.pastas = partida.into_iter().map(|path| Compartilhada { path, gravar: true }).collect();
    }
    c.modo = modo;
}

/// Pasta que pode ser compartilhada: dentro da pasta pessoal, não ela inteira, nem protegida, nem da própria árvore.
fn compartilhavel(p: &Path, casa: &Path, negadas: &[PathBuf], inicio: &Path) -> Result<PathBuf, String> {
    let r = crate::files::scoped_in(&p.to_string_lossy(), casa, negadas)?;
    if r == real(casa) || real(inicio).starts_with(&r) || negadas.iter().any(|n| real(n).starts_with(&r)) {
        return Err("Escolha uma pasta mais específica: esta contém dados protegidos ou a própria pasta do Excalibur.".into());
    }
    if r.starts_with(real(inicio)) {
        return Err("Esta pasta já é do Excalibur.".into());
    }
    if !r.is_dir() {
        return Err("Escolha uma pasta.".into());
    }
    Ok(r)
}

/// Escolhe no painel do sistema uma pasta do Mac para compartilhar. O caminho nunca vem da interface.
#[tauri::command]
pub async fn acesso_compartilhar(app: AppHandle, gravar: bool) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let c = config().ok_or("Esta conta já usa só a própria pasta.")?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().set_title("Compartilhar uma pasta com o Excalibur").pick_folder(move |f| {
        let _ = tx.send(f);
    });
    let Some(f) = rx.await.map_err(|e| e.to_string())? else { return Ok(None) };
    let p = compartilhavel(&f.into_path().map_err(|e| e.to_string())?, &crate::contas::raiz(), &crate::files::denied(), &c.inicio)?;
    let s = p.to_string_lossy().into_owned();
    mudar(&app, |c| juntar(c, p, gravar))?;
    Ok(Some(s))
}
fn juntar(c: &mut Config, p: PathBuf, gravar: bool) {
    c.pastas.retain(|x| real(&x.path) != p);
    c.pastas.push(Compartilhada { path: p, gravar });
}

/// Muda uma pasta já compartilhada para só leitura ou leitura e gravação (esta pede confirmação).
#[tauri::command]
pub async fn acesso_gravacao(app: AppHandle, path: String, gravar: bool) -> Result<bool, String> {
    let alvo = PathBuf::from(&path);
    let c = config().ok_or("Esta conta já usa só a própria pasta.")?;
    let x = c.pastas.iter().find(|x| x.path == alvo).ok_or("Esta pasta não está compartilhada.")?;
    if gravar && !x.gravar && !confirmar(&app, "Permitir gravação?", format!("O Excalibur vai poder criar, mudar e apagar arquivos em “{}”.", rotulo(&alvo))).await? {
        return Ok(false);
    }
    mudar(&app, |c| c.pastas.iter_mut().filter(|x| x.path == alvo).for_each(|x| x.gravar = gravar))?;
    Ok(true)
}

/// Deixa de compartilhar. Os arquivos ficam onde estão.
#[tauri::command]
pub fn acesso_retirar(app: AppHandle, path: String) -> Result<(), String> {
    let alvo = PathBuf::from(path);
    mudar(&app, |c| c.pastas.retain(|x| x.path != alvo))
}

#[derive(Deserialize)]
pub struct Filtro {
    pub name: String,
    pub extensions: Vec<String>,
}

/// Um arquivo escolhido no painel do sistema fica liberado, e só ele.
fn conceder(p: PathBuf) -> Result<String, String> {
    let p = crate::files::scoped_in(&p.to_string_lossy(), &crate::contas::raiz(), &crate::files::denied())?;
    if config().is_some() && permite(&p, true).is_err() {
        trocar(|c| {
            c.arquivos.push(p.clone());
            let sobra = c.arquivos.len().saturating_sub(MAX_ARQUIVOS);
            c.arquivos.drain(..sobra);
        })?;
    }
    Ok(p.to_string_lossy().into_owned())
}

/// "Abrir do Mac…": painel do sistema, libera só o arquivo escolhido.
#[tauri::command]
pub async fn acesso_abrir(app: AppHandle, titulo: Option<String>, filtros: Option<Vec<Filtro>>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let mut d = app.dialog().file().set_title(titulo.unwrap_or_else(|| "Abrir do Mac".into()));
    for f in filtros.unwrap_or_default() {
        d = d.add_filter(&f.name, &f.extensions.iter().map(String::as_str).collect::<Vec<_>>());
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    d.pick_file(move |f| {
        let _ = tx.send(f);
    });
    let Some(f) = rx.await.map_err(|e| e.to_string())? else { return Ok(None) };
    conceder(f.into_path().map_err(|e| e.to_string())?).map(Some)
}

/// "Salvar como": painel do sistema; o destino escolhido fica liberado para gravar.
#[tauri::command]
pub async fn acesso_salvar(app: AppHandle, sugestao: Option<String>, titulo: Option<String>, filtros: Option<Vec<Filtro>>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let mut d = app.dialog().file();
    if let Some(t) = titulo {
        d = d.set_title(t);
    }
    let s = PathBuf::from(sugestao.unwrap_or_default());
    if let Some(n) = s.file_name() {
        d = d.set_file_name(n.to_string_lossy());
    }
    // sem pasta na sugestão, o painel abre em Documentos do Excalibur quando a árvore está em uso
    let dir = s.parent().filter(|p| p.is_absolute() && p.is_dir()).map(Path::to_path_buf).or_else(|| til().map(|_| crate::contas::pasta("documentos")));
    if let Some(p) = dir {
        d = d.set_directory(p);
    }
    // extensões com ponto e vazias vêm de listas da interface; o painel do macOS recusa as duas
    for f in filtros.unwrap_or_default() {
        let ex: Vec<&str> = f.extensions.iter().map(|e| e.trim_start_matches('.')).filter(|e| !e.is_empty() && *e != "*").collect();
        if !ex.is_empty() {
            d = d.add_filter(&f.name, &ex);
        }
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    d.save_file(move |f| {
        let _ = tx.send(f);
    });
    let Some(f) = rx.await.map_err(|e| e.to_string())? else { return Ok(None) };
    conceder(f.into_path().map_err(|e| e.to_string())?).map(Some)
}

/// Só no autoteste: liga a árvore e o modo sem painel nem reinício. `None` volta à instalação antiga.
#[tauri::command]
pub fn selftest_arvore(app: AppHandle, modo: Option<Modo>, pastas: Vec<Compartilhada>) -> Result<String, String> {
    #[cfg(feature = "selftest")]
    {
        mudar(&app, |c| {
            c.arvore = modo.is_some();
            c.modo = modo.unwrap_or(Modo::Todo);
            c.pastas = pastas;
            c.arquivos.clear();
        })?;
        Ok(acesso_estado().inicio)
    }
    #[cfg(not(feature = "selftest"))]
    {
        let _ = (app, modo, pastas);
        Err("Só no autoteste.".into())
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn base(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("exc-arvore-{n}-{}", rand::random::<u32>()));
        std::fs::create_dir_all(&d).unwrap();
        d.canonicalize().unwrap()
    }
    fn cfg(casa: &Path, modo: Modo, pastas: &[(&str, bool)]) -> Config {
        Config { arvore: true, inicio: casa.join("Excalibur/Ana"), modo, pastas: pastas.iter().map(|(p, g)| Compartilhada { path: casa.join(p), gravar: *g }).collect(), arquivos: vec![] }
    }

    #[test]
    fn regra_dos_tres_modos() {
        let h = base("modos");
        let ver = |c: &Config, p: &str, g: bool| c.permite(&h.join(p), g, &[]).is_ok();
        let so = cfg(&h, Modo::Excalibur, &[("Documents", true)]);
        assert!(ver(&so, "Excalibur/Ana/Notas/a.md", true));
        assert!(!ver(&so, "Documents/a.txt", false), "compartilhada não vale no modo só Excalibur");
        assert!(!ver(&so, "Excalibur/Contas/bia/x", false) && !ver(&so, "Excalibur/Anabela/x", false), "prefixo de nome não é a mesma pasta");
        let esc = cfg(&h, Modo::Escolhidas, &[("Documents", false), ("Documents/Livre", true), ("Desktop", true), ("Desktop/Fixo", false)]);
        assert!(ver(&esc, "Documents/a.txt", false) && !ver(&esc, "Documents/a.txt", true));
        assert!(ver(&esc, "Documents/Livre/a.txt", true), "a subpasta mais específica manda");
        assert!(ver(&esc, "Desktop/a", true) && !ver(&esc, "Desktop/Fixo/a", true));
        assert!(!ver(&esc, "Pictures/a.png", false) && !ver(&esc, "", false));
        assert!(esc.permite(&h.join("Documents/a"), true, &[]).unwrap_err().contains("só para leitura"));
        assert!(ver(&cfg(&h, Modo::Todo, &[]), "Pictures/a.png", true));
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn arquivo_solto_libera_so_ele() {
        let h = base("solto");
        let mut c = cfg(&h, Modo::Excalibur, &[]);
        c.arquivos.push(h.join("Pictures/foto.png"));
        assert!(c.permite(&h.join("Pictures/foto.png"), true, &[]).is_ok());
        assert!(c.permite(&h.join("Pictures/outra.png"), false, &[]).is_err());
        assert!(c.permite(&h.join("Pictures"), false, &[]).is_err());
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn pastas_de_antes_da_arvore_continuam_do_excalibur() {
        let h = base("antes");
        let mut c = cfg(&h, Modo::Excalibur, &[]);
        let velhas = [h.join("Documents/ExcaliburVault")];
        assert!(c.permite(&h.join("Documents/ExcaliburVault/a.md"), true, &velhas).is_err(), "com a árvore em uso, não");
        c.arvore = false;
        assert!(c.permite(&h.join("Documents/ExcaliburVault/a.md"), true, &velhas).is_ok());
        assert!(c.permite(&h.join("Documents/outro.md"), false, &velhas).is_err());
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn atalho_numa_compartilhada_nao_escapa() {
        let h = base("atalho");
        for d in ["Documents", "Pictures"] { std::fs::create_dir_all(h.join(d)).unwrap(); }
        std::fs::write(h.join("Pictures/segredo.png"), b"x").unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(h.join("Pictures"), h.join("Documents/saida")).unwrap();
            let c = cfg(&h, Modo::Escolhidas, &[("Documents", true)]);
            let p = crate::files::scoped_in(&h.join("Documents/saida/segredo.png").to_string_lossy(), &h, &[]).unwrap();
            assert!(c.permite(&p, false, &[]).is_err(), "o atalho é resolvido antes da regra");
        }
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn configuracao_nova_antiga_e_estragada() {
        let h = base("cfg");
        let f = h.join("acesso.json");
        let ini = h.join("Excalibur/Ana");
        let antiga = ler(&f, false, ini.clone(), vec![h.join("Desktop")]);
        assert!(!antiga.arvore && antiga.modo == Modo::Todo && antiga.pastas.is_empty(), "quem já usava não perde acesso");
        let nova = ler(&f, true, ini.clone(), vec![h.join("Desktop")]);
        assert!(nova.arvore && nova.modo == Modo::Escolhidas && nova.pastas.len() == 1 && nova.pastas[0].gravar);
        gravar(&f, &nova).unwrap();
        assert_eq!(ler(&f, false, h.join("outro"), vec![]), nova, "o gravado vale mais que o padrão");
        std::fs::write(&f, b"{\"modo\":\"tudo\"").unwrap();
        assert_eq!(ler(&f, false, ini.clone(), vec![]).modo, Modo::Excalibur, "estragado fecha, não abre");
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn estrutura_fixa_e_pasta_compartilhavel() {
        let h = base("fixa");
        for d in ["Excalibur/Ana/Notas/Minhas", "Excalibur/Contas", "Documents/Sub", ".ssh", "Library/App/Dados"] { std::fs::create_dir_all(h.join(d)).unwrap(); }
        let mut c = cfg(&h, Modo::Escolhidas, &[("Documents/Sub", true)]);
        for p in ["Excalibur", "Excalibur/Ana", "Excalibur/Ana/Notas", "Documents", "Documents/Sub"] { assert!(c.fixa(&h.join(p)), "{p}"); }
        for p in ["Excalibur/Ana/Notas/Minhas", "Documents/Sub/x", "Excalibur/Contas"] { assert!(!c.fixa(&h.join(p)), "{p}"); }
        c.arvore = false;
        c.modo = Modo::Todo;
        assert!(!c.fixa(&h.join("Documents")), "instalação antiga: como sempre foi");
        let neg = [h.join(".ssh"), h.join("Library/App/Dados"), h.join("Excalibur/Contas")];
        let ok = |p: &str| compartilhavel(&h.join(p), &h, &neg, &h.join("Excalibur/Ana")).is_ok();
        assert!(ok("Documents") && ok("Documents/Sub"));
        for p in ["", ".ssh", "Library", "Library/App", "Excalibur", "Excalibur/Ana", "Excalibur/Ana/Notas", "Excalibur/Contas", "naoexiste"] { assert!(!ok(p), "{p}"); }
        assert!(compartilhavel(Path::new("/etc"), &h, &neg, &h.join("Excalibur/Ana")).is_err());
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn sair_de_todo_o_mac_comeca_com_as_pastas_de_partida() {
        let h = Path::new("/h");
        let mut c = cfg(h, Modo::Todo, &[]);
        restringir(&mut c, Modo::Escolhidas, vec![h.join("Desktop")]);
        assert!(c.pastas.len() == 1 && c.pastas[0].gravar && c.modo == Modo::Escolhidas);
        c.pastas.clear();
        restringir(&mut c, Modo::Excalibur, vec![h.join("Desktop")]);
        restringir(&mut c, Modo::Escolhidas, vec![h.join("Desktop")]);
        assert!(c.pastas.is_empty(), "lista esvaziada pela pessoa continua vazia");
    }

    #[test]
    fn inicio_usa_o_nome_da_conta() {
        let h = base("conta");
        assert_eq!(nome_da_conta(&h), None, "sem banco");
        let c = rusqlite::Connection::open(h.join("excalibur.db")).unwrap();
        assert_eq!(nome_da_conta(&h), None, "banco sem conta");
        c.execute_batch("CREATE TABLE account(id INTEGER PRIMARY KEY, name TEXT); INSERT INTO account VALUES(1, 'Ana Lima');").unwrap();
        assert_eq!(nome_da_conta(&h).as_deref(), Some("Ana Lima"));
        std::fs::remove_dir_all(h).unwrap();
    }

    #[test]
    fn nomes_e_raizes() {
        let casa = Path::new("/Users/macbook");
        assert_eq!(nome_inicio("Felipe Malorgio", casa), "Felipe");
        assert_eq!(nome_inicio("", casa), "macbook");
        assert_eq!(nome_inicio("../x", casa), "x");
        assert_eq!(nome_inicio("Contas", casa), "Pessoal");
        assert_eq!(nome_inicio("//", Path::new("/")), "Pessoal");
        let v = |x: &[&str]| x.iter().map(PathBuf::from).collect::<Vec<_>>();
        assert_eq!(sem_repetir(v(&["/a/b", "/a", "/c", "/c", "/a/d/e"])), v(&["/a", "/c"]));
    }
}
