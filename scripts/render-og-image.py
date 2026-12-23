#!/usr/bin/env python3
"""Render the 1200x630 Postry social share image."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend" / "public" / "og-image.png"
W, H = 1200, 630

INK = (15, 12, 41)
CREAM = (246, 240, 230)
PEACH = (243, 201, 181)
VIOLET = (111, 82, 214)
PAPER = (243, 245, 251)
MUTED = (90, 95, 122)
WHITE = (255, 255, 255)

DOTS = [
    (28.10, 129.38, 9.00),
    (47.39, 108.40, 12.00),
    (74.52, 86.30, 15.50),
    (111.64, 65.59, 19.50),
    (160.10, 49.69, 24.00),
]


def font(name, size):
    return ImageFont.truetype(f"/usr/share/fonts/truetype/macos/{name}", size)


def draw_mark(draw, ox, oy, scale, fill):
    for cx, cy, r in DOTS:
        x = ox + (cx + 8) * scale
        y = oy + (cy + 24) * scale
        rr = r * scale
        draw.ellipse((x - rr, y - rr, x + rr, y + rr), fill=fill)
    # Tapered bounce trajectory under the dots.
    path = []
    for i in range(28):
        t = i / 27
        x = ox + (37 + t * 135) * scale
        y = oy + (145 - (t ** 0.72) * 66) * scale
        path.append((x, y))
    if len(path) > 1:
        draw.line(path, fill=fill, width=max(2, int(3.2 * scale)))


def rounded_rect(draw, box, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def main():
    img = Image.new("RGB", (W, H), INK)
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    glow = ImageDraw.Draw(overlay)
    glow.ellipse((620, -180, 1280, 420), fill=(111, 82, 214, 90))
    glow.ellipse((-160, 340, 420, 820), fill=(240, 185, 161, 70))
    overlay = overlay.filter(ImageFilter.GaussianBlur(70))
    img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")
    draw = ImageDraw.Draw(img)

    draw_mark(draw, 64, 48, 0.62, CREAM)
    draw.text((214, 72), "Postry", font=font("Inter-Medium.ttf", 48), fill=CREAM)

    draw.text((64, 210), "Sound like you.", font=font("Inter-Bold.ttf", 52), fill=CREAM)
    draw.text((64, 274), "Everywhere you post.", font=font("Inter-Bold.ttf", 52), fill=PEACH)
    draw.text(
        (64, 360),
        "Write, remix, schedule, and publish",
        font=font("Inter-Regular.ttf", 24),
        fill=(230, 226, 240),
    )
    draw.text(
        (64, 394),
        "across 9 platforms.",
        font=font("Inter-Regular.ttf", 24),
        fill=(230, 226, 240),
    )

    chip = (64, 468, 392, 528)
    rounded_rect(draw, chip, 16, PEACH)
    draw.text((86, 482), "$1  /  8-day trial", font=font("Inter-SemiBold.ttf", 26), fill=INK)

    card = (760, 118, 1140, 530)
    rounded_rect(draw, card, 22, PAPER)
    draw.text((784, 142), "Viral Library", font=font("Inter-SemiBold.ttf", 22), fill=INK)
    draw.text((784, 174), "Find a post worth remixing", font=font("Inter-Regular.ttf", 16), fill=MUTED)

    rows = [
        ("LinkedIn", (10, 102, 194), "Stopped discounting. Revenue held."),
        ("X", (17, 17, 17), "Price like you mean it."),
        ("Instagram", (193, 53, 132), "The call that saved the deal."),
    ]
    y = 220
    for name, color, caption in rows:
        rounded_rect(draw, (784, y, 1116, y + 84), 12, WHITE, outline=(221, 225, 239), width=1)
        draw.ellipse((802, y + 32, 822, y + 52), fill=color)
        draw.text((836, y + 18), name, font=font("Inter-SemiBold.ttf", 16), fill=INK)
        draw.text((836, y + 46), caption, font=font("Inter-Regular.ttf", 15), fill=MUTED)
        y += 96

    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT, "PNG", optimize=True)
    print(f"wrote {OUT} {img.size}")


if __name__ == "__main__":
    main()
