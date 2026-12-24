from mark import *
import json,html,math
def th(g,s,r,i,m,l,a,o,e,name): return dict(g=g,s=s,r=r,i=i,m=m,l=l,a=a,o=o,e=e,name=name)
LEDGER=th("#DBE7D3","#EBF3E6","#CBDBC2","#14241B","#46594C","#AFC3AA","#2438C9","#F3F8EF","#A3241B","Ledger")
NIGHT =th("#0F1A15","#17261F","#20342A","#E6F0DF","#9DB3A3","#2E4539","#9AAAFF","#0F1A15","#FF9C8C","After hours")
INK   =th("#0E0E0C","#171714","#22221E","#F2EFE6","#A09C90","#35342E","#FF5A30","#0E0E0C","#FF9C8C","Ink")
CHALK =th("#F4F4F1","#FFFFFF","#E8E8E2","#111111","#5E5E58","#CFCFC7","#1D3FFF","#FFFFFF","#A3241B","Chalk")
MOSS  =th("#10201A","#162A22","#1D352B","#EDE8DA","#9DAE9F","#2F5042","#D6A94A","#10201A","#FF9C8C","Moss")
CLAY  =th("#EFE4DA","#F8F1EA","#E2D2C4","#2A1A14","#6A5347","#C9B3A2","#A0381A","#FFF7F0","#8E1B12","Clay")
def _gf(q): return f'<link href="https://fonts.googleapis.com/css2?{q}&amp;display=swap" rel="stylesheet">'
def th2(T,gf,ff,num,hd,rad,bs=1): T.update(bs=bs,gf=_gf(gf),ff=ff,num=num,hd=hd,rad=rad); return T
SIGNAL=th2(th("#F6C324","#FFDB66","#E3AE0C","#17130A","#4A3C0C","#C4960A","#17130A","#F6C324","#8E1B12","Signal"),"family=Archivo:wdth,wght@62..125,400..750&amp;family=Big+Shoulders:opsz,wght@10..72,500..900","font-family: Archivo, Arial, sans-serif","font-family: 'Big Shoulders', 'Arial Narrow', sans-serif; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: 0","font-family: 'Big Shoulders', 'Arial Narrow', sans-serif; font-weight: 900; letter-spacing: -0.01em; line-height: .96; text-wrap: balance; text-transform: uppercase","0px",.9)
ROSE=th2(th("#F6E1E3","#FFF3F3","#ECCDD1","#3A0D1D","#7A4553","#DDB3BA","#8A1238","#FFF3F3","#A3241B","Rosewater"),"family=Bodoni+Moda:opsz,wght@6..96,400..700&amp;family=Figtree:wght@400..700","font-family: Figtree, 'Helvetica Neue', sans-serif","font-family: 'Bodoni Moda', Didot, serif; font-weight: 500; font-variant-numeric: lining-nums; letter-spacing: -0.01em","font-family: 'Bodoni Moda', Didot, serif; font-weight: 500; letter-spacing: -0.02em; line-height: 1.06; text-wrap: balance","22px",.92)
HARBOR=th2(th("#143A8C","#1C48A6","#2A57B8","#F1F5FF","#C0CFF2","#4469BD","#FFD23F","#0B2154","#FFC2B8","Harbor"),"family=Familjen+Grotesk:wght@400..700","font-family: 'Familjen Grotesk', 'Helvetica Neue', sans-serif","font-family: 'Familjen Grotesk', 'Helvetica Neue', sans-serif; font-weight: 600; letter-spacing: -0.03em","font-family: 'Familjen Grotesk', 'Helvetica Neue', sans-serif; font-weight: 700; letter-spacing: -0.035em; line-height: 1.02; text-wrap: balance","12px",.86)
RECEIPT=th2(th("#FFFFFF","#F1F1F1","#E4E4E4","#111111","#5A5A5A","#BDBDBD","#111111","#FFFFFF","#A3241B","Receipt"),"family=Spline+Sans+Mono:wght@400..700","font-family: 'Spline Sans Mono', ui-monospace, monospace; letter-spacing: -0.03em","font-weight: 600; letter-spacing: -0.07em","font-weight: 700; letter-spacing: -0.06em; line-height: 1.1; text-wrap: balance","0px",.72)
GF='<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..750&amp;display=swap" rel="stylesheet">'
FF="font-family: Archivo, 'Arial Narrow', Arial, sans-serif"
NUM="font-stretch: 62%; font-weight: 560; font-variant-numeric: tabular-nums; letter-spacing: -0.01em"
HD="font-stretch: 88%; font-weight: 700; letter-spacing: -0.025em; line-height: 1.04; text-wrap: balance"
def skin(src,T):
    """Give a finished board another theme's typefaces and corner shape."""
    if "num" not in T: return src
    import re as _r
    bs=T.get("bs",1)
    def big_(m):
        v=int(m[1])
        if v<54: return m[0]
        return (f"font-size: calc({v}px * var(--bs))" if bs=="var" else f"font-size: {round(v*bs)}px")+(m[2] or "")+"; "+NUM
    if bs!=1: src=_r.sub(r"font-size: (\d+)px(; line-height: [\d.]+)?; "+_r.escape(NUM),big_,src)
    for a,b in ((NUM,T["num"]),(HD,T["hd"]),(FF,T["ff"])): src=src.replace(a,b)
    for r in ("2px","3px","4px"): src=src.replace(f"border-radius: {r}",f"border-radius: {T['rad']}")
    return src
