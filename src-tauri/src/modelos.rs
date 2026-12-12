//! Nova › Configurar: modelos grátis que rodam neste computador (Ollama) e provedores por API.
//! Baixar, remover e iniciar o Ollama só acontecem quando o usuário clica. A chave de API fica no Cofre,
//! uma por endereço: trocar de provedor nunca manda a chave de um para o outro.

use crate::bainha::comandos as segredos;
use crate::settings;
use crate::state::AppState;
use futures_util::StreamExt;
use once_cell::sync::Lazy;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

const OLLAMA: &str = "http://127.0.0.1:11434";
static BAIXANDO: Lazy<Mutex<HashMap<String, Arc<AtomicBool>>>> = Lazy::new(|| Mutex::new(HashMap::new()));

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn cliente() -> Result<reqwest::Client, String> {
    reqwest::Client::builder().no_proxy().connect_timeout(std::time::Duration::from_secs(3)).build().map_err(es)
}

/// "qwen3:4b", "usuario/modelo:tag". Nada de endereço de outro servidor (que o Ollama também aceitaria).
pub fn nome_valido(s: &str) -> bool {
    let partes: Vec<&str> = s.split('/').collect();
    s.len() <= 100
        && partes.len() <= 2
        && !(partes.len() == 2 && partes[0].contains(['.', ':']))
        && partes.iter().all(|p| p.starts_with(|c: char| c.is_ascii_alphanumeric()) && p.chars().all(|c| c.is_ascii_alphanumeric() || "._-:".contains(c)))
}

/// Nome do segredo da chave de API daquele endereço (esquema + servidor + porta).
pub fn nome_chave(endpoint: &str) -> Option<String> {
    let u = url::Url::parse(endpoint).ok()?;
    Some(format!("ai_api_key@{}", u.origin().ascii_serialization()))
}

pub fn chave(state: &AppState, endpoint: &str) -> Option<String> {
    segredos::segredo(state, &nome_chave(endpoint)?).ok().flatten()
}

/// Cabeçalhos da lista de modelos (a da Anthropic não aceita Bearer).
pub fn autenticar(req: reqwest::RequestBuilder, endpoint: &str, k: &str) -> reqwest::RequestBuilder {
    if crate::claude::e_claude(endpoint) { crate::claude::autenticar(req, k) } else { req.bearer_auth(k) }
}

#[derive(Serialize)]
pub struct Local {
    pub instalado: bool,
    pub ligado: bool,
    /// nome e tamanho em bytes
    pub modelos: Vec<(String, u64)>,
    pub baixando: Vec<String>,
}

fn binario() -> Option<&'static str> {
    ["/opt/homebrew/bin/ollama", "/usr/local/bin/ollama", "/Applications/Ollama.app/Contents/Resources/ollama"].into_iter().find(|p| std::path::Path::new(p).exists())
}

#[tauri::command]
pub async fn ai_local() -> Result<Local, String> {
    let baixando = BAIXANDO.lock().map(|m| m.keys().cloned().collect()).unwrap_or_default();
    let r = cliente()?.get(format!("{OLLAMA}/api/tags")).timeout(std::time::Duration::from_secs(4)).send().await;
    let Ok(r) = r else { return Ok(Local { instalado: binario().is_some(), ligado: false, modelos: vec![], baixando }) };
    let v: Value = r.json().await.unwrap_or(Value::Null);
    let modelos = v["models"].as_array().map(|a| a.iter().filter_map(|m| Some((m["name"].as_str()?.to_string(), m["size"].as_u64().unwrap_or(0)))).collect()).unwrap_or_default();
    Ok(Local { instalado: true, ligado: true, modelos, baixando })
}

/// Liga o Ollama já instalado.
#[tauri::command]
pub fn ai_local_ligar() -> Result<(), String> {
    let b = binario().ok_or("O Ollama não está instalado.")?;
    std::process::Command::new(b).arg("serve").stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().map(|_| ()).map_err(es)
}

/// Baixa um modelo pelo Ollama; o andamento sai em `ai-baixa` {modelo, feito, total, fim, erro}.
#[tauri::command]
pub async fn ai_local_baixar(app: AppHandle, modelo: String) -> Result<(), String> {
    if !nome_valido(&modelo) {
        return Err("Nome de modelo inválido.".into());
    }
    let parar = Arc::new(AtomicBool::new(false));
    {
        let mut m = BAIXANDO.lock().map_err(es)?;
        if m.contains_key(&modelo) {
            return Err("Esse modelo já está baixando.".into());
        }
        m.insert(modelo.clone(), parar.clone());
    }
    let r = puxar(&app, &modelo, &parar).await;
    if let Ok(mut m) = BAIXANDO.lock() {
        m.remove(&modelo);
    }
    let _ = app.emit_to("ui", "ai-baixa", json!({ "modelo": modelo, "fim": true, "erro": r.as_ref().err() }));
    r
}

