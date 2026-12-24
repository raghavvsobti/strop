from env import API, DB, OUT, WEB, ZONE
import sys, json, urllib.request
from playwright.sync_api import sync_playwright
def post(p,b,tok=None,method="POST"):
    r=urllib.request.Request(API+p,json.dumps(b).encode() if b is not None else None,{"content-type":"application/json",**({"authorization":"Bearer "+tok} if tok else {})},method=method)
    return json.load(urllib.request.urlopen(r))
def login(phone):
    s=post("/v1/auth/otp/start",{"phone":phone}); code=s.get("devCode") or s.get("code")
    return post("/v1/auth/otp/verify",{"phone":phone,"code":code})
def ctx(b,phone,w,h):
    s=login(phone); c=b.new_context(viewport={"width":w,"height":h},accept_downloads=True)
    c.add_init_script(f"if(!localStorage.getItem('strop.access')){{localStorage.setItem('strop.access',{json.dumps(s['accessToken'])});localStorage.setItem('strop.refresh',{json.dumps(s['refreshToken'])})}}")
    p=c.new_page(); p.errs=[]
    p.on("console",lambda m: p.errs.append(m.text[:300]) if m.type=="error" else None); p.on("pageerror",lambda e:p.errs.append("PAGE "+str(e)[:300]))
    p.on("response",lambda r: p.errs.append(f"{r.status} {r.request.method} {r.url}") if r.status>=400 else None)
    return p,s["accessToken"]
OWNER="+15550100001"
