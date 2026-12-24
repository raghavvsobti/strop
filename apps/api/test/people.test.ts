import { type Interval, localInstant, MINUTE } from "@strop/domain";
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadTenant } from "../src/context.js";
import { withTx } from "../src/db.js";
import { seatGroup } from "../src/services/groups.js";
import { heatOf, measure, median } from "../src/services/growth.js";
import { type FloorVisit, placeLine, remainingWork, shortName } from "../src/services/line.js";
import { regularOf, sendQueuedTexts } from "../src/services/outreach.js";
import { gapsIn } from "../src/services/today.js";
import { pickUsualTimes } from "../src/services/usual.js";
import { passOnExpired, slotToOffer, windowOf } from "../src/services/waitlist.js";
import { admin, app, call, DEMO, ids, key, login, nextWeekday, pool, type Res } from "./helpers.js";

const P = DEMO.phones;
const H = "/v1/salons/halden";
const N = "/v1/salons/noon-shop";
const HOUR = 60 * MINUTE;

// ================================================================== pure functions

const T0 = Date.UTC(2026, 3, 20, 12, 0); // a Monday
const t = (min: number) => T0 + min * MINUTE;
const span = (a: number, b: number): Interval => ({ start: t(a), end: t(b) });
const visit = (id: string, a: number, b: number, status = "booked", startedAt: number | null = null): FloorVisit => ({
  id, status, start: t(a), end: t(b - 5), blocked: span(a, b), startedAt: startedAt === null ? null : t(startedAt),
});

describe("remaining work", () => {
  it("runs the visit in the chair for its full length from when it really began", () => {
    // Booked 12:00 to 12:35, began 12:10. At 12:20 it has 25 minutes left.
    expect(remainingWork([visit("a", 0, 35, "in_chair", 10)], t(20))[0]!.end).toBe(t(45));
  });
  it("pushes later visits back and leaves free ones where they are", () => {
    const w = remainingWork([visit("b", 35, 70), visit("a", 0, 35, "in_chair", 10), visit("c", 120, 155)], t(20));
    expect(w.map((x) => [x.id, x.start, x.end])).toEqual([["a", t(10), t(45)], ["b", t(45), t(80)], ["c", t(120), t(155)]]);
  });
  it("gives an overrun five more minutes, a late customer his grace, and drops one who never came", () => {
    expect(remainingWork([visit("a", 0, 35, "in_chair", 0)], t(50))[0]!.end).toBe(t(55));
    expect(remainingWork([visit("a", 0, 35)], t(10))[0]).toMatchObject({ start: t(10), end: t(45) });
    expect(remainingWork([visit("a", 0, 35)], t(25))[0]).toMatchObject({ start: t(25), end: t(35) });
    expect(remainingWork([visit("a", 0, 35)], t(40))).toEqual([]);
    expect(remainingWork([visit("a", 0, 35, "completed"), visit("b", 0, 35, "no_show")], t(1))).toEqual([]);
  });
});

describe("placing the line", () => {
  const both = (m: number) => new Map([["k", m], ["t", m]]);
  it("gives each person the first chair with room for the whole visit", () => {
    const chairs = [{ staffId: "k", free: [span(0, 20), span(50, 300)] }, { staffId: "t", free: [span(10, 300)] }];
    const p = placeLine(chairs, [
      { id: "1", staffId: null, minutes: both(35) }, // 20 minutes with k is too short
      { id: "2", staffId: null, minutes: both(35) },
      { id: "3", staffId: "k", minutes: both(20) }, // short enough for the hole
      { id: "4", staffId: "k", minutes: new Map([["t", 20]]) }, // k does not do it
    ]);
    expect(p.get("1")).toEqual({ staffId: "t", start: t(10), end: t(45) });
    expect(p.get("2")).toEqual({ staffId: "t", start: t(45), end: t(80) });
    expect(p.get("3")).toEqual({ staffId: "k", start: t(0), end: t(20) });
    expect(p.get("4")).toBeNull();
  });
  it("says so when nobody has time left", () => {
    expect(placeLine([{ staffId: "k", free: [span(0, 20)] }], [{ id: "1", staffId: null, minutes: both(35) }]).get("1")).toBeNull();
  });
});

describe("short names", () => {
  it("shows a first name and an initial, never a number", () => {
    expect(["Sam Reyes", "  Jay ", "Ana Maria de Souza", "+15550100021", "Jay 5550100021"].map(shortName)).toEqual(["Sam R.", "Jay", "Ana S.", "Guest", "Jay"]);
  });
});

describe("offers", () => {
  const slot = (a: number) => ({ start: t(a), end: t(a + 30), blocked: span(a, a + 35) });
  const base = { slots: [slot(0), slot(30), slot(60), slot(120)], freed: span(60, 95), windows: ["midday" as const], zone: "UTC", now: T0, refused: [] as number[] };
  it("knows the parts of the day", () => {
    expect([9, 12, 15, 18].map((h) => windowOf(Date.UTC(2026, 3, 20, h), "UTC"))).toEqual(["morning", "midday", "afternoon", "evening"]);
    expect(windowOf(Date.UTC(2026, 3, 20, 14, 59), "UTC")).toBe("midday");
  });
  it("picks the freed time, in the window, with time to answer, not one he turned down", () => {
    expect(slotToOffer(base)!.start).toBe(t(60));
    expect(slotToOffer({ ...base, windows: ["evening"] })).toBeNull();
    expect(slotToOffer({ ...base, now: t(50) })).toBeNull();
    expect(slotToOffer({ ...base, refused: [t(60)] })).toBeNull();
    expect(slotToOffer({ ...base, freed: span(200, 230) })).toBeNull();
  });
});

describe("group seats", () => {
  const s = (a: number, len = 30) => ({ start: t(a), end: t(a + len), blocked: span(a, a + len + 5) });
  it("seats everyone at once in different chairs, even when the first pick must give way", () => {
    const people = [[{ staffId: "i", slots: [s(0)] }, { staffId: "k", slots: [s(0)] }], [{ staffId: "i", slots: [s(0)] }]];
    expect(seatGroup(people, t(0), true)!.map((x) => x.staffId)).toEqual(["k", "i"]);
    expect(seatGroup([people[1]!, people[1]!], t(0), true)).toBeNull();
  });
  it("seats one after the other without overlap in one chair", () => {
    const i = { staffId: "i", slots: [s(0), s(15), s(30), s(45)] };
    expect(seatGroup([[i], [i]], t(0), false)!.map((x) => x.slot.start)).toEqual([t(0), t(45)]);
    const k = { staffId: "k", slots: [s(30)] };
    expect(seatGroup([[i], [i, k]], t(0), false)!.map((x) => x.staffId)).toEqual(["i", "k"]);
    expect(seatGroup([[i], [{ staffId: "k", slots: [s(90)] }]], t(0), false)).toBeNull();
  });
});

describe("regulars", () => {
  const day = 86_400_000;
  const h = (days: number[], hasNext = false) => ({ customerId: "c", name: "C", hasNext, visits: days.map((d) => ({ at: T0 - d * day, staffId: d > 50 ? "x" : "y" })) });
  it("is due after his own usual gap, unless he has booked", () => {
    expect(regularOf(h([84, 56, 28]), T0)).toMatchObject({ state: "due", usualDays: 28, daysSince: 28, staffId: "x" });
    expect(regularOf(h([77, 49, 21]), T0)!.state).toBe("ok");
    expect(regularOf(h([84, 56, 28], true), T0)!.state).toBe("ok");
    expect(regularOf(h([140, 120]), T0)!.state).toBe("lapsed");
    expect(regularOf(h([40]), T0)!.state).toBe("ok"); // one visit is no rhythm
    expect(regularOf(h([10, 9, 8]), T0)).toMatchObject({ usualDays: 7, state: "due" });
  });
});

describe("usual times", () => {
  it("starts with the usual weekday and hour, then other days in order", () => {
    const at = (d: number, hh: number) => Date.UTC(2026, 3, d, hh);
    const usual = Date.UTC(2026, 3, 16, 16, 30); // a Thursday
    const got = pickUsualTimes([at(20, 10), at(20, 16), at(21, 11), at(23, 9), at(23, 16), at(24, 17), at(25, 12)], usual, "UTC");
    expect(got).toEqual([at(23, 16), at(20, 16), at(21, 11), at(24, 17)]);
    expect(pickUsualTimes([at(20, 10), at(20, 10) + 15 * MINUTE, at(20, 16)], usual, "UTC")).toEqual([at(20, 16), at(20, 10)]);
    expect(pickUsualTimes([], usual, "UTC")).toEqual([]);
  });
});

