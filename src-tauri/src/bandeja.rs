//! Bandeja da barra superior: bateria, Wi‑Fi, Bluetooth e volume **lidos do macOS de verdade**.
//! Leitura por ferramentas do sistema (`pmset`, `networksetup`, `ipconfig`, `system_profiler`, `osascript`);
//! nada de rede, nada inventado: o que não dá para ler volta `None` e a barra esconde o ícone.
//! Ações reais: volume e mudo (osascript), ligar/desligar o Wi‑Fi (networksetup) e abrir o painel certo dos
//! Ajustes do Sistema. Bluetooth só é lido (ligar/desligar exigiria ferramenta de terceiros): o botão abre os Ajustes.
//! Brilho da tela embutida pelo DisplayServices do macOS (carregado só quando a Albion pede); monitor externo que não
//! aceita o comando volta `None` e o controle não aparece.

use serde::Serialize;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

/// Dispositivo do Wi‑Fi (ex.: en0): não muda com o app aberto, então é lido uma vez só.
static DISPOSITIVO: OnceLock<Option<String>> = OnceLock::new();
/// Bluetooth vem do `system_profiler` (o comando mais caro da bandeja): no máximo a cada 5 min.
static BLUETOOTH: Mutex<Option<(Instant, Option<bool>)>> = Mutex::new(None);
const BLUETOOTH_VALIDADE: Duration = Duration::from_secs(300);

fn dispositivo() -> Option<String> {
    DISPOSITIVO.get_or_init(|| rodar("/usr/sbin/networksetup", &["-listallhardwareports"]).and_then(|s| dispositivo_wifi(&s))).clone()
}

