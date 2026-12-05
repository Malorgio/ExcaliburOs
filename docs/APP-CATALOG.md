# Catálogo de aplicativos (registro canônico)

Fonte: `docs/design/Excalibur-WorkOS-Design-System-Unificado.html` (mapa `rename` + definições `APPS.*`) cruzado com `docs/specs/prompt-definitivo-excalibur-os.txt` e o código atual.

**Status**: `real` = funciona de ponta a ponta · `parcial` = existe código real, falta parte · `código` = backend/UI escritos mas nunca executados · `simulado` = só existe no HTML do protótipo · `—` = nada ainda.

## Conflitos de nome encontrados no protótipo (e a resolução proposta)

O HTML renomeia apps em camadas sucessivas e termina com colisões. Resolução proposta (anote qualquer mudança em `docs/DECISIONS.md`):

| Conflito no HTML | Resolução |
|---|---|
| `studio` e `artcraft` ambos acabam chamados "Estúdio"; `studio` também aparece como "Canvas" | **Estúdio** = editor de peças visuais (id `studio`). **Kamelot** = hub criativo/launcher de espaço de trabalho (id `kamelot`, vem de `artcraft` "Kamelot Studio"). O nome "Canvas" é descartado. |
| `notas` = "Anotações" depois "Notas"; há ainda `notion`→"Caderno" | **Notas** (id `notes`) = vault Markdown estilo Obsidian. **Caderno** (id `notebook`) = páginas estruturadas (blocos) — fase tardia, opcional. |
| `leitor` = "Livreiro" depois "Leitor" | **Leitor** (id `reader`). |
| `messages` = "Mensagens" depois "Morse" | **Morse** (id `chat`) = chat Nostr. |
| `apps` = "Merlim" e `inicio` = "Avalon" mas o texto do protótipo ainda diz "Início" e "Excalibur WorkOS" | **Avalon** = tela inicial/launcher em janela; **Merlim** = catálogo de apps instalados com status de memória. |
| `x` = "Pulso", `medium` = "Imprensa" | Copiam produtos de terceiros. Tratar como **fase tardia opcional**, com identidade própria (sem marcas "X"/"M"). |
| `help` = "Ajuda" e "Guia" | **Guia** (id `help`). |

## Lista final

