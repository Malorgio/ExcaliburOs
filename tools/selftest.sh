#!/bin/sh
# Autoteste de ponta a ponta no app Tauri real, num HOME temporário (não toca seus dados).
# Requer: Ollama rodando (ollama serve) com algum modelo, e rede para abrir https://example.com.
set -eu
cd "$(dirname "$0")/../src-tauri"
CARGO_TARGET_DIR=target/selftest cargo build --features selftest
T=$(mktemp -d /tmp/exc-selftest.XXXX)
echo "HOME temporário: $T"
HOME="$T" ./target/selftest/debug/excalibur 2>&1 | grep -E "SELFTEST|panicked"
