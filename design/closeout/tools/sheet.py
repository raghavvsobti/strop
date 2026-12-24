"""contact sheet: sheet.py out.png scale file..."""
import sys,json,re
from playwright.sync_api import sync_playwright
out,cols=sys.argv[1],int(sys.argv[2]);fs=sys.argv[3:]
P="/home/claude/closeout/project/";B=json.load(open(P+"canvas.json"))["boards"]
face="@font-face{font-family:Archivo;src:url(file:///home/claude/closeout/fonts/package/files/archivo-latin-standard-normal.woff2);font-weight:100 900;font-stretch:62% 125%}"
X="/home/claude/closeout/fonts/x/"
import glob
for fam,pat,ex in [("Bodoni Moda","bodoni-moda/package/files/bodoni-moda-latin-wght-normal.woff2","font-weight:400 900"),("Figtree","figtree/package/files/figtree-latin-wght-normal.woff2","font-weight:300 900"),("Big Shoulders","big-shoulders/package/files/big-shoulders-latin-wght-normal.woff2","font-weight:100 900"),("Familjen Grotesk","familjen-grotesk/package/files/familjen-grotesk-latin-wght-normal.woff2","font-weight:400 700"),("Spline Sans Mono","spline-sans-mono/package/files/spline-sans-mono-latin-wght-normal.woff2","font-weight:300 700")]+[("IBM Plex Sans Arabic",f"ibm-plex-sans-arabic/package/files/ibm-plex-sans-arabic-arabic-{w}-normal.woff2",f"font-weight:{w}") for w in (400,600,700)]:
    g_=glob.glob(X+"*"+pat)
    if not g_: print("no font",fam)
    else: face+="@font-face{font-family:'%s';src:url(file://%s);%s}"%(fam,g_[0],ex)
from PIL import Image
ims=[]
with sync_playwright() as p:
    b=p.chromium.launch();g=b.new_page()
    for f in fs:
        s=open(P+f+".dc.html").read();bd=B[f+".dc.html"]
        css=re.search(r"<style>(.*?)</style>",s,re.S)[1];body=re.search(r"</helmet>(.*)</x-dc>",s,re.S)[1]
        open("/tmp/_s.html","w").write(f"<!doctype html><meta charset=utf-8><style>{face}{css}</style>{body}")
        g.set_viewport_size({"width":bd["w"],"height":bd["h"]});g.goto("file:///tmp/_s.html");g.evaluate("document.fonts.ready")
        r=g.evaluate("""()=>{const o=[];const R=document.body.firstElementChild;const rb=R.getBoundingClientRect();
        if(R.scrollHeight>innerHeight+1)o.push('root tall '+R.scrollHeight);
        for(const m of document.querySelectorAll('main')){if(m.scrollHeight>m.clientHeight+1)o.push('main over '+(m.scrollHeight-m.clientHeight))}
        for(const e of document.querySelectorAll('body *')){if(e.closest('svg')||e.closest('[data-bleed]'))continue;const b=e.getBoundingClientRect();if(b.width&&(b.right>innerWidth+1))o.push('right '+e.tagName+' '+e.textContent.slice(0,20));
        if(e.children.length==0&&e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!='inline'&&e.tagName!='INPUT')o.push('clip '+e.textContent.slice(0,25));
        if(e.tagName=='INPUT'&&e.scrollWidth>e.clientWidth+1)o.push('input '+e.value)}
        return [...new Set(o)].slice(0,8)}""")
        if r: print(f,r)
        g.screenshot(path="/tmp/_s.png");ims.append(Image.open("/tmp/_s.png").convert("RGB"))
W=max(i.width for i in ims);H=max(i.height for i in ims);R=(len(ims)+cols-1)//cols
S=Image.new("RGB",(cols*(W+24),R*(H+24)),"#777")
for i,m in enumerate(ims): S.paste(m,((i%cols)*(W+24)+12,(i//cols)*(H+24)+12))
S.save(out)
