//! Repositórios (estilo GitHub Desktop) com GitHub, GitLab, Bitbucket e Codeberg.
//!
//! Motor: o `git` do sistema (Ferramentas de Linha de Comando do Xcode), não libgit2 — mesmo comportamento que o
//! usuário já conhece, sem compilar uma biblioteca C a mais. Proteções em toda chamada:
//! - hooks desligados (`core.hooksPath=/dev/null`): nada vindo de um repositório roda sozinho;
//! - sem prompt de senha (`GIT_TERMINAL_PROMPT=0`), sem helper de credencial, sem `ext::`/`file::` em clones;
//! - token **só no Cofre**; vai para o git como cabeçalho HTTP por variável de ambiente (`GIT_CONFIG_*`), nunca
//!   na URL do remoto, no `.git/config`, nos argumentos ou em logs;
//! - caminhos passam por `files::scoped()`; push forçado não existe aqui.

use crate::db::with;
use crate::state::{now_secs, AppState};
use crate::bainha::comandos as segredos;
use base64::Engine;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{AppHandle, State};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS rp_repos(path TEXT PRIMARY KEY, name TEXT NOT NULL, added INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rp_accounts(provider TEXT PRIMARY KEY, user TEXT NOT NULL, ts INTEGER NOT NULL);
";

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

// ---------------------------------------------------------------- serviços

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Provider {
    pub id: &'static str,
    pub name: &'static str,
    pub host: &'static str,
    pub api: &'static str,
    /// usuário do Basic auth quando o segredo é só o token ("" = o segredo já é "usuário:senha")
    pub basic_user: &'static str,
    pub token_url: &'static str,
}

pub const PROVIDERS: &[Provider] = &[
    Provider { id: "github", name: "GitHub", host: "github.com", api: "https://api.github.com", basic_user: "x-access-token", token_url: "https://github.com/settings/tokens?type=beta" },
    Provider { id: "gitlab", name: "GitLab", host: "gitlab.com", api: "https://gitlab.com/api/v4", basic_user: "oauth2", token_url: "https://gitlab.com/-/user_settings/personal_access_tokens" },
    Provider { id: "bitbucket", name: "Bitbucket", host: "bitbucket.org", api: "https://api.bitbucket.org/2.0", basic_user: "", token_url: "https://bitbucket.org/account/settings/app-passwords/" },
    Provider { id: "codeberg", name: "Codeberg", host: "codeberg.org", api: "https://codeberg.org/api/v1", basic_user: "", token_url: "https://codeberg.org/user/settings/applications" },
];

pub fn provider_by_id(id: &str) -> Result<&'static Provider, String> {
    PROVIDERS.iter().find(|p| p.id == id).ok_or_else(|| "Serviço desconhecido.".into())
}

fn provider_for_host(host: &str) -> Option<&'static Provider> {
    PROVIDERS.iter().find(|p| p.host.eq_ignore_ascii_case(host))
}

fn secret_name(p: &Provider) -> String {
    format!("git_token_{}", p.id)
}

/// Cabeçalho `Authorization` para o git (Basic). Bitbucket/Codeberg guardam "usuário:senha-de-app".
pub fn auth_header(p: &Provider, secret: &str) -> String {
    let pair = if p.basic_user.is_empty() { secret.to_string() } else { format!("{}:{}", p.basic_user, secret) };
    format!("Authorization: Basic {}", base64::engine::general_purpose::STANDARD.encode(pair))
}

/// URL de clone aceita: https em qualquer host público, sem usuário/senha embutidos.
pub fn clean_remote(url: &str) -> Result<reqwest::Url, String> {
    let u = reqwest::Url::parse(url.trim()).map_err(|_| "Endereço inválido. Use o link https do repositório.".to_string())?;
    if u.scheme() != "https" {
        return Err("Só são aceitos endereços https (ssh e file não).".into());
    }
    if !u.username().is_empty() || u.password().is_some() {
        return Err("Tire usuário e senha do endereço: o token fica no Cofre.".into());
    }
    if u.host_str().map_or(true, str::is_empty) {
        return Err("Endereço sem servidor.".into());
    }
    Ok(u)
}

/// Nome da pasta a partir do endereço (".../meu-app.git" → "meu-app").
pub fn repo_dir_name(u: &reqwest::Url) -> Result<String, String> {
    let last = u.path_segments().and_then(|mut s| s.rfind(|x| !x.is_empty())).unwrap_or_default();
    let n = last.trim_end_matches(".git");
    if n.is_empty() || n.starts_with('.') || !n.chars().all(|c| c.is_alphanumeric() || "-_.".contains(c)) {
        return Err("Não deu para tirar o nome do repositório do endereço.".into());
    }
    Ok(n.to_string())
}

pub fn valid_branch(n: &str) -> bool {
    !n.is_empty()
        && n.len() <= 120
        && !n.starts_with(['-', '.', '/'])
        && !n.ends_with(['.', '/'])
        && !n.ends_with(".lock")
        && !n.contains("..")
        && !n.contains("//")
        && !n.contains("@{")
        && n.chars().all(|c| c.is_alphanumeric() || "-_./".contains(c))
}

// ---------------------------------------------------------------- execução do git

struct Auth {
    host: String,
    header: String,
}

