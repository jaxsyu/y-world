#!/usr/bin/env bash
# Update macOS only. Other platforms have their own safe areas.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$(dirname "$ROOT")"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

python3 "$ROOT/scripts/apply-macos-icon-mask.py" \
  "$ROOT/logo-fullbleed-square.png" -o "$tmp/masked.png" --no-opaque

# Match the system tile's 824 pt footprint in a 1024 pt canvas.
swift -module-cache-path "$tmp/swift-cache" - "$tmp/masked.png" "$tmp/dock-icon.png" <<'SWIFT'
import AppKit

let image = NSImage(contentsOfFile: CommandLine.arguments[1])!
let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1024, pixelsHigh: 1024,
    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
NSGraphicsContext.current?.imageInterpolation = .high
image.draw(in: NSRect(x: 100, y: 100, width: 824, height: 824))
NSGraphicsContext.current = nil
try bitmap.representation(using: .png, properties: [:])!
    .write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
SWIFT

pnpm tauri icon "$tmp/dock-icon.png" --output "$tmp/icons"
python3 "$ROOT/scripts/check-mac-icons.py" "$tmp/dock-icon.png" "$tmp/icons/icon.icns"
cp "$tmp/dock-icon.png" "$tmp/icons/icon.icns" "$ROOT/icons/"
echo "macOS icons ready. Rebuild the app bundle."
