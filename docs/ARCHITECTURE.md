# Arquitetura

## Visão geral
- **Uma janela nativa `main`** (Tauri v2, sem decoração no macOS: TitleBarStyle::Overlay) contendo **um WebView `ui`** em tela cheia que renderiza o "desktop" em HTML: menubar, janelas, Dock, spotlight (⌘K).
- **Abas do navegador = WebViews nativos filhos** (`tab-<id>`, feature `unstable` do Tauri para `Window::add_child`). Eles sempre desenham **acima** do HTML, então o frontend informa o retângulo do conteúdo (`browser_set_rect`) e o Rust mostra/oculta: visível só se a janela Browser é a do topo, não há overlay/menu aberto e a aba ativa não está hibernada. Limitação conhecida: janela do Browser em segundo plano mostra um placeholder, não a página.
- **Frontend**: ES modules sem build. `app.js` (boot) → `windows/wm.js` (gerenciador de janelas) + `registry.js` (apps) → módulos carregados com `import()` no primeiro uso. Contrato do módulo: `mount(root, ctx)`, `unmount()`, opcional `onOpen(opts)`. `ctx`: `win.setTitle`, `payload`, `query`, `getText`, `openApp`, `openFile`, `navigate`, `call`, `toast`.
- **Backend Rust**: comandos `#[tauri::command]` por domínio (`browser, db, ai, files, settings, system, notes, pdf, bainha, chat, mail, torrent, tor, adblock, scripts, state`). Estado global em `AppState`.
- **Dados**: SQLite (`rusqlite` bundled, `app_data_dir/excalibur.db`: histórico, favoritos, conversas, mensagens); notas e Mosaico em arquivos abertos no vault `~/Documents/ExcaliburVault`; Cofre (código `bainha`) em `~/Library/Application Support/Bainha/` (`bainha.enc` + `dispositivo.chave`); Lixeira própria `~/.excalibur-trash`; config em JSON (sem segredos).

## Fluxos críticos
- **Hibernação**: laço em `browser::spawn_hibernator`; fecha o WebView mas guarda URL/título; ignora aba ativa e aba com mídia. Mídia e texto de página voltam via navegação `excalibur-bridge://…` cancelada em `on_navigation` (token por aba / nonce de 30 s).
- **Privacidade**: script injetado (bloqueio de hosts de rastreio, limpeza de `utm_*/fbclid/gclid`, sem autoplay) + Modo Limpo (CSS) + webviews `incognito`. **Tor** = proxy SOCKS5 `127.0.0.1:9050` (precisa do binário `tor`), com `tor_verify` consultando `check.torproject.org/api/ip` via `socks5h`. A UI só diz "protegido" após `IsTor:true`.
- **IA**: endpoint compatível com OpenAI `/v1/chat/completions` com streaming SSE; padrão Ollama `http://127.0.0.1:11434/v1`; `local` = só loopback; eventos `ai-chunk`/`ai-done`; contexto = chips que o usuário adicionou; Cofre nunca enviado. Funciona sem IA (estado vazio explicativo).
- **Cofre** (código `bainha`; reconstruído a partir da Bainha, decisões #42 e #43): Argon2id (64 MiB, t=3) da senha mestra ⊕ HKDF da Secret Key → KEK que embrulha a chave da conta (AES‑256‑GCM); formato `BNH1` em `docs/bainha/SEGURANCA.md`; bloqueio por inatividade configurável (padrão 10 min); segredos nomeados dos outros apps (`nostr_nsec`, `mail_*`, tokens Dropbox/Git, chave de IA, `google_fonts_key`) num cofre oculto da mesma conta (`bainha::comandos::segredo`/`definir_segredo`); área de transferência limpa sozinha (padrão 30 s).
- **Arquivos**: `files::scoped()` confina ao home e nega `.ssh`, `.gnupg` e o diretório do app; asset protocol com allow/deny equivalente em `tauri.conf.json`.
- **E‑mail**: IMAP/SMTP (async-imap, lettre, mail-parser); HTML sanitizado e imagens remotas bloqueadas por padrão.
- **Chat**: Nostr NIP‑17 (gift wrap) via nostr-sdk; vídeo = links vdo.ninja/Jitsi gerados (dependem de terceiros — a UI deve dizer isso).

## Capabilities (menor privilégio)
`capabilities/default.json`: `windows:["main"]`, `webviews:["ui"]`; permissões: core:default, start-dragging, set-focus, event:default, opener:default, dialog:default. WebViews de abas **não** têm capability. CSP estrita no `tauri.conf.json`.

## Riscos de arquitetura a vigiar
1. WebView filho + `unstable`: API pode mudar entre versões 2.x; fixar versão do `tauri` no `Cargo.lock`.
2. Z‑order nativo vs HTML: qualquer popover sobre a área do Browser precisa chamar `pushOverlay` (senão a página cobre o menu).
3. `withGlobalTauri` expõe `window.__TAURI__` ao `ui`; como só o `ui` carrega conteúdo local, aceitável — nunca navegue o `ui` para URL externa.
4. Dependências pesadas (librqbit, nostr-sdk) atrás de features Cargo para permitir builds enxutos.