async fn git_raw(dir: Option<&Path>, args: &[&str], auth: Option<&Auth>, timeout: u64) -> Result<std::process::Output, String> {
    let mut c = tokio::process::Command::new("git");
    c.args(["-c", "core.hooksPath=/dev/null", "-c", "credential.helper=", "-c", "core.fsmonitor=false", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "core.quotepath=off"]);
    c.args(args);
    if let Some(d) = dir {
        c.current_dir(d);
    }
    c.env("GIT_TERMINAL_PROMPT", "0").env("GIT_ASKPASS", "/usr/bin/false").env("LC_ALL", "C").env_remove("GIT_DIR").env_remove("GIT_WORK_TREE").kill_on_drop(true).stdin(std::process::Stdio::null());
    if let Some(a) = auth {
        c.env("GIT_CONFIG_COUNT", "1").env("GIT_CONFIG_KEY_0", format!("http.https://{}/.extraheader", a.host)).env("GIT_CONFIG_VALUE_0", &a.header);
    }
    let out = tokio::time::timeout(Duration::from_secs(timeout), c.output()).await.map_err(|_| "O git demorou demais e foi interrompido.".to_string())?;
    out.map_err(|e| if e.kind() == std::io::ErrorKind::NotFound { "Git não encontrado. Instale as Ferramentas de Linha de Comando do Xcode (no Terminal: xcode-select --install).".to_string() } else { es(e) })
}

/// Roda o git e devolve a saída; erro com a mensagem do git (sem o cabeçalho de autenticação, que nunca aparece nela).
async fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    git_auth(dir, args, None, 60).await
}

async fn git_auth(dir: &Path, args: &[&str], auth: Option<&Auth>, timeout: u64) -> Result<String, String> {
    let o = git_raw(Some(dir), args, auth, timeout).await?;
    if !o.status.success() {
        let err = String::from_utf8_lossy(&o.stderr).trim().to_string();
        let err = if err.is_empty() { String::from_utf8_lossy(&o.stdout).trim().to_string() } else { err };
        return Err(friendly(&err));
    }
    Ok(String::from_utf8_lossy(&o.stdout).into_owned())
}

fn friendly(err: &str) -> String {
    let e = err.trim_start_matches("fatal: ").trim_start_matches("error: ");
    if e.contains("Authentication failed") || e.contains("could not read Username") || e.contains("403") {
        return "O servidor recusou o acesso. Conecte a conta do serviço em Repositórios › Contas (token no Cofre).".into();
    }
    if e.contains("non-fast-forward") || e.contains("fetch first") {
        return "O remoto tem commits que você ainda não tem. Use Atualizar (pull) antes de enviar.".into();
    }
    if e.contains("not a git repository") {
        return "Esta pasta não é um repositório Git.".into();
    }
    e.lines().take(6).collect::<Vec<_>>().join("\n")
}

fn repo_path(path: &str) -> Result<PathBuf, String> {
    e_repo(crate::files::scoped(path)?)
}
/// Para o que muda arquivos ou o histórico: exige gravação na pasta.
fn repo_gravar(path: &str) -> Result<PathBuf, String> {
    e_repo(crate::files::scoped_gravar(path)?)
}
fn e_repo(p: PathBuf) -> Result<PathBuf, String> {
    if !p.join(".git").exists() {
        return Err("Esta pasta não é um repositório Git (falta a pasta .git).".into());
    }
    Ok(p)
}

async fn auth_for_repo(state: &AppState, dir: &Path) -> Option<Auth> {
    let url = git(dir, &["remote", "get-url", "origin"]).await.ok()?;
    let u = reqwest::Url::parse(url.trim()).ok()?;
    if u.scheme() != "https" {
        return None;
    }
    let host = u.host_str()?.to_string();
    let p = provider_for_host(&host)?;
    let secret = segredos::segredo(state, &secret_name(p)).ok().flatten().filter(|s| !s.is_empty())?;
    Some(Auth { header: auth_header(p, &secret), host })
}

// ---------------------------------------------------------------- lista de repositórios

#[derive(Serialize)]
pub struct Repo {
    pub path: String,
    pub name: String,
    pub branch: String,
    pub exists: bool,
}

#[tauri::command]
pub async fn git_version() -> Result<String, String> {
    let o = git_raw(None, &["--version"], None, 10).await?;
    Ok(String::from_utf8_lossy(&o.stdout).trim().trim_start_matches("git version ").to_string())
}

#[tauri::command]
pub async fn repo_list(app: AppHandle) -> Result<Vec<Repo>, String> {
    let rows: Vec<(String, String)> = with(&app, |c| {
        let mut s = c.prepare("SELECT path, name FROM rp_repos ORDER BY name COLLATE NOCASE")?;
        let r = s.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        r.collect()
    })?;
    let mut out = Vec::new();
    for (path, name) in rows {
        let p = PathBuf::from(&path);
        let exists = p.join(".git").exists();
        let branch = if exists { git(&p, &["rev-parse", "--abbrev-ref", "HEAD"]).await.map(|b| b.trim().to_string()).unwrap_or_default() } else { String::new() };
        out.push(Repo { path, name, branch, exists });
    }
    Ok(out)
}

fn remember(app: &AppHandle, p: &Path) -> Result<(), String> {
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "repositório".into());
    with(app, |c| c.execute("INSERT OR REPLACE INTO rp_repos(path,name,added) VALUES(?1,?2,?3)", params![p.to_string_lossy(), name, now_secs() as i64]).map(|_| ()))
}

/// Adiciona um repositório que já existe (qualquer subpasta dele serve).
#[tauri::command]
pub async fn repo_add(app: AppHandle, path: String) -> Result<String, String> {
    let p = crate::files::scoped(&path)?;
    let top = git(&p, &["rev-parse", "--show-toplevel"]).await.map_err(|_| "Esta pasta não está dentro de um repositório Git. Use Criar para começar um.".to_string())?;
    let top = crate::files::scoped(top.trim())?;
    remember(&app, &top)?;
    Ok(top.to_string_lossy().into_owned())
}

/// Tira da lista (a pasta e o histórico continuam no disco).
#[tauri::command]
pub fn repo_forget(app: AppHandle, path: String) -> Result<(), String> {
    with(&app, |c| c.execute("DELETE FROM rp_repos WHERE path=?1", params![path]).map(|_| ()))
}

#[derive(Deserialize)]
pub struct Author {
    pub name: String,
    pub email: String,
}

