"""The customer's side of the app, end to end in a browser: tools/e2e/run.sh customer
Books, moves, cancels, waits in line, takes an opened spot, brings a child, asks for a home visit, goes offline, reads Arabic,
and walks all five layouts. Needs fresh data and a shop that is open now.
"""
from env import API, DB, OUT, WEB, ZONE
import json, re, subprocess, sys, traceback, urllib.request, urllib.error
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from playwright.sync_api import expect, sync_playwright

SHOTS = Path(OUT)
SAM, LENA, IDRIS, OWNER = "+15550100021", "+15550100022", "+15550100011", "+15550100001"
S = "/s/halden"; A = "/v1/salons/halden"
errors: list[str] = []
expect.set_options(timeout=12_000)

def sql(q):
    r = subprocess.run(["psql", DB, "-qAtc", q], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()
def http(method, path, body=None, tok=None):
    h = {"authorization": f"Bearer {tok['accessToken']}"} if tok else {}
    data = None
    if body is not None: h["content-type"] = "application/json"; data = json.dumps(body).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(API + path, method=method, headers=h, data=data)) as r: return json.load(r)
    except urllib.error.HTTPError as e: raise AssertionError(f"{method} {path}: {e.code} {e.read().decode()}")
def login(phone):
    code = http("POST", "/v1/auth/otp/start", {"phone": phone})
    return http("POST", "/v1/auth/otp/verify", {"phone": phone, "code": next(v for k, v in code.items() if isinstance(v, str) and re.fullmatch(r"\d{6}", v))})

def page_for(b, tok=None, lang=None, w=390, h=844, geo=None):
    c = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, geolocation=geo, permissions=["geolocation"] if geo else [], accept_downloads=True)
    sets = {}
    if tok: sets |= {"strop.access": tok["accessToken"], "strop.refresh": tok["refreshToken"]}
    if lang: sets["strop.language"] = lang
    # Only the first load: signing out later must stay signed out.
    if sets: c.add_init_script(f"if(!sessionStorage.getItem('seeded')){{sessionStorage.setItem('seeded','1');for(const [k,v] of Object.entries({json.dumps(sets)})) localStorage.setItem(k,v)}}")
    p = c.new_page()
    p.on("console", lambda m: m.type == "error" and not getattr(p, "offline_ok", False) and errors.append(f"{p.url}: {m.text[:300]}"))
    p.on("pageerror", lambda e: errors.append(f"{p.url}: {e}"))
    return p
def go(p, path): p.goto(WEB + path); p.wait_for_load_state("networkidle")
def shot(p, name):
    p.wait_for_timeout(450); p.screenshot(path=str(SHOTS / f"{name}.png"))
    wide = p.evaluate("""()=>{const o=[];for(const e of document.querySelectorAll('body *')){const b=e.getBoundingClientRect();if(!b.width||!b.height||e.closest('svg'))continue;let s=e.parentElement,inScroll=false;while(s){if(s.scrollWidth>s.clientWidth+1&&getComputedStyle(s).overflowX!=='visible'&&getComputedStyle(s).overflowX!=='hidden'){inScroll=true;break}s=s.parentElement}
      if(!inScroll&&(b.right>innerWidth+1||b.left<-1))o.push(e.textContent.slice(0,30))}return [...new Set(o)].slice(0,4)}""")
    if wide: errors.append(f"{name} runs off the side: {wide}")
# Pages under the open one stay mounted, so only look at what is on screen.
t = lambda p, i: p.locator(f'[data-testid="{i}"]:visible').last
seen = lambda p, i: expect(t(p, i)).to_be_visible()
def step(s): print("ok ", s)

def slot(p):
    """Pick the third open time on the page and return its test id."""
    s = p.locator('[data-testid^="slot-"]:visible'); expect(s.first).to_be_visible()
    k = s.nth(min(2, s.count() - 1)); name = k.get_attribute("data-testid"); k.click(); return name.split("-")[-1]
def day(p, n):
    """Tap the nth open day of the strip."""
    d = p.locator('[data-testid^="day-2"]:visible:not([aria-disabled="true"])'); expect(d.first).to_be_visible(); d.nth(n).click()

