# Desempenho medido

Números de `tools/perf.sh` (binário de release num HOME temporário; a janela abre na tela). Nada aqui é estimado.
**Como reproduzir:** `tools/perf.sh --rodadas 3` (compila o release antes; `--sem-build` reaproveita).

- **boot** = do início do processo até a Dock e a barra desenhadas (marca `perf_mark("dock")`, só impressa com `EXCALIBUR_PERF=1`).
- **RAM do app** = RSS do processo `excalibur`. **RAM com WebKit** = ele + os processos `com.apple.WebKit.*` que surgiram com
  ele (WebContent, Networking, GPU). RSS conta páginas compartilhadas: é um teto, não o custo exclusivo.
- **CPU em repouso** = tempo de CPU de todos esses processos ÷ 60 s, sem tocar no app (Dock + Avalon na tela inicial).

## Linha de base (2026-12-02, commit após `d7c0310`, MacBook macOS 27.2 arm64)

| data | binário | boot até a Dock | RAM do app | RAM com WebKit | CPU em repouso (60 s) |
|---|---|---|---|---|---|
| 2026-12-02 | 13 MB | 577 ms | 111 MB | 205 MB | 0.98 % |
| 2026-12-02 | 13 MB | 489 ms | 114 MB | 235 MB | 2.07 % |
| 2026-12-02 | 13 MB | 543 ms | 111 MB | 209 MB | 1.88 % |

Mediana: **boot 543 ms · RAM com WebKit 209 MB · CPU em repouso 1,9 %**. Metas do README: boot < 1,5 s (ok),
RAM total < 300 MB (ok), CPU em repouso < 1 % (**não atingida** — a bandeja e o `get_stats` acordam o app a cada 6–20 s;
ver `AUDIT.md` §2.2).

## Depois de cortar a bandeja (2026-12-02)

Bandeja a cada 60 s e só com o Excalibur visível e em foco (antes: 20 s, sempre); dispositivo Wi‑Fi lido uma vez;
Bluetooth (`system_profiler`) no máximo a cada 5 min; `get_stats` a cada 15 s (antes 6 s).

| data | binário | boot até a Dock | RAM do app | RAM com WebKit | CPU em repouso (60 s) |
|---|---|---|---|---|---|
| 2026-12-02 | 13 MB | 562 ms | 118 MB | 205 MB | 0.95 % |
| 2026-12-02 | 13 MB | 476 ms | 111 MB | 225 MB | 1.65 % |
| 2026-12-02 | 13 MB | 421 ms | 106 MB | 193 MB | 0.87 % |

Mediana: **boot 476 ms · RAM com WebKit 205 MB · CPU em repouso 0,95 %** (antes 1,88 %): meta de < 1 % atingida na
mediana, ainda não em todas as rodadas.

## Abrir um app (2026-12-03, release, CSS por app)
Comando: `tools/perf.sh --apps` (HOME temporário, `EXCALIBUR_PERF=apps`; o módulo `dev/perf-apps.js` só carrega nesse modo).
Tempo = da chamada `wm.open` até o `mount` terminar e a janela ser desenhada (dois quadros). **Frio** = primeiro `import()` do
módulo + CSS do app; **já carregado** = fechar e abrir de novo. Não inclui dados do usuário (HOME vazio): um app com muitos
itens leva mais.

| app | abrir a frio (1º import) | abrir já carregado |
|---|---|---|
| notes | 99 ms | 61 ms |
| files | 47 ms | 40 ms |
| agenda | 60 ms | 47 ms |
| fluxo | 44 ms | 46 ms |
| expenses | 58 ms | 46 ms |
| office | 40 ms | 30 ms |
| library | 43 ms | 46 ms |
| mail | 59 ms | 47 ms |
| chat | 43 ms | 46 ms |
| chess | 49 ms | 53 ms |
| elo | 41 ms | 46 ms |
| hub | 43 ms | 45 ms |
| settings | 58 ms | 45 ms |
| apps | 69 ms | 53 ms |
| player | 57 ms | 46 ms |

Metas do ROADMAP: < 400 ms a frio e < 150 ms já carregado — **cumpridas em todos os 15 apps medidos** (pior caso: Notas, 99 ms a frio).

## RAM com 15 apps abertos (2026-12-03)

