//! Contas do Excalibur neste computador (decisão #113): várias pessoas no mesmo usuário do macOS, cada uma com os
//! próprios dados (banco, ajustes, Cofre, caches) e a própria árvore de pastas.
//!
//! - A conta **principal** é a que já existia: continua com as pastas padrão do Mac (~/Documents, ~/Music…) e com a pasta
//!   de dados de sempre. É a administradora: cria, renomeia e remove as outras.
//! - Cada conta nova tem dados em `<dados do app>/contas/<id>/` e pastas em `~/Excalibur/Contas/<id>/` (Mesa, Documentos,
//!   Downloads, Imagens, Músicas, Filmes). `files::scoped` confina a conta à própria pasta; a principal não alcança as das
//!   outras nem os dados do app.
//! - Trocar de conta **reinicia o processo**: nenhum estado (Cofre aberto, sessões de e-mail, Morse, abas) passa de uma
//!   conta para outra. A senha é conferida antes; o novo processo entra direto por um passe de uso único (60 s).
//!
//! Limite honesto: as contas separam o Excalibur, não o macOS. Quem abre o Finder com o mesmo usuário do Mac vê os
//! arquivos; só o que está no Cofre é cifrado.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::{AppHandle, Manager};

pub const PRINCIPAL: &str = "principal";
/// Nomes que as contas criadas antes da árvore (#238) usam e continuam usando.
const ANTIGAS: [(&str, &str); 2] = [("downloads", "Downloads"), ("videos", "Filmes")];
const MAX_CONTAS: usize = 12;

/// Conta ativa neste processo, com os caminhos já resolvidos (definida uma vez, no início).
#[derive(Debug, Clone)]
pub struct Ativa {
    pub id: String,
    pub dados: PathBuf,
    pub config: PathBuf,
    pub cache_app: PathBuf,
    /// raiz dos arquivos da conta (a pasta pessoal, na principal)
    pub raiz: PathBuf,
    /// pastas de dados do app inteiras (todas as contas): ficam fora do alcance do Acervo
    pub bases: Vec<PathBuf>,
}
static ATIVA: OnceLock<Ativa> = OnceLock::new();

fn home() -> PathBuf {
    dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"))
}

pub fn ativa() -> Option<&'static Ativa> {
    ATIVA.get()
}
pub fn id_ativa() -> &'static str {
    ativa().map(|a| a.id.as_str()).unwrap_or(PRINCIPAL)
}
pub fn principal() -> bool {
    id_ativa() == PRINCIPAL
}

/// Raiz dos arquivos da conta ativa (a pasta pessoal na principal).
pub fn raiz() -> PathBuf {
    ativa().map(|a| a.raiz.clone()).unwrap_or_else(home)
}
/// Pasta onde ficam as pastas das contas novas.
pub fn pasta_contas() -> PathBuf {
    home().join("Excalibur").join("Contas")
}
fn raiz_de(id: &str) -> PathBuf {
    if id == PRINCIPAL {
        home()
    } else {
        pasta_contas().join(id)
    }
}

/// Pastas proibidas além das de sempre: na principal, as pastas das outras contas e os dados do app.
pub fn negadas() -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = ativa().map(|a| a.bases.clone()).unwrap_or_default();
    if principal() {
        v.push(pasta_contas());
    }
    v
}

/// Nome de uma pasta padrão dentro de `raiz`: o da árvore ou, em conta antiga, o que já está no disco.
pub fn nome_pasta(raiz: &Path, id: &str) -> &'static str {
    let novo = crate::arvore::PASTAS.iter().find(|(k, _)| *k == id).map(|(_, n)| *n).unwrap_or("Documentos");
    match ANTIGAS.iter().find(|(k, _)| *k == id) {
        Some((_, velho)) if raiz.join(velho).is_dir() && !raiz.join(novo).is_dir() => velho,
        _ => novo,
    }
}

/// Pasta padrão da conta ativa ("mesa", "documentos", "downloads", "imagens", "musicas", "videos"…).
/// Na principal, a da árvore do Excalibur ou a do sistema (decisão #238); nas outras, a de `~/Excalibur/Contas/<id>/`.
pub fn pasta(id: &str) -> PathBuf {
    if principal() {
        return crate::arvore::pasta(id).unwrap_or_else(|| pasta_sistema(id));
    }
    raiz().join(nome_pasta(&raiz(), id))
}

