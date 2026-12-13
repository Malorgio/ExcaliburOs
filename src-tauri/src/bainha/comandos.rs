//! Comandos Tauri do Cofre. Todos com prefixo `bainha_`. Argumentos chegam em camelCase do JS.
//! O Cofre novo (código `bainha`, reconstrução do 1Password) substituiu o antigo (`vault.rs`): além das senhas do usuário, guarda num cofre oculto
//! os segredos internos dos outros apps (`segredo` / `definir_segredo`, decisão #42 em docs/DECISIONS.md).

use crate::state::AppState;
use super::conta::{self, Arquivos, Sessao};
use super::gen::{self, Modo, Sorteio};
use super::model::{self, Categoria, Cofre, Dados, Detalhe, Estado, Item, Resumo};
use super::sentinela::{self, Relatorio};
use super::{caminho, csvio, totp};
use rand::{rngs::OsRng, Rng, RngCore};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, State};
use zeroize::Zeroizing;

pub fn agora() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Prefs {
    /// Bloqueio automático por inatividade (minutos, 1–240).
    pub bloqueio_min: u64,
    /// Limpeza da área de transferência (segundos, 10–300).
    pub area_seg: u64,
}

impl Default for Prefs {
    fn default() -> Self {
        Prefs { bloqueio_min: 10, area_seg: 30 }
    }
}

/// Estado do Cofre: campo `bainha` do `AppState` do Excalibur.
#[derive(Default)]
pub struct Bainha {
    sessao: Mutex<Option<Sessao>>,
    prefs: Mutex<Option<Prefs>>,
}

pub fn pasta() -> PathBuf {
    crate::contas::bainha(dirs::data_dir().unwrap_or_else(std::env::temp_dir).join("Bainha"))
}

fn arquivos() -> Arquivos {
    Arquivos::em(&pasta())
}

fn prefs(b: &Bainha) -> Prefs {
    let mut g = match b.prefs.lock() {
        Ok(g) => g,
        Err(_) => return Prefs::default(),
    };
    g.get_or_insert_with(|| std::fs::read(pasta().join("prefs.json")).ok().and_then(|v| serde_json::from_slice(&v).ok()).unwrap_or_default()).clone()
}

struct Os;
impl Sorteio for Os {
    fn abaixo(&mut self, n: u32) -> u32 {
        OsRng.gen_range(0..n)
    }
}

pub(super) fn novo_id() -> String {
    let mut b = [0u8; 10];
    OsRng.fill_bytes(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// Executa `f` com a sessão aberta; bloqueia antes se passou do tempo de inatividade.
pub(super) fn com_sessao<T>(b: &Bainha, f: impl FnOnce(&mut Sessao) -> Result<T, String>) -> Result<T, String> {
    let limite = prefs(b).bloqueio_min * 60;
    let mut g = b.sessao.lock().map_err(|_| "Estado interno indisponível.".to_string())?;
    let t = agora();
    if g.as_ref().is_some_and(|s| t.saturating_sub(s.ultimo_uso) > limite) {
        *g = None; // Drop zera a chave (Zeroizing)
    }
    let s = g.as_mut().ok_or("Cofre bloqueado")?;
    s.ultimo_uso = t;
    f(s)
}

/// Lê com o Cofre aberto sem contar como uso: consultas automáticas não adiam o bloqueio. `None` se estiver fechado.
pub(super) fn espiar<T>(b: &Bainha, f: impl FnOnce(&Dados) -> T) -> Option<T> {
    let limite = prefs(b).bloqueio_min * 60;
    let g = b.sessao.lock().ok()?;
    g.as_ref().filter(|s| agora().saturating_sub(s.ultimo_uso) <= limite).map(|s| f(&s.dados))
}

pub(super) fn existe() -> bool {
    arquivos().conta.exists()
}

/// Igual a `com_sessao`, mas grava o arquivo depois de `f`.
pub(super) fn alterar<T>(b: &Bainha, f: impl FnOnce(&mut Dados) -> Result<T, String>) -> Result<T, String> {
    com_sessao(b, |s| {
        let r = f(&mut s.dados)?;
        s.gravar(&arquivos().conta)?;
        Ok(r)
    })
}

fn achar<'a>(d: &'a Dados, id: &str) -> Result<&'a Item, String> {
    d.itens.iter().find(|i| i.id == id).ok_or_else(|| "Item não encontrado.".to_string())
}

