#!/bin/bash
# 다마고치 AI 단독형 APK 빌드 (Gradle 없이 aapt2 / javac / d8 / apksigner 직접 사용)
set -e
cd "$(dirname "$0")"

export JAVA_HOME=${JAVA_HOME:-/workspace/build-env/amazon-corretto-17.0.21.1.2-linux-x64}
export PATH="$JAVA_HOME/bin:$PATH"
SDK=${ANDROID_HOME:-/workspace/build-env/sdk}
BT="$SDK/build-tools/34.0.0"
ANDROID_JAR="$SDK/platforms/android-34/android.jar"
OUT=build
APK_NAME=DK_Tamagotchi
VERSION_CODE=1
VERSION_NAME=1.0.0

rm -rf "$OUT/res" "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/apk"
mkdir -p "$OUT/res" "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/apk" "$OUT/javatest"

echo "[0/7] 자바 단위 테스트 (글 추출/정리)"
javac -encoding UTF-8 -d "$OUT/javatest" \
  src/com/dk/tamagotchi/net/*.java \
  test/java/com/dk/tamagotchi/net/TextExtractTest.java
java -cp "$OUT/javatest" com.dk.tamagotchi.net.TextExtractTest | tail -2

echo "[1/7] aapt2 compile resources"
"$BT/aapt2" compile --dir res -o "$OUT/res/res.zip"

echo "[2/7] aapt2 link (manifest + assets)"
"$BT/aapt2" link \
  -o "$OUT/apk/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest AndroidManifest.xml \
  --java "$OUT/gen" \
  -A assets \
  --min-sdk-version 26 \
  --target-sdk-version 34 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  "$OUT/res/res.zip"

echo "[3/7] javac"
find src "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
javac -source 1.8 -target 1.8 -nowarn -encoding UTF-8 \
  -bootclasspath "$ANDROID_JAR" -classpath "$ANDROID_JAR" \
  -d "$OUT/classes" @"$OUT/sources.txt" 2>&1 | grep -v "^Note:" || true

echo "[4/7] d8 (dex)"
find "$OUT/classes" -name '*.class' > "$OUT/classes.txt"
"$BT/d8" --release --min-api 26 --lib "$ANDROID_JAR" \
  --output "$OUT/dex" @"$OUT/classes.txt"

echo "[5/7] package dex into apk"
python3 - "$OUT/apk/base.apk" "$OUT/dex/classes.dex" "$OUT/apk/unaligned.apk" <<'PY'
import sys, zipfile
src, dex, dst = sys.argv[1], sys.argv[2], sys.argv[3]
zin = zipfile.ZipFile(src, 'r')
zout = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for item in zin.infolist():
    if item.filename == 'classes.dex':
        continue
    data = zin.read(item.filename)
    zi = zipfile.ZipInfo(item.filename, date_time=item.date_time)
    zi.compress_type = zipfile.ZIP_DEFLATED
    zi.external_attr = item.external_attr
    zout.writestr(zi, data)
with open(dex, 'rb') as f:
    zout.writestr('classes.dex', f.read(), zipfile.ZIP_DEFLATED)
zout.close(); zin.close()
print("   packaged", dst)
PY

echo "[6/7] zipalign + sign"
"$BT/zipalign" -p -f 4 "$OUT/apk/unaligned.apk" "$OUT/apk/aligned.apk"

KS=${KS:-keystore/dk-tamagotchi.jks}
KS_ALIAS=${KS_ALIAS:-dktama}
if [ -f keystore/signing.env ]; then . keystore/signing.env; fi
if [ -z "$KS_PASS" ]; then
  echo "keystore/signing.env 에 KS_PASS 를 설정하세요 (예: KS_PASS=...)" >&2
  exit 1
fi

if [ ! -f "$KS" ]; then
  mkdir -p keystore
  keytool -genkeypair -keystore "$KS" -alias "$KS_ALIAS" -keyalg RSA -keysize 2048 \
    -validity 10950 -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=DK Tamagotchi AI, OU=Personal, O=DK, L=Busan, C=KR" >/dev/null 2>&1
  echo "   new signing key created"
fi

"$BT/apksigner" sign \
  --ks "$KS" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --ks-key-alias "$KS_ALIAS" \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --min-sdk-version 26 \
  --out "$OUT/$APK_NAME.apk" "$OUT/apk/aligned.apk"

"$BT/apksigner" verify --print-certs "$OUT/$APK_NAME.apk" | head -4

echo "[7/7] copy to dist + downloads"
mkdir -p dist /workspace/downloads
cp "$OUT/$APK_NAME.apk" "dist/DK_Tamagotchi_v1.0.apk"
cp "$OUT/$APK_NAME.apk" "/workspace/downloads/DK_Tamagotchi_v1.0.apk"
ls -lh dist/DK_Tamagotchi_v1.0.apk
sha256sum dist/DK_Tamagotchi_v1.0.apk
echo "BUILD OK"