/// Pasta padrão do sistema operacional para este usuário.
pub fn pasta_sistema(id: &str) -> PathBuf {
    let sis = match id {
        "mesa" => dirs::desktop_dir(),
        "documentos" => dirs::document_dir(),
        "downloads" => dirs::download_dir(),
        "imagens" => dirs::picture_dir(),
        "musicas" => dirs::audio_dir(),
        _ => dirs::video_dir(),
    };
    let en = match id {
        "mesa" => "Desktop",
        "documentos" => "Documents",
        "downloads" => "Downloads",
        "imagens" => "Pictures",
        "musicas" => "Music",
        _ => "Movies",
    };
    sis.unwrap_or_else(|| home().join(en))
}

/// Pasta de dados do app da conta ativa (banco, fontes).
pub fn dados(app: &AppHandle) -> Result<PathBuf, String> {
    match ativa() {
        Some(a) => Ok(a.dados.clone()),
        None => app.path().app_data_dir().map_err(|e| e.to_string()),
    }
}
pub fn config(app: &AppHandle) -> Result<PathBuf, String> {
    match ativa() {
        Some(a) => Ok(a.config.clone()),
        None => app.path().app_config_dir().map_err(|e| e.to_string()),
    }
}
pub fn cache_app(app: &AppHandle) -> Result<PathBuf, String> {
    match ativa() {
        Some(a) => Ok(a.cache_app.clone()),
        None => app.path().app_cache_dir().map_err(|e| e.to_string()),
    }
}
/// Cache servido pelo protocolo asset (`$CACHE/excalibur/**`), separado por conta.
pub fn cache_excalibur() -> PathBuf {
    let b = dirs::cache_dir().unwrap_or_else(std::env::temp_dir).join("excalibur");
    if principal() {
        b
    } else {
        b.join("contas").join(id_ativa())
    }
}
/// Pasta do Cofre da conta ativa.
pub fn bainha(base: PathBuf) -> PathBuf {
    if principal() {
        base
    } else {
        base.join("contas").join(id_ativa())
    }
}

// ---------------------------------------------------------------- registro

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ContaReg {
    pub id: String,
    pub nome: String,
    /// matiz (0–359) do avatar
    pub cor: u16,
    pub criada: i64,
    /// avatar pronto (`robo-0` a `robo-8`); vazio = iniciais na cor da conta
    #[serde(default)]
    pub avatar: String,
}

pub const AVATARES: usize = 9;