// ---------- segredos internos (cofre oculto "Sistema") ----------

/// Uso interno (Morse, Courier, Repositórios, Nuvem, Nova, Fonte): lê um segredo nomeado.
/// Erro "Cofre bloqueado" se a conta não estiver aberta.
pub fn segredo(st: &AppState, nome: &str) -> Result<Option<String>, String> {
    com_sessao(&st.bainha, |s| Ok(s.dados.segredos.get(nome).cloned()))
}

/// Grava um segredo nomeado; valor vazio apaga.
pub fn definir_segredo(st: &AppState, nome: &str, valor: &str) -> Result<(), String> {
    alterar(&st.bainha, |d| {
        if valor.is_empty() {
            d.segredos.remove(nome);
        } else {
            d.segredos.insert(nome.to_string(), valor.to_string());
        }
        Ok(())
    })
}

// ---------- conta ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub existe: bool,
    pub aberta: bool,
    /// Falta a Secret Key neste computador (conta restaurada de backup / outro computador).
    pub pede_secret_key: bool,
    /// Ainda existe o arquivo do Cofre antigo do Excalibur, esperando migração.
    pub cofre_antigo: bool,
}

#[tauri::command]
pub fn bainha_status(st: State<'_, AppState>) -> Status {
    let b = &st.bainha;
    let a = arquivos();
    let limite = prefs(b).bloqueio_min * 60;
    let aberta = b.sessao.lock().map(|g| g.as_ref().is_some_and(|s| agora().saturating_sub(s.ultimo_uso) <= limite)).unwrap_or(false);
    Status {
        existe: a.conta.exists(),
        aberta,
        pede_secret_key: a.conta.exists() && conta::ler_dispositivo(&a.dispositivo).is_none(),
        cofre_antigo: super::migrar::arquivo_antigo().exists(),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoMigracao {
    pub itens: usize,
    pub segredos: usize,
}

/// Traz o Cofre antigo (`.vault.enc`) para o Cofre novo aberto: entradas viram Logins no primeiro cofre,
/// segredos nomeados vão para o cofre oculto (sem sobrescrever os que já existem). O arquivo antigo é
/// renomeado para `.vault.enc.migrado` (não é apagado).
#[tauri::command]
pub async fn bainha_migrar_cofre(st: State<'_, AppState>, senha: String) -> Result<ResultadoMigracao, String> {
    com_sessao(&st.bainha, |_| Ok(()))?;
    let senha = Zeroizing::new(senha);
    let antigo = tauri::async_runtime::spawn_blocking(move || super::migrar::abrir(&super::migrar::arquivo_antigo(), &senha)).await.map_err(es)??;
    let r = alterar(&st.bainha, |d| {
        let cofre = d.cofres.first().map(|c| c.id.clone()).ok_or("A conta não tem cofres.")?;
        Ok(super::migrar::aplicar(d, antigo, &cofre, novo_id, agora()))
    })?;
    super::migrar::marcar_migrado()?;
    Ok(ResultadoMigracao { itens: r.0, segredos: r.1 })
}

#[tauri::command]
pub async fn bainha_criar(st: State<'_, AppState>, mestra: String) -> Result<String, String> {
    let b = &st.bainha;
    let mestra = Zeroizing::new(mestra);
    let t = agora();
    let (s, sk) = tauri::async_runtime::spawn_blocking(move || conta::criar(&arquivos(), &mestra, model::dados_iniciais(&novo_id(), t), t)).await.map_err(es)??;
    *b.sessao.lock().map_err(es)? = Some(s);
    Ok(sk)
}

#[tauri::command]
pub async fn bainha_desbloquear(app: AppHandle, st: State<'_, AppState>, mestra: String, secret_key: Option<String>) -> Result<(), String> {
    let b = &st.bainha;
    let mestra = Zeroizing::new(mestra);
    let sk = secret_key.map(Zeroizing::new);
    let mut s = tauri::async_runtime::spawn_blocking(move || conta::abrir(&arquivos(), &mestra, sk.as_deref().map(|x| x.as_str()), agora())).await.map_err(es)??;
    if model::limpar_lixeira(&mut s.dados, agora()) > 0 {
        s.gravar(&arquivos().conta)?;
    }
    *b.sessao.lock().map_err(es)? = Some(s);
    crate::arauto_rede::retomar(&app); // servidor do Arauto que a pessoa deixou ligado (#254)
    Ok(())
}

#[tauri::command]
pub fn bainha_bloquear(st: State<'_, AppState>) {
    let b = &st.bainha;
    if let Ok(mut g) = b.sessao.lock() {
        *g = None;
    }
}

#[tauri::command]
pub async fn bainha_trocar_senha(st: State<'_, AppState>, atual: String, nova: String) -> Result<(), String> {
    let b = &st.bainha;
    let (atual, nova) = (Zeroizing::new(atual), Zeroizing::new(nova));
    // Argon2 roda duas vezes (conferir + derivar nova): fora da thread da interface, mas com o lock
    let mut g = b.sessao.lock().map_err(es)?;
    let s = g.as_mut().ok_or("Cofre bloqueado")?;
    conta::trocar_mestra(&arquivos(), s, &atual, &nova)
}

/// Kit de Emergência: devolve a Secret Key depois de conferir a senha mestra.
#[tauri::command]
pub async fn bainha_kit(st: State<'_, AppState>, mestra: String) -> Result<String, String> {
    let b = &st.bainha;
    com_sessao(b, |_| Ok(()))?;
    let mestra = Zeroizing::new(mestra);
    tauri::async_runtime::spawn_blocking(move || {
        let a = arquivos();
        conta::conferir(&a, &mestra).map_err(|_| "Senha mestra incorreta.".to_string())?;
        conta::ler_dispositivo(&a.dispositivo).map(|k| super::chave::formatar(&k)).ok_or_else(|| "Secret Key não encontrada.".to_string())
    })
    .await
    .map_err(es)?
}

// ---------- cofres ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CofreInfo {
    #[serde(flatten)]
    pub cofre: Cofre,
    pub itens: usize,
}

#[tauri::command]
pub fn bainha_cofres(st: State<'_, AppState>) -> Result<Vec<CofreInfo>, String> {
    let b = &st.bainha;
    com_sessao(b, |s| {
        Ok(s.dados.cofres.iter().map(|c| CofreInfo { cofre: c.clone(), itens: s.dados.itens.iter().filter(|i| i.cofre == c.id && i.estado == Estado::Ativo).count() }).collect())
    })
}

#[tauri::command]
pub fn bainha_cofre_salvar(st: State<'_, AppState>, cofre: Cofre) -> Result<String, String> {
    let b = &st.bainha;
    let nome = cofre.nome.trim().to_string();
    if nome.is_empty() {
        return Err("Dê um nome ao cofre.".into());
    }
    alterar(b, |d| match d.cofres.iter_mut().find(|c| c.id == cofre.id && !cofre.id.is_empty()) {
        Some(c) => {
            c.nome = nome;
            c.descricao = cofre.descricao.trim().to_string();
            Ok(c.id.clone())
        }
        None => {
            let id = novo_id();
            d.cofres.push(Cofre { id: id.clone(), nome, descricao: cofre.descricao.trim().to_string(), criado: agora() });
            Ok(id)
        }
    })
}

#[tauri::command]
pub fn bainha_cofre_excluir(st: State<'_, AppState>, id: String) -> Result<(), String> {
    let b = &st.bainha;
    alterar(b, |d| {
        if d.itens.iter().any(|i| i.cofre == id) {
            return Err("Mova ou apague os itens do cofre antes (inclusive arquivados e excluídos).".into());
        }
        if d.cofres.len() <= 1 {
            return Err("A conta precisa de pelo menos um cofre.".into());
        }
        d.cofres.retain(|c| c.id != id);
        Ok(())
    })
}

// ---------- itens ----------

#[tauri::command]
pub fn bainha_itens(st: State<'_, AppState>) -> Result<Vec<Resumo>, String> {
    let b = &st.bainha;
    com_sessao(b, |s| Ok(s.dados.itens.iter().map(Item::resumo).collect()))
}

#[tauri::command]
pub fn bainha_item(st: State<'_, AppState>, id: String) -> Result<Detalhe, String> {
    let b = &st.bainha;
    com_sessao(b, |s| achar(&s.dados, &id).map(Item::detalhe))
}

#[tauri::command]
pub fn bainha_modelo(categoria: Categoria) -> Vec<model::Campo> {
    model::modelo(categoria)
}

#[tauri::command]
pub fn bainha_item_salvar(st: State<'_, AppState>, item: Item) -> Result<String, String> {
    let b = &st.bainha;
    alterar(b, |d| {
        if !d.cofres.iter().any(|c| c.id == item.cofre) {
            return Err("Cofre inexistente.".into());
        }
        let pos = if item.id.is_empty() { None } else { Some(d.itens.iter().position(|i| i.id == item.id).ok_or("Item não encontrado.")?) };
        let novo = model::aplicar_edicao(pos.map(|p| &d.itens[p]), item, &novo_id(), agora())?;
        let id = novo.id.clone();
        match pos {
            Some(p) => d.itens[p] = novo,
            None => d.itens.push(novo),
        }
        Ok(id)
    })
}

#[tauri::command]
pub fn bainha_item_estado(st: State<'_, AppState>, id: String, estado: Estado) -> Result<(), String> {
    let b = &st.bainha;
    alterar(b, |d| {
        let i = d.itens.iter_mut().find(|i| i.id == id).ok_or("Item não encontrado.")?;
        model::mudar_estado(i, estado, agora());
        Ok(())
    })
}

#[tauri::command]
pub fn bainha_item_favorito(st: State<'_, AppState>, id: String, favorito: bool) -> Result<(), String> {
    let b = &st.bainha;
    alterar(b, |d| {
        let i = d.itens.iter_mut().find(|i| i.id == id).ok_or("Item não encontrado.")?;
        i.favorito = favorito;
        Ok(())
    })
}

#[tauri::command]
pub fn bainha_item_mover(st: State<'_, AppState>, id: String, cofre: String) -> Result<(), String> {
    let b = &st.bainha;
    alterar(b, |d| {
        if !d.cofres.iter().any(|c| c.id == cofre) {
            return Err("Cofre inexistente.".into());
        }
        let i = d.itens.iter_mut().find(|i| i.id == id).ok_or("Item não encontrado.")?;
        i.cofre = cofre;
        i.alterado = agora();
        Ok(())
    })
}

/// Apaga de vez (só itens já na lixeira).
#[tauri::command]
pub fn bainha_item_apagar(st: State<'_, AppState>, id: String) -> Result<(), String> {
    let b = &st.bainha;
    alterar(b, |d| {
        let i = achar(d, &id)?;
        if i.estado != Estado::Excluido {
            return Err("Mova o item para Excluídos antes de apagar de vez.".into());
        }
        d.itens.retain(|i| i.id != id);
        Ok(())
    })
}

#[tauri::command]
pub fn bainha_esvaziar_lixeira(st: State<'_, AppState>) -> Result<usize, String> {
    let b = &st.bainha;
    alterar(b, |d| {
        let n = d.itens.len();
        d.itens.retain(|i| i.estado != Estado::Excluido);
        Ok(n - d.itens.len())
    })
}

/// Valor de um campo secreto, por ação explícita (botão "Mostrar" ou edição).
#[tauri::command]
pub fn bainha_revelar(st: State<'_, AppState>, id: String, campo: String) -> Result<String, String> {
    let b = &st.bainha;
    com_sessao(b, |s| achar(&s.dados, &id)?.campo(&campo).map(|c| c.valor.clone()).ok_or_else(|| "Campo não encontrado.".to_string()))
}

#[tauri::command]
pub fn bainha_revelar_historico(st: State<'_, AppState>, id: String, indice: usize) -> Result<String, String> {
    let b = &st.bainha;
    com_sessao(b, |s| achar(&s.dados, &id)?.historico.get(indice).map(|h| h.valor.clone()).ok_or_else(|| "Entrada não encontrada.".to_string()))
}

/// Copia para a área de transferência e limpa depois de N segundos, se ninguém tiver trocado o conteúdo.
fn copiar_texto(texto: String, segundos: u64) -> Result<(), String> {
    let texto = Zeroizing::new(texto);
    crate::utils::mark_sensitive(&texto); // fora do histórico da área de transferência do Merlim
    arboard::Clipboard::new().and_then(|mut c| c.set_text(texto.as_str())).map_err(|e| format!("Área de transferência indisponível: {e}"))?;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(segundos));
        if let Ok(mut c) = arboard::Clipboard::new() {
            if c.get_text().map(|t| t == *texto).unwrap_or(false) {
                let _ = c.clear();
            }
        }
    });
    Ok(())
}

