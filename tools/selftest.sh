#!/bin/sh
# Autoteste de ponta a ponta no app Tauri real, num HOME temporário (não toca seus dados).
# Requer: Ollama rodando (ollama serve) com algum modelo, e rede para abrir https://example.com.
set -eu
cd "$(dirname "$0")/../src-tauri"
CARGO_TARGET_DIR=target/selftest cargo build --features selftest
T=$(mktemp -d /tmp/exc-selftest.XXXX)
echo "HOME temporário: $T"
# vídeo de amostra do próprio macOS para o passo de vídeo do Taliesin (H.264/MP4)
AMOSTRA="/System/Library/PrivateFrameworks/SiriUI.framework/Versions/A/Resources/Siri - 480 x 250 (Dark).mp4"
if [ -f "$AMOSTRA" ]; then mkdir -p "$T/Movies/escopo" && cp "$AMOSTRA" "$T/Movies/amostra.mp4" && cp "$AMOSTRA" "$T/Movies/escopo/fechado.mp4"; fi
# motor UCI falso para o passo do Gambito (não depende do Stockfish instalado)
printf '#!/bin/sh\nwhile read l; do case "$l" in uci) echo "id name Falso"; echo uciok;; isready) echo readyok;; go*) echo "info depth 1 score cp 10 pv e7e5"; echo "bestmove e7e5";; quit) exit 0;; esac; done\n' > "$T/motor-falso.sh" && chmod +x "$T/motor-falso.sh"
EXCALIBUR_STOCKFISH="$T/motor-falso.sh" HOME="$T" ./target/selftest/debug/excalibur 2>&1 | grep -E "SELFTEST|panicked"
