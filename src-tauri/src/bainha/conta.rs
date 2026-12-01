//! Arquivo da conta: Argon2id + Secret Key (2SKD) → KEK → chave da conta → AES-256-GCM.
//!
//! Formato `bainha.enc` (tudo little-endian):
//! ```text
//!   0..4    "BNH1"
//!   4..8    Argon2 m (KiB)      8..12 t      12..16 p
//!  16..32   sal (16)
//!  32..44   nonce da chave embrulhada (12)
//!  44..92   chave da conta cifrada pela KEK (32 + tag 16)   AAD = bytes 0..32
//!  92..104  nonce do corpo (12)
//! 104..     corpo: JSON de `Dados` cifrado pela chave da conta  AAD = bytes 0..92
//! ```
//! Envelope: trocar a senha mestra só re-embrulha a chave da conta (o corpo ganha nonce novo, como em
//! toda gravação). O AAD amarra parâmetros, sal e chave embrulhada ao corpo: trocar qualquer byte do
//! cabeçalho ou colar o corpo de outro arquivo faz a abertura falhar.
//!
//! A Secret Key fica em `dispositivo.chave` (0600), ao lado — nunca dentro do `bainha.enc`.

use super::chave;
use super::model::Dados;
use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use rand::{rngs::OsRng, RngCore};
use std::path::{Path, PathBuf};
use zeroize::Zeroizing;

pub const MAGIC: &[u8; 4] = b"BNH1";
const CAB: usize = 104;
/// Mesmos parâmetros do Cofre do Excalibur (64 MiB, t=3, p=1).
const M_PADRAO: u32 = 64 * 1024;
const T_PADRAO: u32 = 3;
const P_PADRAO: u32 = 1;

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub struct Arquivos {
    pub conta: PathBuf,
    pub dispositivo: PathBuf,
}

impl Arquivos {
    pub fn em(dir: &Path) -> Arquivos {
        Arquivos { conta: dir.join("bainha.enc"), dispositivo: dir.join("dispositivo.chave") }
    }
}

pub struct Sessao {
    chave_conta: Zeroizing<[u8; 32]>,
    /// bytes 0..92 do arquivo (parâmetros, sal, chave embrulhada) — AAD do corpo
    cabecalho: Vec<u8>,
    pub dados: Dados,
    pub ultimo_uso: u64,
}

#[derive(Clone, Copy)]
struct Parametros {
    m: u32,
    t: u32,
    p: u32,
}

