"""Works the whole shop floor through the web copy. Needs: tools/dev/stack.sh ui_shop 4230, then setup.py, then this."""
from env import API, DB, OUT, WEB, ZONE
import re, sys
from shop_base import *
from shop_setup import call
S="/s/halden/shop"; A="/salons/halden"; TD='[data-testid="%s"]'
o=T["owner"]["accessToken"]; fails=[]; names=[]
def ok(name,c,x=""):
    print("PASS" if c else "FAIL",name,x if not c else ""); c or fails.append(name)
def run(b):
    p=ctx(b,"owner"); p.set_default_timeout(8000)
    tap=lambda t,**k:(p.locator(TD%t).last.click(**k),p.wait_for_timeout(900))
    put=lambda t,v:p.locator(TD%t).last.fill(v)
    has=lambda s:p.get_by_text(s).last.is_visible() if p.get_by_text(s).count() else False
    dis=lambda t:p.locator(TD%t).last.get_attribute("aria-disabled")=="true"
    def s(n,path=None,w=1500): shot(p,n,path,w); names.append(n)
    s("today",S)
    # walk-in now
    tap("shop-walk-in"); tap("walk-in-save"); ok("walk-in asks for a name",has("Add a name")); put("walk-in-name","Nico Bell"); s("walkin")
    tap("walk-in-save"); p.wait_for_timeout(1500)
    cal=lambda:[a for a in call("GET",A+"/calendar?date="+day,t=o)["appointments"]]
    day=call("GET",A+"/today",t=o)["date"]
    ok("walk-in seated",any(a["customer"]["name"]=="Nico Bell" and a["status"]=="checked_in" for a in cal()))
    # walk-in for a busy chair goes in line
    p.goto(W+S+"/walk-in"); p.wait_for_timeout(2000); put("walk-in-name","Ola Berg")
    kenji=[x["id"] for x in call("GET",A+"/staff")["staff"] if x["name"]=="Kenji"][0]
    tap("walk-in-chair-"+kenji); s("walkin_line",None,300); tap("walk-in-save"); p.wait_for_timeout(1500)
    line=lambda:call("GET",A+"/line/shop",t=o)
    ok("later chair puts him in line",any(x["name"]=="Ola Berg" and (x["staff"] or {}).get("name")=="Kenji" for x in line()["people"])); s("line")
    # line: shut, open, seat, remove
    tap("line-open"); p.wait_for_timeout(600); ok("line shut",line()["open"] is False); tap("line-open"); p.wait_for_timeout(600); ok("line open",line()["open"] is True)
    tap("line-seat-next"); s("line_sheet",None,900); tap("line-seat"); p.wait_for_timeout(1200); ok("seated from line",all(x["name"]!="Jay Moss" for x in line()["people"]),line())
    ola=[x["id"] for x in line()["people"] if x["name"]=="Ola Berg"][0]
    tap("line-"+ola); tap("line-remove"); tap("line-remove-yes"); p.wait_for_timeout(900); ok("removed from line",all(x["id"]!=ola for x in line()["people"]))
    # chair, gaps, month
    s("chair",S+"/chair/all"); tap("chair-next"); ok("tomorrow",has("Tomorrow")); s("gaps",S+"/gaps",2500)
    s("month",S+"/month")
    with p.expect_download() as d: p.locator(TD%"month-export").click()
    ok("csv",open(d.value.path()).read().count("\n")>50); tap("month-prev"); ok("november",has("November"))
    # team
    p.goto(W+S+"/team"); p.wait_for_timeout(1800); p.locator('[data-testid^="time-off-approve-"]').first.click(); p.wait_for_timeout(1200)
    ok("time off approved",call("GET",A+"/time-off",t=o)["items"][0]["status"]=="approved"); s("team",None,300)
    # review
    p.goto(W+S); p.wait_for_timeout(1800); p.locator(TD%"need-review").click(); p.wait_for_timeout(1500); put("review-text","Sorry. We ran late and fixed it."); s("review",None,300)
    tap("review-refund"); p.wait_for_timeout(1500); tap("seg-part"); put("refund-amount","999"); p.wait_for_timeout(200); ok("too much refused",dis("refund-send")); put("refund-amount","20"); tap("refund-salon"); tap("seg-cash"); put("refund-reason","Waited 40 minutes"); s("refund",None,300)
    tap("refund-send"); p.wait_for_timeout(1200); ok("refunded",has("$20 given back")); s("refund_done",None,100); tap("refund-done"); put("review-text","Sorry. We ran late and fixed it."); tap("review-send"); p.wait_for_timeout(1200)
    low=call("GET",A+"/reviews?filter=low",t=o)["reviews"]; ok("reply saved",any(r["reply"] and r["reply"].startswith("Sorry") for r in low))
    # sell
    p.goto(W+S+"/sell"); p.wait_for_timeout(1800); p.locator('[data-testid^="sell-"][data-testid$="-plus"]').first.click(); p.wait_for_timeout(300); tap("seg-cash"); s("sell",None,300); tap("sell-take"); p.wait_for_timeout(1200); ok("product sold",has("Sold"))
    tap("sell-more"); tap("seg-packs"); p.wait_for_timeout(1200); put("sell-who","Sam"); p.wait_for_timeout(1500); p.locator('[data-testid^="sell-who-"]').first.click(); p.wait_for_timeout(300); s("pack",None,200); tap("sell-pack-take"); p.wait_for_timeout(1200); ok("pack sold",has("Sam Reyes has 5 visits"))
    tap("sell-more"); tap("seg-gift"); put("gift-amount","50"); put("gift-name","Ada"); s("gift",None,200); tap("sell-gift-take"); p.wait_for_timeout(1200); code=p.locator(TD%"sell-gift-code").inner_text() if p.locator(TD%"sell-gift-code").count() else ""; ok("gift card",len(code)>=4); s("gift_done",None,100)
    # close: every visit
    s("close1",S+"/close",2500)
    for _ in range(12):
        fin=p.locator('[data-testid^="close-pay-"]'); no=p.locator('[data-testid^="close-no-show-"]:not([data-testid*="fee"])')
        if no.count(): no.first.click(); p.wait_for_timeout(1500)
        else: break
    vis=call("GET",A+"/day?date="+day,t=o)
    ok("only visits in the chair are left",all(u["status"]=="in_chair" for u in vis["unresolved"]),vis["unresolved"]); s("close1b",None,200)
    for u in vis["unresolved"]:
        call("POST",A+f"/appointments/{u['id']}/checkout",{"tipMinor":0,"tenders":[{"method":"cash","amountMinor":u["totalMinor"]}]},o)
    p.goto(W+S+"/close"); p.wait_for_timeout(2500); s("close1c",None,100); tap("close-next-cash")
    d=call("GET",A+"/day?date="+day,t=o); short=d["expectedCashMinor"]-200
    left=short
    for k,v in [("n100",10000),("n50",5000),("n20",2000),("n10",1000),("n5",500),("n1",100)]:
        n,left=divmod(left,v)
        if n: put("drawer-"+k,str(n))
    p.wait_for_timeout(300); ok("two short",has("$2 short"),left); ok("needs a note",dis("close-next-pay")); s("close2",None,100)
    p.reload(); p.wait_for_timeout(2500); tap("close-next-cash"); ok("count survives a reload",has("$2 short"))
    put("close-note","Gave Theo $2 too much change"); tap("close-next-pay"); s("close3",None,500); tap("close-next-sign"); s("close4",None,700); tap("close-sign"); p.wait_for_timeout(2500)
    d=call("GET",A+"/day?date="+day,t=o); ok("closed",d["close"] and d["close"]["countedMinor"]==short and d["close"]["note"].startswith("Gave"),d["close"]); s("closed",None,300)
    tap("day-details"); s("closed_all",None,300); tap("day-reopen"); ok("reopen needs a reason",dis("reopen-yes")); put("reopen-reason","Kenji's last cut was cash"); s("reopen",None,300)
    s("today_closed",S)
    p.goto(W+S+"/day/"+day); p.wait_for_timeout(1500); tap("day-reopen"); put("reopen-reason","Kenji's last cut was cash"); tap("reopen-yes"); p.wait_for_timeout(1500)
    ok("reopened",call("GET",A+"/day?date="+day,t=o)["close"] is None); s("day_open",None,300)
    # what desk and admin may see
    q=ctx(b,"desk"); shot(q,"desk",S); names.append("desk"); t=q.locator("body").inner_text()
    ok("desk sees no money","Close the day" not in t and "Fill empty" not in t and "Reviews" not in t and "Money" not in t and "taken" not in t); shot(q,"desk_close",S+"/close"); ok("desk cannot close",q.get_by_text("Not switched on for you").count()>0); names.append("desk_close")
    q=ctx(b,"admin"); shot(q,"admin",S); names.append("admin"); ok("admin with closing",q.get_by_text("Close the day").count()>0); shot(q,"admin_refund",S+"/refund/"+vis["unresolved"][0]["id"] if vis["unresolved"] else S)
    q=ctx(b,"idris"); shot(q,"barber",S); ok("barber is sent to his chair",q.get_by_text("Go to your chair").count()>0)
    q=ctx(b,None); q.goto(W+S+"/close"); q.wait_for_timeout(2000); ok("signed out goes to sign-in","sign-in" in q.url and "close" in q.url,q.url)
    # 360 wide
    n=ctx(b,"owner",360,740)
    for a,u in [("today",S),("sell",S+"/sell"),("close",S+"/close"),("team",S+"/team"),("month",S+"/month"),("reviews",S+"/reviews"),("gaps",S+"/gaps"),("chair",S+"/chair/all"),("walkin",S+"/walk-in")]: shot(n,"n_"+a,u)