describe("numbers", () => {
  it("measures without inventing zeros", () => {
    expect(measure([], 0)).toEqual({ cut: null, beard: null, service: null, returning: null, booked: null, onTime: null, visits: 0 });
    const v = { staffId: "s", start: t(0), end: t(30), status: "completed", walkIn: false, startedAt: t(4), returning: true, cut: 4, beard: null, service: 5 };
    expect(measure([v, { ...v, startedAt: t(9), returning: false, cut: 5 }, { ...v, status: "no_show" }], 120)).toEqual({
      cut: 4.5, beard: null, service: 5, returning: 0.5, booked: 0.5, onTime: 0.5, visits: 2,
    });
    expect(median([null, 3, 1])).toBe(2);
    expect(median([null])).toBeNull();
  });
  it("fills the heat map by hour and leaves closed hours empty", () => {
    const m = heatOf([span(0, 120), span(1440, 1500)], [span(30, 90)], "UTC");
    expect(m.hours).toEqual([12, 13]);
    expect([1, 2, 7].map((w) => m.days.find((d) => d.weekday === w)!.fill)).toEqual([[0.5, 0.5], [0, null], [null, null]]);
    expect(heatOf([], [], "UTC")).toEqual({ hours: [], days: [] });
  });
  it("finds holes worth filling", () => {
    expect(gapsIn([span(0, 200)], [span(20, 60), span(100, 110)], 30, t(10))).toEqual([span(60, 100), span(110, 200)]);
  });
});

// ================================================================== the API

let S: Awaited<ReturnType<typeof ids>>;
let sam: string, lena: string, maya: string, idris: string, tomas: string, kenji: string, rafael: string;
const people: string[] = [];
const phoneOf = (i: number) => `+1555020010${i}`;

/** A shop where it is always about noon, open round the clock, so live tests do not depend on when they run. */
const noon = { tenant: "", branch: "", cut: "", beard: "", ann: "", ben: "", annToken: "", benToken: "", boss: "", desk: "", admin: "", zone: "" };
async function openNoonShop() {
  const q = async (sql: string, p: unknown[] = []) => (await admin.query(sql, p)).rows[0]?.id as string;
  const offset = 12 - new Date().getUTCHours();
  noon.zone = offset > 0 ? `Etc/GMT-${offset}` : offset < 0 ? `Etc/GMT+${-offset}` : "UTC";
  const tn = (noon.tenant = await q("INSERT INTO tenant (kind, name, slug, currency) VALUES ('salon','Noon Shop','noon-shop','USD') RETURNING id"));
  noon.branch = await q("INSERT INTO branch (tenant_id, name, timezone) VALUES ($1,'Noon',$2) RETURNING id", [tn, noon.zone]);
  for (let d = 1; d <= 7; d++) await q("INSERT INTO opening_hours (tenant_id, branch_id, weekday, opens, closes) VALUES ($1,$2,$3,'00:00','24:00')", [tn, noon.branch, d]);
  noon.cut = await q("INSERT INTO service (tenant_id, name, duration_min, buffer_min, price_minor, sort) VALUES ($1,'Cut',30,5,4000,1) RETURNING id", [tn]);
  noon.beard = await q("INSERT INTO service (tenant_id, name, duration_min, buffer_min, price_minor, sort) VALUES ($1,'Beard',15,5,2000,2) RETURNING id", [tn]);
  const person = async (phone: string, name: string, role: string) => {
    const u = await q("INSERT INTO app_user (phone, name) VALUES ($1,$2) RETURNING id", [phone, name]);
    return { u, m: await q("INSERT INTO membership (tenant_id, user_id, role) VALUES ($1,$2,$3) RETURNING id", [tn, u, role]) };
  };
  await person("+15550300001", "Boss Noon", "owner");
  await person("+15550300002", "Desk Noon", "desk");
  await person("+15550300005", "Admin Noon", "admin");
  for (const [k, name, phone, sort] of [["ann", "Ann", "+15550300003", 1], ["ben", "Ben", "+15550300004", 2]] as const) {
    const { u, m } = await person(phone, `${name} Barber`, "barber");
    noon[k] = await q("INSERT INTO staff (tenant_id, membership_id, user_id, branch_id, display_name, sort) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [tn, m, u, noon.branch, name, sort]);
    for (let d = 1; d <= 7; d++) await q("INSERT INTO shift (tenant_id, staff_id, weekday, starts, ends) VALUES ($1,$2,$3,'00:00','24:00')", [tn, noon[k], d]);
    for (const sv of [noon.cut, noon.beard]) await q("INSERT INTO staff_service (tenant_id, staff_id, service_id) VALUES ($1,$2,$3)", [tn, noon[k], sv]);
  }
  [noon.boss, noon.desk, noon.annToken, noon.benToken, noon.admin] = (await Promise.all([1, 2, 3, 4, 5].map((n) => login(`+1555030000${n}`)))) as [string, string, string, string, string];
}

beforeAll(async () => {
  S = await ids();
  [sam, lena, maya, idris, tomas, kenji, rafael] = (await Promise.all([P.sam, P.lena, P.owner, P.idris, P.tomas, P.kenji, P.rafael].map(login))) as [string, string, string, string, string, string, string];
  for (let i = 0; i < 10; i++) {
    await admin.query("INSERT INTO app_user (phone, name) VALUES ($1, $2)", [phoneOf(i), `Person${i} Lastname${i}`]);
    people.push(await login(phoneOf(i)));
  }
  await openNoonShop();
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await admin.end();
});

const ok = (r: Res, status = 200) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status);
  return r.body;
};
const onDay = (day: string) => (time: string) => new Date(localInstant(day, time, DEMO.zone)).toISOString();
const hold = (token: string, staff: string, start: string, service = "Cut") =>
  call("POST", `${H}/appointments`, token, { serviceIds: [S.services[`halden:${service}`]], staff: S.staff[`halden:${staff}`], start, idempotencyKey: key() });
const book = async (token: string, staff: string, start: string, service = "Cut") => {
  const h = ok(await hold(token, staff, start, service), 201);
  return ok(await call("POST", `${H}/appointments/${h.id}/confirm`, token));
};
const texts = async (kind: string) =>
  (await admin.query("SELECT payload FROM notification WHERE template = $1 ORDER BY send_at, id", [`text_${kind}`])).rows.map((r) => r.payload as { to: string; body: string; pref?: string; expiresAt?: string });

