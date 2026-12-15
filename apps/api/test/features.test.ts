import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localInstant } from "@strop/domain";
import { admin, app, call, DEMO, ids, key, login, nextWeekday, pool } from "./helpers.js";

const P = DEMO.phones;
const H = "/v1/salons/halden";
let S: Awaited<ReturnType<typeof ids>>;
let sam: string, lena: string, maya: string, idris: string, kenji: string;
const friday = nextWeekday(5, 9);
const at = (time: string, date = friday) => new Date(localInstant(date, time, DEMO.zone)).toISOString();

beforeAll(async () => {
  S = await ids();
  [sam, lena, maya, idris, kenji] = await Promise.all([P.sam, P.lena, P.owner, P.idris, P.kenji].map(login));
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await admin.end();
});

const book = async (token: string, staff: string, time: string) => {
  const hold = await call("POST", `${H}/appointments`, token, { serviceIds: [S.services["halden:Cut"]], staff: S.staff[`halden:${staff}`], start: at(time), idempotencyKey: key() });
  expect(hold.status, JSON.stringify(hold.body)).toBe(201);
  return (await call("POST", `${H}/appointments/${hold.body.id}/confirm`, token)).body;
};

describe("time off, closures and taken times", () => {
  it("takes approved time off and salon closures out of the open times", async () => {
    const t = (await admin.query("SELECT id FROM tenant WHERE slug = 'halden'")).rows[0].id;
    const b = (await admin.query("SELECT id FROM branch WHERE tenant_id = $1", [t])).rows[0].id;
    await admin.query("INSERT INTO time_off (tenant_id, staff_id, period, kind) VALUES ($1, $2, tstzrange($3, $4), 'break')", [t, S.staff["halden:Kenji"], at("13:00"), at("14:00")]);
    await admin.query("INSERT INTO closure (tenant_id, branch_id, period, reason) VALUES ($1, $2, tstzrange($3, $4), 'Early close')", [t, b, at("17:00"), at("19:00")]);
    const r = await call("GET", `${H}/availability?date=${friday}&serviceIds=${S.services["halden:Cut"]}&staff=${S.staff["halden:Kenji"]}`);
    const slots: string[] = r.body.options[0].slots;
    expect(slots).toContain(at("12:15"));
    expect(slots).not.toContain(at("13:00"));
    expect(slots).not.toContain(at("13:30"));
    expect(slots).toContain(at("14:00"));
    expect(slots.at(-1)).toBe(at("16:15"));
  });

  it("lists taken start times so the app can show them hatched", async () => {
    await book(sam, "Tomas", "12:00");
    const r = await call("GET", `${H}/availability?date=${friday}&serviceIds=${S.services["halden:Cut"]}&staff=${S.staff["halden:Tomas"]}`);
    const o = r.body.options[0];
    expect(o.taken).toContain(at("12:00"));
    expect(o.taken).toContain(at("11:45"));
    expect(o.slots).not.toContain(at("12:00"));
    expect(o.taken).not.toContain(at("13:00"));
  });
});