def door(b):
    k=ctx(b,"desk",1080,810); K="/s/halden/kiosk"; k.set_default_timeout(8000)
    tap=lambda t:(k.locator(TD%t).last.click(),k.wait_for_timeout(700))
    shot(k,"k_start",K,3000); tap("kiosk-booked")
    for d in "5550199999": k.locator(TD%("kiosk-key-"+d)).click()
    tap("kiosk-find"); k.wait_for_timeout(600); k.errs.clear(); ok("unknown number",k.locator(TD%"kiosk-error").count()==1); shot(k,"k_none",None,100)
    for _ in range(10): k.locator(TD%"kiosk-key-del").click()
    for d in K_PHONE: k.locator(TD%("kiosk-key-"+d)).click()
    tap("kiosk-find"); k.wait_for_timeout(900); ok("checked in",k.get_by_text("Welcome").count()>0); shot(k,"k_here",None,200); tap("kiosk-done")
    tap("kiosk-join"); k.locator(TD%"kiosk-name").fill("Mira Stone"); k.wait_for_timeout(700); shot(k,"k_join",None,300); tap("kiosk-join-save"); k.wait_for_timeout(1500); ok("joined",k.get_by_text("You are in the line").count()>0); shot(k,"k_placed",None,100)
    ok("no phone numbers on the tablet",not re.search(r"\+?1?5550\d{6}",k.locator("body").inner_text()))
    k.wait_for_timeout(22000); shot(k,"k_sleep",None,0); k.wait_for_timeout(11000); ok("clears itself",k.get_by_text("walking in?").count()>0)
    tap("kiosk-language"); shot(k,"k_ar",None,400); k.locator(TD%"kiosk-language").click()
    k.set_viewport_size({"width":810,"height":1080}); shot(k,"k_portrait",None,700); tap("kiosk-booked"); shot(k,"k_pad",None,300)
    w=ctx(b,None,1920,1080); shot(w,"w_wide","/s/halden/screen",2500); w.set_viewport_size({"width":1080,"height":1920}); shot(w,"w_tall",None,700); w.set_viewport_size({"width":390,"height":844}); shot(w,"w_phone",None,500)
    x=ctx(b,None,1080,810); shot(x,"k_out",K,2500); x.locator(TD%"kiosk-join").click(); x.wait_for_timeout(500); ok("tablet not signed in says so",x.get_by_text("Join on your phone").count()>0)
K_PHONE="5550100021"
with sync_playwright() as pw:
    b=pw.chromium.launch()
    if "floor" not in sys.argv: door(b)
    if "door" not in sys.argv: run(b); json.dump(names,open(OUT+"names.json","w"))
    b.close()
print("failed:",fails)