| id | Nome | Glifo / cor (do HTML) | O que o protótipo mostra | Status atual | O que falta para `real` |
|---|---|---|---|---|---|
| `browser` (apelido `home`) | **Avalon** (tela inicial + navegador) | ⌂ `#1fa97a` | Saudação, busca de apps/⌘K, grade de apps, relógio, rodapé Config/Ajuda/Mensagens (layout "ChromeOS launcher") | código (`workspace/home.js`, layout antigo) | Redesenhar como launcher do design; arquivos/notas recentes reais; sem feeds |
| `apps` | **Merlim** | ▦ `#475569` | Catálogo com "Arraste para a Dock", memória e "Sistema Online ›" | parcial (`workspace/merlim.js`: registro real, fixar/arrastar p/ Dock, `system_stats`) | Testar na janela real; status de memória por módulo Utilidades reais: área de transferência, trechos, monitor, OCR, desinstalador, Homebrew (decisão #36) |
| ~~`browser`~~ | ~~Excalibur Browser~~ (fundido na Avalon, decisão #10) | — | — | código (`navigation/browser.js` + `browser.rs`) | Compilar/testar WebViews filhos, hibernação, Tor, downloads, permissões por site, favoritos/histórico UI |
| `ai` | **Nova** (AI Star) | ✦ `#14b8a6` | Chat; config de provedor/endpoint/chave | código (`ai/star.js` + `ai.rs`, SSE streaming) | Testar com Ollama; "referências" aos docs usados; renomear p/ Nova na UI mantendo "AI Star" no código |
| `files` | **Acervo** | ▤ `#2f9e6b` | Finder: Locais (Macintosh HD, Dropbox), Tags, lista/grade, breadcrumbs, "pasta nova", preview | código (`files/explorer.js` + `files.rs`) | Tags, Dropbox OAuth real (hoje token manual), compartilhar, ícones de pasta no estilo do design |
| `trash` | **Lixeira** | ⌫ | Roteada via Acervo | código (`files/trash.js`) | OK; falta teste |
| `notes` | **Notas** | ✎ `#8b5cf6` | Lista, tags, favoritas, editor rico | código (`notes/notes.js` + `notes.rs`) | Backlinks/grafo testados; editor rich-text além de Markdown (opcional) |
| `reader` | **Leitor** | ▥ `#ef4444` | PDF com páginas, marcadores, zoom, girar, imprimir, baixar | código (`documents/reader.js`) | Hoje só embed nativo; paginação/zoom/rotação via `#page=&zoom=` (como o protótipo faz), sumário PDF |
| `office` | **Escritório** | ▤ | (pedido de Felipe; substitui o Editor de Documentos no Dock) | parcial: **Documento**, **Planilha** e **Apresentação** (motor `excalibur-escritorio`, decisão #111) reais; PDF ausente | PDF; régua, guias e mestre na Apresentação; gráficos e formatação condicional na Planilha; cabeçalho/rodapé, comentários e controle de alterações no .docx |
| `ops` | **Operador** | maleta | (pedido de Felipe) | real (`operador.rs`, `operador/`) | Estoque, notas fiscais (férias, 13º e rescisão calculados — decisão #37) |
| `hub` | **Hub** | nó com três contatos | (pedido de Felipe: CRM a partir do SuiteCRM, decisões #40 e #41) | código (`hub.rs`, `hub/`) — testes JS e SQL conferidos; Rust ainda sem `cargo check` | Compilar e rodar os 10 testes Rust; roteiro manual na janela real (Agenda avisando, envio real pelo Courier, aceite no Operador) |
| `editor` | **Editor de Texto** | ✎ | (não existe separado no protótipo) | código (`documents/editor.js`); fora do Dock | Markdown/texto/código; abre pelo Acervo |
| `code` | **Código** | </> | (pedido de Felipe: estilo Visual Studio Code) | real (`code/code.js` + `code.rs`, motor Monaco local) | Terminal integrado, depurador e extensões (fora do escopo por segurança); textos internos do Monaco em inglês |
| `mail` | **Courier** | ✉ `#64748b` | Pastas (Caixa de entrada, Enviados, Rascunhos, Arquivados), compor, "envio real indisponível" | parcial (`mail.rs` + `mail.js`: pastas, rascunhos, leitura sanitizada, anexos; testado com servidor IMAP falso, não com conta real) | Anexos em rascunhos; teste com conta real |
| `chat` | **Morse** | ✆ `#16a34a` | Conversas (Equipe de produto…) | parcial (`chat.rs` + `chat.js`: NIP-17, agenda de contatos, enviadas guardadas localmente; sem fluxo de telefone/SMS) | Grupos; arquivos; teste com relays reais |
| `meet` | **Tavola** | 🎥 | — | real (`meet.js`, `tavola-rtc.js`, `meet.rs`, `teams.rs`) | Chat, equipes e canais sobre o Morse; chamadas próprias WebRTC ponto a ponto (sinalização cifrada pelo Morse, sem Jitsi); links de Teams/Meet/Zoom abrem o cliente web do serviço na janela. Falta: tocar a chamada com a Tavola fechada, TURN, gravação |
| `vault` | **Cofre** (reconstruído a partir da Bainha, decisões #42 e #43) | cofre-forte `#0f766e` | Senha mestra + Secret Key, vários cofres, 9 tipos de item, TOTP, gerador, Sentinela, vazamentos (HIBP por botão), importar/exportar CSV, backup cifrado; cofre oculto com os segredos dos outros apps | parcial (`workspace/bainha/` + `bainha/`; núcleo e cifra testados, interface pelo autoteste) | Teste manual de ponta a ponta; preenchimento automático, passkeys e anexos ficam para depois |
| `security` | **Segurança** | ⛨ `#16a34a` | Chaves: Tor, Modo Limpo, anúncios, sessões efêmeras; log | parcial (`browser.rs`, `tor.rs`; **sem `privacy.js`**) | UI; relatório por domínio; permissões por site |
| `settings` | **Ajustes** | ⚙ `#64748b` | Geral, Aparência, Mesa e Dock, Notificações, Privacidade, Conta, Rede, Sobre | parcial (`settings.rs`; **sem `settings.js`**) | UI com as 8 seções do design + IA/modelos |
| `git` | **Repositórios** | ⑂ `#303030` | Novo repo, publicar, alterações/histórico/arquivos (simulado) | parcial (`repos.rs`, `repos.js`) | Local completo e testado; publicar/clonar privado em GitHub/GitLab/Bitbucket/Codeberg aguardando teste com contas reais |
| `typeface` | **Typo** (antes Fonte) | T `#475569` | Lista de famílias, amostra, tamanho, salvar; coleções, favoritos, comparar (simulado, carrega Google CDN) | **real** (`fonte.rs` + `fonts/fonte.js`): catálogo sob clique, baixar do google/fonts, amostra local, favoritos, coleções, comparar, licença, instalar/remover do sistema, exportar CSS | Exportar .zip; seletor de fonte na Planilha/Apresentação |
| `inspire` | **Mosaico** | ▦ `#647a67` | Mural com categorias, salvar, coleções (simulado, imagens do Unsplash) | — | Ver `specs/NEW-FEATURES.md` §1 |
| `expenses` | **Controle** | ＄ `#3f7664` | Despesas/receitas, por categoria, 50/30/20, exportar CSV | parcial (`controle.rs` + `controle.js`: lançamentos em centavos, resumo, 50/30/20, CSV; autoteste) | Gráfico por mês/ano; metas por categoria; teste manual |
| `calendar` | **Agenda** | ▦ `#3f7664` | Mês + agenda do dia + novo evento; popover no relógio da menubar | — | SQLite; ICS import/export; lembretes (notificação nativa) |
| `studio` | **Estúdio** | pena | Foto, Vetor e Página: editores com menus, ferramentas, painéis e atalhos profissionais | parcial: **Foto**, **Vetor** e **Página** reais (`studio/` + `estudio.rs`, decisões #100 a #105); Som, Filme e Efeitos não existem | Itens desabilitados nos menus, contados em `docs/studio/inventario-*.md`; CMYK e perfis de cor; os outros três módulos |
| `kamelot` | **Kamelot** | — | Hub "Espaço criativo": Tipografia, Mosaico, Notas, Leitor, Acervo | — | Opcional: atalhos agrupados; pode ser só uma aba do Avalon |
| `elo` | **Elo** (decisão #58) | celular `#2f7d6a` | Celular no computador pela rede local: notificações, mensagens com resposta rápida, chamadas, área de transferência; pareamento por QR | parcial (`communication/elo.js` + `elo.rs`; app do celular não existe) | Ligar/desligar Bluetooth e chamadas de voz pelo computador |
| `chess` | **Gambito** (decisão #56) | cavalo `#5a4632` | Xadrez: motor de regras próprio (perft), contra o Stockfish local, análise, problemas do Lichess, jogo online pela Board API, PGN, partidas guardadas | parcial (`games/gambito.js` + `xadrez/`; Lichess online não verificado no app real) | Sem variantes (Chess960 etc.) nem livro de aberturas |
| `player` | **Taliesin** (decisão #48) | harpa `#7a3f8f` | Áudio e vídeo locais: continuar de onde parou, OSC, miniaturas, legendas, velocidade, A-B, captura, fila, modo música | parcial (`media/taliesin.js` + `taliesin.rs`; formatos limitados ao WebKit) | Trilhas embutidas e capítulos exigiriam outro motor |
| `transfer` | **Transmitir** | ⇄ `#6686a8` | Cliente SFTP/FTP duas colunas (simulado) | — | Fase tardia: `russh`/`ssh2`; credenciais no Cofre |
| `torrents` | **Torrents** | ⬇ | Painel "Descobrir torrents legais" (abre Internet Archive, Ubuntu, Debian, Fedora no navegador) | parcial (`torrent.rs` + `torrents.js`: adicionar, progresso, pausar, retomar, remover com arquivos para a Lixeira; teste offline) | Painel de fontes legais; escolher pasta de destino; teste com enxame real |
| `help` | **Guia** | ? | FAQ pesquisável, atalhos, "limites" | — | Conteúdo estático; remover "Limites do protótipo" quando o produto for real |
| `lock` | **Tela de bloqueio** | — | Relógio, 4 wallpapers (`blocks`, `orbit`, `sunset`, `waves`), "qualquer senha desbloqueia" | — | **Autenticação real** (senha mestra do Cofre ou Touch ID/LocalAuthentication) ou não implementar. Nunca "qualquer senha". |

## Itens do protótipo que NÃO devem virar funcionalidade falsa

- **Wi‑Fi / Bluetooth / Som / Reiniciar / Desligar** na menubar: são simulados. Remover, ou mostrar só leitura do estado real do sistema. Não implemente "desligar" que não desliga.
- **CPU, RAM, temperatura, armazenamento** do popover "Sistema Online": simulados. Use `system_stats` real (RSS do processo + contagem de abas); não exiba temperatura se não houver leitura real.
- **Atualização de software "1.0.0.1"**: simulada. Sem telemetria, a única opção honesta é "verificar manualmente" consultando a API pública de releases do GitHub, apenas sob clique.
- **"Conectar WhatsApp/…" com SMS**: simulação de verificação por telefone. O prompt define *zero número de telefone*. Substituir por onboarding de chave Nostr.
- **Dropbox "conectado · simulação local"**: trocar por OAuth PKCE (ou token do usuário no Cofre, como está hoje).
- **iCloud**: o protótipo já removeu a entrada ("Acervo: remove iCloud entry"). Mantenha removido.
