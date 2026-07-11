"""Generates jinglefork's favicon/app icons: a cute wooden fork on a
parchment rounded-square, matching the in-app color palette (style.css).
Run with: python scripts/make_icons.py
"""
from PIL import Image, ImageDraw
import os

WOOD = (138, 90, 52, 255)
WOOD_DARK = (107, 67, 36, 255)
PARCHMENT = (251, 241, 214, 255)
PARCHMENT_DARK = (236, 220, 174, 255)
ACCENT = (224, 118, 47, 255)

SS = 4  # supersampling factor for smooth edges


def draw_fork(size):
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # background: rounded square, parchment fill, wood border
    pad = S * 0.04
    radius = S * 0.22
    d.rounded_rectangle(
        [pad, pad, S - pad, S - pad], radius=radius,
        fill=PARCHMENT, outline=WOOD, width=int(S * 0.045),
    )

    cx = S / 2
    # --- fork silhouette ---
    tine_top = S * 0.20
    tine_bottom = S * 0.46
    neck_bottom = S * 0.60
    handle_bottom = S * 0.86

    tine_w = S * 0.052
    tine_gap = S * 0.085
    n_tines = 4
    total_w = tine_gap * (n_tines - 1) + tine_w
    start_x = cx - total_w / 2

    # tines (rounded rectangles)
    for i in range(n_tines):
        x0 = start_x + i * tine_gap
        x1 = x0 + tine_w
        d.rounded_rectangle(
            [x0, tine_top, x1, tine_bottom], radius=tine_w / 2, fill=WOOD_DARK,
        )

    # webbing/neck connecting tines into the handle (trapezoid)
    web_top_w = total_w
    web_bottom_w = S * 0.09
    d.polygon(
        [
            (cx - web_top_w / 2, tine_bottom - S * 0.02),
            (cx + web_top_w / 2, tine_bottom - S * 0.02),
            (cx + web_bottom_w / 2, neck_bottom),
            (cx - web_bottom_w / 2, neck_bottom),
        ],
        fill=WOOD_DARK,
    )

    # handle
    handle_w = S * 0.11
    d.rounded_rectangle(
        [cx - handle_w / 2, neck_bottom - S * 0.02, cx + handle_w / 2, handle_bottom],
        radius=handle_w / 2, fill=WOOD_DARK,
    )

    # small accent highlight (a little "sparkle" dot, playful touch)
    dot_r = S * 0.035
    dot_cx = cx + S * 0.20
    dot_cy = S * 0.24
    d.ellipse(
        [dot_cx - dot_r, dot_cy - dot_r, dot_cx + dot_r, dot_cy + dot_r],
        fill=ACCENT,
    )

    img = img.resize((size, size), Image.LANCZOS)
    return img


def main():
    out_dir = os.path.join(os.path.dirname(__file__), "..")
    icons_dir = os.path.join(out_dir, "icons")
    os.makedirs(icons_dir, exist_ok=True)

    sizes = [16, 32, 48, 64, 96, 128, 180, 192, 256, 384, 512]
    imgs = {}
    for s in sizes:
        imgs[s] = draw_fork(s)
        imgs[s].save(os.path.join(icons_dir, f"icon-{s}.png"))

    # favicon.ico with multiple embedded sizes (16/32/48) at repo root
    imgs[256].save(
        os.path.join(out_dir, "favicon.ico"),
        sizes=[(16, 16), (32, 32), (48, 48)],
    )

    # apple-touch-icon (used by some "add to home screen" / shortcut flows)
    imgs[180].save(os.path.join(out_dir, "apple-touch-icon.png"))

    print("done")


if __name__ == "__main__":
    main()
