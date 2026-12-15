from common import *

EXTRA = """.opt{display:flex;flex-direction:column;gap:10px;padding:10px;border:1px solid var(--line);border-radius:14px;background:var(--surface);cursor:pointer;text-align:left}
.opt[aria-pressed="true"]{border-color:var(--ink);outline:1px solid var(--ink)}
.sw{width:44px;height:44px;border-radius:4px;border:1px solid var(--line);cursor:pointer;padding:0}
.radio{display:flex;align-items:flex-start;gap:12px;padding:14px 0;border-top:1px solid var(--line);cursor:pointer}
.radio input{width:18px;height:18px;margin:3px 0 0;accent-color:var(--accent)}
"""

SCRIPT = r"""const THEMES = {
  ink:   { name: 'Ink',   kind: 'Dark',  ground: '#0E0E0C', surface: '#171714', raised: '#1F1F1B', ink: '#F2EFE6', muted: '#A09C90', line: '#2B2A25', accent: '#FF4B1F', on: '#0E0E0C' },
  chalk: { name: 'Chalk', kind: 'Light', ground: '#F4F4F1', surface: '#FFFFFF', raised: '#EBEBE6', ink: '#111111', muted: '#5E5E58', line: '#D9D9D2', accent: '#1D3FFF', on: '#FFFFFF' },
  moss:  { name: 'Moss',  kind: 'Dark',  ground: '#10201A', surface: '#162A22', raised: '#1D352B', ink: '#EDE8DA', muted: '#9DAE9F', line: '#274236', accent: '#D6A94A', on: '#10201A' },
  clay:  { name: 'Clay',  kind: 'Light', ground: '#EFE4DA', surface: '#F8F1EA', raised: '#E4D5C8', ink: '#2A1A14', muted: '#6E574B', line: '#D3C0B1', accent: '#A93D1B', on: '#FFF7F0' }
};
const ACCENTS = ['#FF4B1F', '#1D3FFF', '#D6A94A', '#A93D1B', '#0F7B5F', '#C2185B'];
function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
class Component extends DCLogic {
  renderVals() {
    const s = this.state || {};
    const key = s.theme || 'ink';
    const base = THEMES[key];
    const accent = s.accent || base.accent;
    const onAccent = accent === base.accent ? base.on : (ratio(accent, '#FFFFFF') >= ratio(accent, '#111111') ? '#FFFFFF' : '#111111');
    const t = Object.assign({}, base, { accent, onAccent });
    const r1 = ratio(accent, base.ground), r2 = ratio(accent, onAccent);
    const pass = (r) => r >= 4.5 ? 'Passes 4.5:1' : 'Below 4.5:1, pick another shade';
    const domain = s.domain || 'sub';
    return {
      t,
      themes: Object.keys(THEMES).map((k) => { const x = THEMES[k]; return { name: x.name, kind: x.kind, ground: x.ground, surface: x.surface, ink: x.ink, line: x.line, accent: x.accent, on: k === key, pick: () => this.setState({ theme: k, accent: null, hex: null }) }; }),
      accents: [base.accent].concat(ACCENTS.filter((a) => a !== base.accent)).slice(0, 6).map((a, i) => ({ hex: a, on: a === accent, label: (i === 0 ? 'Theme default ' : 'Accent ') + a, ring: a === accent ? 'outline:2px solid var(--ink);outline-offset:2px' : '', pick: () => this.setState({ accent: a, hex: null }) })),
      hex: s.hex != null ? s.hex : accent,
      onHex: (e) => { const v = e.target.value; const st = { hex: v }; if (/^#[0-9a-fA-F]{6}$/.test(v)) st.accent = v.toUpperCase(); this.setState(st); },
      c1: r1.toFixed(1) + ':1', c1n: pass(r1), c2: r2.toFixed(1) + ':1', c2n: pass(r2),
      sub: domain === 'sub', own: domain === 'own',
      pickSub: () => this.setState({ domain: 'sub' }), pickOwn: () => this.setState({ domain: 'own' })
    };
  }
}"""


def hero_lines():
    out = []
    cx, cy = 230, 62
    for i in range(26):
        y = 6 + i * 4.4
        dy = y - cy
        push = (1 if dy >= 0 else -1) * max(0.0, 20 - abs(dy) * 0.55)
        out.append(f'<path d="M0 {y:.1f} C 120 {y:.1f}, 170 {y+push:.1f}, {cx} {y+push:.1f} S 300 {y:.1f}, 320 {y:.1f}"/>')
    return ''.join(out)


