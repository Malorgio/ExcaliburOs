//! Explorer de arquivos (restrito à pasta do usuário), Lixeira própria e Dropbox (API oficial, token do usuário).

use crate::state::{now_secs, AppState};
use crate::bainha::comandos as segredos;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::State;
use walkdir::WalkDir;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Raiz dos arquivos da conta ativa: a pasta pessoal na conta principal, `~/Excalibur/Contas/<id>` nas outras.
fn home() -> PathBuf {
    crate::contas::raiz()
}

fn trash_dir() -> PathBuf {
    let d = home().join(".excalibur-trash");
    let _ = std::fs::create_dir_all(&d);
    d
}

/// Pastas fora do alcance do Acervo: dados do Cofre e do Excalibur, chaves e chaveiros do sistema.
pub(crate) fn denied() -> Vec<PathBuf> {
    let casa = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"));
    let mut v = vec![casa.join(".ssh"), casa.join(".gnupg"), casa.join("Library").join("Keychains")];
    v.extend(crate::contas::negadas()); // pastas das outras contas e dados do app
    if let Some(d) = dirs::data_dir() {
        v.push(d.join("Excalibur"));
        v.push(d.join("Bainha"));
    }
    v
}

/// Expande `~`, resolve symlinks e exige que o caminho fique dentro da pasta do usuário e do que ele deixou o Excalibur
/// **ler** (decisão #238). Quem vai gravar, mover ou apagar usa `scoped_gravar`.
pub fn scoped(input: &str) -> Result<PathBuf, String> {
    let p = scoped_in(&com_til(input), &home(), &denied())?;
    crate::arvore::permite(&p, false)?;
    Ok(p)
}

/// Como `scoped`, exigindo permissão de gravação na pasta.
pub fn scoped_gravar(input: &str) -> Result<PathBuf, String> {
    let p = scoped_in(&com_til(input), &home(), &denied())?;
    crate::arvore::permite(&p, true)?;
    Ok(p)
}

/// Só para as ferramentas do Merlim que limpam a Biblioteca do sistema: as barreiras de sempre, sem a lista de pastas.
pub fn scoped_sistema(input: &str) -> Result<PathBuf, String> {
    crate::arvore::sistema_liberado()?;
    scoped_in(input, &home(), &denied())
}

/// Com a árvore em uso, `~` é a pasta Início do Excalibur.
fn com_til(input: &str) -> String {
    match (input.strip_prefix('~').filter(|r| r.is_empty() || r.starts_with('/')), crate::arvore::til()) {
        (Some(resto), Some(inicio)) => format!("{}{resto}", inicio.to_string_lossy()),
        _ => input.to_string(),
    }
}

pub(crate) fn scoped_in(input: &str, home: &Path, denied: &[PathBuf]) -> Result<PathBuf, String> {
    let raw = if let Some(rest) = input.strip_prefix("~/") { home.join(rest) } else if input == "~" { home.to_path_buf() } else { PathBuf::from(input) };
    if !raw.is_absolute() {
        return Err("Caminho deve ser absoluto.".into());
    }
    let resolved = match raw.canonicalize() {
        Ok(p) => p,
        Err(_) => {
            // arquivo ainda inexistente: resolve o pai
            let parent = raw.parent().ok_or("Caminho inválido")?.canonicalize().map_err(|_| "Pasta inexistente".to_string())?;
            parent.join(raw.file_name().ok_or("Nome inválido")?)
        }
    };
    let h = home.canonicalize().unwrap_or_else(|_| home.to_path_buf());
    if !resolved.starts_with(&h) {
        return Err("Acesso negado: fora da sua pasta pessoal.".into());
    }
    if denied.iter().any(|d| resolved.starts_with(d.canonicalize().unwrap_or_else(|_| d.clone()))) {
        return Err("Acesso negado: pasta protegida.".into());
    }
    Ok(resolved)
}

pub(crate) fn valid_name(name: &str) -> Result<&str, String> {
    let n = name.trim();
    if n.is_empty() || n == "." || n == ".." || n.contains('/') || n.contains('\\') || n.contains('\0') {
        return Err("Nome inválido.".into());
    }
    Ok(n)
}

