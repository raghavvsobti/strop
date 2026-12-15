import sys
from common import *

EXTRA_CSS = """.rule{background-image:repeating-linear-gradient(to bottom,var(--line) 0 1px,transparent 1px 80px)}
.zone{position:absolute;left:0;right:0;padding:6px}
.zone span{background:var(--surface);color:var(--muted);font-size:11px;padding:1px 4px;border-radius:2px}
.appt{position:absolute;left:4px;right:4px;border-radius:4px;padding:4px 8px;display:flex;flex-direction:column;align-items:stretch;text-align:left;border:1px solid var(--line);background:var(--surface);color:var(--ink);overflow:hidden;cursor:pointer;gap:1px}
.appt .nm{font-size:13px;line-height:16px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.appt .sv{font-size:12px;line-height:15px;color:var(--muted)}
.s-done{background:var(--raised);border-color:var(--raised)}
.s-chair{background:var(--ink);border-color:var(--ink);color:var(--ground)}.s-chair .sv{color:var(--ground)}
.s-in{border:1.5px solid var(--accent)}.s-in .st{color:var(--accent)}
.s-noshow{border-style:dashed;border-color:var(--muted)}.s-noshow .nm{text-decoration:line-through;color:var(--muted)}
.appt.sel{outline:2px solid var(--accent);outline-offset:1px}
"""

