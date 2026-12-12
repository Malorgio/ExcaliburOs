//! AI Star (backend): conversa em streaming com qualquer endpoint compatível com a API
//! `/v1/chat/completions` (Ollama local por padrão). Sem endpoint ativo, o app segue funcionando.
//! O contexto enviado é sempre o que o usuário autorizou na UI; o Cofre nunca é lido aqui,
//! exceto a chave de API opcional do próprio provedor.

use crate::state::AppState;
use crate::{claude, db, settings};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

const MAX_CTX_CHARS: usize = 12_000;
const HISTORY_LIMIT: usize = 24;

#[derive(Deserialize, Serialize, Clone)]
pub struct CtxItem {
    pub label: String,
    pub text: String,
}

#[derive(Serialize)]
pub struct AiStatus {
    pub endpoint: String,
    pub model: String,
    /// true somente quando o endpoint é loopback: os dados não saem do computador.
    pub local: bool,
    pub reachable: bool,
    pub models: Vec<String>,
    pub error: Option<String>,
}

pub(crate) fn is_local(endpoint: &str) -> bool {
    url::Url::parse(endpoint)
        .ok()
        .and_then(|u| u.host_str().map(|h| matches!(h, "localhost" | "127.0.0.1" | "[::1]" | "::1")))
        .unwrap_or(false)
}

/// Chave do provedor em uso (nenhuma para modelos deste computador).
fn api_key(state: &AppState, endpoint: &str) -> Option<String> {
    crate::modelos::chave(state, endpoint)
}

/// Modelos locais que "pensam" antes de responder levam minutos num Mac comum, sem acertar mais (decisão #71).
fn sem_pensar(body: &mut Value, endpoint: &str) {
    if is_local(endpoint) {
        body["reasoning_effort"] = json!("none");
    }
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder().connect_timeout(std::time::Duration::from_secs(5)).build().map_err(es)
}

#[tauri::command]
pub async fn ai_status(app: AppHandle, state: State<'_, AppState>) -> Result<AiStatus, String> {
    let s = settings::load(&app);
    let endpoint = s.ai_endpoint.trim_end_matches('/').to_string();
    let mut req = client()?.get(format!("{endpoint}/models")).timeout(std::time::Duration::from_secs(3));
    if let Some(k) = api_key(&state, &endpoint) {
        req = crate::modelos::autenticar(req, &endpoint, &k);
    }
    let mut out = AiStatus { local: is_local(&endpoint), endpoint, model: s.ai_model, reachable: false, models: vec![], error: None };
    match req.send().await {
        Ok(r) if r.status().is_success() => {
            out.reachable = true;
            let v: Value = r.json().await.unwrap_or(Value::Null);
            out.models = v["data"].as_array().map(|a| a.iter().filter_map(|m| m["id"].as_str().map(|s| s.trim_start_matches("models/").to_string())).collect()).unwrap_or_default();
        }
        Ok(r) => out.error = Some(format!("O endpoint respondeu HTTP {}", r.status())),
        Err(e) => out.error = Some(format!("Sem conexão com o provedor de IA: {e}")),
    }
    Ok(out)
}

/// Prompt de sistema + um exemplo de apresentação. Modelos pequenos confundiam "assistente do Excalibur"
/// com "eu sou o Excalibur"; o exemplo fixa a identidade melhor que só a instrução.
pub fn identity_messages() -> Vec<Value> {
    vec![
        json!({"role": "system", "content": SYSTEM_PROMPT}),
        json!({"role": "user", "content": "Quem é você?"}),
        json!({"role": "assistant", "content": "Sou a Nova, a assistente de IA do Excalibur. Posso ajudar a escrever, resumir, explicar e organizar ideias. Como posso ajudar?"}),
        json!({"role": "user", "content": "Você é o Excalibur?"}),
        json!({"role": "assistant", "content": "Não. Eu sou a Nova, a assistente de IA. O Excalibur é o sistema onde eu funciono."}),
    ]
}

