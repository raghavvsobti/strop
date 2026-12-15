from common import *

BARB = [('Idris', 2684, 63), ('Tomas', 2511, 61), ('Kenji', 2203, 52), ('Rafael', 1634, 43)]
SERV = [('Cut + beard', 4180, 76), ('Cut', 3724, 98), ('Beard', 792, 33), ('Kids cut', 336, 12)]
DAYS = [('Mon', 1108), ('Tue', 1296), ('Wed', 1377), ('Thu', 1512), ('Fri', 1861), ('Sat', 1878), ('Sun', None)]
TOTAL = 9032
UTIL = [('Idris', 2160, 2400), ('Tomas', 2040, 2700), ('Kenji', 1830, 2280), ('Rafael', 1380, 1920)]
MONO = "font-family:'Geist Mono',monospace;font-size:12px"


def money(v):
    return '${:,}'.format(v)


def daily_chart():
    parts = [f'<defs>{hatch_pattern("hd", 5)}</defs>',
             '<line x1="0" y1="176.5" x2="560" y2="176.5" stroke="currentColor" stroke-width="1"/>']
    for i, (d, v) in enumerate(DAYS):
        x = i * 80 + 16
        parts.append(f'<text x="{x+24}" y="198" text-anchor="middle" style="{MONO}" fill="currentColor">{d}</text>')
        if v is None:
            parts.append(f'<text x="{x+24}" y="166" text-anchor="middle" style="{MONO}" fill="currentColor" opacity="0.75">Closed</text>')
            continue
        h = v / 2000 * 140
        y = 176 - h
        parts.append(f'<rect x="{x}" y="{y:.1f}" width="48" height="{h:.1f}" fill="url(#hd)"/>')
        parts.append(f'<rect x="{x+0.5}" y="{y+0.5:.1f}" width="47" height="{h-0.5:.1f}" fill="none" stroke="currentColor"/>')
        parts.append(f'<text x="{x+24}" y="{y-8:.1f}" text-anchor="middle" style="{MONO}" fill="currentColor">{money(v)}</text>')
    return ('<svg viewBox="0 0 560 210" width="100%" style="display:block;color:var(--ink);max-width:620px" role="img" '
            'aria-label="Income per day: Mon $1,108, Tue $1,296, Wed $1,377, Thu $1,512, Fri $1,861, Sat $1,878, Sun closed">' + ''.join(parts) + '</svg>')


def bar_rows(rows, prefix):
    mx = max(r[1] for r in rows)
    out = []
    for i, (name, v, visits) in enumerate(rows):
        pct = v / mx * 100
        share = v / TOTAL * 100
        out.append(f'''<div style="display:grid;grid-template-columns:96px minmax(0,1fr) 104px;gap:16px;align-items:center;min-height:52px;border-top:1px solid var(--line)">
<span><span style="display:block;font-size:15px">{name}</span><span class="mono" style="font-size:11px;color:var(--muted)">{visits} visits</span></span>
{hbar(f"{prefix}{i}", pct, 22, f"{name} {money(v)}")}
<span style="text-align:right"><span class="mono" style="display:block;font-size:17px">{money(v)}</span><span class="mono" style="font-size:11px;color:var(--muted)">{share:.1f}%</span></span>
</div>''')
    return '\n'.join(out)