describe("a freed place and the waitlist", () => {
  const day = nextWeekday(4, 12);
  const at = onDay(day);
  const cut = () => S.services["halden:Cut"]!;
  const join = (i: number, over = {}) =>
    call("POST", `${H}/waitlist`, people[i], { date: day, serviceIds: [cut()], staff: S.staff["halden:Idris"], anyStaff: false, windows: ["morning"], ...over });
  const mine = async (i: number) => ok(await call("GET", `${H}/me/waitlist`, people[i])).items.find((x: any) => x.date === day);
  let first: any;

  it("puts people on the list in order and refuses nonsense", async () => {
    first = await book(sam, "Idris", at("10:00"));
    expect((await call("POST", `${H}/waitlist`, undefined, { date: day, serviceIds: [cut()], staff: "any", windows: ["morning"] })).status).toBe(401);
    expect(ok(await join(0), 201)).toMatchObject({ date: day, services: "Cut", status: "waiting", ahead: 0, staff: { name: "Idris" }, offer: null });
    expect(ok(await join(1), 201).ahead).toBe(1);
    expect(ok(await join(2, { windows: ["evening"] }), 201).ahead).toBe(2);
    expect((await join(0)).body.code).toBe("already_waiting");
    expect((await join(3, { date: "2020-01-02" })).body.code).toBe("past_date");
    expect((await join(3, { date: "2027-02-31" })).status).toBe(400);
    expect((await join(3, { date: nextWeekday(7, 12) })).body.code).toBe("closed_day");
    expect((await join(3, { staff: noon.ann })).status).toBe(400); // a barber of another salon
  });

  it("offers a cancelled time to the first person and holds it against everyone else", async () => {
    ok(await call("POST", `${H}/appointments/${first.id}/cancel`, sam));
    const a = await mine(0);
    expect(a).toMatchObject({ status: "offered", offer: { staffName: "Idris", start: at("10:00"), priceMinor: 4500 } });
    const left = Date.parse(a.offer.expiresAt) - Date.now();
    expect(left).toBeGreaterThan(13 * MINUTE);
    expect(left).toBeLessThanOrEqual(15 * MINUTE);
    expect((await mine(1)).status).toBe("waiting");
    expect((await hold(lena, "Idris", at("10:00"))).status).toBe(409);
    const [text] = await texts("offer");
    expect(text).toMatchObject({ to: phoneOf(0), expiresAt: a.offer.expiresAt });
    expect(text!.body).toMatch(/10:00\sAM with Idris/);
    // Only the person it was made to may touch it.
    expect((await call("POST", `${H}/offers/${a.offer.id}/take`, people[1])).status).toBe(404);
    expect((await call("POST", `${H}/offers/${a.offer.id}/pass`)).status).toBe(401);
    expect((await call("POST", `${N}/offers/${a.offer.id}/take`, people[0])).status).toBe(404); // through another salon
  });

  it("passes an unanswered offer to the next person, and skips the evening person", async () => {
    const a = await mine(0);
    const tenant = await loadTenant(pool, "halden");
    await withTx(pool, { tenantId: tenant.id, userId: null }, (db) => passOnExpired(db, tenant, Date.now() + 10 * MINUTE));
    expect((await mine(0)).status).toBe("offered"); // not before its time
    await admin.query("UPDATE waitlist_offer SET expires_at = now() - interval '1 second' WHERE id = $1", [a.offer.id]);
    await admin.query("UPDATE appointment SET hold_expires_at = now() - interval '1 second' WHERE idempotency_key = $1", [`offer:${a.offer.id}`]);
    const found = await pool.query("SELECT tenant_id FROM tenants_with_people_work()");
    expect(found.rows.map((r) => r.tenant_id)).toContain(tenant.id);
    // Someone who answers too late is told, and that still passes it on.
    expect((await call("POST", `${H}/offers/${a.offer.id}/take`, people[0])).body.code).toBe("offer_expired");
    const open = await admin.query("SELECT w.user_id, u.phone FROM waitlist_offer o JOIN waitlist_entry w ON w.id = o.waitlist_id JOIN app_user u ON u.id = w.user_id WHERE o.status = 'open'");
    expect(open.rows.map((r) => r.phone)).toEqual([phoneOf(1)]);
    expect(await mine(1)).toMatchObject({ status: "offered", offer: { start: at("10:00") } });
    expect(await mine(0)).toMatchObject({ status: "waiting", offer: null });
    expect((await mine(2)).status).toBe("waiting");
  });

  it("books it with one tap, once, even when tapped three times at the same moment", async () => {
    const b = await mine(1);
    const res = await Promise.all([1, 2, 3].map(() => call("POST", `${H}/offers/${b.offer.id}/take`, people[1])));
    expect(res.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(res.find((r) => r.status === 200)!.body).toMatchObject({ status: "booked", start: at("10:00"), totalMinor: 4500 });
    expect((await mine(1)).status).toBe("booked");
    expect((await call("DELETE", `${H}/waitlist/${b.id}`, people[1])).body.code).toBe("already_booked");
  });

  it("frees the time when he passes, and does not ask the same person again", async () => {
    const appts = ok(await call("GET", `${H}/me/appointments`, people[1])).appointments;
    ok(await call("POST", `${H}/appointments/${appts.find((x: any) => x.start === at("10:00") && x.status === "booked").id}/cancel`, people[1]));
    // Person 0 let 10:00 go already and person 2 wants the evening: nobody is asked.
    expect((await mine(0)).status).toBe("waiting");
    const again = await book(sam, "Idris", at("10:00"));
    ok(await join(4), 201);
    ok(await call("POST", `${H}/appointments/${again.id}/cancel`, maya)); // the shop cancels: the list is asked too
    const four = await mine(4);
    expect(four.status).toBe("offered");
    expect(ok(await call("POST", `${H}/offers/${four.offer.id}/pass`, people[4]))).toMatchObject({ status: "waiting", offer: null });
    ok(await hold(lena, "Idris", at("10:00")), 201); // open to everyone again
  });

  it("asks the list when a booking moves or is marked no-show, and when someone leaves the list", async () => {
    const late = { staff: "any", windows: ["evening"] };
    ok(await join(5, late), 201);
    ok(await join(6, late), 201);
    const moved = await book(sam, "Tomas", at("18:15"));
    ok(await call("POST", `${H}/appointments/${moved.id}/reschedule`, sam, { start: at("13:00") }));
    const five = await mine(5);
    expect(five).toMatchObject({ status: "offered", offer: { staffName: "Tomas", start: at("18:15") } });
    expect((await call("DELETE", `${H}/waitlist/${five.id}`, people[6])).status).toBe(404);
    ok(await call("DELETE", `${H}/waitlist/${five.id}`, people[5]));
    expect(await mine(5)).toBeUndefined();
    const six = await mine(6);
    expect(six).toMatchObject({ status: "offered", offer: { start: at("18:15") } });
    ok(await call("POST", `${H}/offers/${six.offer.id}/pass`, people[6]));
    const missed = await book(people[3]!, "Rafael", at("18:15"));
    ok(await call("POST", `${H}/appointments/${missed.id}/no-show`, rafael));
    expect(await mine(6)).toMatchObject({ status: "offered", offer: { staffName: "Rafael" } });
  });

  it("gives each freed time to one person when two cancellations land together", async () => {
    const d2 = nextWeekday(5, 16);
    const at2 = onDay(d2);
    const [a, b] = [await book(sam, "Kenji", at2("10:00")), await book(lena, "Kenji", at2("11:00"))];
    for (const i of [7, 8, 9]) {
      ok(await call("POST", `${H}/waitlist`, people[i], { date: d2, serviceIds: [cut()], staff: S.staff["halden:Kenji"], windows: ["morning"] }), 201);
    }
    const res = await Promise.all([call("POST", `${H}/appointments/${a.id}/cancel`, sam), call("POST", `${H}/appointments/${b.id}/cancel`, lena)]);
    expect(res.map((r) => r.status)).toEqual([200, 200]);
    const open = await admin.query(
      "SELECT o.start_at, o.waitlist_id FROM waitlist_offer o JOIN waitlist_entry w ON w.id = o.waitlist_id WHERE w.date = $1 AND o.status = 'open'", [d2]);
    expect(new Set(open.rows.map((r) => r.waitlist_id)).size).toBe(2);
    expect(open.rows.map((r) => r.start_at.toISOString()).sort()).toEqual([at2("10:00"), at2("11:00")]);
  });
});

describe("changing your mind on a hold", () => {
  it("lets it go without calling it a cancellation", async () => {
    const h = ok(await hold(people[3]!, "Idris", onDay(nextWeekday(2, 12))("10:00")), 201);
    expect(ok(await call("POST", `${H}/appointments/${h.id}/cancel`, people[3]))).toMatchObject({ status: "expired", feeMinor: 0 });
    const n = await admin.query("SELECT count(*)::int AS n FROM notification WHERE payload ->> 'appointmentId' = $1", [h.id]);
    expect(n.rows[0].n).toBe(0);
  });
});

describe("no double booking", () => {
  it("lets one of eight people have a time, and a group or a move cannot squeeze in", async () => {
    const at = onDay(nextWeekday(3, 12));
    const other = await book(sam, "Kenji", at("15:00"));
    const res = await Promise.all([
      ...[0, 1, 2, 3, 4, 5].map((i) => hold(people[i]!, "Kenji", at("11:00"))),
      call("POST", `${H}/appointments/${other.id}/reschedule`, sam, { start: at("11:15") }),
      call("POST", `${H}/appointments/group`, people[6], {
        start: at("11:00"), together: true, idempotencyKey: key(),
        people: [{ name: "Six", serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Kenji"] }, { name: "Kid", serviceIds: [S.services["halden:Kids cut"]], staff: "any" }],
      }),
    ]);
    expect(res.filter((r) => r.status < 300)).toHaveLength(1);
    expect(res.filter((r) => r.status === 409)).toHaveLength(7);
    const live = "('held','requested','booked','checked_in','in_chair')";
    const clash = await admin.query(
      `SELECT count(*)::int AS n FROM appointment a JOIN appointment b ON a.staff_user_id = b.staff_user_id AND a.id < b.id AND a.period && b.period
        WHERE a.status IN ${live} AND b.status IN ${live}`);
    expect(clash.rows[0].n).toBe(0);
  });
});

describe("bringing the family", () => {
  const day = nextWeekday(1, 19);
  const at = onDay(day);
  const two = () => [
    { name: "Person0", serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Idris"] },
    { name: "Leo", serviceIds: [S.services["halden:Kids cut"]], staff: "any" },
  ];
  const look = (together: number, p: unknown = two()) => call("GET", `${H}/availability/group?date=${day}&together=${together}&people=${encodeURIComponent(JSON.stringify(p))}`);

  it("finds times for two chairs, or one after the other", async () => {
    const same = ok(await look(1)).options;
    expect(same[0].start).toBe(at("11:00")); // on Mondays the second chair opens at 11
    expect(same[0].seats[0]).toMatchObject({ staffName: "Idris", priceMinor: 4500 });
    expect(same[0].seats[1].start).toBe(at("11:00"));
    expect(same[0].seats[1].staffId).not.toBe(same[0].seats[0].staffId);
    expect(same[0].totalMinor).toBe(7300);
    const after = ok(await look(0)).options;
    expect(after[0].start).toBe(at("10:00"));
    expect(Date.parse(after[0].seats[1].start)).toBeGreaterThanOrEqual(Date.parse(after[0].seats[0].end));
    expect((await look(1, [two()[0]])).status).toBe(400);
    expect((await call("GET", `${H}/availability/group?date=${day}&people=nope`)).status).toBe(400);
  });

  it("holds every chair or none, and answers the same key once", async () => {
    const count = async () => (await admin.query("SELECT count(*)::int AS n FROM appointment")).rows[0].n;
    const before = await count();
    // Two people cannot both sit with Idris at once.
    const clash = two().map((p) => ({ ...p, staff: S.staff["halden:Idris"] }));
    expect((await call("POST", `${H}/appointments/group`, people[0], { start: at("11:00"), together: true, people: clash, idempotencyKey: key() })).body.code).toBe("slot_unavailable");
    expect(await count()).toBe(before);
    const body = { start: at("11:00"), together: true, people: two(), idempotencyKey: key() };
    expect((await call("POST", `${H}/appointments/group`, undefined, body)).status).toBe(401);
    const g = ok(await call("POST", `${H}/appointments/group`, people[0], body), 201);
    expect(g.appointments.map((a: any) => [a.status, a.customer.name, a.guestOf])).toEqual([["held", "Person0 Lastname0", null], ["held", "Leo", "Person0 Lastname0"]]);
    expect(ok(await call("POST", `${H}/appointments/group`, people[0], body), 201).groupId).toBe(g.groupId);
    expect(await count()).toBe(before + 2);
    expect((await call("POST", `${H}/groups/${g.groupId}/confirm`, people[1])).status).toBe(404);
    expect(ok(await call("POST", `${H}/groups/${g.groupId}/confirm`, people[0])).appointments.map((a: any) => a.status)).toEqual(["booked", "booked"]);
  });

  it("holds nothing when the second chair is lost halfway", async () => {
    // A trigger refuses the second insert, as a clash from another salon would.
    await admin.query(`CREATE FUNCTION test_clash() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.guest_name = 'Clash' THEN RAISE EXCEPTION 'x' USING ERRCODE = '23P01', CONSTRAINT = 'no_double_booking'; END IF; RETURN NEW; END $$`);
    await admin.query("CREATE TRIGGER test_clash BEFORE INSERT ON appointment FOR EACH ROW EXECUTE FUNCTION test_clash()");
    const k = key();
    const p = two();
    p[1]!.name = "Clash";
    const r = await call("POST", `${H}/appointments/group`, people[0], { start: at("16:00"), together: true, people: p, idempotencyKey: k });
    await admin.query("DROP TRIGGER test_clash ON appointment; DROP FUNCTION test_clash()");
    expect(r.body.code).toBe("slot_taken");
    expect((await admin.query("SELECT 1 FROM appointment WHERE idempotency_key LIKE $1", [`${k}%`])).rowCount).toBe(0);
  });

  it("confirms none when one hold has run out", async () => {
    const g = ok(await call("POST", `${H}/appointments/group`, people[0], { start: at("14:00"), together: true, people: two(), idempotencyKey: key() }), 201);
    await admin.query("UPDATE appointment SET hold_expires_at = now() - interval '1 minute' WHERE id = $1", [g.appointments[1].id]);
    expect((await call("POST", `${H}/groups/${g.groupId}/confirm`, people[0])).body.code).toBe("hold_expired");
    expect((await admin.query("SELECT 1 FROM appointment WHERE group_id = $1 AND status = 'booked'", [g.groupId])).rowCount).toBe(0);
  });
});

describe("the walk-in line", () => {
  const place = (i: number, over = {}) => call("POST", `${N}/line`, people[i], { serviceIds: [noon.cut], staff: "any", ...over });
  const shop = async (token = noon.desk) => ok(await call("GET", `${N}/line/shop`, token));
  let p0: any, p1: any, p2: any;

  it("starts empty with no wait", async () => {
    const s = ok(await call("GET", `${N}/line`));
    expect(s).toMatchObject({ open: true, closedReason: null, ahead: 0, waitMin: 0, mine: null });
    expect(s.byStaff.map((b: any) => [b.name, b.ahead, b.waitMin])).toEqual([["Ann", 0, 0], ["Ben", 0, 0]]);
  });

  it("estimates from the work each barber really has", async () => {
    p0 = ok(await place(0), 201);
    p1 = ok(await place(1), 201);
    p2 = ok(await place(2, { staff: noon.ann }), 201);
    expect([p0, p1, p2].map((p) => [p.position, p.ahead])).toEqual([[1, 0], [2, 1], [3, 2]]);
    expect([p0.waitMin, p1.waitMin]).toEqual([0, 0]); // two chairs are free
    expect(p2.waitMin).toBeGreaterThanOrEqual(34); // behind a 35 minute cut with Ann
    expect(p2.waitMin).toBeLessThanOrEqual(35);
    const s = ok(await call("GET", `${N}/line`, people[2]));
    expect(s.mine).toMatchObject({ id: p2.id, position: 3, staff: { name: "Ann" }, priceMinor: 4000 });
    expect(s.byStaff.map((b: any) => [b.name, b.ahead])).toEqual([["Ann", 2], ["Ben", 1]]);
    expect(ok(await call("GET", `${N}/line`))).toMatchObject({ ahead: 3, mine: null });
  });

  it("gives one place per person, even for taps at the same moment", async () => {
    expect((await place(0)).body.code).toBe("already_in_line");
    const res = await Promise.all([place(3), place(3), place(3)]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    ok(await call("POST", `${N}/line/${res.find((r) => r.status === 201)!.body.id}/leave`, people[3]));
    expect((await call("POST", `${N}/line`, undefined, { serviceIds: [noon.cut], staff: "any" })).status).toBe(401);
    expect((await place(3, { serviceIds: [S.services["halden:Cut"]] })).body.code).toBe("invalid_services");
    expect((await place(3, { staff: S.staff["halden:Idris"] })).body.code).toBe("unknown_staff");
  });

  it("lets only the person himself or the shop move his place", async () => {
    expect((await call("POST", `${N}/line/${p0.id}/leave`, people[1])).status).toBe(404);
    expect((await call("POST", `${H}/line/${p0.id}/leave`, people[0])).status).toBe(404); // through another salon
    expect((await call("POST", `${H}/line/${p0.id}/skip`, maya)).status).toBe(404); // another salon's owner
    expect(ok(await call("POST", `${N}/line/${p0.id}/let-one-go`, people[0]))).toMatchObject({ position: 2 });
    expect(ok(await call("GET", `${N}/line`, people[1])).mine.position).toBe(1);
    expect(ok(await call("POST", `${N}/line/${p0.id}/arrive`, people[0]))).toMatchObject({ status: "arrived", position: 2 });
    expect((await call("POST", `${N}/line/${p2.id}/let-one-go`, people[2])).body.code).toBe("nobody_behind");
  });

  it("shows the shop names and numbers, a barber only people he knows, and nobody else anything", async () => {
    expect((await shop()).people.map((p: any) => [p.name, p.phone])).toEqual([1, 0, 2].map((i) => [`Person${i} Lastname${i}`, phoneOf(i)]));
    expect((await shop(noon.annToken)).people.map((p: any) => [p.name, p.phone])).toEqual([["Person1 L.", null], ["Person0 L.", null], ["Person2 Lastname2", phoneOf(2)]]);
    expect((await call("GET", `${N}/line/shop`, people[0])).status).toBe(403);
    expect((await call("GET", `${N}/line/shop`)).status).toBe(401);
    expect((await call("GET", `${N}/line/shop`, maya)).status).toBe(403);
  });

  it("texts a person once, when one is left ahead of him", async () => {
    expect(await texts("line")).toHaveLength(0);
    const added = ok(await call("POST", `${N}/line/shop`, noon.desk, { name: "Jay Walker", phone: "+1 555 020-0999", serviceIds: [noon.beard], staff: "any" }), 201);
    expect(added.people.at(-1)).toMatchObject({ name: "Jay Walker", phone: "+15550200999", position: 4 });
    expect((await call("POST", `${N}/line/shop`, noon.desk, { name: "X", phone: "12", serviceIds: [noon.beard], staff: "any" })).body.code).toBe("invalid_phone");
    // Seat the first: person 2 now has one ahead.
    expect(ok(await call("POST", `${N}/line/${p1.id}/seat`, noon.benToken, { staffId: noon.ben }))).toMatchObject({
      status: "checked_in", source: "walk_in", staff: { name: "Ben" }, customer: { name: "Person1 Lastname1" },
    });
    const sent = await texts("line");
    expect(sent.map((x) => x.to)).toEqual([phoneOf(2)]);
    expect(sent[0]!.body).toMatch(/one person is ahead of you/);
    ok(await call("POST", `${N}/line/${p2.id}/arrive`, people[2]));
    expect(await texts("line")).toHaveLength(1);
    expect(ok(await call("GET", `${N}/line`, people[1])).mine).toBeNull();
  });

  it("seats one person per chair, and keeps barbers to their own", async () => {
    const jay = (await shop()).people.at(-1);
    const seat = (id: string, token: string, staffId: string) => call("POST", `${N}/line/${id}/seat`, token, { staffId });
    expect((await seat(jay.id, noon.annToken, noon.ben)).status).toBe(403);
    expect((await seat(jay.id, people[0]!, noon.ben)).status).toBe(403);
    expect((await seat(p2.id, noon.benToken, noon.ben)).status).toBe(403); // he waits for Ann
    expect((await seat(jay.id, noon.desk, noon.ben)).body.code).toBe("chair_busy");
    const res = await Promise.all([p0.id, p2.id].map((id) => seat(id, noon.desk, noon.ann)));
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
    const waiting = (await shop()).people;
    expect(waiting).toHaveLength(2);
    expect(waiting[0].waitMin).toBeGreaterThan(25);
  });

  it("follows the barber rules for moving people between chairs", async () => {
    const jay = (await shop()).people.at(-1);
    const assign = (token: string, staffId: string | null) => call("POST", `${N}/line/${jay.id}/assign`, token, { staffId });
    expect((await assign(people[0]!, noon.ann)).status).toBe(403);
    expect((await assign(maya, noon.ann)).status).toBe(403);
    expect(ok(await assign(noon.annToken, noon.ann)).people.at(-1).staff.name).toBe("Ann"); // waited for anyone
    expect((await assign(noon.benToken, noon.ben)).status).toBe(403); // now he waits for Ann
    ok(await assign(noon.annToken, noon.ben)); // she passes him on
    expect((await assign(noon.annToken, noon.ann)).status).toBe(403);
    expect((await assign(noon.desk, S.staff["halden:Idris"]!)).status).toBe(404);
    ok(await assign(noon.desk, null));
    expect((await call("POST", `${N}/line/${jay.id}/skip`, people[0])).status).toBe(403);
    expect(ok(await call("POST", `${N}/line/${jay.id}/skip`, noon.annToken)).people).toHaveLength(1);
    expect((await call("POST", `${N}/line/${jay.id}/skip`, noon.desk)).body.code).toBe("not_in_line");
  });

  it("opens and closes from the shop side only", async () => {
    expect((await call("PUT", `${N}/line/shop`, noon.annToken, { open: false })).status).toBe(403);
    expect(ok(await call("PUT", `${N}/line/shop`, noon.desk, { open: false })).open).toBe(false);
    expect(ok(await call("GET", `${N}/line`))).toMatchObject({ open: false, waitMin: null, byStaff: [], closedReason: "The line is closed for now" });
    expect((await place(5)).body.code).toBe("line_closed");
    ok(await call("PUT", `${N}/line/shop`, noon.desk, { open: true }));
    expect(ok(await call("GET", `${H}/line`)).ahead).toBe(0); // the other salon has its own line
  });
});

describe("someone who arrived and walked out", () => {
  it("can be closed by the shop or his barber, never by the customer", async () => {
    const day = nextWeekday(6, 12);
    const at = onDay(day);
    const arrived = async (time: string) => {
      const b = await book(people[5]!, "Idris", at(time));
      ok(await call("POST", `${H}/appointments/${b.id}/check-in`, idris));
      return b.id as string;
    };
    const a = await arrived("10:00");
    expect((await call("POST", `${H}/appointments/${a}/cancel`, people[5])).body.code).toBe("invalid_status");
    expect((await call("POST", `${H}/appointments/${a}/no-show`, people[5])).status).toBe(403);
    expect((await call("POST", `${H}/appointments/${a}/cancel`, kenji)).status).toBe(403);
    expect((await call("POST", `${H}/appointments/${a}/no-show`, kenji)).status).toBe(403);
    expect(ok(await call("POST", `${H}/appointments/${a}/cancel`, idris)).status).toBe("cancelled");
    expect(ok(await call("POST", `${H}/appointments/${await arrived("12:00")}/no-show`, idris)).status).toBe("no_show");
    expect(ok(await call("POST", `${H}/appointments/${await arrived("14:00")}/cancel`, maya)).status).toBe("cancelled");
  });
});

describe("a customer the shop already knows", () => {
  it("claims his card when he signs in with the same number, once", async () => {
    const phone = "+15550209001";
    const known = (await admin.query("INSERT INTO customer (tenant_id, name, phone, skin_note) VALUES ($1,'Imported Ivan',$2,'Dry scalp') RETURNING id", [noon.tenant, phone])).rows[0].id;
    const elsewhere = (await admin.query("INSERT INTO customer (tenant_id, name, phone) SELECT id, 'Imported Ivan', $1 FROM tenant WHERE slug = 'halden' RETURNING id", [phone])).rows[0].id;
    const token = await login(phone);
    const start = () => new Date(Math.ceil((Date.now() + 26 * HOUR) / (15 * MINUTE)) * 15 * MINUTE).toISOString();
    const body = (staffId: string) => ({ serviceIds: [noon.cut], staff: staffId, start: start(), idempotencyKey: key() });
    const res = await Promise.all([call("POST", `${N}/appointments`, token, body(noon.ann)), call("POST", `${N}/appointments`, token, body(noon.ben))]);
    expect(res.map((r) => r.status)).toEqual([201, 201]);
    const rows = await admin.query("SELECT id, user_id IS NOT NULL AS linked FROM customer WHERE tenant_id = $1 AND phone = $2", [noon.tenant, phone]);
    expect(rows.rows).toEqual([{ id: known, linked: true }]);
    expect(ok(await call("GET", `${N}/customers/${known}/card`, noon.desk)).skinNote).toBe("Dry scalp");
    // The other salon's card stays its own until he books there.
    expect((await admin.query("SELECT user_id FROM customer WHERE id = $1", [elsewhere])).rows[0].user_id).toBeNull();
    for (const r of res) ok(await call("POST", `${N}/appointments/${r.body.id}/cancel`, token));
  });
});

describe("wall screen and door tablet", () => {
  it("shows first names and initials only, with no numbers", async () => {
    const seat = (await admin.query("SELECT id FROM appointment WHERE tenant_id = $1 AND staff_id = $2 AND status = 'checked_in'", [noon.tenant, noon.ben])).rows[0].id;
    expect(ok(await call("POST", `${N}/appointments/${seat}/start`, noon.benToken)).startedAt).toBeTruthy();
    const s = ok(await call("GET", `${N}/screen`));
    expect(s.chairs.find((c: any) => c.name === "Ben")).toMatchObject({ state: "busy", with: "Person1 L." });
    const raw = JSON.stringify(s);
    expect(raw).not.toMatch(/Lastname/);
    expect(raw).not.toMatch(/55502/);
    expect(Object.keys(s.chairs[0]).sort()).toEqual(["endsAt", "name", "next", "staffId", "state", "then", "with"]);
    // The public line has no names of other people at all.
    expect(JSON.stringify((await call("GET", `${N}/line`)).body)).not.toMatch(/Person/);
  });

  it("checks in today's booking by phone, and says the same for a stranger and for no booking", async () => {
    const start = Math.ceil((Date.now() + 3 * HOUR) / (15 * MINUTE)) * 15 * MINUTE;
    const h = ok(await call("POST", `${N}/appointments`, people[6], { serviceIds: [noon.cut], staff: noon.ann, start: new Date(start).toISOString(), idempotencyKey: key() }), 201);
    ok(await call("POST", `${N}/appointments/${h.id}/confirm`, people[6]));
    const check = (phone: string, base = N) => call("POST", `${base}/screen/check-in`, undefined, { phone });
    const unknown = await check("+19998887777");
    expect(unknown.status).toBe(404);
    expect((await check(phoneOf(7))).body).toEqual(unknown.body); // a real person without a booking
    expect((await check(phoneOf(6), H)).body).toEqual(unknown.body); // booked at another salon
    expect((await check("6")).body).toEqual(unknown.body);
    const done = ok(await check("(555) 020-0106"));
    expect(done).toEqual({ name: "Person6 L.", staffName: "Ann", at: new Date(start).toISOString() });
    expect(ok(await check(phoneOf(6)))).toEqual(done); // twice is fine
    expect(ok(await call("GET", `${N}/appointments/${h.id}`, people[6])).status).toBe("checked_in");
  });
});

describe("your usual", () => {
  it("offers the last visit again at real open times", async () => {
    expect((await call("GET", `${H}/me/usual`)).status).toBe(401);
    expect(ok(await call("GET", `${H}/me/usual`, people[9])).usual).toBeNull();
    const { usual } = ok(await call("GET", `${H}/me/usual`, sam));
    expect(usual.next.length).toBeGreaterThan(0);
    expect(usual.next.length).toBeLessThanOrEqual(4);
    const last = await admin.query("SELECT a.staff_id FROM appointment a JOIN customer c ON c.id = a.customer_id JOIN app_user u ON u.id = c.user_id WHERE u.phone = $1 AND a.status = 'completed' ORDER BY a.service_start DESC LIMIT 1", [P.sam]);
    expect(usual.staffId).toBe(last.rows[0].staff_id);
    const h = ok(await call("POST", `${H}/appointments`, sam, { serviceIds: usual.serviceIds, staff: usual.staffId, start: usual.next[0], idempotencyKey: key() }), 201);
    expect(h.totalMinor).toBe(usual.priceMinor);
    ok(await call("POST", `${H}/appointments/${h.id}/cancel`, sam));
  });
});

describe("cuts, card and marks", () => {
  const at = onDay(nextWeekday(3, 19));
  const cut = { title: "Low fade", neckMm: 0, sidesFromMm: 3, sidesToMm: 9.5, topMm: 50, beardMm: null, note: "Scissors on top" };
  let a: any;
  let customerId: string;

  it("takes a note and a yes from the customer himself", async () => {
    a = await book(people[7]!, "Tomas", at("12:00"));
    expect(a.startedAt).toBeNull();
    const url = `${H}/appointments/${a.id}`;
    expect(ok(await call("PUT", `${url}/note`, people[7], { note: "Growing the top out" })).note).toBe("Growing the top out");
    expect((await call("PUT", `${url}/note`, people[7], { note: "x".repeat(301) })).status).toBe(400);
    expect((await call("PUT", `${url}/note`, people[8], { note: "x" })).status).toBe(404);
    expect((await call("POST", `${url}/coming`, people[8])).status).toBe(404);
    const yes = ok(await call("POST", `${url}/coming`, people[7]));
    expect(yes.confirmedAt).toBeTruthy();
    expect(ok(await call("POST", `${url}/coming`, people[7])).confirmedAt).toBe(yes.confirmedAt);
  });

  it("saves the cut from the barber who did it and shows it to the customer", async () => {
    const url = `${H}/appointments/${a.id}/cut`;
    expect((await call("PUT", url, tomas, cut)).body.code).toBe("not_started");
    ok(await call("POST", `${H}/appointments/${a.id}/start`, tomas));
    expect((await call("PUT", url, kenji, cut)).status).toBe(403);
    expect((await call("PUT", url, people[7], cut)).status).toBe(403);
    expect((await call("PUT", url, tomas, { ...cut, sidesFromMm: 12 })).body.code).toBe("invalid_sides");
    const saved = ok(await call("PUT", url, tomas, cut));
    expect(saved).toMatchObject({ sidesToMm: 9.5, beardMm: null, staff: { name: "Tomas" } });
    expect(ok(await call("PUT", url, tomas, { ...cut, topMm: 62 })).id).toBe(saved.id);
    expect(ok(await call("GET", `${H}/me/cuts`, people[7])).cuts).toMatchObject([{ id: saved.id, topMm: 62 }]);
    expect(ok(await call("GET", `${H}/me/cuts`, people[8])).cuts).toEqual([]);
    expect(ok(await call("GET", `${N}/me/cuts`, people[7])).cuts).toEqual([]);
  });

  it("opens the card to the shop and to barbers who served him, in this salon only", async () => {
    customerId = ok(await call("GET", `${H}/appointments/${a.id}`, tomas)).customer.id;
    const url = `${H}/customers/${customerId}/card`;
    const card = ok(await call("GET", url, tomas));
    expect(card).toMatchObject({ name: "Person7 Lastname7", phone: phoneOf(7), noShows: 0, lateCancels: 0, usualTipPercent: null, packs: [] });
    expect(card.cuts).toHaveLength(1);
    expect((await call("GET", url, kenji)).status).toBe(404);
    expect((await call("PUT", url, kenji, { skinNote: "x" })).status).toBe(404);
    expect((await call("GET", url, people[7])).status).toBe(403);
    expect((await call("GET", url)).status).toBe(401);
    expect((await call("GET", `${N}/customers/${customerId}/card`, noon.boss)).status).toBe(404);
    expect((await call("GET", url, noon.boss)).status).toBe(403);
    expect(ok(await call("PUT", url, tomas, { skinNote: "Sensitive neck" }))).toMatchObject({ skinNote: "Sensitive neck", preferences: "" });
    expect(ok(await call("PUT", url, maya, { preferences: "Quiet" }))).toMatchObject({ skinNote: "Sensitive neck", preferences: "Quiet" });
  });

  it("does not let a barber use a phone number to open a stranger's card", async () => {
    // Person 6 is booked with Ann, not with Ben.
    const r = ok(await call("POST", `${N}/line/shop`, noon.benToken, { name: "Zed", phone: phoneOf(6), serviceIds: [noon.beard], staff: noon.ben }), 201);
    expect(JSON.stringify(r)).not.toContain("Lastname6");
    const zed = r.people.find((p: any) => p.name === "Zed");
    const linked = await admin.query("SELECT c.user_id FROM queue_entry q JOIN customer c ON c.id = q.customer_id WHERE q.id = $1", [zed.id]);
    expect(linked.rows[0].user_id).toBeNull();
    ok(await call("POST", `${N}/line/${zed.id}/leave`, noon.desk));
  });

  it("counts a late cancellation on the card", async () => {
    const b = await book(people[7]!, "Tomas", at("16:00"));
    await admin.query(`UPDATE appointment SET policy_snapshot = policy_snapshot || '{"safety.salonCancelCutoffHours": 5000}' WHERE id = $1`, [b.id]);
    ok(await call("POST", `${H}/appointments/${b.id}/cancel`, people[7]));
    expect(ok(await call("GET", `${H}/customers/${customerId}/card`, maya)).lateCancels).toBe(1);
  });

  it("waives a no-show fee for the shop side only", async () => {
    const b = await book(people[8]!, "Tomas", at("17:00"));
    const c = await book(people[3]!, "Tomas", at("18:00"));
    await admin.query(`UPDATE appointment SET policy_snapshot = policy_snapshot || '{"safety.noShowFee": {"kind":"fixed","amountMinor":1000}}' WHERE id = ANY($1)`, [[b.id, c.id]]);
    const miss = (id: string, token: string, body?: unknown) => call("POST", `${H}/appointments/${id}/no-show`, token, body);
    expect((await miss(b.id, tomas, { waiveFee: true })).status).toBe(403);
    expect((await miss(b.id, maya, { waiveFee: false })).status).toBe(400);
    expect(ok(await miss(b.id, maya, { waiveFee: true }))).toMatchObject({ status: "no_show", feeMinor: 0 });
    expect(ok(await miss(c.id, tomas))).toMatchObject({ status: "no_show", feeMinor: 1000 });
  });
});

describe("a home visit", () => {
  const at = onDay(nextWeekday(4, 19));
  it("waits in the barber's requests, then marks him inside and outside", async () => {
    const h = ok(await call("POST", `${H}/appointments`, people[9], {
      serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Idris"], start: at("14:00"), place: "home",
      address: { line1: "88 Avenue C", lat: 40.7228, lng: -73.9785 }, idempotencyKey: key(),
    }), 201);
    const url = `${H}/appointments/${h.id}`;
    ok(await call("POST", `${url}/confirm`, people[9]));
    const asks = ok(await call("GET", `${H}/my-chair/requests`, idris)).appointments;
    expect(asks.map((x: any) => x.id)).toEqual([h.id]);
    expect(JSON.stringify(asks)).not.toContain("88 Avenue C");
    expect(ok(await call("GET", `${H}/my-chair/requests`, rafael)).appointments).toEqual([]);
    for (const [token, status] of [[maya, 403], [people[9], 403], [undefined, 401]] as const) {
      expect((await call("GET", `${H}/my-chair/requests`, token)).status).toBe(status);
    }
    expect((await call("POST", `${url}/inside`, idris)).status).toBe(409); // not accepted yet
    ok(await call("POST", `${url}/accept`, idris));
    expect((await call("POST", `${url}/outside`, idris)).body.code).toBe("not_inside");
    for (const token of [rafael, maya, people[9]]) expect((await call("POST", `${url}/inside`, token)).status).toBe(403);
    const inside = ok(await call("POST", `${url}/inside`, idris));
    expect(inside).toMatchObject({ status: "in_chair", leftAt: null });
    expect(inside.arrivedAt && inside.startedAt).toBeTruthy();
    expect(ok(await call("POST", `${url}/inside`, idris)).arrivedAt).toBe(inside.arrivedAt);
    const out = ok(await call("POST", `${url}/outside`, idris));
    expect(out.status).toBe("in_chair"); // checkout finishes it
    expect(out.leftAt).toBeTruthy();
  });
  it("refuses the marks on a salon visit", async () => {
    const b = await book(people[9]!, "Idris", at("11:00"));
    expect((await call("POST", `${H}/appointments/${b.id}/inside`, idris)).body.code).toBe("not_home");
  });
});

/** A visit in the noon shop, written straight to the database. Minutes from now. */
const put = async (staff: string, customer: string, from: number, len: number, status: string, extra = "") => {
  const s = new Date(Date.now() + from * MINUTE);
  const e = new Date(s.getTime() + len * MINUTE);
  const id = (await admin.query(
    `INSERT INTO appointment (tenant_id, branch_id, staff_id, staff_user_id, customer_id, period, service_start, service_end, status, source, services_minor, total_minor, currency)
     VALUES ($1,$2,$3,(SELECT user_id FROM staff WHERE id = $3),$4,tstzrange($5,$6),$5,$6,$7,'app',4000,4000,'USD') RETURNING id`,
    [noon.tenant, noon.branch, staff, customer, s, e, status])).rows[0].id as string;
  if (extra) await admin.query(`UPDATE appointment SET ${extra} WHERE id = $1`, [id]);
  return id;
};
const customer = async (name: string) => (await admin.query("INSERT INTO customer (tenant_id, name) VALUES ($1,$2) RETURNING id", [noon.tenant, name])).rows[0].id as string;

describe("today", () => {
  it("lists what needs someone, with money only for those who may see it", async () => {
    const unpaid = await put(noon.ann, await customer("Una Paid"), -200, 30, "completed");
    const late = await put(noon.ben, await customer("Tardy Tim"), -25, 7, "booked");
    const soon = await put(noon.ben, await customer("Newt First"), 90, 30, "booked");
    await admin.query("INSERT INTO product (tenant_id, name, stock, reorder_at) VALUES ($1,'Beard oil',1,4)", [noon.tenant]);
    const today = DateTime.now().setZone(noon.zone);
    await admin.query(
      `INSERT INTO tender (tenant_id, method, amount_minor, business_date, at) VALUES ($1,'cash',5000,$2,now()), ($1,'gift_card',900,$2,now()), ($1,'cash',-1000,$2,now()),
         ($1,'cash',7000,$3,now() - interval '7 days 1 hour'), ($1,'cash',100,$3,now() - interval '6 days 23 hours')`,
      [noon.tenant, today.toISODate(), today.minus({ weeks: 1 }).toISODate()],
    );
    await admin.query("INSERT INTO time_off (tenant_id, staff_id, period, kind, status) VALUES ($1,$2,tstzrange(now() + interval '5 days', now() + interval '6 days'),'leave','requested')", [noon.tenant, noon.ann]);
    const b = ok(await call("GET", `${N}/today`, noon.boss));
    expect(b).toMatchObject({ takenMinor: 4000, lastWeekByNowMinor: 7000, visitsDone: 1, closed: false });
    expect(b.expectedMinor).toBeGreaterThan(b.takenMinor);
    const need = (kind: string) => b.needs.find((n: any) => n.kind === kind);
    expect(need("unpaid")).toMatchObject({ refId: unpaid, title: "Una P. has not paid" });
    expect(need("late")).toMatchObject({ refId: late, title: "Tardy T. has not arrived", figure: "25 min" });
    expect(need("unconfirmed")).toMatchObject({ refId: soon, detail: "First visit here" });
    expect(need("time_off").title).toBe("Ann asks for time off");
    expect(need("low_stock")).toMatchObject({ title: "Beard oil is running low", figure: "1" });
    expect(need("not_closed")).toBeTruthy();
    expect(need("gap")).toBeTruthy();
    expect(b.chairs.map((c: any) => [c.name, c.state])).toEqual([["Ann", "free"], ["Ben", "busy"]]);
    const d = ok(await call("GET", `${N}/today`, noon.desk));
    expect([d.takenMinor, d.expectedMinor, d.lastWeekByNowMinor]).toEqual([null, null, null]);
    expect(d.needs.some((n: any) => ["time_off", "not_closed", "review"].includes(n.kind))).toBe(false);
    for (const [token, status] of [[noon.annToken, 403], [people[0], 403], [maya, 403], [undefined, 401]] as const) {
      expect((await call("GET", `${N}/today`, token)).status).toBe(status);
    }
  });

  it("asks first about a barber who has been inside a home too long", async () => {
    const c = await customer("Homer Home");
    const ad = (await admin.query("INSERT INTO customer_address (tenant_id, customer_id, line1, lat, lng) VALUES ($1,$2,'1 Far St',1,1) RETURNING id", [noon.tenant, c])).rows[0].id;
    const id = await put(noon.ann, c, -400, 30, "completed", `place = 'home', address_id = '${ad}', arrived_at = now() - interval '2 hours'`);
    const b = ok(await call("GET", `${N}/today`, noon.desk));
    expect(b.needs[0]).toMatchObject({ kind: "home_check", refId: id });
    expect(JSON.stringify(b)).not.toContain("Far St");
    expect(JSON.stringify(ok(await call("GET", `${N}/screen`)))).not.toContain("Homer");
  });
});

describe("who is due and texting them", () => {
  const who: Record<string, string> = {};
  const send = (token: string | undefined, body = {}) => call("POST", `${N}/outreach`, token, { audiences: ["due"], text: "Time for a cut", preview: false, ...body });

  beforeAll(async () => {
    const make = async (name: string, staff: string, news: boolean | null) => {
      const phone = `+155504000${String(Object.keys(who).length).padStart(2, "0")}`;
      const u = news === null ? null : (await admin.query("INSERT INTO app_user (phone, name, notify_prefs) VALUES ($1,$2,$3) RETURNING id", [phone, name, JSON.stringify({ news })])).rows[0].id;
      who[name] = (await admin.query("INSERT INTO customer (tenant_id, user_id, name, phone) VALUES ($1,$2,$3,$4) RETURNING id", [noon.tenant, u, name, phone])).rows[0].id;
      for (const d of [89, 60, 31]) await put(staff, who[name]!, -d * 24 * 60, 30, "completed");
    };
    await make("Ann Yes", noon.ann, true);
    await make("Ann No", noon.ann, false);
    await make("Ben Yes", noon.ben, true);
    await make("No Account", noon.ben, null);
  });

  it("lists regulars past their usual gap, each barber his own", async () => {
    const all = ok(await call("GET", `${N}/due`, noon.desk)).due;
    expect(all.map((d: any) => [d.name, d.canText]).sort()).toEqual([["Ann No", false], ["Ann Yes", true], ["Ben Yes", true], ["No Account", false]]);
    expect(all[0]).toMatchObject({ weeksSince: 4, usualWeeks: 4 });
    expect(JSON.stringify(all)).not.toContain("+1555");
    expect(ok(await call("GET", `${N}/due`, noon.annToken)).due.map((d: any) => d.name).sort()).toEqual(["Ann No", "Ann Yes"]);
    expect((await call("GET", `${N}/due?staffId=${noon.ben}`, noon.annToken)).status).toBe(403);
    expect(ok(await call("GET", `${N}/due?staffId=${noon.ben}`, noon.boss)).due).toHaveLength(2);
    expect((await call("GET", `${N}/due`, people[0])).status).toBe(403);
    expect((await call("GET", `${N}/due`, maya)).status).toBe(403);
  });

  it("holds every permission edge", async () => {
    expect((await send(undefined)).status).toBe(401);
    for (const token of [people[0], noon.desk, noon.admin, maya]) expect((await send(token)).status).toBe(403); // desk and admin have no outreach grant
    expect((await send(noon.annToken)).status).toBe(403); // must name his own chair
    expect((await send(noon.annToken, { staffId: noon.ben })).status).toBe(403);
    expect((await send(noon.annToken, { staffId: noon.ann, audiences: ["due", "lapsed"] })).status).toBe(403);
    expect((await send(noon.boss, { text: "  " })).body.code).toBe("text_required");
    expect((await send(noon.boss, { text: "x".repeat(301) })).status).toBe(400);
    expect((await send(noon.boss, { audiences: ["waitlist"] })).body.code).toBe("date_required");
    // A barber naming someone else's customer reaches nobody.
    expect(ok(await send(noon.annToken, { staffId: noon.ann, customerIds: [who["Ben Yes"]] }))).toEqual({ willSend: 0, sent: 0, skipped: { noConsent: 0, tooSoon: 0, noPhone: 0 } });
    expect(await texts("outreach")).toHaveLength(0);
  });

  it("previews without sending, texts only people who said yes, and stops at two in 30 days", async () => {
    expect(ok(await send(noon.boss, { preview: true }))).toEqual({ willSend: 2, sent: 0, skipped: { noConsent: 2, tooSoon: 0, noPhone: 0 } });
    expect(await texts("outreach")).toHaveLength(0);
    expect(ok(await send(noon.annToken, { staffId: noon.ann }))).toMatchObject({ willSend: 1, sent: 1 });
    expect((await texts("outreach"))[0]).toMatchObject({ body: "Noon Shop: Time for a cut", pref: "news" });
    // Five sends at the same moment: Ann Yes has one left, Ben Yes two.
    const res = await Promise.all([1, 2, 3, 4, 5].map(() => send(noon.boss)));
    expect(res.reduce((n, r) => n + ok(r).sent, 0)).toBe(3);
    const per = await admin.query("SELECT count(*)::int AS n FROM outreach GROUP BY customer_id");
    expect(per.rows.map((r) => r.n)).toEqual([2, 2]);
    expect(ok(await send(noon.boss))).toEqual({ willSend: 0, sent: 0, skipped: { noConsent: 2, tooSoon: 2, noPhone: 0 } });
    // After 30 days they no longer count.
    await admin.query("UPDATE outreach SET sent_at = now() - interval '31 days' WHERE customer_id = $1", [who["Ann Yes"]]);
    expect(ok(await send(noon.boss, { preview: true, customerIds: [who["Ann Yes"]] })).willSend).toBe(1);
  });

  it("texts the waitlist for that day only, and finds the free gaps", async () => {
    const date = DateTime.now().setZone(noon.zone).plus({ days: 3 }).toISODate()!;
    ok(await call("POST", `${N}/waitlist`, people[8], { date, serviceIds: [noon.cut], staff: "any", windows: ["morning"] }), 201);
    const g = ok(await call("GET", `${N}/gaps?date=${date}`, noon.boss));
    expect(g.emptyMin).toBe(2 * 24 * 60);
    expect(g.chairs.map((c: any) => c.gaps.length)).toEqual([1, 1]);
    expect(g.audience.find((a: any) => a.key === "waitlist")).toEqual({ key: "waitlist", count: 1, canText: 1 });
    expect(g.audience.find((a: any) => a.key === "due")).toMatchObject({ count: 4, canText: 1 });
    expect(g.suggestedText).toMatch(/^Noon Shop has time on /);
    expect(ok(await send(noon.boss, { audiences: ["waitlist"], date })).sent).toBe(1);
    expect(ok(await send(noon.boss, { audiences: ["waitlist"], date: DateTime.fromISO(date).plus({ days: 1 }).toISODate() })).willSend).toBe(0);
    expect((await call("GET", `${N}/gaps?date=${date}`, noon.desk)).status).toBe(403);
    expect((await call("GET", `${N}/gaps?date=${date}`, noon.annToken)).status).toBe(403);
  });

  it("sends each line text once, even from three servers, and leaves outreach for the morning", async () => {
    const queued = async (kind: string) => (await admin.query("SELECT count(*)::int AS n FROM notification WHERE tenant_id = $1 AND template = $2 AND status = 'queued'", [noon.tenant, kind])).rows[0].n;
    const [line, news] = [await queued("text_line"), await queued("text_outreach")];
    expect(line).toBeGreaterThan(0);
    const sent = await Promise.all([1, 2, 3].map(() => sendQueuedTexts(pool, noon.tenant)));
    expect(sent.reduce((a, b) => a + b, 0)).toBe(line);
    expect(await queued("text_line")).toBe(0);
    expect(await queued("text_outreach")).toBe(news);
  });
});

describe("growth, agreements, heat and reviews", () => {
  it("shows a barber the same page as the owner, and no one else's", async () => {
    const url = `${H}/staff/${S.staff["halden:Idris"]}/growth?weeks=4`;
    const own = ok(await call("GET", url, idris));
    expect(ok(await call("GET", url, maya))).toEqual(own);
    expect(own.weeks).toHaveLength(4);
    expect(own.weeks.reduce((n: number, w: any) => n + w.visits, 0)).toBeGreaterThan(5);
    expect(own.weeks[0]).toMatchObject({ cut: null, booked: null, visits: 0 });
    expect(own.median.service).toBeGreaterThan(3);
    if (own.quote) expect(own.quote.by).toMatch(/^\S+( \S\.)?, /);
    expect((await call("GET", url, tomas)).status).toBe(403);
    expect((await call("GET", url, sam)).status).toBe(403);
    expect((await call("GET", url)).status).toBe(401);
    expect((await call("GET", `${N}/staff/${S.staff["halden:Idris"]}/growth`, noon.boss)).status).toBe(404);
  });

  it("keeps agreements both sides can tick and only the shop can word", async () => {
    const url = `${H}/staff/${S.staff["halden:Tomas"]}/agreements`;
    expect((await call("POST", url, tomas, { text: "More pay" })).status).toBe(403);
    const a = ok(await call("POST", url, maya, { text: "Lunch moves to 1:00", due: "2027-01-15" }), 201);
    expect(a).toEqual({ id: a.id, text: "Lunch moves to 1:00", due: "2027-01-15", done: false });
    const patch = (token: string | undefined, body: unknown, base = H) => call("PATCH", `${base}/agreements/${a.id}`, token, body);
    expect(ok(await patch(tomas, { done: true })).done).toBe(true);
    expect((await patch(tomas, { text: "No lunch" })).status).toBe(403);
    expect((await patch(kenji, { done: false })).status).toBe(404);
    expect((await patch(sam, { done: false })).status).toBe(404);
    expect((await patch(noon.boss, { done: false }, N)).status).toBe(404);
    expect(ok(await patch(maya, { due: null }))).toMatchObject({ due: null, done: true });
    expect(ok(await call("GET", `${H}/staff/${S.staff["halden:Tomas"]}/growth`, tomas)).agreements).toHaveLength(1);
  });

  it("maps full and quiet hours", async () => {
    const h = ok(await call("GET", `${H}/reports/heat?weeks=1`, maya));
    expect(h.hours[0]).toBe(10);
    expect(h.days).toHaveLength(7);
    expect(h.days[6].fill.every((x: any) => x === null)).toBe(true); // closed on Sunday
    expect(h.days.flatMap((d: any) => d.fill).some((x: any) => x > 0)).toBe(true);
    expect((await call("GET", `${H}/reports/heat`, idris)).status).toBe(403);
    expect((await call("GET", `${N}/reports/heat`, noon.desk)).status).toBe(403);
  });

  it("answers and hides reviews from the owner's side", async () => {
    const all = ok(await call("GET", `${H}/reviews`, maya)).reviews;
    expect(all.length).toBeGreaterThan(3);
    const r = all[0];
    await admin.query("UPDATE review SET rating_service = 2, comment = 'I waited 40 minutes' WHERE id = $1", [r.id]);
    expect(ok(await call("GET", `${H}/reviews?filter=low`, maya)).reviews.map((x: any) => x.id)).toContain(r.id);
    expect(ok(await call("GET", `${H}/today`, maya)).needs.find((n: any) => n.kind === "review")).toMatchObject({ refId: r.id, title: "A 2-star review" });
    expect(ok(await call("POST", `${H}/reviews/${r.id}/reply`, maya, { text: "Sorry. We changed the lunch hour." })).reply).toMatch(/^Sorry/);
    expect(ok(await call("GET", `${H}/reviews?filter=unanswered`, maya)).reviews.map((x: any) => x.id)).not.toContain(r.id);
    expect((await call("POST", `${H}/reviews/${r.id}/hide`, maya, {})).status).toBe(400);
    expect(ok(await call("POST", `${H}/reviews/${r.id}/hide`, maya, { reason: "Names a person" })).hidden).toBe(true);
    expect(ok(await call("POST", `${H}/reviews/${r.id}/show`, maya)).hidden).toBe(false);
    for (const [token, status] of [[idris, 403], [sam, 403], [undefined, 401]] as const) expect((await call("GET", `${H}/reviews`, token)).status).toBe(status);
    expect(ok(await call("GET", `${N}/reviews`, noon.boss)).reviews).toEqual([]);
    expect((await call("POST", `${N}/reviews/${r.id}/reply`, noon.boss, { text: "x" })).status).toBe(404);
  });
});
