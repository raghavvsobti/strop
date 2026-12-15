from common import *
import common

EXTRA = """.row{display:flex;flex-wrap:wrap;gap:8px 24px;padding:16px 0;border-top:1px solid var(--line)}
.row>div:first-child{flex:1 1 200px;max-width:260px}.row>.ctl{flex:999 1 300px;min-width:0}
.lb{margin:0;font-size:15px;font-weight:500}
.hp{margin:2px 0 0;font-size:13px;color:var(--muted)}
.ctl{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.seg{flex-wrap:wrap}
.tg{position:relative;width:48px;height:28px;border-radius:14px;border:1px solid var(--muted);background:var(--surface);cursor:pointer;padding:0}
.tg span{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:var(--muted)}
.tg[aria-checked="true"]{background:var(--ink);border-color:var(--ink)}.tg[aria-checked="true"] span{left:23px;background:var(--ground)}
.rd{display:flex;align-items:flex-start;gap:10px;min-height:44px;padding:10px 0;border-top:1px solid var(--line);font-size:14px;cursor:pointer}
.rd input{width:18px;height:18px;margin:1px 0 0;accent-color:var(--accent)}
.rd input:disabled+span{color:var(--muted)}
"""

SCRIPT = r"""const OPTS = { share: ['none','pct','fixed'], base: ['service','fee'], tips: ['barber','split'], over: ['allowed','locked'], who: ['salon','barber','customer'], newc: ['allowed','blocked'] };
const PRICE = 45, FEE = 15, TIP = 10;
function usd(v) { return '$' + (Math.round(v * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
class Component extends DCLogic {
  renderVals() {
    const d = { share: 'pct', base: 'fee', tips: 'barber', over: 'allowed', who: 'barber', newc: 'allowed', pct: 20, fixed: 10, cutoff: 12, late: 15, noshow: 25, limit: 2, verified: true, live: true, paySalon: 'after', payHome: 'after' };
    const s = Object.assign({}, d, this.state || {});
    const on = {}, set = {}, num = {}, tog = {};
    Object.keys(OPTS).forEach((k) => OPTS[k].forEach((o) => { on[k + '_' + o] = s[k] === o; set[k + '_' + o] = () => this.setState({ [k]: o }); }));
    ['pct', 'fixed', 'cutoff', 'late', 'noshow', 'limit'].forEach((k) => { num[k] = (e) => this.setState({ [k]: Math.max(0, parseFloat(e.target.value) || 0) }); });
    ['verified', 'live'].forEach((k) => { tog[k] = () => this.setState({ [k]: !s[k] }); });
    const total = PRICE + FEE;
    const basis = s.base === 'fee' ? total : PRICE;
    const salon = s.share === 'none' ? 0 : s.share === 'pct' ? basis * Math.min(s.pct, 100) / 100 : Math.min(s.fixed, total);
    const barber = total - salon;
    const tipSalon = s.tips === 'split' && s.share === 'pct' ? TIP * Math.min(s.pct, 100) / 100 : 0;
    const salonPct = Math.round(salon / total * 1000) / 10;
    let who, bal;
    if (s.who === 'barber') { who = 'Idris collects the cash and owes the salon ' + usd(salon) + '.'; bal = 'Idris owes the salon ' + usd(salon * 3) + ' for 3 home visits this week.'; }
    else if (s.who === 'salon') { who = 'The customer pays the salon in the app. The salon pays Idris ' + usd(barber) + ' at the next payout.'; bal = 'The salon owes Idris ' + usd(barber * 3) + ' for 3 home visits this week.'; }
    else { who = 'The customer picks at booking: pay Idris in cash or pay the salon in the app.'; bal = 'Idris collected 2 visits, the salon 1. Net: the salon owes Idris ' + usd(barber - salon * 2) + '.'; }
    const shareText = s.share === 'none' ? 'The salon takes no share.' : s.share === 'pct' ? 'The salon takes ' + s.pct + '% of the ' + (s.base === 'fee' ? 'cut and call-out fee.' : 'cut only.') : 'The salon takes a fixed ' + usd(s.fixed) + ' per visit.';
    const tipText = s.tips === 'barber' || tipSalon === 0 ? 'A ' + usd(TIP) + ' tip goes to Idris in full.' : 'A ' + usd(TIP) + ' tip is split: Idris ' + usd(TIP - tipSalon) + ', salon ' + usd(tipSalon) + '.';
    const over = s.over === 'allowed';
    return {
      on, set, num, tog, s,
      pctOff: s.share !== 'pct', fixedOff: s.share !== 'fixed',
      split: { barberW: (100 - salonPct) + '%', salonW: salonPct + '%', barber: usd(barber), salon: usd(salon) },
      lead: 'A ' + usd(total) + ' home cut with Idris pays Idris ' + usd(barber) + ' and the salon ' + usd(salon) + '.',
      shareText, tipText, who, bal,
      payText: 'Customers pay after the visit, in the salon and at home.',
      safety: [
        s.verified ? 'Home visits need a verified phone number.' : 'Home visits do not need a verified phone number.',
        s.newc === 'allowed' ? 'New customers can book a home visit right away.' : 'New customers book a home visit only after one salon visit.',
        'Free cancellation up to ' + s.cutoff + ' hours before a home visit. Later than that costs ' + usd(s.late) + '.',
        'A no show costs ' + usd(s.noshow) + '. After ' + s.limit + ' no shows, home visits are blocked.',
        s.live ? 'The customer sees when Idris is on the way.' : 'The customer gets no live arrival status.',
        'The address reaches Idris only after he accepts.'
      ].map((t, i) => ({ t, n: '0' + (i + 1) })),
      ovr: {
        note: over ? 'Barbers may set their own share and who collects.' : 'Overrides are locked. Every barber uses the salon policy.',
        tomas: over ? 'Override: 15%, barber collects' : 'Uses salon policy (override paused)'
      }
    };
  }
}"""


