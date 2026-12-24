from env import API, DB, OUT, WEB, ZONE
import json,sys
from playwright.sync_api import sync_playwright
T=json.load(open(OUT+"tok.json")); W=WEB
def ctx(b,who,w=390,h=844,**k):
    c=b.new_context(viewport={"width":w,"height":h},**k)
    if who: c.add_init_script(f"if(!localStorage.getItem('strop.access')){{localStorage.setItem('strop.access',{json.dumps(T[who]['accessToken'])});localStorage.setItem('strop.refresh',{json.dumps(T[who]['refreshToken'])})}}")
    p=c.new_page(); p.errs=[]
    p.on("console",lambda m:p.errs.append(m.text[:300]) if m.type=="error" else None); p.on("pageerror",lambda e:p.errs.append("PAGE "+str(e)[:300]))
    p.on("response",lambda r:p.errs.append(f"{r.status} {r.request.method} {r.url}") if r.status>=400 else None)
    return p
def shot(p,name,path=None,wait=1800):
    if path: p.goto(W+path); 
    p.wait_for_timeout(wait); p.screenshot(path=f"{OUT}s_{name}.png")
    o=p.evaluate("()=>[...document.querySelectorAll('body *')].filter(e=>{const b=e.getBoundingClientRect();return b.width&&b.right>innerWidth+1&&!e.closest('svg')}).slice(0,3).map(e=>e.textContent.slice(0,40))")
    if o: print(name,"OVERFLOW",o)
    if p.errs: print(name,p.errs[:6]); p.errs.clear()
def sheet(names,out,cols=5):
    from PIL import Image
    im=[Image.open(f"{OUT}s_{n}.png").convert("RGB") for n in names]
    w=max(i.width for i in im)+10;h=max(i.height for i in im)+10;r=-(-len(im)//cols)
    s=Image.new("RGB",(w*cols,h*r),"#777")
    for i,m in enumerate(im): s.paste(m,(i%cols*w,i//cols*h))
    s.save(out)