SCRIPT = r"""const DAY0 = 9 * 60, PPM = 80 / 60;
function mins(t) { const p = t.split(':'); return (+p[0]) * 60 + (+p[1]); }
function fmt(m) { const h = Math.floor(m / 60), mm = m % 60; return (h % 12 || 12) + ':' + (mm < 10 ? '0' : '') + mm; }
function ord(n) { return n + (n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'); }
const LABEL = { done: 'Done', noshow: 'No show', chair: 'In chair', in: 'Checked in', booked: 'Booked' };
const NEXT = { booked: ['Check in', 'in'], in: ['Move to chair', 'chair'], chair: ['Finish and take payment', 'done'], done: ['Rebook', null], noshow: ['Rebook', null] };
const A = [
  ['i1','idris','10:00',60,'Jonas Berg','Cut + beard',55,'done'],
  ['i2','idris','11:00',45,'Ali Haddad','Cut',38,'done'],
  ['i3','idris','11:45',30,'Theo Marsh','Beard',24,'noshow'],
  ['i4','idris','12:15',45,'Sam Okafor','Cut',38,'done'],
  ['i5','idris','13:30',60,'Luca Ferri','Cut + beard',55,'chair'],
  ['i6','idris','14:30',45,'Noah Lind','Cut',38,'in'],
  ['i7','idris','15:30',45,'Eli Novak','Cut',38,'booked'],
  ['i8','idris','16:15',60,'Marcus Reed','Cut + beard',55,'booked'],
  ['i9','idris','17:15',30,'Owen Price','Beard',24,'booked'],
  ['t1','tomas','10:00',45,'Felix Wu','Cut',38,'done'],
  ['t2','tomas','10:45',45,'Daniel Ortiz','Cut',38,'done'],
  ['t3','tomas','12:00',60,'Hugo Laine','Cut + beard',55,'done'],
  ['t4','tomas','13:15',30,'Ravi Shah','Beard',24,'done'],
  ['t5','tomas','13:45',45,'Ben Carter','Cut',38,'chair'],
  ['t6','tomas','15:00',60,'Leo Grant','Cut + beard',55,'booked'],
  ['t7','tomas','16:00',30,'Milo Grant','Kids cut',28,'booked'],
  ['t8','tomas','17:00',45,'Adam Cole','Cut',38,'booked'],
  ['t9','tomas','18:00',45,'Peter Lund','Cut, walk-in',38,'booked'],
  ['k1','kenji','12:00',45,'Isaac Moreau','Cut',38,'done'],
  ['k2','kenji','13:00',60,'Victor Hale','Cut + beard',55,'done'],
  ['k3','kenji','14:00',45,'Pavel Kos','Cut',38,'chair'],
  ['k4','kenji','14:45',30,'Omar Aziz','Beard',24,'in'],
  ['k5','kenji','16:00',60,'Jack Moore','Cut + beard',55,'booked'],
  ['k6','kenji','17:15',45,'Ethan Brooks','Cut',38,'booked'],
  ['k7','kenji','18:15',30,'Nils Holm','Beard',24,'booked'],
  ['r1','rafael','10:00',45,'Chris Dunn','Cut',38,'done'],
  ['r2','rafael','11:00',60,'Mateo Silva','Cut + beard',55,'done'],
  ['r3','rafael','12:00',30,'Aaron Fox','Beard',24,'noshow'],
  ['r4','rafael','13:00',45,'Kai Turner','Cut',38,'done'],
  ['r5','rafael','14:00',60,'Simon Roy','Cut + beard',55,'chair']
].map(r => ({ id: r[0], b: r[1], t: r[2], d: r[3], n: r[4], s: r[5], p: r[6], st: r[7] }));
const Z = {
  idris: [['09:00','10:00','Closed'],['13:00','13:30','Break'],['18:00','19:00','Off'],['19:00','20:00','Closed']],
  tomas: [['09:00','10:00','Closed'],['14:30','15:00','Break'],['19:00','20:00','Closed']],
  kenji: [['09:00','10:00','Closed'],['10:00','12:00','Off'],['15:30','16:00','Break'],['19:00','20:00','Closed']],
  rafael: [['09:00','10:00','Closed'],['12:30','13:00','Break'],['16:00','19:00','Off'],['19:00','20:00','Closed']]
};
const EXTRA = { i6: { phone: '+1 555 0142', hist: '4th visit. Last on Nov 12, cut with Idris.', note: 'Short on the sides, length on top. No product.', at: 'Checked in at 2:22' } };

class Component extends DCLogic {
  renderVals() {
    const s = this.state || {};
    const sel = s.sel || 'i6';
    const ov = s.ov || {};
    const stOf = (a) => ov[a.id] || a.st;
    const cols = {};
    ['idris', 'tomas', 'kenji', 'rafael'].forEach((b) => {
      const appts = A.filter((a) => a.b === b).map((a) => {
        const st = stOf(a), m = mins(a.t);
        return {
          top: Math.round((m - DAY0) * PPM) + 1, h: Math.round(a.d * PPM) - 2,
          cls: 'appt s-' + st + (a.id === sel ? ' sel' : ''),
          time: fmt(m), label: LABEL[st], tall: a.d >= 45,
          title: a.d >= 45 ? a.n : a.n + ', ' + a.s, service: a.s,
          selected: a.id === sel,
          aria: fmt(m) + ', ' + a.n + ', ' + a.s + ', ' + LABEL[st],
          pick: () => this.setState({ sel: a.id })
        };
      });
      const zones = Z[b].map((z) => { const f = mins(z[0]), t = mins(z[1]); return { top: Math.round((f - DAY0) * PPM), h: Math.round((t - f) * PPM), label: z[2] }; });
      cols[b] = { appts, zones, count: appts.length };
    });
    const count = (st) => A.filter((a) => stOf(a) === st).length;
    const income = A.filter((a) => stOf(a) !== 'noshow').reduce((t, a) => t + a.p, 0);
    const a = A.find((x) => x.id === sel), st = stOf(a), x = EXTRA[a.id] || {}, i = A.indexOf(a), m = mins(a.t);
    const setSt = (v) => { const o = Object.assign({}, ov); o[a.id] = v; this.setState({ ov: o }); };
    return {
      cols,
      n: { total: A.length, chair: count('chair'), checked: count('in'), noshow: count('noshow'), done: count('done'), income: '$' + income.toLocaleString('en-US') },
      p: {
        name: a.n, start: fmt(m), end: 'to ' + fmt(m + a.d) + ', ' + a.d + ' min', service: a.s, barber: a.b.charAt(0).toUpperCase() + a.b.slice(1),
        price: '$' + a.p, status: (x.at && st === a.st) ? x.at : LABEL[st],
        phone: x.phone || ('+1 555 01' + String(10 + (i * 7) % 89)),
        hist: x.hist || (i % 3 === 0 ? 'First visit.' : ord(2 + (i % 6)) + ' visit.'),
        note: x.note || 'No notes yet.', primary: NEXT[st][0],
        act: () => { if (NEXT[st][1]) setSt(NEXT[st][1]); },
        canNoShow: st === 'booked' || st === 'in', noShow: () => setSt('noshow')
      }
    };
  }
}"""

BARBERS = [('idris', 'Idris', '10 to 6'), ('tomas', 'Tomas', '10 to 7'), ('kenji', 'Kenji', '12 to 7'), ('rafael', 'Rafael', '10 to 4')]
GRID = 'grid-template-columns:64px repeat(4,minmax(168px,1fr))'


def hour_labels():
    out = ['<span class="mono" style="position:absolute;top:4px;right:10px;font-size:11px;color:var(--muted)">9 AM</span>']
    for h in range(10, 20):
        lab = f'{h%12 or 12} {"AM" if h < 12 else "PM"}'
        out.append(f'<span class="mono" style="position:absolute;top:{(h-9)*80-7}px;right:10px;font-size:11px;color:var(--muted)">{lab}</span>')
    return ''.join(out)


