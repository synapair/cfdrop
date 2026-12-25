#!/bin/bash
# Draws every screen of the Mac app to PNG files and clicks in its title bar.
#
#   src/native/macos/tests/smoke.sh [folder for the pictures]
#
# Uses a debug build with an empty configuration. Needs Node.js 22.18 or newer.
set -euo pipefail

root="$(cd "$(dirname "$0")/../../../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
pictures="${1:-$work/pictures}"
mkdir -p "$pictures" "$work/home" "$work/config"
pictures="$(cd "$pictures" && pwd)"

scratch="${CFDROP_SWIFT_SCRATCH:-$HOME/Library/Caches/cfdrop-native/swift-debug}"
swift build --package-path "$root/src/native/macos" --scratch-path "$scratch"

# macOS gives apps built with an older SDK their old behavior, title bar included. Some toolchains
# record the oldest supported macOS as the SDK of a debug build, so set what release builds have.
app="$work/CFDrop"
vtool -set-build-version macos 13.0 "$(xcrun --sdk "${SDKROOT:-macosx}" --show-sdk-version)" -replace \
  -output "$app" "$scratch/debug/CFDrop" 2> /dev/null
codesign --force --sign - "$app" 2> /dev/null

printf '#!/bin/sh\nexec "%s" "%s"\n' "$(command -v node)" "$root/src/native/host/index.ts" > "$work/host"
chmod +x "$work/host"

cd "$work/home"
HOME="$work/home" XDG_CONFIG_HOME="$work/config" CFDROP_HOST="$work/host" \
  CFDROP_SNAPSHOTS="$pictures" perl -e 'alarm 120; exec @ARGV' "$app"
echo "The title bar works."