def util_table():
    rows = []
    tb, ta = 0, 0
    for i, (n, b, a) in enumerate(UTIL):
        tb += b; ta += a
        pct = b / a * 100
        bar = (f'<svg width="100%" height="14" style="display:block;color:var(--ink)" role="img" aria-label="{pct:.1f}%"><defs>{hatch_pattern("hu"+str(i), 4)}</defs>'
               f'<rect x="0.5" y="0.5" width="99.8%" height="13" fill="none" stroke="var(--line)" style="stroke:var(--line)"/>'
               f'<rect x="0" y="0" width="{pct:.1f}%" height="14" fill="url(#hu{i})"/></svg>')
        rows.append(f'<tr><th scope="row" style="font-weight:500">{n}</th><td class="mono" style="text-align:right">{b:,}</td><td class="mono" style="text-align:right">{a:,}</td><td>{bar}</td><td class="mono" style="text-align:right;font-size:17px">{pct:.1f}%</td></tr>')
    return f'''<div style="overflow-x:auto"><table class="t" style="min-width:560px">
<thead><tr><th scope="col" style="width:16%">Barber</th><th scope="col" style="width:14%;text-align:right">Booked min</th><th scope="col" style="width:14%;text-align:right">Available min</th><th scope="col" style="width:42%">Booked of available</th><th scope="col" style="width:14%;text-align:right">Utilization</th></tr></thead>
<tbody>{''.join(rows)}</tbody>
<tfoot><tr><th scope="row" style="font-weight:500;border-top:1px solid var(--ink)">Shop</th><td class="mono" style="text-align:right;border-top:1px solid var(--ink)">{tb:,}</td><td class="mono" style="text-align:right;border-top:1px solid var(--ink)">{ta:,}</td><td style="border-top:1px solid var(--ink)"><br></td><td class="mono" style="text-align:right;font-size:17px;border-top:1px solid var(--ink)">{tb/ta*100:.1f}%</td></tr></tfoot>
</table></div>'''


def noshow_comb():
    acc = {17, 40, 71, 96, 118, 140, 171, 199, 214}
    lines = []
    for i in range(228):
        x = 1 + i * 2
        if i in acc:
            lines.append(f'<line x1="{x}" y1="0" x2="{x}" y2="32" style="stroke:var(--accent)" stroke-width="1.5"/>')
        else:
            lines.append(f'<line x1="{x}" y1="12" x2="{x}" y2="32" stroke="currentColor" stroke-width="0.8"/>')
    return ('<svg viewBox="0 0 456 32" width="100%" preserveAspectRatio="none" style="display:block;height:32px;color:var(--muted)" role="img" '
            'aria-label="228 bookings, 9 no shows">' + ''.join(lines) + '</svg>')


def split_bar(segs, pid):
    # segs: (pct, kind) kind: solid|hatch|open
    x = 0.0
    parts = [f'<defs>{hatch_pattern(pid, 5)}</defs>']
    for pct, kind in segs:
        fill = {'solid': 'currentColor', 'hatch': f'url(#{pid})', 'open': 'none'}[kind]
        parts.append(f'<rect x="{x:.1f}%" y="0" width="{pct:.1f}%" height="28" fill="{fill}"/>')
        parts.append(f'<rect x="{x:.1f}%" y="0.5" width="{pct:.1f}%" height="27" fill="none" stroke="currentColor"/>')
        x += pct
    return '<svg width="100%" height="28" style="display:block;color:var(--ink);overflow:visible" aria-hidden="true">' + ''.join(parts) + '</svg>'


def key(kind, label, value):
    sw = {'solid': 'background:var(--ink)', 'hatch': 'background-color:var(--surface)', 'open': 'background:var(--surface)'}[kind]
    cls = ' class="hatch"' if kind == 'hatch' else ''
    return (f'<div style="display:flex;align-items:center;gap:10px;font-size:14px;padding:6px 0;border-top:1px solid var(--line)">'
            f'<span{cls} style="{sw};width:14px;height:14px;border:1px solid var(--ink);flex:none"></span>'
            f'<span style="flex:1">{label}</span><span class="mono">{value}</span></div>')


