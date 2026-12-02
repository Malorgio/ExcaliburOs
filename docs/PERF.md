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

## Ainda não medido
RAM com vários apps abertos, abrir um app (primeiro `import()` e já carregado), build `--no-default-features`.
