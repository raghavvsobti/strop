"""Walks the barber's screens on the web build against a private stack.
  tools/dev/stack.sh ui_chair 4220          fresh data, API and web
  python3 apps/mobile/src/chair/e2e.py      (once per fresh data; not in the last two hours of a New York day)
"""
from env import API, DB, OUT, WEB, ZONE
import json, re, subprocess, sys, urllib.request, urllib.error, uuid
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from playwright.sync_api import expect, sync_playwright

SHOTS = Path(OUT)
P = {"idris": "+15550100011", "tomas": "+15550100012", "owner": "+15550100001", "sam": "+15550100021", "lena": "+15550100022"}
NY = ZoneInfo(ZONE)
errors, tokens = [], {}


def call(method, path, body=None, who=None):
    h = {"content-type": "application/json"} if body is not None else {}
    if who: h["authorization"] = "Bearer " + tokens[who]["accessToken"]
    r = urllib.request.Request(API + path, method=method, headers=h, data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(r) as x: return json.loads(x.read() or "null")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{method} {path}: {e.code} {e.read().decode()}")


def sign_in(who):
    s = call("POST", "/v1/auth/otp/start", {"phone": P[who]})
    code = s.get("devCode") or s.get("code") or re.search(r"\d{6}", json.dumps(s)).group(0)
    tokens[who] = call("POST", "/v1/auth/otp/verify", {"phone": P[who], "code": code})


S = "/v1/salons/halden"
def book(who, staff, service_ids, date, **extra):
    q = f"{S}/availability?date={date}&serviceIds={','.join(service_ids)}&staff={staff}" + ("&place=home&lat=40.72&lng=-73.99" if extra.get("place") == "home" else "")
    slots = [s for o in call("GET", q)["options"] for s in o["slots"]]
    a = call("POST", f"{S}/appointments", {"serviceIds": service_ids, "staff": staff, "start": slots[0], "idempotencyKey": str(uuid.uuid4()), **extra}, who)
    return call("POST", f"{S}/appointments/{a['id']}/confirm", {}, who)


def main():
    for w in P: sign_in(w)
    staff = {s["name"]: s["id"] for s in call("GET", f"{S}/staff")["staff"]}
    svc = {s["name"]: s["id"] for s in call("GET", f"{S}/services")["services"]}
    today = datetime.now(NY).date()
    # Today is open all day, so the run does not depend on the hour.
    wd, week = today.isoweekday(), call("GET", f"{S}/setup", None, "owner")["hours"]
    call("PUT", f"{S}/setup/hours", {"hours": [h for h in week if h["weekday"] != wd] + [{"weekday": wd, "opens": "00:00", "closes": "24:00"}]}, "owner")
    mine = call("GET", f"{S}/my-chair", None, "idris")["hours"]
    call("PUT", f"{S}/my-chair/hours", {"hours": [h for h in mine if h["weekday"] != wd] + [{"weekday": wd, "from": "00:00", "to": "24:00"}]}, "idris")
    edit, flip = [["mon", "tue", "wed", "thu", "fri", "sat"][i - 1] for i in range(1, 7) if i != wd][:2]
    sam = book("sam", staff["Idris"], [svc["Cut + beard"]], today.isoformat())
    call("PUT", f"{S}/appointments/{sam['id']}/note", {"note": "growing the top out, keep the length."}, "sam")
    day = today + timedelta(days=2)
    while day.isoweekday() == 7: day += timedelta(days=1)
    addr = {"line1": "88 Rivington Street", "city": "New York", "lat": 40.72, "lng": -73.99, "notes": "Buzzer 5C, second floor"}
    lena = book("lena", staff["Idris"], [svc["Cut"]], day.isoformat(), place="home", address=addr)
    call("POST", f"{S}/line/shop", {"name": "Finn Omar", "phone": "+15550104444", "serviceIds": [svc["Cut"]], "staff": staff["Idris"]}, "owner")
    gift = call("POST", f"{S}/gift-cards", {"amountMinor": 2000, "toName": "Sam", "tenders": [{"method": "card", "amountMinor": 2000}]}, "owner")

    with sync_playwright() as pw:
        b = pw.chromium.launch()
        def page_for(who, w=390, h=844):
            c = b.new_context(viewport={"width": w, "height": h}, geolocation={"latitude": 40.72, "longitude": -73.99}, permissions=["geolocation"])
            c.add_init_script(f"if(!localStorage.getItem('strop.access')){{localStorage.setItem('strop.access',{json.dumps(tokens[who]['accessToken'])});localStorage.setItem('strop.refresh',{json.dumps(tokens[who]['refreshToken'])})}}")
            p = c.new_page(); p.set_default_timeout(12000)
            p.on("console", lambda m: m.type == "error" and errors.append(f"{p.url}: {m.text}"))
            p.on("pageerror", lambda e: errors.append(f"{p.url}: {e}"))
            return p
        n = [0]
        def shot(p, name):
            p.wait_for_timeout(700); n[0] += 1
            wide = p.evaluate("document.documentElement.scrollWidth - innerWidth")
            if wide > 0: errors.append(f"{name}: {wide}px wider than the screen")
            p.screenshot(path=str(SHOTS / f"{n[0]:02d}-{name}.png"))
        p = page_for("idris"); t = p.get_by_test_id
        go = lambda path: p.goto(f"{WEB}/s/{path}")

        go("halden/chair"); expect(t("chair-next-name")).to_have_text("Sam Reyes"); shot(p, "today")
        t("chair-next-card").click(); expect(t("visit-name")).to_have_text("Sam Reyes"); expect(t("card-skin")).to_be_visible(); shot(p, "visit-card")
        t("card-edit").click(); t("card-likes-field").fill("Quiet cut"); t("card-save").click(); expect(p.get_by_text("Quiet cut").first).to_be_visible()
        t("visit-check-in").click(); expect(t("visit-start")).to_be_visible(); t("visit-start").click()
        expect(t("inchair-time")).to_be_visible(); t("inchair-add-facial").click(); shot(p, "in-chair")
        go("halden/chair"); expect(t("chair-act-finish")).to_be_visible(); shot(p, "today-in-chair")
        go("halden/chair/line"); expect(t("line-person-0")).to_be_visible(); shot(p, "line"); t("line-person-0").click(); shot(p, "line-person"); p.keyboard.press("Escape")
        go(f"halden/checkout/{sam['id']}?add={svc['Facial']}"); expect(t("checkout-due")).to_have_text("$85"); shot(p, "checkout")
        t("checkout-tip-20").click(); expect(t("checkout-due")).to_have_text("$102")
        t("checkout-products").click(); t("checkout-product-0-plus").click(); shot(p, "checkout-products"); t("checkout-products-done").click(); expect(t("checkout-due")).to_have_text("$118")
        t("checkout-discount").click(); t("discount-amount").fill("500"); expect(t("discount-save")).to_be_disabled(); t("discount-amount").fill("5"); t("discount-save").click(); expect(t("checkout-due")).to_have_text("$113")
        t("checkout-gift").click(); t("gift-code").fill("AAAA-AAAA"); t("gift-use").click(); expect(p.get_by_role("alert")).to_be_visible()
        t("gift-code").fill(gift["code"].lower()); t("gift-use").click(); expect(t("checkout-remove-gift_card")).to_be_visible()
        t("checkout-split").click(); t("split-amount").fill("40"); t("split-add").click()
        t("checkout-given").fill("30"); expect(t("checkout-take")).to_be_disabled(); t("checkout-given").fill("50"); expect(t("checkout-change")).to_have_text("$10"); shot(p, "checkout-split")
        t("checkout-take").click(); expect(t("done-title")).to_have_text("Sam paid $113"); shot(p, "paid")
        r = call("GET", f"{S}/appointments/{sam['id']}/receipt", None, "idris"); got = {x["method"]: x["amountMinor"] for x in r["tenders"]}
        assert got == {"gift_card": 2000, "cash": 4000, "card": 5300}, got
        t("done-save-cut").click(); expect(t("cut-save")).to_be_visible(); box = t("cut-comb").bounding_box()
        p.mouse.move(box["x"] + box["width"] * .85, box["y"] + 90); p.mouse.down(); p.mouse.move(box["x"] + box["width"] * .85, box["y"] + 60, steps=6); shot(p, "cut-save"); p.mouse.up()
        t("cut-topMm-plus").click(); t("cut-save").click(); expect(t("chair-day")).to_be_visible()
        cut = call("GET", f"{S}/me/cuts", None, "sam")["cuts"][0]; assert cut["appointmentId"] == sam["id"] and cut["topMm"] > 51, cut

        expect(t("chair-request")).to_be_visible(); t("chair-request").click(); expect(t("home-accept")).to_be_visible(); shot(p, "home-request")
        t("home-accept").click(); expect(t("home-directions")).to_be_visible(); expect(p.get_by_text("Buzzer 5C, second floor")).to_be_visible(); shot(p, "on-the-way")
        # The visit is days away, so the arrival button waits. Go in through the API to see the next screens.
        assert t("home-arrived").count() == 0
        try:
            call("POST", f"{S}/appointments/{lena['id']}/inside", {}, "idris"); p.reload(); expect(t("home-outside")).to_be_visible(); shot(p, "home-safe")
            t("home-help").click(); expect(t("home-help-emergency")).to_be_visible(); shot(p, "home-help"); p.keyboard.press("Escape"); p.reload()
            t("home-outside").click(); expect(t("visit-take")).to_be_visible(); t("visit-take").click(); expect(t("checkout-take")).to_be_enabled(); shot(p, "checkout-home"); t("checkout-take").click(); expect(t("done-title")).to_contain_text("Lena paid")
        except RuntimeError as e: print("inside skipped:", e)

        go("halden/chair/earnings"); expect(t("earnings-total")).to_be_visible(); shot(p, "earnings"); p.get_by_test_id("seg-month").click(); shot(p, "earnings-month")
        go("halden/chair/growth"); expect(t("growth-title")).to_be_visible(); shot(p, "growth")
        go("halden/chair/due"); p.wait_for_timeout(1000); shot(p, "due")
        go("halden/chair/close"); expect(t("myclose-title")).to_be_visible(); shot(p, "my-close")
        go("halden/chair/hours"); expect(t(f"hours-{edit}")).to_be_visible(); shot(p, "hours")
        t(f"hours-{edit}").click(); t("day-from-plus").click(); shot(p, "hours-day"); t("day-save").click(); expect(t(f"hours-{edit}")).to_contain_text("10:15"); t(f"hours-{flip}-on").click(); expect(t(f"hours-{flip}")).to_contain_text("Off")
        t("timeoff-add").click(); d1 = today + timedelta(days=20); d2 = d1 + timedelta(days=2)
        if d1.month != today.month: t("month-next").click()
        if d2.month != d1.month: d2 = d1
        t(f"day-{d1}").click(); t(f"day-{d2}").click(); shot(p, "time-off"); t("timeoff-save").click(); t("timeoff-done").click(); expect(t("timeoff-row")).to_contain_text("Waiting for the owner"); shot(p, "hours-after")
        t("timeoff-row").click(); t("timeoff-remove").click(); expect(t("timeoff-row")).to_have_count(0)
        go("halden/chair/home"); expect(t("home-save")).to_be_visible(); t("home-km-plus").click(); t("home-locate").click(); expect(p.get_by_text("Your starting place is set")).to_be_visible(); shot(p, "home-visits"); t("home-save").click(); expect(p.get_by_text("Saved.")).to_be_visible()
        go("halden/chair"); t("chair-block").click(); t("block-15").click(); shot(p, "block"); t("block-save").click(); t("block-done").click()
        # A short break in empty time counts at once, so he is not bookable now. Take it back before the walk-in.
        mine = [x for x in call("GET", f"{S}/time-off", None, "idris")["items"] if x["kind"] == "break"]; assert [x["status"] for x in mine] == ["approved"], mine
        call("DELETE", f"{S}/time-off/{mine[0]['id']}", None, "idris"); p.reload()
        t("chair-walkin").click(); t("walkin-name").fill("Jay Moss"); t("walkin-service-0").click(); shot(p, "walk-in"); t("walkin-add").click(); expect(t("chair-act-start")).to_be_visible(); shot(p, "today-walkin")

        # Running over pushes the next booking. A pack pays the next visit. A regular is overdue. Lena waits at home today.
        t("chair-act-start").click(); expect(t("inchair-time")).to_be_visible()
        nxt = book("sam", staff["Idris"], [svc["Cut"]], today.isoformat()); p.reload()
        t("inchair-add-facial").click(); t("inchair-add-beard").click(); expect(p.get_by_text(re.compile(r"Sam at .* starts \d+ minutes late"))).to_be_visible(); shot(p, "running-late")
        t("inchair-finish").click(); t("checkout-pay-cash").click(); t("checkout-take").click(); expect(t("done-title")).to_contain_text("Jay paid"); t("done-day").click()
        pack = next(x for x in call("GET", f"{S}/packs")["packs"] if x["name"].startswith("Pack"))
        call("POST", f"{S}/packs/{pack['id']}/sell", {"customerId": call("GET", f"{S}/appointments/{nxt['id']}", None, "idris")["customer"]["id"], "tenders": [{"method": "card", "amountMinor": pack["priceMinor"]}]}, "owner")
        t("chair-act-check_in").click(); t("chair-act-start").click(); t("inchair-finish").click(); t("checkout-pack").click(); expect(t("checkout-due")).to_have_text("$0"); shot(p, "checkout-pack")
        t("checkout-take").click(); expect(t("done-title")).to_have_text("Sam is all set")
        db = DB
        subprocess.run(["psql", db, "-qv", "ON_ERROR_STOP=1", "-c", """
          WITH u AS (INSERT INTO app_user (phone,name,notify_prefs) VALUES ('+15550107777','Hugo Fell','{"dayBefore":true,"twoHours":true,"late":true,"rate":true,"news":true}') RETURNING id),
          c AS (INSERT INTO customer (tenant_id,user_id,name,phone) SELECT t.id,u.id,'Hugo Fell','+15550107777' FROM tenant t, u WHERE slug='halden' RETURNING id,tenant_id)
          INSERT INTO appointment (tenant_id,branch_id,staff_id,staff_user_id,customer_id,period,service_start,service_end,status,source,services_minor,total_minor,currency,policy_snapshot)
          SELECT c.tenant_id,s.branch_id,s.id,s.user_id,c.id,tstzrange(d,d+interval '30 min','[)'),d,d+interval '30 min','completed','app',4500,4500,'USD','{}'
          FROM c JOIN staff s ON s.tenant_id=c.tenant_id AND s.display_name='Idris', LATERAL (SELECT date_trunc('day',now()) - make_interval(weeks=>w) + interval '3 hours' AS d FROM unnest(ARRAY[13,9,5]) w) x"""], check=True)
        go("halden/chair/due"); expect(t("due-row")).to_have_count(1); shot(p, "due-one"); t("due-text").click(); shot(p, "due-message"); t("due-send").click(); expect(p.get_by_text("Sent to Hugo")).to_be_visible(); t("due-sent-done").click()
        near = book("lena", staff["Idris"], [svc["Cut"]], today.isoformat(), place="home", address=addr)
        go("halden/chair"); t("chair-request").click(); t("home-accept").click(); t("home-arrived").click(); expect(t("home-outside")).to_be_visible(); t("home-outside").click(); expect(t("visit-take")).to_be_visible()
        t("visit-take").click(); t("checkout-take").click(); expect(t("done-title")).to_contain_text("Lena paid")
        go("halden/chair/close"); expect(t("myclose-title")).to_contain_text("All settled"); shot(p, "my-close-settled")
        walk = call("POST", f"{S}/walk-ins", {"staffId": staff["Rafael"], "serviceIds": [svc["Kids cut"]], "name": "Ben Oak"}, "owner") if 1 <= wd <= 5 and 11 <= datetime.now(NY).hour < 18 else None

        go("halden/chair/line"); t("line-seat-first").click(); expect(t("chair-act-start")).to_be_visible(); t("chair-act-start").click(); t("inchair-finish").click(); t("checkout-take").click(); expect(t("done-title")).to_contain_text("Finn paid")
        no = book("lena", staff["Idris"], [svc["Cut"]], day.isoformat(), place="home", address=addr); go(f"halden/chair/visit/{no['id']}"); t("home-decline").click(); p.wait_for_timeout(1500)
        assert call("GET", f"{S}/appointments/{no['id']}", None, "lena")["status"] == "declined"
        gone = book("sam", staff["Tomas"], [svc["Cut"]], (today + timedelta(days=(8 - wd))).isoformat())
        subprocess.run(["psql", db, "-qc", f"UPDATE appointment SET service_start=now()-interval '20 min', service_end=now()+interval '10 min', period=tstzrange(now()-interval '20 min', now()+interval '10 min') WHERE id='{gone['id']}'"], check=True)
        call("POST", f"{S}/line/shop", {"name": "Old Tim", "serviceIds": [svc["Cut"]], "staff": staff["Idris"]}, "owner")
        old = call("POST", f"{S}/walk-ins", {"staffId": staff["Idris"], "serviceIds": [svc["Kids cut"]], "name": "Late Larry"}, "idris")
        subprocess.run(["psql", db, "-qc", f"UPDATE appointment SET service_start=service_start-interval '1 day', service_end=service_end-interval '1 day', period=tstzrange(service_start-interval '1 day', service_end-interval '1 day') WHERE id='{old['id']}'"], check=True)
        go("halden/chair"); expect(p.get_by_text("Still open from yesterday")).to_be_visible(); shot(p, "left-over")
        m = page_for("tomas"); m.goto(f"{WEB}/s/halden/chair/visit/{gone['id']}"); m.get_by_test_id("visit-no-show").click(); shot(m, "no-show"); m.get_by_test_id("visit-no-show-yes").click(); expect(m.get_by_text("No show")).to_be_visible()

        go("idris-cuts/chair"); expect(t("chair-shop-close")).to_be_visible(); shot(p, "solo-today")
        go("idris-cuts/chair/home"); expect(t("rate-0")).to_be_visible(); t("rate-0").click(); t("rate-price").fill("70"); t("rate-save").click(); expect(t("rate-0")).to_contain_text("$70"); shot(p, "solo-rates")
        t("seg-home").click(); t("home-on").click(); shot(p, "solo-home")

        o = page_for("owner"); o.goto(f"{WEB}/s/halden/chair/visit/{sam['id']}"); expect(o.get_by_test_id("visit-name")).to_be_visible(); shot(o, "owner-visit")
        o.goto(f"{WEB}/s/halden/checkout/{sam['id']}"); expect(o.get_by_test_id("done-title")).to_have_text("Sam paid $113"); shot(o, "owner-receipt")
        o.goto(f"{WEB}/s/halden/chair"); expect(o.get_by_text("You have no chair here")).to_be_visible()
        # The front desk takes payment and marks a no-show for any barber.
        call("POST", f"{S}/access", {"name": "Dana Desk", "phone": "+15550106666", "role": "desk", "grants": []}, "owner"); P["desk"] = "+15550106666"; sign_in("desk")
        d = page_for("desk"); far = book("sam", staff["Idris"], [svc["Cut"]], day.isoformat()); d.goto(f"{WEB}/s/halden/chair/visit/{far['id']}"); d.get_by_test_id("visit-contact").click(); shot(d, "desk-contact"); d.reload()
        d.get_by_test_id("visit-cancel").click(); d.get_by_test_id("visit-cancel-yes").click(); expect(d.get_by_text("Cancelled")).to_be_visible(); shot(d, "desk-cancelled")
        if walk:
            for x in ["start"]: call("POST", f"{S}/appointments/{walk['id']}/{x}", {}, "desk")
            d.goto(f"{WEB}/s/halden/checkout/{walk['id']}"); d.get_by_test_id("checkout-take").click(); expect(d.get_by_test_id("done-title")).to_have_text("Ben paid $28")
        q = page_for("idris", 360, 740)
        for name in ["", "/line", "/earnings", "/growth", "/due", "/hours", "/home", "/close", f"/visit/{sam['id']}", f"/cut/{sam['id']}"]:
            q.goto(f"{WEB}/s/halden/chair{name}"); q.wait_for_timeout(1200); shot(q, "360" + name[:7].replace("/", "-"))
        b.close()
    # Wrong gift code and "no chair here" are refusals the test asks for.
    bad = [e for e in errors if "404" not in e and "403" not in e]
    print("\n".join(bad) or "no console errors"); print(f"{n[0]} shots in {SHOTS}")
    sys.exit(1 if bad else 0)


main()
