import math

FONTS = ('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,500..700'
         '&amp;family=Geist+Mono:wght@400;500&amp;family=Instrument+Sans:wght@400;500;600&amp;display=swap">')

CHALK = "--ground:#F4F4F1;--surface:#FFFFFF;--raised:#EBEBE6;--ink:#111111;--muted:#5E5E58;--line:#D9D9D2;--hatch:#BDBDB5;--accent:#1D3FFF;--on-accent:#FFFFFF"
INK = "--ground:#0E0E0C;--surface:#171714;--raised:#1F1F1B;--ink:#F2EFE6;--muted:#A09C90;--line:#2B2A25;--hatch:#45433C;--accent:#FF4B1F;--on-accent:#0E0E0C"

CSS = """body{margin:0}
*{box-sizing:border-box}
a{color:inherit;text-underline-offset:3px}a:hover{color:var(--accent)}
button,input,select,textarea{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.mono{font-family:'Geist Mono',ui-monospace,Menlo,monospace;font-variant-numeric:tabular-nums}
.disp{font-family:'Bricolage Grotesque','Arial Narrow',sans-serif;font-stretch:80%;letter-spacing:-0.03em;font-weight:650;line-height:1.1;margin:0}
.hatch{background-image:repeating-linear-gradient(135deg,var(--hatch) 0 1px,transparent 1px 7px)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 16px;border-radius:4px;border:1px solid var(--line);background:var(--surface);color:var(--ink);font-size:15px;font-weight:500;cursor:pointer;text-decoration:none;white-space:nowrap}
.btn:hover{border-color:var(--ink);color:var(--ink)}
.btn.pri{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.btn.pri:hover{background:var(--ink);border-color:var(--ink);color:var(--ground)}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:4px;overflow:hidden}
.seg button{min-height:42px;padding:0 14px;border:0;background:var(--surface);cursor:pointer;font-size:14px}
.seg button+button{border-left:1px solid var(--line)}
.seg button[aria-pressed="true"]{background:var(--ink);color:var(--ground)}
.nav a{display:flex;align-items:center;gap:12px;min-height:44px;padding:0 12px;border-radius:4px;text-decoration:none;color:var(--muted);font-size:15px}
.nav a:hover{color:var(--ink)}
.nav a[aria-current="page"]{color:var(--ink);background:var(--raised)}
.inp{min-height:44px;width:100%;border:1px solid var(--line);border-radius:4px;background:var(--surface);padding:0 12px;font-size:15px}
.t{width:100%;border-collapse:separate;border-spacing:0;overflow:clip;font-size:14px}
.t th,.t td{padding:12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle;font-weight:400}
.t thead th{color:var(--muted);font-size:13px;font-weight:500}
.t tbody tr:last-child td,.t tbody tr:last-child th{border-bottom:0}
"""

ICON = {
    'left': '<path d="M14 6l-6 6 6 6"/>',
    'right': '<path d="M10 6l6 6-6 6"/>',
    'plus': '<path d="M12 5v14M5 12h14"/>',
    'close': '<path d="M6 6l12 12M18 6L6 18"/>',
    'down': '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
}


def icon(name, size=18):
    return (f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
            f'stroke-width="1.5" stroke-linecap="square" aria-hidden="true">{ICON[name]}</svg>')


def head(title, extra_css=''):
    return f'''<!doctype html>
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
{CSS}{extra_css}</style>
</helmet>
'''


def tail(script, preview_h, props=None):
    p = '{"$preview":{"width":1440,"height":%d}}' % preview_h
    return f'''</x-dc>
<script type="text/x-dc" data-dc-script data-props='{p}'>
{script}
</script>
</body>
</html>
'''