/// Avatar aceito: vazio (iniciais) ou um dos robôs que vêm com o Excalibur.
pub fn avatar_valido(a: &str) -> bool {
    a.is_empty() || a.strip_prefix("robo-").and_then(|n| n.parse::<usize>().ok()).is_some_and(|n| n < AVATARES && a.len() == 6)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Entrada {
    pub id: String,
    pub ate: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Registro {
    pub ativa: String,
    pub contas: Vec<ContaReg>,
    #[serde(default)]
    pub entrada: Option<Entrada>,
}

impl Default for Registro {
    fn default() -> Self {
        Registro { ativa: PRINCIPAL.into(), contas: vec![ContaReg { id: PRINCIPAL.into(), nome: String::new(), cor: 210, criada: 0, avatar: String::new() }], entrada: None }
    }
}

impl Registro {
    /// Conserta registros incompletos ou editados à mão: principal sempre presente e primeira; ativa existente.
    pub fn normalizar(mut self) -> Self {
        self.contas.retain(|c| c.id == PRINCIPAL || id_valido(&c.id));
        let mut vistos = std::collections::HashSet::new();
        self.contas.retain(|c| vistos.insert(c.id.clone()));
        if !self.contas.iter().any(|c| c.id == PRINCIPAL) {
            self.contas.insert(0, Registro::default().contas.remove(0));
        }
        self.contas.sort_by_key(|c| c.id != PRINCIPAL);
        if !self.contas.iter().any(|c| c.id == self.ativa) {
            self.ativa = PRINCIPAL.into();
        }
        self
    }
    pub fn conta(&self, id: &str) -> Option<&ContaReg> {
        self.contas.iter().find(|c| c.id == id)
    }
}

pub fn id_valido(id: &str) -> bool {
    !id.is_empty() && id.len() <= 32 && id != PRINCIPAL && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') && !id.starts_with('-')
}

/// Id de pasta a partir do nome ("Ana Lúcia" → "ana-lucia"), sem repetir os existentes.
pub fn novo_id(nome: &str, existentes: &[&str]) -> String {
    let mut s = String::new();
    for ch in nome.to_lowercase().chars() {
        let c = match ch {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            c if c.is_ascii_alphanumeric() => c,
            _ => '-',
        };
        if c != '-' || !s.ends_with('-') {
            s.push(c);
        }
    }
    let mut base: String = s.trim_matches('-').chars().take(24).collect();
    base = base.trim_end_matches('-').to_string();
    if base.is_empty() || base == PRINCIPAL {
        base = "conta".into();
    }
    let mut id = base.clone();
    let mut n = 2;
    while existentes.contains(&id.as_str()) {
        id = format!("{base}-{n}");
        n += 1;
    }
    id
}

fn arquivo(base: &Path) -> PathBuf {
    base.join("contas.json")
}

pub fn ler(base: &Path) -> Registro {
    std::fs::read(arquivo(base)).ok().and_then(|b| serde_json::from_slice::<Registro>(&b).ok()).unwrap_or_default().normalizar()
}

pub fn gravar(base: &Path, r: &Registro) -> Result<(), String> {
    std::fs::create_dir_all(base).map_err(|e| e.to_string())?;
    let tmp = base.join("contas.json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(r).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, arquivo(base)).map_err(|e| e.to_string())
}

fn bases(app: &AppHandle) -> Result<(PathBuf, PathBuf, PathBuf), String> {
    let p = app.path();
    Ok((p.app_data_dir().map_err(|e| e.to_string())?, p.app_config_dir().map_err(|e| e.to_string())?, p.app_cache_dir().map_err(|e| e.to_string())?))
}

/// Pasta de dados de uma conta qualquer (para conferir a senha de outra conta na tela de bloqueio).
pub fn dados_de(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    let (d, ..) = bases(app)?;
    Ok(if id == PRINCIPAL { d } else { d.join("contas").join(id) })
}

/// Lê o registro e fixa a conta deste processo. Chamado no começo do `setup`, antes de qualquer acesso a dados.
pub fn iniciar(app: &AppHandle) -> Result<(), String> {
    let (dados, config, cache) = bases(app)?;
    let reg = ler(&dados);
    let id = reg.ativa.clone();
    let sub = |b: &Path| if id == PRINCIPAL { b.to_path_buf() } else { b.join("contas").join(&id) };
    let a = Ativa { dados: sub(&dados), config: sub(&config), cache_app: sub(&cache), raiz: raiz_de(&id), bases: vec![dados.clone(), config.clone()], id: id.clone() };
    if id != PRINCIPAL {
        for d in [&a.dados, &a.config, &a.cache_app, &a.raiz] {
            std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
        }
        for (k, _) in crate::arvore::PASTAS {
            let _ = std::fs::create_dir_all(a.raiz.join(nome_pasta(&a.raiz, k)));
        }
    }
    let _ = ATIVA.set(a);
    if id == PRINCIPAL {
        // sem banco ainda = primeira abertura; o autoteste começa como uma instalação antiga e liga a árvore na etapa dela
        let nova = !dados.join("excalibur.db").exists() && !cfg!(feature = "selftest");
        if let Err(e) = crate::arvore::iniciar(&dados, nova) {
            eprintln!("árvore de pastas: {e}");
        }
    }
    Ok(())
}

/// Script injetado no WebView da interface antes de qualquer outro: diz qual é a conta e separa o `localStorage`
/// por conta (prefixo nas chaves das contas novas; a principal continua com as chaves de sempre).
pub fn script_interface() -> String {
    let id = serde_json::to_string(id_ativa()).unwrap_or_else(|_| "\"principal\"".into());
    format!(
        r#"(() => {{
  const id = {id};
  Object.defineProperty(window, '__EXC_CONTA', {{ value: Object.freeze({{ id, principal: id === 'principal' }}) }});
  if (id === 'principal') return;
  const P = 'conta:' + id + ':', S = Storage.prototype, o = {{ get: S.getItem, set: S.setItem, rem: S.removeItem, key: S.key }};
  const meus = (s) => {{ const v = []; for (let i = 0; i < s.length; i++) {{ const k = o.key.call(s, i); if (k && k.startsWith(P)) v.push(k); }} return v; }};
  S.getItem = function (k) {{ return o.get.call(this, P + k); }};
  S.setItem = function (k, v) {{ return o.set.call(this, P + k, v); }};
  S.removeItem = function (k) {{ return o.rem.call(this, P + k); }};
  S.key = function (i) {{ const k = meus(this)[i]; return k == null ? null : k.slice(P.length); }};
  S.clear = function () {{ meus(this).forEach((k) => o.rem.call(this, k)); }};
  Object.defineProperty(S, 'length', {{ configurable: true, get() {{ return meus(this).length; }} }});
}})();"#
    )
}