def column(b):
    return f'''<div class="rule" style="position:relative;height:880px;border-left:1px solid var(--line)">
<sc-for list="{{{{cols.{b}.zones}}}}" as="z" hint-placeholder-count="3"><div class="zone hatch" style="top:{{{{z.top}}}}px;height:{{{{z.h}}}}px"><span class="mono">{{{{z.label}}}}</span></div></sc-for>
<sc-for list="{{{{cols.{b}.appts}}}}" as="a" hint-placeholder-count="8"><button type="button" class="{{{{a.cls}}}}" style="top:{{{{a.top}}}}px;height:{{{{a.h}}}}px" onClick="{{{{a.pick}}}}" aria-pressed="{{{{a.selected}}}}" aria-label="{{{{a.aria}}}}"><span class="mono" style="font-size:11px;line-height:14px;display:flex;justify-content:space-between;gap:6px"><span>{{{{a.time}}}}</span><span class="st">{{{{a.label}}}}</span></span><span class="nm">{{{{a.title}}}}</span><sc-if value="{{{{a.tall}}}}" hint-placeholder-val="{{{{ true }}}}"><span class="sv">{{{{a.service}}}}</span></sc-if></button></sc-for>
</div>'''


def legend_item(cls, label):
    return (f'<span style="display:inline-flex;align-items:center;gap:6px"><span class="{cls}" style="display:inline-block;width:16px;height:12px;border-radius:2px;'
            f'border-width:1px;border-style:solid"></span>{label}</span>')


