//! Gestor de USB (decisão #119): o que está ligado nas portas USB, as unidades removíveis, homologação, histórico e
//! as operações de formatar, apagar e ejetar — com proteção dura dos discos internos e do sistema.
//!
//! Uma camada por sistema, cada uma com leitores puros (testados em qualquer máquina com amostras reais de saída):
//! - **macOS**: `system_profiler SPUSBHostDataType -json` (aparelhos) e `diskutil … -plist` (discos e volumes);
//!   formatar/apagar/ejetar pelo `diskutil`, que não pede senha para disco externo;
//! - **Linux**: `/sys/bus/usb/devices` (aparelhos, sem processo) e `lsblk -J` (discos); ações por `udisksctl` e, para
//!   formatar/apagar, `pkexec` (o sistema pede a senha de administrador a cada operação);
//! - **Windows**: PowerShell (`Get-PnpDevice`, `Get-Disk`, `Get-Volume`); ações por `Format-Volume`/`Clear-Disk`, com
//!   elevação pedida pelo UAC a cada operação.
//!
//! Sem a extensão de segurança do sistema (Endpoint Security, que exige credencial da Apple), o Excalibur **não bloqueia**
//! um aparelho: ele detecta, avisa e ejeta o que não está homologado. Bloqueio e "somente leitura" aparecem desligados e
//! explicados. Leveza: com a vigilância desligada (padrão) nada roda; ligada, observa a pasta de volumes (sem processo) e
//! confere a lista de aparelhos a cada 60 s.

