from common import *

EXTRA = """.day{min-height:44px;min-width:44px;flex:1 1 44px;border:1px solid var(--line);border-radius:4px;background:var(--surface);cursor:pointer;font-size:14px}
.day[aria-pressed="true"]{background:var(--ink);border-color:var(--ink);color:var(--ground)}
.day:disabled{background-image:repeating-linear-gradient(135deg,var(--hatch) 0 1px,transparent 1px 7px);color:var(--muted);cursor:not-allowed}
.chk{display:flex;align-items:center;gap:12px;min-height:44px;border-top:1px solid var(--line);font-size:15px;cursor:pointer}
.chk input{width:18px;height:18px;accent-color:var(--accent);margin:0}
"""

TEAM = [('idris', 'Idris', '+1 555 0121', 'Cut, beard, cut + beard', '50%', '40 h'),
        ('kenji', 'Kenji', '+1 555 0134', 'Cut, cut + beard', '45%', '36 h'),
        ('rafael', 'Rafael', '+1 555 0158', 'All four', '40%', '30 h'),
        ('tomas', 'Tomas', '+1 555 0163', 'All four', '45%', '43 h')]
# shifts Mon..Sat, Sun closed
SHIFTS = {
    'idris': [None, ('10 to 6', '1:00'), ('10 to 6', '1:00'), ('10 to 6', '1:00'), ('10 to 6', '1:00'), ('10 to 6', '1:00')],
    'kenji': [('12 to 7', '3:30'), None, ('12 to 7', '3:30'), ('12 to 7', '3:30'), ('12 to 7', '3:30'), ('10 to 6', '1:30')],
    'rafael': [('10 to 4', '12:30'), ('10 to 4', '12:30'), ('10 to 4', '12:30'), ('10 to 4', '12:30'), None, ('10 to 4', '12:30')],
    'tomas': [('10 to 7', '2:30'), ('10 to 7', '2:30'), None, ('10 to 7', '2:30'), ('10 to 7', '2:30'), ('10 to 5', '1:00')],
}
DAYS = ['Mon 14', 'Tue 15', 'Wed 16', 'Thu 17', 'Fri 18', 'Sat 19', 'Sun 20']

SCRIPT = r"""const DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const SERV = [['cut','Cut','45 min, $38'],['beard','Beard','30 min, $24'],['both','Cut + beard','60 min, $55'],['kids','Kids cut','30 min, $28']];
class Component extends DCLogic {
  renderVals() {
    const s = this.state || {};
    const days = s.days || { Tue: 1, Wed: 1, Thu: 1, Fri: 1, Sat: 1 };
    const serv = s.serv || { cut: 1, beard: 1, both: 1 };
    const n = Object.keys(days).filter((k) => days[k]).length;
    return {
      days: DAYS.map((d) => ({ d, on: !!days[d], closed: d === 'Sun', toggle: () => { const o = Object.assign({}, days); o[d] = !o[d]; this.setState({ days: o }); } })),
      serv: SERV.map((x) => ({ id: 'sv-' + x[0], label: x[1], meta: x[2], on: !!serv[x[0]], toggle: () => { const o = Object.assign({}, serv); o[x[0]] = !o[x[0]]; this.setState({ serv: o }); } })),
      dayCount: n + (n === 1 ? ' day' : ' days') + ' a week'
    };
  }
}"""


def team_table():
    rows = ''.join(
        f'<tr><th scope="row"><span style="display:flex;align-items:center;gap:10px;font-weight:500">{avatar(k, 32)}{n}</span></th>'
        f'<td class="mono">{ph}</td><td>{sv}</td><td class="mono" style="text-align:right">{cm}</td><td class="mono" style="text-align:right">{hr}</td>'
        f'<td><span style="display:flex;justify-content:flex-end"><a href="#shifts" style="font-size:14px">Edit</a></span></td></tr>'
        for k, n, ph, sv, cm, hr in TEAM)
    return f'''<div style="overflow-x:auto;border:1px solid var(--line);border-radius:14px;background:var(--surface)"><table class="t" style="min-width:640px">
<thead><tr><th scope="col" style="width:22%">Barber</th><th scope="col" style="width:18%">Phone</th><th scope="col" style="width:28%">Services</th><th scope="col" style="width:12%;text-align:right">Commission</th><th scope="col" style="width:12%;text-align:right">This week</th><th scope="col" style="width:8%"><span style="display:block;text-align:right">Shifts</span></th></tr></thead>
<tbody>{rows}</tbody></table></div>'''


def shift_table():
    head = '<th scope="col" style="width:16%">Barber</th>' + ''.join(f'<th scope="col" class="mono" style="width:12%;font-size:12px">{d}</th>' for d in DAYS)
    rows = []
    for k, n, *_ in TEAM:
        cells = []
        for v in SHIFTS[k]:
            if v is None:
                cells.append('<td class="hatch" style="border-left:1px solid var(--line)"><span style="font-size:12px;background:var(--surface);color:var(--muted);padding:1px 4px">Off</span></td>')
            else:
                cells.append(f'<td style="border-left:1px solid var(--line)"><span style="display:flex;flex-direction:column"><span class="mono" style="font-size:13px">{v[0]}</span><span class="mono" style="font-size:11px;color:var(--muted)">Break {v[1]}</span></span></td>')
        cells.append('<td class="hatch" style="border-left:1px solid var(--line)"><span style="font-size:12px;background:var(--surface);color:var(--muted);padding:1px 4px">Closed</span></td>')
        rows.append(f'<tr><th scope="row" style="font-weight:500">{n}</th>{"".join(cells)}</tr>')
    return f'''<div style="overflow-x:auto;border:1px solid var(--line);border-radius:14px;background:var(--surface)"><table class="t" style="min-width:720px">
<thead><tr>{head}</tr></thead><tbody>{''.join(rows)}</tbody></table></div>'''


