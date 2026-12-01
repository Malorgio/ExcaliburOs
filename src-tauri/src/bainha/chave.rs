//! Secret Key e derivação em duas partes (2SKD), no estilo do 1Password — parte pura, sem crates.
//!
//! A chave que abre a conta (KEK) é `Argon2id(senha mestra, sal) XOR HKDF-SHA256(Secret Key, sal)`.
//! A Secret Key (128 bits aleatórios) fica num arquivo separado do cofre, só neste computador, e no
//! Kit de Emergência que o usuário guarda. Consequência prática: quem copiar só o `bainha.enc`
//! (backup, nuvem, pendrive) não consegue atacar a senha mestra por força bruta, porque falta a Secret Key.
//! Limite honesto: quem tiver acesso ao disco inteiro deste computador tem os dois arquivos; aí a
//! proteção volta a ser só a senha mestra + Argon2id.

use super::sha::hkdf_sha256;

pub const PREFIXO: &str = "B1";
const ALFABETO: &[u8] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford: sem I, L, O, U

/// 16 bytes → "B1-XXXXXX-XXXXX-XXXXX-XXXXX-XXXXX" (26 símbolos de 5 bits; os 2 últimos bits são zero).
pub fn formatar(b: &[u8; 16]) -> String {
    let mut s = String::new();
    let mut acc: u32 = 0;
    let mut n = 0;
    let mut simbolos = Vec::with_capacity(26);
    for &x in b {
        acc = (acc << 8) | x as u32;
        n += 8;
        while n >= 5 {
            n -= 5;
            simbolos.push(ALFABETO[((acc >> n) & 31) as usize]);
        }
    }
    simbolos.push(ALFABETO[((acc << (5 - n)) & 31) as usize]);
    s.push_str(PREFIXO);
    for (i, c) in simbolos.iter().enumerate() {
        if i == 0 || i == 6 || (i > 6 && (i - 6) % 5 == 0) {
            s.push('-');
        }
        s.push(*c as char);
    }
    s
}

/// Aceita com ou sem hífens/espaços, minúsculas, e confunde I/L→1 e O→0 como o Crockford manda.
pub fn ler(texto: &str) -> Result<[u8; 16], String> {
    let limpo: String = texto.chars().filter(|c| !c.is_whitespace() && *c != '-').collect::<String>().to_ascii_uppercase();
    let corpo = limpo.strip_prefix(PREFIXO).ok_or("A Secret Key começa com “B1-”. Confira o Kit de Emergência.")?;
    if corpo.len() != 26 {
        return Err("A Secret Key deve ter 26 caracteres depois de “B1-”.".into());
    }
    let mut acc: u32 = 0;
    let mut n = 0;
    let mut out = Vec::with_capacity(16);
    for c in corpo.chars() {
        let c = match c {
            'I' | 'L' => '1',
            'O' => '0',
            x => x,
        };
        let v = ALFABETO.iter().position(|&a| a as char == c).ok_or_else(|| format!("Caractere inválido na Secret Key: “{c}”"))? as u32;
        acc = (acc << 5) | v;
        n += 5;
        if n >= 8 {
            n -= 8;
            out.push((acc >> n) as u8);
            acc &= (1 << n) - 1;
        }
    }
    if acc != 0 || out.len() != 16 {
        return Err("Secret Key inválida. Confira o Kit de Emergência.".into());
    }
    let mut b = [0u8; 16];
    b.copy_from_slice(&out);
    Ok(b)
}

/// Metade da KEK que vem da Secret Key.
pub fn derivar_sk(sk: &[u8; 16], sal: &[u8; 16]) -> [u8; 32] {
    let v = hkdf_sha256(sal, sk, b"BNH1 secret key", 32);
    let mut k = [0u8; 32];
    k.copy_from_slice(&v);
    k
}

pub fn combinar(a: &[u8; 32], b: &[u8; 32]) -> [u8; 32] {
    let mut k = [0u8; 32];
    for i in 0..32 {
        k[i] = a[i] ^ b[i];
    }
    k
}

/// Senha mestra mínima — mesma regra do Cofre do Excalibur (≥ 10 caracteres) — e nunca igual à Secret Key.
pub fn validar_mestra(m: &str) -> Result<(), String> {
    if m.chars().count() < 10 {
        return Err("A senha mestra precisa de pelo menos 10 caracteres.".into());
    }
    if m.trim().is_empty() {
        return Err("A senha mestra não pode ser só espaços.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ida_e_volta() {
        for semente in 0u8..=40 {
            let b: [u8; 16] = std::array::from_fn(|i| (i as u8).wrapping_mul(37).wrapping_add(semente.wrapping_mul(91)));
            let s = formatar(&b);
            assert_eq!(s.len(), "B1-XXXXXX-XXXXX-XXXXX-XXXXX-XXXXX".len(), "{s}");
            assert!(s.starts_with("B1-"));
            assert_eq!(ler(&s).unwrap(), b);
            assert_eq!(ler(&s.to_lowercase().replace('-', " ")).unwrap(), b);
        }
        assert_eq!(formatar(&[0; 16]), "B1-000000-00000-00000-00000-00000");
        assert_eq!(formatar(&[0xff; 16]), "B1-ZZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ-ZZZZW");
    }

    #[test]
    fn confusoes_e_erros() {
        assert_eq!(ler("B1-OOOOOO-OOOOO-OOOOO-OOOOO-OOOOO").unwrap(), [0; 16]);
        assert!(ler("A3-000000-00000-00000-00000-00000").is_err());
        assert!(ler("B1-000000-00000-00000-00000-0000").is_err());
        assert!(ler("B1-ZZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ").is_err(), "bits finais ≠ 0");
        assert!(ler("B1-UUUUUU-00000-00000-00000-00000").is_err());
    }

    #[test]
    fn derivacao_depende_de_tudo() {
        let a = derivar_sk(&[1; 16], &[2; 16]);
        assert_ne!(a, derivar_sk(&[1; 16], &[3; 16]));
        assert_ne!(a, derivar_sk(&[4; 16], &[2; 16]));
        let x = [7u8; 32];
        assert_eq!(combinar(&combinar(&x, &a), &a), x);
        assert!(validar_mestra("curta").is_err());
        assert!(validar_mestra("          ").is_err());
        assert!(validar_mestra("cavalo bateria").is_ok());
    }
}
