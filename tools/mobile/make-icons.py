"""Draw the Strop app icons: fine combed lines parting around a point, one accent line."""
import math
import sys
from pathlib import Path
from PIL import Image, ImageDraw

INK = (14, 14, 12)
LINE = (160, 156, 144)
ACCENT = (255, 75, 31)
out = Path(sys.argv[1] if len(sys.argv) > 1 else "assets")
out.mkdir(parents=True, exist_ok=True)


def draw(size: int, bg, inset: float) -> Image.Image:
    s = 4  # supersample for smooth lines
    W = size * s
    img = Image.new("RGBA", (W, W), bg)
    d = ImageDraw.Draw(img)
    x0, x1 = W * inset, W * (1 - inset)
    y0, y1 = W * inset, W * (1 - inset)
    h = y1 - y0
    n = 17
    px, py = W * 0.5, W * 0.5
    for i in range(n):
        base = y0 + (i + 0.5) * h / n
        accent = i == 7
        pts = []
        for k in range(97):
            x = x0 + (x1 - x0) * k / 96
            dx = (x - px) / (W * 0.13)
            dy = base - py
            side = 1 if dy >= 0 else -1
            push = 0.9 * h * 0.17 * math.exp(-dx * dx) * math.exp(-abs(dy) / (h * 0.24)) * side
            pts.append((x, base + push))
        d.line(pts, fill=ACCENT if accent else LINE + (255,), width=int(W * (0.011 if accent else 0.0055)), joint="curve")
    return img.resize((size, size), Image.LANCZOS)


draw(1024, INK + (255,), 0.14).convert("RGB").save(out / "icon.png")
# Android adaptive icon: transparent foreground, content inside the 66% safe zone.
draw(1024, (0, 0, 0, 0), 0.24).save(out / "adaptive-icon.png")
draw(1024, (0, 0, 0, 0), 0.30).save(out / "splash-icon.png")
draw(48, INK + (255,), 0.1).convert("RGB").save(out / "favicon.png")
print("icons written to", out)
