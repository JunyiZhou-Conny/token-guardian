#!/bin/bash
# Installs the latest released Token Guardian into /Applications from the Terminal:
#   curl -fsSL https://raw.githubusercontent.com/JunyiZhou-Conny/token-guardian/main/scripts/install.sh | bash
# It fetches the same .dmg that is on the release page and copies the app out of it. Nothing runs with
# sudo. A file fetched by curl is not marked as "downloaded from the internet" the way a browser
# download is, so macOS opens the app without the "Open Anyway" step (the app has no Apple Developer
# ID signature yet).
set -euo pipefail

REPO="JunyiZhou-Conny/token-guardian"
NAME="Token Guardian"
DEST="/Applications/$NAME.app"

[ "$(uname -s)" = "Darwin" ] || { echo "Token Guardian is a macOS app."; exit 1; }
[ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = "1" ] || {
  echo "This release is for Apple Silicon Macs. On an Intel Mac, run from source (see the README)."
  exit 1
}
[ -w /Applications ] || { echo "Cannot write to /Applications with this account. Use the .dmg from the release page instead."; exit 1; }

# The "latest" link redirects to .../releases/tag/v<version>.
TAG="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest")"
TAG="${TAG##*/}"
VERSION="${TAG#v}"
case "$VERSION" in
  [0-9]*.[0-9]*.[0-9]*) ;;
  *) echo "Could not find the latest release. See https://github.com/$REPO/releases"; exit 1 ;;
esac
URL="https://github.com/$REPO/releases/download/$TAG/Token-Guardian-$VERSION-arm64.dmg"

TMP="$(mktemp -d)"
MNT="$TMP/mnt"
cleanup() {
  hdiutil detach "$MNT" -quiet 2>/dev/null || true
  rm -rf "$TMP"
}
trap cleanup EXIT

echo "Downloading Token Guardian $VERSION..."
curl -fL --progress-bar -o "$TMP/app.dmg" "$URL"
hdiutil attach "$TMP/app.dmg" -nobrowse -readonly -quiet -mountpoint "$MNT"
[ -d "$MNT/$NAME.app" ] || { echo "The download does not contain $NAME.app."; exit 1; }

# Stop a running copy, then swap the new app in.
pkill -f "$DEST/Contents/" 2>/dev/null || true
rm -rf "$DEST.new"
ditto "$MNT/$NAME.app" "$DEST.new"
rm -rf "$DEST"
mv "$DEST.new" "$DEST"

open "$DEST"
echo "Installed $DEST and opened it: look for the gauge icon in the menu bar."
