//! Provedores de e-mail do Marketing (decisão #151): Brevo (o primeiro, #115), Mailgun e Amazon SES pela mesma
//! interface. O provedor escolhido e os dados não secretos (domínio e região) ficam em `mk_settings`; as chaves só no
//! Cofre (`marketing.brevo`, `marketing.mailgun`, `marketing.ses` = "ID_DA_CHAVE:SEGREDO").
//!
//! - Brevo: envio e resultados (eventos por consulta) — código em `marketing.rs`.
//! - Mailgun: envio (`POST /v3/<domínio>/messages`) e resultados (`GET /v3/<domínio>/events`, por tag da campanha).
//! - Amazon SES (API v2, assinatura SigV4 feita aqui com `sha2`): só envio. O SES não oferece consulta de aberturas,
//!   cliques e bounces; eles só saem por SNS/Firehose (precisariam de servidor ou webhook, que o Excalibur não tem).
//!   A interface diz isso em vez de mostrar resultados vazios.
//!
//! Nada de rede sem ação do usuário (as mesmas regras do `marketing.rs`).

use crate::marketing::{Evento, Pronto, Remetente};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

pub const PROVEDORES: &[&str] = &["brevo", "mailgun", "ses"];
pub const SEGREDO_MAILGUN: &str = "marketing.mailgun";
pub const SEGREDO_SES: &str = "marketing.ses";

pub enum Provedor {
    Brevo { key: String },
    Mailgun { key: String, dominio: String, eu: bool },
    Ses { id: String, segredo: String, regiao: String },
}


pub fn nome_de(kind: &str) -> &'static str {
    match kind {
        "mailgun" => "Mailgun",
        "ses" => "Amazon SES",
        _ => "Brevo",
    }
}

/// Nome do Cofre para a chave do provedor.
pub fn segredo_de(kind: &str) -> &'static str {
    match kind {
        "mailgun" => SEGREDO_MAILGUN,
        "ses" => SEGREDO_SES,
        _ => "marketing.brevo",
    }
}

/// Confere o formato da chave colada (sem ir à rede). SES: "ID_DA_CHAVE:SEGREDO".
pub fn validar_chave(kind: &str, k: &str) -> Result<(), String> {
    let ruim = |s: &str| s.chars().any(|c| c.is_whitespace() || c.is_control());
    match kind {
        "mailgun" => {
            if k.len() < 20 || k.len() > 200 || ruim(k) {
                return Err("Isso não parece uma chave de API do Mailgun.".into());
            }
        }
        "ses" => {
            let (id, seg) = k.split_once(':').ok_or("Informe o ID da chave de acesso e o segredo.")?;
            if !(16..=128).contains(&id.len()) || !id.chars().all(|c| c.is_ascii_alphanumeric()) || seg.len() < 20 || seg.len() > 200 || ruim(seg) {
                return Err("Isso não parece uma chave de acesso da AWS (ID com letras e números, como AKIA…, e o segredo).".into());
            }
        }
        _ => {
            if k.len() < 20 || k.len() > 200 || ruim(k) {
                return Err("Isso não parece uma chave de API do Brevo (começa com xkeysib-).".into());
            }
        }
    }
    Ok(())
}

pub fn dominio_ok(d: &str) -> bool {
    let d = d.trim();
    !d.is_empty() && d.len() <= 253 && d.contains('.') && d.split('.').all(|p| !p.is_empty() && p.len() <= 63 && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') && !p.starts_with('-') && !p.ends_with('-'))
}

pub fn regiao_aws_ok(r: &str) -> bool {
    let p: Vec<&str> = r.split('-').collect();
    (3..=4).contains(&p.len()) && p.iter().all(|x| !x.is_empty() && x.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())) && p.last().is_some_and(|x| x.chars().all(|c| c.is_ascii_digit()))
}

/// Um e-mail pronto para uma pessoa.
#[derive(Clone, Copy)]
pub struct Mensagem<'a> {
    pub r: &'a Remetente,
    pub para: &'a str,
    pub nome: &'a str,
    pub pronto: &'a Pronto,
    pub tags: &'a [String],
    pub descadastro: &'a str,
}

// ---------------------------------------------------------------- endereços