// os leitores do macOS ficam sem uso no Linux e no Windows (são testados em qualquer máquina)
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use crate::db::with;
use crate::state::now_secs;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use std::process::Command;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS usb_cfg(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS usb_homologados(chave TEXT PRIMARY KEY, nome TEXT NOT NULL DEFAULT '', criado INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usb_eventos(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, tipo TEXT NOT NULL,
  chave TEXT NOT NULL DEFAULT '', nome TEXT NOT NULL DEFAULT '', detalhe TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS usb_eventos_at ON usb_eventos(at);
";

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn run<T>(app: &AppHandle, f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    with(app, |c| Ok(f(c)))?
}

#[allow(dead_code)] // nem toda plataforma usa
fn rodar(prog: &str, args: &[&str]) -> Result<String, String> {
    let o = Command::new(prog).args(args).output().map_err(|e| format!("{prog} indisponível: {e}"))?;
    if !o.status.success() {
        let err = String::from_utf8_lossy(&o.stderr);
        let out = String::from_utf8_lossy(&o.stdout);
        let msg = if err.trim().is_empty() { out } else { err };
        return Err(msg.trim().lines().last().unwrap_or("falhou").to_string());
    }
    Ok(String::from_utf8_lossy(&o.stdout).into_owned())
}

// ================================================================ modelo

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
pub struct Aparelho {
    /// vid:pid:série (ou vid:pid sem série) — a chave da homologação
    pub chave: String,
    pub nome: String,
    pub fabricante: String,
    pub vid: String,
    pub pid: String,
    pub serie: String,
    /// armazenamento | hub | entrada | audio | camera | rede | outro
    pub tipo: String,
    pub velocidade: String,
    pub porta: String,
    /// discos (ids do sistema) que pertencem a este aparelho
    pub discos: Vec<String>,
    pub homologado: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
pub struct Volume {
    pub id: String,
    pub nome: String,
    pub montagem: String,
    pub fs: String,
    pub tamanho: u64,
    pub livre: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
pub struct Disco {
    pub id: String,
    pub nome: String,
    pub protocolo: String,
    pub interno: bool,
    pub removivel: bool,
    pub virtual_: bool,
    pub sistema: bool,
    pub tamanho: u64,
    pub esquema: String,
    pub saude: String,
    pub volumes: Vec<Volume>,
    /// None = pode formatar/apagar; Some(motivo) = protegido
    pub protegido: Option<String>,
    pub chave: String,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct Inventario {
    pub aparelhos: Vec<Aparelho>,
    pub discos: Vec<Disco>,
    pub plataforma: &'static str,
    pub avisos: Vec<String>,
}

fn hex4(s: &str) -> String {
    // "0x0781", "0x781  (SanDisk Corporation)", "0781", 1921 → "0781"
    let t = s.trim();
    let t = t.split_whitespace().next().unwrap_or("");
    let t = t.trim_start_matches("0x").trim_start_matches("0X");
    match u32::from_str_radix(t, 16) {
        Ok(v) if v <= 0xffff => format!("{v:04x}"),
        _ => String::new(),
    }
}

pub fn chave(vid: &str, pid: &str, serie: &str) -> String {
    let s: String = serie.trim().chars().filter(|c| c.is_ascii_graphic()).take(64).collect();
    if s.is_empty() || s.chars().all(|c| c == '0') {
        format!("{vid}:{pid}")
    } else {
        format!("{vid}:{pid}:{s}")
    }
}

/// Tipo do aparelho pelo nome (só para ícone e para saber se dá para ejetar).
pub fn tipo_por_nome(nome: &str, tem_disco: bool) -> &'static str {
    if tem_disco {
        return "armazenamento";
    }
    let n = nome.to_lowercase();
    let tem = |ws: &[&str]| ws.iter().any(|w| n.contains(w));
    if tem(&["hub"]) {
        "hub"
    } else if tem(&["keyboard", "teclado", "mouse", "trackpad", "receiver", "gamepad", "controller", "hid"]) {
        "entrada"
    } else if tem(&["audio", "headset", "speaker", "microphone", "mic", "dac", "fone"]) {
        "audio"
    } else if tem(&["camera", "cam", "webcam", "video"]) {
        "camera"
    } else if tem(&["ethernet", "lan", "network", "wireless", "wi-fi", "wifi", "bluetooth"]) {
        "rede"
    } else if tem(&["flash", "disk", "drive", "storage", "card reader", "ssd", "pendrive", "usb3.0", "mass"]) {
        "armazenamento"
    } else {
        "outro"
    }
}

// ================================================================ proteção (pura)

/// O que impede formatar ou apagar um disco. Vale para as três plataformas.
pub fn protecao(d: &Disco, permitir_virtual: bool) -> Option<String> {
    if d.sistema {
        return Some("Disco do sistema: nunca pode ser formatado aqui.".into());
    }
    if d.interno {
        return Some("Disco interno: o Excalibur só formata unidades removíveis.".into());
    }
    if d.virtual_ && !permitir_virtual {
        return Some("Imagem de disco, não uma unidade USB.".into());
    }
    let p = d.protocolo.to_lowercase();
    let ok = p == "usb" || p == "secure digital" || p == "sd" || p == "mmc" || (permitir_virtual && p == "disk image");
    if !ok {
        return Some(format!("Conexão {} não é USB nem cartão de memória.", if d.protocolo.is_empty() { "desconhecida" } else { &d.protocolo }));
    }
    if d.volumes.iter().any(|v| v.montagem == "/" || v.montagem.starts_with("/System") || v.montagem == "/boot" || v.montagem.eq_ignore_ascii_case("C:\\")) {
        return Some("Tem um volume do sistema montado.".into());
    }
    None
}

/// Rótulo que a pessoa precisa digitar para confirmar: o nome do primeiro volume ou, sem volume, o id do disco.
pub fn rotulo_confirmacao(d: &Disco) -> String {
    d.volumes.iter().map(|v| v.nome.trim()).find(|n| !n.is_empty()).map(str::to_string).unwrap_or_else(|| d.id.clone())
}

pub const SISTEMAS: [(&str, &str); 6] = [("exfat", "exFAT"), ("fat32", "FAT32"), ("ntfs", "NTFS"), ("ext4", "ext4"), ("apfs", "APFS"), ("hfs", "Mac OS Expandido")];

/// Sistemas de arquivos que esta plataforma sabe criar.
pub fn sistemas_disponiveis(plataforma: &str) -> Vec<&'static str> {
    match plataforma {
        "macos" => vec!["exfat", "fat32", "apfs", "hfs"],
        "linux" => vec!["exfat", "fat32", "ntfs", "ext4"],
        "windows" => vec!["exfat", "fat32", "ntfs"],
        _ => vec![],
    }
}

/// Valida e ajusta o rótulo novo para o sistema de arquivos.
pub fn rotulo_novo(fs: &str, rotulo: &str) -> Result<String, String> {
    let r: String = rotulo.trim().chars().filter(|c| !c.is_control() && !"/\\:*?\"<>|".contains(*c)).collect();
    let (max, maiusc) = match fs {
        "fat32" => (11, true),
        "exfat" => (15, false),
        "ntfs" => (32, false),
        "ext4" => (16, false),
        "apfs" | "hfs" => (64, false),
        _ => return Err("Sistema de arquivos desconhecido.".into()),
    };
    let r = if maiusc { r.to_uppercase() } else { r };
    if fs == "fat32" && !r.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == ' ') {
        return Err("No FAT32 o nome só pode ter letras sem acento, números, espaço, - e _.".into());
    }
    if r.is_empty() {
        return Err("Dê um nome à unidade.".into());
    }
    if r.chars().count() > max {
        return Err(format!("Nome longo demais para {}: no máximo {max} caracteres.", SISTEMAS.iter().find(|(k, _)| *k == fs).map(|(_, n)| *n).unwrap_or(fs)));
    }
    Ok(r)
}

/// Passos (programa + argumentos) para formatar, por plataforma. Puro: testado em qualquer máquina.
pub fn plano_formatar(plataforma: &str, d: &Disco, fs: &str, esquema: &str, rotulo: &str) -> Result<Vec<Vec<String>>, String> {
    if !sistemas_disponiveis(plataforma).contains(&fs) {
        return Err(format!("{} não pode ser criado neste sistema.", SISTEMAS.iter().find(|(k, _)| *k == fs).map(|(_, n)| *n).unwrap_or(fs)));
    }
    let esquema = match esquema {
        "gpt" => "gpt",
        "mbr" => "mbr",
        _ => return Err("Esquema de partição deve ser GPT ou MBR.".into()),
    };
    let v = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    Ok(match plataforma {
        "macos" => {
            let f = match fs {
                "exfat" => "ExFAT",
                "fat32" => "MS-DOS FAT32",
                "apfs" => "APFS",
                _ => "JHFS+",
            };
            if fs == "apfs" && esquema == "mbr" {
                return Err("APFS precisa de GPT.".into());
            }
            vec![v(&["/usr/sbin/diskutil", "eraseDisk", f, rotulo, if esquema == "gpt" { "GPT" } else { "MBR" }, &d.id])]
        }
        "linux" => {
            let dev = format!("/dev/{}", d.id);
            let part = if d.id.chars().last().is_some_and(|c| c.is_ascii_digit()) { format!("{dev}p1") } else { format!("{dev}1") };
            let tipo = match fs {
                "fat32" => "fat32",
                "ntfs" => "ntfs",
                "ext4" => "ext4",
                _ => "ntfs", // exFAT usa o tipo 0x07 (o mesmo do NTFS) no MBR
            };
            let mkfs = match fs {
                "exfat" => v(&["pkexec", "mkfs.exfat", "-n", rotulo, &part]),
                "fat32" => v(&["pkexec", "mkfs.vfat", "-F", "32", "-n", rotulo, &part]),
                "ntfs" => v(&["pkexec", "mkfs.ntfs", "-f", "-L", rotulo, &part]),
                _ => v(&["pkexec", "mkfs.ext4", "-F", "-L", rotulo, &part]),
            };
            let mut p: Vec<Vec<String>> = d.volumes.iter().filter(|x| !x.montagem.is_empty()).map(|x| v(&["udisksctl", "unmount", "-b", &format!("/dev/{}", x.id)])).collect();
            p.push(v(&["pkexec", "parted", "-s", &dev, "mklabel", if esquema == "gpt" { "gpt" } else { "msdos" }, "mkpart", "primary", tipo, "1MiB", "100%"]));
            p.push(mkfs);
            p
        }
        "windows" => {
            let n = d.id.trim_start_matches("disk");
            if !n.chars().all(|c| c.is_ascii_digit()) || n.is_empty() {
                return Err("Número de disco inválido.".into());
            }
            let f = match fs {
                "exfat" => "exFAT",
                "fat32" => "FAT32",
                _ => "NTFS",
            };
            let rot = rotulo.replace('\'', "''");
            let script = format!(
                "$ErrorActionPreference='Stop'; Clear-Disk -Number {n} -RemoveData -RemoveOEM -Confirm:$false; Initialize-Disk -Number {n} -PartitionStyle {}; New-Partition -DiskNumber {n} -UseMaximumSize -AssignDriveLetter | Format-Volume -FileSystem {f} -NewFileSystemLabel '{rot}' -Confirm:$false",
                if esquema == "gpt" { "GPT" } else { "MBR" }
            );
            vec![v(&["powershell", "-NoProfile", "-Command", &format!("Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command',\"{}\"", script.replace('"', "`\""))])]
        }
        _ => return Err("Sistema operacional sem suporte.".into()),
    })
}

/// Passos para apagar sobrescrevendo (zeros ou aleatório, uma passada). Depois disso a unidade fica sem formatação.
pub fn plano_apagar(plataforma: &str, d: &Disco, aleatorio: bool) -> Result<Vec<Vec<String>>, String> {
    let v = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    Ok(match plataforma {
        "macos" => vec![v(&["/usr/sbin/diskutil", "secureErase", if aleatorio { "1" } else { "0" }, &d.id])],
        "linux" => {
            let mut p: Vec<Vec<String>> = d.volumes.iter().filter(|x| !x.montagem.is_empty()).map(|x| v(&["udisksctl", "unmount", "-b", &format!("/dev/{}", x.id)])).collect();
            p.push(v(&["pkexec", "dd", if aleatorio { "if=/dev/urandom" } else { "if=/dev/zero" }, &format!("of=/dev/{}", d.id), "bs=4M", "oflag=direct", "status=progress"]));
            p
        }
        "windows" => {
            if aleatorio {
                return Err("No Windows a sobrescrita é com zeros (formatação completa).".into());
            }
            let n = d.id.trim_start_matches("disk");
            if !n.chars().all(|c| c.is_ascii_digit()) || n.is_empty() {
                return Err("Número de disco inválido.".into());
            }
            let script = format!("$ErrorActionPreference='Stop'; Clear-Disk -Number {n} -RemoveData -RemoveOEM -Confirm:$false; Initialize-Disk -Number {n} -PartitionStyle GPT; New-Partition -DiskNumber {n} -UseMaximumSize -AssignDriveLetter | Format-Volume -FileSystem exFAT -Full -Confirm:$false; Clear-Disk -Number {n} -RemoveData -Confirm:$false");
            vec![v(&["powershell", "-NoProfile", "-Command", &format!("Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command',\"{script}\"")])]
        }
        _ => return Err("Sistema operacional sem suporte.".into()),
    })
}

pub fn plano_ejetar(plataforma: &str, d: &Disco) -> Result<Vec<Vec<String>>, String> {
    let v = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    Ok(match plataforma {
        "macos" => vec![v(&["/usr/sbin/diskutil", "eject", &d.id])],
        "linux" => {
            let mut p: Vec<Vec<String>> = d.volumes.iter().filter(|x| !x.montagem.is_empty()).map(|x| v(&["udisksctl", "unmount", "-b", &format!("/dev/{}", x.id)])).collect();
            p.push(v(&["udisksctl", "power-off", "-b", &format!("/dev/{}", d.id)]));
            p
        }
        "windows" => {
            let letras: Vec<String> = d.volumes.iter().filter_map(|x| x.montagem.chars().next().filter(|c| c.is_ascii_alphabetic()).map(|c| format!("'{c}:'"))).collect();
            if letras.is_empty() {
                return Err("A unidade não tem letra; ejete pelo ícone da bandeja do Windows.".into());
            }
            vec![v(&["powershell", "-NoProfile", "-Command", &format!("$s=New-Object -ComObject Shell.Application; foreach($l in @({})){{ $s.Namespace(17).ParseName($l).InvokeVerb('Eject') }}", letras.join(","))])]
        }
        _ => return Err("Sistema operacional sem suporte.".into()),
    })
}

/// Progresso numa linha de saída: "NN%" (diskutil secureErase, dd status=progress não dá %) ou a etapa.
pub fn ler_progresso(linha: &str) -> (Option<u8>, Option<String>) {
    let pct = linha
        .char_indices()
        .filter(|(_, c)| *c == '%')
        .filter_map(|(i, _)| {
            let ini = linha[..i].rfind(|c: char| !c.is_ascii_digit()).map(|j| j + 1).unwrap_or(0);
            linha[ini..i].parse::<u8>().ok().filter(|v| *v <= 100)
        })
        .next_back();
    let etapa = match linha.trim() {
        l if l.starts_with("Unmounting") => Some("Desmontando"),
        l if l.starts_with("Creating the partition map") => Some("Criando a tabela de partições"),
        l if l.starts_with("Waiting for partitions") => Some("Esperando as partições"),
        l if l.starts_with("Formatting") => Some("Formatando"),
        l if l.starts_with("Started erase") => Some("Começando"),
        l if l.starts_with("Finished erase") => Some("Concluído"),
        l if l.contains("bytes") && l.contains("copied") => Some("Sobrescrevendo"),
        _ => None,
    };
    (pct, etapa.map(str::to_string))
}

// ================================================================ macOS: leitores puros

/// Plist do `diskutil info -plist`: só as chaves de nível de cima com valor simples (texto, número, sim/não).
pub fn plist_plano(s: &str) -> BTreeMap<String, String> {
    let mut m = BTreeMap::new();
    let corpo = match s.find("<dict>") {
        Some(i) => &s[i + 6..],
        None => return m,
    };
    let mut nivel = 0i32;
    let mut resto = corpo;
    let mut chave: Option<String> = None;
    while let Some(i) = resto.find('<') {
        resto = &resto[i..];
        let fim = match resto.find('>') {
            Some(f) => f,
            None => break,
        };
        let tag = &resto[1..fim];
        let depois = &resto[fim + 1..];
        match tag {
            "dict" | "array" => nivel += 1,
            "/dict" | "/array" => {
                if nivel == 0 {
                    break;
                }
                nivel -= 1;
                chave = None;
            }
            "dict/" | "array/" => chave = None,
            "key" if nivel == 0 => {
                let f = depois.find("</key>").unwrap_or(0);
                chave = Some(xml_texto(&depois[..f]));
            }
            "true/" | "false/" if nivel == 0 => {
                if let Some(k) = chave.take() {
                    m.insert(k, if tag == "true/" { "true".into() } else { "false".into() });
                }
            }
            "string" | "integer" | "real" | "date" if nivel == 0 => {
                let fecha = format!("</{tag}>");
                let f = depois.find(&fecha).unwrap_or(0);
                if let Some(k) = chave.take() {
                    m.insert(k, xml_texto(&depois[..f]));
                }
            }
            _ => {}
        }
        resto = depois;
    }
    m
}

fn xml_texto(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

/// Os `<string>` de um array de nível de cima (ex.: WholeDisks, AllDisks).
pub fn plist_lista(s: &str, chave: &str) -> Vec<String> {
    let alvo = format!("<key>{chave}</key>");
    let Some(i) = s.find(&alvo) else { return Vec::new() };
    let resto = s[i + alvo.len()..].trim_start();
    if resto.starts_with("<array/>") || !resto.starts_with("<array>") {
        return Vec::new();
    }
    let fim = resto.find("</array>").unwrap_or(resto.len());
    resto[..fim].split("<string>").skip(1).filter_map(|p| p.split("</string>").next()).map(xml_texto).collect()
}

fn b(m: &BTreeMap<String, String>, k: &str) -> bool {
    m.get(k).map(|v| v == "true").unwrap_or(false)
}
fn t(m: &BTreeMap<String, String>, k: &str) -> String {
    m.get(k).cloned().unwrap_or_default()
}
fn n(m: &BTreeMap<String, String>, k: &str) -> u64 {
    m.get(k).and_then(|v| v.parse().ok()).unwrap_or(0)
}

/// Monta um Disco do macOS a partir do `diskutil info -plist` do disco inteiro e de cada partição.
pub fn disco_mac(info: &BTreeMap<String, String>, partes: &[BTreeMap<String, String>], disco_do_sistema: &str) -> Disco {
    let id = t(info, "DeviceIdentifier");
    let volumes = partes
        .iter()
        .filter(|p| !t(p, "VolumeName").is_empty() || !t(p, "MountPoint").is_empty())
        .map(|p| Volume {
            id: t(p, "DeviceIdentifier"),
            nome: t(p, "VolumeName"),
            montagem: t(p, "MountPoint"),
            fs: t(p, "FilesystemUserVisibleName"),
            tamanho: n(p, "TotalSize").max(n(p, "Size")),
            livre: p.get("FreeSpace").or(p.get("APFSContainerFree")).and_then(|v| v.parse().ok()),
        })
        .collect();
    let mut d = Disco {
        nome: t(info, "MediaName"),
        protocolo: t(info, "BusProtocol"),
        interno: b(info, "Internal") || b(info, "OSInternalMedia"),
        removivel: b(info, "RemovableMedia") || b(info, "Removable") || b(info, "Ejectable"),
        virtual_: t(info, "VirtualOrPhysical") == "Virtual",
        sistema: id == disco_do_sistema || b(info, "SystemImage"),
        tamanho: n(info, "TotalSize").max(n(info, "Size")),
        esquema: t(info, "Content"),
        saude: match t(info, "SMARTStatus").as_str() {
            "Verified" => "boa".into(),
            "Failing" => "falhando".into(),
            _ => "".into(),
        },
        volumes,
        id,
        ..Default::default()
    };
    d.protegido = protecao(&d, cfg!(feature = "selftest"));
    d
}

/// Aparelhos do `system_profiler SPUSBHostDataType -json` (e do antigo SPUSBDataType). Percorre a árvore toda.
pub fn aparelhos_mac(json: &str) -> Vec<Aparelho> {
    let v: Value = serde_json::from_str(json).unwrap_or(Value::Null);
    let mut out = Vec::new();
    fn s(o: &serde_json::Map<String, Value>, ks: &[&str]) -> String {
        ks.iter().find_map(|k| o.get(*k).and_then(Value::as_str)).unwrap_or("").trim().to_string()
    }
    fn andar(v: &Value, out: &mut Vec<Aparelho>) {
        match v {
            Value::Array(a) => a.iter().for_each(|x| andar(x, out)),
            Value::Object(o) => {
                let vid = hex4(&s(o, &["USBDeviceKeyVendorID", "vendor_id"]));
                let pid = hex4(&s(o, &["USBDeviceKeyProductID", "product_id"]));
                if !vid.is_empty() && !pid.is_empty() {
                    let nome = s(o, &["_name", "USBDeviceKeyProductName"]);
                    let fab_vid = s(o, &["vendor_id"]);
                    let fabricante = {
                        let f = s(o, &["USBDeviceKeyVendorName", "USBDeviceKeyManufacturerName", "manufacturer"]);
                        if f.is_empty() {
                            fab_vid.split_once('(').map(|(_, r)| r.trim_end_matches(')').trim().to_string()).unwrap_or_default()
                        } else {
                            f
                        }
                    };
                    let serie = s(o, &["USBDeviceKeySerialNumber", "serial_num"]);
                    let mut discos = Vec::new();
                    if let Some(Value::Array(m)) = o.get("Media") {
                        for x in m {
                            if let Some(bsd) = x.get("bsd_name").and_then(Value::as_str) {
                                discos.push(bsd.to_string());
                            }
                        }
                    }
                    let tipo = tipo_por_nome(&nome, !discos.is_empty()).to_string();
                    out.push(Aparelho {
                        chave: chave(&vid, &pid, &serie),
                        velocidade: s(o, &["USBDeviceKeyLinkSpeed", "device_speed", "speed"]).replace("_", " "),
                        porta: s(o, &["USBDeviceKeyLocationID", "location_id"]).split_whitespace().next().unwrap_or("").to_string(),
                        nome,
                        fabricante,
                        vid,
                        pid,
                        serie,
                        tipo,
                        discos,
                        homologado: false,
                    });
                }
                for (k, x) in o {
                    if k == "_items" || k == "SPUSBHostDataType" || k == "SPUSBDataType" {
                        andar(x, out);
                    }
                }
            }
            _ => {}
        }
    }
    andar(&v, &mut out);
    out
}

// ================================================================ Linux: leitores puros

/// `lsblk -J -b -o NAME,TRAN,RM,HOTPLUG,SIZE,MODEL,VENDOR,SERIAL,FSTYPE,LABEL,MOUNTPOINT,TYPE`
#[cfg_attr(not(target_os = "linux"), allow(dead_code))] // testado em qualquer máquina
pub fn discos_linux(json: &str) -> Vec<Disco> {
    let v: Value = serde_json::from_str(json).unwrap_or(Value::Null);
    let txt = |x: &Value, k: &str| x.get(k).map(|v| v.as_str().map(str::to_string).unwrap_or_else(|| if v.is_null() { String::new() } else { v.to_string() })).unwrap_or_default().trim().to_string();
    let num = |x: &Value, k: &str| x.get(k).and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0);
    let sim = |x: &Value, k: &str| x.get(k).map(|v| v.as_bool().unwrap_or_else(|| v.as_str() == Some("1") || v.as_u64() == Some(1))).unwrap_or(false);
    let mut out = Vec::new();
    for d in v.get("blockdevices").and_then(Value::as_array).cloned().unwrap_or_default() {
        if txt(&d, "type") != "disk" {
            continue;
        }
        let filhos = d.get("children").and_then(Value::as_array).cloned().unwrap_or_default();
        let mut volumes: Vec<Volume> = filhos
            .iter()
            .map(|p| Volume { id: txt(p, "name"), nome: txt(p, "label"), montagem: txt(p, "mountpoint"), fs: txt(p, "fstype"), tamanho: num(p, "size"), livre: None })
            .collect();
        if volumes.is_empty() && !txt(&d, "fstype").is_empty() {
            volumes.push(Volume { id: txt(&d, "name"), nome: txt(&d, "label"), montagem: txt(&d, "mountpoint"), fs: txt(&d, "fstype"), tamanho: num(&d, "size"), livre: None });
        }
        let tran = txt(&d, "tran");
        let removivel = sim(&d, "rm") || sim(&d, "hotplug");
        let mut x = Disco {
            id: txt(&d, "name"),
            nome: format!("{} {}", txt(&d, "vendor"), txt(&d, "model")).trim().to_string(),
            protocolo: if tran.is_empty() { String::new() } else { tran.to_uppercase().replace("MMC", "mmc") },
            interno: !removivel,
            removivel,
            virtual_: txt(&d, "name").starts_with("loop") || txt(&d, "name").starts_with("ram"),
            sistema: volumes.iter().any(|v| v.montagem == "/" || v.montagem == "/boot" || v.montagem == "/boot/efi" || v.fs == "swap"),
            tamanho: num(&d, "size"),
            esquema: String::new(),
            saude: String::new(),
            volumes,
            protegido: None,
            chave: String::new(),
        };
        if x.protocolo == "USB" {
            x.protocolo = "USB".into();
        }
        x.protegido = protecao(&x, false);
        out.push(x);
    }
    out
}

/// Um aparelho de /sys/bus/usb/devices/<x>/ (idVendor, idProduct, serial, manufacturer, product, speed em Mb/s).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))] // testado em qualquer máquina
pub fn aparelho_linux(attrs: &BTreeMap<String, String>, porta: &str) -> Option<Aparelho> {
    let g = |k: &str| attrs.get(k).map(|s| s.trim().to_string()).unwrap_or_default();
    let vid = hex4(&g("idVendor"));
    let pid = hex4(&g("idProduct"));
    if vid.is_empty() || g("bDeviceClass") == "09" && vid == "1d6b" {
        return None; // hubs raiz do próprio Linux
    }
    let nome = g("product");
    let vel = g("speed");
    Some(Aparelho {
        chave: chave(&vid, &pid, &g("serial")),
        tipo: if g("bDeviceClass") == "09" { "hub".into() } else { tipo_por_nome(&nome, false).into() },
        nome,
        fabricante: g("manufacturer"),
        serie: g("serial"),
        velocidade: if vel.is_empty() { String::new() } else { format!("{vel} Mb/s") },
        porta: porta.to_string(),
        vid,
        pid,
        discos: Vec::new(),
        homologado: false,
    })
}

// ================================================================ Windows: leitores puros

/// `Get-PnpDevice -PresentOnly | ? InstanceId -like 'USB\VID_*' | Select FriendlyName,Manufacturer,InstanceId,Class | ConvertTo-Json`
#[cfg_attr(not(target_os = "windows"), allow(dead_code))] // testado em qualquer máquina
pub fn aparelhos_windows(json: &str) -> Vec<Aparelho> {
    let v: Value = serde_json::from_str(json).unwrap_or(Value::Null);
    let itens = match v {
        Value::Array(a) => a,
        o @ Value::Object(_) => vec![o],
        _ => vec![],
    };
    let mut vistos = HashSet::new();
    itens
        .iter()
        .filter_map(|x| {
            let id = x.get("InstanceId").and_then(Value::as_str)?;
            // USB\VID_0781&PID_5581\4C530001231 → vid, pid, série
            let mut p = id.split('\\');
            if !p.next()?.eq_ignore_ascii_case("usb") {
                return None;
            }
            let ids = p.next()?.to_uppercase();
            let vid = hex4(ids.split("VID_").nth(1)?.get(0..4)?);
            let pid = hex4(ids.split("PID_").nth(1)?.get(0..4)?);
            if ids.contains("&MI_") {
                return None; // interface de um aparelho composto: o aparelho já entra pela linha principal
            }
            let serie = p.next().unwrap_or("").to_string();
            let serie = if serie.contains('&') { String::new() } else { serie }; // série gerada pelo Windows
            let nome = x.get("FriendlyName").and_then(Value::as_str).unwrap_or("").to_string();
            let classe = x.get("Class").and_then(Value::as_str).unwrap_or("").to_lowercase();
            let tipo = match classe.as_str() {
                "diskdrive" | "wpd" => "armazenamento",
                "hidclass" | "keyboard" | "mouse" => "entrada",
                "media" | "audioendpoint" => "audio",
                "camera" | "image" => "camera",
                "net" | "bluetooth" => "rede",
                _ if nome.to_lowercase().contains("hub") => "hub",
                _ => tipo_por_nome(&nome, false),
            };
            let k = chave(&vid, &pid, &serie);
            vistos.insert(k.clone()).then(|| Aparelho {
                chave: k,
                fabricante: x.get("Manufacturer").and_then(Value::as_str).unwrap_or("").to_string(),
                nome,
                vid,
                pid,
                serie,
                tipo: tipo.into(),
                ..Default::default()
            })
        })
        .collect()
}

/// `Get-Disk | Select Number,FriendlyName,SerialNumber,BusType,Size,PartitionStyle,IsSystem,IsBoot,HealthStatus` +
/// volumes `Get-Partition | Get-Volume`-like: [{DiskNumber, DriveLetter, FileSystemLabel, FileSystem, Size, SizeRemaining}]
#[cfg_attr(not(target_os = "windows"), allow(dead_code))] // testado em qualquer máquina
pub fn discos_windows(discos: &str, volumes: &str) -> Vec<Disco> {
    let lista = |s: &str| match serde_json::from_str::<Value>(s).unwrap_or(Value::Null) {
        Value::Array(a) => a,
        o @ Value::Object(_) => vec![o],
        _ => vec![],
    };
    let vols = lista(volumes);
    lista(discos)
        .iter()
        .map(|d| {
            let num = d.get("Number").and_then(Value::as_u64).unwrap_or(u64::MAX);
            let txt = |k: &str| d.get(k).and_then(Value::as_str).unwrap_or("").trim().to_string();
            let bus = txt("BusType");
            let volumes: Vec<Volume> = vols
                .iter()
                .filter(|v| v.get("DiskNumber").and_then(Value::as_u64) == Some(num))
                .map(|v| {
                    let letra = v.get("DriveLetter").and_then(Value::as_str).unwrap_or("");
                    Volume {
                        id: format!("disk{num}{}", if letra.is_empty() { String::new() } else { format!("-{letra}") }),
                        nome: v.get("FileSystemLabel").and_then(Value::as_str).unwrap_or("").to_string(),
                        montagem: if letra.is_empty() { String::new() } else { format!("{letra}:\\") },
                        fs: v.get("FileSystem").and_then(Value::as_str).unwrap_or("").to_string(),
                        tamanho: v.get("Size").and_then(Value::as_u64).unwrap_or(0),
                        livre: v.get("SizeRemaining").and_then(Value::as_u64),
                    }
                })
                .collect();
            let sistema = d.get("IsSystem").and_then(Value::as_bool).unwrap_or(false) || d.get("IsBoot").and_then(Value::as_bool).unwrap_or(false);
            let removivel = matches!(bus.as_str(), "USB" | "SD" | "MMC");
            let mut x = Disco {
                id: format!("disk{num}"),
                nome: txt("FriendlyName"),
                protocolo: bus,
                interno: !removivel,
                removivel,
                virtual_: txt("BusType") == "File Backed Virtual",
                sistema,
                tamanho: d.get("Size").and_then(Value::as_u64).unwrap_or(0),
                esquema: txt("PartitionStyle"),
                saude: match txt("HealthStatus").as_str() {
                    "Healthy" => "boa".into(),
                    "Warning" | "Unhealthy" => "falhando".into(),
                    _ => String::new(),
                },
                volumes,
                protegido: None,
                chave: String::new(),
            };
            x.protegido = protecao(&x, false);
            x
        })
        .collect()
}

// ================================================================ inventário por plataforma

pub const PLATAFORMA: &str = if cfg!(target_os = "macos") {
    "macos"
} else if cfg!(target_os = "windows") {
    "windows"
} else if cfg!(target_os = "linux") {
    "linux"
} else {
    "outro"
};

#[cfg(target_os = "macos")]
fn inventario_sistema() -> Result<Inventario, String> {
    let mut inv = Inventario { plataforma: PLATAFORMA, ..Default::default() };
    match rodar("/usr/sbin/system_profiler", &["SPUSBHostDataType", "-json"]) {
        Ok(j) => inv.aparelhos = aparelhos_mac(&j),
        Err(e) => inv.avisos.push(format!("Não consegui listar os aparelhos USB ({e}).")),
    }
    let raiz = plist_plano(&rodar("/usr/sbin/diskutil", &["info", "-plist", "/"]).unwrap_or_default());
    let do_sistema = t(&raiz, "ParentWholeDisk");
    let filtro: &[&str] = if cfg!(feature = "selftest") { &["list", "-plist", "external"] } else { &["list", "-plist", "external", "physical"] };
    let lista = rodar("/usr/sbin/diskutil", filtro)?;
    for id in plist_lista(&lista, "WholeDisks") {
        if !id.starts_with("disk") || !id[4..].chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        let info = plist_plano(&rodar("/usr/sbin/diskutil", &["info", "-plist", &id]).unwrap_or_default());
        let partes: Vec<_> = plist_lista(&rodar("/usr/sbin/diskutil", &["list", "-plist", &id]).unwrap_or_default(), "AllDisks")
            .into_iter()
            .filter(|p| p != &id)
            .map(|p| plist_plano(&rodar("/usr/sbin/diskutil", &["info", "-plist", &p]).unwrap_or_default()))
            .collect();
        let d = disco_mac(&info, &partes, &do_sistema);
        // disco virtual fora do autoteste não é USB: fica de fora
        if d.virtual_ && !cfg!(feature = "selftest") {
            continue;
        }
        inv.discos.push(d);
    }
    ligar_discos(&mut inv);
    Ok(inv)
}

#[cfg(target_os = "linux")]
fn inventario_sistema() -> Result<Inventario, String> {
    let mut inv = Inventario { plataforma: PLATAFORMA, ..Default::default() };
    if let Ok(rd) = std::fs::read_dir("/sys/bus/usb/devices") {
        for e in rd.flatten() {
            let nome = e.file_name().to_string_lossy().to_string();
            if nome.contains(':') {
                continue; // interfaces
            }
            let mut attrs = BTreeMap::new();
            for k in ["idVendor", "idProduct", "serial", "manufacturer", "product", "speed", "bDeviceClass"] {
                if let Ok(v) = std::fs::read_to_string(e.path().join(k)) {
                    attrs.insert(k.to_string(), v);
                }
            }
            if let Some(a) = aparelho_linux(&attrs, &nome) {
                inv.aparelhos.push(a);
            }
        }
    }
    let j = rodar("lsblk", &["-J", "-b", "-o", "NAME,TRAN,RM,HOTPLUG,SIZE,MODEL,VENDOR,SERIAL,FSTYPE,LABEL,MOUNTPOINT,TYPE"])?;
    inv.discos = discos_linux(&j).into_iter().filter(|d| d.removivel || d.protocolo == "USB").collect();
    // série do disco → aparelho (lsblk SERIAL costuma ser a série USB)
    let v: Value = serde_json::from_str(&j).unwrap_or(Value::Null);
    for d in v.get("blockdevices").and_then(Value::as_array).cloned().unwrap_or_default() {
        let (nome, serie) = (d.get("name").and_then(Value::as_str).unwrap_or(""), d.get("serial").and_then(Value::as_str).unwrap_or(""));
        if let Some(a) = inv.aparelhos.iter_mut().find(|a| !serie.is_empty() && a.serie == serie) {
            a.discos.push(nome.to_string());
            a.tipo = "armazenamento".into();
        }
    }
    ligar_discos(&mut inv);
    Ok(inv)
}

#[cfg(target_os = "windows")]
fn inventario_sistema() -> Result<Inventario, String> {
    let mut inv = Inventario { plataforma: PLATAFORMA, ..Default::default() };
    let ps = |c: &str| rodar("powershell", &["-NoProfile", "-Command", c]);
    match ps("Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -like 'USB\\VID_*' } | Select-Object FriendlyName,Manufacturer,InstanceId,Class | ConvertTo-Json -Compress") {
        Ok(j) => inv.aparelhos = aparelhos_windows(&j),
        Err(e) => inv.avisos.push(format!("Não consegui listar os aparelhos USB ({e}).")),
    }
    let d = ps("Get-Disk | Select-Object Number,FriendlyName,SerialNumber,BusType,Size,PartitionStyle,IsSystem,IsBoot,HealthStatus | ConvertTo-Json -Compress")?;
    let v = ps("Get-Partition | Where-Object DriveLetter | ForEach-Object { $v = $_ | Get-Volume; [pscustomobject]@{DiskNumber=$_.DiskNumber; DriveLetter=[string]$_.DriveLetter; FileSystemLabel=$v.FileSystemLabel; FileSystem=$v.FileSystem; Size=$v.Size; SizeRemaining=$v.SizeRemaining} } | ConvertTo-Json -Compress").unwrap_or_default();
    inv.discos = discos_windows(&d, &v).into_iter().filter(|x| x.removivel).collect();
    ligar_discos(&mut inv);
    Ok(inv)
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
fn inventario_sistema() -> Result<Inventario, String> {
    Err("Sistema operacional sem suporte.".into())
}

/// Disco sem aparelho conhecido ganha a chave do aparelho que o declara; aparelho de armazenamento sem disco
/// declarado e um único disco USB sem dono ficam ligados (caso comum de um pendrive só).
fn ligar_discos(inv: &mut Inventario) {
    for d in &mut inv.discos {
        if let Some(a) = inv.aparelhos.iter().find(|a| a.discos.contains(&d.id)) {
            d.chave = a.chave.clone();
        }
    }
    let sem_dono: Vec<usize> = inv.discos.iter().enumerate().filter(|(_, d)| d.chave.is_empty() && !d.virtual_).map(|(i, _)| i).collect();
    let arm: Vec<usize> = inv.aparelhos.iter().enumerate().filter(|(_, a)| a.tipo == "armazenamento" && a.discos.is_empty()).map(|(i, _)| i).collect();
    if sem_dono.len() == 1 && arm.len() == 1 {
        let (di, ai) = (sem_dono[0], arm[0]);
        inv.discos[di].chave = inv.aparelhos[ai].chave.clone();
        let id = inv.discos[di].id.clone();
        inv.aparelhos[ai].discos.push(id);
    }
}

// ================================================================ banco

fn cfg(c: &Connection, k: &str) -> String {
    c.query_row("SELECT value FROM usb_cfg WHERE key=?1", [k], |r| r.get(0)).optional().ok().flatten().unwrap_or_default()
}
fn set_cfg(c: &Connection, k: &str, v: &str) -> Result<(), String> {
    c.execute("INSERT INTO usb_cfg(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![k, v]).map(|_| ()).map_err(es)
}

pub fn evento(c: &Connection, actor: &str, tipo: &str, chave: &str, nome: &str, detalhe: &str) -> Result<(), String> {
    let actor = match actor {
        "nova" | "sistema" => actor,
        _ => "voce",
    };
    let corta = |s: &str, n: usize| s.chars().take(n).collect::<String>();
    c.execute(
        "INSERT INTO usb_eventos(at, actor, tipo, chave, nome, detalhe) VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
        params![now_secs() as i64, actor, corta(tipo, 40), corta(chave, 120), corta(nome, 120), corta(detalhe, 300)],
    )
    .map_err(es)?;
    c.execute("DELETE FROM usb_eventos WHERE id <= (SELECT MAX(id) - 5000 FROM usb_eventos)", []).map_err(es)?;
    Ok(())
}

fn homologados(c: &Connection) -> Result<HashSet<String>, String> {
    let mut st = c.prepare("SELECT chave FROM usb_homologados").map_err(es)?;
    let v = st.query_map([], |r| r.get::<_, String>(0)).map_err(es)?.collect::<Result<HashSet<_>, _>>().map_err(es)?;
    Ok(v)
}

/// Um aparelho está homologado se a chave exata (com série) ou a de vid:pid (homologa o modelo inteiro) estiver na lista.
pub fn esta_homologado(lista: &HashSet<String>, chave: &str) -> bool {
    let modelo: String = chave.splitn(3, ':').take(2).collect::<Vec<_>>().join(":");
    lista.contains(chave) || lista.contains(&modelo)
}

/// Diferença entre duas fotos de aparelhos: (chegaram, saíram).
pub fn diferenca<'a>(antes: &'a [Aparelho], agora: &'a [Aparelho]) -> (Vec<&'a Aparelho>, Vec<&'a Aparelho>) {
    let a: HashSet<&str> = antes.iter().map(|x| x.chave.as_str()).collect();
    let b: HashSet<&str> = agora.iter().map(|x| x.chave.as_str()).collect();
    (agora.iter().filter(|x| !a.contains(x.chave.as_str())).collect(), antes.iter().filter(|x| !b.contains(x.chave.as_str())).collect())
}

// ================================================================ execução com progresso

static OCUPADO: Mutex<Option<String>> = Mutex::new(None);

#[derive(Serialize, Clone)]
struct Progresso {
    disco: String,
    op: String,
    pct: Option<u8>,
    etapa: String,
    fim: bool,
    erro: Option<String>,
}

async fn executar(app: &AppHandle, disco: &str, op: &str, plano: Vec<Vec<String>>) -> Result<(), String> {
    use tokio::io::AsyncReadExt;
    let emitir = |pct: Option<u8>, etapa: &str, fim: bool, erro: Option<String>| {
        let _ = app.emit("usb-progresso", Progresso { disco: disco.into(), op: op.into(), pct, etapa: etapa.into(), fim, erro });
    };
    emitir(Some(0), "Começando", false, None);
    let total = plano.len().max(1);
    for (i, passo) in plano.iter().enumerate() {
        let (prog, args) = passo.split_first().ok_or("Plano vazio.")?;
        let mut filho = tokio::process::Command::new(prog)
            .args(args)
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("{prog} indisponível: {e}"))?;
        let mut out = filho.stdout.take().ok_or("sem saída")?;
        let mut err = filho.stderr.take().ok_or("sem saída de erro")?;
        let erros = tokio::spawn(async move {
            let mut s = String::new();
            let _ = err.read_to_string(&mut s).await;
            s
        });
        let mut buf = [0u8; 2048];
        let mut linha = String::new();
        let mut ultimas: Vec<String> = Vec::new();
        loop {
            let n = out.read(&mut buf).await.map_err(es)?;
            if n == 0 {
                break;
            }
            for ch in String::from_utf8_lossy(&buf[..n]).chars() {
                if ch == '\n' || ch == '\r' {
                    if !linha.trim().is_empty() {
                        let (pct, etapa) = ler_progresso(&linha);
                        let geral = pct.map(|p| ((i * 100 + p as usize) / total) as u8);
                        if pct.is_some() || etapa.is_some() {
                            emitir(geral, etapa.as_deref().unwrap_or("Trabalhando"), false, None);
                        }
                        ultimas.push(std::mem::take(&mut linha));
                        if ultimas.len() > 6 {
                            ultimas.remove(0);
                        }
                    }
                    linha.clear();
                } else {
                    linha.push(ch);
                }
            }
        }
        let st = filho.wait().await.map_err(es)?;
        let e = erros.await.unwrap_or_default();
        if !st.success() {
            let msg = e.trim().lines().last().map(str::to_string).or_else(|| ultimas.last().cloned()).unwrap_or_else(|| format!("{prog} falhou"));
            emitir(None, "Falhou", true, Some(msg.clone()));
            return Err(msg);
        }
    }
    emitir(Some(100), "Concluído", true, None);
    Ok(())
}

fn reservar(disco: &str) -> Result<(), String> {
    let mut g = OCUPADO.lock().map_err(es)?;
    if let Some(d) = g.as_ref() {
        return Err(format!("Espere terminar a operação em {d}."));
    }
    *g = Some(disco.to_string());
    Ok(())
}
fn liberar() {
    if let Ok(mut g) = OCUPADO.lock() {
        *g = None;
    }
}

/// Relê o disco no sistema (nunca confia no que veio da interface) e confere a proteção.
async fn disco_atual(id: &str) -> Result<Disco, String> {
    let id = id.to_string();
    let inv = tokio::task::spawn_blocking(inventario_sistema).await.map_err(es)??;
    inv.discos.into_iter().find(|d| d.id == id).ok_or_else(|| "A unidade não está mais conectada.".to_string())
}

// ================================================================ vigilância

static VIGIA: Mutex<bool> = Mutex::new(false);
static FOTO: Mutex<Option<Vec<Aparelho>>> = Mutex::new(None);

/// Uma conferência: registra quem chegou e quem saiu, avisa e, com a regra ligada, ejeta o que não está homologado.
async fn conferir(app: &AppHandle) {
    let Ok(Ok(inv)) = tokio::task::spawn_blocking(inventario_sistema).await else { return };
    let antes = FOTO.lock().ok().and_then(|g| g.clone());
    if let Ok(mut g) = FOTO.lock() {
        *g = Some(inv.aparelhos.clone());
    }
    let Some(antes) = antes else { return }; // primeira foto: só guarda
    let (chegaram, sairam) = diferenca(&antes, &inv.aparelhos);
    if chegaram.is_empty() && sairam.is_empty() {
        return;
    }
    let (lista, ejetar) = run(app, |c| Ok((homologados(c)?, cfg(c, "ejetar") == "1"))).unwrap_or_default();
    for a in &sairam {
        let _ = run(app, |c| evento(c, "sistema", "desconectado", &a.chave, &a.nome, &a.fabricante));
    }
    for a in &chegaram {
        let ok = esta_homologado(&lista, &a.chave);
        let _ = run(app, |c| evento(c, "sistema", "conectado", &a.chave, &a.nome, &format!("{}{}", a.fabricante, if ok { "" } else { " · não homologado" })));
        if ok {
            continue;
        }
        let discos: Vec<Disco> = inv.discos.iter().filter(|d| d.chave == a.chave).cloned().collect();
        let mut corpo = format!("{} ({}:{}) não está na lista de homologados.", if a.nome.is_empty() { "Aparelho" } else { &a.nome }, a.vid, a.pid);
        if ejetar && !discos.is_empty() {
            for d in &discos {
                let r = match plano_ejetar(PLATAFORMA, d) {
                    Ok(p) => executar(app, &d.id, "ejetar", p).await,
                    Err(e) => Err(e),
                };
                let _ = run(app, |c| evento(c, "sistema", if r.is_ok() { "ejetado automaticamente" } else { "falha ao ejetar" }, &a.chave, &a.nome, r.as_ref().err().map(String::as_str).unwrap_or(&d.id)));
            }
            corpo.push_str(" A unidade foi ejetada.");
        } else if ejetar {
            corpo.push_str(" Não é uma unidade de armazenamento, então não dá para ejetar: desconecte se não for seu.");
        }
        {
            use tauri_plugin_notification::NotificationExt;
            let _ = app.notification().builder().title("USB: aparelho não homologado").body(&corpo).show();
        }
    }
    let _ = app.emit("usb-mudou", ());
}

fn vigiar(app: &AppHandle) {
    let ligado = with(app, |c| Ok(cfg(c, "vigiar") == "1")).unwrap_or(false);
    if !ligado {
        return;
    }
    {
        let Ok(mut g) = VIGIA.lock() else { return };
        if *g {
            return;
        }
        *g = true;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // pasta de volumes: avisa na hora quando uma unidade monta ou desmonta (sem processo)
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<()>();
        let _obs = {
            use notify::Watcher;
            let pasta = if cfg!(target_os = "macos") { "/Volumes" } else if cfg!(target_os = "linux") { "/media" } else { "" };
            let tx = tx.clone();
            notify::recommended_watcher(move |_r: notify::Result<notify::Event>| {
                let _ = tx.send(());
            })
            .ok()
            .and_then(|mut w| (!pasta.is_empty() && w.watch(std::path::Path::new(pasta), notify::RecursiveMode::NonRecursive).is_ok()).then_some(w))
        };
        conferir(&app).await;
        loop {
            // a cada 60 s (regra de leveza: processo do sistema nunca em laço menor) ou quando a pasta muda
            let _ = tokio::time::timeout(Duration::from_secs(60), rx.recv()).await;
            tokio::time::sleep(Duration::from_millis(800)).await; // deixa a montagem terminar
            while rx.try_recv().is_ok() {}
            if with(&app, |c| Ok(cfg(c, "vigiar") == "1")).unwrap_or(false) {
                conferir(&app).await;
            } else {
                break;
            }
        }
        if let Ok(mut g) = VIGIA.lock() {
            *g = false;
        }
        if let Ok(mut g) = FOTO.lock() {
            *g = None;
        }
    });
}

pub fn iniciar(app: &AppHandle) {
    vigiar(app);
}

// ================================================================ comandos

fn ator(a: &Option<String>) -> &str {
    a.as_deref().unwrap_or("voce")
}

#[derive(Serialize)]
pub struct Estado {
    pub plataforma: &'static str,
    pub vigiar: bool,
    pub ejetar: bool,
    pub sistemas: Vec<(&'static str, &'static str, bool)>,
}

#[tauri::command]
pub fn usb_estado(app: AppHandle) -> Result<Estado, String> {
    let (vigiar, ejetar) = run(&app, |c| Ok((cfg(c, "vigiar") == "1", cfg(c, "ejetar") == "1")))?;
    let disp = sistemas_disponiveis(PLATAFORMA);
    Ok(Estado { plataforma: PLATAFORMA, vigiar, ejetar, sistemas: SISTEMAS.iter().map(|(k, n)| (*k, *n, disp.contains(k))).collect() })
}

#[tauri::command]
pub async fn usb_inventario(app: AppHandle) -> Result<Inventario, String> {
    let mut inv = tokio::task::spawn_blocking(inventario_sistema).await.map_err(es)??;
    let lista = run(&app, homologados)?;
    for a in &mut inv.aparelhos {
        a.homologado = esta_homologado(&lista, &a.chave);
    }
    Ok(inv)
}

#[tauri::command]
pub fn usb_configurar(app: AppHandle, vigiar: Option<bool>, ejetar: Option<bool>) -> Result<(), String> {
    run(&app, |c| {
        if let Some(v) = vigiar {
            set_cfg(c, "vigiar", if v { "1" } else { "0" })?;
            evento(c, "voce", if v { "vigilância ligada" } else { "vigilância desligada" }, "", "", "")?;
        }
        if let Some(e) = ejetar {
            set_cfg(c, "ejetar", if e { "1" } else { "0" })?;
            evento(c, "voce", if e { "ejeção automática ligada" } else { "ejeção automática desligada" }, "", "", "")?;
        }
        Ok(())
    })?;
    self::vigiar(&app);
    Ok(())
}

#[tauri::command]
pub fn usb_homologados(app: AppHandle) -> Result<Vec<(String, String, i64)>, String> {
    run(&app, |c| {
        let mut st = c.prepare("SELECT chave, nome, criado FROM usb_homologados ORDER BY criado DESC").map_err(es)?;
        let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
        Ok(v)
    })
}

fn chave_ok(chave: &str) -> Result<String, String> {
    let k = chave.trim();
    let p: Vec<&str> = k.splitn(3, ':').collect();
    let hex = |s: &str| s.len() == 4 && s.chars().all(|c| c.is_ascii_hexdigit());
    if p.len() < 2 || !hex(p[0]) || !hex(p[1]) || k.len() > 140 {
        return Err("Chave de aparelho inválida.".into());
    }
    Ok(k.to_lowercase().split(':').take(2).collect::<Vec<_>>().join(":") + &p.get(2).map(|s| format!(":{s}")).unwrap_or_default())
}

/// Homologa um aparelho (chave vid:pid:série) ou um modelo inteiro (vid:pid).
#[tauri::command]
pub fn usb_homologar(app: AppHandle, chave: String, nome: String, valor: bool, actor: Option<String>) -> Result<(), String> {
    let k = chave_ok(&chave)?;
    let nome: String = nome.chars().filter(|c| !c.is_control()).take(80).collect();
    run(&app, |c| {
        if valor {
            c.execute("INSERT INTO usb_homologados(chave, nome, criado) VALUES(?1, ?2, ?3) ON CONFLICT(chave) DO UPDATE SET nome=excluded.nome", params![k, nome, now_secs() as i64]).map_err(es)?;
        } else {
            c.execute("DELETE FROM usb_homologados WHERE chave=?1", [&k]).map_err(es)?;
        }
        evento(c, ator(&actor), if valor { "homologado" } else { "homologação retirada" }, &k, &nome, "")
    })
}

/// (quando, quem, o quê, chave, nome, detalhe)
pub type Linha = (i64, String, String, String, String, String);

#[tauri::command]
pub fn usb_eventos(app: AppHandle, desde: Option<i64>) -> Result<Vec<Linha>, String> {
    run(&app, |c| {
        let mut st = c.prepare("SELECT at, actor, tipo, chave, nome, detalhe FROM usb_eventos WHERE at >= ?1 ORDER BY id DESC LIMIT 2000").map_err(es)?;
        let v = st.query_map([desde.unwrap_or(0)], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))).map_err(es)?.collect::<Result<_, _>>().map_err(es)?;
        Ok(v)
    })
}

