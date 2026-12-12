# Auditoria técnica — ExcaliburOs (2026-12-02)

Feita lendo o código da `main` (commit `5f9ec1b`, 143 commits) e rodando as ferramentas do próprio repositório.
Nada aqui é estimado sem dizer: números medidos têm o comando ao lado; o que não foi medido está marcado **não medido**.

| Medida | Valor | Como |
|---|---|---|
| Rust (`src-tauri/src`) | 21 458 linhas, 61 arquivos, **394 comandos Tauri** | `wc -l`; `node tools/check-invokes.mjs` |
| Frontend (`src/js`) | 17 227 linhas de JS em 113 módulos ES, sem build step | `wc -l` |
| CSS (`src/styles`) | 1 834 linhas; **156 KB carregados no boot** (8 folhas no `index.html`) | `wc -c` |
| Dependências Rust | **750 crates** no `Cargo.lock` (features padrão: `nostr`, `torrent`, `mail`) | `grep -c '^name = ' Cargo.lock` |
| `package.json` | **não existe**: o frontend não tem npm nem bundler (Node só para testes e ferramentas) | — |
| Testes Rust | **164** `#[test]` (3 `#[ignore]` ao vivo: Ollama, Tor) + 32 do núcleo puro do Cofre via `tests/rust/puro.sh` | `grep`; `cargo test` |
| Testes JS | **106** testes em 26 arquivos (`node --test tests/js`) | `node --test` |
| Autoteste no app real | **87 passos, 87 ok** (`tools/selftest.sh`, HOME temporário, clica na interface) | log de 2026-12-02 |
| `.unwrap()` fora de testes | **0** | script em Python sobre `src-tauri/src` |
| `.expect()` fora de testes | **9**, todos em constantes: 6 regex fixas, 2 endereços fixos do Tor, 1 no `run()` do Tauri | idem |
| RSS do processo principal | **84 MB** nesta rodada (já foi 151 e 215 MB em rodadas anteriores) — **sem** os processos do WebKit | `system_stats` no autoteste |
| Memória total (com WebKit) | **não medido** | — |
| Tempo de boot / CPU em repouso | **não medido** (`docs/PERF.md` exigido pelo CLAUDE.md ainda não existe) | — |
| Binário de release | **14,6 MB** (macOS arm64, features padrão) | `cargo build --release --features custom-protocol` |

---

## 1. Inventário funcional

Maturidade: **A** = verificado no app real pelo autoteste (clicando/chamando o Rust de verdade) · **B** = testes
automatizados + prévia, sem passo de ponta a ponta no app · **C** = compila e abre, mas depende de conta/serviço externo
que nunca foi exercitado de verdade · **D** = previsto, não existe.

