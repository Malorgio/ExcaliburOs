//! Chat criptografado sobre Nostr (`nostr-sdk`) + salas de chamada WebRTC (vdo.ninja/Jitsi).
//! Chaves nsec/npub ficam no Cofre; nada é inicializado antes do primeiro uso.

use crate::state::AppState;
use crate::vault;
use rand::{distributions::Alphanumeric, Rng};
use serde::Serialize;
use tauri::State;

const SECRET_NAME: &str = "nostr_nsec";

#[derive(Serialize)]
pub struct Room {
    pub url: String,
    pub provider: String,
}

/// Cria sala P2P com nome e senha aleatórios. `provider`: "vdo" (padrão) ou "jitsi".
#[tauri::command]
pub fn meet_create(provider: Option<String>) -> Room {
    let rnd = |n: usize| -> String {
        rand::thread_rng().sample_iter(&Alphanumeric).take(n).map(char::from).collect()
    };
    let room = format!("excalibur-{}", rnd(12).to_lowercase());
    let pass = rnd(16);
    match provider.as_deref() {
        Some("jitsi") => Room {
            // O segredo vai no fragmento (#), que nunca é enviado ao servidor.
            url: format!("https://meet.jit.si/{room}#config.prejoinPageEnabled=false&config.password=\"{pass}\""),
            provider: "jitsi".into(),
        },
        _ => Room {
            url: format!("https://vdo.ninja/?room={room}&password={pass}&screenshare&meshcast"),
            provider: "vdo".into(),
        },
    }
}

#[cfg(feature = "nostr")]
mod imp {
    use super::*;
    use nostr_sdk::prelude::*;
    use once_cell::sync::Lazy;
    use std::time::Duration;
    use tokio::sync::Mutex;

    pub const RELAYS: &[&str] = &["wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net"];

    static CLIENT: Lazy<Mutex<Option<(Client, Keys)>>> = Lazy::new(|| Mutex::new(None));

    fn es<E: std::fmt::Display>(e: E) -> String {
        e.to_string()
    }

    /// Carrega (ou cria e guarda no Cofre) a identidade e conecta aos relays sob demanda.
    pub async fn client(state: &AppState) -> Result<(Client, Keys), String> {
        let mut g = CLIENT.lock().await;
        if let Some(c) = g.as_ref() {
            return Ok(c.clone());
        }
        let keys = match vault::get_secret(state, SECRET_NAME)? {
            Some(nsec) => Keys::parse(&nsec).map_err(es)?,
            None => {
                let k = Keys::generate();
                let nsec = k.secret_key().to_bech32().map_err(es)?;
                vault::set_secret(state, SECRET_NAME, &nsec)?;
                k
            }
        };
        let c = Client::new(keys.clone());
        for r in RELAYS {
            c.add_relay(*r).await.map_err(es)?;
        }
        c.connect().await;
        *g = Some((c.clone(), keys.clone()));
        Ok((c, keys))
    }

    pub async fn whoami(state: &AppState) -> Result<String, String> {
        let (_, keys) = client(state).await?;
        keys.public_key().to_bech32().map_err(es)
    }

    pub async fn send_dm(state: &AppState, to_npub: &str, text: &str) -> Result<(), String> {
        let (c, _) = client(state).await?;
        let to = PublicKey::parse(to_npub).map_err(es)?;
        // NIP-17 (gift wrap): conteúdo e metadados protegidos.
        c.send_private_msg(to, text, Vec::<Tag>::new()).await.map_err(es)?;
        Ok(())
    }

    #[derive(Serialize)]
    pub struct Msg {
        pub from: String,
        pub text: String,
        pub at: u64,
        pub mine: bool,
    }

    pub async fn fetch_dms(state: &AppState) -> Result<Vec<Msg>, String> {
        let (c, keys) = client(state).await?;
        let me = keys.public_key();
        let filter = Filter::new().kind(Kind::GiftWrap).pubkey(me).limit(200);
        let events = c.fetch_events(filter, Duration::from_secs(8)).await.map_err(es)?;
        let mut out = Vec::new();
        for ev in events {
            if let Ok(gift) = UnwrappedGift::from_gift_wrap(&keys, &ev).await {
                if gift.rumor.kind == Kind::PrivateDirectMessage {
                    out.push(Msg {
                        from: gift.sender.to_bech32().unwrap_or_default(),
                        text: gift.rumor.content.clone(),
                        at: gift.rumor.created_at.as_secs(),
                        mine: gift.sender == me,
                    });
                }
            }
        }
        out.sort_by_key(|m| m.at);
        Ok(out)
    }
}

#[cfg(feature = "nostr")]
pub use imp::Msg;

#[tauri::command]
pub async fn chat_identity(state: State<'_, AppState>) -> Result<String, String> {
    #[cfg(feature = "nostr")]
    {
        imp::whoami(&state).await
    }
    #[cfg(not(feature = "nostr"))]
    {
        let _ = (&state, SECRET_NAME, vault::generate_password);
        Err("Compilado sem a feature `nostr`.".into())
    }
}

/// Envia e guarda uma cópia local (o NIP-17 não devolve a mensagem para quem envia).
#[tauri::command]
pub async fn chat_send(app: tauri::AppHandle, state: State<'_, AppState>, to: String, text: String) -> Result<(), String> {
    #[cfg(feature = "nostr")]
    {
        let to = to.trim().to_string();
        if !crate::db::valid_npub(&to) {
            return Err("Destinatário inválido: use um endereço npub1… completo.".into());
        }
        imp::send_dm(&state, &to, &text).await?;
        crate::db::chat_sent_add(&app, &to, &text, crate::state::now_secs())
    }
    #[cfg(not(feature = "nostr"))]
    {
        let _ = (&app, &state, to, text);
        Err("Compilado sem a feature `nostr`.".into())
    }
}

/// Recebidas (relays) + enviadas (cópia local), em ordem. Nas enviadas, `from` é o destinatário.
#[cfg(feature = "nostr")]
#[tauri::command]
pub async fn chat_fetch(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<Vec<Msg>, String> {
    let mut out = imp::fetch_dms(&state).await?;
    for (peer, text, at) in crate::db::chat_sent_list(&app)? {
        out.push(Msg { from: peer, text, at, mine: true });
    }
    out.sort_by_key(|m| m.at);
    Ok(out)
}

#[cfg(not(feature = "nostr"))]
#[tauri::command]
pub async fn chat_fetch(_app: tauri::AppHandle, _state: State<'_, AppState>) -> Result<Vec<String>, String> {
    Err("Compilado sem a feature `nostr`.".into())
}