pub const SYSTEM_PROMPT: &str = "Seu nome é Nova. Você é uma assistente de IA, no feminino. \
O Excalibur é o sistema (um desktop de produtividade) onde você funciona: você NÃO é o Excalibur e nunca se apresenta como Excalibur. \
Quando perguntarem quem você é, responda que é a Nova, assistente do Excalibur. \
Responda em português do Brasil, com Markdown quando útil. \
Use somente o contexto fornecido pelo usuário quando ele existir e diga quando algo não estiver nele.";

fn build_messages(app: &AppHandle, conv: i64) -> Result<Vec<Value>, String> {
    let history = db::conv_messages(app.clone(), conv)?;
    let mut msgs: Vec<Value> = identity_messages();
    // contexto (autorizado pelo usuário) da última mensagem do usuário
    if let Some(last_user) = history.iter().rev().find(|m| m.role == "user") {
        if let Some(refs) = &last_user.refs {
            if let Ok(items) = serde_json::from_str::<Vec<CtxItem>>(refs) {
                let mut block = String::from("Contexto autorizado pelo usuário:\n");
                for it in items {
                    let t: String = it.text.chars().take(MAX_CTX_CHARS).collect();
                    block.push_str(&format!("\n### {}\n{}\n", it.label, t));
                }
                msgs.push(json!({"role": "system", "content": block}));
            }
        }
    }
    let start = history.len().saturating_sub(HISTORY_LIMIT);
    for m in &history[start..] {
        msgs.push(json!({"role": m.role, "content": m.content}));
    }
    Ok(msgs)
}

/// Envia (ou, com `content = None`, regenera) e transmite a resposta via eventos
/// `ai-chunk` e `ai-done`.
#[tauri::command]
pub async fn ai_send(
    app: AppHandle,
    state: State<'_, AppState>,
    conv: i64,
    content: Option<String>,
    context: Option<Vec<CtxItem>>,
    model: Option<String>,
) -> Result<(), String> {
    let s = settings::load(&app);
    let model = model.filter(|m| !m.is_empty()).unwrap_or(s.ai_model.clone());
    if model.is_empty() {
        return Err("Nenhum modelo selecionado. Na Nova, toque em Configurar.".into());
    }
    if state.ai_jobs.lock().map_err(es)?.contains_key(&conv.to_string()) {
        return Err("Já existe uma resposta sendo gerada nesta conversa.".into());
    }
    if let Some(text) = content.as_deref().filter(|t| !t.trim().is_empty()) {
        let refs = context.filter(|c| !c.is_empty()).map(|c| serde_json::to_string(&c).unwrap_or_default());
        db::msg_add(&app, conv, "user", text, refs.as_deref())?;
        let first: String = text.chars().take(40).collect();
        let convs = db::conv_list(app.clone())?;
        if convs.iter().any(|c| c.id == conv && c.title == "Nova conversa") {
            db::conv_rename(app.clone(), conv, first)?;
        }
    }
    let messages = build_messages(&app, conv)?;
    let (url, body) = pedido(&s.ai_endpoint, &model, &messages, None);
    let key = api_key(&state, &s.ai_endpoint);
    precisa_de_chave(&s.ai_endpoint, &key)?;
    let cancel = Arc::new(AtomicBool::new(false));
    state.ai_jobs.lock().map_err(es)?.insert(conv.to_string(), cancel.clone());
    tauri::async_runtime::spawn(run(app, conv, url, body, key, cancel));
    Ok(())
}