/// A Nova registra as consultas que faz.
#[tauri::command]
pub fn usb_audit_add(app: AppHandle, action: String, detail: String) -> Result<(), String> {
    run(&app, |c| evento(c, "nova", &action, "", "", &detail))
}

#[tauri::command]
pub async fn usb_ejetar(app: AppHandle, disco: String, actor: Option<String>) -> Result<(), String> {
    let d = disco_atual(&disco).await?;
    if d.sistema || d.interno {
        return Err("Disco interno ou do sistema não é ejetado por aqui.".into());
    }
    reservar(&d.id)?;
    let r = match plano_ejetar(PLATAFORMA, &d) {
        Ok(p) => executar(&app, &d.id, "ejetar", p).await,
        Err(e) => Err(e),
    };
    liberar();
    run(&app, |c| evento(c, ator(&actor), if r.is_ok() { "ejetado" } else { "falha ao ejetar" }, &d.chave, &d.nome, r.as_ref().err().map(String::as_str).unwrap_or(&d.id)))?;
    let _ = app.emit("usb-mudou", ());
    r
}

/// Formata uma unidade removível. `confirmacao` precisa ser o rótulo atual (ou o id do disco, se não houver volume),
/// digitado pela pessoa — a interface nunca preenche.
#[tauri::command]
pub async fn usb_formatar(app: AppHandle, disco: String, fs: String, esquema: String, rotulo: String, confirmacao: String) -> Result<(), String> {
    let d = disco_atual(&disco).await?;
    if let Some(m) = &d.protegido {
        return Err(m.clone());
    }
    if confirmacao.trim() != rotulo_confirmacao(&d) {
        return Err(format!("Para confirmar, digite exatamente “{}”.", rotulo_confirmacao(&d)));
    }
    let novo = rotulo_novo(&fs, &rotulo)?;
    let plano = plano_formatar(PLATAFORMA, &d, &fs, &esquema, &novo)?;
    reservar(&d.id)?;
    let r = executar(&app, &d.id, "formatar", plano).await;
    liberar();
    let det = format!("{} {} → {} “{novo}”, {}", d.id, d.nome, SISTEMAS.iter().find(|(k, _)| *k == fs).map(|(_, n)| *n).unwrap_or(&fs), esquema.to_uppercase());
    run(&app, |c| evento(c, "voce", if r.is_ok() { "formatado" } else { "falha ao formatar" }, &d.chave, &d.nome, &r.as_ref().err().map(|e| format!("{det}: {e}")).unwrap_or(det.clone())))?;
    let _ = app.emit("usb-mudou", ());
    r
}

