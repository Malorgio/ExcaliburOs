#!/bin/bash
# Empacota o Excalibur para distribuir: .app com o motor do Escritório dentro (decisão #142), assinado, notarizado e
# num .dmg (decisão #143).
#   1. compila motor-escritorio em release;
#   2. copia para src-tauri/binaries/excalibur-escritorio-<alvo>, o nome que o Tauri exige em `externalBin`;
#   3. roda `cargo tauri build` com src-tauri/tauri.dist.conf.json mesclado ao tauri.conf.json;
#   4. confere o pacote: motor dentro, assinatura válida e, se houve notarização, Gatekeeper e carimbo.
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
MOTOR="$RAIZ/motor-escritorio/target/$ALVO/release/excalibur-escritorio"
[ -x "$MOTOR" ] || { echo "motor não encontrado em $MOTOR"; exit 1; }
mkdir -p "$RAIZ/src-tauri/binaries"
cp "$MOTOR" "$RAIZ/src-tauri/binaries/excalibur-escritorio-$ALVO"

echo "→ app"
cd "$RAIZ/src-tauri"
cargo tauri build --target "$ALVO" --config tauri.dist.conf.json "$@"

PACOTES="target/$ALVO/release/bundle"
APP="$PACOTES/macos/Excalibur.app"
[ -d "$APP" ] || { echo "nenhum .app em $PACOTES/macos (o argumento --bundles incluiu 'app'?)"; exit 0; }

echo "→ conferindo"
[ -x "$APP/Contents/MacOS/excalibur-escritorio" ] || { echo "o motor não entrou no pacote: $APP/Contents/MacOS"; exit 1; }
codesign --verify --deep --strict "$APP" || { echo "assinatura inválida em $APP"; exit 1; }
codesign --verify --strict "$APP/Contents/MacOS/excalibur-escritorio" || { echo "o motor não está assinado"; exit 1; }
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
echo "    medir: tools/perf.sh --app \"$RAIZ/src-tauri/$APP\""