# ---------- line-field avatars, one pattern per barber ----------
def avatar_paths(who):
    out = []
    if who == 'idris':
        for y in range(2, 42, 4):
            out.append(f'<path d="M-2 {y} C 12 {y-5}, 28 {y+5}, 42 {y}"/>')
    elif who == 'tomas':
        for k in range(-40, 44, 4):
            out.append(f'<path d="M{k} 0 L{k+40} 40"/>')
    elif who == 'kenji':
        out.append('<path d="M20 -2 L20 42"/>')
        for i in range(1, 7):
            d = i * 3.4
            b = 6 / i + 1.5
            out.append(f'<path d="M{20-d:.1f} -2 Q {20-d-b:.1f} 20 {20-d:.1f} 42"/>')
            out.append(f'<path d="M{20+d:.1f} -2 Q {20+d+b:.1f} 20 {20+d:.1f} 42"/>')
    elif who == 'rafael':
        for r in range(4, 60, 4):
            out.append(f'<circle cx="40" cy="40" r="{r}"/>')
    elif who == 'any':
        for y in range(4, 40, 4):
            out.append(f'<path d="M-2 {y} L42 {y}"/>')
    return ''.join(out)


def avatar(who, size=32, color='var(--ink)', bg='var(--raised)', border='var(--line)'):
    return (f'<span style="flex:none;display:block;width:{size}px;height:{size}px;border-radius:50%;overflow:hidden;'
            f'border:1px solid {border};background:{bg};color:{color}">'
            f'<svg width="100%" height="100%" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true">'
            f'{avatar_paths(who)}</svg></span>')


def logo_mark(size=36):
    paths = []
    for y in range(6, 33, 3):
        bend = (y - 18) * 0.45
        paths.append(f'<path d="M4 {y} C 12 {y}, 14 {y+bend:.1f}, 18 {y+bend:.1f} S 26 {y}, 32 {y}"/>')
    return (f'<span style="flex:none;display:block;width:{size}px;height:{size}px;border-radius:4px;background:var(--ink);color:var(--ground)">'
            f'<svg width="100%" height="100%" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true">'
            f'{"".join(paths)}</svg></span>')


NAV_ITEMS = [('Main.dc.html', 'Calendar'), ('Income.dc.html', 'Income'), ('Evaluation.dc.html', 'Barbers'),
             ('Team.dc.html', 'Team'), ('Brand.dc.html', 'Brand studio')]


def nav(active):
    links = []
    for i, (href, label) in enumerate(NAV_ITEMS):
        cur = ' aria-current="page"' if label == active else ''
        links.append(f'<a href="{href}"{cur}><span class="mono" style="font-size:11px;width:18px">0{i+1}</span>{label}</a>')
    return f'''<nav aria-label="Console" style="flex:1 1 216px;padding:28px 16px 28px 20px;border-right:1px solid var(--line);display:flex;flex-direction:column;gap:32px">
<div style="display:flex;align-items:center;gap:12px;padding:0 4px">{logo_mark()}<div><div class="disp" style="font-size:19px">Halden Barber Co.</div><div class="mono" style="font-size:11px;color:var(--muted);margin-top:2px">Admin</div></div></div>
<div class="nav" style="display:flex;flex-direction:column;gap:2px">{''.join(links)}</div>
<div style="margin-top:auto;display:flex;flex-direction:column;gap:4px;padding:0 12px;font-size:13px;color:var(--muted)"><span style="color:var(--ink)">Owner</span><span>Runs on Strop</span></div>
</nav>'''


def shell_open(theme, label):
    return f'<div style="{theme};min-height:100vh;display:flex;flex-wrap:wrap;background:var(--ground);color:var(--ink);font-family:\'Instrument Sans\',system-ui,sans-serif;font-size:15px;line-height:1.45">\n' + nav(label) + '\n'


def hatch_pattern(pid, gap=5, w=1.1, color='currentColor'):
    return (f'<pattern id="{pid}" width="{gap}" height="{gap}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
            f'<line x1="0" y1="0" x2="0" y2="{gap}" stroke="{color}" stroke-width="{w}"/></pattern>')


def hbar(pid, pct, h=22, label=''):
    """Hatched horizontal bar, width in % of track."""
    return (f'<svg width="100%" height="{h}" style="display:block;color:var(--ink);overflow:visible" role="img" aria-label="{label}">'
            f'<defs>{hatch_pattern(pid)}</defs>'
            f'<rect x="0" y="0.5" width="{pct:.1f}%" height="{h-1}" fill="url(#{pid})"/>'
            f'<rect x="0.5" y="0.5" width="{max(pct-0.15,0):.2f}%" height="{h-1}" fill="none" stroke="currentColor" stroke-width="1"/></svg>')
