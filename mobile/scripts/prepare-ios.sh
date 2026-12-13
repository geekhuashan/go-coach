#!/usr/bin/env bash
set -euo pipefail

MOBILE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
export LANG=en_US.UTF-8
export LC_ALL=en_US.UTF-8
export PATH="/opt/homebrew/bin:$PATH"
export EXPO_NO_TELEMETRY=1
export CI=1

cd "$MOBILE_DIR"
mkdir -p .private
if [[ ! -d ios ]]; then npx expo prebuild --platform ios --no-install; fi
if ! (cd ios && pod install) > .private/pods.log 2>&1; then
  tail -n 70 .private/pods.log
  exit 1
fi
printf 'iOS 原生工程已就绪；没有打开 Xcode 或安装应用。\n'
