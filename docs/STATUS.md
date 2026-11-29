# Estado real do projeto (auditoria)

## Fase 0 — resultado (2026-11-29, macOS 27.2.1 arm64)
Toolchain: Apple clang 21.0.0 (CLT), rustc 1.100.1, tauri-cli 2.13.0, Node v26.13.1. Branch `fase-0`.

**Compila** (evidência: comandos rodados em `src-tauri/`):
- `cargo check --no-default-features` → verde (só avisos de código não usado em `mail.rs` quando a feature está desligada).
- `cargo check --no-default-features --features nostr` / `--features torrent` / `--features mail` → verdes, um por vez.
- `cargo check` (default = as 3 features) → verde.
- `cargo clippy -- -D warnings` → verde (com features default; **não** rodado com `--no-default-features`, que ainda gera avisos de dead code em `mail.rs`).
- `cargo test` → 7/7 ok: adblock (3), notes (2), vault (1), mail sanitize (1). **Não existem** testes de `files` nem de cripto do cofre (STATUS antigo dizia "embrionários").
- `node --check` em todos os `src/js/**/*.js` → sem erro de sintaxe.
- `cargo tauri dev` → compila e o processo `target/debug/excalibur` fica de pé sem panic no log.

**Atualização:** Felipe confirmou a janela real (menubar, Dock, Avalon). Ainda não há registro app por app na janela real. O terminal não tem permissão de Gravação de Tela/Acessibilidade no macOS, então não houve captura. Depende de teste manual (ver tabela abaixo).

Correções feitas (um commit cada): nostr-sdk 0.37→0.44 (0.37 não resolve: `negentropy 0.3` retirado; 0.45 removeu `Client::new(signer)` e `send_private_msg`), features `nip44`/`nip59` e `fetch_events(filter, timeout)`; `lopdf` precisa da feature `nom_parser`; `tauri` precisa de `protocol-asset` (exigido pelo `assetProtocol`); escopo de `MutexGuard` em `browser.rs` e `lib.rs`; `with_torrents` do librqbit 8.1 recebe `Fn` (linhas agora retornadas pela closure); 7 avisos do clippy; ícones gerados de `src-tauri/app-icon.png`.

Limitações encontradas:
- **Compilar ≠ funcionar**: Nostr, torrent, IMAP/SMTP, Tor, IA, Dropbox nunca foram exercitados em execução.
- `rust-version = "1.77"` no Cargo.toml faz o resolvedor segurar versões antigas (ex.: `tauri-runtime-wry 2.12.5` com 2.13 disponível). Não alterado nesta fase.
- `librqbit` resolveu 8.1.1 (9.x existe); `async-imap` 0.10 (0.12 existe); `reqwest` 0.12 (0.13 existe). Ficaram como estão porque compilam.
- `db::db_stats` é um `#[tauri::command]` não registrado em `lib.rs`; marcado `#[allow(dead_code)]`.
- Homebrew não instalado (pede senha de admin); `tor` e Ollama ausentes → Escudo Tor e IA local não testáveis.

### Teste manual dos apps do Dock (`cargo tauri dev`)
| App | Abre? | Observação |
|---|---|---|
| _Janela real do Tauri_ | **não verificado** | Depende de teste manual na janela (sem permissão de captura de tela). |

### Pré-visualização do frontend no navegador (com stub do Tauri, NÃO é o app real)
Servido de uma cópia de `src/` com um `window.__TAURI__` falso (respostas vazias). Prova só que o JS carrega e as janelas montam; **não** prova que os comandos Rust funcionam.
- Boot: menubar, Dock (14 itens) e janela Início montam; 0 erros de JS.
- Clique em cada item do Dock → abre 1 janela nova, 0 erros de JS, nenhum toast de erro: Início, Excalibur Browser, AI Star, Explorer de Arquivos, Obsidian Notes, Document Reader, Document Editor, Mail, Encrypted Chat, Video Call, Password Vault, Privacidade / Tor Shield, Configurações, Lixeira.
- Observações: os nomes no Dock ainda são os antigos (não os do APP-CATALOG/design) → Fase 1. Torrents não tem item no Dock (só abre via arquivo `.torrent`). O Encrypted Chat mostra `null` como identidade com o stub (resposta falsa), não necessariamente bug.

