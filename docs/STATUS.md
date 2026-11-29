# Estado real do projeto (auditoria)

## O que NÃO foi feito
**`cargo check` nunca rodou.** O ambiente de escrita não tinha acesso ao crates.io. Nada foi compilado, executado ou testado. O que foi verificado: sintaxe Rust com `rustfmt` (apenas parse) e sintaxe JS com `node --check`. Toda afirmação de "funciona" abaixo é **não verificada**.

## Existe (escrito, não executado)
Backend: browser/abas/hibernação, adblock, tor, db (SQLite), ai (SSE), files + Lixeira + Dropbox (token manual), settings, system, vault, notes, pdf, chat (Nostr + links de vídeo), mail, torrent.
Frontend: shell (menubar, janelas, Dock, spotlight), wm.js, apps: browser, AI Star, Acervo, Lixeira, Notas, Leitor, Editor, Avalon, Cofre.

## Falta
- ~~Módulos JS ausentes~~ **Criados** (mail, chat, meet, privacy, settings, torrents): só checados com `node --check`; cada comando Rust chamado está registrado em `lib.rs`. Nunca executados. Lacunas conhecidas: Ajustes agora reaplica tema/cor/papel de parede/autohide ao salvar (evento `exc-apply`), mas só foi exercitado com stub no navegador, não no Tauri; Courier sem pastas/anexos/rascunhos; Morse sem grupos/arquivos e com `npub` colado à mão (sem agenda de contatos); Torrents sem pausar/remover e sem escolher pasta de destino.
- **Ícones**: `tauri.conf.json` referencia `src-tauri/icons/*` inexistentes → o build falha até gerar (`cargo tauri icon <png 1024>`).
- ~~CSS na paleta antiga~~ **Migrado** para os tokens finais com tema claro/escuro/automático (`tokens.css`, aliases dos nomes antigos mantidos). Verificado **visualmente** com Playwright + stub do Tauri nos dois temas (captura da janela Configurações). Falta: revisar contraste AA com ferramenta, e passar os apps um a um (só Configurações foi vista).
- Apps do design não portados: Controle, Agenda, Estúdio, Kamelot, Player, Transmitir, Guia, Merlim, tela de bloqueio, Mosaico, Fonte, Repositórios.
- Downloads do navegador, permissões por site, anotações em PDF, pastas/anexos/rascunhos de e‑mail, grupos/arquivos no chat, autofill/exportação do Cofre, compartilhamento Dropbox, limites de memória por módulo, `desktop.rs`.

## Riscos de compilação (provável API drift — conferir primeiro)
1. **nostr-sdk 0.37** (`chat.rs`): `UnwrappedGift::from_gift_wrap`, `fetch_events(vec![filter], …)`, `send_private_msg(to, text, Vec::<Tag>::new())` — assinaturas chutadas.
2. **librqbit 8** (`torrent.rs`): API de `Session`/`add_torrent`.
3. **async-imap 0.10 + async-native-tls**, `lettre` features TLS (`mail.rs`).
4. **tauri 2 unstable**: `WebviewBuilder`, `.on_navigation`, `.on_page_load`, `.proxy_url`, `.incognito`, `Window::add_child`; `emit_to`.
5. `lopdf 0.34`, `rusqlite 0.32` (bundled compila C: precisa de toolchain), `reqwest 0.12` features `socks`/`stream`.
6. Feature flags: `default = ["nostr","torrent","mail"]` — se uma crate pesada travar, desligue para isolar.
Estratégia: `cargo check --no-default-features` primeiro, depois habilitar uma feature por vez.

## Inconsistências do protótipo ainda a resolver
Nomes duplicados entre patches (ver APP-CATALOG); fluxo falso de conexão por telefone/SMS; tela de bloqueio que aceita qualquer senha; Wi‑Fi/Bluetooth/CPU/temperatura simulados; paleta (a final é azul‑acinzentada — ver DESIGN-SYSTEM).

## Bugs já corrigidos (não reintroduzir)
snippet de busca em notas (índice byte vs char); minimizar em wm.js; `pdf_prepare` agora usa `scoped`; nota do Tor honesta para `IsTor:false/None`; argumentos camelCase nos invokes.