def build():
    lab = 'style="display:block;font-size:14px;font-weight:500;margin-bottom:6px"'
    body = f'''<main style="flex:999 1 560px;min-width:0;padding:28px 32px 48px;display:flex;flex-direction:column;gap:32px">
<header style="display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px 24px">
<div><p class="mono" style="margin:0 0 6px;font-size:13px;color:var(--muted)">4 barbers, week of Dec 14</p><h1 class="disp" style="font-size:40px">Team</h1></div>
<button type="button" class="btn pri" aria-expanded="true" aria-controls="invite">{icon('plus')}Invite barber</button>
</header>
<section aria-labelledby="tm"><h2 id="tm" class="disp" style="font-size:24px;margin-bottom:12px">Barbers</h2>{team_table()}</section>
<section id="shifts" aria-labelledby="sh"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:12px"><h2 id="sh" class="disp" style="font-size:24px">Shifts</h2><span style="font-size:13px;color:var(--muted)">Shop open Mon to Sat, 10 to 7</span></div>{shift_table()}</section>
</main>
<aside id="invite" aria-labelledby="inv-h" style="flex:1 1 400px;max-width:100%;background:var(--surface);border-left:1px solid var(--line);padding:28px 28px 32px;display:flex;flex-direction:column;gap:22px">
<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px"><div><p class="mono" style="margin:0 0 6px;font-size:11px;color:var(--muted)">New barber</p><h2 id="inv-h" class="disp" style="font-size:30px">Invite barber</h2></div>
<button type="button" class="btn" style="width:44px;padding:0" aria-label="Close">{icon('close')}</button></div>
<div><label for="iv-name" {lab}>Name</label><input id="iv-name" class="inp" type="text" value="Ana Ruiz"></div>
<div><label for="iv-phone" {lab}>Phone</label><input id="iv-phone" class="inp mono" type="tel" value="+1 555 0187"><p style="margin:6px 0 0;font-size:13px;color:var(--muted)">We text a link to set up the barber app.</p></div>
<fieldset style="border:0;margin:0;padding:0"><legend {lab}>Services offered</legend>
<div style="border-bottom:1px solid var(--line)"><sc-for list="{{{{serv}}}}" as="s" hint-placeholder-count="4"><label class="chk" for="{{{{s.id}}}}"><input id="{{{{s.id}}}}" type="checkbox" checked="{{{{s.on}}}}" onChange="{{{{s.toggle}}}}"><span style="flex:1">{{{{s.label}}}}</span><span class="mono" style="font-size:12px;color:var(--muted)">{{{{s.meta}}}}</span></label></sc-for></div></fieldset>
<fieldset style="border:0;margin:0;padding:0"><legend {lab}>Working days</legend>
<div style="display:flex;gap:4px;flex-wrap:wrap"><sc-for list="{{{{days}}}}" as="d" hint-placeholder-count="7"><button type="button" class="day" aria-pressed="{{{{d.on}}}}" disabled="{{{{d.closed}}}}" onClick="{{{{d.toggle}}}}">{{{{d.d}}}}</button></sc-for></div>
<p class="mono" style="margin:8px 0 0;font-size:12px;color:var(--muted)">{{{{dayCount}}}}. Sunday the shop is closed.</p>
<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px"><div><label for="iv-from" style="display:block;font-size:13px;color:var(--muted);margin-bottom:4px">Starts</label><input id="iv-from" class="inp mono" type="text" value="10:00 AM"></div><div><label for="iv-to" style="display:block;font-size:13px;color:var(--muted);margin-bottom:4px">Ends</label><input id="iv-to" class="inp mono" type="text" value="6:00 PM"></div></div></fieldset>
<div><label for="iv-com" {lab}>Commission rate</label><div style="display:flex;align-items:center;gap:8px;max-width:160px"><input id="iv-com" class="inp mono" type="text" inputmode="numeric" value="45" style="text-align:right"><span class="mono">%</span></div><p style="margin:6px 0 0;font-size:13px;color:var(--muted)">Share of the service price. Tips go to the barber in full.</p></div>
<div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:16px;border-top:1px solid var(--line);margin-top:auto"><button type="button" class="btn pri" style="flex:1 1 160px">Send invite to Ana</button><button type="button" class="btn">Cancel</button></div>
</aside>
</div>
'''
    return head('Team, Halden Barber Co.', EXTRA) + shell_open(CHALK, 'Team') + body + tail(SCRIPT, 1000)


if __name__ == '__main__':
    open('/home/claude/strop/admin/project/Team.dc.html', 'w').write(build())