def phone():
    T = lambda k: '{{t.%s}}' % k
    rows = [('any', 'Any barber', 'First free chair', '3:00', False), ('idris', 'Idris', 'Cut, beard', '4:30', True), ('tomas', 'Tomas', 'All services', '5:15', False)]
    rhtml = ''.join(
        f'<div style="display:flex;align-items:center;gap:12px;min-height:52px;padding:0 12px;border-radius:4px;border:1px solid {T("accent") if sel else T("line")};background:{T("surface")}">'
        f'{avatar(k, 28, T("ink"), T("raised"), T("line"))}<span style="flex:1;min-width:0"><span style="display:block;font-size:15px;font-weight:500">{n}</span><span style="display:block;font-size:12px;color:{T("muted")}">{sub}</span></span>'
        f'<span style="font-family:\'Geist Mono\',monospace;font-size:13px;color:{T("muted")}">Next {nx}</span></div>' for k, n, sub, nx, sel in rows)
    times = ''.join(
        (f'<span style="flex:1;text-align:center;padding:10px 0;border-radius:4px;font-family:\'Geist Mono\',monospace;font-size:15px;'
         + (f'background:{T("accent")};color:{T("onAccent")};border:1px solid {T("accent")}' if tm == '4:30' else f'border:1px solid {T("line")}') + f'">{tm}</span>')
        for tm in ['3:45', '4:30', '5:15', '6:00'])
    return f'''<div style="width:340px;max-width:100%;border:1px solid var(--ink);border-radius:48px;padding:10px;background:var(--surface)">
<div style="height:700px;border-radius:38px;overflow:hidden;background:{T("ground")};color:{T("ink")};display:flex;flex-direction:column;font-family:'Instrument Sans',sans-serif">
<div style="display:flex;align-items:center;gap:10px;padding:28px 20px 8px"><span style="width:28px;height:28px;border-radius:4px;background:{T("accent")}"></span><span style="flex:1;font-size:15px;font-weight:500">Halden Barber Co.</span><span style="font-size:13px;color:{T("muted")}">Sign in</span></div>
<svg viewBox="0 0 320 120" width="100%" style="display:block;color:{T("muted")}" fill="none" stroke="currentColor" stroke-width="0.8" aria-hidden="true">{hero_lines()}</svg>
<div style="padding:4px 20px 20px;display:flex;flex-direction:column;gap:14px;flex:1">
<p class="disp" style="font-size:36px">Book a visit</p>
<div style="display:flex;flex-direction:column;gap:6px">{rhtml}</div>
<p style="margin:6px 0 0;font-size:13px;color:{T("muted")}">Today, Thu Dec 17</p>
<div style="display:flex;gap:6px">{times}</div>
<span style="margin-top:auto;display:flex;align-items:center;justify-content:center;min-height:52px;border-radius:4px;background:{T("accent")};color:{T("onAccent")};font-size:16px;font-weight:500">Book 4:30 with Idris</span>
</div>
</div>
</div>'''


