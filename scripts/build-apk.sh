#!/usr/bin/env bash
set -euo pipefail

# Cross-platform Android APK builder for Inkvoy (Termux / Linux / macOS / GitHub Actions).
# Builds the lightweight host-direct APK without requiring Gradle or the offline Debian image.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -p "require('./package.json').version")"
BUILD_DIR="${BUILD_DIR:-$ROOT_DIR/build}"
OUT_DIR="${OUT_DIR:-$ROOT_DIR/dist}"
SIGN_DIR="${SIGN_DIR:-$BUILD_DIR/signing}"
COPY_TO_DOWNLOAD="${COPY_TO_DOWNLOAD:-0}"
STRICT_SIGNING="${STRICT_SIGNING:-0}"

SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [[ -z "$SDK_ROOT" ]]; then
  for candidate in "/opt/android-sdk" "/usr/local/lib/android/sdk" "$HOME/Android/Sdk" "$HOME/Library/Android/sdk" "/usr/lib/android-sdk" "$HOME/android-sdk"; do
    if [[ -d "$candidate" ]]; then SDK_ROOT="$candidate"; break; fi
  done
fi
if [[ -z "$SDK_ROOT" || ! -d "$SDK_ROOT" ]]; then
  echo "Error: ANDROID_HOME / Android SDK not found." >&2
  exit 1
fi

BUILD_TOOLS="$(ls -d "$SDK_ROOT"/build-tools/* 2>/dev/null | sort -V | tail -n 1)"
PLATFORM_DIR="$(ls -d "$SDK_ROOT"/platforms/android-* 2>/dev/null | sort -V | tail -n 1)"
ANDROID_JAR="$PLATFORM_DIR/android.jar"

if [[ -z "$BUILD_TOOLS" || ! -f "$ANDROID_JAR" ]]; then
  echo "Error: Android build-tools or android.jar missing under $SDK_ROOT" >&2
  exit 1
fi

echo "==> Building Inkvoy v${VERSION} (Host-Direct Lite APK)"
echo "    SDK: $SDK_ROOT"
echo "    Build-Tools: $BUILD_TOOLS"
echo "    Platform: $ANDROID_JAR"

# 1. Build slim JS/CSS assets
if [[ ! -d node_modules/esbuild && -d "$HOME/inkvoy-refactored/node_modules/esbuild" ]]; then
  ln -s "$HOME/inkvoy-refactored/node_modules" "$ROOT_DIR/node_modules"
fi
if [[ -d node_modules/esbuild ]]; then
  npm run build:assets
else
  echo "Error: node_modules/esbuild not found. Please run 'npm install' or unpack into ~/inkvoy-refactored." >&2
  exit 1
fi

# 2. Prepare clean build workspace
rm -rf "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$BUILD_DIR/assets" "$BUILD_DIR/native-pkg"
mkdir -p "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$BUILD_DIR/assets" "$OUT_DIR" "$SIGN_DIR"

# Copy assets (excluding any giant offline debian tarball)
cp -a app/src/main/assets/. "$BUILD_DIR/assets/"
rm -f "$BUILD_DIR/assets/runtime/debian-arm64.tar.gz"

# 3. Compile & link Android resources
"$BUILD_TOOLS/aapt2" compile --dir app/src/main/res -o "$BUILD_DIR/resources.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD_DIR/resources.apk" \
  -I "$ANDROID_JAR" \
  --manifest app/src/main/AndroidManifest.xml \
  -A "$BUILD_DIR/assets" \
  "$BUILD_DIR/resources.zip"

python3 scripts/normalize-apk-paths.py "$BUILD_DIR/resources.apk" --build-root "$BUILD_DIR"

# 4. Compile Java sources -> DEX (POSIX-safe loop compatible with macOS bash 3.2 & Termux)
JAVA_SOURCES=()
while IFS= read -r src_file; do
  JAVA_SOURCES+=("$src_file")
done < <(find app/src/main/java -name '*.java' | sort)
javac --release 8 -encoding UTF-8 -classpath "$ANDROID_JAR" -d "$BUILD_DIR/classes" "${JAVA_SOURCES[@]}"