## Fase 1 — andamento (branch `fase-1`)
Feito (decisão #9, design híbrido): nomes do APP-CATALOG na UI (Avalon, Nova, Acervo, Notas, Leitor, Editor de Documentos, Courier, Morse, Chamada de vídeo, Cofre, Segurança, Ajustes, Lixeira, Torrents; "Obsidian" removido); janelas com semáforo colorido em foco, título à esquerda, raio 12px; menubar com nome do app + Arquivo/Visualizar/Janela/Ajuda, só ações reais (tema troca pelo menu); Dock em placa lisa branca/preta, ícones monocromáticos, destaque só no ativo; Avalon com título e busca, recentes 2x2; papel de parede Pontos como padrão, Cor sólida como alternativa (decisão #16; Ondas e Aurora removidos).
Também feito: magnetismo de janelas (meia tela, quartos, maximizar no topo, com prévia); menu de contexto da mesa; Merlim (catálogo real, fixar na Dock por botão ou arrastando, memória via `system_stats`); auditoria de simulações (nenhuma no app; "Apagar dados de navegação" passou a pedir confirmação); contraste AA medido com `node tools/contrast.mjs` nos dois temas (o texto secundário do tema claro falhava com 4.49:1 e 4.14:1 e foi corrigido; todos os pares agora passam).
A aparência básica foi aprovada por Felipe na janela real; magnetismo, menu da mesa e Merlim só foram testados na pré-visualização com stub. Limites: o script de contraste cobre os tokens, não cada tela; o fundo translúcido da menubar não entra na conta; o Merlim não aparece no Dock de quem já tinha salvo uma ordem do Dock (abre pelo menu da mesa).

## Fase 2 — andamento (branch `fase-2`)
Revisão de código + testes automatizados (cargo test: 19/19; clippy -D warnings verde com e sem features). Bugs reais encontrados e corrigidos:
- **Cofre**: arquivo gravado com permissão 0644 (legível por outros usuários) → 0600 + fsync; senha mestra zerada após uso; 6 testes (ida e volta, senha errada, arquivo adulterado/truncado, sem texto claro no disco, permissão).
- **Lixeira**: dois itens de mesmo nome apagados no mesmo segundo se sobrescreviam (perda de dados); enviar a própria Lixeira causava recursão infinita. `~/Library/Keychains` agora é pasta protegida.
- **Notas**: excluir apagava de vez (agora vai para a Lixeira); comandos não passavam por `files::scoped` (symlink no vault alcançava `.ssh`); gravação agora atômica.
- **Leitor**: `pdf_text` aceitava `cache/../..` e symlinks (lia PDFs fora do cache); download de PDF carregava tudo na memória antes do limite de 100 MB.
- **Courier**: HTML da mensagem agora leva CSP própria (o sanitizador por regex deixava passar `url()` em CSS, `srcset`, `poster`).
- **Segurança**: "Apagar dados de navegação" não pedia confirmação.
Verificado lendo o código do Tauri 2.12.7 (`webview/mod.rs` 2076-2084): páginas remotas nas abas não conseguem chamar comandos do app (não há capability remota). Ainda vale o teste manual de isolamento.
**Nova**: bug corrigido — acentos partidos entre pacotes de rede viravam "�" no streaming. Teste ao vivo contra Ollama 0.40.19 + `qwen2.5:0.5b` (`cargo test ollama_live -- --ignored`): 11 pacotes, resposta "Ação, coração e informação são palavras." sem caractere de substituição.
**Escudo Tor**: teste ao vivo com tor 0.4.9.17 do Homebrew (`cargo test tor_live -- --ignored`): o processo sobe e check.torproject.org confirma `IsTor: true`. Limitação: a primeira verificação logo após ligar falha (a porta SOCKS abre antes do circuito ficar pronto); funciona ~10 s depois. A UI mostra "Não foi possível verificar", sem afirmar proteção.
Ambiente: Homebrew 7.0.17, tor e ollama instalados; o Ollama roda com `ollama serve` (não ficou como serviço de login).
**Autoteste no app real** (`tools/selftest.sh`, feature `selftest`, HOME temporário): 12/12 — Ajustes, Cofre (ciclo completo; `vault_list` não devolve senha), Acervo (incl. `.ssh` e `/etc/hosts` negados), Lixeira (mesmo nome 2x + restaurar), Notas (excluir vai à Lixeira), banco local, Nova com streaming do Ollama, Browser carregando https://example.com, **isolamento** (página na aba tentou `vault_status` e recebeu "not allowed"), `system_stats` (215 MB no processo principal). Isso exercita IPC + Rust de verdade, mas **não clica na interface**.
Outras checagens: `node tools/check-invokes.mjs` (181 chamadas JS conferidas contra 90 comandos Rust, 0 divergências); `node --test tests/js` (7 testes do Markdown); Tor: a verificação agora espera o circuito (antes a 1ª sempre falhava).
**Atualização (autoteste 32/32)**: camada de interface no WebView real — os 15 apps abrem pelo Dock sem erro de JS, entrada do Cofre e nota criadas pelos formulários, magnetismo por arraste; download real numa aba (blob + link `download`) salvo em `~/Downloads/Excalibur` com nome acentuado preservado.
Novos nesta rodada: **downloads do Browser** (backend `downloads.rs` + botão ⤓ com contador e lista; nomes seguros e únicos, sem sobrescrever); bug do **Cofre** corrigido (editar uma entrada apagava as notas); "Limpar histórico e sessão" no menu ⋯ do Browser agora pede confirmação.
**Courier — pastas e rascunhos** (novo): `mail_folders` identifica Caixa de entrada/Rascunhos/Enviados/Arquivados/Spam/Lixeira pelos atributos SPECIAL-USE (RFC 6154) ou pelo nome, decodifica nomes em UTF-7 modificado ("Lixo Eletr&APQ-nico" → Spam) e omite pastas `\Noselect`; `mail_list`/`mail_read` funcionam em qualquer pasta; rascunhos são gravados na pasta Rascunhos do provedor via IMAP APPEND (`\Draft`), reabrem no compositor, salvar de novo substitui a versão anterior, descartar pede confirmação, enviar um rascunho o remove. Bug corrigido: assuntos e remetentes codificados (RFC 2047, ex.: `=?UTF-8?B?...?=`) apareciam crus na lista. Evidência: teste com **servidor IMAP falso** falando o protocolo real com o `async-imap` (LIST, SELECT, FETCH ENVELOPE, APPEND, UID FETCH, UID STORE, UID EXPUNGE) + 7 testes unitários; fluxos da interface exercitados na pré-visualização com backend simulado. **Não testado com conta real** (Gmail/Outlook/iCloud/Yahoo).
**Courier — anexos** (novo): o leitor lista os anexos (nome, tamanho, tipo); clicar salva em `~/Downloads/Excalibur` com nome seguro e sem sobrescrever, e abre no app do Excalibur. Enviar aceita anexos escolhidos no seletor do macOS, lidos pela barreira `files::scoped`, limite total de 25 MB, tipo MIME pela extensão. Limite: rascunhos não guardam anexos (a interface avisa). Evidência: teste de ida e volta (monta a mensagem com 2 anexos com acento no nome → interpreta → lista → extrai os bytes idênticos), limite de 25 MB, nomes perigosos; interface na pré-visualização.
Não coberto pelo autoteste: hibernação de abas, Modo Limpo, cópia de senha com limpeza da área de transferência, Leitor/Editor pela interface, Courier/Morse/Torrents com contas reais.
Ainda não feito: o roteiro manual de cliques na interface.
O roteiro de cliques na interface ainda não foi executado. Roteiro: `docs/TESTE-MANUAL-FASE2.md`. Ainda dependem de contas/rede: Courier, Morse, Torrents.
**Browser — vazamento de abas** (relatado por Felipe com print, corrigido e confirmado por ele na janela real em 2026-11-29): a página nativa de uma aba podia ficar desenhada sobre outras janelas depois de fechar/sair do Browser (mount atrasado após fechar, WebView nascendo visível, rAF pausado com a janela coberta). Coberto por 5 cenários no autoteste (37/37).
**Torrents — pausar, retomar, remover** (novo): remover pergunta se também move os arquivos; se sim, eles vão para a **Lixeira do Excalibur** (restauráveis; o librqbit nunca apaga direto), respeitando a regra de subpasta do librqbit para torrents com 2+ arquivos e ignorando caminhos com `..` vindos do .torrent. Bugs corrigidos: `torrent_add` com arquivo local lia qualquer arquivo do disco (agora passa por `files::scoped`); abrir um `.torrent` pelo Acervo não adicionava nada; texto dizia "pasta configurada na biblioteca" (é Downloads/Excalibur); estados em inglês ("live") na lista. Evidência: teste **offline** com torrent criado localmente (sessão sem DHT/porta): verifica 100% dos arquivos locais, pausa, retoma, remove e confirma os arquivos na Lixeira; interface exercitada na pré-visualização. Não testado com enxame real.
**Morse — agenda de contatos** (novo): contatos (nome ↔ npub) no SQLite local; a npub é validada com o checksum bech32 (vetor do NIP-19 nos testes), então uma chave digitada errado é recusada antes de virar contato ou destinatário. Bug corrigido: **as mensagens que você enviava não apareciam na conversa** (o NIP-17 não devolve cópia para quem envia); agora ficam guardadas localmente e são mescladas às recebidas. Interface: agenda à esquerda (contatos + "outras conversas" de quem não está salvo), conversa em balões com nomes. Evidência: autoteste no app real (salvar, renomear, excluir, npub inválida recusada) — 38/38; interface na pré-visualização com Nostr simulado. Não testado com relays reais. Limites: a agenda e a cópia das enviadas ficam só neste computador (sem sincronização entre aparelhos); sem grupos nem arquivos.
**Browser — permissões por site** (novo; corrige falha de privacidade): sem tratador, o wry **concedia câmera e microfone a qualquer página automaticamente** (`WKPermissionDecision::Grant`); depois de o macOS autorizar o Excalibur uma vez, qualquer site podia ligar a câmera sem perguntar. Agora: regra por site (https) e recurso, salva no SQLite; sem regra = o pedido é negado e o Browser mostra "site quer usar a câmera — Permitir / Bloquear" (permitir recarrega a aba); localização, notificações e outros são sempre negados; a Segurança lista as regras e permite remover. Evidência: testes da regra (decisão, origem só https), autoteste no app real das regras salvas; interface na pré-visualização. **Não verificado de ponta a ponta com a câmera**: no autoteste o pedido de `getUserMedia` nunca chegou ao tratador (log com zero chamadas; a 1ª chamada ficou pendente e a 2ª foi negada) e **nenhum diálogo do macOS apareceu** (confirmado por Felipe). Hipótese, não verificada: a autorização de câmera do macOS (TCC) para um processo aberto a partir de um terminal falha/fica pendente sem diálogo. Só o teste manual no app aberto normalmente confirma o fluxo.
**Ajustes pedidos por Felipe (branch `fase-2-ajustes`)**: (1) **Avalon = navegador** (decisão #10): uma janela com tela inicial e abas; reabrir não carrega nada; 7 cenários no autoteste. (2) **Chamada de vídeo como app próprio** (decisão #11): sala dentro da janela da Chamada, entrar por link, só vdo.ninja/meet.jit.si, fechar encerra; 4 cenários no autoteste. (3) **Nova se apresentava como "o Excalibur"** (visto no histórico real): o modelo pequeno confundia "assistente do Excalibur"; prompt com identidade explícita + exemplos; medido com qwen2.5:0.5b: menciona Nova 7/30 → 24/30, "sou o Excalibur" 12/30 → 5/30 — **ainda erra às vezes com esse modelo**; modelos maiores devem errar menos (não medido). (4) **Ícone do Leitor** redesenhado a partir do SVG enviado. (5) **Ícones do Acervo** por formato (17 categorias) + tipo em pt-BR. Autoteste: 45/45.
**Novos apps (branch `fase-2-ajustes`)**: **Fluxo** (quadros kanban; 4 testes Rust + 1 JS + autoteste) e **Controle** (finanças; centavos inteiros, 50/30/20, CSV; 4 testes Rust + 2 JS + autoteste preenchendo o formulário real). **Merlim**: "Remover da Dock" corrigido (botão dentro de card arrastável) — confirmar com o mouse real; botões alinhados. Autoteste: 51/51 (com o Escritório). Na fila: Agenda, Livreiro (PDF/EPUB), Fonte.

**Escritório › Documento** (decisão #15): folha A4 editável com barra (estilos Normal/Título 1–3/Citação, fonte, tamanho em pt, negrito/itálico/sublinhado/riscado, cor, alinhamento, listas com recuo, tabela, imagem, link, quebra de página, desfazer/refazer), Novo/Abrir/Salvar/Salvar como (.docx), PDF pela impressão do sistema, contagem de palavras e páginas (estimada), confirmação ao fechar com alterações. Rust: `docx-rs` lê e grava; 3 testes de ida e volta; caminho via `files::scoped`. JS: 4 testes do modelo; autoteste digita na folha, salva .docx, reabre e confere título/negrito/lista e a confirmação ao fechar. **Limitações reais:** o .docx salvo só leva o que o modelo conhece — cabeçalho/rodapé, notas, comentários, controle de alterações, colunas, seções, caixas de texto, formas, campos (sumário, numeração de página) e estilos personalizados **se perdem** ao abrir e salvar um arquivo do Word; a paginação na tela não é a do Word (a folha cresce; as quebras automáticas só existem na impressão); colar traz só texto. Planilha, Apresentação e PDF ainda não existem (aparecem como "em breve").
Limitações anotadas: vdo.ninja recebe a senha da sala na query string (Jitsi usa o fragmento); abrir o Morse conecta aos 3 relays Nostr; o contador de rastreadores só conta bloqueios de navegação (fetch/XHR/scripts bloqueados pelo script injetado não entram).

## Histórico: estado antes da Fase 0
**(Texto original do handoff.)** `cargo check` nunca rodou. O ambiente de escrita não tinha acesso ao crates.io. Nada foi compilado, executado ou testado. O que foi verificado: sintaxe Rust com `rustfmt` (apenas parse) e sintaxe JS com `node --check`. Toda afirmação de "funciona" abaixo é **não verificada**.

## Existe (escrito, não executado)
Backend: browser/abas/hibernação, adblock, tor, db (SQLite), ai (SSE), files + Lixeira + Dropbox (token manual), settings, system, vault, notes, pdf, chat (Nostr + links de vídeo), mail, torrent.
Frontend: shell (menubar, janelas, Dock, spotlight), wm.js, apps: browser, AI Star, Acervo, Lixeira, Notas, Leitor, Editor, Avalon, Cofre.

## Falta
- ~~Módulos JS ausentes~~ **Criados** (mail, chat, meet, privacy, settings, torrents): só checados com `node --check`; cada comando Rust chamado está registrado em `lib.rs`. Nunca executados. Lacunas conhecidas: Ajustes agora reaplica tema/cor/papel de parede/autohide ao salvar (evento `exc-apply`), mas só foi exercitado com stub no navegador, não no Tauri; Courier sem pastas/anexos/rascunhos; Morse sem grupos/arquivos (agenda de contatos feita na Fase 2); Torrents sem escolher pasta de destino (pausar/remover feitos na Fase 2).
- ~~**Ícones** inexistentes~~ **Gerados** na Fase 0.
- ~~CSS na paleta antiga~~ **Migrado** para os tokens finais com tema claro/escuro/automático (`tokens.css`, aliases dos nomes antigos mantidos). Verificado **visualmente** com Playwright + stub do Tauri nos dois temas (captura da janela Configurações). Falta: revisar contraste AA com ferramenta, e passar os apps um a um (só Configurações foi vista).
- Apps do design não portados: Controle, Agenda, Estúdio, Kamelot, Player, Transmitir, Guia, Merlim, tela de bloqueio, Mosaico, Fonte, Repositórios.
- Downloads do navegador (feito), permissões por site (feito), anotações em PDF, pastas/anexos/rascunhos de e‑mail, grupos/arquivos no chat, autofill/exportação do Cofre, compartilhamento Dropbox, limites de memória por módulo, `desktop.rs`.

## Riscos de compilação (resolvidos na Fase 0 — ver topo)
1. **nostr-sdk 0.37** (`chat.rs`): `UnwrappedGift::from_gift_wrap`, `fetch_events(vec![filter], …)`, `send_private_msg(to, text, Vec::<Tag>::new())` — assinaturas chutadas.
2. **librqbit 8** (`torrent.rs`): API de `Session`/`add_torrent`.
3. **async-imap 0.10 + async-native-tls**, `lettre` features TLS (`mail.rs`).
4. **tauri 2 unstable**: `WebviewBuilder`, `.on_navigation`, `.on_page_load`, `.proxy_url`, `.incognito`, `Window::add_child`; `emit_to`.
5. `lopdf 0.34`, `rusqlite 0.32` (bundled compila C: precisa de toolchain), `reqwest 0.12` features `socks`/`stream`.
6. Feature flags: `default = ["nostr","torrent","mail"]` — se uma crate pesada travar, desligue para isolar.
Estratégia: `cargo check --no-default-features` primeiro, depois habilitar uma feature por vez.

## Inconsistências do protótipo ainda a resolver
Nomes duplicados entre patches (ver APP-CATALOG); fluxo falso de conexão por telefone/SMS; tela de bloqueio que aceita qualquer senha; Wi‑Fi/Bluetooth/CPU/temperatura simulados; paleta (a final é azul‑acinzentada — ver DESIGN-SYSTEM).

## Bugs já corrigidos (não reintroduzir)
snippet de busca em notas (índice byte vs char); minimizar em wm.js; `pdf_prepare` agora usa `scoped`; nota do Tor honesta para `IsTor:false/None`; argumentos camelCase nos invokes.
