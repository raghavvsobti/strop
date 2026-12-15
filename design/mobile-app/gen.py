#!/usr/bin/env python3
"""Generates the Strop mobile app canvas files (project/*.dc.html, canvas.json)."""
import json, math, os, datetime

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "project")
os.makedirs(OUT, exist_ok=True)

THEMES = {
    "ink":   dict(name="Ink",   g="#0E0E0C", s="#171714", r="#1F1F1B", i="#F2EFE6", m="#A09C90", l="#2B2A25", a="#FF4B1F", o="#0E0E0C"),
    "chalk": dict(name="Chalk", g="#F4F4F1", s="#FFFFFF", r="#EBEBE6", i="#111111", m="#5E5E58", l="#D9D9D2", a="#1D3FFF", o="#FFFFFF"),
    "moss":  dict(name="Moss",  g="#10201A", s="#162A22", r="#1D352B", i="#EDE8DA", m="#9DAE9F", l="#274236", a="#D6A94A", o="#10201A"),
    # Clay accent darkened from #B5421E to #A93D1B so accent text passes 4.5:1 on ground.
    "clay":  dict(name="Clay",  g="#EFE4DA", s="#F8F1EA", r="#E4D5C8", i="#2A1A14", m="#6E574B", l="#D3C0B1", a="#A93D1B", o="#FFF7F0"),
}

FONTS = ('<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,400..700'
         '&amp;family=Geist+Mono:wght@400;500&amp;family=Instrument+Sans:wght@400;500;600&amp;display=swap" rel="stylesheet">')

SANS = "font-family: 'Instrument Sans', system-ui, sans-serif"
DISP = "font-family: 'Bricolage Grotesque', 'Arial Narrow', sans-serif; font-stretch: 80%; letter-spacing: -0.03em; line-height: 1.1"
MONO = "font-family: 'Geist Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums"


