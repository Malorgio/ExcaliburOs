# Roadmap — ExcaliburOs

Quatro marcos sequenciais. **Cada marco termina numa versão que compila, passa em todos os testes e dá para usar no dia a
dia.** `[x]` = existe no código e tem evidência (teste, autoteste ou medição); `[ ]` = falta. Ao marcar, cite a evidência.

Critério de saída de **todo** marco: `cargo clippy -- -D warnings` (padrão, `--no-default-features` e `--features selftest`),
`cargo test`, `tests/rust/puro.sh`, `node --test tests/js`, `node tools/check-invokes.mjs`, `node tools/contrast.mjs` e
`tools/selftest.sh` sem falha; números de desempenho atualizados em `docs/PERF.md`.

---

## Marco 1 — Estabilização do Core & Shell  ·  `v0.9`

Casca rápida e previsível; débitos da [auditoria](AUDIT.md) resolvidos.

**Casca**
- [x] Gerenciador de janelas com magnetismo, minimizar/maximizar e overlays sobre abas nativas — autoteste "UI: magnetismo"
- [x] Dock: fixar, reordenar e remover por arraste, visual configurável, sem separadores — autoteste "Dock: …"
- [x] Barra superior: menus, calendário no centro, bandeja real (bateria, Wi‑Fi, Bluetooth, volume) — testes `bandeja.rs` + `calendario-core`
- [x] Merlim por categorias (Categoria/Grade/Lista) com Utilidades — autoteste "Merlim: exibição por categoria"
- [x] Busca universal ⌘K e tela de bloqueio com PIN — autoteste "Conta, PIN e tela de bloqueio"
- [x] Estado leve: um `AppState` com `Mutex`es pequenos; módulos pesados só no primeiro uso

**Débitos da auditoria**
- [x] Zero `unwrap()` fora de testes; `expect()` só em constantes (9) — `docs/AUDIT.md`
- [x] Abas web sem capability (página remota recebe "not allowed") — autoteste "Isolamento"
- [x] Recompilar quando `src/` muda (autoteste nunca usa interface velha) — `src-tauri/build.rs`
- [x] `docs/PERF.md` com RSS total (incl. WebKit), boot e CPU em repouso, medido por `tools/perf.sh` — linha de base: boot 543 ms, 209 MB, CPU 1,9 %
- [x] Bandeja sem disparar processos a cada 20 s: 60 s, só com foco, Wi‑Fi e Bluetooth em cache — CPU em repouso 1,9 % → 0,95 % (`PERF.md`)
- [x] CSS por app: 175 KB → 72 KB no boot (`tools/css-por-app.py` divide `components.css` regra a regra; o `wm.js` carrega `styles/apps/<app>.css` antes do `mount`). Teste `css-apps.test.mjs` trava o boot abaixo de 80 KB
- [x] CSS do boot < 40 KB: 72 → 37,6 KB (níveis: boot → `apps/compartilhado.css` → `apps/<app>.css`; calendário, busca, bloqueio, visão geral e caixas coloridas em `sob-demanda/`). O teste trava em 40 KB
- [x] Escopo do protocolo asset arquivo a arquivo: o config libera só o cache do Excalibur; `asset_liberar` (via `files::scoped`) libera cada arquivo na hora de mostrar. Autoteste prova o bloqueio
- [x] Capabilities específicas: só `core:event:default`, arrastar/focar janela e `dialog:allow-open`/`allow-save` (o `opener` é usado só pelo Rust); saiu também o `core:default`
- [x] Captura de quadro do Taliesin por corpo binário do IPC (`tauri::ipc::Request`), nome no cabeçalho `x-nome`
- [x] CI no GitHub (`.github/workflows/verificar.yml`): clippy completo/leve/autoteste, testes Rust e JS, núcleo do Cofre, check-invokes, check-append-null, contraste e sintaxe
- [x] CI: build de release e tamanho do binário a cada push na `main`: 14,2 MB, falha acima de 20 MB

## Marco 2 — Suíte Essencial v1.0  ·  `v1.0`

Os apps que já existem, integrados e verificados na janela real; troca de contexto sem espera.