fn derivar_mestra(mestra: &str, sal: &[u8; 16], pr: Parametros) -> Result<Zeroizing<[u8; 32]>, String> {
    // limites contra arquivo adulterado pedindo memória/tempo absurdos (DoS); downgrade já falha pelo AAD
    if !(19 * 1024..=1024 * 1024).contains(&pr.m) || !(1..=10).contains(&pr.t) || !(1..=4).contains(&pr.p) {
        return Err("Arquivo da conta com parâmetros inválidos.".into());
    }
    let params = Params::new(pr.m, pr.t, pr.p, Some(32)).map_err(es)?;
    let mut k = Zeroizing::new([0u8; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params).hash_password_into(mestra.as_bytes(), sal, &mut *k).map_err(es)?;
    Ok(k)
}

fn kek(mestra: &str, sk: &[u8; 16], sal: &[u8; 16], pr: Parametros) -> Result<Zeroizing<[u8; 32]>, String> {
    let a = derivar_mestra(mestra, sal, pr)?;
    let b = Zeroizing::new(chave::derivar_sk(sk, sal));
    Ok(Zeroizing::new(chave::combinar(&a, &b)))
}

fn cifrar(k: &[u8; 32], nonce: &[u8; 12], msg: &[u8], aad: &[u8]) -> Result<Vec<u8>, String> {
    Aes256Gcm::new_from_slice(k).map_err(es)?.encrypt(Nonce::from_slice(nonce), Payload { msg, aad }).map_err(|_| "Falha ao cifrar.".to_string())
}

fn decifrar(k: &[u8; 32], nonce: &[u8], ct: &[u8], aad: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
    let c = Aes256Gcm::new_from_slice(k).ok()?;
    c.decrypt(Nonce::from_slice(nonce), Payload { msg: ct, aad }).ok().map(Zeroizing::new)
}

fn aleatorio<const N: usize>() -> [u8; N] {
    let mut b = [0u8; N];
    OsRng.fill_bytes(&mut b);
    b
}

/// Gravação atômica: temporário 0600 + fsync + rename; o arquivo anterior vira `.anterior`.
pub fn gravar_atomico(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let tmp = path.with_extension("tmp");
    {
        let mut o = std::fs::OpenOptions::new();
        o.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            o.mode(0o600);
        }
        let mut f = o.open(&tmp).map_err(es)?;
        f.write_all(bytes).map_err(es)?;
        f.sync_all().map_err(es)?;
    }
    if path.exists() {
        let _ = std::fs::copy(path, path.with_extension("enc.anterior"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(path.with_extension("enc.anterior"), std::fs::Permissions::from_mode(0o600));
        }
    }
    std::fs::rename(&tmp, path).map_err(es)
}

fn montar_cabecalho(pr: Parametros, sal: &[u8; 16], chave_conta: &[u8; 32], k: &[u8; 32]) -> Result<Vec<u8>, String> {
    let mut c = Vec::with_capacity(92);
    c.extend_from_slice(MAGIC);
    c.extend_from_slice(&pr.m.to_le_bytes());
    c.extend_from_slice(&pr.t.to_le_bytes());
    c.extend_from_slice(&pr.p.to_le_bytes());
    c.extend_from_slice(sal);
    let n: [u8; 12] = aleatorio();
    let emb = cifrar(k, &n, chave_conta, &c[..32])?;
    c.extend_from_slice(&n);
    c.extend_from_slice(&emb);
    debug_assert_eq!(c.len(), 92);
    Ok(c)
}

impl Sessao {
    pub fn gravar(&self, path: &Path) -> Result<(), String> {
        let json = Zeroizing::new(serde_json::to_vec(&self.dados).map_err(es)?);
        let n: [u8; 12] = aleatorio();
        let ct = cifrar(&self.chave_conta, &n, &json, &self.cabecalho)?;
        let mut out = Vec::with_capacity(CAB + ct.len());
        out.extend_from_slice(&self.cabecalho);
        out.extend_from_slice(&n);
        out.extend_from_slice(&ct);
        gravar_atomico(path, &out)
    }
}

fn gravar_dispositivo(path: &Path, sk: &[u8; 16]) -> Result<(), String> {
    gravar_atomico(path, chave::formatar(sk).as_bytes())
}

pub fn ler_dispositivo(path: &Path) -> Option<[u8; 16]> {
    std::fs::read_to_string(path).ok().and_then(|s| chave::ler(&s).ok())
}

/// Cria a conta. Devolve a sessão aberta e a Secret Key formatada (para o Kit de Emergência).
pub fn criar(arq: &Arquivos, mestra: &str, dados: Dados, agora: u64) -> Result<(Sessao, String), String> {
    if arq.conta.exists() {
        return Err("Já existe uma conta da Bainha neste computador.".into());
    }
    chave::validar_mestra(mestra)?;
    let sk: Zeroizing<[u8; 16]> = Zeroizing::new(aleatorio());
    let sal: [u8; 16] = aleatorio();
    let chave_conta: Zeroizing<[u8; 32]> = Zeroizing::new(aleatorio());
    let pr = Parametros { m: M_PADRAO, t: T_PADRAO, p: P_PADRAO };
    let k = kek(mestra, &sk, &sal, pr)?;
    let cabecalho = montar_cabecalho(pr, &sal, &chave_conta, &k)?;
    let s = Sessao { chave_conta, cabecalho, dados, ultimo_uso: agora };
    if let Some(d) = arq.conta.parent() {
        std::fs::create_dir_all(d).map_err(es)?;
    }
    gravar_dispositivo(&arq.dispositivo, &sk)?;
    s.gravar(&arq.conta)?;
    Ok((s, chave::formatar(&sk)))
}

fn ler_arquivo(path: &Path) -> Result<Vec<u8>, String> {
    let raw = std::fs::read(path).map_err(|_| "Conta inexistente.".to_string())?;
    if raw.len() < CAB + 16 || &raw[..4] != MAGIC {
        return Err("Arquivo da conta corrompido ou de outra versão.".into());
    }
    Ok(raw)
}

fn u32le(b: &[u8]) -> u32 {
    u32::from_le_bytes([b[0], b[1], b[2], b[3]])
}

/// Abre a conta. `sk` = Secret Key digitada (novo computador) ou `None` para usar a deste dispositivo.
/// Se a Secret Key digitada abrir a conta, ela é gravada neste dispositivo.
pub fn abrir(arq: &Arquivos, mestra: &str, sk_digitada: Option<&str>, agora: u64) -> Result<Sessao, String> {
    let raw = ler_arquivo(&arq.conta)?;
    let sk: Zeroizing<[u8; 16]> = Zeroizing::new(match sk_digitada.filter(|s| !s.trim().is_empty()) {
        Some(s) => chave::ler(s)?,
        None => ler_dispositivo(&arq.dispositivo).ok_or("Este computador ainda não tem a Secret Key. Digite-a (está no Kit de Emergência).")?,
    });
    let pr = Parametros { m: u32le(&raw[4..8]), t: u32le(&raw[8..12]), p: u32le(&raw[12..16]) };
    let sal: [u8; 16] = raw[16..32].try_into().map_err(|_| "Arquivo corrompido.".to_string())?;
    let k = kek(mestra, &sk, &sal, pr)?;
    let chave_aberta = decifrar(&k, &raw[32..44], &raw[44..92], &raw[..32]).ok_or("Senha mestra ou Secret Key incorreta.")?;
    let mut chave_conta = Zeroizing::new([0u8; 32]);
    chave_conta.copy_from_slice(&chave_aberta[..32]);
    let corpo = decifrar(&chave_conta, &raw[92..104], &raw[104..], &raw[..92]).ok_or("Arquivo da conta adulterado ou corrompido.")?;
    let dados: Dados = serde_json::from_slice(&corpo).map_err(|e| format!("Dados ilegíveis: {e}"))?;
    if sk_digitada.is_some_and(|s| !s.trim().is_empty()) {
        gravar_dispositivo(&arq.dispositivo, &sk)?;
    }
    Ok(Sessao { chave_conta, cabecalho: raw[..92].to_vec(), dados, ultimo_uso: agora })
}

/// Confere a senha mestra sem trocar a sessão (para ações sensíveis: ver Kit, exportar CSV).
pub fn conferir(arq: &Arquivos, mestra: &str) -> Result<(), String> {
    abrir(arq, mestra, None, 0).map(|_| ())
}

/// Troca a senha mestra: novo sal, nova KEK, mesma chave da conta e mesma Secret Key.
pub fn trocar_mestra(arq: &Arquivos, s: &mut Sessao, atual: &str, nova: &str) -> Result<(), String> {
    chave::validar_mestra(nova)?;
    conferir(arq, atual).map_err(|_| "A senha mestra atual não confere.".to_string())?;
    let sk = Zeroizing::new(ler_dispositivo(&arq.dispositivo).ok_or("Secret Key deste computador não encontrada.")?);
    let sal: [u8; 16] = aleatorio();
    let pr = Parametros { m: M_PADRAO, t: T_PADRAO, p: P_PADRAO };
    let k = kek(nova, &sk, &sal, pr)?;
    s.cabecalho = montar_cabecalho(pr, &sal, &s.chave_conta, &k)?;
    s.gravar(&arq.conta)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bainha::model::dados_iniciais;

    fn pasta(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("bainha-conta-{n}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn ciclo_completo() {
        let d = pasta("ciclo");
        let arq = Arquivos::em(&d);
        let (mut s, sk) = criar(&arq, "cavalo bateria grampo", dados_iniciais("c1", 1), 1).unwrap();
        assert!(sk.starts_with("B1-"));
        assert!(criar(&arq, "cavalo bateria grampo", dados_iniciais("c1", 1), 1).is_err(), "não sobrescreve");
        s.dados.cofres[0].nome = "Meu".into();
        s.gravar(&arq.conta).unwrap();

        let s2 = abrir(&arq, "cavalo bateria grampo", None, 2).unwrap();
        assert_eq!(s2.dados.cofres[0].nome, "Meu");
        assert!(abrir(&arq, "senha errada!!", None, 2).is_err());

        // novo computador: sem dispositivo.chave → precisa digitar a Secret Key
        std::fs::remove_file(&arq.dispositivo).unwrap();
        assert!(abrir(&arq, "cavalo bateria grampo", None, 2).is_err());
        assert!(abrir(&arq, "cavalo bateria grampo", Some("B1-000000-00000-00000-00000-00000"), 2).is_err());
        abrir(&arq, "cavalo bateria grampo", Some(&sk.to_lowercase()), 2).unwrap();
        assert!(arq.dispositivo.exists(), "Secret Key correta é lembrada");

        // troca de senha mestra
        trocar_mestra(&arq, &mut s, "cavalo bateria grampo", "nova senha bem longa").unwrap();
        assert!(abrir(&arq, "cavalo bateria grampo", None, 3).is_err());
        assert_eq!(abrir(&arq, "nova senha bem longa", None, 3).unwrap().dados.cofres[0].nome, "Meu");
        std::fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn adulteracao_e_texto_claro() {
        let d = pasta("adult");
        let arq = Arquivos::em(&d);
        let (mut s, _) = criar(&arq, "cavalo bateria grampo", dados_iniciais("c1", 1), 1).unwrap();
        s.dados.cofres[0].descricao = "SEGREDO-VISIVEL".into();
        s.gravar(&arq.conta).unwrap();
        let raw = std::fs::read(&arq.conta).unwrap();
        assert!(!raw.windows(15).any(|w| w == b"SEGREDO-VISIVEL"));
        for pos in [5usize, 20, 50, 100, raw.len() - 1] {
            let mut x = raw.clone();
            x[pos] ^= 1;
            std::fs::write(&arq.conta, &x).unwrap();
            assert!(abrir(&arq, "cavalo bateria grampo", None, 2).is_err(), "byte {pos}");
        }
        std::fs::write(&arq.conta, &raw[..raw.len() - 20]).unwrap();
        assert!(abrir(&arq, "cavalo bateria grampo", None, 2).is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&arq.dispositivo).unwrap().permissions().mode() & 0o777, 0o600);
        }
        std::fs::remove_dir_all(&d).ok();
    }
}