/// Como `scoped`, mas um atalho (symlink) continua sendo o atalho: apagar, mover ou renomear não pode atingir o arquivo
/// para onde ele aponta (decisão #220).
fn scoped_item(input: &str) -> Result<PathBuf, String> {
    let p = scoped_item_in(input, &home(), &denied())?;
    crate::arvore::permite(&p, true)?;
    crate::arvore::livre(&p)?;
    Ok(p)
}

fn scoped_item_in(input: &str, home: &Path, denied: &[PathBuf]) -> Result<PathBuf, String> {
    let raw = Path::new(input);
    if raw.is_absolute() && raw.is_symlink() {
        let pai = scoped_in(&raw.parent().ok_or("Caminho inválido")?.to_string_lossy(), home, denied)?;
        return Ok(pai.join(raw.file_name().ok_or("Nome inválido")?));
    }
    scoped_in(input, home, denied)
}

#[derive(Serialize)]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: u64,
    pub kind: String,
}

fn kind_of(p: &Path, is_dir: bool) -> String {
    if is_dir {
        return "pasta".into();
    }
    match p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("md" | "markdown") => "markdown",
        Some("txt" | "log" | "json" | "toml" | "yaml" | "yml" | "csv") => "texto",
        Some("html" | "htm") => "html",
        Some("pdf") => "pdf",
        Some("png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp") => "imagem",
        Some("torrent") => "torrent",
        _ => "arquivo",
    }
    .into()
}

fn entry_of(p: &Path) -> Option<Entry> {
    let md = std::fs::symlink_metadata(p).ok()?;
    let is_dir = md.is_dir();
    Some(Entry {
        name: p.file_name()?.to_string_lossy().into(),
        path: p.to_string_lossy().into(),
        is_dir,
        size: if is_dir { 0 } else { md.len() },
        modified: md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0),
        kind: kind_of(p, is_dir),
    })
}

#[derive(Serialize)]
pub struct Place {
    /// pasta do Mac compartilhada só para leitura
    pub leitura: bool,
    pub name: String,
    pub path: String,
    /// qual pasta é (inicio, mesa, documentos, downloads, imagens, musicas, videos, notas): a interface escolhe o ícone
    pub id: String,
    /// pastas padrão que ainda não existem aparecem mesmo assim; o Acervo cria a pasta no primeiro clique
    pub exists: bool,
}

