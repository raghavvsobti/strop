from env import API, DB, OUT, WEB, ZONE
import re,sys,json
from playwright.sync_api import sync_playwright
W=WEB
errs=[];fails=[]
def ok(c,m):
    print(("ok   " if c else "FAIL ")+m,flush=True)
    if not c: fails.append(m)
with sync_playwright() as p:
    b=p.chromium.launch()
    def ctx(w=390,h=844,**k):
        c=b.new_context(viewport={"width":w,"height":h},locale=k.pop("locale","en-US"),timezone_id=k.pop("tz","America/New_York"),**k);c.set_default_timeout(12000)
        g=c.new_page();g.on("console",lambda m:errs.append((g.url,m.text[:300])) if m.type=="error" else None);g.on("pageerror",lambda e:errs.append((g.url,"PAGE "+str(e)[:300])));return c,g
    T=lambda g,i:g.locator(f'[data-testid="{i}"]:visible').last
    def shot(g,n): g.wait_for_timeout(500);g.screenshot(path=OUT+n+".png")
    def step(name,f):
        try: f()
        except Exception as e:
            ok(False,name+" :: "+str(e).split("\n")[0][:200])
            try: pages[-1].screenshot(path=OUT+"FAIL-"+re.sub(r"\W+","_",name)+".png")
            except Exception: pass
    pages=[]
    def code(g):
        return re.search(r"code is (\d{6})",g.get_by_text(re.compile("Development build")).last.inner_text())[1]
    def signin(g,phone,wait=True):
        T(g,"phone").fill(phone);T(g,"send-code").click();T(g,"code").wait_for();T(g,"code").fill(code(g))
    def at(g,rx,m): 
        try: g.wait_for_url(re.compile(rx),timeout=12000);ok(True,m)
        except Exception: ok(False,m+" url="+g.url)

    def customer():
        c,g=ctx();pages.append(g);g.goto(W);T(g,"welcome").wait_for();shot(g,"welcome")
        T(g,"welcome-book").click();T(g,"salon-code").fill("nosuch");T(g,"open-salon").click();g.get_by_text('No salon has the code').wait_for();shot(g,"find-wrong")
        T(g,"salon-code").fill("https://x.app/s/halden/book");T(g,"open-salon").click();at(g,r"/s/halden$","link opens the salon")
        g.goto(W);at(g,r"/s/halden$","/ goes to the last salon")
        g.goto(W+"/find");T(g,"recent-halden").wait_for();shot(g,"find")
        for bad in ["//evil.com","https://evil.com","/%5Cevil.com"]:
            pass
        g.goto(W+"/sign-in?next=%2Faccount%2Fdevices%3Fslug%3Dhalden");T(g,"phone").wait_for();shot(g,"phone")
        T(g,"phone").fill("+971501234567");T(g,"phone").blur();ok("+971" in T(g,"country").inner_text() and T(g,"phone").input_value()=="501234567","+ number splits into country")
        T(g,"phone").fill("+15550100777");T(g,"send-code").click();T(g,"code").wait_for();good=code(g);shot(g,"code")
        wrong="000000" if good!="000000" else "111111"
        T(g,"code").fill(wrong);g.get_by_text("does not match").wait_for();shot(g,"code-wrong")
        T(g,"code").press("End");T(g,"code").press_sequentially("1");ok(T(g,"code").input_value()=="1","typing after a wrong code starts again")
        # paste of whole text
        T(g,"code").fill("");T(g,"code").evaluate("(e,v)=>{const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}))}",f"Your Closeout code is {good}. It expires in 10 minutes.")
        T(g,"name").wait_for();ok(True,"pasting the whole text signs in; new person is asked for a name");shot(g,"name")
        T(g,"name").fill("Nora Test");T(g,"email").fill("bad");T(g,"name-save").click();g.get_by_text("not a whole email").wait_for();T(g,"email").fill("nora@example.com");T(g,"name-save").click()
        T(g,"texts-on").wait_for();shot(g,"texts");T(g,"texts-on").click();at(g,r"/account/devices\?slug=halden","next brings back to the page asked for");T(g,"device-0").wait_for();shot(g,"devices")
        g.goto(W+"/account?slug=halden");T(g,"account-name").wait_for();shot(g,"account")
        T(g,"account-row-details").click();T(g,"edit-name").fill("Nora Tester");shot(g,"edit");T(g,"edit-save").click();g.get_by_text("Nora Tester").last.wait_for();ok(True,"edit saves")
        T(g,"account-row-notify").click();T(g,"notify-news").click();g.wait_for_timeout(700);shot(g,"notify");g.reload();T(g,"notify-news").wait_for();ok(g.evaluate("async()=>(await (await fetch('"+API+"/v1/me',{headers:{authorization:'Bearer '+localStorage.getItem('strop.access')}})).json()).user.notify.news"),"news switch is kept")
        g.goto(W+"/account/language?slug=halden");T(g,"language-ar").click();g.wait_for_timeout(500);shot(g,"language-ar");g.goto(W+"/account?slug=halden");T(g,"account-name").wait_for();shot(g,"account-ar")
        g.goto(W+"/account/language?slug=halden");T(g,"language-en").click();g.wait_for_timeout(600)
        # expired session
        g.evaluate("localStorage.setItem('strop.access','x');localStorage.setItem('strop.refresh','xxxxxxxxxxxxxxxxxxxxxxxxxxx')")
        g.goto(W+"/account/edit?slug=halden");T(g,"still-you").wait_for();shot(g,"expired");T(g,"send-code").click();T(g,"code").wait_for();T(g,"code").fill(code(g));at(g,r"/account/edit\?slug=halden","expired session returns to where it was")
        g.goto(W+"/account/delete?slug=halden");T(g,"delete-name").fill("nora tester");shot(g,"delete");T(g,"delete-confirm").click();at(g,r"/signed-out","delete ends at signed out");T(g,"signed-out").wait_for();shot(g,"deleted")
        ok(g.evaluate("localStorage.getItem('strop.refresh')")is None and '"person":null' in (g.evaluate("localStorage.getItem('strop.device')") or ''),"nothing of the account left on the device")
        T(g,"sign-in-again").click();signin(g,"+15550100777");g.wait_for_url(re.compile(r"/(s/halden|find)?$"));g.goto(W+"/account");g.get_by_text("Nora Tester").last.wait_for();ok(True,"signing in again undoes the delete")
        T(g,"sign-out").click();T(g,"sign-out-cancel").wait_for();shot(g,"sign-out");T(g,"sign-out-confirm").click();T(g,"signed-out").wait_for();ok(True,"sign out");shot(g,"signed-out")
        T(g,"book-signed-out").click();g.wait_for_timeout(800);ok("sign-in" not in g.url,"book without signing in "+g.url)
        c.close()
    step("customer",customer)

    def redirects():
        c,g=ctx();pages.append(g)
        for i,bad in enumerate(["%2F%2Fevil.com","https%3A%2F%2Fevil.com","%2F%5Cevil.com"]):
            g.goto(W+"/sign-in?next="+bad)
            if i==0: signin(g,"+15550100021")
            g.wait_for_timeout(1500);ok(g.url.startswith(W) and "evil" not in g.url,"no open redirect: "+bad+" -> "+g.url)
        c.close()
    step("redirects",redirects)

    def tries():
        c,g=ctx();pages.append(g);g.goto(W+"/sign-in");T(g,"phone").fill("+15550100778");T(g,"send-code").click();T(g,"code").wait_for();good=code(g)
        for i in range(6):
            w=str((int(good)+i+1)%1000000).zfill(6);T(g,"code").fill("");T(g,"code").fill(w);g.wait_for_timeout(600)
            if g.get_by_text("Ask for a new code").count(): break
        shot(g,"tries");ok(g.get_by_text("Ask for a new code").count()>0,f"too many tries stops the code after {i}")
        T(g,"resend-code").wait_for();ok(T(g,"resend-code").is_disabled(),"resend waits");g.wait_for_timeout(27000);T(g,"resend-code").click();g.wait_for_timeout(800);T(g,"code").fill(code(g));T(g,"name").wait_for();ok(True,"new code works after the countdown")
        c.close()
    step("tries",tries)

    def staff():
        c,g=ctx();pages.append(g);g.goto(W);T(g,"staff-sign-in").click();signin(g,"+15550100011");T(g,"account-halden").wait_for();shot(g,"choose");T(g,"account-halden").click();at(g,r"/s/halden/chair$","barber lands at his chair")
        g.goto(W);at(g,r"/s/halden/chair$","/ remembers the workplace")
        g.goto(W+"/account?slug=halden");T(g,"account-name").wait_for();shot(g,"account-barber");T(g,"sign-out").click();g.wait_for_timeout(2500);shot(g,"sign-out-staff");T(g,"sign-out-confirm").click();T(g,"signed-out").wait_for();ok(True,"barber signs out")
        T(g,"sign-in-again").click();signin(g,"+15550100001");at(g,r"/s/halden/shop$","owner with one salon goes straight in")
        g.goto(W+"/account?slug=halden");T(g,"account-row-access").wait_for();shot(g,"account-owner");T(g,"sign-out").click();g.wait_for_timeout(2500);shot(g,"sign-out-owner")
        c.close()
    step("staff",staff)

    def opening():
        c,g=ctx(tz="Asia/Dubai",locale="en-GB");pages.append(g);c.grant_permissions(["clipboard-read","clipboard-write"]);g.goto(W);T(g,"welcome-open").click();T(g,"phone").wait_for();ok("+971" in T(g,"country").inner_text(),"country comes from the device")
        signin(g,"+15550100779");T(g,"name").fill("Omar Test");T(g,"name-save").click();T(g,"texts-off").click();T(g,"open-salon").first.wait_for() if False else None
        g.wait_for_url(re.compile("/open"));shot(g,"open-kind");T(g,"open-continue").click()
        T(g,"open-name").fill("Halden");g.get_by_text("Another salon has this code").wait_for();shot(g,"open-taken");T(g,"open-suggestion").click();g.get_by_text("It is free").wait_for()
        ok("aed" in T(g,"open-currency").inner_text().lower() and "Dubai" in T(g,"open-zone").inner_text(),"currency and zone from the device")
        T(g,"open-continue").click();g.get_by_text("Write the address").wait_for();T(g,"open-address").fill("Jumeirah 1, Dubai");shot(g,"open-basics")
        T(g,"open-zone").click();T(g,"zone-search").fill("riy");T(g,"zone-Asia/Riyadh").wait_for();shot(g,"open-zone");g.keyboard.press("Escape");g.wait_for_timeout(300)
        if T(g,"zone-search").count(): g.mouse.click(195,20)
        T(g,"open-continue").click();T(g,"open-day-5").click();T(g,"open-to-plus").click();T(g,"open-to-plus").click();shot(g,"open-day");T(g,"open-day-done").click();shot(g,"open-hours")
        g.reload();T(g,"open-day-5").wait_for();ok("8:00 PM" in T(g,"open-day-5").inner_text(),"reload keeps the draft")
        T(g,"open-continue").click();T(g,"open-price-0").wait_for();ok(T(g,"open-create").is_disabled(),"cannot open without a price");T(g,"open-price-0").fill("80");T(g,"open-price-1").fill("120.50");T(g,"open-price-2").fill("x");g.wait_for_timeout(200);ok(T(g,"open-create").is_disabled(),"a bad price stops it");T(g,"open-price-2").fill("");shot(g,"open-prices")
        T(g,"open-create").click();T(g,"import-paste").wait_for();ok(True,"salon opened "+g.url);shot(g,"open-import")
        with g.expect_file_chooser() as fc: T(g,"import-file").click()
        open(OUT+"c.csv","w").write("Name,Phone\nAli,0501234567\nSara,+971 50 765 4321\nAli two,050 123 4567\nNo Phone,\nBad,12\n")
        fc.value.set_files(OUT+"c.csv");T(g,"import-count").wait_for();ok(T(g,"import-count").inner_text()=="2","2 good rows");T(g,"import-bad-6").click();T(g,"fix-phone").fill("0507654322");shot(g,"open-fix");T(g,"fix-save").click();ok(T(g,"import-count").inner_text()=="3","fixed row joins");shot(g,"open-review")
        T(g,"import-add").click();T(g,"import-result").wait_for();ok("3 customers added" in T(g,"import-result").inner_text(),T(g,"import-result").inner_text());shot(g,"open-result");T(g,"import-done").click()
        T(g,"ready").wait_for();shot(g,"open-ready");T(g,"ready-share").click();g.wait_for_timeout(500);ok("/s/halden-2" in g.evaluate("navigator.clipboard.readText()"),"link copied");T(g,"ready-today").click();at(g,r"/s/halden-2/shop$","go to today")
        c.close()
    step("opening",opening)

    def wide():
        c,g=ctx(1440,900);pages.append(g);g.goto(W);T(g,"welcome").wait_for();shot(g,"wide-welcome");g.goto(W+"/sign-in?next=%2Fplatform");T(g,"phone").wait_for();shot(g,"wide-signin");signin(g,"+15550100000");T(g,"platform-search").wait_for();T(g,"platform-halden").wait_for();shot(g,"wide-platform")
        T(g,"platform-open-halden-2").click();T(g,"platform-pause").click();g.get_by_text("paused").wait_for();ok(True,"pause a salon");T(g,"platform-open-halden-2").click();T(g,"platform-resume").click();g.wait_for_timeout(800);ok(g.get_by_text("paused").count()==0,"open it again")
        g.set_viewport_size({"width":390,"height":844});shot(g,"platform");g.goto(W+"/account");T(g,"account-name").wait_for();shot(g,"account-platform")
        g.set_viewport_size({"width":1440,"height":900});g.goto(W+"/choose");shot(g,"wide-choose")
        c.close()
    step("wide",wide)
    b.close()
print("\nconsole errors:")
for e in dict.fromkeys(errs): print(e)
print("\nFAILS",fails)