fn bluetooth(forcar: bool) -> Option<bool> {
    let mut g = match BLUETOOTH.lock() {
        Ok(g) => g,
        Err(_) => return None,
    };
    if let Some((quando, valor)) = *g {
        if !forcar && quando.elapsed() < BLUETOOTH_VALIDADE {
            return valor;
        }
    }
    let v = rodar("/usr/sbin/system_profiler", &["SPBluetoothDataType", "-json"]).and_then(|s| ler_bluetooth(&s));
    *g = Some((Instant::now(), v));
    v
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Bateria {
    pub percentual: u8,
    pub carregando: bool,
    pub na_tomada: bool,
    /// "4:18" quando o macOS estima; None enquanto calcula.
    pub restante: Option<String>,
}

#[derive(Serialize, Debug, PartialEq, Default)]
pub struct WiFi {
    pub dispositivo: Option<String>,
    pub ligado: bool,
    pub conectado: bool,
    /// O macOS esconde o nome da rede de apps sem permissão de Localização: pode vir None mesmo conectado.
    pub rede: Option<String>,
    pub ip: Option<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Volume {
    pub nivel: u8,
    pub mudo: bool,
}

#[derive(Serialize, Debug)]
pub struct Bandeja {
    pub bateria: Option<Bateria>,
    pub wifi: WiFi,
    pub bluetooth: Option<bool>,
    pub volume: Option<Volume>,
    /// brilho da tela principal, 0 a 100 (None: monitor que não deixa o macOS mudar o brilho)
    pub brilho: Option<u8>,
}

fn rodar(prog: &str, args: &[&str]) -> Option<String> {
    let o = Command::new(prog).args(args).output().ok()?;
    o.status.success().then(|| String::from_utf8_lossy(&o.stdout).into_owned())
}

/// `pmset -g batt` → bateria (None em Mac sem bateria).
pub fn ler_bateria(s: &str) -> Option<Bateria> {
    let linha = s.lines().find(|l| l.contains("InternalBattery"))?;
    let pct = linha.split('%').next()?.rsplit(|c: char| !c.is_ascii_digit()).next()?.parse::<u8>().ok()?;
    let estado = linha.split(';').nth(1).map(|x| x.trim().to_lowercase()).unwrap_or_default();
    let restante = linha
        .split(';')
        .nth(2)
        .and_then(|x| x.split_whitespace().next())
        .filter(|t| t.contains(':') && t.chars().all(|c| c.is_ascii_digit() || c == ':') && *t != "0:00")
        .map(String::from);
    Some(Bateria {
        percentual: pct.min(100),
        carregando: estado == "charging" || estado == "finishing charge",
        na_tomada: s.contains("'AC Power'"),
        restante,
    })
}

/// `osascript -e "get volume settings"` → volume.
pub fn ler_volume(s: &str) -> Option<Volume> {
    let campo = |nome: &str| s.split(',').map(str::trim).find_map(|p| p.strip_prefix(nome)).map(str::trim);
    let nivel = campo("output volume:")?.parse::<u8>().ok()?;
    Some(Volume { nivel: nivel.min(100), mudo: campo("output muted:") == Some("true") })
}

/// Saída de `networksetup -listallhardwareports` → dispositivo do Wi‑Fi (ex.: en0).
pub fn dispositivo_wifi(s: &str) -> Option<String> {
    let mut linhas = s.lines();
    while let Some(l) = linhas.next() {
        if l.trim() == "Hardware Port: Wi-Fi" || l.trim() == "Hardware Port: AirPort" {
            return linhas.next()?.trim().strip_prefix("Device: ").map(|d| d.trim().to_string());
        }
    }
    None
}

/// `system_profiler SPBluetoothDataType -json` → ligado?
pub fn ler_bluetooth(s: &str) -> Option<bool> {
    let v: serde_json::Value = serde_json::from_str(s).ok()?;
    match v["SPBluetoothDataType"][0]["controller_properties"]["controller_state"].as_str()? {
        "attrib_on" => Some(true),
        "attrib_off" => Some(false),
        _ => None,
    }
}

/// `ipconfig getsummary <dev>` → (conectado, nome da rede se o macOS mostrar).
pub fn ler_resumo_wifi(s: &str) -> (bool, Option<String>) {
    let mut ativo = false;
    let mut rede = None;
    for l in s.lines().map(str::trim) {
        if let Some(v) = l.strip_prefix("LinkStatusActive :") {
            ativo = v.trim() == "TRUE";
        } else if let Some(v) = l.strip_prefix("SSID :") {
            let v = v.trim();
            if !v.is_empty() && v != "<redacted>" {
                rede = Some(v.to_string());
            }
        }
    }
    (ativo, rede)
}

fn wifi() -> WiFi {
    let Some(dev) = dispositivo() else {
        return WiFi::default();
    };
    let ligado = rodar("/usr/sbin/networksetup", &["-getairportpower", &dev]).is_some_and(|s| s.trim_end().ends_with(": On"));
    let (conectado, rede) = if ligado { rodar("/usr/sbin/ipconfig", &["getsummary", &dev]).map(|s| ler_resumo_wifi(&s)).unwrap_or((false, None)) } else { (false, None) };
    let ip = if conectado { rodar("/usr/sbin/ipconfig", &["getifaddr", &dev]).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) } else { None };
    WiFi { dispositivo: Some(dev), ligado, conectado, rede, ip }
}

/// `completo` = o usuário abriu um painel: relê também o Bluetooth (fora do cache de 5 min).
#[tauri::command]
pub async fn tray_status(completo: Option<bool>) -> Result<Bandeja, String> {
    let forcar = completo.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || Bandeja {
        bateria: rodar("/usr/bin/pmset", &["-g", "batt"]).and_then(|s| ler_bateria(&s)),
        wifi: wifi(),
        bluetooth: bluetooth(forcar),
        volume: rodar("/usr/bin/osascript", &["-e", "get volume settings"]).and_then(|s| ler_volume(&s)),
        brilho: brilho::ler(),
    })
    .await
    .map_err(|e| e.to_string())
}