/// Apaga sobrescrevendo a unidade inteira (uma passada de zeros ou aleatória). Mesma confirmação do formatar.
#[tauri::command]
pub async fn usb_apagar(app: AppHandle, disco: String, aleatorio: bool, confirmacao: String) -> Result<(), String> {
    let d = disco_atual(&disco).await?;
    if let Some(m) = &d.protegido {
        return Err(m.clone());
    }
    if confirmacao.trim() != rotulo_confirmacao(&d) {
        return Err(format!("Para confirmar, digite exatamente “{}”.", rotulo_confirmacao(&d)));
    }
    let plano = plano_apagar(PLATAFORMA, &d, aleatorio)?;
    reservar(&d.id)?;
    let r = executar(&app, &d.id, "apagar", plano).await;
    liberar();
    let det = format!("{} {}, uma passada {}", d.id, d.nome, if aleatorio { "aleatória" } else { "de zeros" });
    run(&app, |c| evento(c, "voce", if r.is_ok() { "apagado" } else { "falha ao apagar" }, &d.chave, &d.nome, &r.as_ref().err().map(|e| format!("{det}: {e}")).unwrap_or(det.clone())))?;
    let _ = app.emit("usb-mudou", ());
    r
}

// ================================================================ autoteste

#[cfg(feature = "selftest")]
static IMAGEM: Mutex<Option<(String, std::path::PathBuf)>> = Mutex::new(None);