#[tauri::command]
pub fn bainha_copiar(st: State<'_, AppState>, id: String, campo: String) -> Result<u64, String> {
    let b = &st.bainha;
    let seg = prefs(b).area_seg;
    let v = com_sessao(b, |s| {
        let i = achar(&s.dados, &id)?;
        if campo == "totp" {
            let t = totp::parse(i.totp().ok_or("Este item não tem senha de uso único.")?)?;
            return Ok(totp::code(&t, agora()).0);
        }
        i.campo(&campo).map(|c| c.valor.clone()).ok_or_else(|| "Campo não encontrado.".to_string())
    })?;
    if v.is_empty() {
        return Err("Campo vazio.".into());
    }
    copiar_texto(v, seg)?;
    Ok(seg)
}

/// Copia um texto (senha recém-gerada) com a mesma limpeza automática.
#[tauri::command]
pub fn bainha_copiar_texto(st: State<'_, AppState>, texto: String) -> Result<u64, String> {
    let b = &st.bainha;
    let seg = prefs(b).area_seg;
    if texto.is_empty() {
        return Err("Nada para copiar.".into());
    }
    copiar_texto(texto, seg)?;
    Ok(seg)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodigoTotp {
    pub codigo: String,
    pub restante: u64,
    pub periodo: u64,
}

#[tauri::command]
pub fn bainha_totp(st: State<'_, AppState>, id: String) -> Result<CodigoTotp, String> {
    let b = &st.bainha;
    com_sessao(b, |s| {
        let t = totp::parse(achar(&s.dados, &id)?.totp().ok_or("Sem senha de uso único.")?)?;
        let (codigo, restante) = totp::code(&t, agora());
        Ok(CodigoTotp { codigo, restante, periodo: t.period })
    })
}

// ---------- gerador ----------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PedidoGerador {
    pub modo: String,
    #[serde(default)]
    pub tamanho: usize,
    #[serde(default)]
    pub digitos: bool,
    #[serde(default)]
    pub simbolos: bool,
    #[serde(default)]
    pub palavras: usize,
    #[serde(default)]
    pub separador: String,
    #[serde(default)]
    pub maiusculas: bool,
}