def build(theme, title):
    heads = ''.join(
        f'<div style="display:flex;align-items:center;gap:10px;padding:12px;border-left:1px solid var(--line)">{avatar(b, 32)}'
        f'<div style="min-width:0"><div style="font-weight:500">{n}</div><div class="mono" style="font-size:11px;color:var(--muted)">{sh}, {{{{cols.{b}.count}}}} booked</div></div></div>'
        for b, n, sh in BARBERS)
    sw = 'display:inline-block;width:16px;height:12px;border-radius:2px;border:1px solid '
    items = [('background:var(--surface);' + sw + 'var(--line)', 'Booked', ''),
             ('background:var(--surface);' + sw + 'var(--accent);border-width:1.5px', 'Checked in', ''),
             ('background:var(--ink);' + sw + 'var(--ink)', 'In chair', ''),
             ('background:var(--raised);' + sw + 'var(--raised)', 'Done', ''),
             (sw + 'var(--muted);border-style:dashed', 'No show', ''),
             (sw + 'var(--line)', 'Off, break, closed', 'hatch')]
    legend = ''.join(f'<span style="display:inline-flex;align-items:center;gap:6px"><span class="{c}" style="{s}"></span>{l}</span>' for s, l, c in items)

    body = f'''<main style="flex:999 1 560px;min-width:0;padding:28px 32px 40px;display:flex;flex-direction:column;gap:20px">
<header style="display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px 24px">
<div><p class="mono" style="margin:0 0 6px;font-size:13px;color:var(--muted)">Day view, 4 barbers on</p><h1 class="disp" style="font-size:40px">Thursday, Dec 17</h1></div>
<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
<button type="button" class="btn" style="width:44px;padding:0" aria-label="Previous day">{icon('left')}</button>
<button type="button" class="btn" style="width:44px;padding:0" aria-label="Next day">{icon('right')}</button>
<button type="button" class="btn">Today</button>
<div class="seg" role="group" aria-label="View"><button type="button" aria-pressed="true">Day</button><button type="button" aria-pressed="false">Week</button></div>
<button type="button" class="btn pri">{icon('plus')}Add walk-in</button>
</div>
</header>
<div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:8px 28px;padding:12px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)">
<span><span class="mono" style="font-size:22px">{{{{n.total}}}}</span> <span style="color:var(--muted);font-size:13px">bookings</span></span>
<span><span class="mono" style="font-size:22px">{{{{n.chair}}}}</span> <span style="color:var(--muted);font-size:13px">in chair</span></span>
<span><span class="mono" style="font-size:22px">{{{{n.checked}}}}</span> <span style="color:var(--muted);font-size:13px">checked in</span></span>
<span><span class="mono" style="font-size:22px">{{{{n.noshow}}}}</span> <span style="color:var(--muted);font-size:13px">no shows</span></span>
<span><span class="mono" style="font-size:22px">{{{{n.income}}}}</span> <span style="color:var(--muted);font-size:13px">booked today</span></span>
<span style="margin-left:auto;display:flex;flex-wrap:wrap;gap:6px 16px;font-size:12px;color:var(--muted)">{legend}</span>
</div>
<div style="display:flex;flex-wrap:wrap;align-items:flex-start;gap:24px">
<section aria-label="Schedule" style="flex:999 1 600px;min-width:0;overflow-x:auto;border:1px solid var(--line);border-radius:14px;background:var(--surface)">
<div style="min-width:740px">
<div style="display:grid;{GRID};border-bottom:1px solid var(--line)"><div></div>{heads}</div>
<div style="position:relative;display:grid;{GRID}">
<div style="position:relative;height:880px">{hour_labels()}<span class="mono" style="position:absolute;top:418px;left:6px;font-size:11px;line-height:18px;padding:0 5px;border-radius:2px;background:var(--accent);color:var(--on-accent)">2:20</span></div>
{''.join(column(b) for b, _, _ in BARBERS)}
<div aria-hidden="true" style="position:absolute;left:64px;right:0;top:427px;height:2px;background:var(--accent)"></div>
</div>
</div>
</section>
<aside aria-label="Selected booking" style="flex:1 1 296px;min-width:0;display:flex;flex-direction:column;gap:16px">
<div style="background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:20px;display:flex;flex-direction:column;gap:16px">
<div><p class="mono" style="margin:0 0 6px;font-size:11px;color:var(--muted)">Selected booking</p><h2 class="disp" style="font-size:30px">{{{{p.name}}}}</h2></div>
<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap"><span class="mono" style="font-size:44px;line-height:1;letter-spacing:-0.03em">{{{{p.start}}}}</span><span class="mono" style="font-size:13px;color:var(--muted)">{{{{p.end}}}}</span></div>
<dl style="margin:0;display:grid;grid-template-columns:72px minmax(0,1fr);font-size:14px">
<dt style="color:var(--muted);padding:9px 0;border-top:1px solid var(--line)">Status</dt><dd style="margin:0;padding:9px 0;border-top:1px solid var(--line)">{{{{p.status}}}}</dd>
<dt style="color:var(--muted);padding:9px 0;border-top:1px solid var(--line)">Service</dt><dd style="margin:0;padding:9px 0;border-top:1px solid var(--line)">{{{{p.service}}}}, <span class="mono">{{{{p.price}}}}</span></dd>
<dt style="color:var(--muted);padding:9px 0;border-top:1px solid var(--line)">Barber</dt><dd style="margin:0;padding:9px 0;border-top:1px solid var(--line)">{{{{p.barber}}}}</dd>
<dt style="color:var(--muted);padding:9px 0;border-top:1px solid var(--line)">Phone</dt><dd class="mono" style="margin:0;padding:9px 0;border-top:1px solid var(--line)">{{{{p.phone}}}}</dd>
<dt style="color:var(--muted);padding:9px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)">History</dt><dd style="margin:0;padding:9px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)">{{{{p.hist}}}}</dd>
</dl>
<div><p style="margin:0 0 4px;font-size:13px;color:var(--muted)">Note</p><p style="margin:0;font-size:14px">{{{{p.note}}}}</p></div>
<button type="button" class="btn pri" style="width:100%" onClick="{{{{p.act}}}}">{{{{p.primary}}}}</button>
<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" style="flex:1 1 120px">Reschedule</button><sc-if value="{{{{p.canNoShow}}}}" hint-placeholder-val="{{{{ true }}}}"><button type="button" class="btn" style="flex:1 1 120px" onClick="{{{{p.noShow}}}}">Mark no show</button></sc-if></div>
</div>
<div style="border-top:1px solid var(--line);padding:16px 4px 0;display:flex;flex-direction:column;gap:8px">
<p style="margin:0;font-size:13px;color:var(--muted)">Next free chair</p>
<div style="display:flex;align-items:center;gap:12px">{avatar('rafael', 32)}<span class="mono" style="font-size:28px;line-height:1">3:00</span><span style="font-size:14px">Rafael, free until 4:00</span></div>
<p style="margin:0;font-size:14px;color:var(--muted)">Fits a cut and beard.</p>
<button type="button" class="btn" style="align-self:flex-start">{icon('plus')}Add walk-in at 3:00</button>
</div>
</aside>
</div>
</main>
</div>
'''
    return head(title, EXTRA_CSS) + shell_open(theme, 'Calendar') + body + tail(SCRIPT, 1240)


if __name__ == '__main__':
    out = '/home/claude/strop/admin/project/'
    which = sys.argv[1]
    if which == 'chalk':
        open(out + 'Main.dc.html', 'w').write(build(CHALK, 'Calendar, Halden Barber Co.'))
    else:
        open(out + 'Calendar-ink.dc.html', 'w').write(build(INK, 'Calendar in Ink theme, Halden Barber Co.'))