/// Autoteste: uma imagem de disco de 40 MB (exFAT, "AUTOTESTE") ligada como unidade externa, para formatar, apagar e
/// ejetar de verdade sem tocar em nenhum disco real. `criar=false` desliga e apaga a imagem.
#[cfg(feature = "selftest")]
#[tauri::command]
pub fn usb_selftest_imagem(criar: bool) -> Result<String, String> {
    let mut g = IMAGEM.lock().map_err(es)?;
    if let Some((d, f)) = g.take() {
        let _ = rodar("/usr/bin/hdiutil", &["detach", "-force", &format!("/dev/{d}")]);
        let _ = std::fs::remove_file(f);
    }
    if !criar {
        return Ok(String::new());
    }
    let f = std::env::temp_dir().join(format!("excalibur-usb-autoteste-{}.dmg", std::process::id()));
    let _ = std::fs::remove_file(&f);
    let fs = f.to_string_lossy().to_string();
    rodar("/usr/bin/hdiutil", &["create", "-size", "40m", "-fs", "ExFAT", "-volname", "AUTOTESTE", "-layout", "GPTSPUD", "-quiet", &fs])?;
    let out = rodar("/usr/bin/hdiutil", &["attach", &fs])?;
    let d = out.lines().find_map(|l| l.split_whitespace().next()?.strip_prefix("/dev/").filter(|d| d.starts_with("disk") && d[4..].chars().all(|c| c.is_ascii_digit())).map(str::to_string)).ok_or("hdiutil não disse o disco")?;
    *g = Some((d.clone(), f));
    Ok(d)
}