// ---------------------------------------------------------------- comandos

#[derive(Serialize, Clone, Debug)]
pub struct ContaPub {
    pub id: String,
    pub nome: String,
    pub cor: u16,
    pub avatar: String,
    pub principal: bool,
    pub tem_senha: bool,
    /// pasta dos arquivos da conta
    pub pasta: String,
}

#[derive(Serialize, Debug)]
pub struct Sessao {
    pub ativa: String,
    pub principal: bool,
    pub contas: Vec<ContaPub>,
    /// o processo acabou de nascer de uma troca de conta com senha conferida: entra sem pedir de novo
    pub entrada_ok: bool,
}

fn publica(app: &AppHandle, c: &ContaReg) -> ContaPub {
    ContaPub {
        tem_senha: crate::conta::tem_senha(app, &c.id),
        principal: c.id == PRINCIPAL,
        pasta: raiz_de(&c.id).to_string_lossy().into_owned(),
        nome: if c.nome.is_empty() && c.id == PRINCIPAL { crate::conta::nome_de(app, PRINCIPAL).unwrap_or_default() } else { c.nome.clone() },
        id: c.id.clone(),
        cor: c.cor,
        avatar: if avatar_valido(&c.avatar) { c.avatar.clone() } else { String::new() },
    }
}

fn agora() -> i64 {
    crate::state::now_secs() as i64
}

#[tauri::command]
pub fn conta_sessao(app: AppHandle) -> Result<Sessao, String> {
    let (base, ..) = bases(&app)?;
    let mut reg = ler(&base);
    let id = id_ativa().to_string();
    let entrada_ok = match reg.entrada.take() {
        Some(e) => {
            gravar(&base, &reg)?; // passe de uso único: some ao ser lido
            e.id == id && e.ate >= agora()
        }
        None => false,
    };
    Ok(Sessao { contas: reg.contas.iter().map(|c| publica(&app, c)).collect(), principal: id == PRINCIPAL, ativa: id, entrada_ok })
}

#[derive(Serialize)]
pub struct Entrou {
    pub ok: bool,
    /// a conta escolhida é outra: o Excalibur precisa reiniciar nela (`conta_reiniciar`)
    pub reiniciar: bool,
}

/// Confere a senha de uma conta (com limite de tentativas). Se for outra conta, marca-a como ativa para o próximo
/// início e deixa um passe de uso único; a interface então chama `conta_reiniciar`.
#[tauri::command]
pub async fn conta_entrar(app: AppHandle, id: String, senha: String) -> Result<Entrou, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (base, ..) = bases(&app)?;
        let mut reg = ler(&base);
        if reg.conta(&id).is_none() {
            return Err("Conta não encontrada.".into());
        }
        if !crate::conta::conferir(&app, &id, &senha)? {
            return Ok(Entrou { ok: false, reiniciar: false });
        }
        if id == id_ativa() {
            // ficou na conta aberta: desfaz uma troca pedida antes e não concluída
            if reg.ativa != id || reg.entrada.is_some() {
                reg.ativa = id;
                reg.entrada = None;
                gravar(&base, &reg)?;
            }
            return Ok(Entrou { ok: true, reiniciar: false });
        }
        reg.ativa = id.clone();
        reg.entrada = Some(Entrada { id, ate: agora() + 60 });
        gravar(&base, &reg)?;
        Ok(Entrou { ok: true, reiniciar: true })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Reinicia o Excalibur na conta marcada por `conta_entrar`.
#[tauri::command]
pub fn conta_reiniciar(app: AppHandle) {
    app.restart();
}

#[tauri::command]
pub fn contas_listar(app: AppHandle) -> Result<Vec<ContaPub>, String> {
    let (base, ..) = bases(&app)?;
    Ok(ler(&base).contas.iter().map(|c| publica(&app, c)).collect())
}