describe("moving a booking", () => {
  it("moves to an open time, frees the old one, keeps the price", async () => {
    const a = await book(sam, "Idris", "10:00");
    const moved = await call("POST", `${H}/appointments/${a.id}/reschedule`, sam, { start: at("15:00") });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(moved.body).toMatchObject({ start: at("15:00"), status: "booked", totalMinor: 4500 });
    const r = await call("GET", `${H}/availability?date=${friday}&serviceIds=${S.services["halden:Cut"]}&staff=${S.staff["halden:Idris"]}`);
    expect(r.body.options[0].slots).toContain(at("10:00"));
    expect(r.body.options[0].slots).not.toContain(at("15:00"));
    // A small shift that overlaps its own old time is fine.
    const nudge = await call("POST", `${H}/appointments/${a.id}/reschedule`, sam, { start: at("15:15") });
    expect(nudge.body.start).toBe(at("15:15"));
  });

  it("refuses a taken time, a closed time, strangers and finished visits", async () => {
    const mine = await book(lena, "Idris", "11:00");
    expect((await call("POST", `${H}/appointments/${mine.id}/reschedule`, lena, { start: at("15:15") })).body.code).toBe("slot_unavailable");
    expect((await call("POST", `${H}/appointments/${mine.id}/reschedule`, lena, { start: at("22:00") })).body.code).toBe("slot_unavailable");
    expect((await call("POST", `${H}/appointments/${mine.id}/reschedule`, sam, { start: at("12:00") })).status).toBe(404);
    expect((await call("POST", `${H}/appointments/${mine.id}/reschedule`, kenji, { start: at("12:00") })).status).toBe(403);
    await call("POST", `${H}/appointments/${mine.id}/cancel`, lena);
    expect((await call("POST", `${H}/appointments/${mine.id}/reschedule`, lena, { start: at("12:00") })).body.code).toBe("invalid_status");
  });

  it("stops customers inside the cancellation window but lets the salon move it", async () => {
    const a = await book(lena, "Kenji", "10:00");
    await admin.query("UPDATE appointment SET policy_snapshot = policy_snapshot || $2::jsonb WHERE id = $1", [a.id, JSON.stringify({ "safety.salonCancelCutoffHours": 1000 })]);
    expect((await call("POST", `${H}/appointments/${a.id}/reschedule`, lena, { start: at("11:00") })).body.code).toBe("too_late");
    const byOwner = await call("POST", `${H}/appointments/${a.id}/reschedule`, maya, { start: at("11:00") });
    expect(byOwner.body.start).toBe(at("11:00"));
  });
});

describe("barber profile", () => {
  it("shows the barber's own prices, ratings and reviews with short names", async () => {
    const r = await call("GET", `${H}/staff/${S.staff["halden:Idris"]}`);
    expect(r.status).toBe(200);
    expect(r.body.services.find((s: any) => s.name === "Cut")).toMatchObject({ priceMinor: 4500, homePriceMinor: 6000 });
    expect(r.body.homeVisits).toMatchObject({ calloutFeeMinor: 1500 });
    expect(r.body.rating.count).toBeGreaterThanOrEqual(5);
    expect(r.body.rating.service).toBeGreaterThan(3);
    for (const rev of r.body.reviews) expect(rev.by).toMatch(/^\S+( \S\.)?$/);
    expect((await call("GET", `${H}/staff/not-an-id`)).status).toBe(404);
  });
});

describe("evaluation and earnings", () => {
  const from = nextWeekday(1, -10);
  const to = nextWeekday(1, 1);
  it("gives the owner a scorecard per barber next to the salon median", async () => {
    const r = await call("GET", `${H}/reports/evaluation?from=${from}&to=${to}`, maya);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.staff).toHaveLength(4);
    const card = r.body.staff.find((c: any) => c.name === "Idris");
    expect(card.visits).toBeGreaterThan(5);
    expect(card.utilization).toBeGreaterThan(0);
    expect(card.utilization).toBeLessThanOrEqual(1);
    expect(card.returningRate).toBeGreaterThan(0);
    expect(r.body.salonMedian.ratingService).toBeGreaterThan(3);
    expect(card).not.toHaveProperty("rank");
  });
  it("shows a barber only his own card and money", async () => {
    const r = await call("GET", `${H}/reports/evaluation?from=${from}&to=${to}`, idris);
    expect(r.body.staff.map((c: any) => c.name)).toEqual(["Idris"]);
    const e = await call("GET", `${H}/staff/${S.staff["halden:Idris"]}/earnings?from=${from}&to=${to}`, idris);
    expect(e.status).toBe(200);
    expect(e.body.earnedMinor).toBe(e.body.byDay.reduce((n: number, d: any) => n + d.earnedMinor, 0));
    expect(e.body.earnedMinor).toBeGreaterThan(0);
    expect((await call("GET", `${H}/staff/${S.staff["halden:Tomas"]}/earnings?from=${from}&to=${to}`, idris)).status).toBe(403);
    expect((await call("GET", `${H}/reports/evaluation?from=${from}&to=${to}`, sam)).status).toBe(403);
  });
});

