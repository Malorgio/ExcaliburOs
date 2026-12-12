<p align="center">
  <img src="src/assets/excalibur-os.svg" width="112" alt="Ícone do Excalibur OS">
</p>

<h1 align="center">Excalibur OS</h1>
<p align="center"><b>Ecossistema de Trabalho Leve</b><br>Uma área de trabalho completa num único app.<br>
Produtividade, criação, comunicação e privacidade, rodando no seu computador, sem telemetria e sem conta obrigatória.</p>

<p align="center">
  <img alt="Versão" src="https://img.shields.io/badge/vers%C3%A3o-0.1%20pr%C3%A9via-0a7d6c">
  <img alt="Testes" src="https://img.shields.io/badge/testes-267%20Rust%20·%20250%20JS%20·%20119%20e2e-2ea44f">
  <img alt="Tauri" src="https://img.shields.io/badge/Tauri-v2-24c8db?logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-1.77%2B-b7410e?logo=rust&logoColor=white">
  <img alt="Plataforma" src="https://img.shields.io/badge/plataforma-macOS-lightgrey?logo=apple">
</p>

---

## Visão geral

O Excalibur OS é um **Ecossistema de Trabalho Leve**: reúne **32 aplicativos** numa única área de trabalho: barra superior, Dock, janelas com magnetismo, busca
universal e tela de bloqueio. Tudo é desenhado por um só WebView do sistema e servido por um núcleo em Rust. As "janelas" são
elementos da interface, não processos. Cada app só é carregado quando você o abre.

Três princípios orientam o projeto:

- **Leveza em primeiro lugar.** Pensado para máquinas de 4 a 8 GB de RAM. Nada roda em segundo plano sem motivo, e os números abaixo são medidos.
- **Local por padrão.** Seus dados ficam em SQLite e em formatos abertos (Markdown, .docx, .xlsx, .pptx, .svg, .ics, CSV). A rede só é usada quando você pede.
- **Honesto.** O que ainda não funciona aparece desabilitado e explicado. Nenhuma ação finge ter concluído algo.

## Estado da versão

**0.1 · prévia de desenvolvimento** (dezembro de 2026). A casca do sistema e a maior parte dos apps funcionam de ponta a ponta,
com verificação automática no app real. Ainda faltam a distribuição assinada e os testes com contas e aparelhos reais nos apps de
comunicação.

| Área | Estado |
|---|---|
| Casca: barra, Dock, janelas, busca ⌘K, tela de bloqueio com senha e várias contas, Mesa, espaços | Estável |
| Produtividade: Escritório, Notas, Agenda, Fluxo, Controle, Operador | Estável |
| Criação: Estúdio (Foto, Vetor, Página), Typo, Mosaico | Estável, com itens de menu ainda desabilitados |
| Desenvolvimento: Código, Repositórios | Estável localmente; publicação remota em teste |
| Comunicação: Courier, Arauto, Tavola | Em validação com contas e aparelhos reais |
| Distribuição: assinatura, notarização e instalador | Pendente |

O detalhe de cada app, com limitações conhecidas, está em [`docs/STATUS.md`](docs/STATUS.md).

## A área de trabalho

- **Mesa**: as pastas e os arquivos da sua pasta Mesa no fundo da tela, com arrastar, renomear, organizar, desfazer e
  visualização rápida; solte um arquivo num app da Dock ou numa janela para usá-lo ali. ⌃⌥D mostra a Mesa.
- **Visão geral das janelas e espaços**: Shift duas vezes, o primeiro botão da Dock ou rolar para cima sobre ela; dentro dela,
  ← → trocam de espaço, 1–9 vão direto, Tab escolhe a janela. No Mac, também ⌃⌥ e o gesto de pinça no trackpad.
- **Modo Excalibur**: tela cheia como sistema principal. No Mac, a barra de menus e a Dock do macOS somem de vez e ⌘Tab abre o
  alternador das janelas do Excalibur; para sair, segure Esc por 2 segundos, use o menu Sistema ou ⌃⌘E. ⌥⌘Esc continua valendo.
- **Janelas** com magnetismo, maximizar que vira a faixa do topo (⌃⌘↑), modo foco (⌃⌘F) e encaixe lado a lado (⌃⌘← ⌃⌘→).
- **Temas** claro, escuro, automático e híbrido; colunas da esquerda que encolhem até os ícones, lembradas por app.
- **Busca universal** (⌘K), **Nova rápida** (⌥Espaço), **tela de bloqueio** com várias contas e o **Guia** (⌘?) com os primeiros
  passos, todos os atalhos e os limites conhecidos.

