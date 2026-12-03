<p align="center">
  <img src="src/assets/excalibur-os.svg" width="112" alt="Ícone do Excalibur OS">
</p>

<h1 align="center">ExcaliburOs</h1>
<p align="center"><b>Low Hardware Work Suite</b> — produtividade, navegação, comunicação e privacidade num só app leve, local e sem telemetria.</p>

<p align="center">
  <img alt="Testes" src="https://img.shields.io/badge/testes-164%20Rust%20·%20106%20JS%20·%2087%20e2e-2ea44f">
  <img alt="Tauri" src="https://img.shields.io/badge/Tauri-v2-24c8db?logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-1.77%2B-b7410e?logo=rust&logoColor=white">
  <img alt="Frontend" src="https://img.shields.io/badge/frontend-JS%20puro%2C%20sem%20bundler-f0db4f">
  <img alt="Plataforma" src="https://img.shields.io/badge/plataforma-macOS-lightgrey?logo=apple">
  <img alt="Licença" src="https://img.shields.io/badge/licen%C3%A7a-a%20definir-lightgrey">
</p>

---

## O problema e a solução

Suítes de trabalho modernas são feitas de apps Electron e páginas web: cada uma traz o próprio Chromium, centenas de MB de
RAM e processos acordando o tempo todo. Em máquina modesta, abrir e-mail, chat, editor e navegador ao mesmo tempo já trava.

O ExcaliburOs junta **29 apps num único app Tauri v2**:

- **Um WebView do sistema** desenha a área de trabalho inteira (barra, Dock, janelas). As "janelas" são elementos HTML, não processos.
- **Cada app só carrega quando você abre** (`import()`); Tor, torrent, Nostr, e-mail e IA só sobem no primeiro uso.
- **Abas do navegador hibernam** sozinhas e liberam a memória.
- **Rust** cuida de disco, rede, segredos e sistema; **JS puro** na interface, sem React, sem bundler, sem CDN.
- **Tudo local por padrão**: SQLite e arquivos abertos (Markdown, .docx, .xlsx, .ics, CSV). Rede só quando você pede.

## Apps

🟢 Pronto (verificado no app real pelo autoteste) · 🟡 Em desenvolvimento (funciona, mas falta verificação de ponta a ponta ou conta real) · ⚪ Planejado

| App | Função | Status |
|---|---|---|
| **Avalon** | Navegador com abas nativas, hibernação, bloqueio de rastreadores, downloads e permissões por site | 🟢 |
| **Merlim** | Catálogo de apps por categoria + Utilidades (área de transferência, trechos, monitor, OCR, desinstalador) | 🟢 |
| **Nova** | IA local (Ollama ou compatível OpenAI) com agente que age nos apps, sempre pedindo confirmação no que é sensível | 🟢 com Ollama |
| **Acervo** · **Lixeira** · **Nuvem** | Arquivos confinados à pasta pessoal, lixeira própria, pastas de nuvem | 🟢 |
| **Notas** | Notas em Markdown com links e etiquetas | 🟢 |
| **Escritório** · **Editor de Texto** | Documentos .docx e planilhas .xlsx de verdade; texto e código | 🟢 |
| **Leitor** · **Livreiro** | PDF, HTML e imagens; biblioteca EPUB/PDF no estilo Kindle com leitor paginado | 🟢 / 🟡 |
| **Fluxo** | Quadros estilo Trello: modelos, fundos, etiquetas, checklists, desfazer, atalhos | 🟢 |
| **Agenda** · **Controle** · **Operador** | Agenda com .ics e lembretes; finanças pessoais; ERP leve com folha de pagamento 2026 | 🟢 |
| **Hub** | CRM: contas, contatos, leads, funil de oportunidades | 🟡 |
| **Estúdio** · **Fonte** · **Mosaico** | Vetor e foto; gerenciador de fontes; painel de inspirações | 🟢 |
| **Código** · **Repositórios** | Editor Monaco; git do sistema (GitHub, GitLab, Bitbucket, Codeberg) | 🟢 local · 🟡 publicar |
| **Elo** | O celular no computador: notificações, mensagens com resposta rápida, chamadas e área de transferência, pela rede local (pareamento por QR) | 🟡 falta o app do celular |
| **Gambito** | Xadrez: contra o Stockfish (níveis 1–20, relógio), análise com 3 linhas, problema do dia e jogo online pelo Lichess, PGN | 🟢 regras/PGN · 🟡 Lichess online |
| **Taliesin** | Player de áudio e vídeo: continuar de onde parou, legendas, velocidade, fila, modo música | 🟢 áudio · 🟡 vídeo |
| **Cofre** | Gerenciador de senhas (Argon2id + Secret Key + AES‑256‑GCM, TOTP, Sentinela) e cofre dos segredos dos outros apps | 🟢 |
| **Courier** | E-mail IMAP/SMTP com pastas, rascunhos e anexos | 🟡 (sem teste com conta real) |
| **Morse** · **Tavola** | Contatos, mensagens cifradas Nostr, WhatsApp/Telegram web; chamadas WebRTC ponto a ponto | 🟡 |
| **Segurança** | Escudo Tor (só diz "protegido" depois de confirmar `IsTor`), dados de navegação | 🟡 (precisa do `tor`) |
| **Torrents** | Cliente BitTorrent | 🟡 |
| **Ajustes** · **Conta** | Tema, Dock, conta e PIN da tela de bloqueio | 🟢 |
| Transmitir (SFTP), Caderno, Guia | — | ⚪ |

