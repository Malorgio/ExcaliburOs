#!/bin/bash
# Empacota o Excalibur para distribuir: .app com o motor do Escritório dentro (decisão #142), assinado, notarizado e
# num .dmg (decisão #143).
#   1. compila motor-escritorio em release;
#   2. copia para src-tauri/binaries/excalibur-escritorio-<alvo>, o nome que o Tauri exige em `externalBin`;
#   3. roda `cargo tauri build` com src-tauri/tauri.dist.conf.json mesclado ao tauri.conf.json;
#   3b. prepara o Tor embutido (tools/embutir-tor.sh, decisão #210), se houver Tor instalado;
#   3c. compila o app do Elo para Android (tools/elo-android.sh, decisão #212), se houver JDK e Android SDK;
#   4. confere o pacote: motor e Tor dentro, assinatura válida e, se houve notarização, Gatekeeper e carimbo.
# O Tauri tira o sufixo do alvo e põe o motor em Excalibur.app/Contents/MacOS/excalibur-escritorio, ao lado do
# executável, que é onde `escritorio::achar()` procura. O `externalBin` fica fora do tauri.conf.json de propósito: o
# tauri-build falha se o arquivo não existir, e isso quebraria `cargo check`/`cargo test` de quem nunca compilou o motor.
#
# Assinatura (lida pelo próprio Tauri, que assina o app e o motor com o Hardened Runtime e o Entitlements.plist):
#   APPLE_SIGNING_IDENTITY="Developer ID Application: Nome (EQUIPE)"   certificado já no Keychain
#   sem APPLE_SIGNING_IDENTITY → assinatura ad hoc ("-"): roda neste Mac, mas o Gatekeeper recusa em outro
# Notarização (opcional; só com Developer ID). Use uma das duas formas:
#   APPLE_API_KEY=<id da chave>  APPLE_API_ISSUER=<emissor>  APPLE_API_KEY_PATH=<arquivo .p8>   (App Store Connect)
#   APPLE_ID=<e-mail>  APPLE_PASSWORD=<senha de app>  APPLE_TEAM_ID=<equipe>
# Nenhum desses valores fica no repositório nem em log: só no ambiente de quem empacota (ou nos segredos da CI).
#
# Uso: tools/empacotar.sh [argumentos extras do `cargo tauri build`; padrão: --bundles app,dmg]
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
ALVO="${ALVO:-$(rustc -vV | sed -n 's/^host: //p')}"
[ -n "$ALVO" ] || { echo "não consegui descobrir o alvo do Rust (rustc -vV)"; exit 1; }
[ $# -gt 0 ] || set -- --bundles app,dmg

if [ -z "${APPLE_SIGNING_IDENTITY:-}" ]; then
  export APPLE_SIGNING_IDENTITY="-"
  echo "aviso: sem APPLE_SIGNING_IDENTITY, assinatura ad hoc (só para este Mac; sem notarização)"
fi
NOTARIZAR=0
if [ "$APPLE_SIGNING_IDENTITY" != "-" ]; then
  if [ -n "${APPLE_API_KEY:-}" ] && [ -n "${APPLE_API_ISSUER:-}" ] && [ -n "${APPLE_API_KEY_PATH:-}" ]; then NOTARIZAR=1
  elif [ -n "${APPLE_ID:-}" ] && [ -n "${APPLE_PASSWORD:-}" ] && [ -n "${APPLE_TEAM_ID:-}" ]; then NOTARIZAR=1
  else echo "aviso: Developer ID sem credenciais de notarização: o app sai assinado, mas não notarizado"; fi
fi

echo "→ motor do Escritório ($ALVO)"
cargo build --release --manifest-path "$RAIZ/motor-escritorio/Cargo.toml" --target "$ALVO"
MOTOR="${CARGO_TARGET_DIR:-$RAIZ/motor-escritorio/target}/$ALVO/release/excalibur-escritorio"   # respeita CARGO_TARGET_DIR
[ -x "$MOTOR" ] || { echo "motor não encontrado em $MOTOR"; exit 1; }
mkdir -p "$RAIZ/src-tauri/binaries"
cp "$MOTOR" "$RAIZ/src-tauri/binaries/excalibur-escritorio-$ALVO"

echo "→ Tor embutido (decisão #210)"
CONF=tauri.dist.conf.json
TOR_OK=0
if "$RAIZ/tools/embutir-tor.sh" "$ALVO"; then CONF=binaries/tauri.tor.conf.json; TOR_OK=1
else [ $? -eq 2 ] || exit 1; fi   # 2 = Tor não instalado: segue sem ele; outro código = erro de verdade

echo "→ app do Elo para Android (decisão #212)"
if "$RAIZ/tools/elo-android.sh"; then
  # junta o APK aos recursos (Contents/Resources/elo/Elo.apk), que o Elo serve em /elo.apk para o celular baixar
  mkdir -p "$RAIZ/src-tauri/binaries/elo-dados"
  cp -f "$RAIZ/celular/android/build/Elo.apk" "$RAIZ/src-tauri/binaries/elo-dados/Elo.apk"
  python3 - "$RAIZ/src-tauri/$CONF" "$RAIZ/src-tauri/binaries/tauri.pacote.conf.json" <<'PY'
import json, sys
c = json.load(open(sys.argv[1]))
r = c.setdefault("bundle", {}).setdefault("resources", {})
r["binaries/elo-dados/"] = "elo/"
json.dump(c, open(sys.argv[2], "w"), indent=2)
PY
  CONF=binaries/tauri.pacote.conf.json
else [ $? -eq 2 ] || exit 1; echo "aviso: sem JDK ou Android SDK, o pacote sai sem o app do Elo para Android"; fi

echo "→ app"
cd "$RAIZ/src-tauri"
cargo tauri build --target "$ALVO" --config "$CONF" "$@"

PACOTES="${CARGO_TARGET_DIR:-target}/$ALVO/release/bundle"
APP="$PACOTES/macos/Excalibur.app"
[ -d "$APP" ] || { echo "nenhum .app em $PACOTES/macos (o argumento --bundles incluiu 'app'?)"; exit 0; }

if [ "$TOR_OK" = 1 ] && [ "$APPLE_SIGNING_IDENTITY" = "-" ]; then
  # Ad hoc + Hardened Runtime: o macOS não deixa o tor carregar bibliotecas assinadas à parte ("different Team IDs").
  # Com Developer ID tudo tem a mesma equipe e isto não roda. Aqui: tor e bibliotecas ad hoc sem runtime e o app
  # selado de novo, com o mesmo Entitlements.plist e o runtime no executável principal.
  for f in "$APP"/Contents/Frameworks/*.dylib "$APP/Contents/MacOS/tor"; do codesign --force -s - "$f"; done
  codesign --force -s - -o runtime --entitlements "$RAIZ/src-tauri/Entitlements.plist" "$APP"
fi

echo "→ conferindo"
[ -x "$APP/Contents/MacOS/excalibur-escritorio" ] || { echo "o motor não entrou no pacote: $APP/Contents/MacOS"; exit 1; }
codesign --verify --deep --strict "$APP" || { echo "assinatura inválida em $APP"; exit 1; }
codesign --verify --strict "$APP/Contents/MacOS/excalibur-escritorio" || { echo "o motor não está assinado"; exit 1; }
if [ "$TOR_OK" = 1 ]; then
  [ -x "$APP/Contents/MacOS/tor" ] || { echo "o Tor não entrou no pacote"; exit 1; }
  "$APP/Contents/MacOS/tor" --version | head -1 || { echo "o Tor do pacote não roda (bibliotecas em Contents/Frameworks?)"; exit 1; }
  ! otool -L "$APP/Contents/MacOS/tor" "$APP"/Contents/Frameworks/*.dylib | grep -q /opt/homebrew || { echo "o Tor do pacote ainda aponta para o Homebrew"; exit 1; }
fi
codesign -dv "$APP" 2>&1 | grep -E '^(Authority|TeamIdentifier|Signature|flags)' || true

DMG=$(find "$PACOTES/dmg" -maxdepth 1 -name '*.dmg' 2>/dev/null | head -n 1 || true)
if [ "$NOTARIZAR" = 1 ]; then
  # O Tauri notariza e carimba o .app; o .dmg que o envolve também vai ao notário, para o Gatekeeper aceitar o
  # download sem aviso mesmo antes de o app ser aberto.
  xcrun stapler validate "$APP"
  spctl --assess --type execute -vv "$APP"
  if [ -n "$DMG" ]; then
    if [ -n "${APPLE_API_KEY:-}" ]; then
      xcrun notarytool submit "$DMG" --wait --key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER"
    else
      xcrun notarytool submit "$DMG" --wait --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID"
    fi
    xcrun stapler staple "$DMG"
    spctl --assess --type open --context context:primary-signature -vv "$DMG"
  fi
fi

echo "ok: motor $(du -h "$APP/Contents/MacOS/excalibur-escritorio" | cut -f1) · app $(du -sh "$APP" | cut -f1)${DMG:+ · dmg $(du -h "$DMG" | cut -f1)}"
echo "    app: $APP"
[ -n "$DMG" ] && echo "    dmg: $DMG"
echo "    medir: tools/perf.sh --app \"$(cd "$(dirname "$APP")" && pwd)/Excalibur.app\""
