from env import API, DB, OUT, WEB, ZONE
src=open(__file__.replace("account_more","account")).read()
head=src[:src.index("    def customer():")]
body='''
    def servers():
        c,g=ctx();pages.append(g);g.goto(W);T(g,"server-change").click();T(g,"server-url").fill("nope");T(g,"server-save").click();g.get_by_text("Write the full address").wait_for();T(g,"server-url").fill("%API%/");shot(g,"server");T(g,"server-save").click();T(g,"server-change").wait_for();ok(g.evaluate("localStorage.getItem('strop.server')")=="%API%","server address is kept");
        g.goto(W+"/find");T(g,"salon-code").fill("halden");T(g,"open-salon").click();at(g,"/s/halden$","salon opens after change")
        T0=W
        g.evaluate("localStorage.setItem('strop.server','http://localhost:4999')");g.goto(W);T(g,"start-retry").wait_for(timeout=20000);shot(g,"offline");ok(T(g,"server-change").count()==1,"offline start says so and offers the server setting");c.close()
    step("servers",servers)
    def devices():
        c,g=ctx();pages.append(g);g.goto(W+"/sign-in?next=/account");signin(g,"+15550100022");T(g,"account-name").wait_for()
        c2,h=ctx();pages.append(h);h.goto(W+"/sign-in?next=/account/devices");signin(h,"+15550100022");T(h,"device-out-1").wait_for();shot(h,"devices-two");T(h,"device-out-1").click();T(h,"device-out-1").wait_for(state="detached");ok(True,"sign out one device")
        g.goto(W+"/account");T(g,"still-you").wait_for();ok(True,"the other device is asked for a new code");shot(g,"other-device")
        h.goto(W+"/sign-in?next=/account/edit");at(h,"/account/edit","signed in already: no second sign-in")
        h.goto(W+"/account/devices");T(h,"sign-out-everywhere").click();shot(h,"everywhere");T(h,"everywhere-confirm").click();T(h,"signed-out").wait_for();ok(True,"sign out everywhere");c.close();c2.close()
    step("devices",devices)
    def openvisit():
        c,g=ctx();pages.append(g);g.goto(W+"/sign-in?next=/account?slug=halden");signin(g,"+15550100011");T(g,"account-name").wait_for();T(g,"sign-out").click();T(g,"open-visits").wait_for();shot(g,"open-visits");T(g,"settle-first").click();at(g,"/chair/visit/","settle opens the visit");c.close()
    step("openvisit",openvisit)
    def owns():
        c,g=ctx();pages.append(g);g.goto(W+"/sign-in?next=/account/delete");signin(g,"+15550100001");T(g,"delete-name").fill("Maya Halden");T(g,"delete-confirm").click();g.get_by_text("only owner").wait_for();shot(g,"owns");ok(True,"the only owner is stopped")
        import urllib.request
        for w in (360,1440):
            g.set_viewport_size({"width":w,"height":780})
            for u in ["/find","/choose","/account","/account/edit","/account/notify","/account/devices","/account/delete","/account/language","/open","/open?step=basics","/open?step=import&slug=halden","/open?step=ready&slug=halden","/signed-out","/platform"]:
                g.goto(W+u);g.wait_for_timeout(700)
                over=g.evaluate("()=>[...document.querySelectorAll('body *')].filter(e=>{const b=e.getBoundingClientRect();return b.width&&b.right>innerWidth+1&&!e.closest('svg')&&getComputedStyle(e).visibility!='hidden'}).slice(0,3).map(e=>e.textContent.slice(0,30))")
                ok(not over,f"{w}px {u} fits {over if over else ''}")
                if u.startswith("/open?step=r") or (w==1440 and u=="/account"): shot(g,f"w{w}"+u.replace("/","_").replace("?","_"))
        c.close()
    step("owns",owns)
    def arabic():
        c,g=ctx(360,780);pages.append(g);g.goto(W);T(g,"language-switch").click();g.wait_for_timeout(400);shot(g,"ar-welcome")
        g.goto(W+"/find");T(g,"salon-code").fill("halden");T(g,"open-salon").click();g.wait_for_url(re.compile("/s/halden"));g.goto(W+"/find");T(g,"recent-halden").wait_for();shot(g,"ar-find");g.goto(W+"/sign-in?next=/account/notify");T(g,"phone").wait_for();shot(g,"ar-phone");T(g,"phone").fill("+15550100790");T(g,"send-code").click();T(g,"code").wait_for();k=code(g);T(g,"code").fill("000000" if k!="000000" else "111111");g.wait_for_timeout(900);shot(g,"ar-code");T(g,"code").fill("");T(g,"code").fill(k);T(g,"name").wait_for();shot(g,"ar-name");T(g,"name").fill("نور");T(g,"name-save").click();T(g,"texts-on").wait_for();shot(g,"ar-texts");T(g,"texts-on").click();T(g,"notify-news").wait_for();shot(g,"ar-notify");g.goto(W+"/account/delete");T(g,"delete-name").wait_for();shot(g,"ar-delete")
        ok(g.evaluate("async()=>(await (await fetch('%API%/v1/me',{headers:{authorization:'Bearer '+localStorage.getItem('strop.access')}})).json()).user.language")=="ar","texts language follows the screen");c.close()
    step("arabic",arabic)
    b.close()
print("\\nconsole errors:")
for e in dict.fromkeys(errs): print(e)
print("\\nFAILS",fails)
'''.replace("%API%", API)
exec(compile(head+body,"e2e2","exec"))