/// Nome de exibição sem caracteres que quebram o cabeçalho; não ASCII vai como "encoded-word" (RFC 2047).
fn exibicao(nome: &str) -> String {
    let n: String = nome.chars().filter(|c| !c.is_control() && !matches!(c, '"' | '<' | '>' | '\\')).collect::<String>().trim().to_string();
    if n.is_empty() {
        return n;
    }
    if n.is_ascii() {
        format!("\"{n}\"")
    } else {
        use base64::Engine;
        format!("=?UTF-8?B?{}?=", base64::engine::general_purpose::STANDARD.encode(n.as_bytes()))
    }
}

pub fn endereco(nome: &str, email: &str) -> String {
    let n = exibicao(nome);
    if n.is_empty() {
        email.trim().to_string()
    } else {
        format!("{n} <{}>", email.trim())
    }
}

// ---------------------------------------------------------------- Mailgun

pub fn base_mailgun(eu: bool) -> &'static str {
    if eu {
        "https://api.eu.mailgun.net"
    } else {
        "https://api.mailgun.net"
    }
}

/// Campos do POST /messages (formulário). `o:tag` se repete.
pub fn form_mailgun(m: &Mensagem) -> Vec<(String, String)> {
    let Mensagem { r, para, nome, pronto: p, tags, descadastro } = *m;
    let mut f = vec![
        ("from".to_string(), endereco(&r.nome, &r.email)),
        ("to".to_string(), endereco(nome, para)),
        ("h:Reply-To".to_string(), r.email.trim().to_string()),
        ("subject".to_string(), p.assunto.clone()),
        ("html".to_string(), p.html.clone()),
        ("text".to_string(), p.texto.clone()),
        ("h:List-Unsubscribe".to_string(), format!("<{descadastro}>")),
        ("o:tracking".to_string(), "yes".to_string()),
    ];
    f.extend(tags.iter().map(|t| ("o:tag".to_string(), t.clone())));
    f
}

pub fn erro_mailgun(status: u16, v: &Value) -> String {
    let msg = v.get("message").and_then(Value::as_str).unwrap_or("");
    match status {
        401 => "O Mailgun recusou a chave da API (confira em Marketing › Ajustes).".into(),
        402 => "Sem créditos de envio na conta do Mailgun.".into(),
        404 => "O Mailgun não conhece esse domínio (confira o domínio e a região em Marketing › Ajustes).".into(),
        429 => "O Mailgun pediu para ir mais devagar (limite de envios). Tente de novo em alguns minutos.".into(),
        _ => format!("O Mailgun respondeu {status}{}", if msg.is_empty() { String::new() } else { format!(": {msg}") }),
    }
}

/// id do Mailgun vem como "<x@dominio>"; nos eventos ele aparece sem os sinais.
pub fn id_mailgun(v: &Value) -> Option<String> {
    v.get("id").and_then(Value::as_str).map(|s| s.trim().trim_start_matches('<').trim_end_matches('>').to_string()).filter(|s| !s.is_empty())
}

fn tipo_mailgun(e: &Value) -> Option<&'static str> {
    Some(match e.get("event")?.as_str()? {
        "delivered" => "entregue",
        "opened" => "aberto",
        "clicked" => "clique",
        "failed" => {
            if e.get("severity").and_then(Value::as_str) == Some("permanent") {
                "bounce"
            } else {
                "bounce_temp"
            }
        }
        "complained" => "spam",
        "unsubscribed" => "descadastro",
        "rejected" => "erro",
        _ => return None,
    })
}

