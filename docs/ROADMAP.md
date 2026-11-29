# Roadmap (marque [x] com evidência)

## Fase 0 — Compilar e abrir (bloqueia tudo)
- [x] Instalar toolchain (Xcode CLT, Rust, `cargo install tauri-cli --version "^2"`) — evidência: clang 21.0.0, rustc 1.100.1, `cargo tauri --version` = 2.13.0
- [x] `cargo check --no-default-features` verde; depois `nostr`, `torrent`, `mail` um a um — evidência: `cargo check --no-default-features [--features X]` "Finished" para cada uma e para o default
- [x] Corrigir API drift (lista em STATUS.md) — evidência: commits da branch `fase-0`; só compilação, sem teste em execução
- [x] Gerar ícones (`cargo tauri icon`) — evidência: `src-tauri/icons/*` gerados de `app-icon.png`; `generate_context!` compila
- [x] `cargo test` verde (adblock, notes, vault, mail sanitize) — evidência: 7 passed; 0 failed. `cargo clippy -- -D warnings` verde
- [x] `cargo tauri dev`: janela abre, menubar/Dock aparecem, Avalon abre — evidência: processo roda sem panic; Felipe confirmou visualmente na janela real (2026-11-29). Teste app por app na janela real ainda não registrado
- [x] Módulos JS dos 6 apps ausentes criados (sintaxe ok; falta executar) — evidência: `node --check` + comandos registrados no lib.rs
- [x] Aplicar ao vivo tema/cor/papel de parede/autohide ao salvar Ajustes (testado com stub no Chromium)
## Fase 1 — Design unificado
- [x] Migrar CSS para tokens finais, temas claro/escuro/auto, cor de destaque (wallpapers: liso/aurora/pontos; os 4 wallpapers CSS do design e os da tela de bloqueio ainda faltam)
- [x] Design híbrido (decisão #9): nomes do APP-CATALOG, janelas e menubar do protótipo, Dock liso branco/preto, Avalon sem letreiro, Ondas como padrão — evidência: commits da branch `fase-1`; pré-visualização com stub nos temas claro e escuro, 14 apps do Dock abrem sem erro de JS; `cargo clippy -- -D warnings` e `cargo test` (7/7) verdes. Felipe conferiu a aparência na janela real (2026-11-29).
- [ ] Magnetismo de janelas, menu de contexto da mesa, Merlim, Avalon no layout novo (Avalon no layout novo: feito em parte; falta magnetismo, menu de contexto da mesa e Merlim)
- [ ] Remover simulações (APP-CATALOG, seção final)
## Fase 2 — Apps essenciais reais
- [ ] Browser (abas, hibernação, Tor verificado, Modo Limpo, favoritos/histórico, downloads)
- [ ] Nova (AI Star) com Ollama; Cofre; Acervo+Lixeira; Notas; Leitor; Editor
- [ ] Courier, Morse, Chamada de vídeo, Segurança, Ajustes, Torrents (UI)
## Fase 3 — Novas funcionalidades
- [ ] Mosaico · [ ] Fonte · [ ] Repositórios (ver specs/NEW-FEATURES.md)
## Fase 4 — Produtividade e criativos
- [ ] Controle · [ ] Agenda · [ ] Estúdio · [ ] Player · [ ] Guia · [ ] Tela de bloqueio (se decidido)
- [ ] Tardios: Transmitir (SFTP), Caderno, Kamelot, Pulso/Imprensa (se decidido)
## Fase 5 — Qualidade
- [ ] Medir RSS/boot/CPU em repouso → `docs/PERF.md` (sem números inventados)
- [ ] Revisão de segurança (paths, capabilities, CSP, segredos fora de logs)
- [ ] Acessibilidade e contraste AA; build assinado/notarizado no macOS
- [ ] Planejar Windows/Linux (Tor, caminhos, atalhos) e Android
