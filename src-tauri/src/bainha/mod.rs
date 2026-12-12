//! Bainha — gerenciador de senhas do Excalibur (reconstrução do 1Password).
//!
//! Na lenda, a bainha de Excalibur valia mais que a espada: quem a carregava não sangrava.
//!
//! Módulos puros (só std, testados com `tests/rust/puro.sh`): sha, totp, palavras, gen, model,
//! sentinela, csvio, chave, caminho. Módulos com crates: conta (Argon2id + AES-256-GCM) e comandos (Tauri).
//! Para integrar ao Excalibur: copiar esta pasta para `src-tauri/src/bainha/` — ver docs/INTEGRACAO.md.

pub mod caminho;
pub mod chave;
pub mod comandos;
pub mod conta;
pub mod csvio;
pub mod gen;
pub mod migrar;
pub mod model;
pub mod palavras;
pub mod preencher;
pub mod sentinela;
pub mod sha;
pub mod totp;