/// Página de eventos do Mailgun → eventos locais; e o link da próxima página (só se for do mesmo servidor).
pub fn eventos_mailgun(v: &Value, base: &str) -> (Vec<Evento>, Option<String>) {
    let evs = v
        .get("items")
        .and_then(Value::as_array)
        .map(|l| {
            l.iter()
                .filter_map(|e| {
                    Some(Evento {
                        kind: tipo_mailgun(e)?,
                        message_id: e.get("message")?.get("headers")?.get("message-id")?.as_str()?.trim_start_matches('<').trim_end_matches('>').to_string(),
                        email: e.get("recipient").and_then(Value::as_str).unwrap_or("").trim().to_lowercase(),
                        at: e.get("timestamp")?.as_f64()? as i64,
                        url: e.get("url").and_then(Value::as_str).unwrap_or("").chars().take(500).collect(),
                    })
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let n = v.get("items").and_then(Value::as_array).map_or(0, Vec::len);
    let prox = v.get("paging").and_then(|p| p.get("next")).and_then(Value::as_str).filter(|u| n > 0 && u.starts_with(&format!("{base}/"))).map(str::to_string);
    (evs, prox)
}

// ---------------------------------------------------------------- Amazon SES (API v2) e SigV4

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn sha256_hex(b: &[u8]) -> String {
    hex(&Sha256::digest(b))
}

/// HMAC-SHA256 (RFC 2104) com o `sha2` que o projeto já usa.
pub fn hmac_sha256(chave: &[u8], dado: &[u8]) -> [u8; 32] {
    let mut k = [0u8; 64];
    if chave.len() > 64 {
        k[..32].copy_from_slice(&Sha256::digest(chave));
    } else {
        k[..chave.len()].copy_from_slice(chave);
    }
    let (mut ipad, mut opad) = ([0x36u8; 64], [0x5cu8; 64]);
    for ((i, o), x) in ipad.iter_mut().zip(opad.iter_mut()).zip(k) {
        *i ^= x;
        *o ^= x;
    }
    let mut h = Sha256::new();
    h.update(ipad);
    h.update(dado);
    let dentro = h.finalize();
    let mut h = Sha256::new();
    h.update(opad);
    h.update(dentro);
    h.finalize().into()
}

/// Chave de assinatura SigV4: HMAC encadeado de data, região, serviço e "aws4_request".
pub fn chave_sigv4(segredo: &str, data: &str, regiao: &str, servico: &str) -> [u8; 32] {
    let k = hmac_sha256(format!("AWS4{segredo}").as_bytes(), data.as_bytes());
    let k = hmac_sha256(&k, regiao.as_bytes());
    let k = hmac_sha256(&k, servico.as_bytes());
    hmac_sha256(&k, b"aws4_request")
}

/// Cabeçalho Authorization de um POST JSON assinado (cabeçalhos assinados: content-type, host, x-amz-date).
/// `cred` = (id da chave, segredo, região).
pub fn autorizacao_sigv4(cred: (&str, &str, &str), servico: &str, host: &str, caminho: &str, amz_data: &str, corpo: &[u8]) -> String {
    let (id, segredo, regiao) = cred;
    let data = &amz_data[..8];
    let canonico = format!("POST\n{caminho}\n\ncontent-type:application/json\nhost:{host}\nx-amz-date:{amz_data}\n\ncontent-type;host;x-amz-date\n{}", sha256_hex(corpo));
    let escopo = format!("{data}/{regiao}/{servico}/aws4_request");
    let assinar = format!("AWS4-HMAC-SHA256\n{amz_data}\n{escopo}\n{}", sha256_hex(canonico.as_bytes()));
    let assinatura = hex(&hmac_sha256(&chave_sigv4(segredo, data, regiao, servico), assinar.as_bytes()));
    format!("AWS4-HMAC-SHA256 Credential={id}/{escopo}, SignedHeaders=content-type;host;x-amz-date, Signature={assinatura}")
}

/// Corpo do POST /v2/email/outbound-emails. Tags do SES só aceitam letras, números, _ - . @.
pub fn corpo_ses(m: &Mensagem) -> Value {
    let Mensagem { r, para, nome, pronto: p, tags, descadastro } = *m;
    let tag = |t: &str| t.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.' | '@')).take(256).collect::<String>();
    json!({
        "FromEmailAddress": endereco(&r.nome, &r.email),
        "Destination": { "ToAddresses": [endereco(nome, para)] },
        "ReplyToAddresses": [r.email.trim()],
        "Content": { "Simple": {
            "Subject": { "Data": p.assunto, "Charset": "UTF-8" },
            "Body": { "Html": { "Data": p.html, "Charset": "UTF-8" }, "Text": { "Data": p.texto, "Charset": "UTF-8" } },
            "Headers": [{ "Name": "List-Unsubscribe", "Value": format!("<{descadastro}>") }],
        } },
        "EmailTags": tags.iter().enumerate().map(|(i, t)| json!({ "Name": if i == 0 { "campanha" } else { "variante" }, "Value": tag(t) })).collect::<Vec<_>>(),
    })
}

pub fn erro_ses(status: u16, v: &Value) -> String {
    let msg = v.get("message").or_else(|| v.get("Message")).and_then(Value::as_str).unwrap_or("");
    match status {
        403 => "A Amazon recusou a chave de acesso do SES (confira em Marketing › Ajustes; a chave precisa da permissão ses:SendEmail).".into(),
        429 => "O SES pediu para ir mais devagar (limite de envios). Tente de novo em alguns minutos.".into(),
        _ => format!("O SES respondeu {status}{}", if msg.is_empty() { String::new() } else { format!(": {msg}") }),
    }
}

pub const SEM_RESULTADOS_SES: &str =
    "Com o Amazon SES os resultados (entregas, aberturas, cliques, bounces) não podem ser consultados: a Amazon só os entrega por SNS ou Firehose, que precisariam de um servidor. Os envios ficam registrados aqui.";

// ---------------------------------------------------------------- envio

/// Envia um e-mail pelo provedor e devolve o id da mensagem. `raiz` troca o servidor (só o autoteste usa).
pub async fn enviar(cl: &reqwest::Client, p: &Provedor, raiz: Option<&str>, m: &Mensagem<'_>) -> Result<String, String> {
    match p {
        Provedor::Brevo { .. } => Err("Brevo é enviado por marketing.rs.".into()),
        Provedor::Mailgun { key, dominio, eu } => {
            let base = raiz.unwrap_or(base_mailgun(*eu));
            let resp = cl
                .post(format!("{base}/v3/{dominio}/messages"))
                .basic_auth("api", Some(key))
                .form(&form_mailgun(m))
                .send()
                .await
                .map_err(|_| "Sem conexão com o Mailgun.".to_string())?;
            let st = resp.status().as_u16();
            let v: Value = resp.json().await.unwrap_or(Value::Null);
            if !(200..300).contains(&st) {
                return Err(erro_mailgun(st, &v));
            }
            id_mailgun(&v).ok_or_else(|| "O Mailgun não devolveu o id da mensagem.".into())
        }
        Provedor::Ses { id, segredo, regiao } => {
            let host = format!("email.{regiao}.amazonaws.com");
            let caminho = "/v2/email/outbound-emails";
            let corpo = corpo_ses(m).to_string();
            let amz = chrono::Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
            let url = match raiz {
                Some(b) => format!("{b}{caminho}"),
                None => format!("https://{host}{caminho}"),
            };
            let host_assinado = url.split("://").nth(1).and_then(|s| s.split('/').next()).unwrap_or(host.as_str()).to_string();
            let resp = cl
                .post(url)
                .header("content-type", "application/json")
                .header("x-amz-date", &amz)
                .header("authorization", autorizacao_sigv4((id.as_str(), segredo.as_str(), regiao.as_str()), "ses", &host_assinado, caminho, &amz, corpo.as_bytes()))
                .body(corpo)
                .send()
                .await
                .map_err(|_| "Sem conexão com o Amazon SES.".to_string())?;
            let st = resp.status().as_u16();
            let v: Value = resp.json().await.unwrap_or(Value::Null);
            if !(200..300).contains(&st) {
                return Err(erro_ses(st, &v));
            }
            v.get("MessageId").and_then(Value::as_str).map(str::to_string).ok_or_else(|| "O SES não devolveu o id da mensagem.".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pronto() -> Pronto {
        Pronto { assunto: "Oferta".into(), html: "<p>Oi</p><a>Descadastrar</a>".into(), texto: "Oi".into() }
    }
    fn rem(nome: &str) -> Remetente {
        Remetente { nome: nome.into(), email: "contato@tavola.com.br".into(), endereco: "Rua 1".into() }
    }

    #[test]
    fn hmac_rfc4231_e_chave_sigv4_da_documentacao_da_aws() {
        // RFC 4231, caso 1
        assert_eq!(hex(&hmac_sha256(&[0x0b; 20], b"Hi There")), "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7");
        // RFC 4231, caso 2 (chave curta)
        assert_eq!(hex(&hmac_sha256(b"Jefe", b"what do ya want for nothing?")), "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
        // AWS, "derive a signing key" (IAM, us-east-1, 2012-02-15)
        assert_eq!(hex(&chave_sigv4("wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", "20120215", "us-east-1", "iam")), "f4780e2d9f65fa895f9c67b32ce1baf0b0d8a43505a000a1a9e090d414db404d");
        let a = autorizacao_sigv4(("AKIDEXAMPLE", "segredo", "sa-east-1"), "ses", "email.sa-east-1.amazonaws.com", "/v2/email/outbound-emails", "20261208T120000Z", b"{}");
        assert!(a.starts_with("AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261208/sa-east-1/ses/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature="));
        assert_eq!(a.rsplit('=').next().unwrap().len(), 64);
    }

    #[test]
    fn mailgun_formulario_e_eventos() {
        let (r, p, tags) = (rem("Távola \"Redonda\""), pronto(), ["exc-c1".to_string(), "exc-c1-a".to_string()]);
        let f = form_mailgun(&Mensagem { r: &r, para: "ana@a.com", nome: "Ana", pronto: &p, tags: &tags, descadastro: "mailto:x?subject=Descadastrar" });
        let get = |k: &str| f.iter().filter(|(a, _)| a == k).map(|(_, b)| b.as_str()).collect::<Vec<_>>();
        assert!(get("from")[0].starts_with("=?UTF-8?B?") && get("from")[0].ends_with("<contato@tavola.com.br>"), "acento vira encoded-word, aspas saem");
        assert_eq!(get("to"), vec!["\"Ana\" <ana@a.com>"]);
        assert_eq!(get("o:tag"), vec!["exc-c1", "exc-c1-a"]);
        assert_eq!(get("h:List-Unsubscribe"), vec!["<mailto:x?subject=Descadastrar>"]);
        assert_eq!(id_mailgun(&json!({ "id": "<2026.1@mg.tavola.com>", "message": "Queued" })).as_deref(), Some("2026.1@mg.tavola.com"));
        let v = json!({ "items": [
            { "event": "delivered", "timestamp": 1796700000.5, "recipient": "Ana@A.com", "message": { "headers": { "message-id": "2026.1@mg.tavola.com" } } },
            { "event": "clicked", "timestamp": 1796700100.0, "recipient": "ana@a.com", "url": "https://x.com/o", "message": { "headers": { "message-id": "2026.1@mg.tavola.com" } } },
            { "event": "failed", "severity": "permanent", "timestamp": 1796700200.0, "recipient": "b@b.com", "message": { "headers": { "message-id": "2026.2@mg.tavola.com" } } },
            { "event": "failed", "severity": "temporary", "timestamp": 1796700300.0, "recipient": "b@b.com", "message": { "headers": { "message-id": "2026.2@mg.tavola.com" } } },
            { "event": "stored", "timestamp": 1796700400.0, "message": { "headers": { "message-id": "x" } } }
          ], "paging": { "next": "https://api.mailgun.net/v3/mg.tavola.com/events/W3siYiI6" } });
        let (evs, prox) = eventos_mailgun(&v, "https://api.mailgun.net");
        assert_eq!(evs.iter().map(|e| e.kind).collect::<Vec<_>>(), vec!["entregue", "clique", "bounce", "bounce_temp"]);
        assert_eq!((evs[0].email.as_str(), evs[0].at, evs[1].url.as_str()), ("ana@a.com", 1796700000, "https://x.com/o"));
        assert!(prox.is_some());
        let (_, outro) = eventos_mailgun(&json!({ "items": [{}], "paging": { "next": "https://evil.example/v3/x" } }), "https://api.mailgun.net");
        assert!(outro.is_none(), "não segue link de outro servidor com a chave");
        assert!(eventos_mailgun(&json!({ "items": [], "paging": { "next": "https://api.mailgun.net/v3/a" } }), "https://api.mailgun.net").1.is_none(), "página vazia encerra");
    }

    #[test]
    fn ses_corpo_e_validacoes() {
        let (r, p, tags) = (rem("Tavola"), pronto(), ["exc-c1".to_string(), "exc-c1-a".to_string()]);
        let v = corpo_ses(&Mensagem { r: &r, para: "ana@a.com", nome: "", pronto: &p, tags: &tags, descadastro: "mailto:x" });
        assert_eq!(v["FromEmailAddress"], "\"Tavola\" <contato@tavola.com.br>");
        assert_eq!(v["Destination"]["ToAddresses"][0], "ana@a.com");
        assert_eq!(v["Content"]["Simple"]["Headers"][0]["Value"], "<mailto:x>");
        assert_eq!(v["EmailTags"][1]["Value"], "exc-c1-a");
        assert!(validar_chave("ses", "AKIAIOSFODNN7EXAMPLE:wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY").is_ok());
        assert!(validar_chave("ses", "AKIAIOSFODNN7EXAMPLE").is_err());
        assert!(validar_chave("mailgun", "key com espaço 0000000000000").is_err());
        assert!(dominio_ok("mg.tavola.com.br") && !dominio_ok("tavola") && !dominio_ok("a..b") && !dominio_ok("x/../y.com"));
        assert!(regiao_aws_ok("sa-east-1") && regiao_aws_ok("us-gov-west-1") && !regiao_aws_ok("sa-east") && !regiao_aws_ok("SA-EAST-1") && !regiao_aws_ok("a.b-c-1"));
        assert!(erro_ses(403, &Value::Null).contains("chave"));
        assert!(erro_mailgun(429, &Value::Null).contains("devagar"));
    }
}