/// Pastas padrão do sistema, na ordem do Finder e do Explorador de Arquivos, com os nomes que o macOS e o Windows
/// mostram em português. `achada` é o que o sistema informa (XDG no Linux, pasta conhecida no Windows); sem ela, o
/// nome em inglês dentro da pasta pessoal, que é o padrão dos três sistemas.
pub fn pastas_padrao(casa: &Path, mac: bool, achada: impl Fn(&str) -> Option<PathBuf>) -> Vec<(&'static str, &'static str, PathBuf)> {
    [
        ("mesa", "Mesa", "Desktop"),
        ("documentos", "Documentos", "Documents"),
        ("downloads", "Downloads", "Downloads"),
        ("imagens", "Imagens", "Pictures"),
        ("musicas", "Músicas", "Music"),
        ("videos", if mac { "Filmes" } else { "Vídeos" }, if mac { "Movies" } else { "Videos" }),
    ]
    .into_iter()
    .map(|(id, nome, en)| (id, nome, achada(id).unwrap_or_else(|| casa.join(en))))
    .collect()
}
/// Libera UM arquivo (ou, com `pasta`, os arquivos diretos de uma pasta, sem subpastas) no protocolo asset, depois de
/// passar por `scoped`. O tauri.conf.json só libera o cache do Excalibur: nada da home é servido sem este pedido
/// (decisão #61). Devolve o caminho resolvido, que é o que a interface converte com `convertFileSrc`.
#[tauri::command]
pub fn asset_liberar(app: tauri::AppHandle, path: String, pasta: Option<bool>) -> Result<String, String> {
    use tauri::Manager;
    let p = scoped(&path)?;
    let escopo = app.asset_protocol_scope();
    if pasta.unwrap_or(false) {
        let d = if p.is_dir() { p.clone() } else { p.parent().map(Path::to_path_buf).ok_or("Pasta inválida.")? };
        escopo.allow_directory(&d, false).map_err(|e| e.to_string())?;
    } else {
        if !p.is_file() {
            return Err("Arquivo não encontrado.".into());
        }
        escopo.allow_file(&p).map_err(|e| e.to_string())?;
    }
    Ok(p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn fs_places() -> Vec<Place> {
    let casa = home();
    let lugar = |id: &str, name: &str, p: PathBuf| Place { leitura: false, name: name.into(), exists: p.is_dir(), path: p.to_string_lossy().into(), id: id.into() };
    // pastas da conta ativa (as do sistema na principal; as de ~/Excalibur/Contas/<id> nas outras)
    let sistema = |id: &str| Some(crate::contas::pasta(id));
    let acesso = crate::arvore::config().filter(|c| c.arvore || c.modo != crate::arvore::Modo::Todo);
    if let Some(c) = acesso {
        let mut v = vec![lugar("inicio", "Início", c.inicio.clone())];
        v.extend(crate::arvore::PASTAS.iter().map(|(id, n)| lugar(id, n, crate::contas::pasta(id))));
        match c.modo {
            crate::arvore::Modo::Todo => v.push(lugar("mac", "Pasta pessoal do Mac", casa)),
            crate::arvore::Modo::Escolhidas => v.extend(c.pastas.iter().map(|x| Place { leitura: !x.gravar, ..lugar("mac", &format!("{} do Mac", crate::arvore::rotulo(&x.path)), x.path.clone()) })),
            crate::arvore::Modo::Excalibur => {}
        }
        return v;
    }
    let mut v = vec![lugar("inicio", "Início", casa.clone())];
    // uma pasta do sistema fora da pasta pessoal (XDG apontando para outro disco) não entra: o Acervo não a abriria
    v.extend(pastas_padrao(&casa, cfg!(target_os = "macos"), |id| sistema(id).filter(|p| p.starts_with(&casa))).into_iter().map(|(id, n, p)| lugar(id, n, p)));
    v.push(lugar("notas", "Notas", crate::notes::vault_dir()));
    v
}

#[tauri::command]
pub fn fs_list(path: String, show_hidden: Option<bool>) -> Result<Vec<Entry>, String> {
    let dir = scoped(&path)?;
    let hidden = show_hidden.unwrap_or(false);
    let mut v: Vec<Entry> = std::fs::read_dir(&dir)
        .map_err(es)?
        .filter_map(Result::ok)
        .filter(|e| hidden || !e.file_name().to_string_lossy().starts_with('.'))
        .filter_map(|e| entry_of(&e.path()))
        .collect();
    v.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(v)
}

/// Os itens de uma lista de caminhos, na mesma ordem: `None` para o que sumiu ou está fora da pasta pessoal. Serve ao
/// histórico de arquivos (decisão #226), que só guarda caminhos.
#[tauri::command]
pub fn fs_itens(paths: Vec<String>) -> Vec<Option<Entry>> {
    paths.iter().take(100).map(|p| scoped(p).ok().and_then(|r| entry_of(&r)).map(|e| Entry { path: p.clone(), ..e })).collect()
}

#[tauri::command]
pub fn fs_search(root: String, query: String, limit: Option<usize>) -> Result<Vec<Entry>, String> {
    // "~" é "em tudo o que está ao alcance": a árvore e as pastas do Mac compartilhadas
    let raizes = if root == "~" { crate::arvore::raizes() } else { vec![scoped(&root)?] };
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(vec![]);
    }
    let max = limit.unwrap_or(100).min(300);
    let negadas = denied();
    Ok(raizes
        .iter()
        .flat_map(|r| WalkDir::new(r).max_depth(6).into_iter().filter_entry(|e| e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.')))
        .filter_map(Result::ok)
        .filter(|e| e.file_name().to_string_lossy().to_lowercase().contains(&q))
        .filter(|e| !negadas.iter().any(|d| e.path().starts_with(d)))
        .filter_map(|e| entry_of(e.path()))
        .take(max)
        .collect())
}

#[tauri::command]
pub fn fs_mkdir(parent: String, name: String) -> Result<String, String> {
    let p = scoped_gravar(&parent)?.join(valid_name(&name)?);
    std::fs::create_dir(&p).map_err(|e| if e.kind() == std::io::ErrorKind::AlreadyExists { "Já existe um item com esse nome.".into() } else { es(e) })?;
    Ok(p.to_string_lossy().into())
}

#[tauri::command]
pub fn fs_rename(path: String, new_name: String) -> Result<String, String> {
    let from = scoped_item(&path)?;
    let to = from.parent().ok_or("Sem pasta pai")?.join(valid_name(&new_name)?);
    scoped_gravar(&to.to_string_lossy())?;
    // trocar só maiúsculas: no disco do Mac "Fotos" e "fotos" são o mesmo item, e ele não pode barrar a si mesmo
    if to.exists() && to.canonicalize().ok() != from.canonicalize().ok() {
        return Err("Já existe um item com esse nome.".into());
    }
    std::fs::rename(&from, &to).map_err(es)?;
    Ok(to.to_string_lossy().into())
}

fn copy_recursive(from: &Path, to: &Path) -> std::io::Result<()> {
    if from.is_dir() {
        std::fs::create_dir_all(to)?;
        for e in std::fs::read_dir(from)? {
            let e = e?;
            copy_recursive(&e.path(), &to.join(e.file_name()))?;
        }
        Ok(())
    } else {
        std::fs::copy(from, to).map(|_| ())
    }
}

pub(crate) fn unique_target(dir: &Path, name: &std::ffi::OsStr) -> PathBuf {
    let mut t = dir.join(name);
    let mut n = 1;
    while t.exists() {
        let s = Path::new(name);
        let stem = s.file_stem().map(|x| x.to_string_lossy().to_string()).unwrap_or_default();
        let ext = s.extension().map(|x| format!(".{}", x.to_string_lossy())).unwrap_or_default();
        t = dir.join(format!("{stem} cópia {n}{ext}"));
        n += 1;
    }
    t
}

#[tauri::command(async)]
pub fn fs_copy(path: String, to_dir: String) -> Result<String, String> {
    let from = scoped(&path)?;
    let dir = scoped_gravar(&to_dir)?;
    if from.is_dir() && dir.starts_with(&from) {
        return Err("Não é possível copiar uma pasta para dentro dela mesma.".into());
    }
    let target = unique_target(&dir, from.file_name().ok_or("Nome inválido")?);
    copy_recursive(&from, &target).map_err(es)?;
    Ok(target.to_string_lossy().into())
}

#[tauri::command(async)]
pub fn fs_move(path: String, to_dir: String) -> Result<String, String> {
    let from = scoped_item(&path)?;
    let dir = scoped_gravar(&to_dir)?;
    if from.is_dir() && dir.starts_with(&from) {
        return Err("Não é possível mover uma pasta para dentro dela mesma.".into());
    }
    if from.parent() == Some(dir.as_path()) {
        return Ok(from.to_string_lossy().into()); // já está lá: mover não pode virar "cópia 1"
    }
    let target = unique_target(&dir, from.file_name().ok_or("Nome inválido")?);
    if std::fs::rename(&from, &target).is_err() {
        copy_recursive(&from, &target).map_err(es)?;
        if from.is_dir() { std::fs::remove_dir_all(&from) } else { std::fs::remove_file(&from) }.map_err(es)?;
    }
    Ok(target.to_string_lossy().into())
}

#[tauri::command]
pub fn fs_read_text(path: String, max_bytes: Option<u64>) -> Result<String, String> {
    use std::io::Read;
    let p = scoped(&path)?;
    let cap = max_bytes.unwrap_or(5 * 1024 * 1024).min(20 * 1024 * 1024);
    let mut buf = Vec::new();
    std::fs::File::open(&p).map_err(es)?.take(cap).read_to_end(&mut buf).map_err(es)?;
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

#[tauri::command]
pub fn fs_write_text(path: String, content: String) -> Result<(), String> {
    let p = scoped_gravar(&path)?;
    if content.len() > 20 * 1024 * 1024 {
        return Err("Arquivo grande demais para o editor.".into());
    }
    let tmp = p.with_extension("excalibur-tmp");
    std::fs::write(&tmp, content).map_err(es)?;
    std::fs::rename(tmp, p).map_err(es)
}

// ------------------------------------------------------------------ Lixeira

#[derive(Serialize, Deserialize)]
struct Meta {
    original: String,
    deleted_at: u64,
}

#[derive(Serialize)]
pub struct TrashItem {
    pub id: String,
    pub name: String,
    pub original: String,
    pub deleted_at: u64,
    pub is_dir: bool,
}

/// Envia um caminho já validado por `scoped` para a Lixeira do Excalibur (usado pelas Notas).
pub fn trash_scoped(p: &Path) -> Result<(), String> {
    move_to_trash(p, &trash_dir(), &home(), None).map(|_| ())
}

/// Lixeira da conta ativa (usada ao remover outra conta: as pastas dela vêm para a Lixeira da principal).
pub fn lixeira() -> PathBuf {
    trash_dir()
}

/// Move um caminho que NÃO passa por `scoped` (dados de uma conta removida) para a Lixeira, com nome legível.
pub fn para_lixeira(p: &Path, lixo: &Path, nome: &str) -> Result<(), String> {
    move_to_trash(p, lixo, &home(), Some(nome)).map(|_| ())
}

/// Devolve o id na Lixeira, para desfazer com `trash_restore`.
#[tauri::command(async)]
pub fn fs_trash(path: String) -> Result<String, String> {
    move_to_trash(&scoped_item(&path)?, &trash_dir(), &home(), None)
}

/// Move `from` para `tdir` com um id único e grava o `.meta.json` para restaurar. Devolve o id.
fn move_to_trash(from: &Path, tdir: &Path, home: &Path, nome: Option<&str>) -> Result<String, String> {
    if from == home.canonicalize().unwrap_or_else(|_| home.to_path_buf()) {
        return Err("A pasta pessoal não pode ser enviada à lixeira.".into());
    }
    let t = tdir.canonicalize().unwrap_or_else(|_| tdir.to_path_buf());
    if t.starts_with(from) || from.starts_with(&t) {
        return Err("A própria Lixeira não pode ser enviada à lixeira.".into());
    }
    let ts = now_secs();
    let name = match nome {
        Some(n) => n.replace(['/', '\\'], "-"),
        None => from.file_name().ok_or("Nome inválido")?.to_string_lossy().to_string(),
    };
    // id = "<ts>[_n]-<nome>": o sufixo evita sobrescrever um item de mesmo nome apagado no mesmo segundo.
    let mut id = format!("{ts}-{name}");
    let mut n = 1;
    while tdir.join(&id).exists() || tdir.join(format!("{id}.meta.json")).exists() {
        id = format!("{ts}_{n}-{name}");
        n += 1;
    }
    let dest = tdir.join(&id);
    if std::fs::rename(from, &dest).is_err() {
        copy_recursive(from, &dest).map_err(es)?;
        if from.is_dir() { std::fs::remove_dir_all(from) } else { std::fs::remove_file(from) }.map_err(es)?;
    }
    let meta = Meta { original: from.to_string_lossy().into(), deleted_at: ts };
    std::fs::write(tdir.join(format!("{id}.meta.json")), serde_json::to_vec(&meta).map_err(es)?).map_err(es)?;
    Ok(id)
}

#[tauri::command]
pub fn trash_list() -> Vec<TrashItem> {
    let mut v: Vec<TrashItem> = std::fs::read_dir(trash_dir())
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|e| !e.file_name().to_string_lossy().ends_with(".meta.json"))
        .filter_map(|e| {
            let id = e.file_name().to_string_lossy().to_string();
            let meta: Meta = serde_json::from_slice(&std::fs::read(trash_dir().join(format!("{id}.meta.json"))).ok()?).ok()?;
            Some(TrashItem { name: id.split_once('-').map(|x| x.1.to_string()).unwrap_or(id.clone()), id, original: meta.original, deleted_at: meta.deleted_at, is_dir: e.path().is_dir() })
        })
        .collect();
    v.sort_by_key(|t| std::cmp::Reverse(t.deleted_at));
    v
}

fn trash_item(id: &str) -> Result<PathBuf, String> {
    valid_name(id)?;
    let p = trash_dir().join(id);
    if p.exists() { Ok(p) } else { Err("Item não está na lixeira.".into()) }
}

#[tauri::command]
pub fn trash_restore(id: String) -> Result<String, String> {
    restore_from(&id, &trash_dir(), scoped_gravar)
}

/// Devolve o item `id` de `tdir` ao local original (validado por `check`), com nome único se ocupado.
fn restore_from(id: &str, tdir: &Path, check: impl Fn(&str) -> Result<PathBuf, String>) -> Result<String, String> {
    valid_name(id)?;
    let src = tdir.join(id);
    if !src.exists() {
        return Err("Item não está na lixeira.".into());
    }
    let meta: Meta = serde_json::from_slice(&std::fs::read(tdir.join(format!("{id}.meta.json"))).map_err(es)?).map_err(es)?;
    let orig = PathBuf::from(&meta.original);
    let dir = orig.parent().ok_or("Origem inválida")?;
    check(&dir.to_string_lossy())?;
    std::fs::create_dir_all(dir).map_err(es)?;
    let target = unique_target(dir, orig.file_name().ok_or("Origem inválida")?);
    std::fs::rename(&src, &target).map_err(es)?;
    let _ = std::fs::remove_file(tdir.join(format!("{id}.meta.json")));
    Ok(target.to_string_lossy().into())
}

#[tauri::command]
pub fn trash_delete(id: String) -> Result<(), String> {
    let p = trash_item(&id)?;
    if p.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) }.map_err(es)?;
    let _ = std::fs::remove_file(trash_dir().join(format!("{id}.meta.json")));
    Ok(())
}

#[tauri::command]
pub fn trash_empty() -> Result<(), String> {
    for it in trash_list() {
        trash_delete(it.id)?;
    }
    Ok(())
}

// ------------------------------------------------------------------ Dropbox (token pessoal guardado no Cofre)

const DBX_SECRET: &str = "dropbox_token";

fn dbx_token(state: &AppState) -> Result<String, String> {
    segredos::segredo(state, DBX_SECRET)?.ok_or_else(|| "Dropbox não conectado (salve um token em Configurações → Contas, com a Cofre desbloqueado).".to_string())
}

#[tauri::command]
pub fn dropbox_connect(state: State<'_, AppState>, token: String) -> Result<(), String> {
    segredos::definir_segredo(&state, DBX_SECRET, token.trim())
}

#[tauri::command]
pub fn dropbox_disconnect(state: State<'_, AppState>) -> Result<(), String> {
    segredos::definir_segredo(&state, DBX_SECRET, "")
}

#[tauri::command]
pub fn dropbox_connected(state: State<'_, AppState>) -> bool {
    segredos::segredo(&state, DBX_SECRET).ok().flatten().map(|t| !t.is_empty()).unwrap_or(false)
}

#[derive(Serialize)]
pub struct DbxEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: String,
}

