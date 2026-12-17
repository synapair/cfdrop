#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NATIVE_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
BINARY_PATH="${1:-$NATIVE_ROOT/dist/cfdrop}"

if [[ ! -x "$BINARY_PATH" ]]; then
  echo "Executable not found: $BINARY_PATH" >&2
  echo "Build the native app first with: npm run build:native" >&2
  exit 1
fi

ABS_BINARY_PATH="$(cd "$(dirname "$BINARY_PATH")" && pwd)/$(basename "$BINARY_PATH")"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
DESKTOP_DIR="$DATA_HOME/applications"
ICON_DIR="$DATA_HOME/icons/hicolor/512x512/apps"
DESKTOP_FILE="$DESKTOP_DIR/cfdrop.desktop"

mkdir -p "$DESKTOP_DIR" "$ICON_DIR"

if [[ -f "$SCRIPT_DIR/cfdrop.png" ]]; then
  cp "$SCRIPT_DIR/cfdrop.png" "$ICON_DIR/cfdrop.png"
fi

sed "s|^Exec=.*|Exec=\"$ABS_BINARY_PATH\" %F|" "$SCRIPT_DIR/cfdrop.desktop" > "$DESKTOP_FILE"
chmod +x "$DESKTOP_FILE"

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$DESKTOP_DIR" || true
fi

echo "Installed desktop entry at: $DESKTOP_FILE"
echo "Binary path: $ABS_BINARY_PATH"
