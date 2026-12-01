//! Senhas de uso único (TOTP, RFC 6238) — o "código de verificação" que o 1Password mostra no item.
//!
//! Aceita a chave em Base32 (como os sites mostram) ou um endereço `otpauth://totp/...` (QR code lido
//! por outro app). SHA-1 e SHA-256; SHA-512 é recusado com mensagem clara (não há SHA-512 no núcleo puro).

use super::sha::{hmac, Hash};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Totp {
    pub secret: Vec<u8>,
    pub alg: Hash,
    pub digits: u32,
    pub period: u64,
    pub issuer: String,
    pub account: String,
}

pub fn base32_decode(s: &str) -> Result<Vec<u8>, String> {
    const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let mut bits: u64 = 0;
    let mut n = 0u32;
    let mut out = Vec::new();
    for c in s.chars() {
        if c == ' ' || c == '-' || c == '=' {
            continue;
        }
        let up = c.to_ascii_uppercase() as u8;
        let v = A.iter().position(|&x| x == up).ok_or_else(|| format!("Caractere inválido na chave: “{c}”"))?;
        bits = (bits << 5) | v as u64;
        n += 5;
        if n >= 8 {
            n -= 8;
            out.push((bits >> n) as u8);
            bits &= (1u64 << n) - 1;
        }
    }
    if out.is_empty() {
        return Err("Chave de verificação vazia.".into());
    }
    Ok(out)
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Interpreta o que o usuário colou: chave Base32 ou `otpauth://totp/Emissor:conta?secret=...`.
pub fn parse(input: &str) -> Result<Totp, String> {
    let s = input.trim();
    if !s.to_ascii_lowercase().starts_with("otpauth://") {
        return Ok(Totp { secret: base32_decode(s)?, alg: Hash::Sha1, digits: 6, period: 30, issuer: String::new(), account: String::new() });
    }
    let rest = &s["otpauth://".len()..];
    let (kind, rest) = rest.split_once('/').ok_or("Endereço otpauth inválido.")?;
    if !kind.eq_ignore_ascii_case("totp") {
        return Err("Só códigos baseados em tempo (TOTP) são aceitos; HOTP não é suportado.".into());
    }
    let (label, query) = rest.split_once('?').unwrap_or((rest, ""));
    let label = pct_decode(label);
    let (mut issuer, account) = match label.split_once(':') {
        Some((i, a)) => (i.trim().to_string(), a.trim().to_string()),
        None => (String::new(), label.trim().to_string()),
    };
    let mut t = Totp { secret: vec![], alg: Hash::Sha1, digits: 6, period: 30, issuer: String::new(), account };
    for kv in query.split('&').filter(|x| !x.is_empty()) {
        let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
        let v = pct_decode(v);
        match k.to_ascii_lowercase().as_str() {
            "secret" => t.secret = base32_decode(&v)?,
            "issuer" => issuer = v,
            "digits" => t.digits = v.parse().map_err(|_| "Número de dígitos inválido.")?,
            "period" => t.period = v.parse().map_err(|_| "Período inválido.")?,
            "algorithm" => {
                t.alg = match v.to_ascii_uppercase().as_str() {
                    "SHA1" => Hash::Sha1,
                    "SHA256" => Hash::Sha256,
                    _ => return Err(format!("Algoritmo {v} não suportado (use SHA1 ou SHA256).")),
                }
            }
            _ => {}
        }
    }
    if t.secret.is_empty() {
        return Err("O endereço otpauth não tem o parâmetro secret.".into());
    }
    if !(6..=8).contains(&t.digits) {
        return Err("Os códigos precisam ter de 6 a 8 dígitos.".into());
    }
    if t.period == 0 || t.period > 300 {
        return Err("Período fora do intervalo (1–300 s).".into());
    }
    t.issuer = issuer;
    Ok(t)
}

/// Código no instante `unix` (segundos). Retorna (código, segundos restantes).
pub fn code(t: &Totp, unix: u64) -> (String, u64) {
    let counter = unix / t.period;
    let mac = hmac(t.alg, &t.secret, &counter.to_be_bytes());
    let off = (mac[mac.len() - 1] & 0x0f) as usize;
    let bin = u32::from_be_bytes([mac[off] & 0x7f, mac[off + 1], mac[off + 2], mac[off + 3]]);
    let v = bin % 10u32.pow(t.digits);
    (format!("{:0width$}", v, width = t.digits as usize), t.period - unix % t.period)
}

#[cfg(test)]
mod tests {
    use super::*;

    // RFC 6238, apêndice B. Chaves ASCII "12345678901234567890" (SHA1) e 32 bytes (SHA256).
    fn rfc(alg: Hash) -> Totp {
        let secret = match alg {
            Hash::Sha1 => b"12345678901234567890".to_vec(),
            Hash::Sha256 => b"12345678901234567890123456789012".to_vec(),
        };
        Totp { secret, alg, digits: 8, period: 30, issuer: String::new(), account: String::new() }
    }

    #[test]
    fn vetores_rfc6238() {
        let s1 = rfc(Hash::Sha1);
        let s256 = rfc(Hash::Sha256);
        for (t, a, b) in [
            (59u64, "94287082", "46119246"),
            (1111111109, "07081804", "68084774"),
            (1111111111, "14050471", "67062674"),
            (1234567890, "89005924", "91819424"),
            (2000000000, "69279037", "90698825"),
            (20000000000, "65353130", "77737706"),
        ] {
            assert_eq!(code(&s1, t).0, a, "sha1 t={t}");
            assert_eq!(code(&s256, t).0, b, "sha256 t={t}");
        }
        assert_eq!(code(&s1, 59).1, 1);
    }

    #[test]
    fn base32() {
        assert_eq!(base32_decode("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ").unwrap(), b"12345678901234567890");
        assert_eq!(base32_decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq").unwrap(), b"12345678901234567890");
        assert!(base32_decode("ABC1").is_err());
        assert!(base32_decode("").is_err());
    }

    #[test]
    fn otpauth() {
        let t = parse("otpauth://totp/Exemplo%20SA:felipe%40ex.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Exemplo&digits=8&period=30").unwrap();
        assert_eq!(t.issuer, "Exemplo");
        assert_eq!(t.account, "felipe@ex.com");
        assert_eq!(t.digits, 8);
        assert_eq!(code(&t, 59).0, "94287082");
        assert!(parse("otpauth://hotp/x?secret=GEZDGNBV&counter=1").is_err());
        assert!(parse("otpauth://totp/x?secret=GEZDGNBV&algorithm=SHA512").is_err());
        assert!(parse("otpauth://totp/x?issuer=y").is_err());
        let simples = parse("JBSWY3DPEHPK3PXP").unwrap();
        assert_eq!((simples.digits, simples.period), (6, 30));
    }
}
