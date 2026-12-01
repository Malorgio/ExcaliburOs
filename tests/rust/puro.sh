#!/bin/sh
# Compila e testa o núcleo puro (sha, totp, gerador, força, modelo, sentinela, csv) só com rustc.
set -e
cd "$(dirname "$0")"
out="${TMPDIR:-/tmp}/bainha-puro"
rustc --edition 2021 --cfg puro --test -D warnings puro.rs -o "$out"
"$out" "$@"