def doc(title,T,body,w,h,page=False,extra="",logic=None,rtl=False,fonts=None):
    root=(f"min-height: 100vh; " if page else f"width: {w}px; height: {h}px; overflow: hidden; ")
    return f"""<!doctype html>
<html lang="{"ar" if rtl else "en"}">
<head>
<meta charset="utf-8">
<title>{html.escape(title)}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
{fonts or T.get('gf') or GF}
<style>
body{{margin:0}}
button,input{{font:inherit;color:inherit;margin:0;letter-spacing:inherit}}
button,a{{cursor:pointer}}
a{{color:{T['i']}}}a:hover{{color:{T['a']}}}
input::placeholder{{color:{T['m']};opacity:1}}
.sr{{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}}
:focus-visible{{outline:2px solid {T['a']};outline-offset:2px}}
{extra}</style>
</helmet>
<div{' dir="rtl"' if rtl else ''} style="{root}position: relative; box-sizing: border-box; background: {T['g']}; color: {T['i']}; {FF}; font-size: 16px; line-height: 1.4; display: flex; flex-direction: column">
{body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{h}}}}}'>
{logic or NOLOGIC}
</script>
</body>
</html>
"""
NOLOGIC="class Component extends DCLogic {\nrenderVals() {\nreturn {};\n}\n}"
def usd(v): return f"${v:,.0f}" if abs(v-round(v))<.005 else f"${v:,.2f}"
ICON=dict(back="M15 4L7 12L15 20",close="M5 5L19 19M19 5L5 19",chev="M9 4L17 12L9 20",check="M4 12.5L9.5 18L20 6",pin="M12 21C12 21 19 14.5 19 9.5A7 7 0 0 0 5 9.5C5 14.5 12 21 12 21ZM12 7.4A2.1 2.1 0 1 0 12 11.6A2.1 2.1 0 1 0 12 7.4",plus="M12 4V20M4 12H20",minus="M4 12H20",search="M10.5 4A6.5 6.5 0 1 0 10.5 17A6.5 6.5 0 1 0 10.5 4M15.5 15.5L21 21",phone="M5 3H9L11 9L8 11C9 13.5 10.5 15 13 16L15 13L21 15V19C21 20 20 21 19 21C11 21 3 13 3 5C3 4 4 3 5 3Z",scan="M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15M7 12H17")
def ic(k,c,s=20,w=1.8): return f'<svg aria-hidden="true" width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="{c}" stroke-width="{w}" style="display:block;flex:none"><path d="{ICON[k]}"/></svg>'
class K:
    """Component kit bound to one theme."""
    def __init__(s,T): s.T=T
    def h(s,t,size=38,st="",tag="h1"): return f'<{tag} style="margin: 0; font-size: {size if isinstance(size,str) else str(size)+'px'}; {HD}; {st}">{t}</{tag}>'
    def p(s,t,size=16,c="m",st=""): return f'<p style="margin: 0; font-size: {size}px; color: {s.T[c]}; text-wrap: pretty; {st}">{t}</p>'
    def num(s,t,size=20,c="i",st=""): return f'<span style="font-size: {size}px; line-height: 1; {NUM}; color: {s.T[c]}; white-space: nowrap; {st}">{t}</span>'
    def link(s,t,href="#",c="a",st=""): return f'<a href="{href}" style="min-height: 44px; display: inline-flex; align-items: center; font-weight: 600; font-stretch: 100%; letter-spacing: 0; font-size: 16px; line-height: 1.4; color: {s.T[c]}; text-underline-offset: 4px; {st}">{t}</a>'
    def btn(s,t,href=None,kind="main",right="",st="",h=56):
        T=s.T; look={"main":f"background: {T['a']}; color: {T['o']}; border: 0","line":f"background: transparent; color: {T['i']}; border: 1.5px solid {T['i']}","quiet":f"background: {T['r']}; color: {T['i']}; border: 0","stop":f"background: transparent; color: {T['e']}; border: 1.5px solid {T['e']}","off":f"background: {T['r']}; color: {T['m']}; border: 0"}[kind]
        css=f"{look}; box-sizing: border-box; min-height: {h}px; border-radius: 3px; padding: 0 20px; display: flex; align-items: center; justify-content: {'space-between' if right else 'center'}; gap: 12px; font-size: 17px; font-weight: 650; text-decoration: none; text-align: start; {st}"
        r=f'<span style="{NUM}; font-size: 22px">{right}</span>' if right else ""
        return f'<a href="{href}" style="{css}"><span>{t}</span>{r}</a>' if href else f'<button type="button"{" disabled" if kind=="off" else ""} style="{css}"><span>{t}</span>{r}</button>'
    def top(s,back=None,title="",right="",icon="back"):
        b=f'<a href="{back}" aria-label="{"Close" if icon=="close" else "Back"}" style="width: 44px; height: 44px; margin-inline-start: -12px; display: flex; align-items: center; justify-content: center">{ic(icon,s.T["i"],22)}</a>' if back else ""
        return f'<header style="flex: none; min-height: 44px; display: flex; align-items: center; gap: 4px">{b}<span style="flex: 1; font-weight: 600; font-size: 16px">{title}</span>{right}</header>'
    def sec(s,t,right="",st=""): return f'<div style="display: flex; align-items: baseline; justify-content: space-between; gap: 12px; {st}"><h2 style="margin: 0; font-size: 18px; font-weight: 680; letter-spacing: -0.01em">{t}</h2>{right}</div>'
    def row(s,left,main,sub="",right="",href=None,first=False,on=False,mh=64,lw=64,strike=False,lc=None):
        """One line of the day sheet: figure in the margin, double rule, entry, amount."""
        T=s.T;tag="a" if href else "div";hr=f' href="{href}"' if href else ""
        bg=f"background: {T['s']}; " if on else ""
        subh=f'<span style="font-size: 14px; color: {T["m"]}; line-height: 1.35">{sub}</span>' if sub else ""
        sk="text-decoration: line-through; " if strike else ""
        return (f'<{tag}{hr} style="{bg}display: flex; align-items: stretch; min-height: {mh}px; box-sizing: border-box; border-bottom: 1px solid {T["l"]}; {"border-top: 1px solid "+T["l"]+"; " if first else ""}color: {T["i"]}; text-decoration: none">'
          f'<span style="flex: none; width: {lw}px; box-sizing: border-box; {"padding-inline-start: 10px; " if on else ""}border-inline-end: 3px double {T["l"]}; display: flex; align-items: center; font-size: 21px; line-height: 1; {NUM}; color: {T[lc or "i"]}">{left}</span>'
          f'<span style="flex: 1; min-width: 0; padding-block: 10px; padding-inline: 14px 12px; display: flex; flex-direction: column; justify-content: center; gap: 1px"><span style="{sk}font-weight: 600; line-height: 1.3">{main}</span>{subh}</span>'
          f'<span style="flex: none; {"padding-inline-end: 10px; " if on else ""}display: flex; align-items: center; justify-content: flex-end; gap: 8px; font-size: 21px; line-height: 1; {NUM}; {sk}">{right}</span></{tag}>')
    def line(s,l,r,strong=False,sub=""):
        return f'<div style="display: flex; justify-content: space-between; align-items: center; gap: 16px; min-height: 40px"><span style="{"font-weight: 680" if strong else ""}">{l}{(chr(60)+'br><span style="font-size: 14px; color: '+s.T["m"]+'">'+sub+'</span>') if sub else ""}</span>{s.num(r,30 if strong else 21)}</div>'
    def total(s,l,r,size=44): 
        """Closed total: single rule above, double rule below."""
        return f'<div style="border-top: 1.5px solid {s.T["i"]}; border-bottom: 5px double {s.T["i"]}; display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 10px 0"><span style="font-weight: 680; font-size: 17px">{l}</span>{s.num(r,size)}</div>'
    def field(s,label,val="",ph="",hint="",err=False,typ="text",fid=None,right="",size=20):
        T=s.T;fid=fid or "f-"+"".join(c for c in label.lower() if c.isalnum());c=T["e"] if err else T["i"]
        hn=f'<span style="font-size: 14px; color: {T["e"] if err else T["m"]}">{hint}</span>' if hint else ""
        return f'<div style="display: flex; flex-direction: column; gap: 4px"><label for="{fid}" style="font-size: 14px; font-weight: 600; color: {T["m"]}">{label}</label><div style="display: flex; align-items: center; gap: 12px; border-bottom: 2px solid {c}"><input id="{fid}" type="{typ}" value="{val}" placeholder="{ph}" style="flex: 1; min-width: 0; width: 100%; height: 48px; box-sizing: border-box; border: 0; padding: 0; background: transparent; border-radius: 0; font-size: {size}px; font-weight: 550">{right}</div>{hn}</div>'
    def seg(s,items,cur,hrefs=None):
        T=s.T;o=""
        for k,i in enumerate(items):
            on=i==cur;hr=(hrefs or {}).get(i)
            css=f"flex: 1 1 0; min-width: 0; min-height: 44px; box-sizing: border-box; display: flex; align-items: center; justify-content: center; border: 0; border-radius: 2px; text-decoration: none; font-size: 15px; font-weight: {650 if on else 500}; background: {T['i'] if on else 'transparent'}; color: {T['g'] if on else T['i']}"
            o+=f'<a href="{hr}" style="{css}">{i}</a>' if hr else f'<button type="button" aria-pressed="{"true" if on else "false"}" style="{css}">{i}</button>'
        return f'<div style="display: flex; gap: 2px; padding: 3px; background: {T["r"]}; border-radius: 4px">{o}</div>'
    def av(s,n,size=48,on=False):
        T=s.T;return f'<span aria-hidden="true" style="flex: none; width: {size}px; height: {size}px; border-radius: 3px; background: {T["a"] if on else T["r"]}; color: {T["o"] if on else T["i"]}; display: flex; align-items: center; justify-content: center; font-size: {n and int(size*.6)}px; {NUM}; font-weight: 640; line-height: 1">{n}</span>'
    def toggle(s,on,label):
        T=s.T;return f'<button type="button" role="switch" aria-checked="{"true" if on else "false"}" aria-label="{label}" style="flex: none; width: 52px; height: 44px; padding: 7px 0; border: 0; background: transparent"><span style="display: flex; box-sizing: border-box; width: 52px; height: 30px; border-radius: 3px; padding: 3px; justify-content: {"flex-end" if on else "flex-start"}; background: {T["a"] if on else T["l"]}"><span style="width: 20px; height: 24px; border-radius: 1px; background: {T["o"] if on else T["s"]}"></span></span></button>'
    def radio(s,on,sq=False):
        T=s.T
        if not sq: return f'<span aria-hidden="true" style="flex: none; width: 24px; height: 24px; box-sizing: border-box; border-radius: 50%; border: {7 if on else 2}px solid {T["a"] if on else T["m"]}"></span>'
        return f'<span aria-hidden="true" style="flex: none; width: 24px; height: 24px; box-sizing: border-box; border-radius: 2px; border: 2px solid {T["a"] if on else T["m"]}; background: {T["a"] if on else "transparent"}; display: flex; align-items: center; justify-content: center">{ic("check",T["o"],16,3) if on else ""}</span>'
    def tally(s,k,h=40,c=None,cut=True,gap=14,of=None):
        """k counted as strokes; every fifth stroke cuts the four before it."""
        T=s.T;ink=c or T["i"];o="";tot=of or k
        s1,sl=mark()
        for g in range((tot+4)//5):
            m=min(5,max(0,k-g*5));P=""
            if m==5 and cut: P=f'<path fill="{ink}" d="{s1}"/><path fill="{T["a"]}" d="{sl}"/>'
            else:
                for i in range(4):
                    if i<min(m,4) : P+=f'<rect x="{14+i*19}" y="8" width="11" height="80" fill="{ink}"/>'
                    elif g*5+i<tot: P+=f'<rect x="{14+i*19}" y="66" width="11" height="22" fill="{T["l"]}"/>'
            cols=4 if m>=4 or of else m
            w=96 if (m==5) else (cols*19-8);vx=0 if m==5 else 14
            o+=f'<svg aria-hidden="true" width="{n(w*h/96)}" height="{h}" viewBox="{vx} 0 {w} 96" style="display:block;flex:none">{P}</svg>'
        return f'<div role="img" aria-label="{k}{f" of {of}" if of else ""}" style="display: flex; gap: {gap}px; align-items: flex-end; flex-wrap: wrap">{o}</div>'
    def rate(s,v,h=26):
        """Rating as five strokes, part strokes fill from the bottom."""
        T=s.T;P=""
        for i in range(5):
            f=max(0,min(1,v-i));P+=f'<rect x="{i*11}" y="0" width="6" height="{h}" fill="{T["l"]}"/><rect x="{i*11}" y="{n(h-h*f)}" width="6" height="{n(h*f)}" fill="{T["a"]}"/>'
        return f'<svg role="img" aria-label="{v} out of 5" width="50" height="{h}" viewBox="0 0 50 {h}" style="display:block;flex:none">{P}</svg>'
    def comb(s,start,end,taken=(),sel=None,now=None,w=342,h=92,labels=True,busy_tall=False,rtl=False):
        """The day as a comb: one stroke per quarter hour. Tall is open (or booked for barbers)."""
        T=s.T;N=(end-start)*4;P=w/N;sw=max(3,P*.46);o="";base=h-(22 if labels else 0)
        for i in range(N):
            t=start+i/4;x=(N-1-i)*P if rtl else i*P;tk=any(a<=t<b for a,b in taken);iss=sel and sel[0]<=t<sel[1]
            tall=(tk if busy_tall else not tk)
            H=base if iss else base*.72 if tall else base*.2
            c=T["a"] if iss else T["i"] if tall else T["m"]
            if now is not None and t<now and not iss: c=T["l"] if not tall else T["m"]
            o+=f'<rect x="{n(x)}" y="{n(base-H)}" width="{n(sw)}" height="{n(H)}" fill="{c}"/>'
        if now is not None:
            nx=(now-start)*4*P-(P-sw)/2;o+=f'<rect x="{n(nx-.75)}" y="0" width="1.5" height="{base+5}" fill="{T["e"]}"/>'
        if labels:
            for hh in range(start,end):
                if (end-start)<=9 or (hh-start)%2==0: o+=f'<text x="{n(w-(hh-start)*4*P-14) if rtl else n((hh-start)*4*P)}" y="{h-3}" font-size="14" fill="{T["m"]}" style="{NUM}">{(hh-1)%12+1}</text>'
        return f'<svg role="img" aria-label="Day by quarter hour" width="{w}" height="{h}" viewBox="0 0 {w} {h}" style="display:block;flex:none;overflow:visible">{o}</svg>'
    def nav(s,items,cur,hrefs):
        T=s.T;c=""
        for i in items:
            on=i==cur
            c+=f'<a href="{hrefs[i]}"{' aria-current="page"' if on else ''} style="flex: 1; min-height: 56px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; text-decoration: none; font-size: 14px; color: {T["i"] if on else T["m"]}; font-weight: {680 if on else 500}"><svg aria-hidden="true" width="26" height="12" viewBox="0 0 26 12"><path d="M0 8L26 0V4L0 12Z" fill="{T["a"] if on else "none"}"/></svg>{i}</a>'
        return f'<nav aria-label="Main" style="flex: none; border-top: 1px solid {T["l"]}; background: {T["g"]}; display: flex; padding: 2px 8px 20px">{c}</nav>'
    def foot(s,inner,rule=True): return f'<div style="flex: none; {"border-top: 1px solid "+s.T["l"]+"; " if rule else ""}padding: 14px 24px 32px; display: flex; flex-direction: column; gap: 10px">{inner}</div>'
    def note(s,t,c="m"): return f'<p style="margin: 0; padding: 12px 14px; background: {s.T["s"]}; border-radius: 3px; font-size: 15px; color: {s.T["i"] if c=="m" else s.T[c]}; text-wrap: pretty">{t}</p>'
def phone(title,T,main,foot="",h=844,gap=24,pad="56px 24px 24px",just="flex-start",**kw):
    return title,390,h,False,skin(doc(title,T,f'<main style="flex: 1; min-height: 0; box-sizing: border-box; padding: {pad}; display: flex; flex-direction: column; gap: {gap}px; justify-content: {just}">\n{main}\n</main>\n{foot}',390,h,**kw),T)
def col(*a,gap=10,st=""):
    if gap==0 and len(a)>1 and "<h2" in a[0][:180] and "margin-bottom" not in a[0][:180]: a=(a[0],'<div style="height: 10px"></div>')+a[1:]
    return f'<div style="display: flex; flex-direction: column; gap: {gap}px; {st}">'+"".join(a)+'</div>'
def hr(*a,gap=10,st=""): return f'<div style="display: flex; gap: {gap}px; {st}">'+"".join(a)+'</div>'
SP='<div style="flex: 1"></div>'