/// Cria uma conta (só a principal). A principal precisa ter senha: sem ela, qualquer pessoa trocaria para ela.
#[tauri::command]
pub async fn conta_criar(app: AppHandle, nome: String, senha: String) -> Result<ContaPub, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !principal() {
            return Err("Só a conta principal cria contas.".into());
        }
        let nome = crate::conta::clean_name(&nome)?;
        if nome.is_empty() {
            return Err("Dê um nome à conta.".into());
        }
        if !crate::conta::tem_senha(&app, PRINCIPAL) {
            return Err("Defina uma senha para a sua conta antes de criar outras (Ajustes › Conta).".into());
        }
        let hash = crate::conta::hash_pin(&senha)?;
        let (base, ..) = bases(&app)?;
        let mut reg = ler(&base);
        if reg.contas.len() >= MAX_CONTAS {
            return Err(format!("Limite de {MAX_CONTAS} contas neste computador."));
        }
        if reg.contas.iter().any(|c| c.nome.eq_ignore_ascii_case(&nome)) {
            return Err("Já existe uma conta com esse nome.".into());
        }
        let ids: Vec<&str> = reg.contas.iter().map(|c| c.id.as_str()).collect();
        let id = novo_id(&nome, &ids);
        let dados = dados_de(&app, &id)?;
        crate::conta::preparar(&dados, &nome, &hash)?;
        let raiz = raiz_de(&id);
        for (_, n) in crate::arvore::PASTAS {
            std::fs::create_dir_all(raiz.join(n)).map_err(|e| e.to_string())?;
        }
        let cor = ((reg.contas.len() as u16) * 67 + 140) % 360;
        let avatar = format!("robo-{}", reg.contas.len() % AVATARES); // conta nova já nasce com um robô (dá para trocar)
        let c = ContaReg { id, nome, cor, criada: agora(), avatar };
        reg.contas.push(c.clone());
        gravar(&base, &reg)?;
        Ok(publica(&app, &c))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Renomeia uma conta (a principal renomeia qualquer uma; as outras, só a si mesmas). A pasta no disco não muda.
#[tauri::command]
pub fn conta_renomear(app: AppHandle, id: String, nome: String) -> Result<ContaPub, String> {
    if !principal() && id != id_ativa() {
        return Err("Só a conta principal renomeia outras contas.".into());
    }
    let nome = crate::conta::clean_name(&nome)?;
    if nome.is_empty() {
        return Err("Dê um nome à conta.".into());
    }
    let (base, ..) = bases(&app)?;
    let mut reg = ler(&base);
    if reg.contas.iter().any(|c| c.id != id && c.nome.eq_ignore_ascii_case(&nome)) {
        return Err("Já existe uma conta com esse nome.".into());
    }
    let c = reg.contas.iter_mut().find(|c| c.id == id).ok_or("Conta não encontrada.")?;
    c.nome = nome.clone();
    let c = c.clone();
    gravar(&base, &reg)?;
    crate::conta::renomear(&app, &id, &nome)?;
    Ok(publica(&app, &c))
}

/// Escolhe o avatar de uma conta (a própria; a principal escolhe o de qualquer uma).
#[tauri::command]
pub fn conta_avatar(app: AppHandle, id: String, avatar: String) -> Result<ContaPub, String> {
    if !principal() && id != id_ativa() {
        return Err("Só a conta principal muda o avatar de outras contas.".into());
    }
    if !avatar_valido(&avatar) {
        return Err("Avatar desconhecido.".into());
    }
    let (base, ..) = bases(&app)?;
    let mut reg = ler(&base);
    let c = reg.contas.iter_mut().find(|c| c.id == id).ok_or("Conta não encontrada.")?;
    c.avatar = avatar;
    let c = c.clone();
    gravar(&base, &reg)?;
    Ok(publica(&app, &c))
}

/// Avatar e cor da conta ativa (o perfil do Arauto usa).
pub fn rosto(app: &AppHandle) -> (String, u16) {
    let Ok((base, ..)) = bases(app) else { return Default::default() };
    ler(&base).contas.into_iter().find(|c| c.id == id_ativa()).map(|c| (c.avatar, c.cor % 360)).unwrap_or_default()
}