### Casca (shell)
| Peça | Onde | Maturidade | Observação |
|---|---|---|---|
| Gerenciador de janelas (magnetismo, minimizar, overlays) | `js/windows/wm.js` | A | magnetismo testado por arraste |
| Dock (fixar, reordenar, arrastar, visual, sem separadores) | `js/dock/` | A | |
| Barra superior + calendário + bandeja (bateria, Wi‑Fi, Bluetooth, volume) | `js/desktop/menubar.js`, `bandeja.rs` | B | leitura real testada no Mac; mudar volume/Wi‑Fi pela barra não tem passo no autoteste |
| Busca universal ⌘K | `js/desktop/spotlight.js` | B | |
| Tela de bloqueio com senha (Argon2id, espera crescente) e várias contas (#113) | `js/desktop/lock.js`, `conta.rs`, `contas.rs` | A | |
| Merlim (catálogo por categoria, Utilidades) | `js/workspace/merlim*.js`, `utils.rs` | A | |
| Ajustes | `js/settings/settings.js`, `settings.rs` | A | |

### Apps (registro em `js/windows/registry.js`, 29 entradas)
| App | Função | Maturidade |
|---|---|---|
| Avalon | navegador com abas nativas, hibernação, bloqueio de rastreadores, downloads, permissões por site | A |
| Segurança (Escudo Tor) | Tor via SOCKS + verificação `IsTor` | C (teste ao vivo `#[ignore]`; precisa do binário `tor`) |
| Nova | IA local (Ollama/compatível OpenAI) com agente que age nos apps | A com Ollama · **instável**: o passo do agente com modelo 7B falhou 1 vez em 3 |
| Acervo · Lixeira · Nuvem | arquivos confinados por `files::scoped`, lixeira própria, pastas de nuvem | A |
| Notas | vault Markdown com links e etiquetas | A |
| Leitor · Livreiro | PDF/HTML/imagens; biblioteca EPUB/PDF com leitor paginado | Leitor A · Livreiro A (abre) / B (estante nova) |
| Escritório · Editor de Texto | .docx/.xlsx de verdade (docx-rs, calamine, rust_xlsxwriter); texto/código | A |
| Estúdio · Typo · Mosaico | vetor/foto; gerenciador de fontes; painel de inspirações | A |
| Código · Repositórios | editor Monaco; git do sistema com hooks desligados | A (sem rede) · publicar/clonar privado: C |
| Fluxo | quadros de tarefas (modelos, fundos, checklists, desfazer, atalhos) | A |
| Agenda · Controle · Operador · Hub | agenda com .ics; finanças pessoais; ERP leve (folha 2026); CRM | Agenda/Controle/Operador A · Hub B (10 testes Rust + 7 do Marketing; o Marketing tem passo no autoteste) |
| Courier | e-mail IMAP/SMTP, pastas, rascunhos, anexos | C (testado contra servidor IMAP falso; nunca com conta real) |
| Morse · Tavola | contatos + Nostr NIP‑17 + WhatsApp/Telegram web; chamadas WebRTC P2P | B/C (depende de relays e da rede) |
| Cofre | gerenciador de senhas (Argon2id + Secret Key + AES‑256‑GCM) e segredos internos | A |
| Taliesin | player de áudio/vídeo do WebKit | A para áudio · vídeo, legendas na tela e captura: B |
| Torrents | librqbit | C (sem passo no autoteste) |
| Transmitir, Caderno, Kamelot, Guia, Pulso | — | D (APP-CATALOG) |

### Ferramentas (`tools/`)
`check-invokes.mjs` (confere 910 chamadas `invoke()` do JS contra os 394 comandos Rust), `contrast.mjs` (contraste AA
dos tokens), `selftest.sh` (autoteste de ponta a ponta). Não são plugins: são verificações de desenvolvimento.

---

## 2. Auditoria de leveza

### 2.1 Pontos fortes (já no código)
- **Sem Electron, sem bundler, sem framework**: WebView do sistema + JS puro em módulos ES. Nada de React/Vue em runtime.
- **Lazy loading real**: cada app é `import()` no primeiro uso (`registry.js`); o boot carrega só `app.js` + casca (wm, Dock, barra, ⌘K, ⌃⇧L).
- **Abas hibernam**: `browser::spawn_hibernator` checa a cada 15 s e fecha o WebView de abas paradas há `hibernate_secs` (padrão 180 s), poupando aba ativa e aba com mídia. Janela da Avalon fechada = nenhuma aba com WebView.
- **Rust pesado só sob demanda**: Tor, torrent, Nostr, IMAP e IA só sobem no primeiro uso; `nostr`, `torrent` e `mail` são features Cargo (dá para compilar sem eles).
- **Release enxuto**: `opt-level = "z"`, LTO, `codegen-units = 1`, `strip`, `panic = "abort"`.
- **SQLite embutido** (`rusqlite` bundled) com uma conexão guardada em `AppState`, sem ORM.

### 2.2 Timers em segundo plano (CPU acordando sem necessidade)
| Timer | Intervalo | Custo | Quando roda |
|---|---|---|---|
| `menubar.js` → `get_stats` | 6 s | 1 IPC | sempre |
| `menubar.js` → `tray_status` | 20 s | **4 processos** (`pmset`, `networksetup`×2, `ipconfig`, `system_profiler`, `osascript`) | sempre que a janela está visível |
| `agenda.rs::start_alerts` | 30 s | 1 consulta SQLite | sempre (Rust) |
| `browser::spawn_hibernator` | 15 s | varre abas | sempre (Rust) |
| `lock.js` | (relógio da tela de bloqueio) | — | só bloqueado |
| Merlim 5 s, Segurança 5 s, Torrents 2 s, Avalon/Início 3 s e 8 s, Morse/Tavola 20 s | — | IPC | só com o app aberto |

O mais caro é a bandeja: **~4–6 processos a cada 20 s** só para pintar ícones. Ver ação 2.

### 2.3 CSS e assets no boot
`index.html` carrega **156 KB de CSS** antes do primeiro clique, incluindo folhas de apps que talvez nem abram:
`components.css` (100 KB, com estilos de quase todos os apps), `bainha.css` (13,6 KB), `taliesin.css` (11 KB), `studio.css`.
O Hub já faz o certo (injeta a própria folha no `mount`). Ver ação 3.

### 2.4 IPC
394 comandos, todos `Result<_, String>` com argumentos camelCase. Pontos de atenção:
- Captura de quadro do Taliesin manda o PNG como **array JSON de números** (`[...new Uint8Array]`): um quadro 1080p vira ~10 MB de JSON. Usar `tauri::ipc::Response`/corpo binário.
- `fluxo_board_get`, `lv_list`, `hub_all` devolvem a entidade inteira a cada mudança (simples e correto; vira gargalo só com milhares de itens — **não medido**).

### 2.5 Dependências pesadas
`librqbit` (torrent), `nostr-sdk`, `async-imap`/`lettre`/`mail-parser`, `docx-rs`, `calamine`, `rust_xlsxwriter`, `lopdf`,
`image`, `reqwest` (rustls + socks). Três famílias já são features opcionais; as demais entram sempre. 750 crates no lock.
Monaco (editor do app Código) ocupa **11 MB** em `src/vendor/monaco` e vai embutido no binário.

### 2.6 Tamanho do binário
Release (`cargo build --release --features custom-protocol`, macOS arm64, features padrão, 5 min 31 s): **14,6 MB**
(14 608 272 bytes) — já com toda a interface embutida (o Tauri comprime os assets; os 11 MB do Monaco entram comprimidos).
Não medido: o `.app` empacotado (`cargo tauri build`) nem o build `--no-default-features`.

### 2.7 O que não foi medido (e precisa ser)
Memória total com os processos do WebKit (`WebContent`, `Networking`, `GPU`), tempo de boot até a Dock, CPU em repouso
com e sem a bandeja, RAM por app aberto. O autoteste mede só o RSS do processo Rust.

---

## 3. Segurança e arquitetura

**Bom:**
- **Capabilities**: só o WebView `ui` da janela `main` tem permissões (`core:default`, arrastar/focar janela, eventos,
  `opener:default`, `dialog:default`). **Abas web não têm capability** — o autoteste confirma que uma página remota recebe
  `bainha_status not allowed`.
- **CSP**: `script-src 'self'`, `connect-src` só `self`/IPC, sem CDN. Mídia, imagens e frames só de `self`, `blob:` e `asset:`.
- **Disco**: todo caminho vindo da UI passa por `files::scoped` (home do usuário, sem symlink escapando, sem `.ssh`,
  `.gnupg`, `Keychains` nem as pastas de dados do Excalibur e do Cofre).
- **Segredos** só no Cofre (Argon2id 64 MiB + Secret Key + AES‑256‑GCM, arquivo 0600, `Zeroizing`).
- **Erros**: zero `unwrap()` fora de testes; os 9 `expect()` são em valores fixos.
- **HTML externo**: e-mail em `iframe sandbox` com CSP própria; legendas viram WebVTT sem HTML; Markdown escapado.

**A melhorar:**
1. **Escopo do protocolo asset = `$HOME/**`** (com lista de negação). Qualquer código no `ui` consegue *ler* qualquer arquivo
   da pasta pessoal por URL `asset:` (a CSP impede mandar para fora, mas a superfície é grande). Melhor: escopo vazio e
   liberar arquivo a arquivo em runtime (`asset_protocol_scope().allow_file`) quando o usuário abre algo.
2. `opener:default` e `dialog:default` são amplos; dá para restringir a `opener:allow-open-url` (http/https/mailto) e às
   caixas de abrir/salvar que de fato são usadas.
3. `style-src 'unsafe-inline'` (estilos inline são usados por toda a interface; remover exige refatoração grande).
4. `tauri` com feature `unstable` (WebViews filhos das abas): API pode mudar em minor; a versão está travada no `Cargo.lock`.
5. Sem assinatura/notarização do app no macOS.

**Cobertura de testes:** boa no núcleo (Cofre, Fluxo, Hub, Operador, Courier/sanitização, arquivos, bandeja, Taliesin).
Sem teste unitário: `browser.rs`, `chat.rs`, `tor.rs` (só o teste ao vivo ignorado), `scripts.rs`, `system.rs`, `state.rs`
— os dois primeiros são cobertos pelo autoteste, os outros não. Não há teste de carga nem de memória.

---

## 4. Top 5 ações imediatas (antes de novos apps)

1. **Medir de verdade e criar `docs/PERF.md`.** Script em `tools/` que abre o app num HOME temporário, espera a Dock e
   registra: RSS de **todos** os processos (Excalibur + WebKit), tempo de boot, CPU média em 60 s parado, e RAM com 1, 5 e
   10 apps abertos. Sem isso, a leveza é promessa. (O CLAUDE.md já exige `PERF.md`; ele não existe.)
2. **Bandeja sem processos a cada 20 s.** Ler bateria/rede por eventos ou APIs (IOKit/`SCDynamicStore`/`CoreWLAN` via Rust)
   ou, no mínimo, intervalo de 60 s, pausar com a janela sem foco e tirar o `system_profiler` (o mais caro) do ciclo.
   Juntar `get_stats` e `tray_status` num só `tick`.
3. **CSS por app.** Deixar no boot só `tokens`, `desktop`, `windows`, `dock` e o comum de `components`; cada app injeta a
   própria folha no `mount` (como o Hub). Meta: < 40 KB de CSS no boot. **Revista na decisão #206:** com a camada de
   componentes do padrão visual (#154) no boot, o mínimo medido é 47,3 KB; a trava passou a 48 KB.
4. **Escopo do asset protocol mínimo** (segurança §3.1) e capabilities `opener`/`dialog` específicas.
5. **CI no GitHub** (não existe `.github/`): clippy, `cargo test`, `node --test`, `check-invokes` e o build `--no-default-features`
   a cada push, medindo o tamanho do binário (hoje 14,6 MB) para nenhuma mudança inflar a suíte sem ninguém ver.