def main():
    fee = lambda v: sql(f"DELETE FROM policy WHERE key='safety.lateCancelFee'; INSERT INTO policy (tenant_id,key,value) SELECT id,'safety.lateCancelFee','{v}' FROM tenant WHERE slug='halden'")
    fee('{"kind":"fixed","amountMinor":1500}')
    sam, lena, idris, owner = (login(x) for x in (SAM, LENA, IDRIS, OWNER))
    ids = {k: sql(f"SELECT id FROM service WHERE name='{n}' AND tenant_id=(SELECT id FROM tenant WHERE slug='halden')") for k, n in {"cut": "Cut", "cb": "Cut + beard", "facial": "Facial"}.items()}
    staff = {n: sql(f"SELECT id FROM staff WHERE display_name='{n}' AND tenant_id=(SELECT id FROM tenant WHERE slug='halden')") for n in ("Idris", "Tomas", "Kenji", "Rafael")}
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        try: story(b, sam, lena, idris, owner, ids, staff)
        except BaseException:
            for i, c in enumerate(b.contexts):
                for pg in c.pages: print("left at", pg.url); pg.screenshot(path=str(SHOTS / f"fail-{i}.png"))
            traceback.print_exc()
            why = str(sys.exc_info()[1]).splitlines()
            print("FAIL", *why[:2])
            for e in errors[-8:]: print("  ", e)
            sys.exit(1)
        b.close()
    bad = [e for e in errors if '409' not in e]  # a refused time is a 409, and the browser logs it
    for e in bad[:20]: print("FAIL console:", e)
    sys.exit(1 if bad else 0)