fn osa(script: &str) -> Result<(), String> {
    rodar("/usr/bin/osascript", &["-e", script]).map(|_| ()).ok_or_else(|| "O macOS não aceitou a mudança de volume.".to_string())
}

#[tauri::command]
pub fn tray_set_volume(nivel: u8) -> Result<(), String> {
    osa(&format!("set volume output volume {}", nivel.min(100)))
}

#[tauri::command]
pub fn tray_set_brightness(nivel: u8) -> Result<(), String> {
    brilho::mudar(nivel.min(100))
}

/// Brilho da tela principal pelo DisplayServices (framework do sistema, sem processo externo). Só a tela embutida e
/// alguns monitores da Apple aceitam; nos outros a leitura falha e a Albion esconde o controle.
#[cfg(target_os = "macos")]
mod brilho {
    use std::ffi::{c_char, c_int, c_void};
    use std::sync::OnceLock;

    type Ler = unsafe extern "C" fn(u32, *mut f32) -> c_int;
    type Mudar = unsafe extern "C" fn(u32, f32) -> c_int;
    extern "C" {
        fn dlopen(caminho: *const c_char, modo: c_int) -> *mut c_void;
        fn dlsym(lib: *mut c_void, nome: *const c_char) -> *mut c_void;
    }
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGMainDisplayID() -> u32;
    }

    fn funcoes() -> Option<(Ler, Mudar)> {
        static F: OnceLock<Option<(usize, usize)>> = OnceLock::new();
        let (l, m) = (*F.get_or_init(|| {
            // SAFETY: caminho e nomes são C strings constantes; dlopen/dlsym só devolvem ponteiros (nulos se faltar)
            unsafe {
                let lib = dlopen(c"/System/Library/PrivateFrameworks/DisplayServices.framework/DisplayServices".as_ptr(), 1);
                if lib.is_null() {
                    return None;
                }
                let l = dlsym(lib, c"DisplayServicesGetBrightness".as_ptr());
                let m = dlsym(lib, c"DisplayServicesSetBrightness".as_ptr());
                (!l.is_null() && !m.is_null()).then_some((l as usize, m as usize))
            }
        }))?;
        // SAFETY: os símbolos têm essas assinaturas no DisplayServices (id da tela, brilho de 0 a 1)
        unsafe { Some((std::mem::transmute::<usize, Ler>(l), std::mem::transmute::<usize, Mudar>(m))) }
    }

    pub fn ler() -> Option<u8> {
        let (ler, _) = funcoes()?;
        let mut v = -1.0f32;
        // SAFETY: função do sistema que escreve um f32 no ponteiro dado
        let erro = unsafe { ler(CGMainDisplayID(), &mut v) };
        (erro == 0 && (0.0..=1.0).contains(&v)).then(|| (v * 100.0).round() as u8)
    }

    pub fn mudar(nivel: u8) -> Result<(), String> {
        let (_, mudar) = funcoes().ok_or("Este Mac não deixa mudar o brilho por aqui.")?;
        // SAFETY: função do sistema; o valor vai de 0 a 1
        let erro = unsafe { mudar(CGMainDisplayID(), f32::from(nivel) / 100.0) };
        if erro == 0 { Ok(()) } else { Err("Este monitor não deixa o macOS mudar o brilho.".into()) }
    }
}

#[cfg(not(target_os = "macos"))]
mod brilho {
    pub fn ler() -> Option<u8> {
        None
    }
    pub fn mudar(_: u8) -> Result<(), String> {
        Err("Brilho só no macOS por enquanto.".into())
    }
}

#[tauri::command]
pub fn tray_set_muted(mudo: bool) -> Result<(), String> {
    osa(if mudo { "set volume output muted true" } else { "set volume output muted false" })
}

#[tauri::command]
pub fn tray_wifi_power(ligar: bool) -> Result<(), String> {
    let dev = dispositivo().ok_or("Este Mac não tem Wi‑Fi.")?;
    rodar("/usr/sbin/networksetup", &["-setairportpower", &dev, if ligar { "on" } else { "off" }])
        .map(|_| ())
        .ok_or_else(|| "O macOS não permitiu mudar o Wi‑Fi.".to_string())
}