#[derive(Serialize)]
pub struct Gerada {
    pub valor: String,
    pub bits: f64,
}

#[tauri::command]
pub fn bainha_gerar(pedido: PedidoGerador) -> Result<Gerada, String> {
    let modo = match pedido.modo.as_str() {
        "aleatoria" => Modo::Aleatoria { tamanho: pedido.tamanho, digitos: pedido.digitos, simbolos: pedido.simbolos },
        "memoravel" => Modo::Memoravel { palavras: pedido.palavras, separador: pedido.separador, maiusculas: pedido.maiusculas },
        "pin" => Modo::Pin { tamanho: pedido.tamanho },
        _ => return Err("Modo desconhecido.".into()),
    };
    let g = gen::gerar(&modo, &mut Os)?;
    Ok(Gerada { valor: g.valor, bits: (g.bits * 10.0).round() / 10.0 })
}

// ---------- Sentinela ----------

#[tauri::command]
pub fn bainha_sentinela(st: State<'_, AppState>) -> Result<Relatorio, String> {
    let b = &st.bainha;
    com_sessao(b, |s| Ok(sentinela::analisar(&s.dados, agora())))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Vazamento {
    pub item: String,
    pub titulo: String,
    pub vezes: u64,
}

/// Consulta o Have I Been Pwned com k-anonimato: só os 5 primeiros caracteres do SHA-1 de cada senha
/// saem da máquina (com `Add-Padding`). Só roda quando o usuário clica — nunca em segundo plano.
#[tauri::command]
pub async fn bainha_vazamentos(st: State<'_, AppState>) -> Result<Vec<Vazamento>, String> {
    let b = &st.bainha;
    let alvos: Vec<(String, String, String, String)> = com_sessao(b, |s| {
        Ok(s.dados
            .itens
            .iter()
            .filter(|i| i.estado == Estado::Ativo)
            .filter_map(|i| {
                i.senha().map(|p| {
                    let (pre, suf) = sentinela::hibp_partes(p);
                    (i.id.clone(), i.titulo.clone(), pre, suf)
                })
            })
            .collect())
    })?;
    let cli = reqwest::Client::builder().timeout(std::time::Duration::from_secs(20)).user_agent("Cofre (Excalibur)").build().map_err(es)?;
    let mut cache: std::collections::HashMap<String, String> = Default::default();
    let mut out = vec![];
    for (id, titulo, pre, suf) in alvos {
        if !cache.contains_key(&pre) {
            let r = cli
                .get(format!("https://api.pwnedpasswords.com/range/{pre}"))
                .header("Add-Padding", "true")
                .send()
                .await
                .map_err(|e| format!("Não foi possível consultar o serviço de vazamentos: {e}"))?;
            if !r.status().is_success() {
                return Err(format!("O serviço de vazamentos respondeu {}.", r.status()));
            }
            cache.insert(pre.clone(), r.text().await.map_err(es)?);
        }
        let vezes = sentinela::hibp_contagem(&cache[&pre], &suf);
        if vezes > 0 {
            out.push(Vazamento { item: id, titulo, vezes });
        }
    }
    out.sort_by_key(|v| std::cmp::Reverse(v.vezes));
    Ok(out)
}

// ---------- importar / exportar ----------

#[derive(Serialize)]
pub struct ResultadoImportacao {
    pub importados: usize,
    pub ignorados: usize,
}

/// O texto vem de um `<input type=file>` (o arquivo nunca é lido por caminho vindo da UI).
#[tauri::command]
pub fn bainha_importar(st: State<'_, AppState>, texto: String, cofre: String) -> Result<ResultadoImportacao, String> {
    let b = &st.bainha;
    let texto = Zeroizing::new(texto);
    let imp = csvio::importar(&texto)?;
    alterar(b, |d| {
        if !d.cofres.iter().any(|c| c.id == cofre) {
            return Err("Cofre inexistente.".into());
        }
        let t = agora();
        let n = imp.itens.len();
        for mut i in imp.itens {
            i.cofre = cofre.clone();
            let estado = i.estado;
            let mut novo = model::aplicar_edicao(None, i, &novo_id(), t)?;
            novo.estado = estado;
            d.itens.push(novo);
        }
        Ok(ResultadoImportacao { importados: n, ignorados: imp.ignoradas })
    })
}

/// Exporta CSV **em texto claro** depois de conferir a senha mestra. Devolve quantos itens saíram.
#[tauri::command]
pub async fn bainha_exportar_csv(st: State<'_, AppState>, caminho: String, mestra: String) -> Result<usize, String> {
    let b = &st.bainha;
    let destino = caminho::saida(&caminho, &crate::contas::raiz(), &pasta())?;
    crate::arvore::permite(&destino, true)?;
    let mestra = Zeroizing::new(mestra);
    tauri::async_runtime::spawn_blocking(move || conta::conferir(&arquivos(), &mestra)).await.map_err(es)?.map_err(|_| "Senha mestra incorreta.".to_string())?;
    let (csv, n) = com_sessao(b, |s| Ok(csvio::exportar(&s.dados.itens)))?;
    let csv = Zeroizing::new(csv);
    conta::gravar_atomico(&destino, csv.as_bytes())?;
    Ok(n)
}

/// Cópia do arquivo cifrado (inútil sem senha mestra + Secret Key).
#[tauri::command]
pub fn bainha_backup(st: State<'_, AppState>, caminho: String) -> Result<(), String> {
    let b = &st.bainha;
    com_sessao(b, |_| Ok(()))?;
    let destino = caminho::saida(&caminho, &crate::contas::raiz(), &pasta())?;
    crate::arvore::permite(&destino, true)?;
    let bytes = std::fs::read(arquivos().conta).map_err(es)?;
    conta::gravar_atomico(&destino, &bytes)
}

// ---------- preferências ----------

#[tauri::command]
pub fn bainha_prefs(st: State<'_, AppState>) -> Prefs {
    let b = &st.bainha;
    prefs(b)
}

#[tauri::command]
pub fn bainha_prefs_salvar(st: State<'_, AppState>, prefs: Prefs) -> Result<(), String> {
    let b = &st.bainha;
    let p = Prefs { bloqueio_min: prefs.bloqueio_min.clamp(1, 240), area_seg: prefs.area_seg.clamp(10, 300) };
    std::fs::create_dir_all(pasta()).map_err(es)?;
    conta::gravar_atomico(&pasta().join("prefs.json"), &serde_json::to_vec_pretty(&p).map_err(es)?)?;
    *b.prefs.lock().map_err(es)? = Some(p);
    Ok(())
}