Casca: barra superior com calendário e bandeja real (bateria, Wi‑Fi, Bluetooth, volume), Dock, busca ⌘K, tela de bloqueio, magnetismo de janelas.

## Hardware: medido e metas

| Medida | Medido hoje | Meta | Status |
|---|---|---|---|
| RAM do processo principal (Rust) ocioso | **111 MB** (release; `tools/perf.sh`) | < 80 MB | 🟡 |
| RAM total com processos do WebKit (Dock + Avalon) | **209 MB** (mediana de 3) | < 300 MB | 🟢 |
| Tempo até a Dock aparecer | **543 ms** | < 1,5 s | 🟢 |
| CPU em repouso | **0,95 %** (mediana de 3; era 1,9 %) | < 1 % | 🟢 |
| CSS carregado no boot | **156 KB** | < 40 KB | 🟡 |
| Binário de release (macOS arm64, interface embutida) | **14,2 MB** | < 40 MB | 🟢 |
| `.unwrap()` fora de testes | **0** | 0 | 🟢 |

Números de [`docs/PERF.md`](docs/PERF.md), medidos com `tools/perf.sh` no binário de release.

## Quickstart

Pré-requisitos (macOS): Xcode Command Line Tools, Rust ≥ 1.77 e o Tauri CLI v2. Opcionais: `tor` (Escudo Tor) e Ollama (IA local).

```bash
xcode-select --install
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
cargo install tauri-cli --version "^2"
```

```bash
git clone https://github.com/Malorgio/ExcaliburOs.git
cd ExcaliburOs/src-tauri
cargo tauri dev          # modo desenvolvimento
cargo tauri build        # app de release (opt-level z, LTO, strip)
```

Não há `npm install`: a interface é JS puro servida como está.

Build leve, sem torrent, Nostr e e-mail:

```bash
cargo tauri build -- --no-default-features
```

Testes:

```bash
cargo clippy -- -D warnings && cargo test     # em src-tauri/
tests/rust/puro.sh                            # núcleo do Cofre só com std
node --test tests/js                          # funções puras do frontend
node tools/check-invokes.mjs                  # chamadas do JS × comandos Rust
tools/selftest.sh                             # autoteste de ponta a ponta no app real (HOME temporário)
```

## Documentação

- [docs/ROADMAP.md](docs/ROADMAP.md) — os 4 marcos (estabilização → suíte 1.0 → offline-first extremo → extensões)
- [docs/AUDIT.md](docs/AUDIT.md) — auditoria técnica: inventário, consumo, segurança e as 5 ações imediatas
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — como funciona por dentro e como adicionar um app
- [docs/DECISIONS.md](docs/DECISIONS.md) — decisões numeradas · [docs/STATUS.md](docs/STATUS.md) — estado real e limitações
- [CLAUDE.md](CLAUDE.md) — regras para quem desenvolve (inclusive com IA)

## Privacidade

Zero telemetria, zero anúncios, zero chamadas de rede que você não pediu. Segredos só no Cofre. Páginas web nas abas não têm
acesso a nenhum comando do app (verificado pelo autoteste).
