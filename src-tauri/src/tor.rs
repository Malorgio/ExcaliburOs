//! Escudo Tor: proxy SOCKS5 127.0.0.1:9050 e processo `tor` em segundo plano.

use std::net::{SocketAddr, TcpStream};
use std::process::{Command, Stdio};
use std::time::Duration;

pub const SOCKS_ADDR: &str = "127.0.0.1:9050";
pub const SOCKS_URL: &str = "socks5://127.0.0.1:9050";
/// Para clientes reqwest: socks5h resolve o DNS dentro do Tor (sem vazamento de DNS).
pub const SOCKS_REMOTE_DNS: &str = "socks5h://127.0.0.1:9050";

const CANDIDATES: &[&str] = &[
    "/opt/homebrew/bin/tor",
    "/usr/local/bin/tor",
    "/usr/bin/tor",
    "/opt/local/bin/tor",
];

pub fn socks_reachable() -> bool {
    let addr: SocketAddr = SOCKS_ADDR.parse().expect("endereço fixo válido");
    TcpStream::connect_timeout(&addr, Duration::from_millis(400)).is_ok()
}

fn find_binary() -> Option<&'static str> {
    CANDIDATES.iter().copied().find(|p| std::path::Path::new(p).exists())
}

/// Garante que o SOCKS5 esteja de pé. Se já houver um Tor escutando, reutiliza.
/// Retorna o processo filho caso tenha sido iniciado por nós.
pub fn ensure_running() -> Result<Option<std::process::Child>, String> {
    if socks_reachable() {
        return Ok(None);
    }
    let bin = find_binary().ok_or_else(|| {
        "Binário `tor` não encontrado. Instale com: brew install tor".to_string()
    })?;
    let data_dir = std::env::temp_dir().join("excalibur-tor");
    let _ = std::fs::create_dir_all(&data_dir);
    let child = Command::new(bin)
        .args(["--SocksPort", "9050", "--DataDirectory"])
        .arg(&data_dir)
        .args(["--Log", "notice stderr"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Falha ao iniciar tor: {e}"))?;
    // Aguarda até ~8s o SOCKS responder.
    for _ in 0..40 {
        if socks_reachable() {
            return Ok(Some(child));
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    let mut child = child;
    let _ = child.kill();
    Err("Tor iniciou mas o SOCKS5 não respondeu em 8s.".into())
}

pub fn stop(child: &mut Option<std::process::Child>) {
    if let Some(mut c) = child.take() {
        let _ = c.kill();
        let _ = c.wait();
    }
}

#[derive(serde::Serialize)]
pub struct TorCheck {
    /// Usuário ativou o Escudo Tor.
    pub enabled: bool,
    /// Há um SOCKS5 respondendo em 127.0.0.1:9050.
    pub socks_up: bool,
    /// check.torproject.org confirmou que a saída é de um nó Tor. `None` = não foi possível verificar.
    pub routed_through_tor: Option<bool>,
    pub exit_ip: Option<String>,
    pub note: String,
}

/// Verifica pela check.torproject.org. Logo após ligar, o Tor abre a porta SOCKS antes de o circuito
/// estar pronto: falhas de rede são repetidas por até ~30 s (uma resposta `IsTor: false` não é repetida).
pub async fn verify(enabled: bool) -> TorCheck {
    let start = std::time::Instant::now();
    loop {
        let c = verify_once(enabled).await;
        if !c.socks_up || c.routed_through_tor.is_some() || start.elapsed() > Duration::from_secs(30) {
            return c;
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
}

async fn verify_once(enabled: bool) -> TorCheck {
    let socks_up = tauri::async_runtime::spawn_blocking(socks_reachable).await.unwrap_or(false);
    let mut out = TorCheck { enabled, socks_up, routed_through_tor: None, exit_ip: None, note: String::new() };
    if !socks_up {
        out.note = "Nenhum Tor escutando em 127.0.0.1:9050. Instale com `brew install tor` e ative o escudo.".into();
        return out;
    }
    let client = match reqwest::Client::builder()
        .proxy(reqwest::Proxy::all(SOCKS_REMOTE_DNS).expect("proxy fixo válido"))
        .timeout(Duration::from_secs(10))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            out.note = format!("Falha ao criar cliente: {e}");
            return out;
        }
    };
    match client.get("https://check.torproject.org/api/ip").send().await.and_then(|r| r.error_for_status()) {
        Ok(r) => match r.json::<serde_json::Value>().await {
            Ok(v) => {
                out.routed_through_tor = v["IsTor"].as_bool();
                out.exit_ip = v["IP"].as_str().map(String::from);
                out.note = match out.routed_through_tor {
                    Some(true) => "Este teste saiu pela rede Tor (as abas usam o mesmo proxy enquanto o escudo estiver ativo). O Tor oculta seu IP, mas não torna sites anônimos: login, cookies e impressão digital do navegador ainda identificam você.".into(),
                    Some(false) => "ATENÇÃO: o proxy respondeu, mas o tráfego NÃO foi confirmado como Tor. Não confie nesta proteção.".into(),
                    None => "Resposta sem confirmação de Tor.".into(),
                };
            }
            Err(e) => out.note = format!("Resposta inesperada: {e}"),
        },
        Err(e) => out.note = format!("Não foi possível verificar: {e}"),
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Teste ao vivo (rede): inicia o tor do Homebrew e confirma a saída pela rede Tor.
    /// Rodar com: cargo test tor_live -- --ignored --nocapture
    #[tokio::test]
    #[ignore]
    async fn tor_live_start_and_verify() {
        let mut child = tokio::task::spawn_blocking(ensure_running).await.unwrap().expect("tor deve iniciar");
        assert!(socks_reachable());
        // uma única chamada logo após iniciar: o próprio verify espera o circuito
        let c = verify(true).await;
        println!("routed={:?} exit={:?} nota={}", c.routed_through_tor, c.exit_ip, c.note);
        let ok = c.routed_through_tor;
        stop(&mut child);
        assert_eq!(ok, Some(true));
    }
}
