//! Nova com o Claude: conversa direto com a API de mensagens da Anthropic (`/v1/messages`).
//! A camada compatível com OpenAI perde o raciocínio entre rodadas e o cache, e os Claude atuais recusam campos
//! que ela aceita (`temperature`). Aqui só há conversão de formatos, sem rede nem chave: quem envia é o `ai.rs`.

use serde_json::{json, Value};

pub const VERSAO: &str = "2026-10-21";
/// Modelo sugerido ao ligar a conta.
pub const PADRAO: &str = "claude-opus-5-5";
const BETA_RESERVA: &str = "server-side-fallback-2026-07-01";

pub fn e_claude(endpoint: &str) -> bool {
    url::Url::parse(endpoint).is_ok_and(|u| u.host_str() == Some("api.anthropic.com"))
}

/// Cabeçalhos da API (ela não aceita Bearer com chave).
pub fn autenticar(req: reqwest::RequestBuilder, chave: &str) -> reqwest::RequestBuilder {
    req.header("x-api-key", chave).header("anthropic-version", VERSAO)
}

/// Cabeçalho beta que o corpo pede, se pedir.
pub fn beta(corpo: &Value) -> Option<&'static str> {
    corpo.get("fallbacks").map(|_| BETA_RESERVA)
}

fn texto(m: &Value) -> &str {
    m["content"].as_str().unwrap_or("")
}

/// Mensagens e ferramentas no formato OpenAI (o que a interface usa) → corpo da API do Claude.
/// Os blocos originais de uma resposta anterior (campo `claude`) voltam intactos: o raciocínio só vale assim.
pub fn corpo(modelo: &str, msgs: &[Value], ferramentas: &Value, transmitir: bool) -> Value {
    let mut sistema = Vec::new();
    let mut saida: Vec<Value> = Vec::new();
    for m in msgs {
        match m["role"].as_str().unwrap_or("") {
            "system" if !texto(m).trim().is_empty() => sistema.push(json!({"type": "text", "text": texto(m)})),
            "user" if !texto(m).trim().is_empty() => saida.push(json!({"role": "user", "content": [{"type": "text", "text": texto(m)}]})),
            "assistant" if saida.is_empty() => {} // a conversa cortada precisa começar por quem pergunta
            "assistant" => {
                let blocos = match m["claude"].as_array() {
                    Some(b) if !b.is_empty() => b.clone(),
                    _ => {
                        let mut b = Vec::new();
                        if !texto(m).trim().is_empty() {
                            b.push(json!({"type": "text", "text": texto(m).trim_end()}));
                        }
                        for c in m["tool_calls"].as_array().into_iter().flatten() {
                            let args: Value = c["function"]["arguments"].as_str().and_then(|a| serde_json::from_str(a).ok()).filter(Value::is_object).unwrap_or_else(|| json!({}));
                            b.push(json!({"type": "tool_use", "id": c["id"], "name": c["function"]["name"], "input": args}));
                        }
                        b
                    }
                };
                if !blocos.is_empty() {
                    saida.push(json!({"role": "assistant", "content": blocos}));
                }
            }
            "tool" => {
                let r = json!({"type": "tool_result", "tool_use_id": m["tool_call_id"], "content": texto(m)});
                // todos os resultados de uma rodada vão numa mensagem só
                match saida.last_mut().filter(|u| u["role"] == "user" && u["content"][0]["type"] == "tool_result").and_then(|u| u["content"].as_array_mut()) {
                    Some(l) => l.push(r),
                    None => saida.push(json!({"role": "user", "content": [r]})),
                }
            }
            _ => {}
        }
    }
    let mut c = json!({
        "model": modelo,
        "max_tokens": if transmitir { 32000 } else { 16000 },
        "system": sistema,
        "messages": saida,
        "stream": transmitir,
        "cache_control": {"type": "ephemeral"},
    });
    let fs: Vec<Value> = ferramentas.as_array().into_iter().flatten().map(|t| json!({"name": t["function"]["name"], "description": t["function"]["description"], "input_schema": t["function"]["parameters"]})).collect();
    if !fs.is_empty() {
        c["tools"] = json!(fs);
    }
    let familia = |l: &[&str]| l.iter().any(|p| modelo.starts_with(p));
    if familia(&["claude-opus-5", "claude-sonnet-5", "claude-fable-5", "claude-haiku-5"]) {
        c["output_config"] = json!({"effort": "medium"}); // equilíbrio entre rapidez e acerto
    }
    if familia(&["claude-opus-5", "claude-sonnet-5-5", "claude-fable-5-1", "claude-fable-5-2"]) {
        c["fallbacks"] = json!("default"); // recusa por engano do filtro: outro Claude responde no lugar
    }
    c
}