/// Abre um painel dos Ajustes do Sistema (lista fechada; nada vindo da interface vira URL).
#[tauri::command]
pub fn tray_open(painel: String) -> Result<(), String> {
    let url = match painel.as_str() {
        "wifi" => "x-apple.systempreferences:com.apple.wifi-settings-extension",
        "bluetooth" => "x-apple.systempreferences:com.apple.BluetoothSettings",
        "som" => "x-apple.systempreferences:com.apple.Sound-Settings.extension",
        "bateria" => "x-apple.systempreferences:com.apple.Battery-Settings.extension",
        "data" => "x-apple.systempreferences:com.apple.Date-Time-Settings.extension",
        _ => return Err("Painel desconhecido.".into()),
    };
    rodar("/usr/bin/open", &[url]).map(|_| ()).ok_or_else(|| "Não foi possível abrir os Ajustes do Sistema.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bateria_descarregando_carregando_e_sem_bateria() {
        let b = ler_bateria("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=7340131)\t35%; discharging; 4:18 remaining present: true\n").unwrap();
        assert_eq!(b, Bateria { percentual: 35, carregando: false, na_tomada: false, restante: Some("4:18".into()) });
        let c = ler_bateria("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t100%; charged; 0:00 remaining present: true\n").unwrap();
        assert!(c.na_tomada && !c.carregando && c.percentual == 100 && c.restante.is_none());
        let d = ler_bateria("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t80%; charging; (no estimate) present: true\n").unwrap();
        assert!(d.carregando && d.restante.is_none());
        assert!(ler_bateria("Now drawing from 'AC Power'\n").is_none());
    }

    #[test]
    fn volume_e_mudo() {
        assert_eq!(ler_volume("output volume:63, input volume:50, alert volume:100, output muted:true"), Some(Volume { nivel: 63, mudo: true }));
        assert_eq!(ler_volume("output volume:7, input volume:50, alert volume:100, output muted:false"), Some(Volume { nivel: 7, mudo: false }));
        assert_eq!(ler_volume("output volume:missing value, output muted:missing value"), None);
    }

    #[test]
    fn brilho_le_sem_mudar() {
        // na tela embutida vem 0–100; em Mac sem tela que aceite, None (e o controle some)
        let b = super::brilho::ler();
        println!("brilho: {b:?}");
        assert!(b.is_none_or(|v| v <= 100));
    }

    #[test]
    fn wifi_dispositivo_e_resumo() {
        let portas = "Hardware Port: Ethernet\nDevice: en3\n\nHardware Port: Wi-Fi\nDevice: en0\nEthernet Address: x\n";
        assert_eq!(dispositivo_wifi(portas).as_deref(), Some("en0"));
        assert_eq!(dispositivo_wifi("Hardware Port: Ethernet\nDevice: en3\n"), None);
        assert_eq!(ler_resumo_wifi("  LinkStatusActive : TRUE\n  SSID : <redacted>\n"), (true, None));
        assert_eq!(ler_resumo_wifi("  LinkStatusActive : TRUE\n  SSID : Casa 5G\n"), (true, Some("Casa 5G".into())));
        assert_eq!(ler_resumo_wifi("  LinkStatusActive : FALSE\n"), (false, None));
    }

    #[test]
    fn bluetooth_estado() {
        let on = r#"{"SPBluetoothDataType":[{"controller_properties":{"controller_state":"attrib_on"}}]}"#;
        let off = r#"{"SPBluetoothDataType":[{"controller_properties":{"controller_state":"attrib_off"}}]}"#;
        assert_eq!(ler_bluetooth(on), Some(true));
        assert_eq!(ler_bluetooth(off), Some(false));
        assert_eq!(ler_bluetooth("{}"), None);
    }
}
