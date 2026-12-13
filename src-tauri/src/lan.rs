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
    escolher_ip(ip_da_rota(), &interfaces())
}

/// Nome deste computador na rede local (`mac-do-felipe.local`), que não muda quando o roteador troca o IP. None quando o
/// sistema não diz um nome que sirva. Quem usa confere antes se o outro aparelho consegue resolver (no Android varia).
pub fn nome_local() -> Option<String> {
    static NOME: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    NOME.get_or_init(|| {
        #[cfg(target_os = "macos")]
        let n = std::process::Command::new("/usr/sbin/scutil").args(["--get", "LocalHostName"]).output().ok().map(|o| String::from_utf8_lossy(&o.stdout).into_owned());
        #[cfg(target_os = "windows")]
        let n = std::env::var("COMPUTERNAME").ok();
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        let n = std::fs::read_to_string("/etc/hostname").ok();
        host_local(&n?)
    })
    .clone()
}

/// `Mac-do-Felipe` → `mac-do-felipe.local`; só letras sem acento, números e hífen (vai num endereço e na CSP da página).
fn host_local(n: &str) -> Option<String> {
    let n = n.trim().trim_end_matches(".local").to_ascii_lowercase();
    let ok = !n.is_empty() && n.len() <= 63 && n != "localhost" && !n.starts_with('-') && !n.ends_with('-') && n.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    ok.then(|| format!("{n}.local"))
}

/// Com VPN ligada, a rota de saída é o túnel, e um aparelho do Wi‑Fi não chega nesse endereço: nesse caso vale o da placa de
/// rede. `lista`: (interface, endereço).
fn escolher_ip(rota: Ipv4Addr, lista: &[(String, Ipv4Addr)]) -> Ipv4Addr {
    let fisica = |n: &str| ["en", "eth", "wl"].iter().any(|p| n.starts_with(p));
    match lista.iter().find(|(_, ip)| *ip == rota) {
        Some((n, _)) if fisica(n) => rota,
        _ => lista.iter().find(|(n, ip)| fisica(n) && ip.is_private()).map_or(rota, |(_, ip)| *ip),
    }
}

/// Interfaces com IPv4, sem processo do sistema. Vazio fora de Unix (vale a rota de saída).
fn interfaces() -> Vec<(String, Ipv4Addr)> {
    #[cfg(not(unix))]
    return Vec::new();
    #[cfg(unix)]
    {
        let mut v = Vec::new();
        let mut lista: *mut libc::ifaddrs = std::ptr::null_mut();
        // SAFETY: getifaddrs devolve uma lista ligada válida até freeifaddrs; cada ponteiro é conferido antes de ler.
        unsafe {
            if libc::getifaddrs(&mut lista) != 0 {
                return v;
            }
            let mut p = lista;
            while let Some(i) = p.as_ref() {
                p = i.ifa_next;
                if i.ifa_addr.is_null() || i32::from((*i.ifa_addr).sa_family) != libc::AF_INET {
                    continue;
                }
                let a = std::ptr::read_unaligned(i.ifa_addr.cast::<libc::sockaddr_in>());
                let nome = std::ffi::CStr::from_ptr(i.ifa_name).to_string_lossy().into_owned();
                v.push((nome, Ipv4Addr::from(u32::from_be(a.sin_addr.s_addr))));
            }
            libc::freeifaddrs(lista);
        }
        v
    }
}

fn ip_da_rota() -> Ipv4Addr {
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
    fn vpn_nao_toma_o_lugar_do_wifi() {
        let l = |v: &[(&str, [u8; 4])]| v.iter().map(|(n, i)| (n.to_string(), Ipv4Addr::from(*i))).collect::<Vec<_>>();
        let (wifi, vpn) = (Ipv4Addr::new(192, 168, 0, 5), Ipv4Addr::new(10, 8, 0, 2));
        assert_eq!(escolher_ip(wifi, &l(&[("lo0", [127, 0, 0, 1]), ("en0", [192, 168, 0, 5])])), wifi);
        assert_eq!(escolher_ip(vpn, &l(&[("utun4", [10, 8, 0, 2]), ("en0", [192, 168, 0, 5])])), wifi);
        assert_eq!(escolher_ip(vpn, &l(&[("utun4", [10, 8, 0, 2])])), vpn, "só a VPN: fica com ela");
        assert_eq!(escolher_ip(wifi, &[]), wifi, "sem lista de interfaces");
    }

    #[test]
    fn qr_em_svg() {
        let s = qr_svg("exemplo://pair?h=1&p=2&s=3&k=4&v=1").unwrap();
        assert!(s.starts_with("<svg") && s.contains("<path") && !s.contains("exemplo://"));
    }

    #[test]
    fn nome_local_so_com_nome_que_serve() {
        assert_eq!(host_local("Mac-do-Felipe\n").as_deref(), Some("mac-do-felipe.local"));
        assert_eq!(host_local("pc.local").as_deref(), Some("pc.local"));
        for ruim in ["", "localhost", "meu mac", "a;script-src *", "-x", "joão"] {
            assert_eq!(host_local(ruim), None, "{ruim}");
        }
    }

    #[test]
    fn ip_local_e_ipv4() {
        let ip = ip_local();
        assert!(!ip.is_unspecified());
    }
}