#[tauri::command]
pub fn ai_cancel(state: State<'_, AppState>, conv: i64) {
    if let Ok(j) = state.ai_jobs.lock() {
        if let Some(flag) = j.get(&conv.to_string()) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

async fn run(app: AppHandle, conv: i64, url: String, body: Value, key: Option<String>, cancel: Arc<AtomicBool>) {
    let (full, err) = match stream(&app, conv, &url, body, key, &cancel).await {
        Ok(t) => (t, None),
        Err((t, e)) => (t, Some(e)),
    };
    let id = if full.trim().is_empty() { None } else { db::msg_add(&app, conv, "assistant", &full, None).ok() };
    {
        use tauri::Manager;
        if let Ok(mut j) = app.state::<AppState>().ai_jobs.lock() {
            j.remove(&conv.to_string());
        }
    }
    let _ = app.emit("ai-done", json!({"conv": conv, "id": id, "error": err, "cancelled": cancel.load(Ordering::Relaxed)}));
}

/// Endereço e corpo do pedido. O Claude tem API própria; os demais provedores (e o Ollama) usam o formato OpenAI.
/// Com ferramentas é uma rodada do agente (resposta inteira); sem elas, conversa transmitida.
fn pedido(endpoint: &str, model: &str, msgs: &[Value], tools: Option<&Value>) -> (String, Value) {
    let base = endpoint.trim_end_matches('/');
    if claude::e_claude(endpoint) {
        return (format!("{base}/messages"), claude::corpo(model, msgs, tools.unwrap_or(&Value::Null), tools.is_none()));
    }
    let mut body = match tools {
        Some(t) => json!({"model": model, "messages": msgs, "tools": t, "tool_choice": "auto", "stream": false, "temperature": 0.2}),
        None => json!({"model": model, "messages": msgs, "stream": true}),
    };
    sem_pensar(&mut body, endpoint);
    (format!("{base}/chat/completions"), body)
}

fn precisa_de_chave(endpoint: &str, key: &Option<String>) -> Result<(), String> {
    if key.is_none() && claude::e_claude(endpoint) {
        return Err("A chave do Claude está no Cofre. Abra o Cofre e tente de novo.".into());
    }
    Ok(())
}

fn com_chave(req: reqwest::RequestBuilder, url: &str, body: &Value, key: Option<String>) -> reqwest::RequestBuilder {
    let req = match claude::beta(body).filter(|_| claude::e_claude(url)) {
        Some(b) => req.header("anthropic-beta", b),
        None => req,
    };
    match key {
        Some(k) => crate::modelos::autenticar(req, url, &k),
        None => req,
    }
}

/// O mesmo que `drain_sse`, para os eventos do Claude.
fn drain_claude(buf: &mut Vec<u8>) -> Vec<claude::Evento> {
    let mut out = Vec::new();
    while let Some(pos) = buf.iter().position(|&b| b == b'\n') {
        let line: Vec<u8> = buf.drain(..=pos).collect();
        if let Some(e) = String::from_utf8_lossy(&line).trim().strip_prefix("data:").and_then(|d| serde_json::from_str(d.trim()).ok()).and_then(|v| claude::evento(&v)) {
            out.push(e);
        }
    }
    out
}

/// Consome as linhas completas de `buf` (bytes SSE) e devolve os trechos de texto e se chegou `[DONE]`.
/// Trabalha em bytes: um caractere UTF-8 partido entre dois pacotes de rede só é decodificado
/// quando a linha inteira chegou (antes, "ç"/"ã" na fronteira viravam "�").
fn drain_sse(buf: &mut Vec<u8>) -> (Vec<String>, bool) {
    let mut out = Vec::new();
    while let Some(pos) = buf.iter().position(|&b| b == b'\n') {
        let line: Vec<u8> = buf.drain(..=pos).collect();
        let line = String::from_utf8_lossy(&line);
        let Some(data) = line.trim().strip_prefix("data:") else { continue };
        let data = data.trim();
        if data == "[DONE]" {
            return (out, true);
        }
        if let Ok(v) = serde_json::from_str::<Value>(data) {
            if let Some(t) = v["choices"][0]["delta"]["content"].as_str() {
                if !t.is_empty() {
                    out.push(t.to_string());
                }
            }
        }
    }
    (out, false)
}

async fn stream(app: &AppHandle, conv: i64, url: &str, body: Value, key: Option<String>, cancel: &AtomicBool) -> Result<String, (String, String)> {
    let mut full = String::new();
    let c = client().map_err(|e| (String::new(), e))?;
    let e_claude = claude::e_claude(url);
    let resp = com_chave(c.post(url).json(&body), url, &body, key).send().await.map_err(|e| (String::new(), format!("Falha ao conectar: {e}")))?;
    if !resp.status().is_success() {
        let code = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if e_claude {
            return Err((String::new(), claude::erro(code.as_u16(), &serde_json::from_str(&text).unwrap_or(Value::Null))));
        }
        return Err((String::new(), format!("O provedor respondeu HTTP {code}: {}", text.chars().take(300).collect::<String>())));
    }
    let mut bytes = resp.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    while let Some(chunk) = bytes.next().await {
        if cancel.load(Ordering::Relaxed) {
            return Ok(full);
        }
        let chunk = chunk.map_err(|e| (full.clone(), format!("Conexão interrompida: {e}")))?;
        buf.extend_from_slice(&chunk);
        if e_claude {
            for e in drain_claude(&mut buf) {
                match e {
                    claude::Evento::Texto(t) => {
                        full.push_str(&t);
                        let _ = app.emit("ai-chunk", json!({"conv": conv, "text": t}));
                    }
                    claude::Evento::Fim => return Ok(full),
                    claude::Evento::Erro(m) => return Err((full, m)),
                }
            }
            continue;
        }
        let (parts, done) = drain_sse(&mut buf);
        for t in parts {
            full.push_str(&t);
            let _ = app.emit("ai-chunk", json!({"conv": conv, "text": t}));
        }
        if done {
            return Ok(full);
        }
    }
    Ok(full)
}

/// Uma rodada do agente: o modelo recebe as mensagens (com o histórico de ferramentas) e as ferramentas que o
/// Excalibur oferece, e devolve texto ou pedidos de ferramenta. Quem executa as ferramentas é a interface
/// (nova-tools.js), que pede confirmação para o que for sensível. Sem streaming.
#[tauri::command]
pub async fn ai_complete(app: AppHandle, state: State<'_, AppState>, messages: Vec<Value>, tools: Value, model: Option<String>) -> Result<Value, String> {
    let s = settings::load(&app);
    let model = model.filter(|m| !m.is_empty()).unwrap_or(s.ai_model.clone());
    if model.is_empty() {
        return Err("Nenhum modelo selecionado. Na Nova, toque em Configurar.".into());
    }
    let msgs = agent_messages(&messages)?;
    if !tools.is_array() || tools.as_array().map(|a| a.len()).unwrap_or(0) > 80 {
        return Err("Lista de ferramentas inválida.".into());
    }
    let (url, body) = pedido(&s.ai_endpoint, &model, &msgs, Some(&tools));
    let key = api_key(&state, &s.ai_endpoint);
    precisa_de_chave(&s.ai_endpoint, &key)?;
    let req = client()?.post(&url).json(&body).timeout(std::time::Duration::from_secs(180));
    let resp = com_chave(req, &url, &body, key).send().await.map_err(|e| format!("Sem conexão com o provedor de IA: {e}"))?;
    let code = resp.status();
    let v: Value = resp.json().await.unwrap_or(Value::Null);
    if claude::e_claude(&url) {
        return if code.is_success() { claude::resposta(&v) } else { Err(claude::erro(code.as_u16(), &v)) };
    }
    if !code.is_success() {
        let msg = v.pointer("/error/message").and_then(Value::as_str).unwrap_or("").to_string();
        if msg.contains("does not support tools") {
            return Err("NO_TOOLS: o modelo escolhido não sabe usar ferramentas. Para a Nova agir nos apps, use um modelo com ferramentas (ex.: qwen3.5:4b).".into());
        }
        return Err(format!("O provedor respondeu HTTP {code}: {}", msg.chars().take(300).collect::<String>()));
    }
    Ok(parse_completion(&v))
}

/// Mensagens do agente: identidade da Nova + o que a interface mandou (validado).
fn agent_messages(messages: &[Value]) -> Result<Vec<Value>, String> {
    if messages.is_empty() || messages.len() > 120 {
        return Err("Conversa vazia ou longa demais.".into());
    }
    let total: usize = messages.iter().map(|m| m.to_string().len()).sum();
    if total > 400_000 {
        return Err("Conteúdo grande demais para uma rodada.".into());
    }
    let mut out = identity_messages();
    for m in messages {
        let role = m.get("role").and_then(Value::as_str).unwrap_or("");
        if !matches!(role, "system" | "user" | "assistant" | "tool") {
            return Err("Mensagem inválida.".into());
        }
        out.push(m.clone());
    }
    Ok(out)
}

/// Resposta do provedor → {content, tool_calls:[{id,name,arguments}]} (formato OpenAI, aceito pelo Ollama).
pub fn parse_completion(v: &Value) -> Value {
    let msg = &v["choices"][0]["message"];
    let calls: Vec<Value> = msg["tool_calls"]
        .as_array()
        .map(|a| {
            a.iter()
                .enumerate()
                .map(|(i, c)| {
                    let args = &c["function"]["arguments"];
                    json!({
                        "id": c["id"].as_str().map(String::from).unwrap_or_else(|| format!("call_{i}")),
                        "name": c["function"]["name"].as_str().unwrap_or(""),
                        // o Ollama às vezes manda objeto em vez de texto JSON
                        "arguments": if args.is_string() { args.as_str().unwrap_or("{}").to_string() } else { args.to_string() },
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    json!({"content": msg["content"].as_str().unwrap_or(""), "tool_calls": calls})
}

/// Guarda uma mensagem da conversa do agente (só texto de usuário e respostas finais; nada das ferramentas).
#[tauri::command]
pub fn ai_msg_add(app: AppHandle, conv: i64, role: String, content: String) -> Result<i64, String> {
    if role != "user" && role != "assistant" {
        return Err("Papel inválido.".into());
    }
    if content.trim().is_empty() || content.len() > 200_000 {
        return Err("Mensagem vazia ou longa demais.".into());
    }
    if role == "user" {
        let first: String = content.chars().take(40).collect();
        if db::conv_list(app.clone())?.iter().any(|c| c.id == conv && c.title == "Nova conversa") {
            db::conv_rename(app.clone(), conv, first)?;
        }
    }
    db::msg_add(&app, conv, &role, &content, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sse_keeps_accents_split_across_packets() {
        let line = "data: {\"choices\":[{\"delta\":{\"content\":\"Ação\"}}]}\n".as_bytes();
        // corta no meio do "ç" (2 bytes) para simular dois pacotes de rede
        let cut = line.windows(2).position(|w| w == "ç".as_bytes()).unwrap() + 1;
        let mut buf = Vec::new();
        buf.extend_from_slice(&line[..cut]);
        let (a, done_a) = drain_sse(&mut buf);
        assert!(a.is_empty() && !done_a, "linha incompleta não é processada");
        buf.extend_from_slice(&line[cut..]);
        buf.extend_from_slice(b"data: [DONE]\n");
        let (b, done_b) = drain_sse(&mut buf);
        assert_eq!(b, vec!["Ação".to_string()]);
        assert!(done_b);
    }

    /// Teste ao vivo contra o Ollama local (rodar com: cargo test ollama_live -- --ignored).
    #[tokio::test]
    #[ignore]
    async fn ollama_live_stream_with_accents() {
        let body = json!({"model": "qwen2.5:0.5b", "stream": true,
            "messages": [{"role": "user", "content": "Escreva só esta frase, sem mais nada: Ação, coração e informação são palavras."}]});
        let resp = client().unwrap().post("http://127.0.0.1:11434/v1/chat/completions").json(&body).send().await.unwrap();
        assert!(resp.status().is_success());
        let mut s = resp.bytes_stream();
        let (mut buf, mut full, mut done, mut packets) = (Vec::new(), String::new(), false, 0);
        while let Some(c) = s.next().await {
            packets += 1;
            buf.extend_from_slice(&c.unwrap());
            let (parts, d) = drain_sse(&mut buf);
            full.extend(parts);
            if d { done = true; break; }
        }
        println!("pacotes={packets} resposta={full:?}");
        assert!(done, "terminou com [DONE]");
        assert!(!full.contains('\u{FFFD}'), "sem caractere de substituição");
        assert!(!full.trim().is_empty());
    }

    /// Mede a identidade da Nova com o modelo local (cargo test nova_identity -- --ignored --nocapture).
    #[tokio::test]
    #[ignore]
    async fn nova_identity_live() {
        let old = vec![json!({"role": "system", "content": "Você é a Nova, assistente do Excalibur. Responda em português, com Markdown quando útil."})];
        let new = identity_messages();
        let ask = |base: &Vec<Value>, q: &str| { let mut m = base.clone(); m.push(json!({"role": "user", "content": q})); m };
        let score = |label: &str, base: Vec<Value>| { let base = base.clone(); let label = label.to_string(); async move {
            let (mut nova, mut wrong) = (0, 0);
            for q in ["Quem é você?", "Qual é o seu nome?", "Você é o Excalibur?"] {
                for _ in 0..10 {
                    let body = json!({"model": "qwen2.5:0.5b", "stream": false, "messages": ask(&base, q)});
                    let r: Value = client().unwrap().post("http://127.0.0.1:11434/v1/chat/completions").json(&body).send().await.unwrap().json().await.unwrap();
                    let t = r["choices"][0]["message"]["content"].as_str().unwrap_or("").to_lowercase();
                    if t.contains("nova") { nova += 1; }
                    if t.contains("sou o excalibur") || t.contains("sou excalibur") || t.contains("sou a excalibur") || t.contains("eu sou o excalibur") { wrong += 1; }
                }
            }
            println!("{label}: menciona Nova em {nova}/30; diz ser o Excalibur em {wrong}/30");
            (nova, wrong)
        }};
        let (_, _) = score("prompt antigo", old).await;
        let (nova, wrong) = score("prompt novo", new).await;
        // Medição, não meta absoluta: com qwen2.5:0.5b (2026-11-29) o prompt antigo deu Nova 7-11/30 e
        // "sou o Excalibur" 10-12/30; o novo, Nova 22-24/30 e Excalibur 5-7/30. Modelos maiores erram menos.
        assert!(nova > wrong * 3, "prompt novo não melhorou a identidade: Nova {nova}/30, Excalibur {wrong}/30");
    }

    #[test]
    fn le_pedidos_de_ferramenta() {
        let v = json!({"choices":[{"message":{"content":"","tool_calls":[
            {"id":"a1","type":"function","function":{"name":"create_event","arguments":"{\"title\":\"Dentista\"}"}},
            {"function":{"name":"search_contacts","arguments":{"query":"Ana"}}}]}}]});
        let r = parse_completion(&v);
        assert_eq!(r["tool_calls"][0]["name"], "create_event");
        assert_eq!(r["tool_calls"][0]["arguments"], "{\"title\":\"Dentista\"}");
        assert_eq!(r["tool_calls"][1]["id"], "call_1");
        assert_eq!(r["tool_calls"][1]["arguments"], "{\"query\":\"Ana\"}");
        let t = parse_completion(&json!({"choices":[{"message":{"content":"Pronto."}}]}));
        assert_eq!(t["content"], "Pronto.");
        assert!(t["tool_calls"].as_array().unwrap().is_empty());
        assert!(agent_messages(&[json!({"role":"hacker","content":"x"})]).is_err());
        assert!(agent_messages(&[]).is_err());
    }

    #[test]
    fn local_endpoint_detection() {
        assert!(is_local("http://127.0.0.1:11434/v1"));
        assert!(is_local("http://localhost:11434/v1"));
        assert!(!is_local("https://api.example.com/v1"));
        assert!(!is_local("http://127.0.0.1.evil.com/v1"));
    }
}
