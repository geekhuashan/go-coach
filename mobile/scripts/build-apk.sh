#!/usr/bin/env bash
set -euo pipefail

MOBILE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PRIVATE_DIR="$MOBILE_DIR/.private"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
export EXPO_NO_TELEMETRY=1
export CI=1

mkdir -p "$PRIVATE_DIR/android-keystore" "$PRIVATE_DIR/releases"
chmod 700 "$PRIVATE_DIR" "$PRIVATE_DIR/android-keystore"
export GOCOACH_KEYSTORE_FILE="$PRIVATE_DIR/android-keystore/gocoach-release.p12"
PASSWORD_FILE="$PRIVATE_DIR/android-keystore/password.txt"
if [[ ! -f "$PASSWORD_FILE" ]]; then
  umask 077
  openssl rand -hex 24 > "$PASSWORD_FILE"
fi
export GOCOACH_KEYSTORE_PASSWORD="$(cat "$PASSWORD_FILE")"
if [[ ! -f "$GOCOACH_KEYSTORE_FILE" ]]; then
  keytool -genkeypair -storetype PKCS12 -keystore "$GOCOACH_KEYSTORE_FILE" \
    -alias gocoach -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Go Coach" \
    -storepass:env GOCOACH_KEYSTORE_PASSWORD -keypass:env GOCOACH_KEYSTORE_PASSWORD >/dev/null 2>&1
  chmod 600 "$GOCOACH_KEYSTORE_FILE"
fi
cd "$MOBILE_DIR"
VERSION="$(node -p "require('./app.json').expo.android.version")"
CODE="$(node -p "require('./app.json').expo.android.versionCode")"
if ! grep -Fq "versionName \"$VERSION\"" android/app/build.gradle 2>/dev/null ||
   ! grep -Eq "versionCode $CODE$" android/app/build.gradle 2>/dev/null; then
  npx expo prebuild --platform android --no-install
fi
printf 'sdk.dir=%s\n' "$ANDROID_HOME" > android/local.properties
BUILD_LOG="$PRIVATE_DIR/build-android.log"
if ! (cd android && ./gradlew --no-daemon --max-workers=4 -I "$MOBILE_DIR/scripts/android-release.gradle" assembleRelease -PreactNativeArchitectures="${RN_ARCHS:-arm64-v8a}") > "$BUILD_LOG" 2>&1; then
  tail -n 70 "$BUILD_LOG"
  exit 1
fi
OUT="$PRIVATE_DIR/releases/go-coach-$VERSION-$CODE-arm64.apk"
BUILT="$MOBILE_DIR/android/app/build/outputs/apk/release/app-release.apk"
APKSIGNER="$(ls "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -n 1)"
"$APKSIGNER" verify --verbose "$BUILT"
BADGING="$("$(dirname "$APKSIGNER")/aapt" dump badging "$BUILT")"
if [[ "$BADGING" != "package: name='app.huashan.gocoach' versionCode='$CODE' versionName='$VERSION'"* ]]; then
  echo 'APK 应用 ID 或版本与 app.json 不符。' >&2
  exit 1
fi
node scripts/audit-package.cjs "$BUILT"
cp "$BUILT" "$OUT"
shasum -a 256 "$OUT"
printf 'Android Release: %s\n' "$OUT"
