# Excalibur OS — instruções para o Claude Code

Você vai concluir o **Excalibur OS**, um Ecossistema de Trabalho Leve: um desktop de produtividade, navegação, comunicação e privacidade em **Tauri v2 + Rust + HTML/CSS/JS Vanilla** (sem React/Vue/Electron). Gratuito, sem telemetria, sem anúncios, 100% local por padrão. Alvo primário: **macOS**; estruturar para Windows, Linux e Android depois.

Leia este arquivo inteiro e depois `docs/README.md`. Não comece a codar antes de ler `docs/STATUS.md`, `docs/ROADMAP.md` (próximas versões), `docs/AUDIT.md` (débitos e números medidos) e `docs/ARCHITECTURE.md` (camadas e como adicionar um app).

## 1. Fontes de verdade (em ordem de precedência)

1. **Padrão visual de dez/2026 (`docs/design/AUDITORIA-UI-2026-12.md`, decisões #154, #155 e #157)** — manda em **cores, raios, tipografia, espaçamento e componentes** (superfícies claras, accent verde-azulado `#30BEBF` no claro com tinta escura / `#38B09D` no escuro, só em CTA, indicador ativo, toggle e foco; accent como texto sempre por `--ac-text` e fundo com texto por `--ac-fill`/`--ac-fill-ink` (#158); botões em quadrado arredondado; borda de 1 px no lugar de sombra). Tokens em `src/styles/tokens.css` e `src/styles/refinamentos.css`.
   **`docs/design/Excalibur-OS-Design-System-Unificado.html`** — continua mandando em nomes finais dos apps, layout, comportamento de janelas, Dock, menus e tela de bloqueio. As cores e raios dele foram substituídos pela linha acima (o arquivo não é editado).
2. **`docs/specs/prompt-definitivo-excalibur-os.txt`** — requisitos funcionais, segurança, desempenho, etapas.
3. **`docs/specs/NEW-FEATURES.md`** — Mosaico (inspirações), Fonte (Google Fonts), Repositórios (Git + GitHub), pedidos depois do prompt definitivo.
4. `docs/specs/SUPERSEDED-*` e `docs/design/SUPERSEDED-*` — **só histórico**. Não implemente a dock lateral nem a paleta `#10b981` por causa deles.
5. O código existente em `src/` e `src-tauri/` — compila, tem 323 testes Rust (295 + 28 do núcleo do Cofre), 380 testes JS e 146 passos de autoteste no app real (2026-12-12). O que ainda não foi verificado está listado em `docs/STATUS.md` e `docs/AUDIT.md`: não afirme mais do que isso.

## 2. O HTML do design system é um protótipo, não uma especificação de código

Ele é um arquivo único, com ~24 blocos `<script>` e ~24 `<style>` acumulados em camadas de patch (`excalibur-functional-final-patch`, `merlim-system-lockscreen-fix-js`, `...-repair`). Muita coisa é **simulada** (Wi‑Fi, Bluetooth, CPU/RAM, Dropbox, Git, e-mail, "Conectar conta", atualização de software, bloqueio de tela que aceita qualquer senha). Regras:

- Copie dele: tokens, geometria, hierarquia visual, textos de interface em pt-BR, estados vazios, comportamento de janelas/Dock/menus, atalhos.
- **Não copie** a arquitetura (`innerHTML` com template strings em um arquivo só, patches sobrepostos, `window.APPS` mutável, nomes duplicados).
- Onde o protótipo simula, o produto deve ser **real ou removido/rotulado**. Nunca entregue uma ação que finge concluir algo (regra explícita do prompt definitivo, §19.8).
- Há **conflitos de nome** entre as camadas de patch. A resolução proposta está em `docs/APP-CATALOG.md`. Se discordar, decida, registre em `docs/DECISIONS.md` e siga em frente.

## 3. Regras inegociáveis

**Privacidade e segurança**
- Zero telemetria, zero analytics, zero chamadas de rede não pedidas pelo usuário. Nenhuma fonte, imagem ou script de CDN em runtime (o protótipo carrega `fonts.googleapis.com`; o produto baixa uma vez, guarda local e serve local).
- Segredos (chaves Nostr, senhas de e-mail, token Dropbox/GitHub, chave de API de IA) **somente no Cofre** (código em `src-tauri/src/bainha/`, Argon2id + Secret Key + AES-256-GCM; segredos internos via `bainha::comandos::segredo`/`definir_segredo`). Nunca em `localStorage`, JSON de config ou logs.
- Frontend nunca recebe senha em texto, exceto no momento de editar/gerar. A Nova nunca lê o Cofre, e só recebe contexto que o usuário adicionou explicitamente.
- Todo caminho de arquivo vindo da UI passa por `files::scoped()` (home do usuário, sem symlink escapando, sem `.ssh`, `.gnupg`, nem os diretórios de dados do Excalibur e do Cofre (`<dados>/Bainha`)). Novos comandos que tocam o disco **devem** usar isso. Para gravar, mover ou apagar, use `files::scoped_gravar()`: o usuário pode ter compartilhado a pasta só para leitura (#238).
- Capabilities do Tauri com menor privilégio: só o WebView `ui` tem permissões. Abas web e qualquer conteúdo remoto **nunca** recebem capability.
- Conteúdo HTML externo (e-mail, páginas salvas) renderiza em `<iframe sandbox>` sem scripts ou com sanitização; imagens remotas bloqueadas por padrão.
- Operações destrutivas pedem confirmação (`confirmBox`) e passam pela Lixeira do Excalibur quando for arquivo.
- Não afirme proteção que não existe: Tor só aparece "ativo/protegido" depois de `tor_verify` confirmar `IsTor: true`; E2E só é anunciado onde está efetivamente ativo (hoje: NIP‑17 via nostr-sdk, não auditado).

**Leveza em Primeiro Lugar (regra de desempenho; vale para todo código novo)**
- O alvo é rodar bem em máquina modesta (4–8 GB de RAM). Antes de adicionar algo, pergunte: isso roda quando o usuário não está usando?
- **Lazy loading absoluto**: cada app é um módulo ES carregado por `import()` no primeiro uso; o CSS do app é injetado no `mount` (não no `index.html`); módulos Rust pesados (Tor, torrent, Nostr, IMAP, IA, Git) só instanciam no primeiro comando. Boot = barra + Dock + Avalon.
- **Nada de timer sem dono**: todo `setInterval` pertence a um app e é limpo no `unmount`; consulta periódica só com a janela visível; nunca disparar processo do sistema (`Command::new`) em laço de menos de 60 s.
- **Sem dependência nova sem motivo medido**: prefira `std`, um crate já presente ou a ferramenta do sistema; dependência grande vai atrás de feature Cargo. Nada de framework JS, bundler ou CDN.
- **IPC enxuto**: devolva só o que a tela mostra; dados binários grandes por corpo binário, não por array JSON.
- Hibernação de abas (padrão 180 s, configurável), nunca de aba tocando mídia.
- **Não invente números.** Meça (RSS de todos os processos, inclusive WebKit; tempo de boot; CPU em repouso) e registre em `docs/PERF.md` com o comando usado. Toda mudança que afete memória ou CPU atualiza o número.

**Código**
- Frontend: Vanilla JS modular, ES modules, sem build step. DOM por `el()` de `src/js/util.js`; **nunca** interpole texto externo em `innerHTML` (exceção: SVG estático do registro e saída do `renderMarkdown`, que escapa antes).
- Rust: erros como `Result<_, String>` nos comandos; sem `unwrap()` fora de testes e constantes; comandos com argumentos **camelCase no JS** (`fromId`, `toDir`, `maxBytes`).
- Cada módulo novo vem com testes (`cargo test` para Rust; para JS, funções puras testáveis com `node --test`). Adblock, notes, bainha, files, mail (sanitize) já têm testes embrionários.
- Textos de interface em **português do Brasil**; acessibilidade: `aria-label`, foco visível, `prefers-reduced-motion`, contraste AA nos dois temas.
- Commits pequenos, uma funcionalidade por commit. Não faça refactor amplo sem pedir.

## 4. Como trabalhar

1. **Siga as versões de `docs/ROADMAP.md` em ordem** (a 0.1 é o estado atual). Marque `[x]` só com evidência (comando, teste, autoteste ou medição).
2. Antes de criar um app novo, resolva os débitos do topo de `docs/AUDIT.md` ou justifique em `docs/DECISIONS.md`.
3. Para adicionar um app, siga o passo a passo de `docs/ARCHITECTURE.md` (núcleo puro + teste, módulo com `mount`/`unmount`, CSS próprio, comandos Rust com `files::scoped`, registro, categoria do Merlim, passo no autoteste).
4. Ao terminar qualquer entrega: a bateria completa da seção 5 sem falha. Se mudou só JS/CSS, o `build.rs` recompila sozinho para o autoteste.
5. Registre limitações honestamente em `docs/STATUS.md`. "Concluído" significa funcionando de ponta a ponta, não desenhado.
6. Se uma decisão for ambígua e cara de desfazer, pergunte ao usuário (Felipe). Se for reversível, decida, anote em `docs/DECISIONS.md` (numerada) e continue.
7. Código de terceiros: só ideias de projetos GPL; MIT/Apache podem ser reaproveitados com crédito. Registre a origem na decisão.

## 5. Comandos úteis

```bash
cd src-tauri
cargo check && cargo clippy --all-targets -- -D warnings && cargo test   # --all-targets: igual ao CI, inclui os testes
cargo clippy --no-default-features -- -D warnings      # build leve (sem torrent, Nostr, e-mail)
cargo clippy --features selftest -- -D warnings
cargo tauri dev        # precisa do tauri-cli v2: cargo install tauri-cli --version "^2"
cargo tauri build      # release: opt-level z, LTO, strip
cd ..
tools/empacotar.sh                   # .app + .dmg com o motor do Escritório, assinado/notarizado se houver credenciais (#142, #143)
tests/rust/puro.sh                   # núcleo do Cofre só com std (sem crates)
node --test tests/js/*.test.mjs      # testes de funções JS puras
node tools/check-invokes.mjs         # invoke() do JS x assinaturas dos comandos Rust
node tools/contrast.mjs              # contraste AA dos tokens de tema
node tools/check-tokens.mjs          # trava de tokens: nenhum CSS piora em cor/sombra/fonte/tempo fora da escala (#186; sem node: tools/check-tokens.ps1)
node tools/check-append-null.mjs     # nenhum append nativo recebendo null (escreveria "null" na tela)
tools/selftest.sh                    # autoteste no app real, HOME temporário (Ollama para os passos da Nova)
EXC_SELFTEST_SO="OpenType" tools/selftest.sh  # só as etapas cujo nome contém o trecho (iterar rápido; a rodada completa é a que vale)
tools/fluxo-duas-instancias.sh       # quadro do Fluxo compartilhado entre duas instâncias do app, HOMEs separados (decisão #233)
tools/elo-android.sh [--testar|--instalar]  # app do Elo para Android (JDK 17 + Android SDK; decisão #212)
tools/elo-android-teste.sh           # o app no emulador (ou celular por cabo) contra o Excalibur do autoteste
node tools/studio-inventario.mjs     # regenera docs/studio/inventario-*.md (o que cada menu do Estúdio já faz)
# Autoteste: ele lê a interface (src/) do disco enquanto roda — não edite src/ durante uma rodada (o resultado mistura
# versões). Coberta por outra janela ela continua valendo: a compilação de teste desliga a detecção de
# janela coberta do WebKit (decisão #221). Não minimize a janela do teste.
node --input-type=module --check < src/js/app.js   # sintaxe de um módulo
```

Não há `package.json` nem `npm install`: o frontend é servido como está. Node serve só para testes e ferramentas.
Pré-requisitos no Mac: Xcode Command Line Tools, Rust estável ≥ 1.77, `brew install tor` (opcional, Escudo Tor), Ollama (opcional, IA local).

## 6. Definição de pronto (por app)

Um app está pronto quando: abre via Dock/Merlim/⌘K e tem passo no autoteste; cria janela redimensionável com magnetismo; funciona sem rede quando aplicável; persiste dados em formato aberto; trata erro com mensagem útil; tem estado vazio; respeita tema claro/escuro/automático e a cor de destaque; passa nos testes; e a seção do app em `docs/APP-CATALOG.md` está marcada como `real`.
