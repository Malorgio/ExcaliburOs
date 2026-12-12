# Arquitetura do ExcaliburOs

Um "sistema de trabalho" inteiro dentro de **uma janela Tauri v2**: o frontend desenha a área de trabalho (barra, Dock,
janelas) em HTML/JS puro; o Rust faz tudo que toca disco, rede, sistema ou segredo. Sem Electron, sem bundler, sem framework.

```mermaid
flowchart LR
  subgraph JANELA["Janela nativa 'main' (Tauri v2)"]
    subgraph UI["WebView 'ui' — src/ (única com capability)"]
      BOOT["app.js (boot)"] --> WM["windows/wm.js<br/>janelas, overlays"]
      BOOT --> CASCA["Casca: dock/ · desktop/menubar.js<br/>spotlight (⌘K) · lock.js"]
      WM --> REG["windows/registry.js<br/>29 apps"]
      REG -- "import() no 1º uso" --> APPS["Apps: mount(root, ctx)<br/>unmount() · onOpen()"]
      APPS --> CORE["*-core.js<br/>funções puras (testadas)"]
    end
    ABAS["WebViews filhos 'tab-N'<br/>(abas da Avalon, SEM capability)"]
  end
  subgraph RUST["Core Rust — src-tauri/src"]
    LIB["lib.rs<br/>394 comandos registrados"] --> DOM["módulos por domínio<br/>fluxo, hub, files, bainha, taliesin…"]
    DOM --> ST["AppState<br/>(Mutex leves)"]
    DOM --> DB[("SQLite<br/>excalibur.db")]
    DOM --> FS["files::scoped()<br/>home sem .ssh/.gnupg/Keychains"]
    DOM --> SO["Sistema: pmset, git, osascript…"]
    DOM -. "sob demanda" .-> PESADO["Tor · torrent · Nostr · IMAP · IA"]
  end
  APPS -- "invoke('cmd', {camelCase})<br/>Result<_, String>" --> LIB
  LIB -- "emit (eventos)" --> APPS
  LIB -- "cria/mostra/hiberna" --> ABAS
  ABAS -. "excalibur-bridge://… (token por aba)" .-> LIB
  subgraph TOOLS["tools/ (desenvolvimento, não vão no binário)"]
    CI["check-invokes.mjs<br/>JS × comandos Rust"]
    CT["contrast.mjs<br/>contraste AA"]
    SELF["selftest.sh<br/>app real, HOME temporário"]
  end
  CI -. lê .-> UI
  CI -. lê .-> LIB
  SELF -. "compila --features selftest e dirige" .-> JANELA
```

## Camadas

| Camada | Onde | Regras |
|---|---|---|
| **Casca** | `src/js/app.js`, `windows/`, `dock/`, `desktop/` | Única parte carregada no boot. Menus só com ações reais. |
| **Apps** | `src/js/<área>/<app>.js` | Módulo ES com `mount(root, ctx)`, `unmount()`, `onOpen(opts)` opcional. Carregado por `import()` no primeiro uso. DOM só por `el()` (`util.js`). |
| **Lógica pura** | `src/js/**/*-core.js`, `src-tauri/src/**` sem I/O | Sem DOM nem Tauri; é onde ficam os testes (`node --test`, `cargo test`). |
| **Comandos** | `src-tauri/src/<domínio>.rs` | `#[tauri::command]` → `Result<T, String>`; argumentos camelCase no JS; registrados em `lib.rs`. |
| **Estado** | `state.rs` (`AppState`) | Um struct gerenciado pelo Tauri; `Mutex` pequenos; nada pesado no `Default`. |
| **Dados** | `db.rs` (SQLite), arquivos abertos | Cada módulo declara seu `SCHEMA` e migrações idempotentes; `db::with(&app, …)` abre sob demanda. |
| **Segurança** | `files::scoped`, `bainha` (Cofre), `capabilities/`, CSP | Caminho da UI sempre por `scoped`; segredos só no Cofre; abas sem capability. |

