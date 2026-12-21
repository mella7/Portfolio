#!/usr/bin/env python3
"""Colour the avatar sprite sheets, one per accent colour.

    pip install --upgrade pillow
    python3 scripts/walker.py

Input : media/avatar/walk-tones.png   the walking avatar, 13 x 4 cells of 160x260
        media/avatar/tricks-tones.png its tricks, 12 x 7 cells of 240x300
        media/avatar/spin-tones.png   the seated avatar, 6 x 4 cells of 414x390
        All are indexed images with six values: 0 is transparent and 1 to 5
        run from the darkest tone to the lightest. Edit them in any pixel
        editor that keeps the palette, then run this script again.
Output: public/avatar-<walk|tricks|spin>-<theme>.webp

The walking and trick cells are twice the size they are shown at
(SITE.companion in src/data/site.mjs), so the avatar stays sharp on high-density screens.
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "media" / "avatar"

DARK = (23, 23, 23)
LIGHT = (247, 250, 252)
# The three middle tones of each theme, from shadow to light.
THEMES = {
    "red": ((137, 19, 33), (184, 37, 52), (230, 57, 70)),
    "yellow": ((245, 127, 23), (251, 192, 45), (255, 235, 59)),
    "green": ((46, 125, 50), (67, 160, 71), (102, 187, 106)),
    "blue": ((13, 71, 161), (25, 118, 210), (33, 150, 243)),
    "purple": ((74, 20, 140), (123, 31, 162), (156, 39, 176)),
}


def build(name, theme, tones):
    src = Image.open(SOURCE / f"{name}-tones.png")
    if src.mode != "P":
        raise SystemExit(f"{name}-tones.png must stay an indexed image")
    colours = [(0, 0, 0, 0)] + [(*c, 255) for c in (DARK, *tones, LIGHT)]
    out = Image.new("RGBA", src.size)
    out.putdata([colours[i] for i in src.tobytes()])
    target = ROOT / "public" / f"avatar-{name}-{theme}.webp"
    out.save(target, lossless=True, method=6)
    print("wrote", target.relative_to(ROOT), target.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    for theme, tones in THEMES.items():
        for name in ("walk", "tricks", "spin"):
            build(name, theme, tones)
