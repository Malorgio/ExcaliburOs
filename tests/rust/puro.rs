// Raiz de compilação do núcleo puro da Bainha (só std). Roda sem crates.io:
//   tests/rust/puro.sh
#![allow(dead_code)]
#[path = "../../src-tauri/src/bainha/sha.rs"] mod sha;
#[path = "../../src-tauri/src/bainha/totp.rs"] mod totp;
#[path = "../../src-tauri/src/bainha/palavras.rs"] mod palavras;
#[path = "../../src-tauri/src/bainha/gen.rs"] mod gen;
#[path = "../../src-tauri/src/bainha/model.rs"] mod model;
#[path = "../../src-tauri/src/bainha/sentinela.rs"] mod sentinela;
#[path = "../../src-tauri/src/bainha/csvio.rs"] mod csvio;
#[path = "../../src-tauri/src/bainha/chave.rs"] mod chave;
#[path = "../../src-tauri/src/bainha/caminho.rs"] mod caminho;
