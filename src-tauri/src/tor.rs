//! Escudo Tor: proxy SOCKS5 127.0.0.1:9050 e processo `tor` em segundo plano.

use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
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

/// Onde o Tor embutido fica dentro do pacote (decisão #210), a partir do executável do app:
/// Excalibur.app/Contents/MacOS/tor (o `externalBin` do Tauri) e Contents/Resources/tor-dados/ (geoip e licenças).
fn caminhos_embutidos(exe: &Path) -> Option<(PathBuf, PathBuf)> {
    let macos = exe.parent()?;
    Some((macos.join("tor"), macos.parent()?.join("Resources").join("tor-dados")))
}

/// O binário a usar: primeiro o que vem dentro do app; sem ele (desenvolvimento), o Tor instalado no sistema.
/// Devolve também a pasta de dados do embutido, quando é ele.
fn find_binary() -> Option<(PathBuf, Option<PathBuf>)> {
    if let Some((bin, dados)) = std::env::current_exe().ok().as_deref().and_then(caminhos_embutidos) {
        if bin.is_file() {
            return Some((bin, Some(dados)));
        }
    }
    CANDIDATES.iter().map(PathBuf::from).find(|p| p.exists()).map(|p| (p, None))
}

/// "embutido", "sistema" ou "ausente": para a tela de Privacidade dizer de onde vem o Tor.
pub fn origem() -> &'static str {
    match find_binary() {
        Some((_, Some(_))) => "embutido",
        Some((_, None)) => "sistema",
        None => "ausente",
    }
}

/// Garante que o SOCKS5 esteja de pé. Se já houver um Tor escutando, reutiliza.
/// Retorna o processo filho caso tenha sido iniciado por nós.
pub fn ensure_running() -> Result<Option<std::process::Child>, String> {
    if socks_reachable() {
        return Ok(None);
    }
    let (bin, dados) = find_binary().ok_or_else(|| {
        "O Tor não veio neste pacote nem está instalado no sistema (em desenvolvimento: brew install tor).".to_string()
    })?;
    let data_dir = std::env::temp_dir().join("excalibur-tor");
    let _ = std::fs::create_dir_all(&data_dir);
    let mut cmd = Command::new(&bin);
    if let Some(d) = &dados {
        // o embutido não lê o torrc de um Tor instalado no sistema (o Tor recusa /dev/null: um arquivo vazio próprio);
        // geoip do próprio pacote
        let vazio = data_dir.join("torrc-vazio");
        std::fs::write(&vazio, "").map_err(|e| format!("Falha ao preparar o Tor: {e}"))?;
        cmd.arg("-f").arg(&vazio).arg("--defaults-torrc").arg(&vazio);
        for (opt, arq) in [("--GeoIPFile", "geoip"), ("--GeoIPv6File", "geoip6")] {
            if d.join(arq).is_file() {
                cmd.arg(opt).arg(d.join(arq));
            }
        }
    }
    let child = cmd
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
        out.note = "Nenhum Tor escutando em 127.0.0.1:9050: ative o Escudo Tor.".into();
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

    #[test]
    fn tor_embutido_fica_dentro_do_pacote() {
        let (bin, dados) = caminhos_embutidos(Path::new("/Applications/Excalibur.app/Contents/MacOS/excalibur")).unwrap();
        assert_eq!(bin, Path::new("/Applications/Excalibur.app/Contents/MacOS/tor"));
        assert_eq!(dados, Path::new("/Applications/Excalibur.app/Contents/Resources/tor-dados"));
        assert!(caminhos_embutidos(Path::new("/")).is_none());
    }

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
