#!/bin/bash
# Teste de ponta a ponta do app do Elo para Android (decisão #212) com um Android de verdade — o emulador ou um celular
# ligado por cabo (adb) — e o Excalibur real do autoteste. O passo "Elo › app Android no emulador" do autoteste abre o
# QR e grava o convite num arquivo; este script lê o convite, abre o app com ele (como a página do QR faria), e depois
# posta uma notificação, uma conversa e compartilha um texto no Android, enquanto o autoteste confere tudo no Excalibur.
#
# Uso: tools/elo-android-teste.sh   (com o emulador ligado ou o celular conectado; compila e instala o APK antes)
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
ADB="$(command -v adb || echo "${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb")"
"$ADB" get-state >/dev/null 2>&1 || { echo "nenhum Android conectado (emulador ou celular com Depuração USB)"; exit 2; }
PKG=org.excalibur.elo
LOG="$(mktemp -t elo-android-teste)"

echo "→ app"
"$RAIZ/tools/elo-android.sh" >/dev/null
"$ADB" install -r "$RAIZ/celular/android/build/Elo.apk" >/dev/null
"$ADB" shell pm clear "$PKG" >/dev/null                      # começa sem pareamento
"$ADB" shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS
"$ADB" shell cmd notification allow_listener "$PKG/$PKG.Notificacoes"
"$ADB" shell am start -n "$PKG/.MainActivity" >/dev/null

echo "→ autoteste (passo do emulador) em segundo plano; registro em $LOG"
ANTES="$(ls -d /tmp/exc-selftest.* 2>/dev/null | sort || true)"
(cd "$RAIZ" && EXC_SELFTEST_SO=emulador tools/selftest.sh > "$LOG" 2>&1) &
AUTO=$!
espera() { # espera o arquivo $1 aparecer no HOME do autoteste (até $2 segundos)
  for _ in $(seq 1 "$2"); do
    for d in $(ls -d /tmp/exc-selftest.* 2>/dev/null); do
      case "$ANTES" in *"$d"*) continue ;; esac
      [ -f "$d/elo-$1.txt" ] && { echo "$d"; return 0; }
    done
    kill -0 "$AUTO" 2>/dev/null || { echo "o autoteste terminou antes de: $1" >&2; tail -5 "$LOG" >&2; return 1; }
    sleep 1
  done
  echo "tempo esgotado esperando: $1" >&2; return 1
}

D="$(espera convite 600)"   # a primeira compilação do autoteste pode levar minutos
URI="$(cat "$D/elo-convite.txt")"
HOSTPORTA="$(echo "$URI" | sed -E 's#^http://([^/]+)/.*#\1#')"
S="$(echo "$URI" | sed -E 's#.*[#&]s=([^&]+).*#\1#')"; K="$(echo "$URI" | sed -E 's#.*[#&]k=([^&]+).*#\1#')"
echo "→ pareando com $HOSTPORTA pelo link do app"
"$ADB" shell "am start -a android.intent.action.VIEW -d 'excalibur-elo://parear?h=$HOSTPORTA&s=$S&k=$K' $PKG" >/dev/null

espera fase2 120 >/dev/null
echo "→ notificação, conversa e texto compartilhado no Android"
"$ADB" shell "cmd notification post -S bigtext -t 'Teste do Elo' elo-teste-1 'Corpo da notificação de teste'" >/dev/null
"$ADB" shell "cmd notification post -S messaging --conversation 'Bia' --message 'Bia:Oi do emulador' elo-teste-2 'Oi do emulador'" >/dev/null
"$ADB" shell "am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT do-celular-456 -n $PKG/.Compartilhar" >/dev/null

espera fim 120 >/dev/null
if "$ADB" shell dumpsys notification --noredact | grep -q "Texto do computador copiado"; then
  echo "ok: o texto do Excalibur chegou à área de transferência do Android (aviso na tela)"
else
  echo "FALHA: o aviso de texto copiado não apareceu no Android"; FALHOU=1
fi
wait "$AUTO" || true
grep SELFTEST "$LOG" | cut -c1-400
grep -q "SELFTEST RESUMO .* 0 falha" "$LOG" && [ -z "${FALHOU:-}" ]
