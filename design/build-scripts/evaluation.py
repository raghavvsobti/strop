from common import *

# name, key, services/days, cut, beard, service, reviews, rebook, util, income, ontime, feedback[(quote, meta)]
B = [
    ('Idris', 'idris', 'Tue to Sat. Cut, beard, cut + beard.', 4.8, 4.7, 4.9, 84, 72, 88, 11206, 96,
     [('Fade was clean and even. He asked what I wanted before starting.', 'Dec 11, cut 5, beard 5, service 5'),
      ('Ran ten minutes late. Cut was great.', 'Dec 6, cut 5, beard 4, service 4')]),
    ('Kenji', 'kenji', 'Mon, Wed to Sat. Cut, cut + beard.', 4.9, 4.4, 4.7, 61, 70, 81, 9118, 98,
     [('Very precise on the sides. Quiet, which I like.', 'Dec 10, cut 5, service 5'),
      ('Beard line came out uneven on the left.', 'Dec 4, cut 5, beard 3, service 4')]),
    ('Rafael', 'rafael', 'Mon to Thu, Sat. All services.', 4.5, 4.6, 4.8, 52, 58, 71, 6904, 92,
     [('Friendly and quick. Will book again.', 'Dec 13, cut 5, service 5'),
      ('Good cut. Wish he had evening hours.', 'Dec 8, cut 4, service 5')]),
    ('Tomas', 'tomas', 'Mon, Tue, Thu to Sat. All services.', 4.6, 4.8, 4.5, 77, 64, 76, 10342, 89,
     [('Best beard shape I have had.', 'Dec 12, beard 5, service 5'),
      ('Felt a bit rushed at the end.', 'Dec 9, cut 4, beard 5, service 3')]),
]
SHOP = (4.7, 4.6, 4.7, 274, 66, 79, 37570, 94)


def scale(v, label):
    idx = round((v - 1) * 10)
    ticks = []
    for i in range(41):
        x = 2 + i * 6
        whole = i % 10 == 0
        y1 = 2 if whole else 12
        if i <= idx:
            ticks.append(f'<line x1="{x}" y1="{y1}" x2="{x}" y2="28" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/>')
        else:
            ticks.append(f'<line x1="{x}" y1="{y1}" x2="{x}" y2="28" style="stroke:var(--hatch)" stroke-width="1" vector-effect="non-scaling-stroke"/>')
    return (f'<div style="display:grid;grid-template-columns:72px minmax(0,1fr) 52px;gap:16px;align-items:center;min-height:44px">'
            f'<span style="font-size:15px">{label}</span>'
            f'<svg viewBox="0 0 244 30" preserveAspectRatio="none" width="100%" height="30" style="display:block;color:var(--ink)" role="img" aria-label="{label} {v} of 5">{"".join(ticks)}</svg>'
            f'<span class="mono" style="font-size:24px;text-align:right;line-height:1">{v}</span></div>')


def metric(label, value, note):
    return (f'<div style="border-top:1px solid var(--line);padding-top:10px"><p style="margin:0;font-size:13px;color:var(--muted)">{label}</p>'
            f'<p class="mono" style="margin:4px 0 2px;font-size:28px;line-height:1.1;letter-spacing:-0.02em">{value}</p>'
            f'<p style="margin:0;font-size:12px;color:var(--muted)">{note}</p></div>')


def card(b):
    name, key, sub, cut, beard, serv, rev, rebook, util, inc, ontime, fb = b
    quotes = ''.join(
        f'<blockquote style="margin:0;padding:12px 0;border-top:1px solid var(--line)"><p style="margin:0;font-size:15px">&#8220;{q}&#8221;</p>'
        f'<p class="mono" style="margin:4px 0 0;font-size:11px;color:var(--muted)">{m}</p></blockquote>' for q, m in fb)
    return f'''<article style="background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:24px;display:flex;flex-direction:column;gap:20px;min-width:0">
<header style="display:flex;align-items:center;gap:14px">{avatar(key, 48)}<div style="flex:1;min-width:0"><h2 class="disp" style="font-size:30px">{name}</h2><p style="margin:2px 0 0;font-size:13px;color:var(--muted)">{sub}</p></div><a href="Main.dc.html" style="font-size:14px">Calendar</a></header>
<div>{scale(cut, 'Cut')}{scale(beard, 'Beard')}{scale(serv, 'Service')}
<p style="margin:6px 0 0;font-size:13px;color:var(--muted)">From <span class="mono">{rev}</span> reviews. Scale 1 to 5. Shop: cut {SHOP[0]}, beard {SHOP[1]}, service {SHOP[2]}.</p></div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:16px">
{metric('Rebooking', f'{rebook}%', 'Booked again within 6 weeks')}
{metric('Utilization', f'{util}%', 'Booked of shift time')}
{metric('Income', '${:,}'.format(inc), 'Before commission')}
{metric('On time', f'{ontime}%', 'Started within 5 min')}
</div>
<section><h3 style="margin:0 0 4px;font-size:15px;font-weight:500">Recent feedback</h3>{quotes}</section>
</article>'''


