from env import API, DB, OUT, WEB, ZONE
from console_base import *
import datetime, uuid
from zoneinfo import ZoneInfo
S="/v1/salons/halden"
def get(p,t): return post(p,None,t,"GET")
ok=0
def check(n,c,extra=""):
    global ok; ok+=bool(c); print("ok  " if c else "FAIL",n,extra)
today=datetime.datetime.now(ZoneInfo(ZONE)).date().isoformat()
with sync_playwright() as pw:
    b=pw.chromium.launch(); p,t=ctx(b,OWNER,1440,900)
    tid=lambda x:p.get_by_test_id(x)
    def go(s): p.goto(f"{WEB}/s/halden/admin{s}"); p.wait_for_timeout(1800)
    staff=get(S+"/staff",t)["staff"]; svc=get(S+"/services",t)["services"]; cut=svc[0]["id"]
    for s in staff[:2]:
        try: a=post(S+"/walk-ins",{"staffId":s["id"],"serviceIds":[cut],"name":"Jay "+s["name"]},t); print("walk-in",a["status"],a["start"])
        except urllib.error.HTTPError as e: print("walk-in",e.code,e.read()[:200])
    ct=login("+15550100021")["accessToken"]
    av=get(f"{S}/availability?date={today}&serviceIds={cut}&staff={staff[2]['id']}",ct)["options"]
    if av and av[0]["slots"]:
        h=post(S+"/appointments",{"serviceIds":[cut],"staff":staff[2]["id"],"start":av[0]["slots"][3],"idempotencyKey":str(uuid.uuid4())},ct); post(f"{S}/appointments/{h['id']}/confirm",{},ct)
    go(""); p.screenshot(path=OUT+"x-day.png")
    vis=p.locator('[data-testid^=day-visit-]'); check("visits on the grid",vis.count()>0,vis.count())
    # visit sheet + check in
    p.locator('[data-testid^=day-visit-]',has_text="Sam").first.click(); p.wait_for_timeout(500); p.screenshot(path=OUT+"x-visit.png")
    tid("visit-check-in").click(); p.wait_for_timeout(1000); check("check in",tid("visit-start").count()==1); tid("visit-start").click(); p.wait_for_timeout(900); check("take payment",tid("visit-pay").count()==1)
    p.keyboard.press("Escape"); p.wait_for_timeout(400); check("escape closes",tid("visit-open").count()==0)
    tid("seg-week").click(); p.wait_for_timeout(1500); check("week",tid("week-"+today).count()==1); p.screenshot(path=OUT+"x-week.png")
    # close blocked, then settle, then close with Enter
    go("/close"); check("close blocked while open",tid("close-sign").is_disabled()); p.screenshot(path=OUT+"x-close.png")
    for a in get(f"{S}/calendar?date={today}",t)["appointments"]:
        if a["status"] in("cancelled","expired","declined","held") or a["payment"]: continue
        for act in ("check-in","start","complete"):
            try: post(f"{S}/appointments/{a['id']}/{act}",{},t)
            except urllib.error.HTTPError: pass
        r=post(f"{S}/appointments/{a['id']}/checkout",{"tipMinor":500,"tenders":[{"method":"cash","amountMinor":a["totalMinor"]+500}]},t)
    d=get(f"{S}/day?date={today}",t); print(d["expectedCashMinor"],len(d["unresolved"]))
    go("/close"); exp=d["expectedCashMinor"]//100
    tid("close-bill-1").fill(str(exp-2)); p.wait_for_timeout(200); check("difference",p.get_by_text("$2 short").count()>0); check("note needed",tid("close-sign").is_disabled())
    tid("close-note").fill("Gave $2 too much change"); p.wait_for_timeout(200); p.screenshot(path=OUT+"x-close2.png"); tid("close-note").press("Enter"); p.wait_for_timeout(2500)
    check("closed",tid("close-done").count()==1,p.url); p.screenshot(path=OUT+"x-closed.png")
    go("/close?date="+today); check("signed sheet",p.get_by_text("Gave $2 too much change").count()==1); tid("close-reopen").click(); p.wait_for_timeout(400); tid("close-reason").fill("Missed a sale"); tid("close-reason").press("Enter"); p.wait_for_timeout(1500); check("reopened",tid("close-sign").count()==1)
    # csv
    go("/income")
    with p.expect_download() as dl: tid("income-download").click()
    f=open(dl.value.path()).read(); check("csv",f.count("\n")>50,dl.value.suggested_filename+" "+f.split("\n")[0]); print(f.split("\n")[1])
    tid("seg-year").click(); p.wait_for_timeout(2500); p.screenshot(path=OUT+"x-year.png"); check("year",p.get_by_text("2026 so far").count()==1)
    tid("seg-dates").click(); p.wait_for_timeout(600); tid("income-from").fill("2026-12-01"); tid("income-to").fill("2026-12-05"); tid("income-to").press("Enter"); p.wait_for_timeout(1500); check("dates",p.get_by_text("1 Dec 2026 to 5 Dec 2026").count()==1,tid("income-total").inner_text())
    # outreach
    go("/grow"); tid("grow-write").click(); p.wait_for_timeout(500); p.screenshot(path=OUT+"x-out.png"); p.keyboard.press("Escape")
    tid("pack-add").click(); p.wait_for_timeout(500); tid("pack-name").fill("Three beards"); tid("pack-service-2").click(); tid("pack-visits").fill("3"); tid("pack-price").fill("60"); p.wait_for_timeout(200); p.screenshot(path=OUT+"x-pack.png"); tid("pack-price").press("Enter"); p.wait_for_timeout(1200); check("pack",p.get_by_text("Three beards").count()==1)
    # team
    go("/team"); tid("team-invite").click(); p.wait_for_timeout(400); tid("barber-name").fill("Nour"); tid("barber-phone").fill("+1 555 010 0033"); tid("barber-share").fill("50"); p.screenshot(path=OUT+"x-barber.png"); tid("barber-share").press("Enter"); p.wait_for_timeout(1500); check("barber",tid("team-member-nour").count()==1)
    tid("team-member-nour").click(); p.wait_for_timeout(300); tid("barber-to").fill("17:00"); tid("barber-to").press("Enter"); p.wait_for_timeout(1200); check("hours",p.get_by_text("10:00 am to 5:00 pm").count()==1)
    tid("team-card-rafael").click(); p.wait_for_timeout(1500); tid("agreed-text").fill("Lunch moves to 1:00"); tid("agreed-text").press("Enter"); p.wait_for_timeout(1200); c=p.locator('[data-testid^="agreed-"]',has_text="Lunch moves"); c.click(); p.wait_for_timeout(1000); check("agreed",c.get_attribute("aria-checked")=="true")
    # pay
    go("/pay"); tid("pay-who-rafael").click(); tid("pay-deal-rent").click(); tid("pay-rent").fill("250"); p.wait_for_timeout(200); p.screenshot(path=OUT+"x-pay.png"); tid("pay-rent").press("Enter"); p.wait_for_timeout(1200); check("rent",p.get_by_text("Chair rent, $250 a week").count()==1)
    tid("pay-who-kenji").click(); tid("pay-deal-wage").click(); tid("pay-day").fill("120"); tid("pay-target").fill("400"); tid("pay-above").fill("30"); tid("pay-save").click(); p.wait_for_timeout(1200); check("no second deal in a day with paid visits",p.get_by_text("already has paid visits today").count()>0); p.screenshot(path=OUT+"x-pay2.png",full_page=True)
    s=p.locator('[data-testid^=pay-settle-]').first
    if s.count(): n=s.get_attribute("data-testid"); s.click(); tid(n+"-yes").click(); p.wait_for_timeout(1200); check("settle",tid(n).count()==0)
    # services
    go("/services"); tid("price-tomas-cut").click(); p.wait_for_timeout(300); tid("price-own").fill("40"); tid("price-own").press("Enter"); p.wait_for_timeout(1500); check("own price",tid("price-tomas-cut").inner_text()=="$40")
    tid("price-idris-kids-cut").click(); p.wait_for_timeout(300); tid("price-offered").click(); tid("price-save").click(); p.wait_for_timeout(1500); check("not offered",tid("price-idris-kids-cut").inner_text()=="-")
    tid("service-add").click(); p.wait_for_timeout(300); tid("service-name").fill("Line up"); tid("service-price").fill("15.50"); tid("service-minutes").fill("15"); tid("service-minutes").press("Enter"); p.wait_for_timeout(1500); check("service",p.get_by_text("$15.50").count()>0)
    # stock
    go("/stock"); tid("stock-add").click(); p.wait_for_timeout(300); tid("product-name").fill("Blades"); tid("product-barcode").fill("12345"); tid("product-price").fill("9"); tid("product-stock").fill("1"); tid("product-reorder").fill("2"); tid("product-reorder").press("Enter"); p.wait_for_timeout(1200); check("product",tid("stock-blades").count()==1)
    tid("stock-delivery").click(); p.wait_for_timeout(300)
    for _ in range(3): tid("delivery-find").fill("12345"); tid("delivery-find").press("Enter")
    p.wait_for_timeout(300); p.screenshot(path=OUT+"x-delivery.png"); tid("delivery-save").click(); p.wait_for_timeout(1500); check("scan delivery",[x["stock"] for x in get(S+"/products",t)["products"] if x["name"]=="Blades"]==[4])
    tid("stock-count-blades").click(); p.wait_for_timeout(300); tid("stock-number").fill("3"); tid("stock-number").press("Enter"); p.wait_for_timeout(1000); check("count",[x["stock"] for x in get(S+"/products",t)["products"] if x["name"]=="Blades"]==[3])
    # customers
    go("/customers"); tid("customers-import").click(); p.wait_for_timeout(300); tid("import-text").fill('First name;Last name;Phone\nAda;"Stone; Jr";+1 555 010 0077\nBo;Lee;12\nSam;Reyes;+15550100021'); p.wait_for_timeout(300); p.screenshot(path=OUT+"x-import.png"); tid("import-go").click(); p.wait_for_timeout(1500); check("import",p.get_by_text("1 customer added").count()==1); p.screenshot(path=OUT+"x-import2.png"); p.keyboard.press("Escape")
    tid("customers-search").fill("ada"); p.wait_for_timeout(1200); check("search",p.get_by_text("Ada Stone; Jr").count()==1); tid("customers-search").press("Enter"); p.wait_for_timeout(1200); tid("card-skin").fill("Dry skin"); tid("card-skin").press("Enter"); p.wait_for_timeout(900); check("card",tid("card-save").is_disabled()); p.keyboard.press("Escape")
    # reviews
    go("/reviews"); tid("review-reply").fill("Thank you, Sam."); tid("review-send").click(); p.wait_for_timeout(1500); check("reply",p.get_by_text("Answered").count()>=1); tid("review-hide").click(); tid("review-reason").fill("Not about us"); tid("review-reason").press("Enter"); p.wait_for_timeout(1500); check("hide",p.get_by_text("Hidden from your page").count()==1); tid("review-show").click(); p.wait_for_timeout(1200); check("show",p.get_by_text("Hidden from your page").count()==0)
    # rules
    go("/rules"); tid("rule-share").fill("25"); tid("rule-cutoff-salon").fill("3"); p.get_by_text("Yes",exact=True).click(); p.wait_for_timeout(200); check("three changes",tid("rules-save").inner_text()=="Save 3 changes"); check("example",p.get_by_text("the salon $15").count()==1); tid("rule-share").press("Enter"); p.wait_for_timeout(2000); check("rules saved",p.get_by_text("Saved.").count()==1)
    tid("rules-who-idris").click(); p.wait_for_timeout(400); p.get_by_test_id("seg-percent").click(); tid("own-share").fill("10"); tid("rules-save").click(); p.wait_for_timeout(1500); p.screenshot(path=OUT+"x-rules.png"); pol=get(S+"/policies",t); check("own rule",pol["staff"][0]["overrides"].get("home.salonShare")=={"kind":"percent","bps":1000}); tid("seg-house").click(); tid("rules-save").click(); p.wait_for_timeout(1500); check("own rule cleared","home.salonShare" not in get(S+"/policies",t)["staff"][0]["overrides"])
    # access
    for nm,ph,r in(("Nour Aziz","+15550100041","admin"),("Jo Bell","+15550100042","desk")):
        go("/access"); tid("access-invite").click(); p.wait_for_timeout(300); tid("access-name").fill(nm); tid("access-phone").fill(ph); p.get_by_test_id("seg-"+r).click(); tid("access-phone").press("Enter"); p.wait_for_timeout(1200)
    check("access grid",tid("access-jo-bell-closing").get_attribute("aria-checked")=="true"); tid("access-jo-bell-outreach").click(); p.wait_for_timeout(1200); check("grant",tid("access-jo-bell-outreach").get_attribute("aria-checked")=="true"); p.screenshot(path=OUT+"x-access.png")
    # settings
    go("/settings"); tid("settings-float").fill("150"); tid("settings-tax-label").fill("Sales tax"); tid("settings-tax-rate").fill("8.25"); tid("settings-tax-rate").press("Enter"); p.wait_for_timeout(1500); s=get(S+"/setup",t); check("setup",s["cashFloatMinor"]==15000 and s["tax"]["bps"]==825); tid("hours-6-0-to").fill("9:00"); p.wait_for_timeout(100); check("bad hours",tid("hours-save").is_disabled()); tid("hours-6-0-to").fill("17:00"); tid("hours-save").click(); p.wait_for_timeout(1500); check("hours",[h["closes"] for h in get(S+"/setup",t)["hours"] if h["weekday"]==6]==["17:00"])
    tid("closure-from").fill("2027-01-01"); tid("closure-reason").fill("New Year"); tid("closure-reason").press("Enter"); p.wait_for_timeout(1500); check("closure",p.get_by_text("Fri 1 Jan 2027").count()==1)
    # look
    go("/look"); tid("look-accent").fill("#F0F0A0"); p.wait_for_timeout(200); check("weak accent refused",tid("look-publish").is_disabled() and p.get_by_text("Too hard to read").count()==1); p.screenshot(path=OUT+"x-look1.png")
    tid("look-accent").fill("a01040")
    for l in("chairs","board","poster","menu"): tid("look-layout-"+l).click(); p.wait_for_timeout(200); tid("look-preview").screenshot(path=f"{OUT}l-{l}.png")
    tid("look-theme-rosewater").click(); p.wait_for_timeout(200); p.screenshot(path=OUT+"x-look2.png"); check("not live yet","rosewater"!=get(S,t)["theme"].get("base")); tid("look-publish").click(); p.wait_for_timeout(1500); check("published",get(S,t)["theme"]=={"base":"rosewater","accent":"#A01040","layout":"menu"},get(S,t)["theme"]); p.screenshot(path=OUT+"x-look3.png")
    print("console:",[e for e in p.errs])
    post(S+"/theme",{"base":"ledger"},t,"PUT")
    # focus
    go("/stock"); p.keyboard.press("Tab"); seq=[]
    for _ in range(18):
        seq.append(p.evaluate("[document.activeElement.dataset.testid||document.activeElement.innerText,getComputedStyle(document.activeElement).outlineStyle].join(':')")); p.keyboard.press("Tab")
    print(seq)
    # roles
    for ph,n in(("+15550100042","desk"),("+15550100041","admin"),("+15550100011","barber"),("+15550100021","customer")):
        q,_=ctx(b,ph,1440,900); q.goto(WEB+"/s/halden/admin"); q.wait_for_timeout(2000); print(n,[x.get_attribute("data-testid")[12:] for x in q.locator('[data-testid^=console-nav-]').all()],q.errs[:3]); q.screenshot(path=f"{OUT}r-{n}.png")
        if n in("desk","admin"):
            for s in ("grow","close","services","team","income","customers","stock","reviews","settings"):
                q.errs.clear(); q.goto(WEB+"/s/halden/admin/"+s); q.wait_for_timeout(1500); print("  ",s,"blocked" if q.get_by_text("Not switched on").count() else "open",q.errs[:3])
    n=b.new_page(); n.goto(WEB+"/s/halden/admin/pay"); n.wait_for_timeout(2000); print("signed out ->",n.url)
