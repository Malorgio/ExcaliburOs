#!/bin/sh
# Autoteste de ponta a ponta no app Tauri real, num HOME temporário (não toca seus dados).
# Requer: Ollama rodando (ollama serve) com algum modelo, e rede para abrir https://example.com.
set -eu
cd "$(dirname "$0")/../src-tauri"
# --leve: testa o build sem e-mail, torrent, Nostr e Monaco (os passos desses apps falham, é o esperado)
LEVE=""; [ "${1:-}" = "--leve" ] && LEVE="--no-default-features"
CARGO_TARGET_DIR=target/selftest cargo build $LEVE --features selftest
T=$(mktemp -d /tmp/exc-selftest.XXXX)
echo "HOME temporário: $T"
# vídeo de amostra do próprio macOS para o passo de vídeo do Taliesin (H.264/MP4)
AMOSTRA="/System/Library/PrivateFrameworks/SiriUI.framework/Versions/A/Resources/Siri - 480 x 250 (Dark).mp4"
if [ -f "$AMOSTRA" ]; then mkdir -p "$T/Movies" "$T/Documents/escopo" && cp "$AMOSTRA" "$T/Movies/amostra.mp4" && cp "$AMOSTRA" "$T/Documents/escopo/fechado.mp4" \
  && printf '1\n00:00:00,000 --> 00:00:30,000\nLegenda do autoteste\n\n' > "$T/Movies/amostra.srt"; fi
# dois vídeos longos e pesados (índice no fim e no começo): o travamento em poucos segundos só aparece com arquivo grande (#218)
if command -v swift >/dev/null; then for m in fim inicio; do swift -suppress-warnings ../tools/video-longo.swift "$T/Documents/escopo/longo-$m.mp4" 40 $m || echo "aviso: não consegui gerar o vídeo longo"; done; rm -f "$T/Documents/escopo/"*.sb-*; fi
# MKV (H.264 + AAC) feito da mesma amostra, para o passo de conversão do Taliesin (decisão #114)
if [ -f "$T/Movies/amostra.mp4" ]; then
  python3 -c "import wave,struct,math;w=wave.open('$T/tom.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(44100);w.writeframes(b''.join(struct.pack('<h',int(8000*math.sin(i*0.06))) for i in range(44100*3)));w.close()" \
    && afconvert -f m4af -d aac "$T/tom.wav" "$T/tom.m4a" \
    && python3 "$(pwd)/../tools/mkv-amostra.py" "$T/Movies/amostra.mp4" "$T/tom.m4a" "$T/Movies/Filme do Autoteste.mkv" >/dev/null \
    && rm -f "$T/tom.wav" "$T/tom.m4a" || echo "aviso: não consegui montar o MKV de amostra"
fi
# EPUB mínimo (EPUB 3, dois capítulos) para o passo do Livreiro
E="$T/epub-src"; mkdir -p "$E/META-INF" "$E/OEBPS" "$T/Documents/Livros"
printf 'application/epub+zip' > "$E/mimetype"
cat > "$E/META-INF/container.xml" <<'X'
<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>
X
cat > "$E/OEBPS/content.opf" <<'X'
<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">excalibur-autoteste</dc:identifier><dc:title>O Livro do Autoteste</dc:title><dc:creator>Merlim</dc:creator><dc:language>pt-BR</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>
X
cat > "$E/OEBPS/nav.xhtml" <<'X'
<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Sumário</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">A espada</a></li><li><a href="c2.xhtml">O lago</a></li></ol></nav></body></html>
X
cat > "$E/OEBPS/c1.xhtml" <<'X'
<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>A espada</title></head><body><h1>A espada</h1><p>Quem tirar esta espada da pedra será o rei legítimo de toda a Bretanha.</p></body></html>
X
cat > "$E/OEBPS/c2.xhtml" <<'X'
<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>O lago</title></head><body><h1>O lago</h1><p>A Dama do Lago guardou a lâmina.</p></body></html>
X
(cd "$E" && zip -X0q "$T/Documents/Livros/autoteste.epub" mimetype && zip -Xrq9 "$T/Documents/Livros/autoteste.epub" META-INF OEBPS)
# torrent local de um arquivo que JÁ está em Downloads/Excalibur: o app confere as peças e chega a 100% sem rede
mkdir -p "$T/Downloads/Excalibur" && head -c 98304 /dev/urandom > "$T/Downloads/Excalibur/autoteste.bin"
/usr/bin/python3 -I - "$T/Downloads/Excalibur/autoteste.bin" "$T/Downloads/autoteste.torrent" <<'PY'
import sys, hashlib
dados = open(sys.argv[1], "rb").read(); peca = 16384
def b(x):
    if isinstance(x, int): return b"i%de" % x
    if isinstance(x, bytes): return b"%d:%s" % (len(x), x)
    if isinstance(x, str): return b(x.encode())
    if isinstance(x, dict): return b"d" + b"".join(b(k) + b(v) for k, v in sorted(x.items())) + b"e"
pecas = b"".join(hashlib.sha1(dados[i:i + peca]).digest() for i in range(0, len(dados), peca))
info = {"name": "autoteste.bin", "length": len(dados), "piece length": peca, "pieces": pecas, "private": 1}
open(sys.argv[2], "wb").write(b({"info": info, "created by": "Excalibur autoteste"}))
PY
# motor UCI falso para o passo do Gambito (não depende do Stockfish instalado)
printf '#!/bin/sh\nwhile read l; do case "$l" in uci) echo "id name Falso"; echo uciok;; isready) echo readyok;; go*) echo "info depth 1 score cp 10 pv e7e5"; echo "bestmove e7e5";; quit) exit 0;; esac; done\n' > "$T/motor-falso.sh" && chmod +x "$T/motor-falso.sh"
EXCALIBUR_STOCKFISH="$T/motor-falso.sh" HOME="$T" ./target/selftest/debug/excalibur 2>&1 | grep -E "SELFTEST|panicked"