Comando: `tools/perf.sh --ram` (release, HOME temporário, uma leitura por etapa; inclui os processos do WebKit).

| etapa | 1ª rodada | 2ª rodada |
|---|---|---|
| base (mesa e Dock) | 195 MB | 194 MB |
| 15 apps abertos | 272 MB | 267 MB |
| os mesmos, minimizados por 30 s | 273 MB | 266 MB |
| todos fechados há 60 s | 286 MB | 273 MB |

Fechar os 15 apps **não devolveu memória** ao sistema em nenhuma das rodadas, então suspender apps parados (que liberaria no máximo
o mesmo que fechar) também não devolveria. Os 15 juntos custam 73–77 MB. Limite: HOME vazio; apps com muitos dados não foram medidos.

## Fluxo com quadro grande (2026-12-03)

Consultas de contagem por cartão ao abrir um quadro, em SQLite na memória com o esquema real (~5 comentários, 2 anexos e 2 checklists
por cartão). Não inclui desenhar a tela.

| cartões | sem índices | com os 4 índices |
|---|---|---|
| 500 | 131 ms | 2,5 ms |
| 1000 | 534 ms | 5 ms |

## Tamanho do binário (2026-12-03, macOS arm64, release)

| build | tamanho |
|---|---|
| completo | 14,2 MB |
| leve (`--no-default-features`: sem e-mail, torrent, Nostr e Monaco) | 9,3 MB |

O Monaco ocupa 11,3 MB em disco, mas só 2,3 MB dentro do binário (o Tauri comprime a interface).

## Estúdio › Página (2026-12-04)

Matéria única de 45.600 palavras em 51 páginas, medida no Chromium da prévia com `performance.now()` (5 rodadas, com o autoteste rodando ao lado).
Não mede o WebKit do app nem memória.

| operação | tempo |
|---|---|
| recompor a matéria inteira (a cada tecla) | 73–78 ms (166 ms na primeira) |
| redesenhar a tela | 0,9–3,5 ms |
| guardar um passo do histórico | 0,1 ms |

## Hub › Marketing (2026-12-05)

Contagem de um segmento (origem = site E (domínio começa com d1 OU não abriu nenhum e-mail)) sobre 50 mil leads em SQLite na memória:
**64 ms** (`cargo test cinquenta_mil_leads_contam_rapido -- --nocapture`, M1). O teste falha acima de 3 s. A contagem roda 250 ms depois da última mudança na regra.

## Altura do cromo da janela maximizada (2026-12-06, decisão #117)

Distância do alto da tela até o começo do conteúdo, com a janela maximizada, medida pelo passo "Janela maximizada" do
autoteste (`tools/selftest.sh`, janela de 1280×800 pt, `getBoundingClientRect`). "Antes" é a faixa da Albion mais o cromo
da mesma janela sem maximizar, que era o que a janela maximizada empilhava até a #117.

| janela | antes | depois |
|---|---|---|
| Notas (faixa, barra da janela, barra da nota) | 118 px | 28 px (a barra da nota sobe para a barra da janela, que é a faixa) |
| Avalon (faixa, barra da janela, abas, endereço) | 149 px | 65 px (faixa com título e –/▢/× + uma linha de abas e endereço) |
| Avalon em modo foco (⌃⌘F) | — | 0 px (o cromo volta ao encostar o ponteiro na borda de cima) |

## Miniplayer do Taliesin (2026-12-13, decisão #256)

Aberto, custa **cerca de 36 MB** de RSS: um processo WebContent a mais (o do resto da interface ficou em 62 MB). Medido com
`ps -axo pid=,rss=,comm=` a cada 0,4 s durante `EXC_SELFTEST_SO="Taliesin: miniplayer" tools/selftest.sh` (compilação de teste, M1),
nas duas vezes em que ele abriu; na primeira, o processo sumiu depois de fechar. Sem miniplayer aberto não existe processo.
CPU não medida.

## Ainda não medido
A Mesa (#220) entra no boot depois da Avalon (módulo, CSS, um `fs_list` e um observador da pasta, sem timer): o custo em RAM e tempo não foi medido.

Abrir apps com muitos dados na tela (Livreiro com centenas de livros, desenho de quadros grandes do Fluxo), RAM com dados reais, boot e RAM do build leve.