/// Autor: o informado; senão o da Conta do Excalibur (nome e e-mail); senão o git do Mac decide.
fn with_account(app: &AppHandle, a: Option<Author>) -> Option<Author> {
    a.filter(|a| !a.name.trim().is_empty() && !a.email.trim().is_empty()).or_else(|| {
        crate::conta::account_get(app.clone()).ok().filter(|c| !c.name.trim().is_empty() && !c.email.trim().is_empty()).map(|c| Author { name: c.name, email: c.email })
    })
}

fn author_args(a: &Option<Author>) -> Vec<String> {
    match a {
        Some(a) if !a.name.trim().is_empty() && !a.email.trim().is_empty() => {
            vec!["-c".into(), format!("user.name={}", a.name.trim()), "-c".into(), format!("user.email={}", a.email.trim())]
        }
        _ => vec![],
    }
}

pub fn gitignore_template(kind: &str) -> &'static str {
    match kind {
        "node" => "node_modules/\ndist/\n.env\n.DS_Store\nnpm-debug.log*\n",
        "rust" => "target/\n**/*.rs.bk\n.DS_Store\n",
        "python" => "__pycache__/\n*.py[cod]\n.venv/\n.env\n.DS_Store\n",
        "macos" => ".DS_Store\n.AppleDouble\n.LSOverride\n._*\n",
        _ => "",
    }
}

fn mit_license(name: &str) -> String {
    let year = chrono::Local::now().format("%Y");
    format!("MIT License\n\nCopyright (c) {year} {name}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n")
}

#[derive(Deserialize)]
pub struct NewRepo {
    pub parent: String,
    pub name: String,
    pub description: String,
    pub readme: bool,
    pub gitignore: String,
    pub license: String,
    pub author: Option<Author>,
}

