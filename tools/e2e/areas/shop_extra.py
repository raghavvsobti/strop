"""Run after walk.py: texting people, refusals once the day is closed, phone on its side, another theme."""
from env import API, DB, OUT, WEB, ZONE
from shop_base import *
from shop_setup import call, sql
S="/s/halden/shop"; A="/salons/halden"; TD='[data-testid="%s"]'; o=T["owner"]["accessToken"]
def ok(n,c,x=""): print("PASS" if c else "FAIL",n,x if not c else "")
CTX="SELECT set_config('app.tenant_id',(SELECT id::text FROM tenant WHERE slug='halden'),false);"
sql(CTX+"UPDATE appointment SET status='no_show' WHERE status='completed' AND service_start>now()-interval '20 days' AND customer_id=(SELECT id FROM customer WHERE phone='+15550100021')")
with sync_playwright() as pw:
    b=pw.chromium.launch(); p=ctx(b,"owner",390,1300)
    shot(p,"x_gaps",S+"/gaps",3000); ok("one person to text",p.get_by_text("Text 1 person").count()>0); p.locator(TD%"gaps-edit").click(); p.locator(TD%"gaps-text").fill("Idris is free today. Come by."); p.locator(TD%"gaps-send").click(); p.wait_for_timeout(1500); ok("text sent",p.get_by_text("1 text sent").count()>0); shot(p,"x_sent",None,100)
    d=call("GET",A+"/today",t=o)["date"]; e=call("GET",A+"/day?date="+d,t=o)
    if not e["close"]: call("POST",A+"/day/close",{"date":d,"floatMinor":e["floatMinor"],"countedMinor":e["expectedCashMinor"]},o)
    paid=[a["id"] for a in call("GET",A+"/calendar?date="+d,t=o)["appointments"] if a["payment"]][0]
    p.goto(W+S+"/refund/"+paid); p.wait_for_timeout(1800); p.locator(TD%"refund-reason").fill("Test after close"); p.locator(TD%"refund-send").click(); p.wait_for_timeout(1000); print("refund after close says:",p.locator('[role="alert"]').all_inner_texts()); p.errs.clear(); shot(p,"x_refuse",None,100)
    shot(p,"x_day",S+"/day/"+d,2000); ok("no second close",p.get_by_text("is closed.").count()>0)
    l=ctx(b,"owner",844,390)
    for n,u in [("today",S),("walkin",S+"/walk-in"),("month",S+"/month")]: shot(l,"l_"+n,u)
    call("PUT",A+"/theme",{"base":"signal"},o)
    q=ctx(b,"owner"); shot(q,"t_today",S); shot(q,"t_day",S+"/day/"+d); shot(q,"t_line",S+"/line"); k=ctx(b,None,1080,810); shot(k,"t_kiosk","/s/halden/kiosk")
    call("PUT",A+"/theme",{"base":"receipt"},o); q=ctx(b,"owner"); shot(q,"t2_today",S)
    call("PUT",A+"/theme",{"base":"ledger"},o)
    z=ctx(b,"admin"); z.goto(W+S+"/day/"+d+"?just=1"); z.wait_for_timeout(2500); z.locator(TD%"day-sign-out").click(); z.wait_for_timeout(2500); ok("signed out for the night",z.url.endswith("/signed-out") and z.evaluate("localStorage.getItem('strop.access')") is None,z.url); b.close()
sheet(["x_gaps","x_sent","x_refuse","x_day"],OUT+"g1.png",4); sheet(["l_today","l_walkin","l_month","t_today","t_line","t_day","t2_today","t_kiosk"],OUT+"g2.png",4)
