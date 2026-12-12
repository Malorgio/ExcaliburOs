#!/bin/bash
# Prepara o Tor para ir dentro do Excalibur.app (decisão #210), a partir do Tor instalado neste Mac (Homebrew).
#   src-tauri/binaries/tor-<alvo>          o executável, com as bibliotecas apontando para Contents/Frameworks
#   src-tauri/binaries/tor-libs/*.dylib    libevent, OpenSSL (libssl + libcrypto) e libscrypt, que o Tor usa
#   src-tauri/binaries/tor-dados/          geoip, geoip6 e as licenças (vão para Contents/Resources/tor-dados)
#   src-tauri/binaries/tauri.tor.conf.json a configuração extra que o tools/empacotar.sh passa ao `cargo tauri build`
# Nada disso vai para o git (src-tauri/binaries/ está no .gitignore). Sem Tor instalado, sai com código 2 e o
# empacotar segue sem ele (o app volta a procurar o Tor do sistema, como antes).
# Uso: tools/embutir-tor.sh [alvo do Rust; padrão: o do host]
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
ALVO="${1:-$(rustc -vV | sed -n 's/^host: //p')}"
TOR="$(command -v tor || true)"
[ -n "$TOR" ] || { echo "aviso: Tor não instalado (brew install tor); o pacote sai sem o Tor embutido"; exit 2; }
TOR="$(readlink -f "$TOR")"
CELLAR="$(cd "$(dirname "$TOR")/.." && pwd)"
B="$RAIZ/src-tauri/binaries"
rm -rf "$B/tor-libs" "$B/tor-dados"; mkdir -p "$B/tor-libs" "$B/tor-dados"
EXE="$B/tor-$ALVO"
cp -f "$TOR" "$EXE"; chmod 755 "$EXE"

# Bibliotecas fora do sistema (as de /usr/lib e /System já existem em qualquer Mac), uma volta por nível de dependência.
fora() { otool -L "$1" | tail -n +2 | awk '{print $1}' | grep -vE '^(/usr/lib/|/System/|@)' || true; }
fila=("$EXE")
while [ ${#fila[@]} -gt 0 ]; do
  atual="${fila[0]}"; fila=("${fila[@]:1}")
  for dep in $(fora "$atual"); do
    nome="$(basename "$dep")"
    if [ ! -f "$B/tor-libs/$nome" ]; then
      cp -f "$dep" "$B/tor-libs/$nome"; chmod 644 "$B/tor-libs/$nome"
      install_name_tool -id "@rpath/$nome" "$B/tor-libs/$nome" 2>/dev/null
      fila+=("$B/tor-libs/$nome")
    fi
    if [ "$atual" = "$EXE" ]; then novo="@executable_path/../Frameworks/$nome"; else novo="@loader_path/$nome"; fi
    install_name_tool -change "$dep" "$novo" "$atual" 2>/dev/null
  done
done
# install_name_tool invalida a assinatura: assina de novo (ad hoc); o Tauri assina outra vez com o Developer ID, se houver
for f in "$B"/tor-libs/*.dylib "$EXE"; do codesign --force -s - "$f" 2>/dev/null; done
for f in "$B"/tor-libs/*.dylib "$EXE"; do
  [ -z "$(fora "$f")" ] || { echo "ainda aponta para fora do pacote: $f"; fora "$f"; exit 1; }
done

cp -f "$CELLAR/share/tor/geoip" "$CELLAR/share/tor/geoip6" "$B/tor-dados/" 2>/dev/null || echo "aviso: sem geoip (o Tor roda, só não sabe o país dos relés)"
cp -f "$CELLAR/LICENSE" "$B/tor-dados/LICENSE-tor"
# licença de cada biblioteca copiada: a pasta de origem (…/opt/<pacote>/lib) diz de que pacote ela veio
for dep in $(otool -L "$TOR" | awk 'NR>1 {print $1}' | grep -vE '^(/usr/lib/|/System/|@)'); do
  d="$(cd "$(dirname "$dep")/.." && pwd)"; nome="$(basename "$d")"
  for l in LICENSE LICENSE.txt COPYING; do [ -f "$d/$l" ] && cp -f "$d/$l" "$B/tor-dados/LICENSE-$nome" && break; done
done

LIBS=$(cd "$B/tor-libs" && for f in *.dylib; do printf '"binaries/tor-libs/%s", ' "$f"; done | sed 's/, $//')
cat > "$B/tauri.tor.conf.json" <<EOF
{
  "bundle": {
    "externalBin": ["binaries/excalibur-escritorio", "binaries/tor"],
    "resources": { "binaries/tor-dados/": "tor-dados/" },
    "macOS": { "frameworks": [$LIBS] }
  }
}
EOF
VER="$(DYLD_LIBRARY_PATH="$B/tor-libs" "$EXE" --version 2>/dev/null | head -1 || true)"
[ -n "$VER" ] || { echo "o tor copiado não roda: $EXE"; exit 1; }
echo "ok: $VER · $(ls "$B/tor-libs" | wc -l | tr -d ' ') bibliotecas · $(du -sh "$B/tor-libs" "$EXE" | awk '{s=s $1 " "} END {print s}')"
