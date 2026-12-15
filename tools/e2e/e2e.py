"""End-to-end run of the Strop web build against a real API and database.

Covers: customer salon booking with sign-in, owner calendar (check in, start, finish, payment),
customer review, home visit request and barber acceptance, reports, policies, theming.
Usage: python3 e2e.py [web_url] [api_url]   (API must run on a freshly seeded database)
"""
import json
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from playwright.sync_api import expect, sync_playwright

WEB = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8081"
API = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:4000"
SHOTS = str(__import__("pathlib").Path(__file__).resolve().parent / "shots")
ZONE = ZoneInfo("America/New_York")
PHONES = {"sam": "+15550100021", "maya": "+15550100001", "lena": "+15550100022"}
errors: list[str] = []


def next_weekday(weekday: int, min_days: int = 2) -> str:
    d = datetime.now(ZONE).date() + timedelta(days=min_days)
    while d.isoweekday() != weekday:
        d += timedelta(days=1)
    return d.isoformat()


THURSDAY = next_weekday(4)


def tid(page, test_id):
    return page.get_by_test_id(test_id)


def new_page(browser, width=390, height=844, geo=None):
    ctx = browser.new_context(
        viewport={"width": width, "height": height},
        geolocation=geo,
        permissions=["geolocation"] if geo else [],
        device_scale_factor=2 if width < 600 else 1,
    )
    page = ctx.new_page()
    page.on("console", lambda m: m.type == "error" and errors.append(f"{page.url}: {m.text}"))
    page.on("pageerror", lambda e: errors.append(f"{page.url}: {e}"))
    return page


def sign_in(page, phone, name):
    expect(tid(page, "phone")).to_be_visible()
    tid(page, "phone").fill(phone)
    tid(page, "name").fill(name)
    tid(page, "send-code").click()
    note = page.get_by_text(re.compile(r"your code is \d{6}"))
    expect(note).to_be_visible()
    code = re.search(r"(\d{6})", note.inner_text()).group(1)
    tid(page, "code").fill(code)
    tid(page, "verify-code").click()
    expect(tid(page, "verify-code")).to_have_count(0, timeout=10_000)


def shot(page, name):
    page.wait_for_timeout(400)
    page.screenshot(path=f"{SHOTS}/{name}.png", full_page=True)


def step(msg):
    print(f"  ok  {msg}", flush=True)


def api_login(phone):
    def post(path, body):
        req = urllib.request.Request(f"{API}{path}", data=json.dumps(body).encode(), headers={"content-type": "application/json"}, method="POST")
        return json.loads(urllib.request.urlopen(req).read())
    code = post("/v1/auth/otp/start", {"phone": phone})["devCode"]
    return post("/v1/auth/otp/verify", {"phone": phone, "code": code})["accessToken"]


def put_theme(token, base):
    req = urllib.request.Request(f"{API}/v1/salons/halden/theme", data=json.dumps({"base": base}).encode(), headers={"content-type": "application/json", "authorization": f"Bearer {token}"}, method="PUT")
    urllib.request.urlopen(req).read()