## Aplicativos

🟢 Pronto: verificado de ponta a ponta pelo autoteste · 🟡 Funciona, falta validação com conta ou aparelho real · ⚪ Planejado

### Sistema
| App | O que faz | Estado |
|---|---|---|
| **Avalon** | Navegador com abas nativas que hibernam, bloqueio de rastreadores, downloads e permissões por site | 🟢 |
| **Merlim** | Catálogo de apps por categoria e Utilidades (área de transferência, trechos, monitor do sistema, OCR) | 🟢 |
| **Acervo** · **Lixeira** · **Nuvem** | Arquivos confinados à pasta pessoal, lixeira própria e pastas sincronizadas | 🟢 |
| **Cofre** | Senhas e segredos dos outros apps: Argon2id + chave secreta + AES‑256‑GCM, TOTP, auditoria de senhas | 🟢 |
| **Segurança** | Roteamento pela rede Tor (só se declara protegido depois de confirmar) e dados de navegação | 🟡 |
| **Ajustes** | Aparência, Dock, contas do computador, senha, atalhos, Modo Excalibur e privacidade | 🟢 |
| **Guia** | Ajuda pesquisável: primeiros passos conferidos no sistema, Mesa, janelas e espaços, atalhos, privacidade e limites conhecidos | 🟢 |
| **Rede** | Aparelhos da rede local (IP, MAC, fabricante, presença) e tráfego deste computador | 🟡 varredura no app instalado |
| **USB** | Aparelhos e unidades USB: ejetar, formatar, apagar com sobrescrita, homologar e histórico | 🟡 falta pendrive de verdade |

### Produtividade
| App | O que faz | Estado |
|---|---|---|
| **Escritório** | Documento (.docx), Planilha (.xlsx) e Apresentação (.pptx), com faixa de opções, edição na página e exportação em PDF | 🟢 |
| **Editor de Texto** | Texto puro, Markdown e código leve | 🟢 |
| **Notas** | Notas em Markdown com links entre notas e etiquetas | 🟢 |
| **Agenda** | Calendário com lembretes e importação/exportação .ics | 🟢 |
| **Fluxo** | Quadros de tarefas com listas, cartões, etiquetas, checklists, modelos e atalhos | 🟢 |
| **Controle** | Finanças pessoais em centavos, categorias, regra 50/30/20, exportação CSV | 🟢 |
| **Operador** | Gestão leve da empresa: propostas, clientes, financeiro e folha de pagamento | 🟢 |
| **Hub** | CRM: contas, contatos, leads e funil de oportunidades; marketing por e-mail com segmentos, teste A/B e relatórios | 🟢 |
| **Leitor** · **Livreiro** | Leitura de PDF, HTML e imagens; biblioteca de EPUB e PDF com leitor paginado e destaques | 🟢 |
| **Nova** | Agente de IA local que planeja e executa pedidos de várias etapas nos apps (Agenda, Notas, arquivos, Fluxo, Controle, Taliesin, Hub, Rede, USB), com "modo total de acesso"; envios, ligações e exclusões sempre pedem confirmação | 🟢 com IA local |

### Criação
| App | O que faz | Estado |
|---|---|---|
| **Estúdio** | Três editores profissionais: **Foto** (camadas, máscaras, ajustes), **Vetor** (caminhos, operações booleanas, SVG/PDF) e **Página** (diagramação com texto composto e hifenização) | 🟢 |
| **Typo** | Gerenciador de fontes: catálogo, amostras, coleções, comparação e instalação no sistema | 🟢 |
| **Mosaico** | Painel de referências visuais com coleções | 🟢 |
| **Taliesin** | Player de áudio e vídeo: continuar de onde parou, legendas, velocidade, fila e modo música | 🟢 áudio · 🟡 vídeo |

### Desenvolvimento
| App | O que faz | Estado |
|---|---|---|
| **Código** | Editor de código com realce de sintaxe, busca e várias abas | 🟢 |
| **Repositórios** | Git local completo; publicar e clonar em serviços de hospedagem | 🟢 local · 🟡 remoto |

### Comunicação
| App | O que faz | Estado |
|---|---|---|
| **Courier** | E-mail IMAP/SMTP com pastas, rascunhos e anexos; HTML sempre isolado | 🟡 |
| **Morse** | Contatos e mensagens cifradas ponta a ponta sobre Nostr (NIP‑17) | 🟡 |
| **Tavola** | Equipes, canais e chamadas de vídeo ponto a ponto com sinalização cifrada | 🟡 |
| **Torrents** | Cliente BitTorrent com conferência de peças e remoção pela Lixeira | 🟢 |