const RECUSA: &str = "O Claude preferiu não responder a este pedido. Tente escrever de outro jeito.";

/// Resposta inteira → {content, tool_calls, claude}. `claude` são os blocos originais, para a próxima rodada.
pub fn resposta(v: &Value) -> Result<Value, String> {
    let blocos = v["content"].as_array().cloned().unwrap_or_default();
    let mut t = String::new();
    let mut calls = Vec::new();
    for b in &blocos {
        match b["type"].as_str() {
            Some("text") => t.push_str(b["text"].as_str().unwrap_or("")),
            Some("tool_use") => calls.push(json!({"id": b["id"], "name": b["name"], "arguments": b["input"].to_string()})),
            _ => {}
        }
    }
    match v["stop_reason"].as_str() {
        Some("refusal") => return Err(RECUSA.into()),
        // pedido de ferramenta cortado no meio não pode ser executado
        Some("max_tokens") if !calls.is_empty() => return Err("A resposta ficou longa demais e foi cortada. Peça em partes menores.".into()),
        _ => {}
    }
    Ok(json!({"content": t, "tool_calls": calls, "claude": blocos}))
}

/// Um evento da resposta transmitida.
#[derive(Debug, PartialEq)]
pub enum Evento {
    Texto(String),
    Fim,
    Erro(String),
}

pub fn evento(v: &Value) -> Option<Evento> {
    match v["type"].as_str()? {
        "content_block_delta" => v["delta"]["text"].as_str().filter(|t| !t.is_empty()).map(|t| Evento::Texto(t.into())),
        "message_delta" if v["delta"]["stop_reason"] == "refusal" => Some(Evento::Erro(RECUSA.into())),
        "message_stop" => Some(Evento::Fim),
        "error" => Some(Evento::Erro(erro(0, v))),
        _ => None,
    }
}