describe("managing the team and services", () => {
  const newPhone = "+15550107777";
  it("adds a barber who can then be booked and can sign in to his chair", async () => {
    const body = { name: "Ana", phone: newPhone, commissionPercent: 55, days: [5, 6], from: "10:00", to: "16:00" };
    expect((await call("POST", `${H}/team`, idris, body)).status).toBe(403);
    expect((await call("POST", `${H}/team`, maya, { ...body, phone: "123" })).body.code).toBe("invalid_phone");
    const made = await call("POST", `${H}/team`, maya, body);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const ana = made.body.staff.find((s: any) => s.name === "Ana");
    expect(ana).toMatchObject({ commissionPercent: 55, active: true });
    expect((await call("POST", `${H}/team`, maya, body)).body.code).toBe("already_on_team");
    const slots = await call("GET", `${H}/availability?date=${friday}&serviceIds=${S.services["halden:Cut"]}&staff=${ana.id}`);
    expect(slots.body.options[0].slots[0]).toBe(at("10:00"));
    const anaToken = await login(newPhone);
    const cal = await call("GET", `${H}/calendar?date=${friday}`, anaToken);
    expect(cal.body.staff.map((s: any) => s.name)).toEqual(["Ana"]);
  });

  it("will not remove a barber with upcoming bookings, and hides him once removed", async () => {
    const team = (await call("GET", `${H}/team`, maya)).body.staff;
    const ana = team.find((s: any) => s.name === "Ana");
    const hold = await call("POST", `${H}/appointments`, sam, { serviceIds: [S.services["halden:Cut"]], staff: ana.id, start: at("14:00"), idempotencyKey: key() });
    await call("POST", `${H}/appointments/${hold.body.id}/confirm`, sam);
    const blocked = await call("PATCH", `${H}/team/${ana.id}`, maya, { active: false });
    expect(blocked.body.code).toBe("has_bookings");
    await call("POST", `${H}/appointments/${hold.body.id}/cancel`, maya);
    expect((await call("PATCH", `${H}/team/${ana.id}`, maya, { active: false, commissionPercent: 50 })).status).toBe(200);
    const publicStaff = (await call("GET", `${H}/staff`)).body.staff.map((s: any) => s.name);
    expect(publicStaff).not.toContain("Ana");
  });

  it("adds and reprices services without touching booked visits", async () => {
    const booked = await book(lena, "Tomas", "16:00");
    const cutId = S.services["halden:Cut"];
    const up = await call("PATCH", `${H}/manage/services/${cutId}`, maya, { priceMinor: 4200 });
    expect(up.body.services.find((s: any) => s.id === cutId).priceMinor).toBe(4200);
    expect((await call("GET", `${H}/appointments/${booked.id}`, lena)).body.totalMinor).toBe(3800);
    const add = await call("POST", `${H}/manage/services`, maya, { name: "Hot towel shave", kind: "main", durationMin: 30, priceMinor: 3500 });
    expect(add.status).toBe(201);
    const shave = add.body.services.find((s: any) => s.name === "Hot towel shave");
    const slots = await call("GET", `${H}/availability?date=${friday}&serviceIds=${shave.id}`);
    expect(slots.body.options.length).toBeGreaterThanOrEqual(4);
    expect((await call("POST", `${H}/manage/services`, maya, { name: "hot towel shave", kind: "main", durationMin: 30, priceMinor: 1 })).body.code).toBe("duplicate");
    expect((await call("POST", `${H}/manage/services`, idris, { name: "X", kind: "main", durationMin: 30, priceMinor: 1 })).status).toBe(403);
    await call("PATCH", `${H}/manage/services/${shave.id}`, maya, { active: false });
    expect((await call("GET", `${H}/services`)).body.services.map((s: any) => s.name)).not.toContain("Hot towel shave");
    await call("PATCH", `${H}/manage/services/${cutId}`, maya, { priceMinor: 3800 });
  });
});
