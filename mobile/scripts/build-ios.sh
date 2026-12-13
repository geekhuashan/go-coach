#!/usr/bin/env bash
set -euo pipefail

MOBILE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
export LANG=en_US.UTF-8
export LC_ALL=en_US.UTF-8
export EXPO_NO_TELEMETRY=1
export CI=1

cd "$MOBILE_DIR"
if [[ ! -f ios/Podfile.lock ]]; then bash scripts/prepare-ios.sh; fi
WORKSPACE="$(find "$MOBILE_DIR/ios" -maxdepth 1 -name '*.xcworkspace' -print -quit)"
SCHEME="$(basename "$WORKSPACE" .xcworkspace)"
TARGET_PLATFORM="generic/platform=iOS"
BUILD_KIND="device"
SIGNING=(CODE_SIGNING_ALLOWED=NO)
if [[ "${1:-}" == "--simulator" ]]; then
  TARGET_PLATFORM="generic/platform=iOS Simulator"
  BUILD_KIND="simulator"
  SIGNING=(CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-)
fi
mkdir -p .private/releases
BUILD_DIR="$MOBILE_DIR/.private/ios-$BUILD_KIND"
BUILD_LOG="$MOBILE_DIR/.private/build-ios-$BUILD_KIND.log"
if ! xcodebuild -workspace "$WORKSPACE" -scheme "$SCHEME" -configuration Release \
  -destination "$TARGET_PLATFORM" -derivedDataPath "$BUILD_DIR" \
  "${SIGNING[@]}" build > "$BUILD_LOG" 2>&1; then
  tail -n 70 "$BUILD_LOG"
  exit 1
fi
APP_PATH="$(find "$BUILD_DIR/Build/Products" -maxdepth 2 -name '*.app' -print -quit)"
test -s "$APP_PATH/main.jsbundle"
node scripts/audit-package.cjs "$APP_PATH"
printf 'iOS Release (%s): %s\n' "$BUILD_KIND" "$APP_PATH"