CLASS_FILES=()
while IFS= read -r cls_file; do
  CLASS_FILES+=("$cls_file")
done < <(find "$BUILD_DIR/classes" -name '*.class' | sort)
"$BUILD_TOOLS/d8" --min-api 26 --lib "$ANDROID_JAR" --output "$BUILD_DIR/dex" "${CLASS_FILES[@]}"

# 5. Assemble unsigned APK (resources + DEX + native jniLibs)
cp -f "$BUILD_DIR/resources.apk" "$BUILD_DIR/unsigned.apk"
python3 - "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/dex" "app/src/main/jniLibs" << 'PYPACK'
import sys, zipfile
from pathlib import Path
apk_path, dex_dir, jni_dir = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as zf:
    for df in sorted(dex_dir.glob("classes*.dex")):
        zf.write(df, arcname=df.name)
    if jni_dir.is_dir():
        for sf in sorted(jni_dir.rglob("*.so")):
            zf.write(sf, arcname=f"lib/{sf.relative_to(jni_dir)}", compress_type=zipfile.ZIP_STORED)
PYPACK

# 6. Zipalign
"$BUILD_TOOLS/zipalign" -f -p 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

# 7. Sign APK
KEYSTORE="${KEYSTORE_PATH:-$SIGN_DIR/inkvoy-debug.jks}"
KEY_ALIAS="${KEY_ALIAS:-inkvoy}"
KEY_PASS="${KEYSTORE_PASS:-}"

if [[ "$STRICT_SIGNING" == "1" ]]; then
  if [[ -z "${KEYSTORE_PATH:-}" || ! -f "$KEYSTORE" || -z "$KEY_PASS" ]]; then
    echo "Error: STRICT_SIGNING=1 requires existing KEYSTORE_PATH and explicit KEYSTORE_PASS." >&2
    exit 1
  fi
fi

if [[ -z "$KEY_PASS" ]]; then
  if [[ -f "$KEYSTORE" && -n "${KEYSTORE_PATH:-}" ]]; then
    # Backward compatibility for existing local Termux release keystore when KEYSTORE_PASS is omitted
    KEY_PASS="inkvoy-build-pass"
  else
    echo "Warning: KEYSTORE_PASS not set; using ephemeral local dev keystore ($KEYSTORE). Do NOT distribute as production release." >&2
    KEY_PASS="inkvoy-build-pass"
  fi
fi

if [[ ! -f "$KEYSTORE" ]]; then
  keytool -genkeypair \
    -keystore "$KEYSTORE" \
    -alias "$KEY_ALIAS" \
    -storepass "$KEY_PASS" \
    -keypass "$KEY_PASS" \
    -keyalg RSA -keysize 3072 -validity 3650 \
    -dname "CN=Inkvoy Build, O=Inkvoy, C=CN"
fi

APK_OUT="$OUT_DIR/inkvoy-${VERSION}-lite.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KEY_PASS" \
  --key-pass "pass:$KEY_PASS" \
  --out "$APK_OUT" \
  "$BUILD_DIR/aligned.apk"

"$BUILD_TOOLS/apksigner" verify --verbose --print-certs "$APK_OUT"
rm -f "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk" "$BUILD_DIR/resources.apk"
cp -f "$APK_OUT" "$OUT_DIR/inkvoy-latest.apk"
ls -lh "$APK_OUT" "$OUT_DIR/inkvoy-latest.apk"
sha256sum "$APK_OUT" > "$OUT_DIR/inkvoy-${VERSION}-lite.apk.sha256" 2>/dev/null || true
echo "==> Done (SIGNED): $APK_OUT"

if [[ "$COPY_TO_DOWNLOAD" == "1" && -d "/storage/emulated/0/Download" ]]; then
  cp -f "$APK_OUT" "/storage/emulated/0/Download/inkvoy-v${VERSION}.apk"
  echo "==> Copied to /storage/emulated/0/Download/inkvoy-v${VERSION}.apk"
fi