async fn puxar(app: &AppHandle, modelo: &str, parar: &AtomicBool) -> Result<(), String> {
    let r = cliente()?.post(format!("{OLLAMA}/api/pull")).json(&json!({ "model": modelo, "stream": true })).send().await.map_err(|_| "O Ollama não está ligado.".to_string())?;
    let mut corpo = r.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    let mut camadas: HashMap<String, (u64, u64)> = HashMap::new();
    let mut ultimo = std::time::Instant::now();
    let mut pronto = false;
    while let Some(p) = corpo.next().await {
        if parar.load(Ordering::Relaxed) {
            return Err("Download cancelado.".into()); // soltar a conexão interrompe o Ollama; ele retoma de onde parou
        }
        buf.extend_from_slice(&p.map_err(|_| "A conexão caiu durante o download.".to_string())?);
        while let Some(i) = buf.iter().position(|&b| b == b'\n') {
            let linha: Vec<u8> = buf.drain(..=i).collect();
            let Ok(v) = serde_json::from_slice::<Value>(&linha) else { continue };
            if let Some(e) = v["error"].as_str() {
                return Err(e.chars().take(200).collect());
            }
            pronto |= v["status"] == "success";
            if let (Some(d), Some(t)) = (v["digest"].as_str(), v["total"].as_u64()) {
                camadas.insert(d.into(), (v["completed"].as_u64().unwrap_or(0), t));
            }
        }
        if ultimo.elapsed().as_millis() > 400 {
            ultimo = std::time::Instant::now();
            let (feito, total) = camadas.values().fold((0, 0), |a, c| (a.0 + c.0, a.1 + c.1));
            let _ = app.emit_to("ui", "ai-baixa", json!({ "modelo": modelo, "feito": feito, "total": total }));
        }
    }
    if pronto { Ok(()) } else { Err("O download terminou antes da hora. Tente de novo: ele continua de onde parou.".into()) }
}

#[tauri::command]
pub fn ai_local_cancelar(modelo: String) {
    if let Some(p) = BAIXANDO.lock().ok().and_then(|m| m.get(&modelo).cloned()) {
        p.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
pub async fn ai_local_remover(modelo: String) -> Result<(), String> {
    if !nome_valido(&modelo) {
        return Err("Nome de modelo inválido.".into());
    }
    let r = cliente()?.delete(format!("{OLLAMA}/api/delete")).json(&json!({ "model": modelo })).send().await.map_err(|_| "O Ollama não está ligado.".to_string())?;
    if r.status().is_success() { Ok(()) } else { Err("O Ollama não conseguiu remover o modelo.".into()) }
}

/// Liga um provedor: confere a chave (lista de modelos) e só então grava. Chave vazia = manter a que já está no Cofre.
/// Devolve os modelos do provedor.
#[tauri::command]
pub async fn ai_provedor(app: AppHandle, state: State<'_, AppState>, endpoint: String, chave_api: String, modelo: String) -> Result<Vec<String>, String> {
    let endpoint = endpoint.trim().trim_end_matches('/').to_string();
    let u = url::Url::parse(&endpoint).map_err(|_| "Endereço inválido.".to_string())?;
    let local = crate::ai::is_local(&endpoint);
    if u.scheme() != "https" && !(local && u.scheme() == "http") {
        return Err("Use um endereço https:// (a chave não pode viajar aberta).".into());
    }
    let digitada = chave_api.trim().to_string();
    let k = if digitada.is_empty() { chave(&state, &endpoint) } else { Some(digitada.clone()) };
    if k.is_none() && !local {
        return Err("Cole a chave de API deste provedor. Se já tinha salvo, abra o Cofre primeiro.".into());
    }
    let mut req = reqwest::Client::builder().connect_timeout(std::time::Duration::from_secs(8)).redirect(reqwest::redirect::Policy::none()).build().map_err(es)?.get(format!("{endpoint}/models")).timeout(std::time::Duration::from_secs(15));
    if let Some(k) = &k {
        req = autenticar(req, &endpoint, k);
    }
    let r = req.send().await.map_err(|_| "Não foi possível falar com o provedor.".to_string())?;
    match r.status().as_u16() {
        200..=299 => {}
        401 | 403 => return Err("O provedor recusou a chave.".into()),
        c => return Err(format!("O provedor respondeu {c}.")),
    }
    let v: Value = r.json().await.unwrap_or(Value::Null);
    let modelos: Vec<String> = v["data"].as_array().map(|a| a.iter().filter_map(|m| m["id"].as_str()).map(|s| s.trim_start_matches("models/").to_string()).collect()).unwrap_or_default();
    if !digitada.is_empty() {
        segredos::definir_segredo(&state, &nome_chave(&endpoint).ok_or("Endereço inválido.")?, &digitada).map_err(|e| format!("A chave fica guardada no Cofre: {e}"))?;
    }
    // com o Claude, o modelo sugerido já fica escolhido: a Nova responde logo depois de conectar
    let sugerido = if crate::claude::e_claude(&endpoint) { modelos.iter().find(|m| *m == crate::claude::PADRAO) } else { None };
    let modelo = if modelo.trim().is_empty() { sugerido.cloned().unwrap_or_default() } else { modelo.trim().to_string() };
    settings::settings_set(app, json!({ "ai_endpoint": endpoint, "ai_model": modelo }))?;
    Ok(modelos)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nomes_de_modelo() {
        for ok in ["qwen3:4b", "llama3.2:3b", "fulano/modelo-x:latest"] {
            assert!(nome_valido(ok), "{ok}");
        }
        for ruim in ["", "../x", "evil.com/a/b", "evil.com/b", "host:80/b", "a b", "-x", "a;rm"] {
            assert!(!nome_valido(ruim), "{ruim}");
        }
    }

    #[test]
    fn chave_presa_ao_endereco() {
        assert_eq!(nome_chave("https://api.openai.com/v1"), nome_chave("https://api.openai.com/v1/"));
        assert_ne!(nome_chave("https://api.openai.com/v1"), nome_chave("https://api.openai.com.golpe.net/v1"));
        assert_eq!(nome_chave("x"), None);
    }
}
