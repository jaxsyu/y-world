#!/usr/bin/env bash
# Regenerate squircle dock PNG + all bundle icons. Run from apps/desktop.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
python3 "$ROOT/scripts/apply-macos-icon-mask.py" \
  "$ROOT/logo-fullbleed-square.png" \
  -o "$ROOT/icons/dock-icon.png" \
  --no-opaque
cd "$(dirname "$ROOT")"
pnpm tauri icon "src-tauri/icons/dock-icon.png"
echo "Done. Rebuild the app and replace /Applications/Yworld.app."