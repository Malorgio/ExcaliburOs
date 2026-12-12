//! Elo › Espelho (decisão #196): o celular Android dentro do Excalibur pela Depuração USB (ADB), por cabo ou Wi‑Fi.
//! Mostra a tela ao vivo e aceita toque, arrasto, teclas e texto; navega pelas pastas do armazenamento interno,
//! baixa para o Mac e envia do Mac; lista os apps instalados e abre qualquer um.
//!
//! Por que ADB: é o único caminho que o Android oferece para um computador ver a tela e mandar toques sem instalar
//! um app no celular. O iPhone não dá isso a terceiros; para ele o Elo abre o Espelhamento do iPhone do macOS.
//! Nada roda sozinho: cada chamada é um pedido da tela aberta do Elo. Tudo que vai para o shell do celular passa por
//! validação (série, pacote, caminho) e por aspas simples. Apagar (para a lixeira) e gerenciar apps: `elo_android_gestao`.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;

// ------------------------------------------------------------------ utilidades puras

/// Aspas simples para o `sh` do celular (o `adb shell` junta os argumentos numa linha só).
pub fn aspas(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

pub fn serie_ok(s: &str) -> bool {
    !s.is_empty() && s.len() <= 80 && !s.starts_with('-') && s.chars().all(|c| c.is_ascii_alphanumeric() || "._:-".contains(c))
}

pub fn pacote_ok(s: &str) -> bool {
    !s.is_empty() && s.len() <= 200 && s.contains('.') && s.split('.').all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
}

/// `ip:porta` ou `nome:porta` da Depuração por Wi‑Fi.
pub fn endereco_ok(s: &str) -> bool {
    let Some((h, p)) = s.rsplit_once(':') else { return false };
    !h.is_empty() && h.len() <= 100 && !h.starts_with('-') && h.chars().all(|c| c.is_ascii_alphanumeric() || ".-".contains(c)) && p.parse::<u16>().map(|n| n > 0).unwrap_or(false)
}

/// Caminhos do celular: só o armazenamento do usuário (o resto do Android não é dele nem é legível sem root).
pub fn caminho_ok(s: &str) -> bool {
    let raiz = ["/sdcard", "/storage/emulated/0", "/storage/self/primary"];
    s.len() <= 1024
        && !s.contains('\0')
        && !s.contains('\n')
        && !s.split('/').any(|p| p == "..")
        && raiz.iter().any(|r| s == *r || s.starts_with(&format!("{r}/")))
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Aparelho {
    pub serie: String,
    /// device | unauthorized | offline | …
    pub estado: String,
    pub modelo: String,
    pub wifi: bool,
}

/// Saída de `adb devices -l`.
pub fn ler_aparelhos(s: &str) -> Vec<Aparelho> {
    s.lines()
        .filter(|l| !l.starts_with("List of") && !l.starts_with('*') && !l.trim().is_empty())
        .filter_map(|l| {
            let mut it = l.split_whitespace();
            let serie = it.next()?.to_string();
            let estado = it.next()?.to_string();
            let campos: Vec<&str> = it.collect();
            let modelo = campos.iter().find_map(|c| c.strip_prefix("model:")).unwrap_or("").replace('_', " ");
            serie_ok(&serie).then(|| Aparelho { wifi: serie.contains(':') || serie.contains("._adb-tls"), serie, estado, modelo })
        })
        .collect()
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct Item {
    pub nome: String,
    pub pasta: bool,
    pub tamanho: u64,
    pub data: u64,
}

/// Saída de `stat -c '%F|%s|%Y|%n'` (um por linha); pastas primeiro, depois por nome.
pub fn ler_pasta(s: &str) -> Vec<Item> {
    let mut v: Vec<Item> = s
        .lines()
        .filter_map(|l| {
            let mut it = l.splitn(4, '|');
            let tipo = it.next()?;
            let tamanho = it.next()?.parse().ok()?;
            let data = it.next()?.parse().ok()?;
            let nome = it.next()?.rsplit('/').next()?.to_string();
            (!nome.is_empty() && !nome.starts_with('.')).then(|| Item { pasta: tipo == "directory", nome, tamanho, data })
        })
        .collect();
    v.sort_by(|a, b| b.pasta.cmp(&a.pasta).then_with(|| a.nome.to_lowercase().cmp(&b.nome.to_lowercase())));
    v
}

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct App {
    pub pacote: String,
    pub nome: String,
    pub sistema: bool,
}

const CONHECIDOS: &[(&str, &str)] = &[
    ("com.whatsapp", "WhatsApp"),
    ("com.whatsapp.w4b", "WhatsApp Business"),
    ("org.telegram.messenger", "Telegram"),
    ("com.instagram.android", "Instagram"),
    ("com.facebook.katana", "Facebook"),
    ("com.google.android.youtube", "YouTube"),
    ("com.android.chrome", "Chrome"),
    ("com.google.android.gm", "Gmail"),
    ("com.google.android.apps.maps", "Maps"),
    ("com.google.android.apps.photos", "Fotos"),
    ("com.google.android.dialer", "Telefone"),
    ("com.google.android.apps.messaging", "Mensagens"),
    ("com.google.android.contacts", "Contatos"),
    ("com.google.android.calendar", "Agenda"),
    ("com.google.android.deskclock", "Relógio"),
    ("com.google.android.calculator", "Calculadora"),
    ("com.google.android.GoogleCamera", "Câmera"),
    ("com.android.vending", "Play Store"),
    ("com.android.settings", "Configurações"),
    ("com.spotify.music", "Spotify"),
    ("com.netflix.mediaclient", "Netflix"),
    ("com.nu.production", "Nubank"),
    ("com.mercadolibre", "Mercado Livre"),
    ("com.ubercab", "Uber"),
    ("br.com.ifood.webapp", "iFood"),
    ("com.sec.android.app.camera", "Câmera"),
    ("com.sec.android.gallery3d", "Galeria"),
    ("com.samsung.android.messaging", "Mensagens"),
    ("com.samsung.android.dialer", "Telefone"),
    ("com.miui.gallery", "Galeria"),
];

/// Nome legível a partir do pacote (o Android não entrega o rótulo pelo ADB sem ferramentas extras).
pub fn nome_do_pacote(p: &str) -> String {
    if let Some((_, n)) = CONHECIDOS.iter().find(|(k, _)| *k == p) {
        return (*n).into();
    }
    let ruido = ["com", "br", "org", "net", "android", "app", "apps", "mobile", "google", "production", "prod", "client", "free"];
    let partes: Vec<&str> = p.split('.').collect();
    let parte = partes.iter().rev().find(|x| !ruido.contains(x) && x.len() > 1).or(partes.last()).copied().unwrap_or(p);
    let parte = parte.replace('_', " ");
    let mut c = parte.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// Saídas de `cmd package query-activities … LAUNCHER` (`packageName=`) ou `pm list packages` (`package:`), mais a
/// lista dos instalados pelo usuário (`pm list packages -3`) para marcar o que é de sistema.
pub fn ler_apps(lancadores: &str, do_usuario: &str) -> Vec<App> {
    let usuario: std::collections::HashSet<&str> = do_usuario.lines().filter_map(|l| l.trim().strip_prefix("package:")).collect();
    let mut vistos = std::collections::HashSet::new();
    let mut v: Vec<App> = lancadores
        .lines()
        .filter_map(|l| {
            let l = l.trim();
            l.strip_prefix("packageName=").or_else(|| l.strip_prefix("package:")).map(str::trim)
        })
        .filter(|p| pacote_ok(p) && vistos.insert(p.to_string()))
        .map(|p| App { pacote: p.into(), nome: nome_do_pacote(p), sistema: !usuario.contains(p) })
        .collect();
    v.sort_by_key(|a| a.nome.to_lowercase());
    v
}

/// Texto para `input text`: só ASCII imprimível (limite do próprio Android), espaço vira `%s`.
pub fn texto_para_input(t: &str) -> Result<String, String> {
    if t.is_empty() || t.len() > 500 {
        return Err("Texto vazio ou longo demais.".into());
    }
    if !t.chars().all(|c| c == ' ' || c.is_ascii_graphic()) {
        return Err("O Android só aceita digitar pelo computador letras sem acento e símbolos simples; para o resto, envie pela área de transferência do Elo.".into());
    }
    Ok(aspas(&t.replace('%', "\\%").replace(' ', "%s")))
}

pub fn tecla_android(nome: &str) -> Option<u16> {
    Some(match nome {
        "voltar" => 4,
        "inicio" => 3,
        "recentes" => 187,
        "energia" => 26,
        "volume+" => 24,
        "volume-" => 25,
        "apagar" => 67,
        "enter" => 66,
        "tab" => 61,
        "esquerda" => 21,
        "direita" => 22,
        "cima" => 19,
        "baixo" => 20,
        _ => return None,
    })
}

// ------------------------------------------------------------------ o adb

fn adb() -> Option<PathBuf> {
    #[cfg(feature = "selftest")] // o autoteste usa um ADB de mentira (tools/adb-falso.sh)
    if let Some(p) = std::env::var_os("EXC_ADB").map(PathBuf::from).filter(|p| p.is_file()) {
        return Some(p);
    }
    let home = dirs::home_dir().unwrap_or_default();
    [PathBuf::from("/opt/homebrew/bin/adb"), PathBuf::from("/usr/local/bin/adb"), home.join("Library/Android/sdk/platform-tools/adb")].into_iter().find(|p| p.is_file())
}

fn scrcpy() -> Option<&'static str> {
    ["/opt/homebrew/bin/scrcpy", "/usr/local/bin/scrcpy"].into_iter().find(|p| Path::new(p).is_file())
}

const ESPELHO_IPHONE: &str = "/System/Applications/iPhone Mirroring.app";

pub(crate) async fn rodar(args: &[&str], segundos: u64) -> Result<Vec<u8>, String> {
    let a = adb().ok_or("As ferramentas do Android não estão instaladas.")?;
    let mut c = tokio::process::Command::new(a);
    c.args(args).kill_on_drop(true).stdin(std::process::Stdio::null());
    let o = tokio::time::timeout(Duration::from_secs(segundos), c.output()).await.map_err(|_| "O celular demorou demais para responder.".to_string())?.map_err(|e| e.to_string())?;
    if !o.status.success() {
        let e = String::from_utf8_lossy(&o.stderr);
        let s = String::from_utf8_lossy(&o.stdout); // o `adb uninstall` escreve o erro na saída comum
        let e = e.lines().find(|l| !l.trim().is_empty()).or_else(|| s.lines().find(|l| l.contains("Failure"))).unwrap_or("O comando no celular falhou.");
        return Err(traduzir(e));
    }
    Ok(o.stdout)
}

fn traduzir(e: &str) -> String {
    let l = e.to_lowercase();
    if l.contains("unauthorized") {
        "Desbloqueie o celular e toque em “Permitir” no aviso de depuração USB.".into()
    } else if l.contains("not found") && l.contains("device") {
        "O celular desconectou.".into()
    } else if l.contains("offline") {
        "O celular está offline: desconecte e conecte de novo.".into()
    } else {
        e.trim().chars().take(240).collect()
    }
}

pub(crate) async fn shell(serie: &str, cmd: &str, segundos: u64) -> Result<String, String> {
    if !serie_ok(serie) {
        return Err("Aparelho inválido.".into());
    }
    rodar(&["-s", serie, "shell", cmd], segundos).await.map(|b| String::from_utf8_lossy(&b).into_owned())
}

#[derive(Serialize)]
pub struct Estado {
    pub adb: bool,
    pub brew: bool,
    pub fluido: bool,
    pub iphone: bool,
    pub aparelhos: Vec<Aparelho>,
}

#[tauri::command]
pub async fn elo_android_estado() -> Result<Estado, String> {
    let aparelhos = if adb().is_some() { rodar(&["devices", "-l"], 8).await.map(|b| ler_aparelhos(&String::from_utf8_lossy(&b))).unwrap_or_default() } else { vec![] };
    Ok(Estado {
        adb: adb().is_some(),
        brew: ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"].iter().any(|p| Path::new(p).is_file()),
        fluido: scrcpy().is_some(),
        iphone: Path::new(ESPELHO_IPHONE).exists(),
        aparelhos,
    })
}

/// Instala as ferramentas pelo Homebrew, só quando o usuário clica (`android-platform-tools`; com `fluido`, também o
/// espelho em janela própria, que é código aberto, Apache 2.0).
#[tauri::command]
pub async fn elo_android_instalar(fluido: bool) -> Result<(), String> {
    let b = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"].into_iter().find(|p| Path::new(p).is_file()).ok_or("Instale o Homebrew (brew.sh) para baixar as ferramentas do Android.")?;
    let args: &[&str] = if fluido { &["install", "scrcpy"] } else { &["install", "--cask", "android-platform-tools"] };
    let o = tokio::time::timeout(
        Duration::from_secs(900),
        tokio::process::Command::new(b)
            .args(args)
            .kill_on_drop(true)
            .stdin(std::process::Stdio::null())
            .env("HOMEBREW_NO_AUTO_UPDATE", "1")
            .env("HOMEBREW_NO_ANALYTICS", "1")
            .env("NONINTERACTIVE", "1")
            .output(),
    )
    .await
    .map_err(|_| "A instalação demorou demais.".to_string())?
    .map_err(|e| e.to_string())?;
    if !o.status.success() {
        return Err(String::from_utf8_lossy(&o.stderr).lines().filter(|l| !l.trim().is_empty()).take(4).collect::<Vec<_>>().join("\n"));
    }
    Ok(())
}

/// Depuração por Wi‑Fi: parear (Android 11+, código de 6 dígitos da tela "Parear com código") e conectar.
#[tauri::command]
pub async fn elo_android_parear(endereco: String, codigo: String) -> Result<(), String> {
    if !endereco_ok(&endereco) || codigo.len() != 6 || !codigo.chars().all(|c| c.is_ascii_digit()) {
        return Err("Confira o endereço (IP:porta) e o código de 6 dígitos que aparecem no celular.".into());
    }
    let s = String::from_utf8_lossy(&rodar(&["pair", &endereco, &codigo], 20).await?).into_owned();
    if s.to_lowercase().contains("success") { Ok(()) } else { Err(s.lines().next().unwrap_or("Não pareou.").into()) }
}

#[tauri::command]
pub async fn elo_android_conectar(endereco: String) -> Result<(), String> {
    if !endereco_ok(&endereco) {
        return Err("Use o endereço IP:porta que aparece em Depuração por Wi‑Fi.".into());
    }
    let s = String::from_utf8_lossy(&rodar(&["connect", &endereco], 15).await?).into_owned();
    if s.contains("connected") { Ok(()) } else { Err(s.lines().next().unwrap_or("Não conectou.").into()) }
}

/// Um quadro da tela (PNG, no tamanho real do celular).
#[tauri::command]
pub async fn elo_android_tela(serie: String) -> Result<tauri::ipc::Response, String> {
    if !serie_ok(&serie) {
        return Err("Aparelho inválido.".into());
    }
    let b = rodar(&["-s", &serie, "exec-out", "screencap", "-p"], 10).await?;
    if !b.starts_with(b"\x89PNG") {
        return Err("O celular não mandou a imagem da tela (ele está bloqueado com tela segura?).".into());
    }
    Ok(tauri::ipc::Response::new(b))
}

/// Toque (x2/y2 ausentes) ou arrasto, em pixels do celular. `ms` longo no mesmo ponto = toque longo.
#[tauri::command]
pub async fn elo_android_toque(serie: String, x: u32, y: u32, x2: Option<u32>, y2: Option<u32>, ms: Option<u32>) -> Result<(), String> {
    let lim = |v: u32| v.min(20_000);
    let cmd = match (x2, y2) {
        (Some(a), Some(b)) => format!("input swipe {} {} {} {} {}", lim(x), lim(y), lim(a), lim(b), ms.unwrap_or(250).clamp(50, 3000)),
        _ => format!("input tap {} {}", lim(x), lim(y)),
    };
    shell(&serie, &cmd, 10).await.map(|_| ())
}

#[tauri::command]
pub async fn elo_android_tecla(serie: String, tecla: String) -> Result<(), String> {
    let k = tecla_android(&tecla).ok_or("Tecla desconhecida.")?;
    shell(&serie, &format!("input keyevent {k}"), 10).await.map(|_| ())
}

#[tauri::command]
pub async fn elo_android_texto(serie: String, texto: String) -> Result<(), String> {
    let t = texto_para_input(&texto)?;
    shell(&serie, &format!("input text {t}"), 10).await.map(|_| ())
}

#[tauri::command]
pub async fn elo_android_pasta(serie: String, caminho: String) -> Result<Vec<Item>, String> {
    if !caminho_ok(&caminho) {
        return Err("Só as pastas do armazenamento do celular.".into());
    }
    listar(&serie, &caminho).await
}

async fn listar(serie: &str, caminho: &str) -> Result<Vec<Item>, String> {
    let cmd = format!("find {}/ -mindepth 1 -maxdepth 1 -exec stat -c '%F|%s|%Y|%n' {{}} + 2>/dev/null; true", aspas(caminho.trim_end_matches('/')));
    Ok(ler_pasta(&shell(serie, &cmd, 20).await?))
}

/// Nomes já usados numa pasta do celular (para nunca sobrescrever).
pub(crate) async fn existentes(serie: &str, pasta: &str) -> Result<Vec<String>, String> {
    Ok(listar(serie, pasta).await?.into_iter().map(|i| i.nome).collect())
}

pub(crate) fn livre(pasta: &Path, nome: &str) -> PathBuf {
    let p = pasta.join(nome);
    if !p.exists() {
        return p;
    }
    let (base, ext) = match nome.rsplit_once('.') {
        Some((b, e)) if !b.is_empty() => (b.to_string(), format!(".{e}")),
        _ => (nome.to_string(), String::new()),
    };
    (2..1000).map(|i| pasta.join(format!("{base} ({i}){ext}"))).find(|p| !p.exists()).unwrap_or(p)
}

/// Copia um arquivo do celular para Transferências/Elo (nunca sobrescreve). Devolve o caminho no Mac.
#[tauri::command]
pub async fn elo_android_baixar(serie: String, caminho: String) -> Result<String, String> {
    if !serie_ok(&serie) || !caminho_ok(&caminho) {
        return Err("Arquivo inválido.".into());
    }
    let nome = caminho.rsplit('/').next().filter(|n| !n.is_empty() && *n != "." && !n.contains('\\')).ok_or("Nome inválido.")?;
    let pasta = crate::files::scoped("~/Downloads")?.join("Elo");
    std::fs::create_dir_all(&pasta).map_err(|e| e.to_string())?;
    let destino = livre(&pasta, nome);
    let d = destino.to_string_lossy().into_owned();
    rodar(&["-s", &serie, "pull", &caminho, &d], 600).await?;
    Ok(d)
}

/// Envia um arquivo do Mac (da pasta pessoal) para uma pasta do celular, sem sobrescrever. Devolve o nome usado.
#[tauri::command]
pub async fn elo_android_enviar(serie: String, arquivo: String, pasta: String) -> Result<String, String> {
    if !serie_ok(&serie) || !caminho_ok(&pasta) {
        return Err("Pasta do celular inválida.".into());
    }
    let local = crate::files::scoped(&arquivo)?;
    if !local.is_file() {
        return Err("Escolha um arquivo.".into());
    }
    let nome = local.file_name().and_then(|n| n.to_str()).ok_or("Nome inválido.")?;
    let nome = nome_livre(nome, &existentes(&serie, &pasta).await?);
    let destino = format!("{}/{}", pasta.trim_end_matches('/'), nome);
    if !caminho_ok(&destino) {
        return Err("Nome inválido.".into());
    }
    rodar(&["-s", &serie, "push", &local.to_string_lossy(), &destino], 600).await.map(|_| nome)
}

#[tauri::command]
pub async fn elo_android_apps(serie: String) -> Result<Vec<App>, String> {
    let lanc = match shell(&serie, "cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER", 20).await {
        Ok(s) if s.contains('/') || s.contains("packageName=") => s.lines().filter_map(|l| l.trim().split_once('/').map(|(p, _)| format!("package:{p}"))).chain(s.lines().filter(|l| l.contains("packageName=")).map(str::to_string)).collect::<Vec<_>>().join("\n"),
        _ => shell(&serie, "pm list packages", 20).await?,
    };
    let usuario = shell(&serie, "pm list packages -3", 20).await.unwrap_or_default();
    Ok(ler_apps(&lanc, &usuario))
}

#[tauri::command]
pub async fn elo_android_abrir(serie: String, pacote: String) -> Result<(), String> {
    if !pacote_ok(&pacote) {
        return Err("App inválido.".into());
    }
    shell(&serie, &format!("monkey -p {pacote} -c android.intent.category.LAUNCHER 1"), 15).await.map(|_| ())
}

/// Espelho em janela própria, fluido (60 quadros por segundo, com som), se a ferramenta estiver instalada.
#[tauri::command]
pub async fn elo_android_fluido(serie: String) -> Result<(), String> {
    let s = scrcpy().ok_or("O espelho fluido não está instalado.")?;
    if !serie_ok(&serie) {
        return Err("Aparelho inválido.".into());
    }
    let mut c = std::process::Command::new(s);
    c.args(["-s", &serie, "--window-title", "Elo"]).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    if let Some(a) = adb() {
        c.env("ADB", a);
    }
    let mut filho = c.spawn().map_err(|e| e.to_string())?;
    std::thread::spawn(move || filho.wait()); // recolhe o processo quando a janela fechar
    Ok(())
}

/// iPhone: a Apple não deixa outros apps espelharem nem controlarem o iPhone; o macOS tem o próprio espelhamento.
#[tauri::command]
pub fn elo_iphone_espelho() -> Result<(), String> {
    if !Path::new(ESPELHO_IPHONE).exists() {
        return Err("Este Mac não tem o Espelhamento do iPhone (precisa do macOS 15 ou mais novo).".into());
    }
    std::process::Command::new("/usr/bin/open").arg(ESPELHO_IPHONE).spawn().map(|_| ()).map_err(|e| e.to_string())
}

// ------------------------------------------------------------------ pareamento sem fio por QR (decisão #214)
//
// É o mesmo QR que o Android Studio usa: o Mac mostra `WIFI:T:ADB;S:<nome>;P:<senha>;;`, o celular o lê em
// Depuração por Wi‑Fi › Parear dispositivo com código QR e passa a anunciar `<nome>` como `_adb-tls-pairing._tcp`
// na rede local. O Mac acha o anúncio pelo `dns-sd` do próprio macOS (um processo só, enquanto a tela espera),
// roda `adb pair` com a senha e depois conecta no `_adb-tls-connect._tcp` do mesmo aparelho.
// A senha nunca vai para a interface em texto (só dentro do SVG do QR) e vale para uma tentativa.

pub fn qr_adb(nome: &str, senha: &str) -> String {
    format!("WIFI:T:ADB;S:{nome};P:{senha};;")
}

/// Linha do `dns-sd -B`: a instância anunciada (só "Add") do serviço pedido.
pub fn dnssd_instancia(linha: &str, servico: &str) -> Option<String> {
    let v: Vec<&str> = linha.split_whitespace().collect();
    (v.len() >= 7 && v[1] == "Add" && v[5].trim_end_matches('.').starts_with(servico)).then(|| v[6..].join(" "))
}

/// Linha do `dns-sd -L`: "… can be reached at nome.local.:porta (interface …)".
pub fn dnssd_destino(linha: &str) -> Option<(String, u16)> {
    let r = linha.split("can be reached at ").nth(1)?.split_whitespace().next()?;
    let (h, p) = r.rsplit_once(':')?;
    let h = h.trim_end_matches('.');
    (!h.is_empty()).then_some(())?;
    Some((h.to_string(), p.parse().ok().filter(|n: &u16| *n > 0)?))
}

/// Linha do `dns-sd -G v4`: o IPv4 do nome.
pub fn dnssd_ipv4(linha: &str) -> Option<String> {
    let v: Vec<&str> = linha.split_whitespace().collect();
    if v.len() < 6 || v[1] != "Add" {
        return None;
    }
    v[5].parse::<std::net::Ipv4Addr>().ok().map(|a| a.to_string())
}

/// Letras e números sem os que se confundem e sem `;:,"\` (que quebrariam o texto do QR).
fn aleatorio(n: usize) -> String {
    use rand::Rng;
    const A: &[u8] = b"abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut r = rand::rngs::OsRng;
    (0..n).map(|_| A[r.gen_range(0..A.len())] as char).collect()
}

struct ConviteAdb {
    nome: String,
    senha: String,
    expira: std::time::Instant,
}

static CONVITE_ADB: std::sync::Mutex<Option<ConviteAdb>> = std::sync::Mutex::new(None);
static CANCELAR_ADB: tokio::sync::Notify = tokio::sync::Notify::const_new();

fn dnssd() -> PathBuf {
    #[cfg(feature = "selftest")] // o autoteste usa um dns-sd de mentira (tools/dnssd-falso.sh)
    if let Some(p) = std::env::var_os("EXC_DNSSD").map(PathBuf::from).filter(|p| p.is_file()) {
        return p;
    }
    PathBuf::from("/usr/bin/dns-sd")
}

/// Roda o `dns-sd` até `f` achar o que procura numa linha (ou o tempo acabar). O processo morre ao sair.
async fn dnssd_ate<T>(args: &[&str], segundos: u64, mut f: impl FnMut(&str) -> Option<T>) -> Result<Option<T>, String> {
    use tokio::io::AsyncBufReadExt;
    let mut c = tokio::process::Command::new(dnssd());
    c.args(args).kill_on_drop(true).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null());
    let mut filho = c.spawn().map_err(|_| "Este Mac não tem o dns-sd para achar o celular na rede.".to_string())?;
    let saida = filho.stdout.take().ok_or("dns-sd sem saída")?;
    let mut linhas = tokio::io::BufReader::new(saida).lines();
    let achado = tokio::time::timeout(Duration::from_secs(segundos), async {
        while let Ok(Some(l)) = linhas.next_line().await {
            if let Some(v) = f(&l) {
                return Some(v);
            }
        }
        None
    })
    .await
    .unwrap_or(None);
    let _ = filho.kill().await;
    Ok(achado)
}

/// Instância do dns-sd → `ip:porta` (ou `nome.local:porta` se o IPv4 não vier).
async fn resolver(instancia: &str, servico: &str) -> Result<Option<(String, String)>, String> {
    let Some((host, porta)) = dnssd_ate(&["-L", instancia, servico, "local."], 8, dnssd_destino).await? else { return Ok(None) };
    let ip = dnssd_ate(&["-G", "v4", &host], 5, dnssd_ipv4).await?.unwrap_or_else(|| host.clone());
    Ok(Some((host, format!("{ip}:{porta}"))))
}

#[derive(Serialize)]
pub struct QrAdb {
    /// SVG do código (a senha não vai em texto).
    pub svg: String,
    pub nome: String,
    pub segundos: u64,
}

/// Novo QR de pareamento sem fio (vale 2 minutos e uma tentativa).
#[tauri::command]
pub fn elo_android_qr() -> Result<QrAdb, String> {
    let nome = format!("excalibur-{}", aleatorio(6));
    let senha = aleatorio(10);
    let svg = crate::elo::qr_svg(&qr_adb(&nome, &senha))?;
    *CONVITE_ADB.lock().map_err(|_| "estado do Elo")? = Some(ConviteAdb { nome: nome.clone(), senha, expira: std::time::Instant::now() + Duration::from_secs(120) });
    Ok(QrAdb { svg, nome, segundos: 120 })
}

#[tauri::command]
pub fn elo_android_qr_cancelar() {
    if let Ok(mut g) = CONVITE_ADB.lock() {
        *g = None;
    }
    CANCELAR_ADB.notify_waiters();
}

/// Espera o celular ler o QR, pareia e conecta. Devolve o endereço conectado.
#[tauri::command]
pub async fn elo_android_qr_aguardar() -> Result<String, String> {
    let (nome, senha, falta) = {
        let g = CONVITE_ADB.lock().map_err(|_| "estado do Elo")?;
        let c = g.as_ref().ok_or("Gere um código novo.")?;
        (c.nome.clone(), c.senha.clone(), c.expira.saturating_duration_since(std::time::Instant::now()).as_secs())
    };
    if falta == 0 {
        return Err("O código expirou. Gere outro.".into());
    }
    let achar = dnssd_ate(&["-B", "_adb-tls-pairing._tcp", "local."], falta, |l| dnssd_instancia(l, "_adb-tls-pairing._tcp").filter(|i| *i == nome));
    let achou = tokio::select! {
        r = achar => r?,
        _ = CANCELAR_ADB.notified() => return Err("Cancelado.".into()),
    };
    if achou.is_none() {
        return Err("O celular não apareceu na rede. Confira se ele está no mesmo Wi‑Fi e se leu o código em Depuração por Wi‑Fi › Parear dispositivo com código QR.".into());
    }
    if let Ok(mut g) = CONVITE_ADB.lock() {
        *g = None; // uma tentativa por código
    }
    let (host, par) = resolver(&nome, "_adb-tls-pairing._tcp").await?.ok_or("O celular apareceu, mas não respondeu com o endereço.")?;
    let s = String::from_utf8_lossy(&rodar(&["pair", &par, &senha], 20).await?).into_owned();
    if !s.to_lowercase().contains("success") {
        return Err(format!("O celular recusou o pareamento: {}", s.lines().next().unwrap_or("sem resposta")));
    }
    // conecta no serviço de conexão do mesmo aparelho (o nome do anúncio é outro; o host é o mesmo)
    let alvo = host.clone();
    let mut tentadas: Vec<String> = vec![];
    for _ in 0..4 {
        let Some(inst) = dnssd_ate(&["-B", "_adb-tls-connect._tcp", "local."], 10, |l| dnssd_instancia(l, "_adb-tls-connect._tcp").filter(|i| !tentadas.contains(i))).await? else { break };
        tentadas.push(inst.clone());
        if let Some((h, end)) = resolver(&inst, "_adb-tls-connect._tcp").await? {
            if h == alvo {
                let s = String::from_utf8_lossy(&rodar(&["connect", &end], 15).await?).into_owned();
                if s.contains("connected") {
                    return Ok(end);
                }
                return Err(format!("Pareou, mas não conectou: {}", s.lines().next().unwrap_or("")));
            }
        }
    }
    Err("Pareou. Agora toque em Conectar com o endereço da tela Depuração por Wi‑Fi do celular.".into())
}

// ------------------------------------------------------------------ arrastar arquivos do Finder (decisão #214)

/// Recebe o arquivo solto na aba Arquivos (corpo binário; cabeçalhos `serie`, `pasta`, `nome` codificados em URI),
/// grava numa pasta temporária e envia ao celular sem sobrescrever (`nome (2).ext`). Devolve o nome usado.
#[tauri::command]
pub async fn elo_android_soltar(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    const MAX: usize = 500 * 1024 * 1024;
    let cab = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(crate::estudio::urldecode).transpose();
    let (serie, pasta, nome) = (cab("serie")?.unwrap_or_default(), cab("pasta")?.unwrap_or_default(), cab("nome")?.unwrap_or_default());
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Arquivo ausente.".into()) };
    if bytes.len() > MAX {
        return Err("Arquivo grande demais para arrastar (limite de 500 MB); use Enviar do Mac para cá.".into());
    }
    let nome_ok = !nome.is_empty() && nome.len() <= 255 && !nome.starts_with('.') && !nome.contains(['/', '\\', '\0', '\n']);
    if !serie_ok(&serie) || !caminho_ok(&pasta) || !nome_ok {
        return Err("Arquivo ou pasta inválidos.".into());
    }
    let base = pasta.trim_end_matches('/');
    let final_ = nome_livre(&nome, &existentes(&serie, base).await?);
    let destino = format!("{base}/{final_}");
    if !caminho_ok(&destino) {
        return Err("Nome inválido.".into());
    }
    let tmp = std::env::temp_dir().join(format!("excalibur-elo-{}", aleatorio(12)));
    tokio::fs::write(&tmp, bytes).await.map_err(|e| e.to_string())?;
    let r = rodar(&["-s", &serie, "push", &tmp.to_string_lossy(), &destino], 600).await;
    let _ = tokio::fs::remove_file(&tmp).await;
    r.map(|_| final_)
}

/// `foto.jpg` → `foto (2).jpg` se já existir na pasta do celular. O armazenamento do Android não diferencia maiúsculas
/// de minúsculas: `Foto.JPG` e `foto.jpg` são o mesmo arquivo.
pub fn nome_livre(nome: &str, existentes: &[String]) -> String {
    let usados: std::collections::HashSet<String> = existentes.iter().map(|e| e.to_lowercase()).collect();
    let livre = |n: &str| !usados.contains(&n.to_lowercase());
    if livre(nome) {
        return nome.to_string();
    }
    let (base, ext) = match nome.rsplit_once('.') {
        Some((b, e)) if !b.is_empty() => (b.to_string(), format!(".{e}")),
        _ => (nome.to_string(), String::new()),
    };
    (2..1000).map(|i| format!("{base} ({i}){ext}")).find(|n| livre(n)).unwrap_or_else(|| format!("{base} ({}){ext}", aleatorio(4)))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn qr_e_dnssd() {
        assert_eq!(qr_adb("excalibur-ab12cd", "Xy23"), "WIFI:T:ADB;S:excalibur-ab12cd;P:Xy23;;");
        let b = " 7:40:05.456  Add        2   6 local.               _adb-tls-pairing._tcp. excalibur-ab12cd";
        assert_eq!(dnssd_instancia(b, "_adb-tls-pairing._tcp").as_deref(), Some("excalibur-ab12cd"));
        assert_eq!(dnssd_instancia(b, "_adb-tls-connect._tcp"), None);
        assert_eq!(dnssd_instancia(&b.replace("Add", "Rmv"), "_adb-tls-pairing._tcp"), None);
        assert_eq!(dnssd_instancia(" 7:34:09.993  Add 3 1 local. _airplay._tcp. MacBook Air de Fulano", "_airplay._tcp").as_deref(), Some("MacBook Air de Fulano"));
        assert_eq!(dnssd_instancia("Timestamp     A/R    Flags  if Domain               Service Type         Instance Name", "_adb-tls-pairing._tcp"), None);
        let l = " 7:34:21.369  excalibur-ab12cd._adb-tls-pairing._tcp.local. can be reached at Android-3.local.:37123 (interface 11) Flags: 1";
        assert_eq!(dnssd_destino(l), Some(("Android-3.local".into(), 37123)));
        assert_eq!(dnssd_destino("can be reached at .:0"), None);
        assert_eq!(dnssd_ipv4(" 7:34:24.393  Add  40000003      11  Android-3.local.          192.168.100.7       4500").as_deref(), Some("192.168.100.7"));
        assert_eq!(dnssd_ipv4(" 7:34:24.393  Add  40000003      11  Android-3.local.          fe80::1       4500"), None);
        let senha = aleatorio(10);
        assert_eq!(senha.len(), 10);
        assert!(senha.chars().all(|c| c.is_ascii_alphanumeric()));
    }

    /// Com o dns-sd de verdade: anuncia um "celular" neste Mac e confere que o Elo o acha e resolve o endereço.
    /// `cargo test dnssd_real -- --ignored` (precisa da rede local; não roda na bateria normal).
    #[test]
    #[ignore]
    fn dnssd_real() {
        let nome = format!("excalibur-{}", aleatorio(6));
        let mut anuncio = std::process::Command::new("/usr/bin/dns-sd").args(["-R", &nome, "_adb-tls-pairing._tcp", "local", "37099"]).stdout(std::process::Stdio::null()).spawn().expect("dns-sd");
        let rt = tokio::runtime::Runtime::new().expect("rt");
        let r = rt.block_on(async {
            let achou = dnssd_ate(&["-B", "_adb-tls-pairing._tcp", "local."], 15, |l| dnssd_instancia(l, "_adb-tls-pairing._tcp").filter(|i| *i == nome)).await;
            (achou, resolver(&nome, "_adb-tls-pairing._tcp").await)
        });
        let _ = anuncio.kill();
        assert_eq!(r.0.expect("browse").as_deref(), Some(nome.as_str()));
        let (host, end) = r.1.expect("resolve").expect("endereço");
        assert!(host.ends_with(".local") && end.ends_with(":37099"), "{host} {end}");
        assert!(end.split(':').next().unwrap_or("").parse::<std::net::Ipv4Addr>().is_ok(), "sem IPv4: {end}");
    }

    #[test]
    fn nomes_livres() {
        let v = vec!["foto.jpg".to_string(), "foto (2).jpg".to_string(), "leia".to_string()];
        assert_eq!(nome_livre("nova.png", &v), "nova.png");
        assert_eq!(nome_livre("foto.jpg", &v), "foto (3).jpg");
        assert_eq!(nome_livre("leia", &v), "leia (2)");
        assert_eq!(nome_livre("FOTO.JPG", &v), "FOTO (3).JPG");
    }

    #[test]
    fn aspas_seguras() {
        assert_eq!(aspas("a b"), "'a b'");
        assert_eq!(aspas("it's"), "'it'\\''s'");
        assert_eq!(aspas("$(rm -rf /)"), "'$(rm -rf /)'");
    }

    #[test]
    fn validacoes() {
        assert!(serie_ok("R58M12ABC") && serie_ok("192.168.0.5:37851") && serie_ok("adb-R58-x._adb-tls-connect._tcp"));
        assert!(!serie_ok("-x") && !serie_ok("a b") && !serie_ok("a;b") && !serie_ok(""));
        assert!(pacote_ok("com.whatsapp") && pacote_ok("org.telegram.messenger"));
        assert!(!pacote_ok("whatsapp") && !pacote_ok("com.x;rm") && !pacote_ok("com..x") && !pacote_ok("com.x y"));
        assert!(endereco_ok("192.168.0.5:37851") && endereco_ok("pixel.local:5555"));
        assert!(!endereco_ok("192.168.0.5") && !endereco_ok("-x:1") && !endereco_ok("a b:1") && !endereco_ok("h:0"));
        assert!(caminho_ok("/sdcard") && caminho_ok("/sdcard/DCIM/Camera") && caminho_ok("/storage/emulated/0/Download"));
        assert!(!caminho_ok("/data/data") && !caminho_ok("/sdcard/../data") && !caminho_ok("/sdcardx") && !caminho_ok("/sdcard/a\nb"));
    }

    #[test]
    fn aparelhos() {
        let s = "List of devices attached\nR58M12ABC              device usb:1-1 product:a52 model:SM_A525M device:a52q transport_id:1\n192.168.0.5:37851 unauthorized transport_id:2\n\n";
        let v = ler_aparelhos(s);
        assert_eq!(v.len(), 2);
        assert_eq!(v[0], Aparelho { serie: "R58M12ABC".into(), estado: "device".into(), modelo: "SM A525M".into(), wifi: false });
        assert!(v[1].wifi && v[1].estado == "unauthorized");
    }

    #[test]
    fn pasta() {
        let s = "regular file|2048|1700000000|/sdcard/b.txt\ndirectory|4096|1700000001|/sdcard/DCIM\ndirectory|4096|1|/sdcard/.thumbnails\nregular file|10|5|/sdcard/A foto|1.jpg\nlixo\n";
        let v = ler_pasta(s);
        assert_eq!(v.iter().map(|i| i.nome.as_str()).collect::<Vec<_>>(), ["DCIM", "A foto|1.jpg", "b.txt"]);
        assert!(v[0].pasta && !v[2].pasta && v[2].tamanho == 2048);
    }

    #[test]
    fn apps() {
        let l = "package:com.whatsapp\npackageName=com.android.settings\npackage:com.whatsapp\npackage:com.exemplo.meu_app\npackage:x;y\n";
        let v = ler_apps(l, "package:com.whatsapp\npackage:com.exemplo.meu_app\n");
        assert_eq!(v.iter().map(|a| a.nome.as_str()).collect::<Vec<_>>(), ["Configurações", "Meu app", "WhatsApp"]);
        assert!(v[0].sistema && !v[2].sistema);
        assert_eq!(nome_do_pacote("com.google.android.apps.youtube.music"), "Music");
    }

    #[test]
    fn texto() {
        assert_eq!(texto_para_input("oi tudo bem").unwrap(), "'oi%studo%sbem'");
        assert_eq!(texto_para_input("it's 100%").unwrap(), "'it'\\''s%s100\\%'");
        assert!(texto_para_input("ação").is_err() && texto_para_input("").is_err());
        assert_eq!(tecla_android("voltar"), Some(4));
        assert_eq!(tecla_android("x"), None);
    }
}
