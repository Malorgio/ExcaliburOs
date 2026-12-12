#!/bin/bash
# Compila o app do Elo para Android (celular/android, decisão #212) sem Gradle nem bibliotecas: aapt2 → javac → d8 →
# zipalign → apksigner, as ferramentas do próprio SDK. Sai em celular/android/build/Elo.apk.
#
# Precisa de: um JDK 17+ (javac, keytool) e o Android SDK com platforms;android-35 e build-tools (qualquer versão ≥ 34).
#   ANDROID_HOME (ou ~/Library/Android/sdk)   pasta do SDK
#   JAVA_HOME (opcional)                      JDK; sem ele, usa o javac do PATH
# Chave de assinatura: ~/.android/excalibur-elo.jks, criada na primeira vez, com a senha em ~/.android/excalibur-elo.senha
# (0600). Guarde as duas: o Android só aceita atualizar o app com a mesma chave. Nada disso vai para o repositório.
#
# Uso:
#   tools/elo-android.sh            compila o APK
#   tools/elo-android.sh --testar   só os testes das partes puras (precisa só do JDK)
#   tools/elo-android.sh --instalar compila e instala no celular ligado por cabo (adb, com Depuração USB ligada)
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
APP="$RAIZ/celular/android"
OUT="$APP/build"
JAVAC="${JAVA_HOME:+$JAVA_HOME/bin/}javac"
JAVA="${JAVA_HOME:+$JAVA_HOME/bin/}java"
KEYTOOL="${JAVA_HOME:+$JAVA_HOME/bin/}keytool"
"$JAVAC" -version >/dev/null 2>&1 || { echo "falta um JDK 17+ (javac). Ex.: brew install openjdk@17 e JAVA_HOME=\$(brew --prefix openjdk@17)"; exit 2; }

testar() {
  rm -rf "$OUT/teste"; mkdir -p "$OUT/teste"
  "$JAVAC" -encoding UTF-8 -d "$OUT/teste" "$APP/src/org/excalibur/elo/Protocolo.java" "$APP/testes/ProtocoloTeste.java"
  "$JAVA" -cp "$OUT/teste" ProtocoloTeste
}
if [ "${1:-}" = "--testar" ]; then testar; exit 0; fi

SDK="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
JAR="$SDK/platforms/android-35/android.jar"
[ -f "$JAR" ] || { echo "falta o Android SDK com platforms;android-35 em $SDK (ANDROID_HOME)"; exit 2; }
BT="$(ls -d "$SDK"/build-tools/*/ 2>/dev/null | sort -V | tail -n 1)"
[ -n "$BT" ] && [ -x "$BT/aapt2" ] || { echo "falta build-tools no SDK ($SDK/build-tools)"; exit 2; }

testar
echo "→ recursos"
rm -rf "$OUT/res" "$OUT/gen" "$OUT/classes" "$OUT/dex"; mkdir -p "$OUT/res" "$OUT/gen" "$OUT/classes" "$OUT/dex"
"$BT/aapt2" compile --dir "$APP/res" -o "$OUT/res/res.zip"
"$BT/aapt2" link -I "$JAR" --manifest "$APP/AndroidManifest.xml" --java "$OUT/gen" \
  --min-sdk-version 26 --target-sdk-version 35 -o "$OUT/base.apk" "$OUT/res/res.zip"
echo "→ código"
# listas em arquivo: o caminho do projeto pode ter espaços ("Application Support")
find "$APP/src" "$OUT/gen" -name '*.java' | sed 's/.*/"&"/' > "$OUT/fontes.txt"
"$JAVAC" -encoding UTF-8 -source 11 -target 11 -Xlint:-options -classpath "$JAR" -d "$OUT/classes" @"$OUT/fontes.txt"
CLASSES=(); while IFS= read -r f; do CLASSES+=("$f"); done < <(find "$OUT/classes" -name '*.class')
"$BT/d8" --release --min-api 26 --lib "$JAR" --output "$OUT/dex" "${CLASSES[@]}"
cp "$OUT/base.apk" "$OUT/sem-assinatura.apk"
(cd "$OUT/dex" && zip -q "$OUT/sem-assinatura.apk" classes.dex)
"$BT/zipalign" -p -f 4 "$OUT/sem-assinatura.apk" "$OUT/alinhado.apk"

echo "→ assinatura"
KS="$HOME/.android/excalibur-elo.jks"; SENHA="$HOME/.android/excalibur-elo.senha"
if [ ! -f "$KS" ]; then
  mkdir -p "$HOME/.android"
  (umask 077; head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$SENHA")
  "$KEYTOOL" -genkeypair -keystore "$KS" -storepass "$(cat "$SENHA")" -keypass "$(cat "$SENHA")" -alias elo \
    -keyalg EC -groupname secp256r1 -validity 10000 -dname "CN=Excalibur OS Elo" >/dev/null
  chmod 600 "$KS"
  echo "chave nova em $KS (guarde-a junto com $SENHA)"
fi
"$BT/apksigner" sign --ks "$KS" --ks-pass "file:$SENHA" --ks-key-alias elo --out "$OUT/Elo.apk" "$OUT/alinhado.apk"
"$BT/apksigner" verify "$OUT/Elo.apk"
rm -f "$OUT/sem-assinatura.apk" "$OUT/alinhado.apk" "$OUT"/Elo.apk.idsig
echo "ok: $OUT/Elo.apk ($(du -h "$OUT/Elo.apk" | cut -f1))"

if [ "${1:-}" = "--instalar" ]; then
  ADB="$(command -v adb || echo "$SDK/platform-tools/adb")"
  "$ADB" install -r "$OUT/Elo.apk"
fi
