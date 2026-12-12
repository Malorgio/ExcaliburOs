# Avisos de terceiros

O próprio Excalibur OS é distribuído sob a Licença Apache, versão 2.0 (arquivos `LICENSE` e `NOTICE`, decisão #200).
O Excalibur OS usa componentes de código aberto. As licenças deles exigem que os avisos de direitos autorais abaixo acompanhem
as cópias distribuídas. Nenhuma marca, nome ou logotipo desses projetos aparece na interface do Excalibur OS.

## Motores do Escritório (`motor-escritorio/`)

Usados sem modificação como dependências do Cargo, num processo separado:

| Componente | Aviso | Licença |
|---|---|---|
| Motor de planilhas (`gridcraft-engine`, `gridcraft-chart`) | Copyright (c) 2026 ArtCraft Team and the GridCraft contributors | MIT ou Apache-2.0 |
| Motor de documentos (`wordcraft-engine`) | Copyright (c) 2026 ArtCraft Team and the WordCraft contributors | MIT ou Apache-2.0 |
| Motor de apresentações (`deckcraft-engine`, `deckcraft-anim`, `deckcraft-text`) | Copyright (c) 2026 ArtCraft Team and the DeckCraft contributors | MIT ou Apache-2.0 |
| Bibliotecas de apoio (`craft-libs`) | Copyright (c) 2026 ArtCraft Team and the craft-libs contributors | MIT ou Apache-2.0 |

Os textos completos das licenças e os arquivos `NOTICE` e `ATTRIBUTION.md` de cada projeto vêm junto com o código-fonte
de cada dependência (pasta do Cargo). Os nomes, marcas e logotipos desses projetos pertencem aos seus donos e não são usados
pelo Excalibur OS.

## Editor de código (`src/vendor/monaco/`)

| Componente | Aviso | Licença |
|---|---|---|
| Monaco Editor 0.52.2 | Copyright (c) 2016 - present Microsoft Corporation | MIT (`src/vendor/monaco/LICENSE`, `ThirdPartyNotices.txt`) |

## Integrações opcionais (processos externos, não distribuídos)

- **Tor**: roteamento anônimo, se instalado pelo usuário.
- **Motor de xadrez UCI** (ex.: Stockfish, GPL-3.0): chamado como programa externo, nunca linkado.
- **Servidor de IA local** compatível com a API do Ollama ou OpenAI.
- **Ferramentas do Android** (`adb`, do pacote SDK Platform‑Tools do Google, sob os termos de licença do próprio SDK):
  espelho, arquivos e apps do Elo (decisão #196). Instaladas pelo usuário, pelo botão do Elo (Homebrew) ou à parte.
- **scrcpy** (Apache-2.0, Genymobile e colaboradores): janela fluida do espelho do Elo, se instalado. Chamado como programa
  externo, sem modificação.
- **`sandbox-exec`** (parte do macOS): caixa de areia dos scripts da Nova (decisão #197).

## Dependências Rust

Taliesin (decisão #114): `lofty` (MIT ou Apache-2.0, etiquetas de áudio), `matroska-demuxer` (Zlib, MIT ou Apache-2.0,
leitura de MKV), `notify` (CC0-1.0, observador de pastas). Usados sem modificação, pelo Cargo.

As demais dependências estão em `src-tauri/Cargo.lock` e `motor-escritorio/Cargo.lock`, cada uma com a licença declarada no
próprio pacote. A política do projeto aceita MIT, Apache-2.0 e compatíveis; código GPL só como ideia, nunca copiado ou linkado.