/// Cria um repositório novo (git init, branch main) com README/.gitignore/licença opcionais e o primeiro commit.
#[tauri::command]
pub async fn repo_create(app: AppHandle, mut repo: NewRepo) -> Result<String, String> {
    repo.author = with_account(&app, repo.author.take());
    let name = repo.name.trim();
    if name.is_empty() || name.starts_with('.') || name.len() > 100 || !name.chars().all(|c| c.is_alphanumeric() || "-_. ".contains(c)) {
        return Err("Nome inválido: use letras, números, espaço, - _ ou ponto.".into());
    }
    let dir = crate::files::scoped_gravar(&repo.parent)?.join(name);
    if dir.exists() && std::fs::read_dir(&dir).map(|mut d| d.next().is_some()).unwrap_or(true) {
        return Err("Já existe uma pasta com esse nome e ela não está vazia.".into());
    }
    std::fs::create_dir_all(&dir).map_err(es)?;
    git(&dir, &["init", "-q", "-b", "main"]).await?;
    let mut files = Vec::new();
    if repo.readme {
        let desc = repo.description.trim();
        std::fs::write(dir.join("README.md"), format!("# {name}\n{}", if desc.is_empty() { String::new() } else { format!("\n{desc}\n") })).map_err(es)?;
        files.push("README.md");
    }
    let gi = gitignore_template(&repo.gitignore);
    if !gi.is_empty() {
        std::fs::write(dir.join(".gitignore"), gi).map_err(es)?;
        files.push(".gitignore");
    }
    if repo.license == "mit" {
        let who = repo.author.as_ref().map(|a| a.name.trim().to_string()).filter(|n| !n.is_empty()).unwrap_or_else(|| name.to_string());
        std::fs::write(dir.join("LICENSE"), mit_license(&who)).map_err(es)?;
        files.push("LICENSE");
    }
    if !files.is_empty() {
        let mut add = vec!["add", "--"];
        add.extend(files.iter());
        git(&dir, &add).await?;
        let mut args: Vec<String> = author_args(&repo.author);
        args.extend(["commit".into(), "-q".into(), "-m".into(), "Commit inicial".into()]);
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        git(&dir, &refs).await?;
    }
    remember(&app, &dir)?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Clona por https; usa o token do Cofre se o host for de um serviço conectado.
#[tauri::command]
pub async fn repo_clone(app: AppHandle, state: State<'_, AppState>, url: String, parent: String) -> Result<String, String> {
    let u = clean_remote(&url)?;
    let name = repo_dir_name(&u)?;
    let parent = crate::files::scoped_gravar(&parent)?;
    std::fs::create_dir_all(&parent).map_err(es)?;
    let dest = parent.join(&name);
    if dest.exists() {
        return Err(format!("Já existe uma pasta “{name}” aí. Escolha outro lugar."));
    }
    let host = u.host_str().unwrap_or_default().to_string();
    let auth = provider_for_host(&host)
        .and_then(|p| segredos::segredo(&state, &secret_name(p)).ok().flatten().filter(|s| !s.is_empty()).map(|s| Auth { header: auth_header(p, &s), host: host.clone() }));
    let dest_s = dest.to_string_lossy().into_owned();
    git_auth(&parent, &["clone", "--quiet", "--", u.as_str(), &dest_s], auth.as_ref(), 900).await?;
    remember(&app, &dest)?;
    Ok(dest_s)
}

// ---------------------------------------------------------------- alterações

#[derive(Serialize, Debug, PartialEq, Default)]
pub struct FileChange {
    pub path: String,
    /// caminho antigo (renomeado)
    pub orig: String,
    /// estado no índice (staged) e na pasta: '.', 'M', 'A', 'D', 'R', 'C', 'U', '?' (novo), '!' (ignorado)
    pub index: String,
    pub worktree: String,
}

#[derive(Serialize, Debug, PartialEq, Default)]
pub struct Status {
    pub branch: String,
    pub upstream: String,
    pub ahead: i64,
    pub behind: i64,
    pub has_head: bool,
    pub files: Vec<FileChange>,
    pub remote: String,
    pub conflicts: bool,
}

/// Lê `git status --porcelain=v2 --branch -z` (função pura, testada).
pub fn parse_status(out: &str) -> Status {
    let mut s = Status { has_head: true, ..Default::default() };
    let mut it = out.split('\0').peekable();
    while let Some(rec) = it.next() {
        if rec.is_empty() {
            continue;
        }
        if let Some(h) = rec.strip_prefix("# ") {
            if let Some(b) = h.strip_prefix("branch.head ") {
                s.branch = b.to_string();
            } else if let Some(u) = h.strip_prefix("branch.upstream ") {
                s.upstream = u.to_string();
            } else if let Some(ab) = h.strip_prefix("branch.ab ") {
                let mut p = ab.split(' ');
                s.ahead = p.next().and_then(|x| x.trim_start_matches('+').parse().ok()).unwrap_or(0);
                s.behind = p.next().and_then(|x| x.trim_start_matches('-').parse().ok()).unwrap_or(0);
            } else if h == "branch.oid (initial)" {
                s.has_head = false;
            }
            continue;
        }
        let kind = rec.chars().next().unwrap_or(' ');
        match kind {
            '1' => {
                let f: Vec<&str> = rec.splitn(9, ' ').collect();
                if f.len() == 9 {
                    s.files.push(FileChange { path: f[8].into(), orig: String::new(), index: f[1][..1].into(), worktree: f[1][1..2].into() });
                }
            }
            '2' => {
                let f: Vec<&str> = rec.splitn(10, ' ').collect();
                let orig = it.next().unwrap_or_default().to_string();
                if f.len() == 10 {
                    s.files.push(FileChange { path: f[9].into(), orig, index: f[1][..1].into(), worktree: f[1][1..2].into() });
                }
            }
            'u' => {
                let f: Vec<&str> = rec.splitn(11, ' ').collect();
                if f.len() == 11 {
                    s.conflicts = true;
                    s.files.push(FileChange { path: f[10].into(), orig: String::new(), index: "U".into(), worktree: "U".into() });
                }
            }
            '?' => s.files.push(FileChange { path: rec[2..].into(), orig: String::new(), index: ".".into(), worktree: "?".into() }),
            _ => {}
        }
    }
    s
}

#[tauri::command]
pub async fn repo_status(path: String) -> Result<Status, String> {
    let p = repo_path(&path)?;
    let out = git(&p, &["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"]).await?;
    let mut s = parse_status(&out);
    s.remote = git(&p, &["remote", "get-url", "origin"]).await.map(|r| r.trim().to_string()).unwrap_or_default();
    Ok(s)
}

const MAX_DIFF: usize = 600_000;

fn cap(mut s: String) -> String {
    if s.len() > MAX_DIFF {
        let mut cut = MAX_DIFF;
        while !s.is_char_boundary(cut) {
            cut -= 1;
        }
        s.truncate(cut);
        s.push_str("\n… (diferença grande demais; cortada)\n");
    }
    s
}

fn check_rel(file: &str) -> Result<(), String> {
    if file.is_empty() || file.starts_with('/') || file.split('/').any(|c| c == "..") || file.starts_with('-') {
        return Err("Arquivo inválido.".into());
    }
    Ok(())
}

/// Diferença de um arquivo: `staged` = o que vai no commit; senão, o que mudou na pasta (novos inclusos).
#[tauri::command]
pub async fn repo_diff(path: String, file: String, staged: bool, untracked: bool) -> Result<String, String> {
    let p = repo_path(&path)?;
    check_rel(&file)?;
    if untracked {
        let o = git_raw(Some(&p), &["diff", "--no-color", "--no-index", "--", "/dev/null", &file], None, 60).await?;
        return Ok(cap(String::from_utf8_lossy(&o.stdout).into_owned()));
    }
    let args: Vec<&str> = if staged { vec!["diff", "--no-color", "--cached", "--", &file] } else { vec!["diff", "--no-color", "--", &file] };
    Ok(cap(git(&p, &args).await?))
}

/// Marca/desmarca arquivos para o próximo commit.
#[tauri::command]
pub async fn repo_stage(path: String, files: Vec<String>, stage: bool) -> Result<(), String> {
    let p = repo_gravar(&path)?;
    if files.is_empty() {
        return Ok(());
    }
    for f in &files {
        check_rel(f)?;
    }
    let has_head = git(&p, &["rev-parse", "--verify", "-q", "HEAD"]).await.is_ok();
    let mut args: Vec<&str> = if stage { vec!["add", "-A", "--"] } else if has_head { vec!["reset", "-q", "--"] } else { vec!["rm", "--cached", "-q", "-r", "--"] };
    args.extend(files.iter().map(String::as_str));
    git(&p, &args).await.map(|_| ())
}

/// Descarta alterações: arquivos acompanhados voltam ao último commit; novos vão para a Lixeira do Excalibur.
#[tauri::command]
pub async fn repo_discard(path: String, files: Vec<String>) -> Result<(), String> {
    let p = repo_gravar(&path)?;
    let st = parse_status(&git(&p, &["status", "--porcelain=v2", "-z", "--untracked-files=all"]).await?);
    for f in &files {
        check_rel(f)?;
        let change = st.files.iter().find(|c| &c.path == f).ok_or_else(|| format!("{f} não tem alterações."))?;
        if change.worktree == "?" || change.index == "A" {
            if change.index == "A" {
                git(&p, &["rm", "--cached", "-q", "--", f]).await?;
            }
            crate::files::trash_scoped(&crate::files::scoped_gravar(&p.join(f).to_string_lossy())?)?;
        } else {
            git(&p, &["checkout", "-q", "HEAD", "--", f]).await?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn repo_commit(app: AppHandle, path: String, summary: String, description: String, author: Option<Author>) -> Result<String, String> {
    let p = repo_gravar(&path)?;
    let author = with_account(&app, author);
    let summary = summary.trim();
    if summary.is_empty() {
        return Err("Escreva um resumo para o commit.".into());
    }
    let staged = git(&p, &["diff", "--cached", "--name-only"]).await?;
    if staged.trim().is_empty() {
        return Err("Nenhum arquivo marcado para o commit.".into());
    }
    let msg = if description.trim().is_empty() { summary.to_string() } else { format!("{summary}\n\n{}", description.trim()) };
    let mut args = author_args(&author);
    args.extend(["commit".into(), "-q".into(), "-F".into(), "-".into()]);
    // mensagem pela entrada padrão (não aparece nos argumentos do processo)
    let mut c = tokio::process::Command::new("git");
    c.args(["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false"]).args(&args).current_dir(&p).env("GIT_TERMINAL_PROMPT", "0").env("LC_ALL", "C");
    c.stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
    let mut child = c.spawn().map_err(es)?;
    if let Some(mut stdin) = child.stdin.take() {
        use tokio::io::AsyncWriteExt;
        stdin.write_all(msg.as_bytes()).await.map_err(es)?;
    }
    let o = child.wait_with_output().await.map_err(es)?;
    if !o.status.success() {
        let e = String::from_utf8_lossy(&o.stderr);
        if e.contains("Please tell me who you are") || e.contains("user.email") {
            return Err("Defina seu nome e e-mail em Ajustes › Conta (são usados como autor dos commits).".into());
        }
        return Err(friendly(&e));
    }
    Ok(git(&p, &["rev-parse", "--short", "HEAD"]).await?.trim().to_string())
}

/// Desfaz o último commit (as alterações voltam para a lista). Recusa se ele já foi enviado.
#[tauri::command]
pub async fn repo_undo_commit(path: String) -> Result<(), String> {
    let p = repo_gravar(&path)?;
    let remote = git(&p, &["branch", "-r", "--contains", "HEAD"]).await.unwrap_or_default();
    if !remote.trim().is_empty() {
        return Err("Esse commit já foi enviado ao remoto; desfazer aqui reescreveria o histórico dos outros.".into());
    }
    if git(&p, &["rev-parse", "--verify", "-q", "HEAD~1"]).await.is_err() {
        return Err("Este é o primeiro commit do repositório; não há o que desfazer.".into());
    }
    git(&p, &["reset", "-q", "--soft", "HEAD~1"]).await.map(|_| ())
}

// ---------------------------------------------------------------- histórico e branches

#[derive(Serialize, Debug, PartialEq)]
pub struct Commit {
    pub hash: String,
    pub short: String,
    pub author: String,
    pub email: String,
    pub at: i64,
    pub subject: String,
    pub body: String,
}

pub fn parse_log(out: &str) -> Vec<Commit> {
    out.split('\x1e')
        .filter_map(|r| {
            let f: Vec<&str> = r.trim_start_matches('\n').split('\x1f').collect();
            (f.len() >= 7).then(|| Commit {
                hash: f[0].into(),
                short: f[1].into(),
                author: f[2].into(),
                email: f[3].into(),
                at: f[4].parse().unwrap_or(0),
                subject: f[5].into(),
                body: f[6].trim().into(),
            })
        })
        .collect()
}

#[tauri::command]
pub async fn repo_log(path: String, limit: Option<u32>) -> Result<Vec<Commit>, String> {
    let p = repo_path(&path)?;
    if git(&p, &["rev-parse", "--verify", "-q", "HEAD"]).await.is_err() {
        return Ok(vec![]);
    }
    let n = format!("-n{}", limit.unwrap_or(200).min(2000));
    let out = git(&p, &["log", &n, "--format=%H%x1f%h%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%b%x1e"]).await?;
    Ok(parse_log(&out))
}

#[tauri::command]
pub async fn repo_show(path: String, hash: String) -> Result<String, String> {
    let p = repo_path(&path)?;
    if hash.len() < 4 || hash.len() > 64 || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Commit inválido.".into());
    }
    Ok(cap(git(&p, &["show", "--no-color", "--format=", "--patch", "--stat", &hash]).await?))
}

#[derive(Serialize)]
pub struct Branch {
    pub name: String,
    pub current: bool,
    pub remote: bool,
    pub upstream: String,
}

#[tauri::command]
pub async fn repo_branches(path: String) -> Result<Vec<Branch>, String> {
    let p = repo_path(&path)?;
    let out = git(&p, &["for-each-ref", "--format=%(HEAD)%1f%(refname)%1f%(refname:short)%1f%(upstream:short)", "refs/heads", "refs/remotes"]).await?;
    Ok(out
        .lines()
        .filter_map(|l| {
            let f: Vec<&str> = l.split('\x1f').collect();
            (f.len() == 4 && !f[1].ends_with("/HEAD")).then(|| Branch { current: f[0] == "*", remote: f[1].starts_with("refs/remotes/"), name: f[2].into(), upstream: f[3].into() })
        })
        .collect())
}

#[tauri::command]
pub async fn repo_branch(path: String, action: String, name: String) -> Result<(), String> {
    let p = repo_gravar(&path)?;
    let n = name.trim();
    if !valid_branch(n) {
        return Err("Nome de branch inválido.".into());
    }
    let args: Vec<&str> = match action.as_str() {
        "create" => vec!["switch", "-q", "-c", n],
        "switch" => {
            // branch remota "origin/x" vira local "x" acompanhando a remota
            if let Some(local) = n.strip_prefix("origin/") {
                vec!["switch", "-q", "--track", "-c", local, n]
            } else {
                vec!["switch", "-q", n]
            }
        }
        "merge" => vec!["merge", "--no-edit", "-q", n],
        "delete" => vec!["branch", "-d", n],
        _ => return Err("Ação inválida.".into()),
    };
    let r = git(&p, &args).await;
    if action == "merge" {
        if let Err(e) = &r {
            if e.contains("CONFLICT") || e.contains("conflict") {
                return Err("A mesclagem tem conflitos. Resolva os arquivos marcados e faça o commit (ou aborte a mesclagem).".into());
            }
        }
    }
    if action == "delete" {
        if let Err(e) = &r {
            if e.contains("not fully merged") {
                return Err("Essa branch tem commits que ainda não foram mesclados; mescle antes de apagar.".into());
            }
        }
    }
    r.map(|_| ())
}

#[tauri::command]
pub async fn repo_merge_abort(path: String) -> Result<(), String> {
    let p = repo_gravar(&path)?;
    git(&p, &["merge", "--abort"]).await.map(|_| ())
}

/// fetch | pull | push (push cria o upstream na primeira vez). Nunca força.
#[tauri::command]
pub async fn repo_sync(state: State<'_, AppState>, path: String, op: String) -> Result<String, String> {
    let p = repo_gravar(&path)?;
    let auth = auth_for_repo(&state, &p).await;
    match op.as_str() {
        "fetch" => git_auth(&p, &["fetch", "--prune", "--quiet", "origin"], auth.as_ref(), 600).await.map(|_| "Atualizado.".into()),
        "pull" => git_auth(&p, &["pull", "--no-rebase", "--no-edit", "--quiet"], auth.as_ref(), 600).await.map(|_| "Recebido do remoto.".into()),
        "push" => {
            let branch = git(&p, &["rev-parse", "--abbrev-ref", "HEAD"]).await?.trim().to_string();
            if !valid_branch(&branch) {
                return Err("Não há uma branch para enviar (HEAD solto).".into());
            }
            let up = git(&p, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).await.is_ok();
            let args: Vec<&str> = if up { vec!["push", "--quiet"] } else { vec!["push", "--quiet", "-u", "origin", &branch] };
            git_auth(&p, &args, auth.as_ref(), 900).await.map(|_| "Enviado.".into())
        }
        _ => Err("Operação inválida.".into()),
    }
}

// ---------------------------------------------------------------- contas (token no Cofre)

#[derive(Serialize)]
pub struct Account {
    pub provider: String,
    pub name: String,
    pub user: String,
    pub token_url: String,
    pub connected: bool,
}

fn http(state: &AppState) -> Result<reqwest::Client, String> {
    let mut cb = reqwest::Client::builder().timeout(Duration::from_secs(20)).user_agent(concat!("Excalibur/", env!("CARGO_PKG_VERSION")));
    if state.tor_on.load(Ordering::Relaxed) {
        cb = cb.proxy(reqwest::Proxy::all(crate::tor::SOCKS_REMOTE_DNS).map_err(es)?);
    }
    cb.build().map_err(es)
}

fn api_req(c: &reqwest::Client, p: &Provider, secret: &str, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
    let r = c.request(method, format!("{}{}", p.api, path));
    if p.basic_user.is_empty() {
        let (u, pw) = secret.split_once(':').unwrap_or((secret, ""));
        r.basic_auth(u, Some(pw))
    } else {
        r.bearer_auth(secret)
    }
}

async fn api_json(r: reqwest::RequestBuilder) -> Result<Value, String> {
    let resp = r.header("Accept", "application/json").send().await.map_err(|_| "Sem conexão com o serviço.".to_string())?;
    let st = resp.status();
    let v: Value = resp.json().await.unwrap_or(Value::Null);
    if st.as_u16() == 401 || st.as_u16() == 403 {
        return Err("O serviço recusou o token (vencido ou sem permissão).".into());
    }
    if !st.is_success() {
        let msg = v.get("message").or_else(|| v.pointer("/error/message")).and_then(Value::as_str).unwrap_or("");
        return Err(format!("O serviço respondeu {}{}", st.as_u16(), if msg.is_empty() { ".".into() } else { format!(": {msg}") }));
    }
    Ok(v)
}

fn user_of(p: &Provider, v: &Value) -> String {
    let k = match p.id {
        "github" | "codeberg" => "login",
        "gitlab" => "username",
        _ => "username",
    };
    v.get(k).and_then(Value::as_str).unwrap_or_default().to_string()
}

#[tauri::command]
pub fn git_accounts(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<Account>, String> {
    let users: Vec<(String, String)> = with(&app, |c| {
        let mut s = c.prepare("SELECT provider, user FROM rp_accounts")?;
        let r = s.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        r.collect()
    })?;
    Ok(PROVIDERS
        .iter()
        .map(|p| {
            let user = users.iter().find(|(id, _)| id == p.id).map(|(_, u)| u.clone()).unwrap_or_default();
            let connected = !user.is_empty() && segredos::segredo(&state, &secret_name(p)).ok().flatten().is_some_and(|s| !s.is_empty());
            Account { provider: p.id.into(), name: p.name.into(), user, token_url: p.token_url.into(), connected }
        })
        .collect())
}

/// Confere o token no serviço e guarda no Cofre. Bitbucket/Codeberg: `secret` = "usuário:senha-de-app".
#[tauri::command]
pub async fn git_account_connect(app: AppHandle, state: State<'_, AppState>, provider: String, secret: String) -> Result<String, String> {
    let p = provider_by_id(&provider)?;
    let secret = secret.trim().to_string();
    if secret.is_empty() || secret.len() > 400 || secret.chars().any(char::is_whitespace) {
        return Err("Cole o token (sem espaços).".into());
    }
    if p.basic_user.is_empty() && !secret.contains(':') {
        return Err(format!("No {}, use usuário:senha-de-app.", p.name));
    }
    segredos::segredo(&state, "__probe__").map_err(|_| "Desbloqueie o Cofre: o token fica guardado só nele.".to_string())?;
    let c = http(&state)?;
    let v = api_json(api_req(&c, p, &secret, reqwest::Method::GET, "/user")).await?;
    let user = user_of(p, &v);
    if user.is_empty() {
        return Err("O serviço não informou o usuário deste token.".into());
    }
    segredos::definir_segredo(&state, &secret_name(p), &secret)?;
    with(&app, |c| c.execute("INSERT OR REPLACE INTO rp_accounts(provider,user,ts) VALUES(?1,?2,?3)", params![p.id, user, now_secs() as i64]).map(|_| ()))?;
    Ok(user)
}

#[tauri::command]
pub fn git_account_disconnect(app: AppHandle, state: State<'_, AppState>, provider: String) -> Result<(), String> {
    let p = provider_by_id(&provider)?;
    let _ = segredos::definir_segredo(&state, &secret_name(p), "");
    with(&app, |c| c.execute("DELETE FROM rp_accounts WHERE provider=?1", params![p.id]).map(|_| ()))
}

fn account_secret(state: &AppState, p: &Provider) -> Result<String, String> {
    segredos::segredo(state, &secret_name(p))
        .map_err(|_| "Desbloqueie o Cofre para usar a conta.".to_string())?
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Conecte sua conta do {} primeiro.", p.name))
}

#[derive(Serialize)]
pub struct RemoteRepo {
    pub name: String,
    pub full_name: String,
    pub clone_url: String,
    pub private: bool,
    pub description: String,
}

/// Lista os repositórios da conta para clonar.
#[tauri::command]
pub async fn git_remote_repos(state: State<'_, AppState>, provider: String) -> Result<Vec<RemoteRepo>, String> {
    let p = provider_by_id(&provider)?;
    let secret = account_secret(&state, p)?;
    let c = http(&state)?;
    let path = match p.id {
        "github" => "/user/repos?per_page=100&sort=updated",
        "gitlab" => "/projects?membership=true&per_page=100&order_by=last_activity_at",
        "bitbucket" => "/repositories?role=member&pagelen=100&sort=-updated_on",
        _ => "/user/repos?limit=50",
    };
    let v = api_json(api_req(&c, p, &secret, reqwest::Method::GET, path)).await?;
    let items = if p.id == "bitbucket" { v.get("values").cloned().unwrap_or(Value::Null) } else { v };
    let s = |x: &Value, k: &str| x.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    Ok(items
        .as_array()
        .map(|a| {
            a.iter()
                .map(|r| match p.id {
                    "gitlab" => RemoteRepo { name: s(r, "name"), full_name: s(r, "path_with_namespace"), clone_url: s(r, "http_url_to_repo"), private: s(r, "visibility") != "public", description: s(r, "description") },
                    "bitbucket" => RemoteRepo {
                        name: s(r, "name"),
                        full_name: s(r, "full_name"),
                        clone_url: r.pointer("/links/clone").and_then(Value::as_array).and_then(|l| l.iter().find(|x| s(x, "name") == "https")).map(|x| s(x, "href")).map(|h| reqwest::Url::parse(&h).map(|mut u| { let _ = u.set_username(""); u.to_string() }).unwrap_or(h)).unwrap_or_default(),
                        private: r.get("is_private").and_then(Value::as_bool).unwrap_or(true),
                        description: s(r, "description"),
                    },
                    _ => RemoteRepo { name: s(r, "name"), full_name: s(r, "full_name"), clone_url: s(r, "clone_url"), private: r.get("private").and_then(Value::as_bool).unwrap_or(true), description: s(r, "description") },
                })
                .filter(|r| r.clone_url.starts_with("https://"))
                .collect()
        })
        .unwrap_or_default())
}

/// Cria o repositório no serviço, liga como `origin` e envia a branch atual.
#[tauri::command]
pub async fn repo_publish(app: AppHandle, state: State<'_, AppState>, path: String, provider: String, name: String, description: String, private: bool) -> Result<String, String> {
    let _ = &app;
    let p = provider_by_id(&provider)?;
    let dir = repo_gravar(&path)?;
    if !git(&dir, &["remote"]).await?.trim().is_empty() {
        return Err("Este repositório já tem um remoto.".into());
    }
    let slug = name.trim();
    if slug.is_empty() || slug.len() > 100 || !slug.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) {
        return Err("Nome no serviço: use letras sem acento, números, - _ ou ponto.".into());
    }
    if git(&dir, &["rev-parse", "--verify", "-q", "HEAD"]).await.is_err() {
        return Err("Faça o primeiro commit antes de publicar.".into());
    }
    let secret = account_secret(&state, p)?;
    let user = with(&app, |c| c.query_row("SELECT user FROM rp_accounts WHERE provider=?1", params![p.id], |r| r.get::<_, String>(0)))
        .map_err(|_| format!("Conecte sua conta do {} primeiro.", p.name))?;
    let c = http(&state)?;
    let (method, api_path, body) = match p.id {
        "github" => (reqwest::Method::POST, "/user/repos".to_string(), serde_json::json!({ "name": slug, "description": description, "private": private, "auto_init": false })),
        "gitlab" => (reqwest::Method::POST, "/projects".to_string(), serde_json::json!({ "name": slug, "path": slug, "description": description, "visibility": if private { "private" } else { "public" } })),
        "bitbucket" => (reqwest::Method::POST, format!("/repositories/{}/{}", user, slug.to_lowercase()), serde_json::json!({ "scm": "git", "is_private": private, "description": description })),
        _ => (reqwest::Method::POST, "/user/repos".to_string(), serde_json::json!({ "name": slug, "description": description, "private": private })),
    };
    let v = api_json(api_req(&c, p, &secret, method, &api_path).json(&body)).await?;
    let clone = match p.id {
        "gitlab" => v.get("http_url_to_repo").and_then(Value::as_str).map(String::from),
        "bitbucket" => Some(format!("https://bitbucket.org/{}/{}.git", user, slug.to_lowercase())),
        _ => v.get("clone_url").and_then(Value::as_str).map(String::from),
    }
    .ok_or("O serviço não devolveu o endereço do repositório.")?;
    let u = clean_remote(&clone)?;
    git(&dir, &["remote", "add", "origin", u.as_str()]).await?;
    let branch = git(&dir, &["rev-parse", "--abbrev-ref", "HEAD"]).await?.trim().to_string();
    let auth = Auth { host: u.host_str().unwrap_or_default().to_string(), header: auth_header(p, &secret) };
    git_auth(&dir, &["push", "--quiet", "-u", "origin", &branch], Some(&auth), 900).await?;
    let web = v.get("html_url").or_else(|| v.get("web_url")).or_else(|| v.pointer("/links/html/href")).and_then(Value::as_str).unwrap_or(u.as_str()).to_string();
    Ok(web)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn le_status_v2() {
        let out = "# branch.oid abc\0# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -1\0\
1 .M N... 100644 100644 100644 aaa bbb src/app.js\0\
1 A. N... 000000 100644 100644 000 ccc novo arquivo.md\0\
2 R. N... 100644 100644 100644 ddd eee R100 docs/b.md\0docs/a.md\0\
u UU N... 100644 100644 100644 100644 f1 f2 f3 conflito.txt\0\
? solto.txt\0";
        let s = parse_status(out);
        assert_eq!((s.branch.as_str(), s.upstream.as_str(), s.ahead, s.behind), ("main", "origin/main", 2, 1));
        assert_eq!(s.files.len(), 5);
        assert_eq!(s.files[0], FileChange { path: "src/app.js".into(), orig: "".into(), index: ".".into(), worktree: "M".into() });
        assert_eq!(s.files[1].path, "novo arquivo.md");
        assert_eq!((s.files[2].path.as_str(), s.files[2].orig.as_str(), s.files[2].index.as_str()), ("docs/b.md", "docs/a.md", "R"));
        assert!(s.conflicts && s.files[3].path == "conflito.txt");
        assert_eq!(s.files[4].worktree, "?");
        assert!(!parse_status("# branch.oid (initial)\0# branch.head main\0").has_head);
    }

    #[test]
    fn le_log() {
        let out = "h1\x1fa1\x1fAna\x1fana@x\x1f1700000000\x1fPrimeiro\x1fcorpo\n\x1e\nh2\x1fa2\x1fBia\x1fbia@x\x1f1700000100\x1fSegundo\x1f\x1e";
        let l = parse_log(out);
        assert_eq!(l.len(), 2);
        assert_eq!((l[0].subject.as_str(), l[0].body.as_str(), l[1].at), ("Primeiro", "corpo", 1_700_000_100));
    }

    #[test]
    fn remotos_e_nomes() {
        assert!(clean_remote("git@github.com:a/b.git").is_err());
        assert!(clean_remote("ssh://github.com/a/b").is_err());
        assert!(clean_remote("https://user:senha@github.com/a/b.git").is_err());
        assert!(clean_remote("ext::sh -c id").is_err());
        let u = clean_remote("https://github.com/Malorgio/ExcaliburOs.git").unwrap();
        assert_eq!(repo_dir_name(&u).unwrap(), "ExcaliburOs");
        assert!(repo_dir_name(&clean_remote("https://x.org/..").unwrap()).is_err());
        assert!(valid_branch("feature/nova-tela") && valid_branch("main"));
        assert!(!valid_branch("-x") && !valid_branch("a..b") && !valid_branch("a b") && !valid_branch("x.lock") && !valid_branch("a@{1}"));
        assert!(check_rel("../etc/passwd").is_err() && check_rel("/abs").is_err() && check_rel("-rf").is_err() && check_rel("src/a.rs").is_ok());
    }

    #[test]
    fn cabecalho_sem_token_na_url() {
        let gh = provider_by_id("github").unwrap();
        let h = auth_header(gh, "tok123");
        assert!(h.starts_with("Authorization: Basic ") && !h.contains("tok123"));
        let decoded = base64::engine::general_purpose::STANDARD.decode(h.trim_start_matches("Authorization: Basic ")).unwrap();
        assert_eq!(decoded, b"x-access-token:tok123");
        let bb = provider_by_id("bitbucket").unwrap();
        let d2 = base64::engine::general_purpose::STANDARD.decode(auth_header(bb, "ana:app").trim_start_matches("Authorization: Basic ")).unwrap();
        assert_eq!(d2, b"ana:app");
        assert!(provider_by_id("sourceforge").is_err());
    }

    #[tokio::test]
    async fn fluxo_local_init_commit_status() {
        let d = std::env::temp_dir().join(format!("exc-repo-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        if git_raw(None, &["--version"], None, 10).await.is_err() {
            return; // sem git na máquina de teste
        }
        git(&d, &["init", "-q", "-b", "main"]).await.unwrap();
        std::fs::write(d.join("a.txt"), "oi\n").unwrap();
        let s = parse_status(&git(&d, &["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"]).await.unwrap());
        assert!(!s.has_head && s.files.len() == 1 && s.files[0].worktree == "?");
        git(&d, &["add", "--", "a.txt"]).await.unwrap();
        git(&d, &["-c", "user.name=T", "-c", "user.email=t@x", "commit", "-q", "-m", "um"]).await.unwrap();
        // hook plantado não roda
        std::fs::write(d.join(".git/hooks/pre-commit"), "#!/bin/sh\ntouch HOOK_RODOU\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(d.join(".git/hooks/pre-commit"), std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        std::fs::write(d.join("a.txt"), "oi\ntchau\n").unwrap();
        git(&d, &["add", "--", "a.txt"]).await.unwrap();
        git(&d, &["-c", "user.name=T", "-c", "user.email=t@x", "commit", "-q", "-m", "dois"]).await.unwrap();
        assert!(!d.join("HOOK_RODOU").exists(), "hook do repositório rodou");
        let log = parse_log(&git(&d, &["log", "--format=%H%x1f%h%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%b%x1e"]).await.unwrap());
        assert_eq!(log.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(), ["dois", "um"]);
        let _ = std::fs::remove_dir_all(&d);
    }
}