def comp_table():
    rows = []
    for b in B:
        name, key, sub, cut, beard, serv, rev, rebook, util, inc, ontime, fb = b
        rows.append(f'<tr><th scope="row"><span style="display:flex;align-items:center;gap:10px;font-weight:500">{avatar(key, 28)}{name}</span></th>'
                    f'<td class="mono" style="text-align:right">{cut}</td><td class="mono" style="text-align:right">{beard}</td><td class="mono" style="text-align:right">{serv}</td>'
                    f'<td class="mono" style="text-align:right">{rev}</td><td class="mono" style="text-align:right">{rebook}%</td><td class="mono" style="text-align:right">{util}%</td>'
                    f'<td class="mono" style="text-align:right">${inc:,}</td><td class="mono" style="text-align:right">{ontime}%</td></tr>')
    s = SHOP
    ft = 'border-top:1px solid var(--ink);'
    foot = (f'<tr><th scope="row" style="{ft}font-weight:500">Shop</th>' +
            ''.join(f'<td class="mono" style="{ft}text-align:right">{v}</td>' for v in [s[0], s[1], s[2], s[3], f'{s[4]}%', f'{s[5]}%', '${:,}'.format(s[6]), f'{s[7]}%']) + '</tr>')
    return f'''<div style="overflow-x:auto;border:1px solid var(--line);border-radius:14px;background:var(--surface)"><table class="t" style="min-width:820px">
<thead><tr><th scope="col" style="width:19%">Barber</th><th scope="col" style="width:9%;text-align:right">Cut</th><th scope="col" style="width:9%;text-align:right">Beard</th><th scope="col" style="width:9%;text-align:right">Service</th><th scope="col" style="width:9%;text-align:right">Reviews</th><th scope="col" style="width:11%;text-align:right">Rebooking</th><th scope="col" style="width:11%;text-align:right">Utilization</th><th scope="col" style="width:12%;text-align:right">Income</th><th scope="col" style="width:11%;text-align:right">On time</th></tr></thead>
<tbody>{''.join(rows)}</tbody><tfoot>{foot}</tfoot></table></div>'''


def build():
    body = f'''<main style="flex:999 1 560px;min-width:0;padding:28px 32px 48px;display:flex;flex-direction:column;gap:32px">
<header style="display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px 24px">
<div><p class="mono" style="margin:0 0 6px;font-size:13px;color:var(--muted)">Sample data, last 30 days, Nov 14 to Dec 13</p><h1 class="disp" style="font-size:40px">Barber evaluation</h1>
<p style="margin:8px 0 0;max-width:620px;color:var(--muted)">Ratings come from customer reviews after each visit. Cut, beard and service are rated apart. Barbers are listed by name, not by score.</p></div>
<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end">
<div style="display:flex;flex-direction:column;gap:4px"><label for="ev-period" style="font-size:13px;color:var(--muted)">Period</label><select id="ev-period" class="inp" style="width:180px"><option>Last 30 days</option><option>Last 90 days</option><option>This year</option></select></div>
<button type="button" class="btn">{icon('down')}Export</button></div>
</header>
<section aria-labelledby="cmp"><h2 id="cmp" class="disp" style="font-size:24px;margin-bottom:12px">Side by side</h2>{comp_table()}</section>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(480px,100%),1fr));gap:24px">
{''.join(card(b) for b in B)}
</div>
</main>
</div>
'''
    script = "class Component extends DCLogic {\n  renderVals() { return {}; }\n}"
    return head('Barber evaluation, Halden Barber Co.') + shell_open(CHALK, 'Barbers') + body + tail(script, 1860)


if __name__ == '__main__':
    open('/home/claude/strop/admin/project/Evaluation.dc.html', 'w').write(build())