#[cfg(not(feature = "selftest"))]
#[tauri::command]
pub fn usb_selftest_imagem(criar: bool) -> Result<String, String> {
    let _ = criar;
    Err("Só no autoteste.".into())
}

// ================================================================ testes

#[cfg(test)]
mod tests {
    use super::*;

    const INFO_PENDRIVE: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>BusProtocol</key><string>USB</string><key>Content</key><string>GUID_partition_scheme</string>
<key>DeviceIdentifier</key><string>disk4</string><key>Ejectable</key><true/><key>Internal</key><false/>
<key>MediaName</key><string>SanDisk Ultra</string><key>OSInternalMedia</key><false/><key>RemovableMedia</key><true/>
<key>SMARTStatus</key><string>Not Supported</string><key>Size</key><integer>30752636928</integer>
<key>Stats</key><dict><key>Internal</key><true/></dict><key>VirtualOrPhysical</key><string>Physical</string>
<key>Vazia</key><array/><key>Nome</key><string>A &amp; B</string>
</dict></plist>"#;

    #[test]
    fn plist_e_disco_do_mac() {
        let m = plist_plano(INFO_PENDRIVE);
        assert_eq!(t(&m, "BusProtocol"), "USB");
        assert_eq!(t(&m, "Internal"), "false", "o Internal do dict aninhado não pode vazar");
        assert_eq!(t(&m, "Nome"), "A & B");
        assert_eq!(n(&m, "Size"), 30_752_636_928);
        let parte = plist_plano("<plist><dict><key>DeviceIdentifier</key><string>disk4s1</string><key>VolumeName</key><string>PENDRIVE</string><key>MountPoint</key><string>/Volumes/PENDRIVE</string><key>FilesystemUserVisibleName</key><string>ExFAT</string><key>TotalSize</key><integer>100</integer><key>FreeSpace</key><integer>40</integer></dict></plist>");
        let efi = plist_plano("<plist><dict><key>DeviceIdentifier</key><string>disk4s0</string><key>Content</key><string>EFI</string></dict></plist>");
        let d = disco_mac(&m, &[efi, parte], "disk3");
        assert_eq!((d.id.as_str(), d.nome.as_str(), d.interno, d.removivel), ("disk4", "SanDisk Ultra", false, true));
        assert_eq!(d.volumes.len(), 1, "partição sem volume (EFI) fica de fora");
        assert_eq!((d.volumes[0].nome.as_str(), d.volumes[0].livre), ("PENDRIVE", Some(40)));
        assert_eq!(d.protegido, None);
        assert_eq!(rotulo_confirmacao(&d), "PENDRIVE");
        // o disco do sistema e um interno nunca podem
        assert!(disco_mac(&m, &[], "disk4").protegido.unwrap().contains("sistema"));
        let mut i = m.clone();
        i.insert("Internal".into(), "true".into());
        assert!(disco_mac(&i, &[], "disk3").protegido.unwrap().contains("interno"));
        let mut th = m.clone();
        th.insert("BusProtocol".into(), "Thunderbolt".into());
        assert!(disco_mac(&th, &[], "disk3").protegido.unwrap().contains("Thunderbolt"));
        assert_eq!(plist_lista("<dict><key>WholeDisks</key><array><string>disk4</string><string>disk5</string></array></dict>", "WholeDisks"), ["disk4", "disk5"]);
        assert!(plist_lista("<dict><key>WholeDisks</key><array/></dict>", "WholeDisks").is_empty());
    }

