import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTx } from "../src/db.js";
import { AppError } from "../src/errors.js";
import { eraseDeleted } from "../src/services/account.js";
import { dayBeforeAt, dispatchTexts, queueText, twoHoursAt } from "../src/services/reminders.js";
import { admin, app, call, DEMO, ids, key, login, nextWeekday, pool } from "./helpers.js";

const P = DEMO.phones;
const H = "/v1/salons/halden";
const I = "/v1/salons/idris-cuts";
let S: Awaited<ReturnType<typeof ids>>;
let sam: string, lena: string, maya: string, idris: string, tomas: string, boss: string;
let desk: string, manager: string, bare: string;

/** A new sign-in, not the cached one. */
async function signIn(phone: string, extra: object = {}) {
  const start = await call("POST", "/v1/auth/otp/start", undefined, { phone });
  const r = await call("POST", "/v1/auth/otp/verify", undefined, { phone, code: start.body.devCode, ...extra });
  expect(r.status).toBe(200);
  return r.body as { accessToken: string; refreshToken: string; user: { id: string } };
}
const q = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
const tenant = async (slug: string) => (await q("SELECT id FROM tenant WHERE slug = $1", [slug]))[0].id as string;
const userId = async (phone: string) => (await q("SELECT id FROM app_user WHERE phone = $1", [phone]))[0].id as string;

beforeAll(async () => {
  S = await ids();
  [sam, lena, maya, idris, tomas, boss] = await Promise.all([P.sam, P.lena, P.owner, P.idris, P.tomas, P.platform].map(login));
  for (const [name, phone, role, grants] of [
    ["Jo Bell", "+15550200001", "desk", []],
    ["Nour Aziz", "+15550200002", "admin", ["team"]],
    ["Ben Low", "+15550200003", "admin", []],
  ] as const) {
    expect((await call("POST", `${H}/access`, maya, { name, phone, role, grants })).status).toBe(201);
  }
  [desk, manager, bare] = await Promise.all(["+15550200001", "+15550200002", "+15550200003"].map(login));
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await admin.end();
});

describe("me", () => {
  it("returns the account, switches and grants per salon", async () => {
    const me = (await call("GET", "/v1/me", idris)).body;
    expect(me.user).toMatchObject({ name: "Idris Mensah", phone: P.idris, email: null, language: "en", platformOwner: false });
    expect(me.user.notify).toEqual({ dayBefore: true, twoHours: true, late: true, rate: true, news: false });
    const by = Object.fromEntries(me.memberships.map((m: any) => [m.slug, m]));
    expect(by.halden).toMatchObject({ role: "barber", grants: [] });
    expect(by["idris-cuts"].grants).toHaveLength(9);
    expect((await call("GET", "/v1/me", manager)).body.memberships).toEqual([{ slug: "halden", name: "Halden Barber Co.", kind: "salon", role: "admin", grants: ["team"] }]);
    expect((await call("GET", "/v1/me")).status).toBe(401);
  });

  it("changes one thing and keeps the rest", async () => {
    const r = await call("PATCH", "/v1/me", lena, { name: "Lena P. Park", email: "lena@example.com", notify: { news: true } });
    expect(r.body.user).toMatchObject({ name: "Lena P. Park", email: "lena@example.com", notify: { dayBefore: true, news: true } });
    expect((await q("SELECT name FROM customer WHERE user_id = $1", [r.body.user.id]))[0].name).toBe("Lena P. Park");
    expect((await call("PATCH", "/v1/me", sam, { email: "LENA@example.com" })).body.code).toBe("email_taken");
    expect((await call("PATCH", "/v1/me", sam, { email: "nope" })).status).toBe(400);
    expect((await call("PATCH", "/v1/me", sam, { name: "  " })).status).toBe(400);
    expect((await call("PATCH", "/v1/me", lena, { email: null, notify: { news: false } })).body.user.email).toBeNull();
  });
});