fn parse_entries(v: &Value) -> Vec<DbxEntry> {
    v.as_array()
        .map(|a| {
            a.iter()
                .map(|e| {
                    let m = if e.get("metadata").is_some() { &e["metadata"]["metadata"] } else { e };
                    let m = if m.is_null() { e } else { m };
                    DbxEntry {
                        name: m["name"].as_str().unwrap_or("").into(),
                        path: m["path_display"].as_str().unwrap_or("").into(),
                        is_dir: m[".tag"].as_str() == Some("folder"),
                        size: m["size"].as_u64().unwrap_or(0),
                        modified: m["server_modified"].as_str().unwrap_or("").into(),
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}

async fn dbx_rpc(state: &AppState, endpoint: &str, body: Value) -> Result<Value, String> {
    let tok = dbx_token(state)?;
    let r = reqwest::Client::new().post(format!("https://api.dropboxapi.com/2/{endpoint}")).bearer_auth(tok).json(&body).send().await.map_err(es)?;
    if !r.status().is_success() {
        return Err(format!("Dropbox HTTP {}: {}", r.status(), r.text().await.unwrap_or_default().chars().take(200).collect::<String>()));
    }
    r.json().await.map_err(es)
}

#[tauri::command]
pub async fn dropbox_list(state: State<'_, AppState>, path: String) -> Result<Vec<DbxEntry>, String> {
    let p = if path == "/" { String::new() } else { path };
    let v = dbx_rpc(&state, "files/list_folder", json!({"path": p, "limit": 500})).await?;
    let mut e = parse_entries(&v["entries"]);
    e.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(e)
}

#[tauri::command]
pub async fn dropbox_search(state: State<'_, AppState>, query: String) -> Result<Vec<DbxEntry>, String> {
    let v = dbx_rpc(&state, "files/search_v2", json!({"query": query, "options": {"max_results": 50}})).await?;
    Ok(parse_entries(&v["matches"]))
}

/// Baixa sob demanda para o cache local e devolve o caminho local.
#[tauri::command]
pub async fn dropbox_download(state: State<'_, AppState>, path: String) -> Result<String, String> {
    let tok = dbx_token(&state)?;
    let r = reqwest::Client::new()
        .post("https://content.dropboxapi.com/2/files/download")
        .bearer_auth(tok)
        .header("Dropbox-API-Arg", json!({"path": path}).to_string())
        .send()
        .await
        .map_err(es)?;
    if !r.status().is_success() {
        return Err(format!("Dropbox HTTP {}", r.status()));
    }
    let name = Path::new(&path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "arquivo".into());
    let dir = crate::arvore::entrada("Excalibur-Dropbox");
    let target = unique_target(&dir, std::ffi::OsStr::new(&name));
    std::fs::write(&target, r.bytes().await.map_err(es)?).map_err(es)?;
    Ok(target.to_string_lossy().into())
}

#[tauri::command]
pub async fn dropbox_upload(state: State<'_, AppState>, local: String, remote_dir: String) -> Result<(), String> {
    let tok = dbx_token(&state)?;
    let src = scoped(&local)?;
    let name = src.file_name().ok_or("Nome inválido")?.to_string_lossy().to_string();
    let bytes = std::fs::read(&src).map_err(es)?;
    if bytes.len() > 140 * 1024 * 1024 {
        return Err("Upload simples do Dropbox é limitado a 150 MB.".into());
    }
    let dest = format!("{}/{}", remote_dir.trim_end_matches('/'), name);
    let r = reqwest::Client::new()
        .post("https://content.dropboxapi.com/2/files/upload")
        .bearer_auth(tok)
        .header("Dropbox-API-Arg", json!({"path": dest, "mode": "add", "autorename": true}).to_string())
        .header("Content-Type", "application/octet-stream")
        .body(bytes)
        .send()
        .await
        .map_err(es)?;
    if r.status().is_success() { Ok(()) } else { Err(format!("Dropbox HTTP {}", r.status())) }
}

#[cfg(test)]
mod tests {
    #[test]
    fn pastas_padrao_com_nomes_do_sistema() {
        let casa = Path::new("/Users/ana");
        let mac = pastas_padrao(casa, true, |_| None);
        let nomes: Vec<_> = mac.iter().map(|x| x.1).collect();
        assert_eq!(nomes, ["Mesa", "Documentos", "Downloads", "Imagens", "Músicas", "Filmes"]);
        assert_eq!(mac[5].2, casa.join("Movies"));
        let outro = pastas_padrao(casa, false, |id| (id == "imagens").then(|| casa.join("Fotos")));
        assert_eq!((outro[5].1, outro[5].2.clone()), ("Vídeos", casa.join("Videos")));
        assert_eq!(outro[3].2, casa.join("Fotos"));
    }

    use super::*;

    /// Pasta temporária canônica (no macOS /var -> /private/var).
    fn sandbox(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("exc-files-{tag}-{}-{}", std::process::id(), now_secs()));
        std::fs::create_dir_all(&d).unwrap();
        d.canonicalize().unwrap()
    }

    #[test]
    fn scoped_blocks_escapes_and_protected_dirs() {
        let root = sandbox("scoped");
        let home = root.join("home");
        let outside = root.join("fora");
        for d in [home.join("docs"), home.join(".ssh"), outside.clone()] {
            std::fs::create_dir_all(&d).unwrap();
        }
        std::fs::write(home.join(".ssh/id"), "k").unwrap();
        std::fs::write(outside.join("segredo"), "s").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, home.join("atalho")).unwrap();
        let denied = vec![home.join(".ssh")];
        let s = |p: &str| scoped_in(p, &home, &denied);

        assert!(s("docs/a.txt").is_err(), "relativo");
        assert!(s(&outside.join("segredo").to_string_lossy()).is_err(), "fora da home");
        assert!(s(&format!("{}/docs/../../fora/segredo", home.display())).is_err(), "escape com ..");
        #[cfg(unix)]
        assert!(s(&home.join("atalho/segredo").to_string_lossy()).is_err(), "symlink para fora");
        assert!(s(&home.join(".ssh/id").to_string_lossy()).is_err(), "pasta protegida");
        assert!(s(&home.join(".ssh/novo").to_string_lossy()).is_err(), "arquivo novo em pasta protegida");
        assert!(s(&home.join(".SSH/id").to_string_lossy()).is_err(), "variação de maiúsculas");
        assert_eq!(s(&home.join("docs/novo.md").to_string_lossy()).unwrap(), home.join("docs/novo.md"));
    }

    #[test]
    fn trash_keeps_same_name_items_and_restores() {
        let root = sandbox("trash");
        let home = root.join("home");
        let tdir = home.join(".excalibur-trash");
        std::fs::create_dir_all(home.join("docs")).unwrap();
        std::fs::create_dir_all(&tdir).unwrap();
        let f = home.join("docs/nota.md");
        std::fs::write(&f, "primeira").unwrap();
        let id1 = move_to_trash(&f, &tdir, &home, None).unwrap();
        std::fs::write(&f, "segunda").unwrap();
        let id2 = move_to_trash(&f, &tdir, &home, None).unwrap();
        assert_ne!(id1, id2, "mesmo nome no mesmo segundo não pode colidir");
        assert!(!f.exists());

        let check = |p: &str| scoped_in(p, &home, &[]);
        let r1 = restore_from(&id1, &tdir, check).unwrap();
        assert_eq!(std::fs::read_to_string(&r1).unwrap(), "primeira");
        let r2 = restore_from(&id2, &tdir, check).unwrap();
        assert_ne!(r1, r2, "local ocupado recebe nome único");
        assert_eq!(std::fs::read_to_string(&r2).unwrap(), "segunda");
        assert!(std::fs::read_dir(&tdir).unwrap().next().is_none(), "lixeira vazia após restaurar");
    }

    #[cfg(unix)]
    #[test]
    fn atalho_apagado_nao_leva_o_original() {
        let root = sandbox("atalho");
        let home = root.join("home");
        let tdir = home.join(".excalibur-trash");
        std::fs::create_dir_all(home.join("docs")).unwrap();
        std::fs::create_dir_all(&tdir).unwrap();
        std::fs::write(home.join("docs/real.txt"), "fica").unwrap();
        let link = home.join("atalho.txt");
        std::os::unix::fs::symlink(home.join("docs/real.txt"), &link).unwrap();
        let p = scoped_item_in(&link.to_string_lossy(), &home, &[]).unwrap();
        assert_eq!(p, link);
        move_to_trash(&p, &tdir, &home, None).unwrap();
        assert!(!link.is_symlink(), "o atalho saiu");
        assert_eq!(std::fs::read_to_string(home.join("docs/real.txt")).unwrap(), "fica");
        assert!(scoped_item_in("/etc/hosts", &home, &[]).is_err());
    }

    #[test]
    fn trash_refuses_home_and_itself() {
        let root = sandbox("self");
        let home = root.join("home");
        let tdir = home.join(".excalibur-trash");
        std::fs::create_dir_all(&tdir).unwrap();
        assert!(move_to_trash(&home, &tdir, &home, None).is_err());
        assert!(move_to_trash(&tdir, &tdir, &home, None).is_err());
        assert!(restore_from("../fora", &tdir, |p| scoped_in(p, &home, &[])).is_err());
    }
}
