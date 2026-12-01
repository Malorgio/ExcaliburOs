# Excalibur WorkOS — instruções para o Claude Code

Você vai concluir o **Excalibur WorkOS**: um desktop de produtividade, navegação, comunicação e privacidade em **Tauri v2 + Rust + HTML/CSS/JS Vanilla** (sem React/Vue/Electron). Gratuito, sem telemetria, sem anúncios, 100% local por padrão. Alvo primário: **macOS**; estruturar para Windows, Linux e Android depois.

Leia este arquivo inteiro e depois `docs/README.md`. Não comece a codar antes de ler `docs/STATUS.md` e `docs/ROADMAP.md`.

## 1. Fontes de verdade (em ordem de precedência)

1. **`docs/design/Excalibur-WorkOS-Design-System-Unificado.html`** — o mais recente. Define aparência, nomes finais dos apps, comportamento de janelas, Dock, menus, tela de bloqueio, temas. Ele manda sobre qualquer cor/nome/layout dos outros documentos.
2. **`docs/specs/prompt-definitivo-excalibur-os.txt`** — requisitos funcionais, segurança, desempenho, etapas.
3. **`docs/specs/NEW-FEATURES.md`** — Mosaico (inspirações), Fonte (Google Fonts), Repositórios (Git + GitHub), pedidos depois do prompt definitivo.
4. `docs/specs/SUPERSEDED-*` e `docs/design/SUPERSEDED-*` — **só histórico**. Não implemente a dock lateral nem a paleta `#10b981` por causa deles.
5. O código existente em `src/` e `src-tauri/` — ponto de partida, **escrito sem nunca ter sido compilado** (ver `docs/STATUS.md`). Reaproveite, mas não confie cegamente.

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
- Todo caminho de arquivo vindo da UI passa por `files::scoped()` (home do usuário, sem symlink escapando, sem `.ssh`, `.gnupg`, nem os diretórios de dados do Excalibur e do Cofre (`<dados>/Bainha`)). Novos comandos que tocam o disco **devem** usar isso.
- Capabilities do Tauri com menor privilégio: só o WebView `ui` tem permissões. Abas web e qualquer conteúdo remoto **nunca** recebem capability.
- Conteúdo HTML externo (e-mail, páginas salvas) renderiza em `<iframe sandbox>` sem scripts ou com sanitização; imagens remotas bloqueadas por padrão.
- Operações destrutivas pedem confirmação (`confirmBox`) e passam pela Lixeira do Excalibur quando for arquivo.
- Não afirme proteção que não existe: Tor só aparece "ativo/protegido" depois de `tor_verify` confirmar `IsTor: true`; E2E só é anunciado onde está efetivamente ativo (hoje: NIP‑17 via nostr-sdk, não auditado).

**Desempenho (meta: 16 GB de RAM)**
- Lazy loading absoluto: cada app é um módulo ES carregado no primeiro uso; módulos Rust pesados (Tor, torrent, Nostr, IMAP, IA, Git) só instanciam no primeiro clique. Boot = menubar + dock + Avalon.
- Hibernação de abas (padrão 180 s, configurável), nunca de aba tocando mídia.
- **Não invente números de desempenho.** Meça (RSS, tempo de boot, CPU em repouso) e registre em `docs/PERF.md`.

**Código**
- Frontend: Vanilla JS modular, ES modules, sem build step. DOM por `el()` de `src/js/util.js`; **nunca** interpole texto externo em `innerHTML` (exceção: SVG estático do registro e saída do `renderMarkdown`, que escapa antes).
- Rust: erros como `Result<_, String>` nos comandos; sem `unwrap()` fora de testes e constantes; comandos com argumentos **camelCase no JS** (`fromId`, `toDir`, `maxBytes`).
- Cada módulo novo vem com testes (`cargo test` para Rust; para JS, funções puras testáveis com `node --test`). Adblock, notes, bainha, files, mail (sanitize) já têm testes embrionários.
- Textos de interface em **português do Brasil**; acessibilidade: `aria-label`, foco visível, `prefers-reduced-motion`, contraste AA nos dois temas.
- Commits pequenos, uma funcionalidade por commit. Não faça refactor amplo sem pedir.

## 4. Como trabalhar

1. **Fase 0 primeiro** (`docs/ROADMAP.md`): fazer o projeto **compilar e abrir** no macOS. O código foi escrito sem acesso ao crates.io. Execute `cargo check`, corrija API drift (nostr-sdk, librqbit, async-imap, tauri), gere os ícones, rode `cargo tauri dev` e verifique que a janela abre.
2. Só então siga as fases na ordem. Marque `[x]` no roadmap ao concluir, com a evidência (comando, teste, captura).
3. Ao terminar cada fase: `cargo check`, `cargo clippy -- -D warnings`, `cargo test`, `node --test`, e um teste manual descrito no roadmap.
4. Registre limitações honestamente em `docs/STATUS.md`. "Concluído" significa funcionando de ponta a ponta, não desenhado.
5. Se uma decisão for ambígua e cara de desfazer, pergunte ao usuário (Felipe). Se for reversível, decida, anote em `docs/DECISIONS.md` e continue.

## 5. Comandos úteis

```bash
cd src-tauri
cargo check && cargo clippy -- -D warnings && cargo test
cargo tauri dev        # precisa do tauri-cli v2: cargo install tauri-cli --version "^2"
cargo tauri build
# JS: sem build. Validar sintaxe de um módulo:
node --input-type=module --check < src/js/app.js
node --test tests/js                 # testes de funções JS puras
node tools/check-invokes.mjs         # invoke() do JS x assinaturas dos comandos Rust
node tools/contrast.mjs              # contraste AA dos tokens de tema
tools/selftest.sh                    # autoteste no app real, HOME temporário (precisa do Ollama)
```

Pré-requisitos no Mac: Xcode Command Line Tools, Rust estável ≥ 1.77, `brew install tor` (opcional, Escudo Tor), Ollama (opcional, IA local).

## 6. Definição de pronto (por app)

Um app está pronto quando: abre via Dock/Merlim/⌘K; cria janela redimensionável com magnetismo; funciona sem rede quando aplicável; persiste dados em formato aberto; trata erro com mensagem útil; tem estado vazio; respeita tema claro/escuro/automático e a cor de destaque; passa nos testes; e a seção do app em `docs/APP-CATALOG.md` está marcada como `real`.
