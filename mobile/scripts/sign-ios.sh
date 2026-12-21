#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 CI=1 EXPO_NO_TELEMETRY=1
umask 077
mkdir -p .private/releases
export DEVELOPMENT_TEAM="${DEVELOPMENT_TEAM:-$(python3 - <<'PY'
import pathlib, plistlib
preferences = plistlib.loads((pathlib.Path.home() / "Library/Preferences/com.apple.dt.Xcode.plist").read_bytes())
teams = preferences.get("IDEProvisioningTeamByIdentifier", {})
identifiers = {team["teamID"] for group in teams.values() if isinstance(group,list) for team in group if team.get("teamID")}
if len(identifiers) == 1:
    print(identifiers.pop())
PY
)}"
test -n "$DEVELOPMENT_TEAM" || { echo '请设置 DEVELOPMENT_TEAM。'; exit 1; }
node <<'NODE'
const fs = require('node:fs');
const project = require('xcode').project('ios/app.xcodeproj/project.pbxproj');
project.parseSync();
const bundle = require('./app.json').expo.ios.bundleIdentifier;
const targets = Object.values(project.pbxXCBuildConfigurationSection())
  .map(config=>config.buildSettings)
  .filter(settings=>settings?.PRODUCT_BUNDLE_IDENTIFIER?.replace(/^"|"$/g,'')===bundle);
if(!targets.length)throw new Error('未找到主应用。');
for(const settings of targets){
  settings.DEVELOPMENT_TEAM=process.env.DEVELOPMENT_TEAM;
  settings.CODE_SIGN_STYLE='Automatic';
}
fs.writeFileSync(project.filepath,project.writeSync());
NODE
unset DEVELOPMENT_TEAM
xcodebuild -jobs 3 -workspace ios/app.xcworkspace -scheme app -configuration Release \
  -destination "${IOS_DEVICE_UDID:+id=}${IOS_DEVICE_UDID:-generic/platform=iOS}" \
  -derivedDataPath "$PWD/.private/ios-device" -allowProvisioningUpdates build \
  > .private/ios-signing.log 2>&1
product=.private/ios-device/Build/Products/Release-iphoneos/app.app
codesign --verify --deep --strict "$product"
test -s "$product/main.jsbundle"
node scripts/audit-package.cjs "$product"
if [[ -n "${IOS_DEVICE_UDID:-}" ]]; then
  xcrun devicectl device install app --device "$IOS_DEVICE_UDID" "$product"
fi
