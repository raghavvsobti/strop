import os,sys,json,datetime,subprocess
from kit import *
import importlib
OUT="/home/claude/closeout/project"
PAGES=[]
def go(mods):
    allS={}
    for m in mods:
        for pid,pname,rows in importlib.import_module(m).PAGES: PAGES.append((pid,pname,rows))
    boards={};order=[];notes={};pg=[]
    for pid,pname,rows in PAGES:
        pg.append({"id":pid,"name":pname});y=0
        for ri,(title,S) in enumerate(rows):
            x=0;H=0;W=0
            for f,(t,w,h,page,src) in S.items():
                fn=f+".dc.html";assert fn not in boards,fn
                open(f"{OUT}/{fn}","w").write(src)
                boards[fn]={"x":x,"y":y,"w":w,"h":h,"title":t,"page":pid}
                if page: boards[fn]["expand"]="fill"
                if fn[:-8] in ("Time","CloseCash","PayTip","Rate","ConsoleLook"): boards[fn]["is_interactive"]=True
                order.append(fn);x+=w+80;H=max(H,h);W=x-80
            if title: notes[f"t-{pid}-{ri}"]={"x":0,"y":y-250,"text":title,"kind":"title1","maxW":max(W,1200),"page":pid}
            y+=H+(420 if ri+1<len(rows) and rows[ri+1][0] else 160)
    cj={"v":3,"createdOnFiles":{"v":1,"at":datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")},"title":"Closeout brand and full app","launch":{"view":"canvas","page":"revisions" if any(p["id"]=="revisions" for p in pg) else PAGES[0][0]},"pages":pg,"boards":boards,"order":order,"notes":notes,"designSystems":[]}
    json.dump(cj,open(f"{OUT}/canvas.json","w"),indent=1)
    import re
    miss=set()
    for fn in boards:
        for h in re.findall(r'href="([^"#:]+\.dc\.html)"',open(f"{OUT}/{fn}").read()):
            if h not in boards: miss.add((fn,h))
    print(len(boards),"boards; broken links:",miss)