def story(b, sam, lena, idris, owner, ids, staff):

    # ---- a stranger picks everything, signs in, and nothing he chose is lost
    p = page_for(b); go(p, S); seen(p, "home-next-free"); shot(p, "home-first")
    t(p, "book-a-chair").click(); seen(p, "book-title")
    t(p, f"service-{ids['facial']}").click(); expect(t(p, "book-continue")).to_be_disabled()
    t(p, f"service-{ids['cb']}").click(); t(p, f"who-{staff['Tomas']}").click(); shot(p, "book")
    t(p, "book-continue").click(); day(p, 2); at = slot(p); shot(p, "time")
    # The comb is the same control: a tap on it chooses a time too.
    box = t(p, "day-comb").bounding_box(); p.mouse.click(box["x"] + box["width"] * .6, box["y"] + 30); p.wait_for_timeout(300); shot(p, "time-comb")
    was = at; at = re.search(r"\d+:\d\d", t(p, "time-hold").inner_text())[0]; assert at != was, "the comb chooses"
    t(p, "time-hold").click()
    t(p, "phone").fill("+971501234567"); t(p, "send-code").click()
    note = p.get_by_text(re.compile(r"your code is \d{6}")); expect(note).to_be_visible(); p.keyboard.type(re.search(r"\d{6}", note.inner_text())[0])
    p.wait_for_url(re.compile(r"/(name|confirm)"))
    if "/name" in p.url: t(p, "name").fill("Noor Haddad"); t(p, "name-save").click(); t(p, "texts-on").click()
    p.wait_for_url(re.compile("/confirm/")); expect(t(p, "confirm-time")).to_have_text(at); expect(p.get_by_text("Tomas").last).to_be_visible()
    expect(t(p, "confirm-policy")).to_contain_text("$15"); one = t(p, "hold-left").inner_text(); p.wait_for_timeout(1200); assert t(p, "hold-left").inner_text() != one, "the hold counts down"
    shot(p, "confirm"); step(f"signed in half way and kept {at} with Tomas")
    t(p, "confirm-book").click(); seen(p, "booked-title"); shot(p, "booked"); expect(t(p, "visit-time")).to_have_text(at)
    with p.expect_download() as d: t(p, "add-calendar").click()
    assert "BEGIN:VEVENT" in Path(d.value.path()).read_text()
    t(p, "see-visit").click(); seen(p, "visit-policy"); t(p, "visit-note").fill("Growing the top out"); t(p, "visit-note-save").click(); expect(p.get_by_text("Saved").last).to_be_visible(); shot(p, "visit")
    t(p, "visit-move").click(); day(p, 4); new = slot(p); shot(p, "move"); t(p, "time-hold").click(); seen(p, "booked-title"); expect(t(p, "visit-time")).to_have_text(new); step("booked, noted, moved")
    t(p, "see-visit").click(); t(p, "visit-cancel").click(); expect(t(p, "cancel-policy")).to_contain_text("free"); shot(p, "cancel"); t(p, "cancel-yes").click(); expect(t(p, "visit-cancelled")).to_contain_text("no charge"); shot(p, "cancelled"); step("cancelled for free")
    go(p, f"{S}/visits"); shot(p, "visits-one")

    # ---- a regular: one tap
    p = page_for(b, sam); go(p, S); seen(p, "usual-time"); expect(t(p, "usual-terms")).to_contain_text("$15"); shot(p, "home-usual"); at = t(p, "usual-time").inner_text()
    t(p, "book-usual").click(); seen(p, "booked-title"); expect(t(p, "visit-time")).to_have_text(at); shot(p, "booked-usual"); step(f"the usual in one tap, {at}")
    go(p, S); seen(p, "home-next-visit"); shot(p, "home-upcoming")
    vid = sql("SELECT a.id FROM appointment a JOIN customer c ON c.id=a.customer_id WHERE c.phone='%s' AND a.status='booked' ORDER BY a.created_at DESC LIMIT 1" % SAM)
    # ---- on the day, late cancel with its fee
    soon = "date_bin('5 min', now(), timestamptz '2000-01-01') + interval '20 min'"
    sql(f"UPDATE appointment SET service_start={soon}, service_end={soon}+(service_end-service_start), period=tstzrange({soon}, {soon}+interval '40 min','[)') WHERE id='{vid}'")
    go(p, f"{S}/visit/{vid}"); seen(p, "visit-minutes"); t(p, "visit-coming").click(); expect(p.get_by_text("knows you are coming").last).to_be_visible(); shot(p, "day-of")
    t(p, "visit-cancel").click(); expect(t(p, "cancel-yes")).to_contain_text("$15"); shot(p, "cancel-late")
    t(p, "cancel-keep").click(); seen(p, "visit-minutes"); step("on my way, and the late fee shown before")
    # ---- done, paid, rated, receipt
    http("POST", f"{A}/appointments/{vid}/start", {}, owner)
    go(p, f"{S}/visit/{vid}"); seen(p, "visit-status"); shot(p, "in-chair")
    http("POST", f"{A}/appointments/{vid}/complete", {}, owner)
    due = http("POST", f"{A}/appointments/{vid}/quote", {"tipMinor": 1000}, owner)["dueMinor"]
    http("POST", f"{A}/appointments/{vid}/checkout", {"tipMinor": 1000, "tenders": [{"method": "card", "amountMinor": due}]}, owner)
    go(p, f"{S}/visit/{vid}"); t(p, "visit-rate").click(); expect(t(p, "rate-send")).to_be_disabled(); t(p, "rate-cut-3").click()
    if p.get_by_test_id("rate-beard-5").count(): t(p, "rate-beard-5").click()
    t(p, "rate-service-5").click(); expect(p.get_by_text(re.compile("What should .* change")).last).to_be_visible(); t(p, "rate-note").fill("Beard line a touch lower next time"); shot(p, "rate"); t(p, "rate-send").click(); seen(p, "rate-done")
    go(p, f"{S}/receipt/{vid}"); seen(p, "receipt-total"); shot(p, "receipt"); step("rated per part, receipt")
    go(p, f"{S}/visits"); shot(p, "visits"); go(p, f"{S}/cut"); seen(p, "cut-title"); shot(p, "cut"); go(p, f"{S}/packs"); expect(p.get_by_text("Pack of five cuts").last).to_be_visible(); shot(p, "packs")
    go(p, f"{S}/barber/{staff['Idris']}"); seen(p, "profile-name"); shot(p, "barber")

    # ---- somebody quicker
    q = page_for(b, lena); go(q, f"{S}/book"); t(q, f"service-{ids['cb']}").click(); t(q, f"who-{staff['Kenji']}").click(); t(q, "book-continue").click(); day(q, 3); at = slot(q)
    iso = q.evaluate("()=>JSON.parse(sessionStorage.getItem('strop.draft.halden')).start")
    r = http("POST", f"{A}/appointments", {"serviceIds": [ids["cb"]], "staff": staff["Kenji"], "start": iso, "place": "salon", "idempotencyKey": f"e2e-{iso}-{datetime.now()}", "source": "app"}, sam)
    t(q, "time-hold").click(); seen(q, "slot-taken"); seen(q, "instead-0"); q.wait_for_timeout(800); shot(q, "slot-taken"); t(q, "instead-0").click(); q.wait_for_url(re.compile("/confirm/")); step("taken meanwhile, offered the closest")
    t(q, "go-back").click(); q.wait_for_timeout(700); assert sql(f"SELECT status FROM appointment WHERE customer_id=(SELECT id FROM customer WHERE phone='{LENA}') ORDER BY created_at DESC LIMIT 1") == "expired", "leaving lets the time go"
    # ---- a hold that runs out
    go(q, f"{S}/time"); day(q, 3); slot(q); t(q, "time-hold").click(); q.wait_for_url(re.compile("/confirm/"))
    sql(f"UPDATE appointment SET hold_expires_at=now()+interval '2 sec' WHERE id='{q.url.split('/')[-1]}'"); q.reload(); seen(q, "hold-over"); shot(q, "hold-over"); step("the hold runs out on screen")

    # ---- walk-in line
    go(q, f"{S}/line"); seen(q, "line-wait"); q.wait_for_timeout(600); shot(q, "line-join"); t(q, "line-join").click(); seen(q, "line-position"); shot(q, "line-in")
    t(q, "line-arrive").click(); expect(q.get_by_text("The shop knows you are here").last).to_be_visible(); go(q, S); seen(q, "home-my-line"); go(q, f"{S}/line")
    t(q, "line-leave").click(); t(q, "line-leave-yes").click(); seen(q, "line-ended"); shot(q, "line-left"); step("joined the line, arrived, left")

    # ---- waitlist and an opened spot
    busy = (datetime.now(ZoneInfo(ZONE)) + timedelta(days=5)).date().isoformat()
    go(q, f"{S}/waitlist?date={busy}"); 
    if q.get_by_test_id("waitlist-pick").count(): t(q, "waitlist-pick").click(); t(q, f"service-{ids['cb']}").click(); go(q, f"{S}/waitlist?date={busy}")
    seen(q, "waitlist-title"); t(q, "window-morning").click(); shot(q, "waitlist"); t(q, "window-any").click(); t(q, "waitlist-join").click(); seen(q, "waitlist-on"); shot(q, "waitlist-on")
    day_open = http("GET", f"{A}/availability?date={busy}&serviceIds={ids['cb']}&staff={staff['Kenji']}&place=salon")["options"][0]["slots"]
    held = http("POST", f"{A}/appointments", {"serviceIds": [ids["cb"]], "staff": staff["Kenji"], "start": day_open[len(day_open)//2], "place": "salon", "idempotencyKey": f"w-{datetime.now()}", "source": "app"}, sam)
    http("POST", f"{A}/appointments/{held['id']}/confirm", {}, sam); http("POST", f"{A}/appointments/{held['id']}/cancel", {}, sam)
    go(q, f"{S}/waitlist"); seen(q, "offer-title"); shot(q, "spot"); go(q, S); seen(q, "home-spot"); t(q, "home-spot").click(); t(q, "offer-take").click(); seen(q, "booked-title"); step("waited, a spot opened, took it")

    # ---- a family
    go(q, f"{S}/group"); t(q, "group-hold").click(); t(q, "person-name").fill("Leo"); t(q, "person-done").click(); day(q, 6)
    g = q.locator('[data-testid^="group-"][role="radio"]:visible'); expect(g.first).to_be_visible(); g.nth(2).click(); shot(q, "group"); t(q, "group-hold").click(); q.wait_for_url(re.compile("/confirm/")); expect(q.get_by_text("Leo").last).to_be_visible(); shot(q, "group-confirm"); t(q, "confirm-book").click(); seen(q, "booked-title"); shot(q, "group-booked"); step("two chairs held and booked together")

    # ---- at home
    h = page_for(b, lena, geo={"latitude": 40.7280, "longitude": -73.9830}); go(h, f"{S}/book"); t(h, "seg-home").click(); t(h, "home-address").fill("88 Rivington Street, Apt 5C"); t(h, "home-door").fill("Buzzer 5C"); t(h, "home-locate").click(); expect(h.get_by_text("Place found").last).to_be_visible()
    t(h, f"service-{ids['cb']}").click() if h.locator(f'[data-testid="service-{ids["cb"]}"][aria-checked="true"]').count() == 0 else None
    t(h, f"who-{staff['Idris']}").click(); shot(h, "home-visit"); t(h, "book-continue").click(); day(h, 2); slot(h); shot(h, "home-time"); t(h, "time-hold").click(); h.wait_for_url(re.compile("/confirm/")); shot(h, "home-confirm"); t(h, "confirm-book").click(); expect(t(h, "booked-title")).to_contain_text("Waiting for Idris"); shot(h, "home-requested"); step("home visit asked for")

    # ---- without a connection
    go(p, S); go(p, f"{S}/visits"); p.wait_for_timeout(500); p.offline_ok = True
    p.route(f"{API}/**", lambda r: r.abort()); p.reload(); seen(p, "saved-copy"); shot(p, "offline"); p.locator('[data-testid^="visit-"]:visible').first.click(); seen(p, "visit-time"); shot(p, "offline-visit"); step("offline: opens cold, saved copy, says so")
    p.unroute(f"{API}/**")

    # ---- Arabic
    a = page_for(b, sam); go(a, S); t(a, "language-switch").click(); expect(a.get_by_text("مثل المرة السابقة؟").last).to_be_visible(); shot(a, "ar-home"); assert http("GET", "/v1/me", None, sam)["user"]["language"] == "ar"
    for path, n in ((f"{S}/book", "ar-book"), (f"{S}/visits", "ar-visits"), (f"{S}/receipt/{vid}", "ar-receipt"), (f"{S}/line", "ar-line"), (f"{S}/packs", "ar-packs"), (f"{S}/cut", "ar-cut"), (f"{S}/group", "ar-group"), (f"{S}/barber/{staff['Idris']}", "ar-barber")): go(a, path); a.wait_for_timeout(500); shot(a, n)
    go(a, S); t(a, "usual-another").click(); day(a, 3); slot(a); shot(a, "ar-time"); t(a, "time-hold").click(); a.wait_for_url(re.compile("/confirm/")); shot(a, "ar-confirm"); t(a, "go-back").click()
    go(a, S); t(a, "language-switch").click(); step("Arabic")

    # ---- the other layouts, each with its time page and its booked page
    for layout, base in (("chairs", "signal"), ("board", "harbor"), ("poster", "ink"), ("menu", "rosewater")):
        http("PUT", f"{A}/theme", {"base": base, "layout": layout}, owner)
        n = page_for(b); go(n, S); n.wait_for_timeout(900); shot(n, f"{layout}-home")
        u = page_for(b, sam); go(u, S); u.wait_for_timeout(900); shot(u, f"{layout}-home-known"); go(u, f"{S}/book"); t(u, f"service-{ids['cut']}").click(); t(u, "book-continue").click(); day(u, 1); u.wait_for_timeout(600); shot(u, f"{layout}-time0"); slot(u); shot(u, f"{layout}-time"); t(u, "time-hold").click(); u.wait_for_url(re.compile("/confirm/")); t(u, "confirm-book").click(); seen(u, "booked-title"); shot(u, f"{layout}-booked"); seen(u, "visit-time"); t(u, "see-visit").click(); t(u, "visit-cancel").click(); t(u, "cancel-yes").click(); seen(u, "visit-cancelled"); step(layout)
        n = page_for(b, lang="ar", w=360); go(n, S); n.wait_for_timeout(700); shot(n, f"{layout}-ar-360")
    http("PUT", f"{A}/theme", {"base": "receipt", "layout": "regular"}, owner); n = page_for(b, sam, w=360, h=740); go(n, S); seen(n, "usual-time"); shot(n, "receipt-360")
    http("PUT", f"{A}/theme", {"base": "ledger", "layout": "regular"}, owner)
    # ---- a day off
    wd = sql(f"SELECT extract(isodow FROM now() AT TIME ZONE '{ZONE}')::int"); 
    sql(f"DELETE FROM opening_hours WHERE weekday={wd} AND tenant_id=(SELECT id FROM tenant WHERE slug='halden')"); n = page_for(b); go(n, S); seen(n, "closed-today"); shot(n, "closed")
    sql(f"INSERT INTO opening_hours (tenant_id, branch_id, weekday, opens, closes) SELECT tenant_id, id, {wd}, '10:00','19:00' FROM branch WHERE tenant_id=(SELECT id FROM tenant WHERE slug='halden')"); step("closed today")

if __name__ == "__main__": main()