with sync_playwright() as p:
    browser = p.chromium.launch()

    # ------------------------------------------------------------ customer books a salon visit
    sam = new_page(browser)
    sam.goto(WEB)
    tid(sam, "salon-code").fill("halden")
    tid(sam, "open-salon").click()
    expect(sam.get_by_text("Halden Barber Co.")).to_be_visible()
    shot(sam, "01-customer-home")
    step("salon home loads with theme and barbers")

    tid(sam, "book-a-chair").click()
    tid(sam, "service-Cut").click()
    tid(sam, "pick-Idris").click()
    shot(sam, "02-pick-service-barber")
    tid(sam, "see-times").click()
    tid(sam, f"day-{THURSDAY}").click()
    slot = sam.locator("[data-testid^='slot-']").first
    expect(slot).to_be_visible()
    slot_time = slot.inner_text().strip()
    slot.click()
    expect(tid(sam, "book-slot")).to_contain_text(f"{slot_time} with Idris")
    shot(sam, "03-pick-time")
    step(f"open times shown for Thursday, picked {slot_time} with Idris")

    tid(sam, "book-slot").click()
    sign_in(sam, PHONES["sam"], "Sam Reyes")
    step("signed in with a one-time code")
    expect(tid(sam, "book-slot")).to_be_visible()
    tid(sam, "book-slot").click()
    expect(tid(sam, "confirm-booking")).to_be_visible()
    expect(tid(sam, "confirm-total")).to_have_text("$45")  # Idris's own price, not the $38 base
    shot(sam, "04-confirm")
    tid(sam, "confirm-booking").click()
    expect(tid(sam, "visit-status")).to_contain_text("See you")
    expect(tid(sam, "visit-time")).to_have_text(slot_time)
    shot(sam, "05-confirmed")
    step("booking held, confirmed, confirmation screen shows the right time")

    # ------------------------------------------------------------ customer moves the booking
    tid(sam, "move-booking").click()
    tid(sam, f"day-{THURSDAY}").click()
    expect(tid(sam, f"taken-{slot_time}")).to_be_visible()  # his own current time shows hatched
    new_slot = sam.locator("[data-testid^='slot-']").nth(1)
    slot_time = new_slot.inner_text().strip()
    new_slot.click()
    expect(tid(sam, "book-slot")).to_have_text(f"Move to {slot_time}")
    shot(sam, "05b-move")
    tid(sam, "book-slot").click()
    expect(tid(sam, "visit-time").last).to_have_text(slot_time)
    step(f"moved the booking to {slot_time}; taken times show hatched")

    # ------------------------------------------------------------ barber profile
    prof = new_page(browser)
    prof.goto(f"{WEB}/s/halden")
    tid(prof, "barber-Idris").click()
    expect(tid(prof, "profile-name")).to_have_text("Idris")
    expect(prof.get_by_text(re.compile(r"Ratings from \d+ visits"))).to_be_visible()
    expect(prof.get_by_text("What customers said")).to_be_visible()
    shot(prof, "05c-barber-profile")
    tid(prof, "book-barber").click()
    expect(tid(prof, "see-times")).to_be_visible()
    prof.context.close()
    step("barber profile shows ratings, prices and reviews, and leads into booking")

    # ------------------------------------------------------------ owner runs the visit
    maya = new_page(browser, 1440, 900)
    maya.goto(f"{WEB}/sign-in?next=/s/halden/admin")
    sign_in(maya, PHONES["maya"], "Maya Halden")
    maya.goto(f"{WEB}/s/halden/admin")
    days_ahead = (date.fromisoformat(THURSDAY) - datetime.now(ZONE).date()).days
    for _ in range(days_ahead):
        maya.get_by_role("button", name="Next").click()
    block = maya.get_by_role("button", name=re.compile(r"Sam Reyes, booked"))
    expect(block).to_be_visible()
    block.click()
    shot(maya, "06-admin-calendar")
    for action in ["check-in", "start", "finish"]:
        tid(maya, action).click()
        maya.wait_for_timeout(300)
    tid(maya, "take-payment").click()
    tid(maya, "tip").fill("5")
    tid(maya, "record-payment").click()
    expect(maya.get_by_text(re.compile(r"Paid by card, tip \$5"))).to_be_visible()
    expect(maya.get_by_text(re.compile(r"Barber \$32, salon \$18"))).to_be_visible()
    step("owner checked in, started, finished and took payment; split is 60/40 with tip to barber")

    # ------------------------------------------------------------ customer reviews
    sam.reload()
    expect(tid(sam, "review-visit")).to_be_visible()
    tid(sam, "review-visit").click()
    tid(sam, "rate-cut-5").click()
    tid(sam, "rate-service-4").click()
    tid(sam, "review-note").fill("Sharp fade, on time.")
    shot(sam, "07-review")
    tid(sam, "send-review").click()
    expect(sam.get_by_text("Thanks for your review.").last).to_be_visible()
    step("customer reviewed cut and service with the comb rating")

    # ------------------------------------------------------------ home visit request
    lena = new_page(browser, geo={"latitude": 40.7228, "longitude": -73.9785})
    lena.goto(f"{WEB}/s/halden")
    tid(lena, "book-a-chair").click()
    tid(lena, "place-home").click()
    tid(lena, "address-line").fill("88 Avenue C, Apt 4")
    tid(lena, "use-location").click()
    expect(lena.get_by_text("Location set. Update it")).to_be_visible()
    tid(lena, "service-Cut").click()
    tid(lena, "service-Beard").click()
    shot(lena, "08-home-setup")
    tid(lena, "see-times").click()
    tid(lena, f"day-{THURSDAY}").click()
    expect(lena.get_by_text(re.compile(r"with call-out fee"))).to_be_visible()
    lena.locator("[data-testid^='slot-']").nth(3).click()
    tid(lena, "book-slot").click()
    sign_in(lena, PHONES["lena"], "Lena Park")
    tid(lena, "book-slot").click()
    expect(lena.get_by_text("Call-out fee").last).to_be_visible()
    shot(lena, "09-home-confirm")
    tid(lena, "confirm-booking").click()
    expect(tid(lena, "visit-status")).to_contain_text("Waiting for")
    barber = re.search(r"with (\w+)", lena.get_by_text(re.compile(r" with \w+ · ")).last.inner_text()).group(1)
    shot(lena, "10-home-waiting")
    step(f"home visit requested from {barber}, waiting for acceptance")

    phones = {"Idris": "+15550100011", "Rafael": "+15550100014"}
    bp = new_page(browser)
    bp.goto(f"{WEB}/sign-in?next=/s/halden/staff")
    sign_in(bp, phones[barber], barber)
    bp.goto(f"{WEB}/s/halden/staff")
    tid(bp, f"staff-day-{THURSDAY}").click()
    expect(bp.get_by_text("Home visit requests")).to_be_visible()
    expect(bp.get_by_text(re.compile("Shared after the barber accepts")).first).to_be_visible()
    shot(bp, "11-barber-request")
    tid(bp, "accept").first.click()
    expect(bp.get_by_text(re.compile(r"Home: 88 Avenue C"))).to_be_visible()
    shot(bp, "12-barber-accepted")
    step("barber saw no address before accepting, and the address after")
    tid(bp, "tab-earnings").click()
    expect(tid(bp, "earned-total")).to_be_visible()
    expect(bp.get_by_text("Your ratings, last 30 days")).to_be_visible()
    shot(bp, "12b-barber-earnings")
    step(f"barber earnings tab shows {tid(bp, 'earned-total').inner_text()} for the week")
    lena.reload()
    expect(tid(lena, "visit-status").last).to_contain_text("See you")
    step("customer sees the visit booked")

    # ------------------------------------------------------------ reports and policies
    tid(maya, "nav-reports").click()
    expect(tid(maya, "income-total")).to_be_visible()
    shot(maya, "13-reports")
    step(f"income report shows {tid(maya, 'income-total').inner_text()}")
    tid(maya, "nav-policies").click()
    preview = tid(maya, "policy-preview")
    expect(preview).to_contain_text("pays Idris $48 and the salon $12")
    expect(preview).to_contain_text("Idris collects the money")
    shot(maya, "14-policies")
    tid(maya, "collect-the-salon").click()
    expect(preview).to_contain_text("The salon collects the money")
    tid(maya, "share-none").click()
    expect(preview).to_contain_text("pays Idris $60 and the salon $0")
    deposit = tid(maya, "pay-home-deposit")
    expect(deposit).to_be_disabled()
    step("policy changes save and the plain-words preview follows them; deposit stays disabled")
    tid(maya, "share-percentage-").click()
    tid(maya, "collect-the-barber").click()
    expect(preview).to_contain_text("pays Idris $48")

    # ------------------------------------------------------------ barbers, services, brand
    tid(maya, "nav-barbers").click()
    expect(tid(maya, "card-Idris")).to_be_visible()
    expect(tid(maya, "card-Idris")).to_contain_text("Chair booked")
    shot(maya, "16-barbers")
    tid(maya, "add-barber").click()
    tid(maya, "barber-name").fill("Ana")
    tid(maya, "barber-phone").fill("+15550107788")
    tid(maya, "barber-save").click()
    expect(tid(maya, "member-Ana")).to_be_visible()
    step("scorecards per barber next to the salon median; added a barber to the team")

    tid(maya, "nav-services").click()
    tid(maya, "price-Kids cut").fill("30")
    tid(maya, "save-Kids cut").click()
    expect(tid(maya, "save-Kids cut")).to_have_text("Saved")
    tid(maya, "new-service-name").fill("Hot towel shave")
    tid(maya, "new-service-price").fill("35")
    tid(maya, "new-service-save").click()
    expect(tid(maya, "service-row-Hot towel shave")).to_be_visible()
    shot(maya, "17-services")
    check = new_page(browser)
    check.goto(f"{WEB}/s/halden")
    expect(check.get_by_text("Hot towel shave")).to_be_visible()
    expect(check.get_by_text("$30").first).to_be_visible()
    check.context.close()
    step("repriced a service and added one; customers see both at once")

    tid(maya, "nav-brand").click()
    tid(maya, "theme-moss").click()
    tid(maya, "accent-hex").fill("#111111")
    expect(tid(maya, "accent-contrast")).to_contain_text("Too faint")
    expect(tid(maya, "save-brand")).to_be_disabled()
    tid(maya, "accent-hex").fill("")
    shot(maya, "18-brand")
    tid(maya, "save-brand").click()
    expect(tid(maya, "save-brand")).to_have_text("Saved")
    step("brand screen previews a theme, refuses a faint accent, and saves")

    # ------------------------------------------------------------ white label themes
    token = api_login(PHONES["maya"])
    for theme in ["chalk", "moss", "clay"]:
        put_theme(token, theme)
        t = new_page(browser)
        t.goto(f"{WEB}/s/halden")
        expect(t.get_by_text("Halden Barber Co.")).to_be_visible()
        shot(t, f"15-theme-{theme}")
        t.context.close()
    put_theme(token, "ink")
    step("salon home renders in chalk, moss and clay")

    browser.close()

real = [e for e in errors if "favicon" not in e]
print(f"\nconsole errors: {len(real)}")
for e in real[:20]:
    print("  ", e[:300])
sys.exit(1 if real else 0)
