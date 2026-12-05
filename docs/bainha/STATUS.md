# Status (Bainha 0.1.0)

Vocabulário do Excalibur: `real` · `parcial` · `código` · `simulado` · `—`.

## Verificado neste ambiente (sem acesso ao crates.io)

| O quê | Como | Resultado |
|---|---|---|
| Núcleo Rust só com std (sha, totp, gerador, força, palavras, modelo, Sentinela, CSV, Secret Key, caminhos) | `tests/rust/puro.sh` (`rustc --test -D warnings`) | 28 testes passam, inclusive vetores FIPS 180, RFC 2202/4231/5869/6238 |
| Funções puras do JS | `node --test tests/js/*.test.mjs` | 6 testes passam; força idêntica ao Rust |
| invoke() × comandos Rust | `node tools/check-invokes.mjs` | 31 comandos, 37 chamadas, sem divergência |
| Sintaxe dos módulos JS | `node --check` | ok |
| Contraste dos tokens | `node tools/contrast.mjs` + cálculo das combinações novas | AA nos dois temas (ver decisão B12) |
| Interface | Chrome headless com `tools/previa` (backend falso) | telas de criar, bloqueio, lista, detalhe, TOTP, edição, gerador, Sentinela, ajustes, janela estreita; sem erros no console |

## Ainda não verificado — fazer no Mac (equivalente à Fase 0 do Excalibur)

- `conta.rs` (Argon2id + AES-256-GCM, formato do arquivo, envelope, troca de senha) e `comandos.rs` **não foram
  compilados**: dependem de crates. Os testes de `conta.rs` (ciclo completo, Secret Key em outro computador,
  adulteração byte a byte, ausência de texto claro, permissão 0600) estão escritos e devem rodar com `cargo test`.
- `cargo clippy -- -D warnings`, `cargo tauri dev` e o teste manual de ponta a ponta.
- Área de transferência real (arboard) e a chamada ao Have I Been Pwned.

## Por funcionalidade

| Funcionalidade | Estado |
|---|---|
| Conta, Secret Key, Kit de Emergência, troca de senha mestra | código (testes escritos) |
| Cofres, itens, campos, seções, etiquetas, favoritos | código; regras do modelo `real` (testadas) |
| TOTP | `real` no núcleo; exibição ao vivo verificada na prévia |
| Gerador | `real` no núcleo |
| Sentinela (local) | `real` no núcleo |
| Vazamentos (HIBP) | código |
| Importar/Exportar CSV | `real` no núcleo; comandos: código |
| Backup cifrado | código |
| Bloqueio automático | código |

## Limitações conhecidas
- Sem preenchimento automático, extensão, passkeys, sincronização, anexos, agente SSH (ver README).
- A área de transferência não marca o conteúdo como "concealed" (`org.nspasteboard.ConcealedType`); o arboard não expõe isso.
  Gerenciadores de histórico de clipboard de terceiros podem guardar a cópia. (O histórico do Merlim no Excalibur ignora
  cópias marcadas por `mark_sensitive`; na integração, chamar `crate::utils::mark_sensitive` em `copiar_texto`.)
- Cópias de segredos feitas pelo WebView/serde não são zeradas da memória.
- Exportar CSV só leva Login, Senha e Nota (limite do formato CSV compatível); o backup cifrado leva tudo.
- Lista de palavras pequena (480): o padrão do gerador memorável compensa com mais palavras.
