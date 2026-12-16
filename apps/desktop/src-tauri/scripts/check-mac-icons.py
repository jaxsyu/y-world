#!/usr/bin/env python3
"""Check the visible tile, including every Retina and standard ICNS entry."""
from pathlib import Path
import sys

from PIL import Image, ImageChops

ICONS = Path(__file__).resolve().parents[1] / "icons"


def check_tile(image, size, label):
    if image.size != (size, size):
        raise SystemExit(f"{label}: expected {size}x{size}, got {image.size}")
    alpha = image.convert("RGBA").getchannel("A")
    bounds = alpha.point(lambda a: 255 if a >= 128 else 0).getbbox()
    inset = round(size * 100 / 1024)
    expected = (inset, inset, size - inset, size - inset)
    if bounds != expected:
        raise SystemExit(f"{label}: expected tile bounds {expected}, got {bounds}")
    for x in (inset, size - inset - 1):
        for y in (inset, size - inset - 1):
            # At 16px the first pixel inside the tile already spans the curve.
            if alpha.getpixel((x, y)) >= (220 if size == 16 else 128):
                raise SystemExit(f"{label}: square tile corner at {(x, y)}")
    if alpha.getpixel((size // 2, size // 2)) < 250:
        raise SystemExit(f"{label}: transparent center")


def check_match(tile, dock):
    # Ignore invisible RGB values and allow for premultiplication rounding.
    diff = ImageChops.difference(tile.convert("RGBa"), dock.convert("RGBa"))
    extrema = diff.getextrema()
    if extrema[3][1] or any(high > 2 for _, high in extrema[:3]):
        raise SystemExit(f"1024px Dock PNG and ICNS disagree: {extrema}")


def check(png=ICONS / "dock-icon.png", icns=ICONS / "icon.icns"):
    with Image.open(png, formats=["PNG"]) as dock, Image.open(icns, formats=["ICNS"]) as bundle:
        check_tile(dock, 1024, png)
        sizes = {(n, n, scale) for n in (16, 32, 128, 256, 512) for scale in (1, 2)}
        if set(bundle.info["sizes"]) != sizes:
            raise SystemExit(f"{icns}: unexpected icon sizes {bundle.info['sizes']}")
        for key in sorted(sizes):
            tile = bundle.icns.getimage(key).convert("RGBA")
            size = key[0] * key[2]
            check_tile(tile, size, f"{icns} {key}")
            if size == 1024:
                check_match(tile, dock)
    print("Dock PNG and all 10 ICNS entries passed")


if __name__ == "__main__":
    check(*sys.argv[1:])
