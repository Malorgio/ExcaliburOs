# Roadmap (marque [x] com evidência)

## Fase 0 — Compilar e abrir (bloqueia tudo)
- [ ] Instalar toolchain (Xcode CLT, Rust, `cargo install tauri-cli --version "^2"`)
- [ ] `cargo check --no-default-features` verde; depois `nostr`, `torrent`, `mail` um a um
- [ ] Corrigir API drift (lista em STATUS.md)
- [ ] Gerar ícones (`cargo tauri icon`) 
- [ ] `cargo test` verde (adblock, notes, vault, mail sanitize)
- [ ] `cargo tauri dev`: janela abre, menubar/Dock aparecem, Avalon abre
- [x] Módulos JS dos 6 apps ausentes criados (sintaxe ok; falta executar) — evidência: `node --check` + comandos registrados no lib.rs
- [x] Aplicar ao vivo tema/cor/papel de parede/autohide ao salvar Ajustes (testado com stub no Chromium)
## Fase 1 — Design unificado
- [x] Migrar CSS para tokens finais, temas claro/escuro/auto, cor de destaque (wallpapers: liso/aurora/pontos; os 4 wallpapers CSS do design e os da tela de bloqueio ainda faltam)
- [ ] Magnetismo de janelas, menu de contexto da mesa, Merlim, Avalon no layout novo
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
