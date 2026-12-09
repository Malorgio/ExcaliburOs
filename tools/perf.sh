#!/bin/bash
# Mede o Excalibur de release num HOME temporário (não toca seus dados) e imprime uma linha para docs/PERF.md:
#   boot  = do início do processo até a Dock e a barra desenhadas (marca "dock" de system::perf_mark)
#   RAM   = RSS do processo + processos do WebKit que surgiram com ele (WebContent, Networking, GPU)
#   CPU   = média em REPOUSO de todos esses processos (tempo de CPU gasto / tempo de parede)
# Uso: tools/perf.sh [--sem-build] [--rodadas N] [--repouso S] [--apps]
#   --ram: RAM total com 15 apps abertos, minimizados e fechados
#   --apps: em vez de RAM/CPU, mede a abertura de cada app (frio = primeiro import(); quente = já carregado)
#   --app CAMINHO/Excalibur.app: mede o app empacotado por tools/empacotar.sh (não compila); a coluna "binário" passa a
#     ser o tamanho do .app inteiro, com o motor do Escritório
# Limite: processos do WebKit são atribuídos por "surgiram depois que o app abriu"; feche Safari e outros apps
# que usam WebKit durante a medição. A janela do Excalibur aparece na tela enquanto mede.
set -euo pipefail
cd "$(dirname "$0")/../src-tauri"
RODADAS=3; REPOUSO=60; BUILD=1; APPS=0; RAM=0; PACOTE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --app) PACOTE="$2"; BUILD=0; shift ;;
    --sem-build) BUILD=0 ;;
    --rodadas) RODADAS="$2"; shift ;;
    --repouso) REPOUSO="$2"; shift ;;
    --apps) APPS=1 ;;
    --ram) RAM=1 ;;
  esac; shift
done
[ "$BUILD" = 1 ] && cargo build --release --features custom-protocol >/dev/null 2>&1
BIN=target/release/excalibur
case "$PACOTE" in /*|"") ;; *) PACOTE="$OLDPWD/$PACOTE" ;; esac # relativo a onde o script foi chamado (antes do cd)
[ -n "$PACOTE" ] && BIN="$PACOTE/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$PACOTE/Contents/Info.plist")"
[ -x "$BIN" ] || { echo "binário não encontrado: $BIN (rode sem --sem-build, ou confira o caminho de --app)"; exit 1; }
tamanho_mb() { # do binário, ou do .app inteiro com --app
  if [ -n "$PACOTE" ]; then du -sm "$PACOTE" | cut -f1; else echo $(($(stat -f %z "$BIN") / 1024 / 1024)); fi
}

if [ "$APPS" = 1 ]; then
  T=$(mktemp -d /tmp/exc-perf.XXXX); LOG="$T/saida.log"
  HOME="$T" EXCALIBUR_PERF=apps "$BIN" >"$LOG" 2>&1 &
  APP=$!
  for _ in $(seq 1 900); do grep -q "^PERF apps-fim" "$LOG" && break; sleep 0.2; done
  kill "$APP" 2>/dev/null || true; wait "$APP" 2>/dev/null || true
  echo "| app | abrir a frio (1º import) | abrir já carregado |"
  echo "|---|---|---|"
  awk '/^PERF frio-/ { sub("frio-", "", $2); f[$2] = $3; ordem[++n] = $2 } /^PERF quente-/ { sub("quente-", "", $2); q[$2] = $3 }
       END { for (i = 1; i <= n; i++) { a = ordem[i]; printf "| %s | %s ms | %s ms |\n", a, f[a], q[a] } }' "$LOG"
  rm -rf "$T"
  exit 0
fi

webkit() { ps -axo pid=,comm= | awk '/com\.apple\.WebKit\./ {print $1}' | sort; }
segundos() { # tempo de CPU acumulado (ps -o time=) somado para uma lista de pids → segundos
  local total=0 t
  for p in "$@"; do
    t=$(ps -o time= -p "$p" 2>/dev/null | tr -d ' ') || continue
    [ -z "$t" ] && continue
    total=$(awk -v a="$total" -v t="$t" 'BEGIN { n = split(t, x, ":"); s = 0; for (i = 1; i <= n; i++) s = s * 60 + x[i]; printf "%.2f", a + s }')
  done
  echo "$total"
}
rss_mb() { local kb=0 r; for p in "$@"; do r=$(ps -o rss= -p "$p" 2>/dev/null | tr -d ' ') || continue; kb=$((kb + ${r:-0})); done; echo $((kb / 1024)); }

if [ "$RAM" = 1 ]; then
  T=$(mktemp -d /tmp/exc-perf.XXXX); LOG="$T/saida.log"; antes=$(webkit)
  HOME="$T" EXCALIBUR_PERF=ram "$BIN" >"$LOG" 2>&1 &
  APP=$!
  echo "| etapa | RAM com WebKit |"; echo "|---|---|"
  for e in ram-base ram-abertos ram-minimizados ram-fechados; do
    for _ in $(seq 1 600); do grep -q "^PERF $e " "$LOG" && break; sleep 0.5; done
    grep -q "^PERF $e " "$LOG" || { echo "a etapa $e não chegou"; break; }
    sleep 3; novos=$(comm -13 <(echo "$antes") <(webkit) | tr '\n' ' ')
    # shellcheck disable=SC2086
    echo "| ${e#ram-} | $(rss_mb $APP $novos) MB |"
  done
  kill "$APP" 2>/dev/null || true; wait "$APP" 2>/dev/null || true; rm -rf "$T"
  exit 0
fi

echo "| data | binário | boot até a Dock | RAM do app | RAM com WebKit | CPU em repouso (${REPOUSO} s) |"
for r in $(seq 1 "$RODADAS"); do
  T=$(mktemp -d /tmp/exc-perf.XXXX)
  antes=$(webkit)
  LOG="$T/saida.log"
  HOME="$T" EXCALIBUR_PERF=1 "$BIN" >"$LOG" 2>&1 &
  APP=$!
  for _ in $(seq 1 600); do grep -q "^PERF dock" "$LOG" && break; sleep 0.1; done
  boot=$(awk '/^PERF dock/ {print $3; exit}' "$LOG")
  sleep 10 # assentar
  novos=$(comm -13 <(echo "$antes") <(webkit) | tr '\n' ' ')
  # shellcheck disable=SC2086
  ram_app=$(rss_mb $APP); ram_tudo=$(rss_mb $APP $novos)
  # shellcheck disable=SC2086
  c0=$(segundos $APP $novos); sleep "$REPOUSO"
  # shellcheck disable=SC2086
  c1=$(segundos $APP $novos)
  cpu=$(awk -v a="$c0" -v b="$c1" -v s="$REPOUSO" 'BEGIN { printf "%.2f", (b - a) / s * 100 }')
  echo "| $(date +%F) | $(tamanho_mb) MB | ${boot:-?} ms | ${ram_app} MB | ${ram_tudo} MB | ${cpu} % |"
  kill "$APP" 2>/dev/null || true; wait "$APP" 2>/dev/null || true
  rm -rf "$T"
  sleep 3
done
