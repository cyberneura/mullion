#!/usr/bin/env bash
# Builds Mullion from this checkout, signs, notarizes and staples it, and
# installs it in /Applications in place of the copy that is there.
#
#   scripts/local-deploy.sh
#   DEST_DIR="$HOME/Applications" scripts/local-deploy.sh
#   CSC_NAME="..." NOTARY_PROFILE=name scripts/local-deploy.sh
#
# Needs the Developer ID certificate in the keychain and a notarytool keychain
# profile (xcrun notarytool store-credentials). The app is built for this
# Mac's architecture only, not universal like the release dmg. It refuses to
# replace a Mullion that is running from the destination; quit it first.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ $# -gt 0 ]; then
  echo "Usage: [CSC_NAME=...] [NOTARY_PROFILE=...] [DEST_DIR=...] scripts/local-deploy.sh" >&2
  exit 1
fi

# The keychain holds more than one Developer ID; without a name
# electron-builder picks whichever it finds first.
export CSC_NAME="${CSC_NAME:-Cyberneura K.K. (2YN5TLNQ9J)}"
NOTARY_PROFILE="${NOTARY_PROFILE:-cyberneura-notary}"
DEST_DIR="${DEST_DIR:-/Applications}"
if [ ! -d "$DEST_DIR" ]; then
  echo "Error: $DEST_DIR is not a directory." >&2
  exit 1
fi
DEST_DIR=$(cd "$DEST_DIR" && pwd -P)
DEST="$DEST_DIR/Mullion.app"
# The build output is deleted before the build and after the install, so the
# installed app must not be, or point into, the build output.
DIST=$(pwd -P)/dist
[ -d dist ] && DIST=$(cd dist && pwd -P)
case "$DEST_DIR/" in
  "$DIST/"*)
    echo "Error: DEST_DIR must not be inside dist/." >&2
    exit 1
    ;;
esac
if [ -L "$DEST" ]; then
  echo "Error: $DEST is a symbolic link; remove it or point DEST_DIR elsewhere." >&2
  exit 1
fi

# Electron starts its helper processes from the bundle path, so a running copy
# would pick up helpers from the new bundle while its own bundle is deleted.
DEST_PATTERN=$(printf '%s' "$DEST" | sed 's/[][\.*^$(){}?+|]/\\&/g')
refuse_if_running() {
  local status=0
  pgrep -f "^$DEST_PATTERN/Contents/MacOS/Mullion( |\$)" >/dev/null || status=$?
  if [ "$status" -eq 0 ]; then
    echo "Error: Mullion is running from $DEST. Quit it and run this again." >&2
    exit 1
  elif [ "$status" -ne 1 ]; then
    echo "Error: could not check whether Mullion is running (pgrep exit $status)." >&2
    exit 1
  fi
}
refuse_if_running

# Asked before the build: missing credentials would otherwise surface only
# after minutes of building, or not at all — electron-builder skips
# notarization silently when it finds no credentials.
if ! xcrun notarytool history --keychain-profile "$NOTARY_PROFILE" >/dev/null 2>&1; then
  echo "Error: notarytool cannot use the keychain profile '$NOTARY_PROFILE'." >&2
  echo "  Create it with: xcrun notarytool store-credentials $NOTARY_PROFILE" >&2
  exit 1
fi

# electron-builder prefers APPLE_ID / APPLE_API_KEY over the keychain profile.
unset APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID APPLE_API_KEY APPLE_API_KEY_ID APPLE_API_ISSUER APPLE_KEYCHAIN
export APPLE_KEYCHAIN_PROFILE="$NOTARY_PROFILE"

# A stale bundle from an earlier pack for another arch would be picked up below.
rm -rf dist/mac dist/mac-arm64 dist/mac-universal
pnpm run pack

APPS=(dist/mac*/Mullion.app)
if [ ${#APPS[@]} -ne 1 ] || [ ! -d "${APPS[0]}" ]; then
  echo "Error: expected exactly one dist/mac*/Mullion.app, found: ${APPS[*]}" >&2
  exit 1
fi
APP="$PWD/${APPS[0]}"
VERSION=$(plutil -extract CFBundleShortVersionString raw "$APP/Contents/Info.plist")

codesign --verify --deep --strict "$APP"
xcrun stapler validate "$APP"
spctl --assess --type execute --verbose=2 "$APP"

# The build takes minutes; Mullion may have been opened in the meantime.
refuse_if_running

# Staged inside the destination so the final step is a rename on one volume.
STAGING=$(mktemp -d "$DEST_DIR/.mullion-deploy.XXXXXX")
INSTALLED=""
has() { [ -e "$1" ] || [ -L "$1" ]; }
cleanup() {
  if [ -z "$INSTALLED" ] && ! has "$DEST" && has "$STAGING/previous.app"; then
    mv "$STAGING/previous.app" "$DEST" ||
      { echo "Restore the previous app by hand from $STAGING/previous.app." >&2; return 0; }
  fi
  if [ -z "$INSTALLED" ] && has "$STAGING/previous.app"; then
    echo "The previous app was kept at $STAGING/previous.app." >&2
    return 0
  fi
  rm -rf "$STAGING" || true
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

ditto "$APP" "$STAGING/Mullion.app"
codesign --verify --deep --strict "$STAGING/Mullion.app"
xcrun stapler validate "$STAGING/Mullion.app"
spctl --assess --type execute "$STAGING/Mullion.app"
if has "$DEST"; then
  mv "$DEST" "$STAGING/previous.app"
fi
# mv onto an existing directory would move the bundle inside it and succeed.
if has "$DEST"; then
  echo "Error: $DEST appeared while it was being replaced." >&2
  exit 1
fi
mv "$STAGING/Mullion.app" "$DEST"
if has "$DEST/Mullion.app"; then
  echo "Error: $DEST appeared while it was being replaced; the build went inside it." >&2
  exit 1
fi
INSTALLED=1

echo "Installed Mullion $VERSION: $DEST"
echo "Open Mullion to run this build."

# Two bundles with one identifier leave Launch Services free to open either.
rm -rf "$APP" || echo "Could not remove $APP; delete it by hand." >&2
