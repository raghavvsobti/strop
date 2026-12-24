"""Closeout mark geometry and wordmark outlines. Everything is plain vector: no masks, no strokes."""
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
import functools, os
F="/home/claude/closeout/fonts/package/files/archivo-latin-standard-normal.woff2"
def n(v): return f"{v:.2f}".rstrip("0").rstrip(".")
def mark(small=False):
    """96 grid. Returns (strokes path, slash path)."""
    W,P,X0 = (13,19.5,12.25) if small else (11,19,14)
    top,bot=(8,88)
    x1,y1,x2,y2 = 2,71,94,25
    tv = 14.5 if small else 12.4
    gap = 7 if small else 5.6
    c=lambda x:y1+(y2-y1)*(x-x1)/(x2-x1)
    s=""
    for i in range(4):
        a=X0+i*P;b=a+W
        s+=f"M{n(a)} {top}H{n(b)}V{n(c(b)-tv/2-gap)}L{n(a)} {n(c(a)-tv/2-gap)}Z"
        s+=f"M{n(a)} {n(c(a)+tv/2+gap)}L{n(b)} {n(c(b)+tv/2+gap)}V{bot}H{n(a)}Z"
    sl=f"M{x1} {n(y1-tv/2)}L{x2} {n(y2-tv/2)}V{n(y2+tv/2)}L{x1} {n(y1+tv/2)}Z"
    return s,sl
@functools.lru_cache(None)
def font(wdth,wght):
    f=TTFont(F); return instantiateVariableFont(f,{"wdth":wdth,"wght":wght})
@functools.lru_cache(None)
def word(text="Closeout",wdth=92,wght=720,track=-26,cap=72.0):
    """Outlined text. cap height scaled to `cap`; returns (path, width) with baseline y=0."""
    f=font(wdth,wght);gs=f.getGlyphSet();cm=f.getBestCmap();k=cap/f["OS/2"].sCapHeight
    x=0;d=""
    b0=BoundsPen(gs);gs[cm[ord(text[0])]].draw(b0);x=-b0.bounds[0]
    for ch in text:
        g=cm[ord(ch)];p=SVGPathPen(gs,ntos=n);gs[g].draw(TransformPen(p,(k,0,0,-k,x*k,0)));d+=p.getCommands();x+=f["hmtx"][g][0]+track
    bl=BoundsPen(gs);gs[cm[ord(text[-1])]].draw(bl)
    w=(x-track-(f["hmtx"][cm[ord(text[-1])]][0]-bl.bounds[2]))*k
    return d,w
def msvg(size,ink,acc,small=False,style="display:block;flex:none",label=None):
    s,sl=mark(small);a=f'role="img" aria-label="{label}"' if label else 'aria-hidden="true"'
    return f'<svg {a} width="{n(size)}" height="{n(size)}" viewBox="0 0 96 96" style="{style}"><path fill="{ink}" d="{s}"/><path fill="{acc}" d="{sl}"/></svg>'
def wsvg(cap,ink,style="display:block;flex:none",label=None):
    d,w=word();k=cap/72;a=f'role="img" aria-label="{label}"' if label else 'aria-hidden="true"'
    return f'<svg {a} width="{n(w*k)}" height="{n(75*k)}" viewBox="0 -73.5 {n(w)} 75" style="{style}"><path fill="{ink}" d="{d}"/></svg>'
def lockup(h,ink,acc,stack=False):
    """mark height h."""
    s,sl=mark();d,w=word()
    if stack:
        k=h/96; return f'<svg role="img" aria-label="Closeout" width="{n(w*k*.62)}" height="{n(h+h*.24+46.5*k)}" viewBox="0 0 {n(w*.62)} {n(96+23+46.5)}" style="display:block;flex:none"><g transform="translate(-1 0)"><path fill="{ink}" d="{s}"/><path fill="{acc}" d="{sl}"/></g><path fill="{ink}" transform="translate(0 164.5) scale(.62)" d="{d}"/></svg>'
    c=60/72; W=96+22+w*c; k=h/96
    return f'<svg role="img" aria-label="Closeout" width="{n(W*k)}" height="{n(h)}" viewBox="0 0 {n(W)} 96" style="display:block;flex:none"><path fill="{ink}" d="{s}"/><path fill="{acc}" d="{sl}"/><path fill="{ink}" transform="translate(116 78) scale({n(c)})" d="{d}"/></svg>'
if __name__=="__main__":
    h='<body style="margin:0;padding:40px;background:#DBE7D3;display:flex;flex-wrap:wrap;gap:50px;align-items:center">'
    I,A="#14241B","#2438C9"
    h+=msvg(300,I,A)+lockup(110,I,A)+lockup(130,I,A,True)+msvg(48,I,A)+msvg(24,I,A,True)+msvg(16,I,A,True)+lockup(28,I,A)
    for w_,g in [(80,700),(100,700),(112,640)]:
        d,w=word("closeout",w_,g,-24);h+=f'<svg width="{w}" height="95" viewBox="0 -75 {w} 95"><path d="{d}"/></svg>'
    h+='<div style="background:#0F1A15;padding:40px">'+lockup(80,"#E6F0DF","#93A5FF")+'</div>'
    open("/tmp/m.html","w").write(h)
