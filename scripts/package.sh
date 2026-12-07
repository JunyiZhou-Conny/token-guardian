#!/bin/bash
# Builds an unsigned "Token Guardian.app" and a .dmg in dist/ from the Electron already in node_modules.
# No extra dependencies: cp, plutil, sips, iconutil, codesign and hdiutil ship with macOS.
#   npm run dist
# The app is ad-hoc signed only. On another Mac the first launch needs
# System Settings > Privacy & Security > "Open Anyway" (no Apple Developer ID yet).
set -euo pipefail
cd "$(dirname "$0")/.."

NAME="Token Guardian"
VERSION="$(node -p "require('./package.json').version")"
ARCH="$(uname -m)"
SRC="node_modules/electron/dist/Electron.app"
OUT="dist"
# ".noindex" keeps Spotlight from listing this build copy next to the installed app.
APP="$OUT/build.noindex/$NAME.app"
DMG="$OUT/Token-Guardian-$VERSION-$ARCH.dmg"

[ -d "$SRC" ] || { echo "Run npm install first (Electron not found)."; exit 1; }
rm -rf "$OUT"
mkdir -p "$(dirname "$APP")"
cp -a "$SRC" "$APP"

RES="$APP/Contents/Resources"
rm -f "$RES/default_app.asar"
mkdir -p "$RES/app"
cp package.json "$RES/app/"
cp -R src assets "$RES/app/"
[ -f THIRD_PARTY_NOTICES.md ] && cp THIRD_PARTY_NOTICES.md LICENSE "$RES/app/" 2>/dev/null || true

# App icon from assets/icon-1024.png (made by scripts/make-icon.js).
if [ -f assets/icon-1024.png ]; then
  SET="$OUT/icon.iconset"
  mkdir -p "$SET"
  for size in 16 32 128 256 512; do
    sips -z $size $size assets/icon-1024.png --out "$SET/icon_${size}x${size}.png" >/dev/null
    sips -z $((size * 2)) $((size * 2)) assets/icon-1024.png --out "$SET/icon_${size}x${size}@2x.png" >/dev/null
  done
  iconutil -c icns "$SET" -o "$RES/icon.icns"
  rm -rf "$SET"
fi

PLIST="$APP/Contents/Info.plist"
plutil -replace CFBundleName -string "$NAME" "$PLIST"
plutil -replace CFBundleDisplayName -string "$NAME" "$PLIST"
plutil -replace CFBundleIdentifier -string "io.github.junyizhou-conny.token-guardian" "$PLIST"
plutil -replace CFBundleShortVersionString -string "$VERSION" "$PLIST"
plutil -replace CFBundleVersion -string "$VERSION" "$PLIST"
plutil -replace CFBundleIconFile -string "icon.icns" "$PLIST"
plutil -replace LSUIElement -bool true "$PLIST"          # menu-bar app: no Dock icon
plutil -replace NSAppleEventsUsageDescription -string "Token Guardian brings the terminal window of a session you pick to the front." "$PLIST"

codesign --force --deep --sign - "$APP" >/dev/null 2>&1
codesign --verify --deep "$APP"

STAGE="$OUT/dmg"
mkdir -p "$STAGE"
cp -a "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "$NAME" -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null
rm -rf "$STAGE"
echo "Built $APP"
echo "Built $DMG ($(du -h "$DMG" | cut -f1))"
