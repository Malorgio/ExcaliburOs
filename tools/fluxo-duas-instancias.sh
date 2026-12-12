#!/bin/sh
# Fluxo compartilhado em duas instâncias do app real, cada uma com o seu HOME temporário (decisão #233).
# As duas falam pela rede deste computador: o quadro vai pelo transporte do Arauto; aqui só se copiam os recados do
# teste (convite e resumos para comparar). Sai 0 só se os dois lados passarem.
# Não prova: duas máquinas, Wi‑Fi de verdade, firewall ou roteador que isola os aparelhos.
set -eu
cd "$(dirname "$0")/../src-tauri"
CARGO_TARGET_DIR=target/selftest cargo build --features selftest
T=$(mktemp -d /tmp/exc-duas.XXXX)
echo "HOMEs temporários: $T/a e $T/b"
mkdir -p "$T/a/Documents/duas" "$T/b/Documents/duas"
BIN="$PWD/target/selftest/debug/excalibur"
EXC_DUAS=a HOME="$T/a" "$BIN" > "$T/a.log" 2>&1 & A=$!
EXC_DUAS=b HOME="$T/b" "$BIN" > "$T/b.log" 2>&1 & B=$!
trap 'kill $A $B 2>/dev/null || true' EXIT INT TERM
levar() { # $1 = papel que escreveu, $2 = o outro
  for f in "$T/$1/Documents/duas/$1-"*.json; do
    [ -f "$f" ] || continue
    d="$T/$2/Documents/duas/$(basename "$f")"
    cmp -s "$f" "$d" 2>/dev/null || { cp "$f" "$d.tmp" && mv "$d.tmp" "$d"; }
  done
}
N=0
while kill -0 $A 2>/dev/null || kill -0 $B 2>/dev/null; do
  levar a b; levar b a
  N=$((N + 1)); [ $N -gt 3000 ] && { echo "passou de 10 minutos"; break; }
  sleep 0.2
done
RA=0; RB=0
kill -0 $A 2>/dev/null && RA=1 || wait $A || RA=$?
kill -0 $B 2>/dev/null && RB=1 || wait $B || RB=$?
for p in a b; do echo "== $p"; grep -E "SELFTEST|panicked" "$T/$p.log" || echo "sem relatório; veja $T/$p.log"; done
for p in a b; do grep -q "SELFTEST RESUMO 8 ok, 0 falha" "$T/$p.log" || { echo "FALHOU ($p)"; exit 1; }; done
[ $RA -eq 0 ] && [ $RB -eq 0 ] && echo "DUAS INSTÂNCIAS OK"