def nav6():
    items = common.NAV_ITEMS + [('Policies.dc.html', 'Policies')]
    links = []
    for i, (href, label) in enumerate(items):
        cur = ' aria-current="page"' if label == 'Policies' else ''
        links.append(f'<a href="{href}"{cur}><span class="mono" style="font-size:11px;width:18px">0{i+1}</span>{label}</a>')
    base = nav('x')
    head_, rest = base.split('<div class="nav"', 1)
    return head_ + '<div class="nav" style="display:flex;flex-direction:column;gap:2px">' + ''.join(links) + '</div>' + rest.split('</div>', 1)[1]


def seg(key, opts, label):
    b = ''.join(f'<button type="button" aria-pressed="{{{{on.{key}_{o}}}}}" onClick="{{{{set.{key}_{o}}}}}">{t}</button>' for o, t in opts)
    return f'<div class="seg" role="group" aria-label="{label}">{b}</div>'


def row(label, help_, control, rid=''):
    h = f'<p class="hp">{help_}</p>' if help_ else ''
    lid = f' id="{rid}"' if rid else ''
    return f'<div class="row"><div><p class="lb"{lid}>{label}</p>{h}</div><div class="ctl">{control}</div></div>'


def numfield(key, label, prefix='', suffix='', disabled=None, w=88):
    dis = f' disabled="{{{{{disabled}}}}}"' if disabled else ''
    pre = f'<span class="mono" aria-hidden="true">{prefix}</span>' if prefix else ''
    suf = f'<span class="mono" style="font-size:14px">{suffix}</span>' if suffix else ''
    return (f'<span style="display:inline-flex;align-items:center;gap:6px">{pre}<input class="inp mono" style="width:{w}px;text-align:right" type="text" inputmode="decimal" '
            f'aria-label="{label}" value="{{{{s.{key}}}}}" onChange="{{{{num.{key}}}}}"{dis}>{suf}</span>')


def group(n, title, sub, inner):
    return f'''<section aria-labelledby="g{n}" style="display:flex;flex-direction:column">
<div style="display:flex;align-items:baseline;gap:14px;margin-bottom:6px"><span class="mono" style="font-size:13px;color:var(--muted)">0{n}</span><h2 id="g{n}" class="disp" style="font-size:28px">{title}</h2></div>
<p style="margin:0 0 10px 34px;font-size:14px;color:var(--muted)">{sub}</p>
<div style="border-bottom:1px solid var(--line)">{inner}</div>
</section>'''


def pay_col(key, title):
    opts = [('after', 'After the visit', False), ('deposit', 'Deposit, fixed or %', True), ('full', 'Full prepayment', True), ('newdep', 'Deposit for new customers only', True)]
    rows = []
    for o, t, dis in opts:
        if dis:
            rows.append(f'<label class="rd"><input type="radio" name="pay-{key}" disabled><span style="display:flex;flex-direction:column"><span>{t}</span><span class="mono" style="font-size:11px;color:var(--muted)">Needs online payments (phase 2)</span></span></label>')
        else:
            rows.append(f'<label class="rd"><input type="radio" name="pay-{key}" checked><span>{t}</span></label>')
    return f'<fieldset style="border:0;margin:0;padding:0;min-width:0"><legend class="lb" style="padding:0 0 6px">{title}</legend>{"".join(rows)}</fieldset>'