def doc(title, T, body):
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
{FONTS}
<style>
body{{margin:0}}
button,input,textarea{{font:inherit;color:inherit;margin:0}}
textarea::placeholder{{color:{T['m']};opacity:1}}
a{{color:{T['i']}}}a:hover{{color:{T['a']}}}
.sr{{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}}
</style>
</helmet>
<div style="width: 390px; height: 844px; position: relative; overflow: hidden; box-sizing: border-box; background: {T['g']}; color: {T['i']}; {SANS}; font-size: 15px; line-height: 1.45; display: flex; flex-direction: column">
{body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":390,"height":844}}}}'>
class Component extends DCLogic {{
renderVals() {{
return {{}};
}}
}}
</script>
</body>
</html>
"""

# ---------- line art ----------

def f1(v):
    s = f"{v:.1f}"
    return s[:-2] if s.endswith(".0") else s


def smooth(pts):
    """Catmull-Rom through pts, as one cubic path."""
    d = f"M{f1(pts[0][0])} {f1(pts[0][1])}"
    for k in range(len(pts) - 1):
        p0 = pts[k - 1] if k > 0 else pts[k]
        p1, p2 = pts[k], pts[k + 1]
        p3 = pts[k + 2] if k + 2 < len(pts) else p2
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        d += f"C{f1(c1[0])} {f1(c1[1])} {f1(c2[0])} {f1(c2[1])} {f1(p2[0])} {f1(p2[1])}"
    return d


def field(w, h, gap, cx, cy, rx, ry, color, sw=1, amp=3.0, lam=300, drift=0.0, settle=0.0,
          step=26, seed=0.0, opacity=None, style=""):
    """A field of combed lines that part in a lens around (cx, cy).
    settle: 0..1, how much the waves calm toward the bottom of the field."""
    paths = []
    n = int((h + 40) / gap) + 2
    for i in range(n):
        y0 = -20 + i * gap + gap / 2
        pts = []
        x = -step
        while x <= w + step:
            g = math.exp(-((x - cx) / rx) ** 2)
            dy = y0 - cy
            r = ry * g
            sgn = 1 if dy >= 0 else -1
            y = cy + sgn * math.sqrt(dy * dy + r * r)
            calm = 1 - settle * max(0.0, min(1.0, y0 / h))
            ph = seed + i * 0.21 + 0.4 * math.sin(i * 0.37)
            y += calm * amp * (1 - 0.7 * g) * math.sin(2 * math.pi * x / lam + ph)
            y += calm * amp * 0.6 * math.sin(2 * math.pi * x / (lam * 2.3) - ph * 0.5)
            y += drift * (x - w / 2) * (1 - g)
            pts.append((x, y))
            x += step
        paths.append(f'<path d="{smooth(pts)}"/>')
    op = f' stroke-opacity="{opacity}"' if opacity else ""
    return (f'<svg aria-hidden="true" width="{w}" height="{h}" viewBox="0 0 {w} {h}" style="display: block; {style}">'
            f'<g fill="none" stroke="{color}" stroke-width="{sw}" stroke-linecap="square"{op}>' + "".join(paths) + "</g></svg>")


def hatch(uid, color, w="100%", h="100%", gap=6, sw=1, bg=None, style="position: absolute; inset: 0"):
    rect_bg = f'<rect width="100%" height="100%" fill="{bg}"/>' if bg else ""
    return (f'<svg aria-hidden="true" width="{w}" height="{h}" style="{style}">'
            f'<defs><pattern id="{uid}" width="{gap}" height="{gap}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
            f'<line x1="0" y1="0" x2="0" y2="{gap}" stroke="{color}" stroke-width="{sw}"/></pattern></defs>'
            f'{rect_bg}<rect width="100%" height="100%" fill="url(#{uid})"/></svg>')


def avatar(kind, size, T, uid):
    """Unique line pattern per barber, clipped to a circle."""
    s = size
    c = s / 2
    ln = []
    if kind == "idris":      # diagonal combed lines
        for k in range(-s, s * 2, 5):
            ln.append(f"M{k} 0L{k - s} {s}")
    elif kind == "tomas":    # horizontal waves
        for k in range(2, s, 5):
            pts = [(x, k + 2.2 * math.sin(x / s * 2 * math.pi * 1.2 + k * 0.15)) for x in range(-4, s + 8, 7)]
            ln.append(smooth(pts))
    elif kind == "kenji":    # offset rings
        for rr in range(4, s, 5):
            ln.append(f"M{f1(s * 0.3 - rr)} {f1(s * 0.72)}a{rr} {rr} 0 1 0 {2 * rr} 0a{rr} {rr} 0 1 0 {-2 * rr} 0")
    elif kind == "rafael":   # vertical lines parting in a lens
        for k in range(2, s, 5):
            pts = []
            for y in range(-4, s + 8, 6):
                g = math.exp(-((y - c) / (s * 0.3)) ** 2)
                dx = k - c
                sg = 1 if dx >= 0 else -1
                pts.append((c + sg * math.sqrt(dx * dx + (s * 0.16 * g) ** 2), y))
            ln.append(smooth(pts))
    elif kind == "any":      # fan from one corner
        for a in range(0, 91, 9):
            t = math.radians(a)
            ln.append(f"M0 {s}L{f1(s * 1.5 * math.cos(t))} {f1(s - s * 1.5 * math.sin(t))}")
    return (f'<svg aria-hidden="true" width="{s}" height="{s}" viewBox="0 0 {s} {s}" style="display: block; flex: none">'
            f'<defs><clipPath id="{uid}"><circle cx="{c}" cy="{c}" r="{c}"/></clipPath></defs>'
            f'<circle cx="{c}" cy="{c}" r="{c}" fill="{T["r"]}"/>'
            f'<g clip-path="url(#{uid})" fill="none" stroke="{T["i"]}" stroke-width="1" stroke-linecap="square">'
            + "".join(f'<path d="{d}"/>' for d in ln) +
            f'</g><circle cx="{c}" cy="{c}" r="{c - 0.5}" fill="none" stroke="{T["l"]}"/></svg>')


def icon(d, T, size=20, color=None):
    return (f'<svg aria-hidden="true" width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="{color or T["i"]}" '
            f'stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter" style="display: block">{d}</svg>')

BACK = '<path d="M15 5L8 12L15 19"/>'
CLOSE = '<path d="M6 6L18 18M18 6L6 18"/>'
CAL = '<path d="M4 6H20V20H4Z"/><path d="M4 10H20M8 3V7M16 3V7"/>'


def nav(T, items, current):
    cells = []
    for it in items:
        cur = it == current
        mark = f'<span aria-hidden="true" style="width: 16px; height: 2px; background: {T["a"] if cur else "transparent"}"></span>'
        cur_attr = ' aria-current="page"' if cur else ""
        cells.append(f'<a href="#"{cur_attr} style="flex: 1; min-height: 48px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; text-decoration: none; color: {T["i"] if cur else T["m"]}; font-size: 13px; font-weight: {500 if cur else 400}">{mark}{it}</a>')
    return (f'<nav aria-label="Main" style="flex: none; height: 64px; box-sizing: border-box; border-top: 1px solid {T["l"]}; display: flex; padding: 0 8px 8px">'
            + "".join(cells) + "</nav>")


def btn_primary(T, label, extra="", href=None, right=""):
    inner = f'<span>{label}</span>{right}'
    st = (f'flex: none; height: 56px; box-sizing: border-box; border: 0; border-radius: 4px; background: {T["a"]}; color: {T["o"]}; '
          f'font-size: 17px; font-weight: 600; padding: 0 20px; display: flex; align-items: center; justify-content: space-between; text-decoration: none; cursor: pointer; {extra}')
    if href:
        return f'<a href="{href}" style="{st}">{inner}</a>'
    return f'<button type="button" style="{st}">{inner}</button>'


def btn_line(T, label, extra=""):
    return (f'<button type="button" style="height: 44px; box-sizing: border-box; border: 1px solid {T["l"]}; border-radius: 4px; background: transparent; '
            f'font-size: 15px; font-weight: 500; padding: 0 16px; cursor: pointer; {extra}">{label}</button>')

# ---------- screens ----------

BARBERS = [("Idris", "idris", "4.9"), ("Tomas", "tomas", "4.8"), ("Kenji", "kenji", "4.9"), ("Rafael", "rafael", "4.7")]


def home(T, key):
    band = field(390, 76, 5, 286, 40, 130, 12, T["m"], sw=1, amp=2.4, lam=210, drift=-0.05, seed=1.3, step=22)
    barbers = "".join(
        f'<a href="Barber.dc.html" style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; text-decoration: none; color: {T["i"]}">'
        f'{avatar(k, 56, T, f"av-{key}-{k}")}'
        f'<span style="display: flex; flex-direction: column"><span style="font-size: 15px; font-weight: 500">{n}</span>'
        f'<span style="{MONO}; font-size: 13px; color: {T["m"]}"><span class="sr">Rating </span>{r}</span></span></a>'
        for n, k, r in BARBERS)
    body = f"""<header style="padding: 56px 24px 0; display: flex; flex-direction: column; gap: 12px">
<h1 style="margin: 0; {DISP}; font-size: 64px; font-weight: 650; line-height: 1">Halden<br>Barber Co.</h1>
<p style="margin: 0; display: flex; align-items: center; gap: 10px">
<span aria-hidden="true" style="width: 8px; height: 8px; border-radius: 50%; background: {T['a']}"></span>
<span style="font-weight: 500">Open now</span>
<span style="{MONO}; font-size: 13px; color: {T['m']}">Today 9:00 AM to 7:00 PM</span>
</p>
</header>
<div style="margin-top: 20px; flex: none">{band}</div>
<section aria-labelledby="nv-{key}" style="margin: 20px 24px 0; padding: 18px 20px; background: {T['s']}; border: 1px solid {T['l']}; border-radius: 14px; display: flex; flex-direction: column; gap: 6px">
<div style="display: flex; justify-content: space-between; align-items: baseline">
<h2 id="nv-{key}" style="margin: 0; {MONO}; font-size: 11px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: {T['m']}">Next visit</h2>
<span style="font-size: 13px; color: {T['m']}">Thu, Dec 17</span>
</div>
<div style="display: flex; justify-content: space-between; align-items: center">
<p style="margin: 0; {MONO}; font-size: 40px; font-weight: 500; letter-spacing: -0.02em; line-height: 1.1">4:30<span style="font-size: 17px; margin-left: 6px; color: {T['m']}">PM</span></p>
{btn_line(T, "Reschedule")}
</div>
<p style="margin: 0">Cut + beard with Idris <span style="{MONO}; font-size: 13px; color: {T['m']}; margin-left: 4px">45 min, $50</span></p>
</section>
<section aria-labelledby="bb-{key}" style="margin: 28px 24px 0; display: flex; flex-direction: column; gap: 12px">
<h2 id="bb-{key}" style="margin: 0; font-size: 17px; font-weight: 600">Barbers</h2>
<div style="display: flex; gap: 16px">{barbers}</div>
</section>
<div style="flex: 1"></div>
<div style="padding: 0 24px 12px; display: flex; flex-direction: column">
{btn_primary(T, "Book a chair", href="Barber.dc.html", right=f'<span style="{MONO}; font-size: 13px; font-weight: 500">Next free 11:15</span>')}
</div>
{nav(T, ["Home", "Visits", "You"], "Home")}"""
    return doc(f"Halden Barber Co. home, {T['name']} theme", T, body)


def topbar(T, left_icon, left_label, middle="", right=""):
    return (f'<div style="flex: none; padding: 48px 16px 0 12px; height: 92px; box-sizing: border-box; display: flex; align-items: center; gap: 8px">'
            f'<a href="Main.dc.html" aria-label="{left_label}" style="width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; color: {T["i"]}">{icon(left_icon, T, 22)}</a>'
            f'<div style="flex: 1; min-width: 0">{middle}</div>{right}</div>')


def pick_barber(T):
    rows = [("Any barber", "any", None, "First free, today 11:15", False)] + [
        ("Idris", "idris", "4.9", "Next free tomorrow 10:30", True),
        ("Tomas", "tomas", "4.8", "Next free today 11:15", False),
        ("Kenji", "kenji", "4.9", "Next free today 3:00", False),
        ("Rafael", "rafael", "4.7", "Next free Wed 9:30", False)]
    def radio(on):
        if on:
            return (f'<span aria-hidden="true" style="width: 20px; height: 20px; box-sizing: border-box; border-radius: 50%; border: 6px solid {T["a"]}; background: {T["o"]}; flex: none"></span>')
        return f'<span aria-hidden="true" style="width: 20px; height: 20px; box-sizing: border-box; border-radius: 50%; border: 1.5px solid {T["m"]}; flex: none"></span>'
    br = ""
    for n, k, r, sub, on in rows:
        rating = f'<span style="{MONO}; font-size: 13px; color: {T["m"]}; margin-left: 8px"><span class="sr">Rating </span>{r}</span>' if r else ""
        br += (f'<button type="button" aria-pressed="{"true" if on else "false"}" style="width: 100%; height: 60px; box-sizing: border-box; border: 0; border-top: 1px solid {T["l"]}; '
               f'background: {T["s"] if on else "transparent"}; display: flex; align-items: center; gap: 14px; padding: 0 12px; text-align: left; cursor: pointer">'
               f'{avatar(k, 40, T, "pb-" + k)}<span style="flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3">'
               f'<span style="font-size: 17px; font-weight: 500">{n}{rating}</span>'
               f'<span style="{MONO}; font-size: 13px; color: {T["m"]}">{sub}</span></span>{radio(on)}</button>')
    services = [("Cut", "30 min", "$35", False), ("Beard", "20 min", "$20", False), ("Cut + beard", "45 min", "$50", True)]
    sr = ""
    for n, d, p, on in services:
        sr += (f'<button type="button" aria-pressed="{"true" if on else "false"}" style="width: 100%; height: 52px; box-sizing: border-box; border: 0; border-top: 1px solid {T["l"]}; '
               f'background: {T["s"] if on else "transparent"}; display: flex; align-items: center; gap: 14px; padding: 0 12px; text-align: left; cursor: pointer">'
               f'{radio(on)}<span style="flex: 1; font-size: 17px; font-weight: 500">{n}<span style="{MONO}; font-size: 13px; font-weight: 400; color: {T["m"]}; margin-left: 10px">{d}</span></span>'
               f'<span style="{MONO}; font-size: 17px">{p}</span></button>')
    label = f"{MONO}; font-size: 11px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: {T['m']}; margin: 0 0 8px"
    body = f"""{topbar(T, BACK, "Back to home", right=f'<span style="{MONO}; font-size: 13px; color: {T["m"]}">Step 1 of 2</span>')}
<div style="padding: 8px 24px 0; display: flex; flex-direction: column; flex: 1">
<h1 style="margin: 0; {DISP}; font-size: 40px; font-weight: 650">Book a chair</h1>
<h2 style="{label}; margin-top: 20px">Barber</h2>
<div style="display: flex; flex-direction: column; border-bottom: 1px solid {T['l']}">{br}</div>
<h2 style="{label}; margin-top: 24px">Service</h2>
<div style="display: flex; flex-direction: column; border-bottom: 1px solid {T['l']}">{sr}</div>
<div style="flex: 1"></div>
<div style="padding-bottom: 24px; display: flex; flex-direction: column">
{btn_primary(T, "Pick a time", href="Time.dc.html", right=f'<span style="{MONO}; font-size: 15px; font-weight: 500">Idris, $50</span>')}
</div>
</div>"""
    return doc("Pick barber and service", T, body)


def pick_time(T):
    days = [("Mon", "14", "today"), ("Tue", "15", ""), ("Wed", "16", ""), ("Thu", "17", "sel"), ("Fri", "18", ""), ("Sat", "19", ""), ("Sun", "20", "closed")]
    ds = ""
    for wd, dn, st in days:
        if st == "closed":
            ds += (f'<button type="button" disabled aria-label="Sunday 20, closed" style="flex: 1; height: 60px; position: relative; overflow: hidden; box-sizing: border-box; border: 1px solid {T["l"]}; border-radius: 4px; background: transparent; padding: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; color: {T["m"]}">'
                   f'{hatch("hd", T["l"], gap=5)}<span style="position: relative; {MONO}; font-size: 11px; background: {T["g"]}; padding: 0 2px">{wd}</span><span style="position: relative; {MONO}; font-size: 13px; background: {T["g"]}; padding: 0 2px; margin-top: 2px">Shut</span></button>')
            continue
        sel = st == "sel"
        bg = T["a"] if sel else "transparent"
        fg = T["o"] if sel else T["i"]
        bd = T["a"] if sel else T["l"]
        sub = f'<span style="font-size: 11px; color: {T["m"]}">{wd}</span>' if not sel else f'<span style="font-size: 11px">{wd}</span>'
        ds += (f'<button type="button" aria-pressed="{"true" if sel else "false"}" style="flex: 1; height: 60px; box-sizing: border-box; border: 1px solid {bd}; border-radius: 4px; background: {bg}; color: {fg}; padding: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; {MONO}; cursor: pointer">'
               f'{sub}<span style="font-size: 22px; font-weight: 500; line-height: 1">{dn}</span></button>')

    hid = [0]
    def slot(t, taken=False):
        if taken:
            hid[0] += 1
            return (f'<button type="button" disabled aria-label="{t}, taken" style="height: 40px; position: relative; overflow: hidden; box-sizing: border-box; border: 1px solid {T["l"]}; border-radius: 4px; background: transparent; padding: 0; color: {T["m"]}; {MONO}; font-size: 20px">'
                    f'{hatch("ht" + str(hid[0]), T["l"], gap=5)}<span style="position: relative; text-decoration: line-through; text-decoration-thickness: 1px">{t}</span></button>')
        return (f'<button type="button" style="height: 40px; box-sizing: border-box; border: 1px solid {T["l"]}; border-radius: 4px; background: {T["s"]}; padding: 0; {MONO}; font-size: 20px; cursor: pointer">{t}</button>')

    def group(name, rng, cells):
        return (f'<section style="display: flex; flex-direction: column; gap: 8px"><div style="display: flex; justify-content: space-between; align-items: baseline">'
                f'<h2 style="margin: 0; font-size: 15px; font-weight: 600">{name}</h2><span style="{MONO}; font-size: 11px; color: {T["m"]}">{rng}</span></div>'
                f'<div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px">{cells}</div></section>')

    lens = field(342, 56, 4, 171, 28, 92, 15, T["a"], sw=1, amp=1.6, lam=140, seed=0.6, step=18)
    selected = (f'<button type="button" aria-pressed="true" style="grid-column: 1 / -1; height: 56px; position: relative; overflow: hidden; box-sizing: border-box; border: 1.5px solid {T["a"]}; border-radius: 4px; background: {T["g"]}; padding: 0; cursor: pointer">'
                f'<span style="position: absolute; inset: 0">{lens}</span>'
                f'<span style="position: relative; {MONO}; font-size: 22px; font-weight: 500; color: {T["i"]}">4:30</span></button>')
    morning = group("Morning", "9:00 to 12:00", slot("9:00", 1) + slot("9:30", 1) + slot("10:00") + slot("10:30") + slot("11:00", 1) + slot("11:30"))
    afternoon = group("Afternoon", "12:00 to 5:00", slot("12:00") + slot("12:30", 1) + slot("1:00", 1) + slot("1:30") + slot("2:00") + slot("2:30", 1) + slot("3:00", 1) + slot("3:30", 1) + slot("4:00", 1) + selected)
    closed = (f'<div style="grid-column: 1 / -1; height: 40px; box-sizing: border-box; border-radius: 4px; background: {T["r"]}; display: flex; align-items: center; padding: 0 12px; {MONO}; font-size: 13px; color: {T["m"]}">Closed from 7:00 PM</div>')
    evening = group("Evening", "5:00 to 7:00", slot("5:00", 1) + slot("5:30") + slot("6:00") + slot("6:15") + closed)

    middle = f'<h1 style="margin: 0; {DISP}; font-size: 28px; font-weight: 650">Pick a time</h1>'
    body = f"""{topbar(T, BACK, "Back to barber and service", middle=middle, right=f'<span style="{MONO}; font-size: 13px; color: {T["m"]}">Step 2 of 2</span>')}
<div style="padding: 4px 24px 0; display: flex; flex-direction: column; flex: 1">
<p style="margin: 0 0 12px; font-size: 15px; color: {T['m']}">Idris, cut + beard, 45 min</p>
<div role="group" aria-label="Day" style="display: flex; gap: 6px">{ds}</div>
<div style="display: flex; flex-direction: column; gap: 16px; margin-top: 20px">{morning}{afternoon}{evening}</div>
<div style="flex: 1"></div>
<div style="padding-bottom: 20px; display: flex; flex-direction: column; gap: 10px">
<p style="margin: 0; {MONO}; font-size: 13px; color: {T['m']}">Thu, Dec 17. Ends 5:15 PM. $50 at the shop.</p>
{btn_primary(T, "Book 4:30 with Idris", href="Confirmed.dc.html", right=f'<span aria-hidden="true" style="{MONO}; font-size: 15px">Thu</span>')}
</div>
</div>"""
    return doc("Pick a time", T, body)


def confirmed(T):
    band = field(390, 248, 6, 195, 122, 150, 46, T["m"], sw=1, amp=4.5, lam=230, drift=0.0, settle=0.85, seed=2.2, step=22)
    body = f"""<div style="flex: none; padding: 48px 16px 0 24px; height: 92px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between">
<p style="margin: 0; {MONO}; font-size: 11px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: {T['a']}">Booked</p>
<a href="Main.dc.html" style="min-width: 44px; height: 44px; display: flex; align-items: center; justify-content: flex-end; font-weight: 500; text-decoration: none">Done</a>
</div>
<div style="position: relative; height: 248px; flex: none; margin-top: 4px">
{band}
<p style="position: absolute; left: 0; right: 0; top: 92px; margin: 0; text-align: center; {MONO}; font-size: 64px; font-weight: 500; letter-spacing: -0.03em; line-height: 1">4:30<span style="font-size: 17px; letter-spacing: 0; margin-left: 6px; color: {T['m']}">PM</span></p>
</div>
<div style="padding: 24px 24px 0; display: flex; flex-direction: column; gap: 6px">
<h1 style="margin: 0; {DISP}; font-size: 40px; font-weight: 650">See you Thursday</h1>
<p style="margin: 0; font-size: 17px">Cut + beard with Idris</p>
</div>
<dl style="margin: 20px 24px 0; display: flex; flex-direction: column; border-bottom: 1px solid {T['l']}">
<div style="display: flex; justify-content: space-between; align-items: center; height: 44px; border-top: 1px solid {T['l']}"><dt style="color: {T['m']}">When</dt><dd style="margin: 0; {MONO}; font-size: 15px">Dec 17, 4:30 to 5:15</dd></div>
<div style="display: flex; justify-content: space-between; align-items: center; height: 44px; border-top: 1px solid {T['l']}"><dt style="color: {T['m']}">Where</dt><dd style="margin: 0">Halden Barber Co.</dd></div>
<div style="display: flex; justify-content: space-between; align-items: center; height: 44px; border-top: 1px solid {T['l']}"><dt style="color: {T['m']}">Pay</dt><dd style="margin: 0"><span style="{MONO}">$50</span> at the shop</dd></div>
</dl>
<div style="flex: 1"></div>
<div style="padding: 0 24px 24px; display: flex; flex-direction: column; gap: 8px">
{btn_primary(T, "Add to calendar", right=icon(CAL, T, 22, T["o"]))}
{btn_line(T, "Change or cancel", "height: 48px")}
</div>"""
    return doc("Booking confirmed", T, body)


def review(T):
    def comb(n, on, uid):
        c = T["a"] if on else T["m"]
        xs = [24 + (k - (n - 1) / 2) * 6 for k in range(n)]
        lines = "".join(f'<path d="M{f1(x)} 12V36"/>' for x in xs)
        return (f'<svg aria-hidden="true" width="48" height="48" viewBox="0 0 48 48" style="display: block"><g stroke="{c}" stroke-width="1.5" stroke-linecap="square">{lines}</g></svg>')
    words = ["Poor", "Fair", "Good", "Great", "Sharp"]
    def rating(name, val):
        btns = ""
        for k in range(1, 6):
            on = k <= val
            cur = k == val
            btns += (f'<button type="button" aria-pressed="{"true" if cur else "false"}" aria-label="{k} of 5, {words[k-1]}" style="flex: 1; height: 56px; box-sizing: border-box; padding: 0; border-radius: 4px; cursor: pointer; '
                     f'display: flex; align-items: center; justify-content: center; border: {"1.5px solid " + T["a"] if cur else "1px solid " + T["l"]}; background: {T["s"] if on else "transparent"}">{comb(k, on, name)}</button>')
        return (f'<fieldset style="margin: 0; padding: 0; border: 0; display: flex; flex-direction: column; gap: 8px">'
                f'<legend style="padding: 0; width: 100%; display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px">'
                f'<span style="font-size: 17px; font-weight: 600">{name}</span><span style="{MONO}; font-size: 13px; color: {T["m"]}">{words[val-1]}, {val} of 5</span></legend>'
                f'<div style="display: flex; gap: 8px">{btns}</div></fieldset>')
    body = f"""{topbar(T, CLOSE, "Close", right=f'<button type="button" style="height: 44px; padding: 0 8px; border: 0; background: transparent; color: {T["m"]}; font-size: 15px; cursor: pointer">Skip</button>')}
<div style="padding: 8px 24px 0; display: flex; flex-direction: column; flex: 1">
<h1 style="margin: 0; {DISP}; font-size: 40px; font-weight: 650">How was Thursday?</h1>
<p style="margin: 6px 0 0; color: {T['m']}">Cut + beard with Idris, Dec 17. Each part gets its own score.</p>
<div style="display: flex; flex-direction: column; gap: 20px; margin-top: 24px">
{rating("Cut", 5)}
{rating("Beard", 4)}
{rating("Service", 5)}
</div>
<div style="display: flex; flex-direction: column; gap: 8px; margin-top: 24px">
<label for="rv-note" style="font-size: 15px; font-weight: 600">A note for Idris</label>
<textarea id="rv-note" rows="3" placeholder="Optional. Only Idris and the shop see it." style="height: 92px; box-sizing: border-box; resize: none; padding: 12px; border: 1px solid {T['l']}; border-radius: 4px; background: {T['s']}; font-size: 15px; line-height: 1.45"></textarea>
</div>
<div style="flex: 1"></div>
<div style="padding-bottom: 24px; display: flex; flex-direction: column">
{btn_primary(T, "Send review", right=f'<span style="{MONO}; font-size: 13px; font-weight: 500">3 of 3 rated</span>')}
</div>
</div>"""
    return doc("Review visit", T, body)


def barber_today(T):
    start = 10 * 60
    ppm = 1.1
    def y(h, m):
        return round(((h * 60 + m) - start) * ppm, 1)
    hours = ""
    for h in range(10, 16):
        top = y(h, 0)
        lab = f"{h if h <= 12 else h - 12}:00"
        hours += (f'<div aria-hidden="true" style="position: absolute; left: 0; right: 0; top: {top}px; border-top: 1px solid {T["l"]}"></div>'
                  f'<span style="position: absolute; left: 0; top: {top + 3}px; {MONO}; font-size: 11px; color: {T["m"]}">{lab}</span>')
    def blk(a, b, name, svc, state):
        top = y(*a)
        hgt = round(y(*b) - top - 3, 1)
        if state == "done":
            st = f"background: transparent; border: 1px solid {T['l']}; color: {T['m']}"
            tag = f'<span style="{MONO}; font-size: 11px">Done</span>'
        elif state == "now":
            st = f"background: {T['r']}; border: 1px solid {T['l']}"
            tag = f'<span style="{MONO}; font-size: 11px; color: {T["m"]}">In chair</span>'
        elif state == "next":
            st = f"background: {T['s']}; border: 1.5px solid {T['a']}"
            tag = f'<span style="{MONO}; font-size: 11px; color: {T["a"]}">Next</span>'
        else:
            st = f"background: {T['s']}; border: 1px solid {T['l']}"
            tag = ""
        return (f'<li style="position: absolute; left: 48px; right: 0; top: {top + 1}px; height: {hgt}px; box-sizing: border-box; border-radius: 4px; {st}; padding: 0 10px; display: flex; align-items: center; gap: 8px; overflow: hidden">'
                f'<span style="font-weight: 500; white-space: nowrap">{name}</span><span style="flex: 1; min-width: 0; font-size: 13px; color: {T["m"]}; white-space: nowrap">{svc}</span>{tag}</li>')
    def gap(a, b, label, uid, action=True):
        top = y(*a)
        hgt = round(y(*b) - top - 3, 1)
        act = (f'<button type="button" style="position: relative; height: 44px; padding: 0 14px; border: 1px solid {T["l"]}; border-radius: 4px; background: {T["g"]}; font-size: 15px; font-weight: 500; cursor: pointer">Add walk-in</button>') if action else ""
        return (f'<li style="position: absolute; left: 48px; right: 0; top: {top + 1}px; height: {hgt}px; box-sizing: border-box; border-radius: 4px; border: 1px dashed {T["m"]}; overflow: hidden; display: flex; align-items: center; justify-content: space-between; padding: 0 8px 0 10px">'
                f'{hatch(uid, T["l"], gap=6)}<span style="position: relative; {MONO}; font-size: 13px; background: {T["g"]}; padding: 2px 4px">{label}</span>{act}</li>')
    now_top = y(11, 5)
    timeline = f"""<div style="position: relative; height: {y(15, 0) + 14}px; margin-top: 12px">
{hours}
<ol aria-label="Appointments" style="list-style: none; margin: 0; padding: 0">
{blk((10, 0), (10, 30), "Dan K.", "Cut", "done")}
{blk((10, 30), (11, 15), "Leo M.", "Cut + beard", "now")}
{blk((11, 15), (12, 0), "Sam R.", "Cut + beard", "next")}
{gap((12, 0), (13, 0), "Free, 60 min", "gp1")}
{blk((13, 0), (13, 30), "Ana P.", "Beard", "")}
{blk((13, 30), (14, 15), "Marc T.", "Cut + beard", "")}
{blk((14, 15), (14, 45), "Joel B.", "Cut", "")}
</ol>
<div aria-label="Now, 11:05" style="position: absolute; left: 0; right: 0; top: {now_top - 9}px; height: 18px; display: flex; align-items: center">
<span style="{MONO}; font-size: 11px; font-weight: 500; background: {T['a']}; color: {T['o']}; padding: 1px 4px; border-radius: 2px">11:05</span>
<span aria-hidden="true" style="flex: 1; height: 2px; background: {T['a']}"></span>
</div>
</div>"""
    body = f"""<header style="padding: 48px 24px 0; display: flex; justify-content: space-between; align-items: flex-end">
<h1 style="margin: 0; {DISP}; font-size: 40px; font-weight: 650">Today</h1>
<p style="margin: 0 0 4px; text-align: right; display: flex; flex-direction: column; line-height: 1.3"><span style="{MONO}; font-size: 13px">Mon, Dec 14</span><span style="font-size: 13px; color: {T['m']}">Idris, chair 2</span></p>
</header>
<section aria-labelledby="nx" style="margin: 20px 24px 0; padding: 18px 20px; background: {T['s']}; border: 1px solid {T['l']}; border-radius: 14px; display: flex; flex-direction: column; gap: 6px">
<h2 id="nx" style="margin: 0; {MONO}; font-size: 11px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: {T['m']}">Next, in 10 min</h2>
<div style="display: flex; justify-content: space-between; align-items: center">
<p style="margin: 0; {MONO}; font-size: 40px; font-weight: 500; letter-spacing: -0.02em; line-height: 1.1">11:15</p>
<button type="button" style="height: 48px; padding: 0 20px; border: 0; border-radius: 4px; background: {T['a']}; color: {T['o']}; font-size: 17px; font-weight: 600; cursor: pointer">Check in</button>
</div>
<p style="margin: 0"><span style="font-size: 17px; font-weight: 500">Sam R.</span><span style="font-size: 13px; color: {T['m']}; margin-left: 8px">Cut + beard, 45 min, first visit</span></p>
</section>
<section aria-labelledby="cs" style="margin: 24px 24px 0">
<div style="display: flex; justify-content: space-between; align-items: baseline">
<h2 id="cs" style="margin: 0; font-size: 17px; font-weight: 600">Chair schedule</h2>
<span style="{MONO}; font-size: 13px; color: {T['m']}">6 booked</span>
</div>
{timeline}
</section>
<div style="flex: 1"></div>
{nav(T, ["Today", "Week", "Earnings", "Me"], "Today")}"""
    return doc("Barber today", T, body)


def earnings(T):
    data = [("Mon", 260), ("Tue", 280), ("Wed", 240), ("Thu", 330), ("Fri", 380), ("Sat", 350), ("Sun", 0)]
    W, H = 342, 176
    base = H - 22
    top = 18
    mx = 400
    cw = W / 7
    bw = 30
    parts = [f'<defs><pattern id="eh" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="{T["m"]}" stroke-width="1"/></pattern>'
             f'<pattern id="ea" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="{T["a"]}" stroke-width="1.5"/></pattern></defs>']
    for k, (d, v) in enumerate(data):
        x = k * cw + (cw - bw) / 2
        cxm = k * cw + cw / 2
        best = v == max(x2 for _, x2 in data)
        if v:
            bh = (base - top) * v / mx
            yy = base - bh
            parts.append(f'<rect x="{f1(x)}" y="{f1(yy)}" width="{bw}" height="{f1(bh)}" fill="url(#{"ea" if best else "eh"})" stroke="{T["a"] if best else T["m"]}" stroke-width="1"/>')
            parts.append(f'<text x="{f1(cxm)}" y="{f1(yy - 6)}" text-anchor="middle" fill="{T["i"] if best else T["m"]}">{v}</text>')
        else:
            parts.append(f'<text x="{f1(cxm)}" y="{base - 6}" text-anchor="middle" fill="{T["m"]}">Shut</text>')
        parts.append(f'<text x="{f1(cxm)}" y="{H - 4}" text-anchor="middle" fill="{T["m"]}">{d}</text>')
    parts.append(f'<line x1="0" y1="{base + 0.5}" x2="{W}" y2="{base + 0.5}" stroke="{T["l"]}"/>')
    chart = (f'<svg role="img" aria-label="Income by day, Dec 7 to 13: Mon $260, Tue $280, Wed $240, Thu $330, Fri $380, Sat $350, Sunday closed." width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
             f'style="display: block; font-family: \'Geist Mono\', ui-monospace, monospace; font-size: 11px">' + "".join(parts) + "</svg>")

    def meter(name, val, n):
        ticks = 42
        on = round(ticks * float(val) / 5)
        tk = "".join(f'<path d="M{k * 4 + 0.5} 2V18" stroke="{T["i"] if k < on else T["l"]}"/>' for k in range(ticks))
        return (f'<div style="display: flex; align-items: center; gap: 12px; height: 40px; border-top: 1px solid {T["l"]}">'
                f'<span style="width: 64px; font-weight: 500">{name}</span>'
                f'<svg aria-hidden="true" width="168" height="20" viewBox="0 0 168 20" style="display: block; flex: none"><g stroke-width="1">{tk}</g></svg>'
                f'<span style="flex: 1; text-align: right; {MONO}; font-size: 17px">{val}</span>'
                f'<span style="width: 28px; text-align: right; {MONO}; font-size: 11px; color: {T["m"]}"><span class="sr">from </span>{n}</span></div>')
    seg = (f'<div role="group" aria-label="Period" style="display: flex; border: 1px solid {T["l"]}; border-radius: 4px; padding: 2px; gap: 2px">'
           f'<button type="button" aria-pressed="true" style="height: 40px; padding: 0 14px; border: 0; border-radius: 3px; background: {T["r"]}; font-size: 15px; font-weight: 500; cursor: pointer">Week</button>'
           f'<button type="button" aria-pressed="false" style="height: 40px; padding: 0 14px; border: 0; border-radius: 3px; background: transparent; color: {T["m"]}; font-size: 15px; cursor: pointer">Month</button></div>')
    stat = lambda lab, v: (f'<div style="display: flex; flex-direction: column"><span style="font-size: 13px; color: {T["m"]}">{lab}</span><span style="{MONO}; font-size: 17px">{v}</span></div>')
    body = f"""<header style="padding: 48px 24px 0; display: flex; justify-content: space-between; align-items: center">
<h1 style="margin: 0; {DISP}; font-size: 40px; font-weight: 650">Earnings</h1>
{seg}
</header>
<section aria-label="This week" style="margin: 20px 24px 0; display: flex; flex-direction: column">
<p style="margin: 0; {MONO}; font-size: 11px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: {T['m']}">Dec 7 to 13</p>
<p style="margin: 4px 0 0; {MONO}; font-size: 64px; font-weight: 500; letter-spacing: -0.04em; line-height: 1">$1,840</p>
<div style="display: flex; gap: 32px; margin-top: 14px">{stat("Visits", "38")}{stat("Tips", "$212")}{stat("Per visit", "$48")}</div>
</section>
<section aria-labelledby="bd" style="margin: 24px 24px 0; display: flex; flex-direction: column; gap: 10px">
<h2 id="bd" style="margin: 0; font-size: 17px; font-weight: 600">By day</h2>
{chart}
</section>
<section aria-labelledby="rt" style="margin: 20px 24px 0; display: flex; flex-direction: column">
<div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 6px">
<h2 id="rt" style="margin: 0; font-size: 17px; font-weight: 600">Ratings</h2>
<span style="{MONO}; font-size: 13px; color: {T['m']}">Last 30 days</span>
</div>
{meter("Cut", "4.9", 41)}
{meter("Beard", "4.7", 29)}
{meter("Service", "4.8", 41)}
</section>
<div style="flex: 1"></div>
{nav(T, ["Today", "Week", "Earnings", "Me"], "Earnings")}"""
    return doc("Barber earnings and ratings", T, body)

# ---------- canvas ----------

def write(name, s):
    with open(os.path.join(OUT, name), "w") as fh:
        fh.write(s)


INK = THEMES["ink"]
write("Main.dc.html", home(INK, "ink"))
write("Barber.dc.html", pick_barber(INK))
write("Time.dc.html", pick_time(INK))
write("Confirmed.dc.html", confirmed(INK))
write("Review.dc.html", review(INK))
write("BarberToday.dc.html", barber_today(INK))
write("Earnings.dc.html", earnings(INK))
for k in ("chalk", "moss", "clay"):
    write(f"Home{THEMES[k]['name']}.dc.html", home(THEMES[k], k))

X = lambda i: i * 470
boards = {
    "Main.dc.html": dict(x=X(0), y=0, w=390, h=844, title="Home", page="customer"),
    "Barber.dc.html": dict(x=X(1), y=0, w=390, h=844, title="Pick barber and service", page="customer"),
    "Time.dc.html": dict(x=X(2), y=0, w=390, h=844, title="Pick time", page="customer"),
    "Confirmed.dc.html": dict(x=X(3), y=0, w=390, h=844, title="Booking confirmed", page="customer"),
    "Review.dc.html": dict(x=X(4), y=0, w=390, h=844, title="Review visit", page="customer"),
    "BarberToday.dc.html": dict(x=X(0), y=0, w=390, h=844, title="Today", page="barber"),
    "Earnings.dc.html": dict(x=X(1), y=0, w=390, h=844, title="Earnings and ratings", page="barber"),
    "HomeChalk.dc.html": dict(x=X(0), y=0, w=390, h=844, title="Home, Chalk", page="themes"),
    "HomeMoss.dc.html": dict(x=X(1), y=0, w=390, h=844, title="Home, Moss", page="themes"),
    "HomeClay.dc.html": dict(x=X(2), y=0, w=390, h=844, title="Home, Clay", page="themes"),
}
order = list(boards.keys())

def tok(k):
    t = THEMES[k]
    return (f"{t['name']}: ground {t['g']}, surface {t['s']}, raised {t['r']}, ink {t['i']}, muted {t['m']}, "
            f"line {t['l']}, accent {t['a']}, onAccent {t['o']}")

notes = {
    "t-customer": dict(x=0, y=-260, text="Customer app", kind="title1", maxW=2270, page="customer"),
    "t-barber": dict(x=0, y=-260, text="Barber app", kind="title1", maxW=860, page="barber"),
    "t-themes": dict(x=0, y=-260, text="One app, four themes", kind="title1", maxW=1330, page="themes"),
    "n-motion": dict(x=2350, y=0, w=320, fill="gray", page="customer",
                     text="Motion. Springs, 180 to 320 ms, one overshoot at most. Pick time: the lines inside the chosen slot part around it on press. "
                          "Confirmed: the field parts around 4:30, then the lines settle flat from the bottom up. Reduced motion: lines hold still, screens cross fade."),
    "n-tokens": dict(x=1410, y=0, w=380, fill="yellow" if False else "orange", page="themes",
                     text="Theme tokens. Each salon picks a base theme, then sets its accent and logo.\n\n"
                          + tok("ink") + "\n\n" + tok("chalk") + "\n\n" + tok("moss") + "\n\n" + tok("clay")
                          + "\n\nClay accent darkened from #B5421E to #A93D1B so accent text passes 4.5:1 on ground."),
}
canvas = {
    "v": 3,
    "createdOnFiles": {"v": 1, "at": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")},
    "title": "Strop mobile app",
    "launch": {"view": "canvas", "page": "customer"},
    "pages": [{"id": "customer", "name": "Customer"}, {"id": "barber", "name": "Barber"}, {"id": "themes", "name": "Themes"}],
    "boards": boards,
    "order": order,
    "notes": notes,
    "designSystems": [],
}
with open(os.path.join(OUT, "canvas.json"), "w") as fh:
    json.dump(canvas, fh, indent=1)

for f in sorted(os.listdir(OUT)):
    print(f, os.path.getsize(os.path.join(OUT, f)))