/// Remove uma conta (só a principal, nunca ela mesma). Confirmação: o nome da conta digitado. Pastas e dados vão para a
/// Lixeira do Excalibur (podem ser restaurados até esvaziar a Lixeira).
#[tauri::command]
pub fn conta_remover(app: AppHandle, id: String, confirmacao: String) -> Result<(), String> {
    if !principal() {
        return Err("Só a conta principal remove contas.".into());
    }
    if id == PRINCIPAL || !id_valido(&id) {
        return Err("A conta principal não pode ser removida.".into());
    }
    let (base, config, cache) = bases(&app)?;
    let mut reg = ler(&base);
    let c = reg.conta(&id).cloned().ok_or("Conta não encontrada.")?;
    if confirmacao.trim() != c.nome {
        return Err("Digite o nome da conta exatamente como aparece para confirmar.".into());
    }
    reg.contas.retain(|x| x.id != id);
    gravar(&base, &reg)?;
    let bainha = crate::bainha::comandos::pasta().join("contas").join(&id);
    let lixo = crate::files::lixeira();
    let mut erros = vec![];
    for (rotulo, p) in [
        ("arquivos", raiz_de(&id)),
        ("dados", base.join("contas").join(&id)),
        ("ajustes", config.join("contas").join(&id)),
        ("cofre", bainha),
    ] {
        if p.exists() {
            let nome = format!("Conta {} ({rotulo})", c.nome);
            if let Err(e) = crate::files::para_lixeira(&p, &lixo, &nome) {
                erros.push(format!("{rotulo}: {e}"));
            }
        }
    }
    let _ = std::fs::remove_dir_all(cache.join("contas").join(&id));
    let _ = std::fs::remove_dir_all(dirs::cache_dir().unwrap_or_else(std::env::temp_dir).join("excalibur").join("contas").join(&id));
    if erros.is_empty() {
        Ok(())
    } else {
        Err(format!("A conta saiu da lista, mas nem tudo foi para a Lixeira: {}", erros.join("; ")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn avatares_validos() {
        assert!(avatar_valido("") && avatar_valido("robo-0") && avatar_valido("robo-8"));
        for a in ["robo-9", "robo-10", "robo-", "robo-01", "../x", "robo-1.svg", "Robo-1"] {
            assert!(!avatar_valido(a), "{a}");
        }
        let r: Registro = serde_json::from_str(r#"{"ativa":"principal","contas":[{"id":"principal","nome":"","cor":210,"criada":0}]}"#).unwrap();
        assert_eq!(r.contas[0].avatar, "", "registro antigo (sem avatar) continua lendo");
    }

    #[test]
    fn ids_de_pasta() {
        assert_eq!(novo_id("Ana Lúcia", &[]), "ana-lucia");
        assert_eq!(novo_id("Ana Lúcia", &["ana-lucia"]), "ana-lucia-2");
        assert_eq!(novo_id("  ../..  ", &[]), "conta");
        assert_eq!(novo_id("Principal", &[]), "conta");
        assert_eq!(novo_id("João & Cia.", &[]), "joao-cia");
        assert!(id_valido("ana-2") && !id_valido("principal") && !id_valido("../x") && !id_valido("-a") && !id_valido("Ana"));
    }

    #[test]
    fn registro_normalizado() {
        let r: Registro = serde_json::from_str(r#"{"ativa":"sumiu","contas":[{"id":"ana","nome":"Ana","cor":1,"criada":0},{"id":"../x","nome":"X","cor":1,"criada":0},{"id":"ana","nome":"Dup","cor":1,"criada":0}]}"#).unwrap();
        let r = r.normalizar();
        assert_eq!(r.ativa, PRINCIPAL);
        assert_eq!(r.contas.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["principal", "ana"]);
        assert_eq!(Registro::default().normalizar(), Registro::default());
    }

    #[test]
    fn registro_grava_e_le() {
        let d = std::env::temp_dir().join(format!("contas-test-{}", std::process::id()));
        let mut r = Registro::default();
        r.contas.push(ContaReg { id: "bia".into(), nome: "Bia".into(), cor: 20, criada: 1, avatar: String::new() });
        r.ativa = "bia".into();
        r.entrada = Some(Entrada { id: "bia".into(), ate: 5 });
        gravar(&d, &r).unwrap();
        assert_eq!(ler(&d), r);
        assert_eq!(ler(&d.join("nada")), Registro::default());
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn script_separa_armazenamento() {
        let s = script_interface();
        assert!(s.contains("__EXC_CONTA") && s.contains("'conta:'"));
    }
}