### Lazer
| App | O que faz | Estado |
|---|---|---|
| **Gambito** | Xadrez com regras próprias, partidas contra motor local, análise, problemas e PGN | 🟢 · 🟡 jogo online |

## Desempenho medido

| Medida | Valor | Meta |
|---|---|---|
| Tempo até a Dock aparecer | **476 ms** | < 1,5 s |
| RAM total com WebKit (Dock + navegador ocioso) | **205 MB** | < 300 MB |
| CPU em repouso | **0,95 %** | < 1 % |
| Abrir um app (primeira vez / já carregado) | **40–99 ms / 30–61 ms** | < 400 / 150 ms |
| Binário de release (completo / leve) | **14,2 MB / 9,3 MB** | < 40 MB |
| CSS carregado no boot | **37,6 KB** | < 40 KB |

Medianas de `tools/perf.sh` no binário de release (macOS arm64). Metodologia e histórico em [`docs/PERF.md`](docs/PERF.md).

## Arquitetura em uma página

- **Núcleo em Rust** (Tauri v2): disco, rede, segredos e integração com o sistema. Todo caminho vindo da interface passa por uma
  checagem de escopo (pasta pessoal, sem links simbólicos escapando, sem pastas sensíveis).
- **Interface em JavaScript puro** com módulos ES, sem framework, sem bundler e sem CDN. Cada app é um módulo com `mount`/`unmount`,
  carregado por `import()` com o próprio CSS.
- **Motores pesados sob demanda**: Tor, BitTorrent, Nostr, IMAP, IA e os motores do Escritório só sobem no primeiro uso. Os
  motores do Escritório rodam num processo à parte, dentro de uma sandbox do sistema.
- **Menor privilégio**: só a interface do sistema tem permissões; páginas web nas abas não alcançam nenhum comando do app.

Detalhes em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Começando

Pré-requisitos (macOS): Xcode Command Line Tools, Rust ≥ 1.77 e Tauri CLI v2. Opcionais: `tor` e um servidor de IA local.

```bash
xcode-select --install
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
cargo install tauri-cli --version "^2"
```

```bash
git clone https://github.com/Malorgio/ExcaliburOs.git
cd ExcaliburOs/motor-escritorio && cargo build --release   # motores do Escritório (processo à parte)
cd ../src-tauri
cargo tauri dev          # desenvolvimento
cargo tauri build        # release (opt-level z, LTO, strip)
```

Não há `npm install`: a interface é servida como está. Build leve, sem e-mail, torrent e Nostr:
`cargo tauri build -- --no-default-features`.

## Qualidade

Cada entrega passa pela bateria completa, também rodada na integração contínua:

```bash
cargo clippy -- -D warnings && cargo test     # em src-tauri/ (também --no-default-features e --features selftest)
tests/rust/puro.sh                            # núcleo criptográfico do Cofre só com std
node --test tests/js/*.test.mjs               # funções puras da interface
node tools/check-invokes.mjs                  # chamadas da interface × comandos Rust
node tools/contrast.mjs                       # contraste AA nos temas claro e escuro
tools/selftest.sh                             # autoteste de ponta a ponta no app real, com HOME temporário
```

## Privacidade

Zero telemetria, zero anúncios e nenhuma chamada de rede que você não pediu. Segredos só no Cofre, nunca em arquivos de
configuração ou logs. A assistente Nova nunca lê o Cofre e só recebe o contexto que você adiciona.

## Documentação

| Documento | Conteúdo |
|---|---|
| [ROADMAP](docs/ROADMAP.md) | Para onde o projeto vai, a partir do estado atual |
| [STATUS](docs/STATUS.md) | Estado real de cada app e limitações conhecidas |
| [Catálogo de apps](docs/APP-CATALOG.md) | Registro canônico dos apps |
| [Arquitetura](docs/ARCHITECTURE.md) | Camadas, segurança e como adicionar um app |
| [Decisões](docs/DECISIONS.md) | Decisões de projeto numeradas |
| [Desempenho](docs/PERF.md) | Medições e como reproduzi-las |
| [Avisos de terceiros](THIRD-PARTY-NOTICES.md) | Licenças dos componentes de código aberto usados |

## Licença

Apache-2.0 — veja [LICENSE](LICENSE) e [NOTICE](NOTICE). Os componentes de terceiros mantêm as próprias licenças ([avisos](THIRD-PARTY-NOTICES.md)).