/// Erro da API em português, com o que fazer.
pub fn erro(codigo: u16, v: &Value) -> String {
    let msg = v.pointer("/error/message").and_then(Value::as_str).unwrap_or("");
    let tipo = v.pointer("/error/type").and_then(Value::as_str).unwrap_or("");
    if msg.contains("credit balance is too low") {
        return "Sua conta da API do Claude está sem créditos. Compre créditos em platform.claude.com, em Billing.".into();
    }
    match (codigo, tipo) {
        (401, _) | (_, "authentication_error") => "O Claude recusou a chave. Confira em Nova › Configurar.".into(),
        (403, _) | (_, "permission_error") => "Sua chave não dá acesso a este modelo do Claude.".into(),
        (404, _) | (_, "not_found_error") => "Este modelo do Claude não existe mais. Escolha outro em Nova › Configurar.".into(),
        (429, _) | (_, "rate_limit_error") => "Você chegou ao limite de uso da sua conta do Claude. Espere um pouco e tente de novo.".into(),
        (529, _) | (_, "overloaded_error") => "O Claude está sobrecarregado agora. Tente de novo em instantes.".into(),
        _ => format!("O Claude respondeu com erro {codigo}: {}", msg.chars().take(300).collect::<String>()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn so_o_endereco_da_anthropic() {
        assert!(e_claude("https://api.anthropic.com/v1"));
        assert!(!e_claude("https://api.anthropic.com.golpe.net/v1") && !e_claude("http://127.0.0.1:11434/v1"));
    }

    #[test]
    fn converte_a_rodada_do_agente() {
        let raciocinio = json!([{"type": "thinking", "thinking": "", "signature": "abc"}, {"type": "tool_use", "id": "t1", "name": "a", "input": {}}, {"type": "tool_use", "id": "t2", "name": "b", "input": {}}]);
        let msgs = [
            json!({"role": "system", "content": "Nova"}),
            json!({"role": "assistant", "content": "sobra do corte"}),
            json!({"role": "user", "content": "marca dentista"}),
            json!({"role": "assistant", "content": "", "claude": raciocinio, "tool_calls": []}),
            json!({"role": "tool", "tool_call_id": "t1", "content": "ok"}),
            json!({"role": "tool", "tool_call_id": "t2", "content": "feito"}),
        ];
        let fs = json!([{"type": "function", "function": {"name": "a", "description": "d", "parameters": {"type": "object"}}}]);
        let c = corpo(PADRAO, &msgs, &fs, false);
        assert!(c.get("temperature").is_none() && c.get("tool_choice").is_none(), "campos que os Claude atuais recusam");
        assert_eq!(c["system"][0]["text"], "Nova");
        let m = c["messages"].as_array().unwrap();
        assert_eq!(m.iter().map(|x| x["role"].as_str().unwrap()).collect::<Vec<_>>(), ["user", "assistant", "user"]);
        assert_eq!(m[1]["content"], raciocinio, "blocos originais voltam intactos");
        assert_eq!(m[2]["content"].as_array().unwrap().len(), 2, "resultados juntos");
        assert_eq!(c["tools"][0]["input_schema"]["type"], "object");
        assert_eq!(beta(&c), Some(BETA_RESERVA));
        // modelos que não aceitam esforço nem reserva
        let h = corpo("claude-haiku-4-5", &msgs, &json!([]), true);
        assert!(h.get("output_config").is_none() && h.get("fallbacks").is_none() && h.get("tools").is_none());
        assert!(corpo("claude-haiku-5-5", &msgs, &fs, true).get("fallbacks").is_none());
    }

    #[test]
    fn pedido_de_ferramenta_sem_blocos_originais() {
        let msgs = [
            json!({"role": "user", "content": "oi"}),
            json!({"role": "assistant", "content": "vou ver", "tool_calls": [{"id": "x", "type": "function", "function": {"name": "a", "arguments": "{\"q\":1}"}}]}),
        ];
        let b = &corpo(PADRAO, &msgs, &json!([]), false)["messages"][1]["content"];
        assert_eq!(b[0]["text"], "vou ver");
        assert_eq!(b[1]["input"]["q"], 1);
    }

    #[test]
    fn le_a_resposta() {
        let r = resposta(&json!({"stop_reason": "tool_use", "content": [{"type": "thinking", "thinking": "", "signature": "s"}, {"type": "text", "text": "Já."}, {"type": "tool_use", "id": "t", "name": "create_note", "input": {"title": "ç"}}]})).unwrap();
        assert_eq!(r["content"], "Já.");
        assert_eq!(serde_json::from_str::<Value>(r["tool_calls"][0]["arguments"].as_str().unwrap()).unwrap()["title"], "ç");
        assert_eq!(r["claude"].as_array().unwrap().len(), 3);
        assert!(resposta(&json!({"stop_reason": "refusal", "content": []})).is_err());
        assert!(resposta(&json!({"stop_reason": "max_tokens", "content": [{"type": "tool_use", "id": "t", "name": "a", "input": {}}]})).is_err());
    }

    #[test]
    fn eventos_e_erros() {
        assert_eq!(evento(&json!({"type": "content_block_delta", "delta": {"type": "text_delta", "text": "olá"}})), Some(Evento::Texto("olá".into())));
        assert_eq!(evento(&json!({"type": "content_block_delta", "delta": {"type": "thinking_delta", "thinking": "hum"}})), None, "raciocínio não vai para a tela");
        assert_eq!(evento(&json!({"type": "message_stop"})), Some(Evento::Fim));
        assert!(matches!(evento(&json!({"type": "message_delta", "delta": {"stop_reason": "refusal"}})), Some(Evento::Erro(_))));
        assert!(erro(400, &json!({"error": {"message": "Your credit balance is too low to access the Anthropic API"}})).contains("créditos"));
        assert!(erro(401, &Value::Null).contains("chave"));
    }
}