**Apps verificados de ponta a ponta (autoteste no app real)**
- [x] Avalon (abas, hibernação, downloads, permissões por site, bloqueio de rastreadores)
- [x] Acervo, Lixeira, Nuvem · Notas · Leitor · Escritório (.docx/.xlsx) · Editor
- [x] Cofre (senhas + segredos internos) · Ajustes · Conta
- [x] Fluxo · Agenda · Controle · Operador · Estúdio · Fonte · Mosaico · Código · Repositórios (sem rede)
- [x] Nova com Ollama (chat e agente) — instável com modelo 7B, ver `STATUS.md`
- [x] Taliesin (áudio) · Livreiro (abre)
- [x] Hub com passo no autoteste: lead pelo formulário → conta, contato e oportunidade → etapa no Funil pelo teclado
- [x] Livreiro: abrir EPUB e marcar destaque pelo autoteste (achou e corrigiu: destaques, links e teclado dentro do livro não funcionavam — decisão #63)
- [x] Taliesin: vídeo MP4, legenda .srt na tela e captura de quadro salva, no autoteste
- [ ] Courier com conta real (Gmail/Outlook/iCloud) — roteiro manual em `TESTE-MANUAL-FASE2.md`
- [ ] Morse/Tavola entre dois computadores reais
- [x] Torrents com passo no autoteste: .torrent local conferido sem rede, remover com arquivos → Lixeira (achou e corrigiu: a tela não aceitava .torrent local)

**Integração e atalhos**
- [x] Atalhos no app: ⌘K busca, ⌥Espaço Nova rápida, ⌃⇧L bloquear, atalhos do Trello no Fluxo e do IINA no Taliesin
- [x] "Enviar para…" entre apps (Morse, Courier, Nova, Notas, Fluxo) e abrir arquivo pelo app certo a partir do Acervo
- [x] Atalho **global** ⌃⌥Espaço (`tauri-plugin-global-shortcut`, registrado só pelo Rust): traz o Excalibur com a busca aberta; desliga em Ajustes › Geral
- [x] Medir abrir app em `PERF.md` (`tools/perf.sh --apps`): 15 apps entre 40 e 99 ms a frio e 30–61 ms já carregados — metas de 400/150 ms cumpridas (HOME vazio)
- [ ] Assinatura e notarização no macOS; instalador `.dmg`

## Marco 3 — Otimização Extrema & Offline-First  ·  `v1.5`

Nada roda sem precisar; RAM em segundo plano perto de zero.

- [x] Tudo local por padrão: SQLite, arquivos abertos (Markdown, .docx, .xlsx, .ics, CSV); rede só por ação do usuário
- [x] Hibernação de abas (padrão 180 s, nunca a aba com mídia) e WebView fechado com a Avalon fechada
- [x] Rust pesado só no primeiro uso (Tor, torrent, Nostr, IMAP, IA)
- [ ] **Suspender apps parados**: janela minimizada/oculta por N min → `unmount` + descarregar módulo, guardando o estado para reabrir igual. **Medido: nem fechar os 15 apps devolve memória** (`PERF.md`); proposta: retirar o item
- [x] Consultas periódicas só com a tela à vista (`wm.soVisivel`): Segurança, Torrents, Merlim, Monitor do sistema e tela inicial da Avalon. Autoteste confere coberta, minimizada e outra mesa
- [ ] Build leve oficial (`--no-default-features`) e Monaco como download opcional; comparar tamanhos em `PERF.md`
- [x] SQLite em WAL; índices do Fluxo com consultas medidas: 534 → 5 ms num quadro de 1000 cartões
- [ ] Índices dos outros apps revisados com consultas medidas; paginação nas listas grandes (Hub, Livreiro, Fluxo)
- [ ] Meta de RAM total com Dock + Avalon ociosos documentada e cumprida em máquina de 4–8 GB

## Marco 4 — Extensibilidade & Plugins  ·  `v2.0`

Crescer sem inflar o binário.

- [x] Contrato de app estável: módulo ES com `mount(root, ctx)` / `unmount()` / `onOpen()`, carregado por `import()`
- [x] Verificação automática do contrato IPC (`tools/check-invokes.mjs`) e do contraste (`tools/contrast.mjs`)
- [ ] Pasta de extensões do usuário (fora do binário) com manifesto (`id`, nome, ícone, comandos que pode chamar)
- [ ] Extensões em WebView sem capability ou em `iframe sandbox`, falando com o Excalibur por mensagens validadas
- [ ] Permissões por extensão (arquivos via `files::scoped`, rede só com consentimento), visíveis em Segurança
- [ ] Scripts de automação do usuário (pasta `tools/`-like no perfil) disparados pela Nova ou por atalhos
- [ ] Gerador de modelo de app (`tools/novo-app.mjs`) que cria módulo, CSS, teste e entrada no registro

---

## Histórico (fases anteriores, todas concluídas ou absorvidas pelos marcos)

- **Fase 0 — Compilar e abrir**: toolchain, API drift corrigido, ícones, `cargo tauri dev` abrindo (branch `fase-0`).
- **Fase 1 — Design unificado**: tokens, temas claro/escuro, nomes do APP-CATALOG, magnetismo, Merlim (branch `fase-1`).
- **Fase 2 — Apps essenciais**: revisão de segurança, testes e autoteste; itens restantes estão no Marco 2.
- **Fase 3/4 — Novas funcionalidades e produtividade**: Fonte, Repositórios, Mosaico, Fluxo, Agenda, Controle, Operador,
  Hub, Estúdio, Livreiro, Taliesin, Cofre (decisões #12–#50 em `DECISIONS.md`).
- **Fase 5 — Qualidade**: virou o Marco 1 (desempenho e segurança) e o Marco 2 (assinatura, acessibilidade).