describe("sessions", () => {
  const phone = "+15550300001";
  it("keeps one session through a refresh and lists devices", async () => {
    const a = await signIn(phone, { name: "Two Phones", device: "Android phone" });
    const b = await signIn(phone, { device: "Chrome on a laptop" });
    const before = (await call("GET", "/v1/me/sessions", a.accessToken)).body.sessions;
    expect(before.map((s: any) => [s.device, s.current])).toEqual([["Android phone", true], ["Chrome on a laptop", false]]);
    await admin.query("UPDATE refresh_token SET last_seen_at = now() - interval '2 days', created_at = now() - interval '3 days' WHERE session_id = $1", [before[0].id]);
    const a2 = (await call("POST", "/v1/auth/refresh", undefined, { refreshToken: a.refreshToken })).body;
    const after = (await call("GET", "/v1/me/sessions", a2.accessToken)).body.sessions;
    expect(after).toHaveLength(2);
    expect(after[0]).toMatchObject({ id: before[0].id, device: "Android phone", current: true });
    expect(Date.now() - Date.parse(after[0].lastSeenAt)).toBeLessThan(60_000);
    expect(Date.now() - Date.parse(after[0].signedInAt)).toBeGreaterThan(2 * 86_400_000);

    // The old token again: this session ends, the other device stays.
    expect((await call("POST", "/v1/auth/refresh", undefined, { refreshToken: a.refreshToken })).status).toBe(401);
    expect((await call("POST", "/v1/auth/refresh", undefined, { refreshToken: a2.refreshToken })).status).toBe(401);
    expect((await call("GET", "/v1/me", a2.accessToken)).status).toBe(401);
    expect((await call("POST", "/v1/auth/refresh", undefined, { refreshToken: b.refreshToken })).status).toBe(200);
  });

  it("the same refresh token sent twice at once never leaves a live session", async () => {
    const a = await signIn(phone);
    const rs = await Promise.all([1, 2, 3].map(() => call("POST", "/v1/auth/refresh", undefined, { refreshToken: a.refreshToken })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    const win = rs.find((r) => r.status === 200)!.body.refreshToken;
    expect((await call("POST", "/v1/auth/refresh", undefined, { refreshToken: win })).status).toBe(401);
  });

  it("ends one device, only your own, and signs out everywhere", async () => {
    const a = await signIn(phone);
    const b = await signIn(phone, { device: "Old tablet" });
    const old = (await call("GET", "/v1/me/sessions", a.accessToken)).body.sessions.find((s: any) => s.device === "Old tablet");
    expect((await call("DELETE", `/v1/me/sessions/${old.id}`, sam)).status).toBe(404);
    expect((await call("DELETE", `/v1/me/sessions/${old.id}`, a.accessToken)).status).toBe(200);
    expect((await call("POST", "/v1/auth/refresh", undefined, { refreshToken: b.refreshToken })).status).toBe(401);
    expect((await call("POST", "/v1/me/sign-out-everywhere", a.accessToken, {})).body).toEqual({ ok: true });
    expect((await call("GET", "/v1/me/sessions", a.accessToken)).status).toBe(401);
    expect((await call("POST", "/v1/auth/refresh", undefined, { refreshToken: a.refreshToken })).status).toBe(401);
  });

  it("logout needs no access token and never errors on an unknown one", async () => {
    const a = await signIn("+15550300008");
    expect((await call("POST", "/v1/auth/logout", undefined, { refreshToken: a.refreshToken })).body).toEqual({ ok: true });
    expect((await call("POST", "/v1/auth/refresh", undefined, { refreshToken: a.refreshToken })).status).toBe(401);
    for (const body of [{ refreshToken: "never-seen-this-token-before" }, { refreshToken: 5 }, {}, undefined]) {
      expect(await call("POST", "/v1/auth/logout", undefined, body)).toEqual({ status: 200, body: { ok: true } });
    }
  });

  it("many guesses at once still stop at five", async () => {
    const start = await call("POST", "/v1/auth/otp/start", undefined, { phone: "+15550300009" });
    const wrong = start.body.devCode === "000000" ? "111111" : "000000";
    await Promise.all(Array.from({ length: 12 }, () => call("POST", "/v1/auth/otp/verify", undefined, { phone: "+15550300009", code: wrong })));
    expect((await call("POST", "/v1/auth/otp/verify", undefined, { phone: "+15550300009", code: start.body.devCode })).status).toBe(401);
  });
});

/** A confirmed visit at Halden on the given day. */
async function book(token: string, time: string, date = nextWeekday(4), barber = "Tomas") {
  const start = DateTime.fromISO(`${date}T${time}`, { zone: DEMO.zone }).toUTC().toISO();
  const hold = await call("POST", `${H}/appointments`, token, { serviceIds: [S.services["halden:Cut"]], staff: S.staff[`halden:${barber}`], start, idempotencyKey: key() });
  expect(hold.status, JSON.stringify(hold.body)).toBe(201);
  expect((await call("POST", `${H}/appointments/${hold.body.id}/confirm`, token)).status).toBe(200);
  return hold.body.id as string;
}

describe("delete account", () => {
  it("cancels visits, ends sessions, and signing in undoes it", async () => {
    const phone = "+15550300002";
    const a = await signIn(phone, { name: "Omar  Said" });
    const visit = await book(a.accessToken, "12:00");
    expect((await call("DELETE", "/v1/me", a.accessToken, { confirmName: "Omar" })).body.code).toBe("name_mismatch");
    const r = await call("DELETE", "/v1/me", a.accessToken, { confirmName: "omar said" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(Math.round((Date.parse(r.body.undoUntil) - Date.now()) / 86_400_000)).toBe(30);
    expect((await q("SELECT status FROM appointment WHERE id = $1", [visit]))[0].status).toBe("cancelled");
    expect((await call("GET", "/v1/me", a.accessToken)).status).toBe(401);
    expect((await call("POST", "/v1/auth/refresh", undefined, { refreshToken: a.refreshToken })).status).toBe(401);
    const back = await signIn(phone);
    expect(back.user.id).toBe(a.user.id);
    expect((await call("GET", "/v1/me", back.accessToken)).body.user.name).toBe("Omar  Said");
  });

  it("removes personal details after 30 days, and the number starts fresh", async () => {
    const phone = "+15550300003";
    const a = await signIn(phone, { name: "Gone Soon" });
    const visit = await book(a.accessToken, "12:45");
    await call("DELETE", "/v1/me", a.accessToken, { confirmName: "Gone Soon" });
    await eraseDeleted(pool);
    expect((await q("SELECT name FROM app_user WHERE id = $1", [a.user.id]))[0].name).toBe("Gone Soon");
    await admin.query("UPDATE app_user SET deleted_at = now() - interval '31 days' WHERE id = $1", [a.user.id]);
    const b = await signIn(phone);
    expect(b.user.id).not.toBe(a.user.id);
    await eraseDeleted(pool);
    expect((await q("SELECT name, phone FROM app_user WHERE id = $1", [a.user.id]))[0]).toEqual({ name: "", phone: null });
    const c = await q("SELECT c.name, c.phone, c.user_id, a.total_minor FROM appointment a JOIN customer c ON c.id = a.customer_id WHERE a.id = $1", [visit]);
    expect(c[0]).toEqual({ name: "Deleted", phone: null, user_id: null, total_minor: 3800 });
  });

  it("refuses the only owner and a barber with visits ahead", async () => {
    expect((await call("DELETE", "/v1/me", maya, { confirmName: "Maya Halden" })).body.code).toBe("owns_salon");
    const id = await book(lena, "13:30");
    expect((await call("DELETE", "/v1/me", tomas, { confirmName: "Tomas Varga" })).body.code).toBe("has_bookings");
    await call("POST", `${H}/appointments/${id}/cancel`, lena);
  });

  it("switches a barber's chair off, and back on when he returns", async () => {
    const a = await signIn(P.rafael);
    const chair = S.staff["halden:Rafael"];
    expect((await call("DELETE", "/v1/me", a.accessToken, { confirmName: "Rafael Ortiz" })).status).toBe(200);
    expect((await q("SELECT active FROM staff WHERE id = $1", [chair]))[0].active).toBe(false);
    await signIn(P.rafael);
    expect((await q("SELECT active FROM staff WHERE id = $1", [chair]))[0].active).toBe(true);
    // The owner switched this one off, so coming back does not switch it on.
    const b = await signIn(P.rafael);
    expect((await call("PATCH", `${H}/team/${chair}`, maya, { active: false })).status).toBe(200);
    await call("DELETE", "/v1/me", b.accessToken, { confirmName: "Rafael Ortiz" });
    await signIn(P.rafael);
    expect((await q("SELECT active FROM staff WHERE id = $1", [chair]))[0].active).toBe(false);
    await call("PATCH", `${H}/team/${chair}`, maya, { active: true });
  });
});

describe("open a salon", () => {
  const body = (over: object = {}) => ({
    kind: "salon", name: "North Chair", slug: "north-chair", address: "1 Main St", timezone: "Europe/Berlin", currency: "EUR", alsoBarber: false,
    hours: [{ weekday: 1, opens: "09:00", closes: "18:00" }], services: [{ name: "Cut", kind: "main", durationMin: 30, priceMinor: 3000 }], ...over,
  });
  it("checks a name and suggests a free one", async () => {
    expect((await call("GET", "/v1/slugs/halden")).body).toEqual({ slug: "halden", free: false, suggestion: "halden-2" });
    expect((await call("GET", `/v1/slugs/${encodeURIComponent("Café Barber!")}`)).body).toEqual({ slug: "cafe-barber", free: true, suggestion: null });
    expect((await call("GET", "/v1/slugs/x")).body).toMatchObject({ free: false, suggestion: null });
  });
  it("opens a shop and a one-person shop that can be booked", async () => {
    const me = (await signIn("+15550300010", { name: "Nina Voss" })).accessToken;
    expect((await call("POST", "/v1/salons", undefined, body())).status).toBe(401);
    expect((await call("POST", "/v1/salons", me, body())).body).toEqual({ slug: "north-chair" });
    expect((await call("POST", "/v1/salons", me, body())).body.code).toBe("slug_taken");
    expect((await call("GET", "/v1/salons/north-chair/setup", me)).body).toMatchObject({ name: "North Chair", currency: "EUR", counts: { services: 1, barbers: 0, customers: 0 } });
    expect((await call("POST", "/v1/salons", me, body({ kind: "solo", slug: "nina" }))).status).toBe(201);
    let monday = DateTime.now().setZone("Europe/Berlin").plus({ days: 2 });
    while (monday.weekday !== 1) monday = monday.plus({ days: 1 });
    const cut = (await call("GET", "/v1/salons/nina/services")).body.services[0].id;
    const slots = (await call("GET", `/v1/salons/nina/availability?date=${monday.toISODate()}&serviceIds=${cut}`)).body.options;
    expect(slots[0]).toMatchObject({ staffName: "Nina Voss" });
    expect(slots[0].slots.length).toBeGreaterThan(5);
    for (const [bad, code] of [
      [{ timezone: "Mars/Base" }, "invalid_timezone"], [{ currency: "ZZZ" }, "invalid_currency"], [{ slug: "Bad Slug" }, "invalid_slug"],
      [{ hours: [{ weekday: 1, opens: "18:00", closes: "09:00" }] }, "invalid_hours"],
      [{ hours: [{ weekday: 1, opens: "09:00", closes: "13:00" }, { weekday: 1, opens: "12:00", closes: "18:00" }] }, "invalid_hours"],
    ] as const) expect((await call("POST", "/v1/salons", me, body({ slug: "other", ...bad }))).body.code).toBe(code);
  });
  it("stops at five per person, also when sent at once", async () => {
    const me = (await signIn("+15550300011", { name: "Many" })).accessToken;
    const rs = await Promise.all(Array.from({ length: 7 }, (_, i) => call("POST", "/v1/salons", me, body({ slug: `many-${i}` }))));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(5);
    expect(rs.filter((r) => r.body.code === "too_many_salons")).toHaveLength(2);
  });
});

describe("setup", () => {
  it("the owner changes the shop, an admin only hours and closures", async () => {
    const r = await call("PATCH", `${H}/setup`, maya, { address: "215 Avenue B", cashFloatMinor: 12000, tax: { label: "VAT", bps: 500 } });
    expect(r.body).toMatchObject({ address: "215 Avenue B", cashFloatMinor: 12000, tax: { label: "VAT", bps: 500, number: "" }, name: "Halden Barber Co." });
    expect((await call("PATCH", `${H}/setup`, bare, { name: "Mine now" })).status).toBe(403);
    expect((await call("GET", `${H}/setup`, bare)).status).toBe(200);
    for (const who of [desk, tomas, sam]) {
      expect((await call("GET", `${H}/setup`, who)).status).toBe(403);
      expect((await call("PUT", `${H}/setup/hours`, who, { hours: [] })).status).toBe(403);
      expect((await call("POST", `${H}/closures`, who, { from: "2030-01-01", to: "2030-01-01", reason: "" })).status).toBe(403);
    }
    expect((await call("GET", `${H}/setup`)).status).toBe(401);
  });
  it("replaces the week", async () => {
    const old = (await call("GET", `${H}/setup`, maya)).body.hours;
    const split = [{ weekday: 1, opens: "09:00", closes: "13:00" }, { weekday: 1, opens: "14:00", closes: "24:00" }];
    expect((await call("PUT", `${H}/setup/hours`, maya, { hours: split })).body.hours).toEqual(split);
    expect((await call("PUT", `${H}/setup/hours`, maya, { hours: old })).body.hours).toEqual(old);
  });
  it("closes whole local days, both ends included, and opens them again", async () => {
    const day = nextWeekday(3, 20);
    const cut = S.services["halden:Cut"];
    const open = async () => (await call("GET", `${H}/availability?date=${day}&serviceIds=${cut}`)).body.options.flatMap((o: any) => o.slots).length;
    expect(await open()).toBeGreaterThan(0);
    const r = await call("POST", `${H}/closures`, bare, { from: day, to: day, reason: "Painting" });
    expect(r.status).toBe(201);
    const c = r.body.closures.find((x: any) => x.reason === "Painting");
    expect(c).toMatchObject({ from: day, to: day });
    expect(await open()).toBe(0);
    expect((await call("DELETE", `${I}/closures/${c.id}`, idris)).status).toBe(404);
    expect((await call("DELETE", `${H}/closures/${c.id}`, maya)).status).toBe(200);
    expect(await open()).toBeGreaterThan(0);
    expect((await call("POST", `${H}/closures`, maya, { from: "2020-01-01", to: "2020-01-02", reason: "" })).body.code).toBe("in_the_past");
    expect((await call("POST", `${H}/closures`, maya, { from: day, to: "2020-01-02", reason: "" })).body.code).toBe("invalid_range");
  });
});

describe("my chair", () => {
  it("a barber sets his own week inside the opening hours", async () => {
    const mine = (await call("GET", `${H}/my-chair`, tomas)).body;
    expect(mine).toMatchObject({ staffId: S.staff["halden:Tomas"], name: "Tomas", home: null });
    expect((await call("PUT", `${H}/my-chair/hours`, tomas, { hours: [{ weekday: 1, from: "08:00", to: "12:00" }] })).body.code).toBe("outside_opening_hours");
    expect((await call("PUT", `${H}/my-chair/hours`, tomas, { hours: [{ weekday: 7, from: "11:00", to: "12:00" }] })).body.code).toBe("outside_opening_hours");
    const week = [{ weekday: 1, from: "10:00", to: "12:00" }, { weekday: 1, from: "13:00", to: "19:00" }];
    expect((await call("PUT", `${H}/my-chair/hours`, tomas, { hours: week })).body.hours).toEqual(week);
    await call("PUT", `${H}/my-chair/hours`, tomas, { hours: mine.hours });
    for (const who of [sam, desk, maya]) expect((await call("GET", `${H}/my-chair`, who)).status).toBe(403);
    expect((await call("GET", `${I}/my-chair`, tomas)).status).toBe(403);
  });
  it("turns home visits on and off", async () => {
    const home = { enabled: true, radiusKm: 5, calloutFeeMinor: 1000, minOrderMinor: 0, travelMin: 20, autoAccept: false, lat: 40.7, lng: -73.9, hours: [{ weekday: 2, opens: "18:00", closes: "21:00" }] };
    expect((await call("PUT", `${H}/my-chair/home`, tomas, { ...home, hours: [] })).body.code).toBe("invalid_hours");
    expect((await call("PUT", `${H}/my-chair/home`, tomas, home)).body.home).toEqual(home);
    expect((await call("PUT", `${H}/my-chair/home`, tomas, { ...home, enabled: false })).body.home.enabled).toBe(false);
  });
});

describe("time off", () => {
  it("a barber asks, someone with the team grant answers", async () => {
    const day = nextWeekday(4, 9);
    const visit = await book(sam, "14:00", day);
    const r = await call("POST", `${H}/time-off`, tomas, { from: day, to: day, kind: "leave", reason: "Wedding" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: "requested", allDay: true, from: day, to: day, staffName: "Tomas", bookings: 1 });
    expect((await call("POST", `${H}/time-off`, tomas, { from: day, to: day, kind: "leave" })).body.code).toBe("already_asked");
    const path = `${H}/time-off/${r.body.id}`;
    for (const who of [tomas, idris, bare, desk, sam]) expect((await call("POST", `${path}/approve`, who)).status).toBe(403);
    for (const who of [idris, bare]) expect((await call("DELETE", path, who)).status, "not his").toBeGreaterThanOrEqual(403);
    expect((await call("GET", `${H}/time-off`, idris)).body.items).toEqual([]);
    expect((await call("GET", `${H}/time-off`, sam)).status).toBe(403);
    expect((await call("GET", `${H}/time-off`, maya)).body.items).toHaveLength(1);
    expect((await call("POST", `${I}/time-off/${r.body.id}/approve`, idris)).status).toBe(404);
    expect((await call("POST", `${path}/approve`, manager)).body.status).toBe("approved");
    expect((await call("POST", `${path}/reject`, maya)).body.code).toBe("already_answered");
    expect((await call("DELETE", path, tomas)).body).toEqual({ ok: true });
    await call("POST", `${H}/appointments/${visit}/cancel`, sam);
  });
  it("a manager's own entry is approved at once, for any barber", async () => {
    const from = DateTime.now().plus({ days: 12 }).startOf("hour");
    const span = { from: from.toUTC().toISO(), to: from.plus({ hours: 2 }).toUTC().toISO(), kind: "break" };
    const r = await call("POST", `${H}/time-off`, maya, { ...span, staffId: S.staff["halden:Kenji"] });
    expect(r.body).toMatchObject({ status: "approved", allDay: false, from: span.from, to: span.to });
    expect((await call("POST", `${H}/time-off`, bare, { ...span, staffId: S.staff["halden:Kenji"] })).status).toBe(403);
    expect((await call("POST", `${H}/time-off`, tomas, { ...span, staffId: S.staff["halden:Kenji"] })).status).toBe(403);
    expect((await call("POST", `${H}/time-off`, maya, { ...span, staffId: S.staff["idris-cuts:Idris"] })).status).toBe(404);
    expect((await call("DELETE", `${H}/time-off/${r.body.id}`, maya)).status).toBe(200);
  });
});

describe("access", () => {
  const find = (r: any, name: string) => r.body.people.find((p: any) => p.name === name);
  it("only the owner sees and changes it", async () => {
    const list = await call("GET", `${H}/access`, maya);
    expect(list.body.grants).toHaveLength(9);
    expect(find(list, "Maya Halden")).toMatchObject({ role: "owner", you: true });
    const jo = find(list, "Jo Bell");
    for (const who of [manager, bare, desk, tomas, sam]) {
      expect((await call("GET", `${H}/access`, who)).status).toBe(403);
      expect((await call("POST", `${H}/access`, who, { name: "X", phone: "+15550209999", role: "admin", grants: ["reports"] })).status).toBe(403);
      expect((await call("PATCH", `${H}/access/${jo.membershipId}`, who, { grants: ["reports"] })).status).toBe(403);
      expect((await call("DELETE", `${H}/access/${jo.membershipId}`, who)).status).toBe(403);
    }
    expect((await call("PATCH", `${I}/access/${jo.membershipId}`, idris, { grants: ["reports"] })).status).toBe(404);
  });
  it("grants work at once and stop at once", async () => {
    const jo = find(await call("GET", `${H}/access`, maya), "Jo Bell");
    expect(find(await call("PATCH", `${H}/access/${jo.membershipId}`, maya, { grants: ["team"] }), "Jo Bell").grants).toEqual(["team"]);
    expect((await call("GET", "/v1/me", desk)).body.memberships[0].grants).toEqual(["team"]);
    expect((await call("PATCH", `${H}/access/${jo.membershipId}`, maya, { grants: ["everything"] })).status).toBe(400);
    const gone = await call("DELETE", `${H}/access/${jo.membershipId}`, maya);
    expect(find(gone, "Jo Bell")).toBeUndefined();
    expect((await call("GET", `${H}/customers`, desk)).status).toBe(403);
    expect((await call("POST", `${H}/access`, maya, { name: "Jo Bell", phone: "+1 555 020 0001", role: "desk", grants: [] })).status).toBe(201);
    expect((await call("GET", `${H}/customers`, desk)).status).toBe(200);
  });
  it("the last owner stays, and a barber keeps his chair", async () => {
    const list = await call("GET", `${H}/access`, maya);
    const owner = find(list, "Maya Halden").membershipId;
    expect((await call("DELETE", `${H}/access/${owner}`, maya)).body.code).toBe("last_owner");
    expect((await call("PATCH", `${H}/access/${owner}`, maya, { role: "desk" })).body.code).toBe("last_owner");
    expect((await call("DELETE", `${H}/access/${find(list, "Tomas Varga").membershipId}`, maya)).status).toBe(404);
    const up = await call("POST", `${H}/access`, maya, { name: "Kenji", phone: P.kenji, role: "admin", grants: ["closing"] });
    const kenji = find(up, "Kenji Mori");
    expect(kenji).toMatchObject({ role: "admin", grants: ["closing"] });
    expect((await call("GET", `${H}/my-chair`, await login(P.kenji))).status).toBe(200);
    expect(find(await call("DELETE", `${H}/access/${kenji.membershipId}`, maya), "Kenji Mori")).toMatchObject({ role: "barber", grants: [] });
  });
});

describe("customers", () => {
  it("the shop sees everyone, a barber those he served, a customer nobody", async () => {
    const all = (await call("GET", `${H}/customers?limit=200`, desk)).body.customers;
    expect(all.map((c: any) => c.name)).toEqual(expect.arrayContaining(["Sam Reyes", "Omar K."]));
    expect((await call("GET", `${H}/customers`, sam)).status).toBe(403);
    expect((await call("GET", `${H}/customers`)).status).toBe(401);
    const mine = (await call("GET", `${H}/customers?limit=200`, tomas)).body.customers;
    const served = await q("SELECT DISTINCT customer_id FROM appointment WHERE staff_id = $1 AND status = 'completed'", [S.staff["halden:Tomas"]]);
    expect(mine.map((c: any) => c.id).sort()).toEqual(served.map((r) => r.customer_id).sort());
    expect((await call("GET", `${I}/customers`, idris)).body.customers).toEqual([]);
    expect((await call("GET", `${I}/customers`, maya)).status).toBe(403);
    expect((await call("GET", `${H}/customers?q=reyes`, desk)).body.customers).toHaveLength(1);
    expect((await call("GET", `${H}/customers?q=${encodeURIComponent("%")}`, desk)).body.customers).toEqual([]);
    expect((await call("GET", `${H}/customers?q=555010-0021`, desk)).body.customers[0].name).toBe("Sam Reyes");
  });
  it("imports good rows, says why others are refused, and signs nobody up", async () => {
    const rows = [
      { name: "Ali Naser", phone: "+971 50 123-4567" }, { name: "Ali again", phone: "00971501234567" }, { name: "Sam", phone: P.sam },
      { name: "", phone: "+15550400001" }, { name: "No Phone" }, { name: "Local", phone: "050 123 4567" }, { name: "Short", phone: "+12" }, null, { name: "Bo", phone: "+15550400002", news: true },
    ];
    for (const who of [desk, tomas, sam]) expect((await call("POST", `${H}/customers/import`, who, { rows })).status).toBe(403);
    const r = await call("POST", `${H}/customers/import`, bare, { rows });
    expect(r.body).toMatchObject({ added: 2, doubles: 2 });
    expect(r.body.invalid).toEqual([
      { row: 4, reason: "No name" }, { row: 5, reason: "No phone number" }, { row: 6, reason: expect.stringContaining("country code") },
      { row: 7, reason: "This is not a phone number" }, { row: 8, reason: "No name" },
    ]);
    expect(await q("SELECT user_id FROM customer WHERE phone = ANY($1)", [["+971501234567", "+15550400002"]])).toEqual([{ user_id: null }, { user_id: null }]);
    expect(await q("SELECT 1 FROM app_user WHERE phone = '+15550400002'")).toEqual([]);
    expect(await q("SELECT 1 FROM app_user WHERE (notify_prefs->>'news')::boolean")).toEqual([]);
    expect((await call("GET", `${I}/customers?q=Naser`, idris)).body.customers).toEqual([]);
    expect((await call("POST", `${H}/customers/import`, bare, { rows })).body).toMatchObject({ added: 0, doubles: 4 });
    expect((await call("POST", `${H}/customers/import`, maya, { rows: Array(2001).fill(rows[0]) })).status).toBe(400);
  });
});

describe("platform", () => {
  it("shows salons without money, and can switch one off", async () => {
    for (const who of [maya, sam]) {
      expect((await call("GET", "/v1/platform/salons", who)).status).toBe(403);
      expect((await call("POST", "/v1/platform/salons/halden/status", who, { status: "suspended" })).status).toBe(403);
    }
    const r = await call("GET", "/v1/platform/salons", boss);
    expect(r.body.salons.find((s: any) => s.slug === "halden")).toEqual({
      slug: "halden", name: "Halden Barber Co.", kind: "salon", status: "active", chairs: 4, createdAt: expect.any(String), lastClosed: null, lastClosedAt: null,
    });
    expect((await call("POST", "/v1/platform/salons/idris-cuts/status", boss, { status: "suspended" })).body.status).toBe("suspended");
    expect((await call("GET", I)).status).toBe(404);
    await call("POST", "/v1/platform/salons/idris-cuts/status", boss, { status: "active" });
    expect((await call("GET", I)).status).toBe(200);
    expect((await call("GET", H, boss)).status).toBe(200);
    expect((await call("GET", `${H}/customers`, boss)).status).toBe(403);
  });
});

describe("texts", () => {
  const zone = DEMO.zone;
  const at = (day: string, time: string) => DateTime.fromISO(`${day}T${time}`, { zone });
  /** Send at a chosen moment and return the texts to one number. */
  const run = async (when: DateTime, to = P.sam) => {
    const out: string[] = [];
    await dispatchTexts(pool, { now: when.toJSDate(), send: async (phone, body) => void (phone === to && out.push(body)) });
    return out;
  };

  it("times reminders around the quiet hours", () => {
    const hm = (d: DateTime) => d.toFormat("dd HH:mm");
    expect(hm(dayBeforeAt(at("2026-03-12", "15:00")))).toBe("11 15:00");
    expect(hm(dayBeforeAt(at("2026-03-12", "07:00")))).toBe("10 20:30");
    expect(hm(dayBeforeAt(at("2026-03-12", "22:00")))).toBe("11 20:30");
    expect(hm(twoHoursAt(at("2026-03-12", "15:00")))).toBe("12 13:00");
    expect(hm(twoHoursAt(at("2026-03-12", "09:00")))).toBe("12 08:00");
    expect(hm(twoHoursAt(at("2026-03-12", "23:30")))).toBe("12 20:30");
  });

  it("sends each reminder once, also from two servers", async () => {
    const day = nextWeekday(2, 4);
    const id = await book(sam, "15:00", day);
    const eve = at(day, "15:00").minus({ days: 1 });
    expect(await run(eve.minus({ minutes: 5 }))).toEqual([]);
    const both = await Promise.all([run(eve.plus({ minutes: 1 })), run(eve.plus({ minutes: 1 })), run(eve.plus({ minutes: 1 }))]);
    expect(both.flat()).toEqual([expect.stringMatching(/^Halden Barber Co\.: see you tomorrow at 3:00 PM with Tomas\./)]);
    expect(await run(eve.plus({ minutes: 10 }))).toEqual([]);
    expect(await run(at(day, "13:01"))).toEqual([expect.stringMatching(/your visit with Tomas is at 3:00 PM\. 215 Avenue B\./)]);
    expect(await run(at(day, "13:05"))).toEqual([]);
    await call("POST", `${H}/appointments/${id}/cancel`, sam);
  });

  it("respects the switches, a cancelled visit and a moved one", async () => {
    const day = nextWeekday(3, 5);
    const eve = at(day, "15:00").minus({ days: 1 }).plus({ minutes: 1 });
    await call("PATCH", "/v1/me", sam, { notify: { dayBefore: false } });
    const id = await book(sam, "15:00", day);
    expect(await run(eve)).toEqual([]);
    await call("PATCH", "/v1/me", sam, { notify: { dayBefore: true } });
    expect(await run(eve)).toHaveLength(1);
    const moved = await call("POST", `${H}/appointments/${id}/reschedule`, sam, { start: at(day, "16:00").toUTC().toISO() });
    expect(moved.status).toBe(200);
    expect(await run(at(day, "16:00").minus({ days: 1 }).plus({ minutes: 1 }))).toEqual([expect.stringContaining("4:00 PM")]);
    await call("POST", `${H}/appointments/${id}/cancel`, sam);
    expect(await run(at(day, "14:01"))).toEqual([]);
  });

  it("asks for a rating once, an hour after, not at night", async () => {
    const day = nextWeekday(4, 6);
    const id = await book(sam, "17:00", day);
    await admin.query("UPDATE appointment SET status = 'completed' WHERE id = $1", [id]);
    expect(await run(at(day, "18:00"))).toEqual([]);
    expect(await run(at(day, "22:00"))).toEqual([]);
    const next = at(day, "08:01").plus({ days: 1 });
    expect(await run(next)).toEqual([expect.stringContaining("how was your visit with Tomas?")]);
    expect(await run(next.plus({ minutes: 1 }))).toEqual([]);
    await admin.query("DELETE FROM appointment WHERE id = $1", [id]);
  });

  it("delivers what other parts queue: held at night, urgent at once, late ones dropped", async () => {
    const t = await tenant("halden");
    const sender = await userId(P.sam);
    const night = DateTime.now().setZone(zone).plus({ days: 40 }).set({ hour: 23, minute: 0 });
    const to = "+15550400077";
    await withTx(pool, { tenantId: t, userId: null }, async (db) => {
      const old = night.minus({ hours: 1 }).toJSDate();
      await queueText(db, t, { phone: to, template: "gift", text: "calm" }, old);
      await queueText(db, t, { phone: to, template: "gift", text: "stale", expiresAt: night.minus({ minutes: 1 }).toJSDate() }, old);
      await queueText(db, t, { userId: sender, template: "promo", text: "news", pref: "news" }, old);
      expect(await queueText(db, t, { phone: to, template: "gift", text: "a", once: "k", anytime: true }, old)).toBe(true);
      expect(await queueText(db, t, { phone: to, template: "gift", text: "b", once: "k", anytime: true }, old)).toBe(false);
      await db.query("INSERT INTO notification (tenant_id, channel, template, payload, send_at) VALUES ($1, 'sms', 'text_line', $2, $3)", [t, JSON.stringify({ to, body: "you are next" }), old]);
    });
    expect((await run(night, to)).sort()).toEqual(["a", "you are next"]);
    expect(await run(night.plus({ hours: 8 }), to)).toEqual([]);
    expect(await run(night.plus({ hours: 9, minutes: 1 }), to)).toEqual(["calm"]);
    expect(await run(night.plus({ hours: 9, minutes: 2 }))).toEqual([]);
    expect((await q("SELECT payload->>'text' AS text, status FROM notification WHERE payload->>'text' IN ('stale','news') ORDER BY 1"))).toEqual([
      { text: "news", status: "cancelled" }, { text: "stale", status: "cancelled" },
    ]);
  });

  it("tries again only when the provider said it was busy", async () => {
    const t = await tenant("halden");
    const noon = DateTime.now().setZone(zone).plus({ days: 50 }).set({ hour: 12, minute: 0 });
    await withTx(pool, { tenantId: t, userId: null }, async (db) => {
      for (const text of ["busy", "broken"]) await queueText(db, t, { phone: "+15550400078", template: "gift", text }, noon.toJSDate());
    });
    const tries: string[] = [];
    const send = async (_: string, body: string) => {
      tries.push(body);
      throw new AppError(502, body === "busy" ? "sms_busy" : "sms_failed", "no");
    };
    for (const min of [0, 1, 6, 12, 18]) await dispatchTexts(pool, { now: noon.plus({ minutes: min }).toJSDate(), send });
    expect(tries.sort()).toEqual(["broken", "busy", "busy", "busy"]);
    expect(await q("SELECT DISTINCT status FROM notification WHERE payload->>'phone' = '+15550400078'")).toEqual([{ status: "failed" }]);
  });
});

describe("short breaks", () => {
  it("a barber's own short break in empty time counts at once, a long or busy one waits for the shop", async () => {
    const day = DateTime.now().setZone(DEMO.zone).plus({ days: 40 }).startOf("day");
    const at = (h: number, m = 0) => day.set({ hour: h, minute: m }).toUTC().toISO();
    const ask = (from: string | null, to: string | null) => call("POST", `${H}/time-off`, tomas, { from, to, kind: "break" });
    expect((await ask(at(13), at(13, 45))).body.status).toBe("approved");
    expect((await ask(at(15), at(16, 30))).body.status).toBe("requested");
    // 45 minutes are gone, so another hour would pass the 90 a day.
    expect((await ask(at(17), at(18))).body.status).toBe("requested");
  });
});
