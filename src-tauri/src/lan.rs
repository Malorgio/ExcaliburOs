//! Peças de rede local usadas pelo Arauto: IP deste computador na rede, base64url e QR em SVG.
//! Vieram do Elo, congelado na decisão #216.

use std::net::{IpAddr, Ipv4Addr, UdpSocket};

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
pub fn b64url(b: &[u8]) -> String {
    let mut s = String::with_capacity(b.len() * 4 / 3 + 2);
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..=c.len() {
            s.push(B64[(n >> (18 - 6 * i) & 63) as usize] as char);
        }
    }
    s
}

/// IPv4 da rede local para o QR. "Conectar" um socket UDP não manda nenhum pacote: só pergunta ao sistema qual
/// interface seria usada. Sem rede: 127.0.0.1.
pub fn ip_local() -> Ipv4Addr {
    UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| s.connect("192.0.2.1:9").map(|_| s)) // TEST-NET-1: nunca roteado para fora
        .and_then(|s| s.local_addr())
        .ok()
        .and_then(|a| match a.ip() {
            IpAddr::V4(v) if !v.is_unspecified() => Some(v),
            _ => None,
        })
        .unwrap_or(Ipv4Addr::LOCALHOST)
}

/// QR em SVG (só `<rect>` e `<path>`: o texto não aparece no desenho).
pub fn qr_svg(texto: &str) -> Result<String, String> {
    let qr = qrcodegen::QrCode::encode_text(texto, qrcodegen::QrCodeEcc::Medium).map_err(|_| "Não foi possível gerar o código QR.".to_string())?;
    let n = qr.size();
    let m = 4; // margem branca que o padrão do QR pede (módulos)
    let mut d = String::new();
    for y in 0..n {
        for x in 0..n {
            if qr.get_module(x, y) {
                d.push_str(&format!("M{} {}h1v1h-1z", x + m, y + m));
            }
        }
    }
    Ok(format!(r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {t} {t}" shape-rendering="crispEdges"><rect width="{t}" height="{t}" fill="#fff"/><path fill="#000" d="{d}"/></svg>"##, t = n + 2 * m))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn qr_em_svg() {
        let s = qr_svg("exemplo://pair?h=1&p=2&s=3&k=4&v=1").unwrap();
        assert!(s.starts_with("<svg") && s.contains("<path") && !s.contains("exemplo://"));
    }

    #[test]
    fn ip_local_e_ipv4() {
        let ip = ip_local();
        assert!(!ip.is_unspecified());
    }
}