def build():
    lab = 'style="font-size:14px;font-weight:500;margin:0 0 4px;padding:0"'
    hint = 'style="margin:0 0 12px;font-size:13px;color:var(--muted)"'
    sect = 'style="border:0;margin:0;padding:24px 0 0;border-top:1px solid var(--line);min-width:0"'
    body = f'''<main style="flex:999 1 560px;min-width:0;padding:28px 32px 48px;display:flex;flex-direction:column;gap:28px">
<header style="display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px 24px">
<div><p class="mono" style="margin:0 0 6px;font-size:13px;color:var(--muted)">Customer app and booking site</p><h1 class="disp" style="font-size:40px">Brand studio</h1>
<p style="margin:8px 0 0;color:var(--muted)">How Halden looks to customers. Changes go live when you publish.</p></div>
<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn">Discard changes</button><button type="button" class="btn pri">Publish to customers</button></div>
</header>
<div style="display:flex;flex-wrap:wrap;gap:40px;align-items:flex-start">
<div style="flex:999 1 480px;min-width:0;display:flex;flex-direction:column;gap:28px">
<fieldset {sect}><legend {lab}>Base theme</legend><p {hint}>Sets the ground, text and line colors. You can change the accent below.</p>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px">
<sc-for list="{{{{themes}}}}" as="th" hint-placeholder-count="4"><button type="button" class="opt" aria-pressed="{{{{th.on}}}}" onClick="{{{{th.pick}}}}">
<span style="display:flex;flex-direction:column;justify-content:space-between;height:72px;padding:10px;border-radius:4px;border:1px solid {{{{th.line}}}};background:{{{{th.ground}}}};color:{{{{th.ink}}}}"><span class="disp" style="font-size:22px">Aa</span><span style="display:flex;gap:4px;align-items:center"><span style="width:24px;height:8px;background:{{{{th.accent}}}}"></span><span style="flex:1;height:1px;background:{{{{th.line}}}}"></span><span style="width:12px;height:8px;background:{{{{th.surface}}}};border:1px solid {{{{th.line}}}}"></span></span></span>
<span style="display:flex;justify-content:space-between;align-items:baseline;width:100%"><span style="font-size:15px;font-weight:500">{{{{th.name}}}}</span><span class="mono" style="font-size:11px;color:var(--muted)">{{{{th.kind}}}}</span></span></button></sc-for>
</div></fieldset>
<fieldset {sect}><legend {lab}>Accent color</legend><p {hint}>Used for the book button, selected times and links.</p>
<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">
<sc-for list="{{{{accents}}}}" as="a" hint-placeholder-count="6"><button type="button" class="sw" style="background:{{{{a.hex}}}};{{{{a.ring}}}}" aria-pressed="{{{{a.on}}}}" aria-label="{{{{a.label}}}}" onClick="{{{{a.pick}}}}"></button></sc-for>
<div style="margin-left:8px"><label for="br-hex" style="display:block;font-size:13px;color:var(--muted);margin-bottom:4px">Hex</label><input id="br-hex" class="inp mono" style="width:120px" type="text" value="{{{{hex}}}}" onChange="{{{{onHex}}}}"></div>
</div>
<dl style="margin:16px 0 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">
<div style="border-top:1px solid var(--line);padding-top:8px"><dt style="font-size:13px;color:var(--muted)">Accent on background</dt><dd style="margin:2px 0 0"><span class="mono" style="font-size:22px">{{{{c1}}}}</span> <span style="font-size:13px">{{{{c1n}}}}</span></dd></div>
<div style="border-top:1px solid var(--line);padding-top:8px"><dt style="font-size:13px;color:var(--muted)">Button text on accent</dt><dd style="margin:2px 0 0"><span class="mono" style="font-size:22px">{{{{c2}}}}</span> <span style="font-size:13px">{{{{c2n}}}}</span></dd></div>
</dl></fieldset>
<fieldset {sect}><legend {lab}>Logo</legend><p {hint}>SVG or PNG, square, at least 512 px. Shown in the app header and on receipts.</p>
<div style="display:flex;flex-wrap:wrap;gap:20px;align-items:center">
<div data-picture-slot="contain" style="width:144px;height:144px;border:1px dashed var(--muted);border-radius:14px;background:var(--surface);display:flex;align-items:center;justify-content:center;font-size:13px;color:var(--muted)">Logo</div>
<div style="display:flex;flex-direction:column;gap:8px;align-items:flex-start"><button type="button" class="btn">Upload logo</button><p style="margin:0;font-size:13px;color:var(--muted);max-width:280px">Or drop a file on the square. Until then the app shows your shop name.</p></div>
</div></fieldset>
<fieldset {sect}><legend {lab}>Booking domain</legend><p {hint}>Where customers book on the web. The app uses the same address for links.</p>
<label class="radio" for="dm-sub"><input id="dm-sub" type="radio" name="dm" checked="{{{{sub}}}}" onChange="{{{{pickSub}}}}"><span style="flex:1;min-width:0"><span style="display:block;font-weight:500">Strop address</span><span style="display:flex;align-items:center;gap:6px;margin-top:8px;flex-wrap:wrap"><input aria-label="Subdomain" class="inp mono" style="width:160px" type="text" value="halden"><span class="mono" style="font-size:15px">.strop.app</span></span><span class="mono" style="display:block;margin-top:6px;font-size:12px;color:var(--muted)">Live now</span></span></label>
<label class="radio" for="dm-own" style="border-bottom:1px solid var(--line)"><input id="dm-own" type="radio" name="dm" checked="{{{{own}}}}" onChange="{{{{pickOwn}}}}"><span style="flex:1;min-width:0"><span style="display:block;font-weight:500">Your own domain</span><input aria-label="Your domain" class="inp mono" style="margin-top:8px;max-width:320px" type="text" placeholder="book.yourshop.com"><span style="display:block;margin-top:6px;font-size:13px;color:var(--muted)">Add a CNAME record that points to <span class="mono">cname.strop.app</span>. We check it every few minutes.</span></span></label>
</fieldset>
</div>
<section aria-label="Live preview" style="flex:1 1 360px;min-width:0;display:flex;flex-direction:column;align-items:center;gap:12px;padding-top:24px;border-top:1px solid var(--line)">
<p style="margin:0;align-self:stretch;display:flex;justify-content:space-between;font-size:13px;color:var(--muted)"><span>Live preview</span><span class="mono">{{{{t.name}}}}, {{{{t.accent}}}}</span></p>
{phone()}
<p style="margin:0;font-size:13px;color:var(--muted);text-align:center">Customers see this after you publish.</p>
</section>
</div>
</main>
</div>
'''
    return head('Brand studio, Halden Barber Co.', EXTRA) + shell_open(CHALK, 'Brand studio') + body + tail(SCRIPT, 1260)


if __name__ == '__main__':
    open('/home/claude/strop/admin/project/Brand.dc.html', 'w').write(build())
