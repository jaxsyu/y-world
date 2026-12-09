#!/usr/bin/env python3
"""Apply macOS-style squircle mask for app icon source PNGs.

Transparency looks rounded in dev, but ``tauri icon`` → ``.icns`` often turns
transparent corners black (square Dock tile). Default --opaque composites outside
the squircle onto the sampled background color (RGB only).
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image


def squircle_mask(size: int, n: float = 5.0) -> np.ndarray:
    y, x = np.ogrid[0:size, 0:size]
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    nx = (x - cx) / (size / 2.0)
    ny = (y - cy) / (size / 2.0)
    return (np.abs(nx) ** n + np.abs(ny) ** n) <= 1.0


def sample_background(arr: np.ndarray) -> np.ndarray:
    """Median RGB from the four corners (matches full-bleed icon gradients)."""
    h, w = arr.shape[:2]
    patch = max(8, min(h, w) // 64)
    corners = np.concatenate(
        [
            arr[:patch, :patch, :3].reshape(-1, 3),
            arr[:patch, -patch:, :3].reshape(-1, 3),
            arr[-patch:, :patch, :3].reshape(-1, 3),
            arr[-patch:, -patch:, :3].reshape(-1, 3),
        ],
        axis=0,
    )
    return np.median(corners, axis=0)


def apply_mask(
    input_path: Path, output_path: Path, exponent: float, opaque: bool
) -> None:
    im = Image.open(input_path).convert("RGBA")
    w, h = im.size
    if w != h:
        raise SystemExit(f"Icon must be square, got {w}x{h}")

    mask = squircle_mask(w, exponent)
    arr = np.array(im, dtype=np.float64)

    if opaque:
        bg = sample_background(arr)
        alpha = arr[:, :, 3:4] / 255.0
        rgb = arr[:, :, :3] * alpha + bg * (1.0 - alpha)
        rgb[~mask] = bg
        out = Image.fromarray(rgb.astype(np.uint8), mode="RGB")
    else:
        arr[:, :, 3] = np.minimum(arr[:, :, 3], mask.astype(np.float64) * 255.0)
        out = Image.fromarray(arr.astype(np.uint8), mode="RGBA")

    out.save(output_path, "PNG")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument("-o", "--output", type=Path, default=None)
    parser.add_argument(
        "--exponent",
        type=float,
        default=5.0,
        help="Superellipse exponent (~5 matches macOS squircle)",
    )
    parser.add_argument(
        "--opaque",
        action=argparse.BooleanOptionalAction,
        default=False,
        help="Flatten squircle exterior to RGB (Dock looks square). Default keeps alpha for .icns.",
    )
    args = parser.parse_args()
    out = args.output or args.input
    apply_mask(args.input, out, args.exponent, args.opaque)


if __name__ == "__main__":
    main()