def build():
    h2 = 'class="disp" style="font-size:24px"'
    body = f'''<main style="flex:999 1 560px;min-width:0;padding:28px 32px 48px;display:flex;flex-direction:column;gap:40px">
<header style="display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px 24px">
<div><p class="mono" style="margin:0 0 6px;font-size:13px;color:var(--muted)">Sample data, Halden Barber Co.</p><h1 class="disp" style="font-size:40px">Income and reports</h1></div>
<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
<div class="seg" role="group" aria-label="Period"><button type="button" aria-pressed="false">Day</button><button type="button" aria-pressed="true">Week</button><button type="button" aria-pressed="false">Month</button></div>
<button type="button" class="btn" style="width:44px;padding:0" aria-label="Previous week">{icon('left')}</button>
<span class="mono" style="font-size:14px;padding:0 6px">Dec 7 to 13</span>
<button type="button" class="btn" style="width:44px;padding:0" aria-label="Next week">{icon('right')}</button>
<button type="button" class="btn">{icon('down')}Export CSV</button>
</div>
</header>
<section aria-label="Total income" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(440px,100%),1fr));gap:32px;align-items:end;padding-bottom:32px;border-bottom:1px solid var(--line)">
<div>
<p style="margin:0;font-size:15px;color:var(--muted)">Total income, Mon Dec 7 to Sun Dec 13</p>
<p class="mono" style="margin:8px 0 16px;font-size:112px;line-height:1;letter-spacing:-0.05em">$9,032</p>
<div style="display:flex;flex-wrap:wrap;gap:8px 28px;font-size:14px;color:var(--muted)"><span><span class="mono" style="color:var(--ink)">219</span> visits</span><span><span class="mono" style="color:var(--ink)">$41.24</span> average ticket</span><span><span class="mono" style="color:var(--ink)">$8,610</span> week before</span></div>
</div>
<figure style="margin:0"><figcaption style="font-size:13px;color:var(--muted);margin-bottom:8px">By day</figcaption>{daily_chart()}</figure>
</section>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(440px,100%),1fr));gap:32px 48px">
<section><div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:12px"><h2 {h2}>By barber</h2><span style="font-size:13px;color:var(--muted)">Before commission</span></div>
<div style="border-bottom:1px solid var(--line)">{bar_rows(BARB, 'hb')}</div></section>
<section><div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:12px"><h2 {h2}>By service</h2><span style="font-size:13px;color:var(--muted)">Tips not included</span></div>
<div style="border-bottom:1px solid var(--line)">{bar_rows(SERV, 'hs')}</div></section>
</div>
<section><div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:12px"><h2 {h2}>Utilization</h2><span style="font-size:13px;color:var(--muted)">Booked minutes over available minutes on shift, breaks left out</span></div>
{util_table()}</section>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:32px 40px">
<section style="border-top:1px solid var(--ink);padding-top:16px;display:flex;flex-direction:column;gap:12px">
<h2 {h2}>No shows</h2>
<p style="margin:0;display:flex;align-items:baseline;gap:12px"><span class="mono" style="font-size:56px;line-height:1;letter-spacing:-0.04em">3.9%</span><span style="font-size:14px;color:var(--muted)">9 of 228 bookings</span></p>
{noshow_comb()}
<p style="margin:0;font-size:13px;color:var(--muted)">Each line is one booking. Tall lines are no shows.</p>
<p class="mono" style="margin:0;font-size:13px">Idris 2, Tomas 3, Kenji 1, Rafael 3</p>
</section>
<section style="border-top:1px solid var(--ink);padding-top:16px;display:flex;flex-direction:column;gap:12px">
<h2 {h2}>New and returning</h2>
<p style="margin:0;display:flex;align-items:baseline;gap:12px"><span class="mono" style="font-size:56px;line-height:1;letter-spacing:-0.04em">81%</span><span style="font-size:14px;color:var(--muted)">of visits were returning customers</span></p>
{split_bar([(18.7, 'hatch'), (81.3, 'solid')], 'hn')}
<div>{key('hatch', 'New', '41')}{key('solid', 'Returning', '178')}</div>
</section>
<section style="border-top:1px solid var(--ink);padding-top:16px;display:flex;flex-direction:column;gap:12px">
<h2 {h2}>Payment method</h2>
<p style="margin:0;display:flex;align-items:baseline;gap:12px"><span class="mono" style="font-size:56px;line-height:1;letter-spacing:-0.04em">58%</span><span style="font-size:14px;color:var(--muted)">paid by card in the shop</span></p>
{split_bar([(57.7, 'solid'), (28.8, 'hatch'), (13.5, 'open')], 'hp')}
<div>{key('solid', 'Card in shop', '$5,212')}{key('hatch', 'Paid in app', '$2,604')}{key('open', 'Cash', '$1,216')}</div>
</section>
</div>
</main>
</div>
'''
    script = "class Component extends DCLogic {\n  renderVals() { return {}; }\n}"
    return head('Income and reports, Halden Barber Co.') + shell_open(CHALK, 'Income') + body + tail(script, 1440)


if __name__ == '__main__':
    open('/home/claude/strop/admin/project/Income.dc.html', 'w').write(build())