`ctx` que todo app recebe: `win.setTitle/close/id/maximizada`, `payload`, `query`, `openApp`, `openFile`, `navigate`, `call`, `toast`,
`settings`, `applySettings`. Maximizada, a faixa da janela mostra o nome do app e o que o app passou em `win.setTitle`
(o documento); as ferramentas do app ficam sempre dentro da janela (decisão #139 — o antigo `barraMax` saiu).

## Por que é leve (decisões que seguram o consumo)

1. **WebView do sistema** (WebKit no macOS, WebView2 no Windows) em vez de Chromium embutido: nada de 150 MB de runtime por app.
2. **Uma janela, um WebView de interface**: as "janelas" dos apps são elementos HTML, não processos. Trocar de app é trocar
   de `div`, sem IPC nem novo processo.
3. **Lazy loading em três níveis**: JS do app só no `import()`; CSS do app no `mount`; Rust pesado
   (Tor, torrent, Nostr, IMAP, IA) só no primeiro comando que precisa.
4. **Abas que hibernam**: a cada 15 s, abas paradas há `hibernate_secs` (padrão 180) perdem o WebView e guardam só URL e
   título; aba ativa e aba tocando mídia ficam.
5. **Sem bundler e sem framework**: o navegador já entende módulos ES; não há React/Vue/runtime a carregar nem passo de build.
6. **Features Cargo** para as dependências mais pesadas (`nostr`, `torrent`, `mail`) e release com `opt-level="z"`, LTO,
   `codegen-units=1`, `strip`, `panic="abort"`.
7. **Ferramentas do sistema em vez de bibliotecas** quando faz sentido (`git` do sistema, `pmset`, `screencapture`, Vision
   para OCR): zero crates a mais. (Custo: processos; não usar em laços curtos — ver `AUDIT.md` §2.2.)

## Fluxos que vale conhecer

- **Abas da Avalon**: WebViews nativos filhos (feature `unstable` do Tauri) sempre desenham por cima do HTML. O frontend
  informa o retângulo (`browser_set_rect`) e o Rust mostra/esconde. Todo menu ou popover sobre a Avalon chama
  `pushOverlay()`/`popOverlay()` para esconder a página.
- **Ponte das abas**: páginas não têm IPC; falam com o Rust por navegações `excalibur-bridge://…` canceladas em
  `on_navigation`, com token por aba.
- **Cofre**: Argon2id (64 MiB) da senha mestra ⊕ HKDF da Secret Key → KEK que embrulha a chave da conta (AES‑256‑GCM).
  Outros módulos pedem segredos com `bainha::comandos::segredo(&state, "nome")` — nunca guardam senha em outro lugar.
- **IA**: endpoint compatível com OpenAI (padrão Ollama local); contexto = só o que o usuário anexou; o Cofre nunca é lido.

## Como adicionar um app

1. **Decida** e registre em `docs/DECISIONS.md` (nome em pt-BR com sabor arturiano, id em inglês minúsculo) e a linha em
   `docs/APP-CATALOG.md`.
2. **Lógica pura** em `src/js/<área>/<app>-core.js` + `tests/js/<app>-core.test.mjs` (`node --test`).
3. **Interface** em `src/js/<área>/<app>.js`:
   ```js
   import { invoke } from '../api.js';
   import { el, clear, toast, errMsg } from '../util.js';
   export async function mount(root, ctx) {
     if (!document.getElementById('meuapp-css')) document.head.append(el('link', { id: 'meuapp-css', rel: 'stylesheet', href: 'styles/meuapp.css' }));
     const box = el('div', { class: 'ma' }); root.append(box);
     // … DOM só por el(); texto externo nunca em innerHTML
   }
   export function unmount() { /* pare timers, solte listeners */ }
   ```
   CSS em `src/styles/<app>.css` com prefixo próprio e **só tokens** (`var(--bg)`, `--s1`, `--text`, `--accent`…).
4. **Rust** em `src-tauri/src/<app>.rs`: comandos `pub fn <prefixo>_<ação>(…) -> Result<T, String>`; caminhos por
   `crate::files::scoped`; dados com `pub const SCHEMA` adicionado em `db.rs`; testes `#[cfg(test)]` com banco em memória.
   Registre `mod <app>;` e cada comando no `generate_handler!` de `lib.rs`.
5. **Registro**: ícone (SVG de traço, grade 24) e entrada em `src/js/windows/registry.js`; categoria em
   `workspace/merlim-categorias.js`; cor da caixa em `dock/dock-core.js` (`TILE_COLORS`, contraste ≥ 3:1 — há teste);
   extensões de arquivo em `openFile` (`app.js`) se o app abrir arquivos. Se ele recebe arquivos (soltar na Dock ou na
   janela, "Abrir com", "Usar em"), uma linha em `files/entregar-core.js` (o que aceita) e a ação em `files/entregar.js`;
   um elemento com `data-solta` trata o próprio soltar.
6. **Autoteste**: um `step(...)` em `src/js/dev/selftest.js` que usa a interface de verdade (o app já ganha de graça o passo
   "abrir pelo Dock sem erro").
7. **Verifique**: `cargo clippy -- -D warnings && cargo test`, `node --test tests/js`, `node tools/check-invokes.mjs`,
   `node tools/contrast.mjs`, `tools/selftest.sh`. Atualize `docs/STATUS.md` com a evidência e o que **não** foi testado.

## Riscos de arquitetura

1. `tauri` com `unstable` (WebViews filhos): pode mudar em versão minor — versão travada no `Cargo.lock`.
2. Z-order nativo × HTML: popover sobre a Avalon sem `pushOverlay` fica escondido atrás da página.
3. `withGlobalTauri` expõe `window.__TAURI__` ao `ui`; aceitável porque o `ui` só carrega conteúdo local — nunca navegue o `ui` para URL externa.
4. Escopo do protocolo asset amplo (`$HOME/**`): ver `AUDIT.md` §3.