    #[test]
    fn aparelhos_do_mac() {
        let novo = r#"{"SPUSBHostDataType":[{"_name":"USB 3.1 Bus","USBKeyHardwareType":"Built-in","_items":[
          {"_name":"Ultra","USBDeviceKeyVendorID":"0x0781","USBDeviceKeyProductID":"0x5581","USBDeviceKeySerialNumber":"4C530001231",
           "USBDeviceKeyVendorName":"SanDisk","USBDeviceKeyLinkSpeed":"5 Gb/s","USBDeviceKeyLocationID":"0x01100000",
           "Media":[{"bsd_name":"disk4","_name":"SanDisk Ultra"}]},
          {"_name":"USB Receiver","USBDeviceKeyVendorID":"0x046d","USBDeviceKeyProductID":"0xc52b","USBDeviceKeySerialNumber":""}]}]}"#;
        let a = aparelhos_mac(novo);
        assert_eq!(a.len(), 2);
        assert_eq!((a[0].chave.as_str(), a[0].tipo.as_str(), a[0].fabricante.as_str(), a[0].discos.clone()), ("0781:5581:4C530001231", "armazenamento", "SanDisk", vec!["disk4".to_string()]));
        assert_eq!((a[1].chave.as_str(), a[1].tipo.as_str()), ("046d:c52b", "entrada"));
        let antigo = r#"{"SPUSBDataType":[{"_name":"USB31Bus","_items":[{"_name":"Flash Drive","vendor_id":"0x090c  (Silicon Motion, Inc. - Taiwan)","product_id":"0x1000","serial_num":"0","location_id":"0x01100000 / 1","speed":"Up to 5 Gb/s"}]}]}"#;
        let b = aparelhos_mac(antigo);
        assert_eq!((b[0].chave.as_str(), b[0].fabricante.as_str(), b[0].porta.as_str(), b[0].tipo.as_str()), ("090c:1000", "Silicon Motion, Inc. - Taiwan", "0x01100000", "armazenamento"));
        assert!(aparelhos_mac("lixo").is_empty());
    }

    #[test]
    fn linux_e_windows() {
        let lsblk = r#"{"blockdevices":[
          {"name":"nvme0n1","tran":"nvme","rm":false,"hotplug":false,"size":512110190592,"model":"Samsung","vendor":null,"serial":"S4","fstype":null,"label":null,"mountpoint":null,"type":"disk",
           "children":[{"name":"nvme0n1p2","fstype":"ext4","label":null,"mountpoint":"/","size":500000000000,"type":"part"}]},
          {"name":"sdb","tran":"usb","rm":true,"hotplug":true,"size":"15931539456","model":"Cruzer","vendor":"SanDisk ","serial":"200","fstype":null,"label":null,"mountpoint":null,"type":"disk",
           "children":[{"name":"sdb1","fstype":"vfat","label":"PEN","mountpoint":"/media/f/PEN","size":15930000000,"type":"part"}]}]}"#;
        let d = discos_linux(lsblk);
        assert!(d[0].protegido.is_some() && d[0].sistema);
        assert_eq!((d[1].id.as_str(), d[1].nome.as_str(), d[1].protocolo.as_str(), d[1].tamanho, d[1].protegido.clone()), ("sdb", "SanDisk Cruzer", "USB", 15_931_539_456, None));
        let p = plano_formatar("linux", &d[1], "exfat", "gpt", "DADOS").unwrap();
        assert_eq!(p[0], ["udisksctl", "unmount", "-b", "/dev/sdb1"]);
        assert_eq!(p[2], ["pkexec", "mkfs.exfat", "-n", "DADOS", "/dev/sdb1"]);
        assert!(plano_apagar("linux", &d[1], false).unwrap().last().unwrap().contains(&"of=/dev/sdb".to_string()));
        let mut attrs = BTreeMap::new();
        for (k, v) in [("idVendor", "0781\n"), ("idProduct", "5581"), ("serial", "200"), ("product", "Cruzer"), ("speed", "480"), ("bDeviceClass", "00")] {
            attrs.insert(k.to_string(), v.to_string());
        }
        let a = aparelho_linux(&attrs, "1-2").unwrap();
        assert_eq!((a.chave.as_str(), a.velocidade.as_str()), ("0781:5581:200", "480 Mb/s"));
        attrs.insert("idVendor".into(), "1d6b".into());
        attrs.insert("bDeviceClass".into(), "09".into());
        assert!(aparelho_linux(&attrs, "usb1").is_none(), "hub raiz");

        let pnp = r#"[{"FriendlyName":"SanDisk Ultra USB Device","Manufacturer":"SanDisk","InstanceId":"USB\\VID_0781&PID_5581\\4C530001231","Class":"USB"},
                     {"FriendlyName":"USB Input Device","InstanceId":"USB\\VID_046D&PID_C52B&MI_00\\7&1","Class":"HIDClass"},
                     {"FriendlyName":"USB Receiver","InstanceId":"USB\\VID_046D&PID_C52B\\6&2A&0&3","Class":"USB"},
                     {"FriendlyName":"PCI","InstanceId":"PCI\\VEN_8086"}]"#;
        let w = aparelhos_windows(pnp);
        assert_eq!(w.iter().map(|a| a.chave.as_str()).collect::<Vec<_>>(), ["0781:5581:4C530001231", "046d:c52b"]);
        let discos = r#"[{"Number":0,"FriendlyName":"NVMe","BusType":"NVMe","Size":512,"PartitionStyle":"GPT","IsSystem":true,"IsBoot":true},
                         {"Number":2,"FriendlyName":"SanDisk Ultra","BusType":"USB","Size":32000,"PartitionStyle":"MBR","IsSystem":false,"IsBoot":false,"HealthStatus":"Healthy"}]"#;
        let vols = r#"{"DiskNumber":2,"DriveLetter":"E","FileSystemLabel":"PEN","FileSystem":"FAT32","Size":31000,"SizeRemaining":100}"#;
        let wd = discos_windows(discos, vols);
        assert!(wd[0].protegido.is_some());
        assert_eq!((wd[1].id.as_str(), wd[1].volumes[0].montagem.as_str(), wd[1].saude.as_str(), wd[1].protegido.clone()), ("disk2", "E:\\", "boa", None));
        assert!(plano_ejetar("windows", &wd[1]).unwrap()[0][3].contains("'E:'"));
        let f = plano_formatar("windows", &wd[1], "ntfs", "gpt", "D'Ana").unwrap();
        assert!(f[0][3].contains("Format-Volume -FileSystem NTFS") && f[0][3].contains("D''Ana") && f[0][3].contains("-Verb RunAs"));
    }

    #[test]
    fn formatar_valida_tudo() {
        let d = Disco { id: "disk4".into(), protocolo: "USB".into(), removivel: true, ..Default::default() };
        assert_eq!(plano_formatar("macos", &d, "exfat", "gpt", "DADOS").unwrap(), vec![vec!["/usr/sbin/diskutil", "eraseDisk", "ExFAT", "DADOS", "GPT", "disk4"]]);
        assert_eq!(plano_formatar("macos", &d, "fat32", "mbr", "X").unwrap()[0][2], "MS-DOS FAT32");
        assert!(plano_formatar("macos", &d, "ntfs", "gpt", "X").unwrap_err().contains("NTFS"));
        assert!(plano_formatar("macos", &d, "apfs", "mbr", "X").is_err());
        assert!(plano_formatar("macos", &d, "exfat", "apm", "X").is_err());
        assert_eq!(rotulo_novo("fat32", "meu pen").unwrap(), "MEU PEN");
        assert!(rotulo_novo("fat32", "pendrive-grande").is_err());
        assert!(rotulo_novo("fat32", "ção").is_err());
        assert!(rotulo_novo("exfat", "  ").is_err());
        assert_eq!(rotulo_novo("exfat", "Fotos/2026").unwrap(), "Fotos2026");
        assert_eq!(rotulo_confirmacao(&d), "disk4", "sem volume: digita o id");
        assert_eq!(plano_apagar("macos", &d, true).unwrap()[0], ["/usr/sbin/diskutil", "secureErase", "1", "disk4"]);
        assert!(plano_apagar("windows", &Disco { id: "disk2".into(), ..Default::default() }, true).is_err());
        assert!(plano_formatar("windows", &Disco { id: "disk2;rm".into(), ..Default::default() }, "ntfs", "gpt", "X").is_err());
        // proteção: imagem de disco só no autoteste
        let img = Disco { id: "disk9".into(), protocolo: "Disk Image".into(), virtual_: true, ..Default::default() };
        assert!(protecao(&img, false).is_some() && protecao(&img, true).is_none());
        let montado = Disco { protocolo: "USB".into(), volumes: vec![Volume { montagem: "/".into(), ..Default::default() }], ..Default::default() };
        assert!(protecao(&montado, false).is_some());
    }

    #[test]
    fn progresso_e_chaves() {
        assert_eq!(ler_progresso("[ | 0%..10%..20%..30%....... ] 34% 0:01:02"), (Some(34), None));
        assert_eq!(ler_progresso("Formatting disk4s2 as ExFAT with name X").1.as_deref(), Some("Formatando"));
        assert_eq!(ler_progresso("1048576000 bytes (1.0 GB, 1000 MiB) copied, 9 s").1.as_deref(), Some("Sobrescrevendo"));
        assert_eq!(ler_progresso("Volume name : X"), (None, None));
        assert_eq!(chave("0781", "5581", " 000000 "), "0781:5581");
        assert_eq!(hex4("0x781  (SanDisk)"), "0781");
        assert_eq!(hex4("zz"), "");
        let l: HashSet<String> = ["0781:5581".to_string(), "046d:c52b:ABC".to_string()].into();
        assert!(esta_homologado(&l, "0781:5581:QUALQUER"), "modelo inteiro homologado");
        assert!(esta_homologado(&l, "046d:c52b:ABC") && !esta_homologado(&l, "046d:c52b:XYZ"));
        assert_eq!(chave_ok("0781:5581:abcD").unwrap(), "0781:5581:abcD");
        assert_eq!(chave_ok("0781:55AB").unwrap(), "0781:55ab");
        assert!(chave_ok("07:5581").is_err() && chave_ok("disk4").is_err());
        let a = |k: &str| Aparelho { chave: k.into(), ..Default::default() };
        let antes = [a("1:1"), a("2:2")];
        let agora = [a("2:2"), a("3:3")];
        let (ch, sa) = diferenca(&antes, &agora);
        assert_eq!((ch[0].chave.as_str(), sa[0].chave.as_str()), ("3:3", "1:1"));
    }

    /// Inventário de verdade (`cargo test --features selftest -- --ignored inventario_real --nocapture`).
    #[test]
    #[ignore]
    fn inventario_real() {
        let inv = inventario_sistema().unwrap();
        eprintln!("{inv:#?}");
    }

    #[test]
    fn eventos_e_homologados() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        evento(&c, "qualquer", "conectado", "0781:5581", "Ultra", "x").unwrap();
        evento(&c, "nova", "consultou", "", "", "").unwrap();
        let atores: Vec<String> = c.prepare("SELECT actor FROM usb_eventos ORDER BY id").unwrap().query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        assert_eq!(atores, ["voce", "nova"]);
        c.execute("INSERT INTO usb_homologados(chave, nome, criado) VALUES('0781:5581', 'Pen', 1)", []).unwrap();
        assert!(esta_homologado(&homologados(&c).unwrap(), "0781:5581:X"));
    }
}