def override_table():
    def r(k, n, hole):
        return (f'<tr><th scope="row"><span style="display:flex;align-items:center;gap:10px;font-weight:500">{avatar(k, 28)}{n}</span></th>'
                f'<td>{hole}</td></tr>')
    rows = r('idris', 'Idris', 'Uses salon policy') + r('kenji', 'Kenji', 'Uses salon policy') + r('rafael', 'Rafael', 'Uses salon policy') + \
        r('tomas', 'Tomas', '<span class="mono" style="font-size:13px">{{ovr.tomas}}</span>')
    return f'''<div style="padding:16px 0;border-top:1px solid var(--line)"><p class="lb">Barber overrides</p><p class="hp" style="margin-bottom:10px">{{{{ovr.note}}}}</p>
<div style="overflow-x:auto;border:1px solid var(--line);border-radius:14px;background:var(--surface)"><table class="t" style="min-width:420px">
<thead><tr><th scope="col" style="width:34%">Barber</th><th scope="col" style="width:66%">Home visit income</th></tr></thead>
<tbody>{rows}</tbody></table></div></div>'''


def build():
    lock = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" aria-hidden="true"><path d="M6 11h12v9H6zM9 11V8a3 3 0 016 0v3"/></svg>'
    g1 = (row('Salon share', 'Platform default: none.', seg('share', [('none', 'None'), ('pct', 'Percentage'), ('fixed', 'Fixed per visit')], 'Salon share')
              + numfield('pct', 'Salon share percent', '', '%', 'pctOff', 72) + numfield('fixed', 'Fixed amount per visit', '$', '', 'fixedOff', 72))
          + row('Share applies to', 'The call-out fee is what the customer pays for travel.', seg('base', [('service', 'Service only'), ('fee', 'Service + call-out fee')], 'Share applies to'))
          + row('Tips', None, seg('tips', [('barber', 'Barber keeps all'), ('split', 'Split like the share')], 'Tips'))
          + row('Barbers may override', 'A barber override wins over the salon policy.', seg('over', [('allowed', 'Allowed'), ('locked', 'Locked')], 'Barbers may override'))
          + override_table())
    g2 = (row('Who collects payment', 'For home visits.', seg('who', [('salon', 'Salon collects'), ('barber', 'Barber collects'), ('customer', 'Customer chooses')], 'Who collects'))
          + '<div style="display:flex;align-items:baseline;gap:12px;padding:14px 0;border-top:1px solid var(--line)"><span class="mono" style="font-size:11px;color:var(--muted);flex:none">Running balance</span><span class="mono" style="font-size:15px">{{bal}}</span></div>')
    g3 = (f'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:16px 32px;padding:16px 0;border-top:1px solid var(--line)">{pay_col("salon", "In the salon")}{pay_col("home", "Home visits")}</div>')
    g4 = (row('Verified phone for home visits', 'We send a code by text before the first home booking.',
              '<button type="button" class="tg" role="switch" aria-checked="{{s.verified}}" aria-label="Verified phone for home visits" onClick="{{tog.verified}}"><span></span></button>')
          + row('New customers on home visits', None,
                '<div class="seg" role="group" aria-label="New customers on home visits"><button type="button" aria-pressed="{{on.newc_allowed}}" onClick="{{set.newc_allowed}}">Allowed</button>'
                '<button type="button" aria-pressed="false" disabled style="color:var(--muted);cursor:not-allowed">Deposit</button>'
                '<button type="button" aria-pressed="{{on.newc_blocked}}" onClick="{{set.newc_blocked}}">Blocked until one salon visit</button></div>'
                '<span class="mono" style="font-size:11px;color:var(--muted)">Deposit needs online payments (phase 2)</span>')
          + row('Home cancellation cut-off', 'Free cancellation before this.', numfield('cutoff', 'Cut-off in hours', '', 'hours before', None, 72))
          + row('Late cancellation fee', None, numfield('late', 'Late cancellation fee', '$', '', None, 88))
          + row('No-show fee', None, numfield('noshow', 'No-show fee', '$', '', None, 88))
          + row('No-show limit', 'Then home visits are blocked for that customer.', numfield('limit', 'No-show limit', '', 'no shows', None, 72))
          + row('Live arrival status', 'The customer sees the barber on the way.',
                '<button type="button" class="tg" role="switch" aria-checked="{{s.live}}" aria-label="Live arrival status" onClick="{{tog.live}}"><span></span></button>')
          + f'<div class="row hatch" style="padding-left:12px;padding-right:12px"><div><p class="lb" style="display:flex;align-items:center;gap:8px">{lock}Address privacy</p></div>'
            '<div class="ctl"><span style="background:var(--ground);padding:2px 6px;font-size:14px">Address reaches the barber only after he accepts.</span><span class="mono" style="background:var(--ground);padding:2px 6px;font-size:11px;color:var(--muted)">Locked by Strop</span></div></div>')

    preview = '''<aside aria-label="Policy in plain words" style="flex:1 1 340px;min-width:0;position:sticky;top:24px;align-self:flex-start;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:24px;display:flex;flex-direction:column;gap:18px">
<div><p class="mono" style="margin:0 0 6px;font-size:11px;color:var(--muted)">In plain words</p><p class="disp" style="font-size:26px">{{lead}}</p></div>
<div><div style="display:flex;height:28px;border:1px solid var(--ink)"><span style="width:{{split.barberW}};background:var(--ink)"></span><span class="hatch" style="width:{{split.salonW}}"></span></div>
<div style="display:flex;justify-content:space-between;margin-top:8px;font-size:13px"><span>Idris <span class="mono" style="font-size:17px">{{split.barber}}</span></span><span>Salon <span class="mono" style="font-size:17px">{{split.salon}}</span></span></div>
<p class="mono" style="margin:4px 0 0;font-size:11px;color:var(--muted)">Example: $45 cut plus $15 call-out fee</p></div>
<ul style="margin:0;padding:0;list-style:none;font-size:14px">
<li style="padding:8px 0;border-top:1px solid var(--line)">{{shareText}}</li>
<li style="padding:8px 0;border-top:1px solid var(--line)">{{tipText}}</li>
<li style="padding:8px 0;border-top:1px solid var(--line)">{{who}}</li>
<li style="padding:8px 0;border-top:1px solid var(--line)">{{payText}}</li>
</ul>
<div><p style="margin:0 0 4px;font-size:13px;color:var(--muted)">Safety and reliability</p>
<ol style="margin:0;padding:0;list-style:none;font-size:14px"><sc-for list="{{safety}}" as="x" hint-placeholder-count="6"><li style="display:flex;gap:10px;padding:8px 0;border-top:1px solid var(--line)"><span class="mono" style="font-size:11px;color:var(--muted);padding-top:3px">{{x.n}}</span><span>{{x.t}}</span></li></sc-for></ol></div>
<p style="margin:0;padding-top:12px;border-top:1px solid var(--ink);font-size:13px">Applies to new bookings only. Visits already booked keep the policy they were booked under.</p>
</aside>'''

    body = f'''<main style="flex:999 1 560px;min-width:0;padding:28px 32px 48px;display:flex;flex-direction:column;gap:28px">
<header style="display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px 24px">
<div><p class="mono" style="margin:0 0 6px;font-size:13px;color:var(--muted)">Salon policy, Halden Barber Co.</p><h1 class="disp" style="font-size:40px">Policies</h1></div>
<div style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="btn">Reset to platform defaults</button><button type="button" class="btn pri">Save policies</button></div>
</header>
<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:12px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);font-size:14px">
<span style="color:var(--muted)">Which rule wins</span>
<span class="mono" style="padding:4px 8px;border:1px solid var(--ink);border-radius:4px">Barber override, when allowed</span><span class="mono" aria-hidden="true">&gt;</span>
<span class="mono" style="padding:4px 8px;border:1px solid var(--line);border-radius:4px">Salon policy</span><span class="mono" aria-hidden="true">&gt;</span>
<span class="mono" style="padding:4px 8px;border:1px dashed var(--muted);border-radius:4px">Platform default</span>
<span style="margin-left:auto;color:var(--muted)">Changes apply to new bookings only.</span>
</div>
<div style="display:flex;flex-wrap:wrap;gap:40px;align-items:flex-start">
<div style="flex:999 1 520px;min-width:0;display:flex;flex-direction:column;gap:40px">
{group(1, 'Home visit income', 'How a home visit is split between the barber and the salon.', g1)}
{group(2, 'Who collects', 'Who takes the money from the customer. The other side settles through a running balance.', g2)}
{group(3, 'When the customer pays', 'Set separately for the salon and for home visits.', g3)}
{group(4, 'Safety and reliability', 'Rules that protect barbers on home visits and keep the calendar honest.', g4)}
</div>
{preview}
</div>
</main>
</div>
'''
    shell = shell_open(CHALK, 'Calendar')
    shell = shell.split('<nav')[0] + nav6()
    return head('Policies, Halden Barber Co.', EXTRA) + shell + '\n' + body + tail(SCRIPT, 2360)


if __name__ == '__main__':
    open('/home/claude/strop/admin/project/Policies.dc.html', 'w').write(build())
