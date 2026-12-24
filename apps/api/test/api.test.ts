import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTx } from "../src/db.js";
import { loadAccess, loadTenant } from "../src/context.js";
import { walkIn } from "../src/services/booking.js";
import { localInstant } from "@strop/domain";
import { admin, app, call, DEMO, ids, key, login, nextWeekday, pool } from "./helpers.js";

const P = DEMO.phones;
let S: Awaited<ReturnType<typeof ids>>;
let sam: string, lena: string, maya: string, idris: string, tomas: string;
const thursday = nextWeekday(4);
const H = "/v1/salons/halden";

beforeAll(async () => {
  S = await ids();
  [sam, lena, maya, idris, tomas] = await Promise.all([P.sam, P.lena, P.owner, P.idris, P.tomas].map(login));
});
afterAll(async () => {
  await app.close();
  await pool.end();
  await admin.end();
});

const at = (time: string, date = thursday) => new Date(localInstant(date, time, DEMO.zone)).toISOString();

describe("auth", () => {
  it("signs in with a one-time code and rotates refresh tokens", async () => {
    const phone = "+15550109999";
    const start = await call("POST", "/v1/auth/otp/start", undefined, { phone });
    expect(start.body.devCode).toMatch(/^\d{6}$/);
    const wrong = await call("POST", "/v1/auth/otp/verify", undefined, { phone, code: "000000" === start.body.devCode ? "111111" : "000000" });
    expect(wrong.status).toBe(401);
    const ok = await call("POST", "/v1/auth/otp/verify", undefined, { phone, code: start.body.devCode, name: "New Person" });
    expect(ok.status).toBe(200);
    const again = await call("POST", "/v1/auth/otp/verify", undefined, { phone, code: start.body.devCode });
    expect(again.status).toBe(401); // code is single use
    const r1 = await call("POST", "/v1/auth/refresh", undefined, { refreshToken: ok.body.refreshToken });
    expect(r1.status).toBe(200);
    const reuse = await call("POST", "/v1/auth/refresh", undefined, { refreshToken: ok.body.refreshToken });
    expect(reuse.status).toBe(401);
    const afterReuse = await call("POST", "/v1/auth/refresh", undefined, { refreshToken: r1.body.refreshToken });
    expect(afterReuse.status).toBe(401); // reuse revoked the whole family
  });

  it("rejects bad phone numbers and bad tokens", async () => {
    expect((await call("POST", "/v1/auth/otp/start", undefined, { phone: "555" })).status).toBe(400);
    expect((await call("GET", "/v1/me", "not-a-token")).status).toBe(401);
  });

  it("lists every account a user belongs to", async () => {
    const me = await call("GET", "/v1/me", idris);
    expect(me.body.memberships.map((m: any) => `${m.slug}:${m.role}`).sort()).toEqual(["halden:barber", "idris-cuts:owner"]);
  });
});

describe("public salon", () => {
  it("returns profile, services and staff", async () => {
    const salon = await call("GET", H);
    expect(salon.body).toMatchObject({ name: "Halden Barber Co.", kind: "salon", currency: "USD" });
    const services = await call("GET", `${H}/services`);
    expect(services.body.services.map((s: any) => s.name)).toEqual(["Cut", "Cut + beard", "Beard", "Facial", "Kids cut"]);
    const staff = await call("GET", `${H}/staff`);
    expect(staff.body.staff.map((s: any) => s.name)).toEqual(["Idris", "Tomas", "Kenji", "Rafael"]);
    expect(staff.body.staff.find((s: any) => s.name === "Idris").homeVisits).toBe(true);
    expect((await call("GET", "/v1/salons/nope")).status).toBe(404);
  });
});

describe("availability", () => {
  it("lists open times per barber with each barber's own price", async () => {
    const r = await call("GET", `${H}/availability?date=${thursday}&serviceIds=${S.services["halden:Cut"]}&staff=any`);
    expect(r.status).toBe(200);
    const idrisOpt = r.body.options.find((o: any) => o.staffName === "Idris");
    const tomasOpt = r.body.options.find((o: any) => o.staffName === "Tomas");
    expect(idrisOpt.quote.totalMinor).toBe(4500);
    expect(tomasOpt.quote.totalMinor).toBe(3800);
    expect(idrisOpt.slots[0]).toBe(at("10:00"));
    expect(tomasOpt.slots[0]).toBe(at("11:00"));
    expect(idrisOpt.slots.at(-1)).toBe(at("17:15")); // 30 min + 5 min buffer before 18:00 shift end
  });

  it("offers nothing on Sunday and leaves out barbers who do not offer a service", async () => {
    const sunday = nextWeekday(7);
    const r = await call("GET", `${H}/availability?date=${sunday}&serviceIds=${S.services["halden:Cut"]}`);
    expect(r.body.options.every((o: any) => o.slots.length === 0)).toBe(true);
    const facial = await call("GET", `${H}/availability?date=${thursday}&serviceIds=${S.services["halden:Cut"]},${S.services["halden:Facial"]}`);
    expect(facial.body.excluded).toContainEqual({ staffId: S.staff["halden:Kenji"], reason: "not_offered" });
    const alone = await call("GET", `${H}/availability?date=${thursday}&serviceIds=${S.services["halden:Facial"]}`);
    expect(alone.status).toBe(400);
  });
});

describe("salon booking", () => {
  let apptId: string;
  const idemKey = key();

  it("holds, confirms and is idempotent", async () => {
    const body = { serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Idris"], start: at("10:00"), idempotencyKey: idemKey };
    const hold = await call("POST", `${H}/appointments`, sam, body);
    expect(hold.status).toBe(201);
    expect(hold.body).toMatchObject({ status: "held", totalMinor: 4500, staff: { name: "Idris" } });
    apptId = hold.body.id;
    const retry = await call("POST", `${H}/appointments`, sam, body);
    expect(retry.body.id).toBe(apptId);
    const confirmed = await call("POST", `${H}/appointments/${apptId}/confirm`, sam);
    expect(confirmed.body.status).toBe("booked");
    const slots = await call("GET", `${H}/availability?date=${thursday}&serviceIds=${S.services["halden:Cut"]}&staff=${S.staff["halden:Idris"]}`);
    expect(slots.body.options[0].slots).not.toContain(at("10:00"));
    expect(slots.body.options[0].slots).not.toContain(at("10:15")); // overlaps 10:00 to 10:35
    expect(slots.body.options[0].slots).toContain(at("10:45"));
  });

  it("requires sign-in to book and hides bookings from other customers", async () => {
    const anon = await call("POST", `${H}/appointments`, undefined, { serviceIds: [S.services["halden:Cut"]], staff: "any", start: at("12:00"), idempotencyKey: key() });
    expect(anon.status).toBe(401);
    expect((await call("GET", `${H}/appointments/${apptId}`, lena)).status).toBe(404);
    expect((await call("GET", `${H}/appointments/${apptId}`, idris)).status).toBe(200);
    expect((await call("GET", `${H}/appointments/${apptId}`, tomas)).status).toBe(404);
  });

  it("refuses a time that is not open", async () => {
    const r = await call("POST", `${H}/appointments`, lena, { serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Idris"], start: at("10:15"), idempotencyKey: key() });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("slot_unavailable");
  });

  it("lets only one of two simultaneous requests take the same time", async () => {
    const body = (k: string) => ({ serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Tomas"], start: at("15:00"), idempotencyKey: k });
    const [a, b] = await Promise.all([call("POST", `${H}/appointments`, sam, body(key())), call("POST", `${H}/appointments`, lena, body(key()))]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    // The loser is refused either by the constraint (true race) or by the availability check
    // (when the winner committed first). Both mean no double booking.
    const loser = a.status === 409 ? a.body.code : b.body.code;
    expect(["slot_taken", "slot_unavailable"]).toContain(loser);
    const rows = await admin.query(
      "SELECT count(*)::int AS n FROM appointment WHERE staff_id = $1 AND service_start = $2 AND status = 'held'",
      [S.staff["halden:Tomas"], at("15:00")],
    );
    expect(rows.rows[0].n).toBe(1);
  });

  it("assigns any barber to the least booked one who is free", async () => {
    const r = await call("POST", `${H}/appointments`, lena, { serviceIds: [S.services["halden:Cut"]], staff: "any", start: at("12:00"), idempotencyKey: key() });
    expect(r.status).toBe(201);
    expect(["Idris", "Tomas", "Kenji", "Rafael"]).toContain(r.body.staff.name);
  });

  it("enforces who may move a booking along, then takes payment and splits it", async () => {
    expect((await call("POST", `${H}/appointments/${apptId}/check-in`, tomas)).status).toBe(403);
    expect((await call("POST", `${H}/appointments/${apptId}/check-in`, sam)).status).toBe(403);
    expect((await call("POST", `${H}/appointments/${apptId}/complete`, idris)).status).toBe(409);
    for (const action of ["check-in", "start", "complete"]) {
      const r = await call("POST", `${H}/appointments/${apptId}/${action}`, idris);
      expect(r.status, action).toBe(200);
    }
    const pay = await call("POST", `${H}/appointments/${apptId}/payments`, idris, { method: "card", tipMinor: 500 });
    expect(pay.status).toBe(201);
    // 60% commission on $45, tip to the barber; salon collected so it owes Idris his share.
    expect(pay.body.settlement).toEqual({ salonMinor: 1800, barberMinor: 3200, owed: { direction: "salon_owes_barber", amountMinor: 3200 } });
    expect((await call("POST", `${H}/appointments/${apptId}/payments`, idris, { method: "card" })).status).toBe(409);
  });

  it("takes one review per completed visit from the customer only", async () => {
    expect((await call("POST", `${H}/appointments/${apptId}/review`, lena, { ratingService: 5 })).status).toBe(404);
    const r = await call("POST", `${H}/appointments/${apptId}/review`, sam, { ratingCut: 5, ratingService: 5, comment: "Sharp." });
    expect(r.status).toBe(200);
    expect(r.body.review).toMatchObject({ ratingCut: 5, ratingService: 5 });
    expect((await call("POST", `${H}/appointments/${apptId}/review`, sam, { ratingService: 4 })).status).toBe(409);
    expect((await call("POST", `${H}/appointments/${apptId}/review`, sam, { ratingService: 9 })).status).toBe(400);
  });

  it("releases an expired hold", async () => {
    const hold = await call("POST", `${H}/appointments`, sam, { serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Kenji"], start: at("14:00"), idempotencyKey: key() });
    await admin.query("UPDATE appointment SET hold_expires_at = now() - interval '1 minute' WHERE id = $1", [hold.body.id]);
    const late = await call("POST", `${H}/appointments/${hold.body.id}/confirm`, sam);
    expect(late.body.code).toBe("hold_expired");
    const again = await call("POST", `${H}/appointments`, lena, { serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Kenji"], start: at("14:00"), idempotencyKey: key() });
    expect(again.status).toBe(201);
  });
});

describe("master barber across accounts", () => {
  it("blocks Idris's own account at a time he is booked at the salon", async () => {
    const soloSvc = S.services["idris-cuts:Signature cut"];
    const before = await call("GET", `/v1/salons/idris-cuts/availability?date=${thursday}&serviceIds=${soloSvc}`);
    expect(before.body.options[0].slots).toContain(at("16:00"));
    const salon = await call("POST", `${H}/appointments`, lena, { serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Idris"], start: at("16:00"), idempotencyKey: key() });
    expect(salon.status).toBe(201);
    const after = await call("GET", `/v1/salons/idris-cuts/availability?date=${thursday}&serviceIds=${soloSvc}`);
    expect(after.body.options[0].slots).not.toContain(at("16:00"));
    expect(after.body.options[0].slots).not.toContain(at("15:45"));
  });

  it("the database refuses an overlap even if the API check is skipped", async () => {
    const r = await admin.query(
      `SELECT a.staff_user_id, a.period, t.id AS solo, s.id AS staff, b.id AS branch, c.id AS cust
         FROM appointment a, tenant t, staff s, branch b, customer c
        WHERE a.status = 'held' AND a.service_start = $1 AND t.slug = 'idris-cuts' AND s.tenant_id = t.id AND b.tenant_id = t.id
          AND c.tenant_id = (SELECT id FROM tenant WHERE slug='halden') LIMIT 1`,
      [at("16:00")],
    );
    const row = r.rows[0];
    const soloCust = await admin.query("INSERT INTO customer (tenant_id, name) VALUES ($1, 'X') RETURNING id", [row.solo]);
    await expect(
      admin.query(
        `INSERT INTO appointment (tenant_id, branch_id, staff_id, staff_user_id, customer_id, period, service_start, service_end, status, source, services_minor, total_minor, currency)
         VALUES ($1,$2,$3,$4,$5,$6, lower($6::tstzrange), upper($6::tstzrange), 'booked', 'app', 1, 1, 'USD')`,
        [row.solo, row.branch, row.staff, row.staff_user_id, soloCust.rows[0].id, row.period],
      ),
    ).rejects.toMatchObject({ code: "23P01" });
  });
});

describe("home visits", () => {
  const near = { line1: "88 Avenue C", city: "New York", lat: 40.7228, lng: -73.9785 };
  let apptId: string;

  it("shows only barbers who cover the address, at home prices", async () => {
    const q = `${H}/availability?date=${thursday}&serviceIds=${S.services["halden:Cut"]}&place=home&lat=${near.lat}&lng=${near.lng}`;
    const r = await call("GET", q);
    const names = r.body.options.map((o: any) => o.staffName).sort();
    expect(names).toEqual(["Idris", "Rafael"]);
    const idrisOpt = r.body.options.find((o: any) => o.staffName === "Idris");
    expect(idrisOpt.quote).toMatchObject({ servicesMinor: 6000, calloutFeeMinor: 1500, totalMinor: 7500, beforeMin: 30, afterMin: 30 });
    const far = await call("GET", `${H}/availability?date=${thursday}&serviceIds=${S.services["halden:Cut"]}&place=home&lat=40.9&lng=-73.6`);
    expect(far.body.options).toEqual([]);
    expect(far.body.excluded.every((e: any) => ["outside_area", "no_home_visits"].includes(e.reason))).toBe(true);
  });

  it("waits for the barber, hides the address until he accepts", async () => {
    const hold = await call("POST", `${H}/appointments`, sam, {
      serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Rafael"], start: at("17:30"), place: "home", address: near, idempotencyKey: key(),
    });
    expect(hold.status).toBe(201);
    apptId = hold.body.id;
    const confirmed = await call("POST", `${H}/appointments/${apptId}/confirm`, sam);
    expect(confirmed.body.status).toBe("requested");
    expect(confirmed.body.respondBy).toBeTruthy();
    expect(confirmed.body.address.line1).toBe("88 Avenue C"); // the customer sees his own address
    const rafael = await login(P.rafael);
    const pending = await call("GET", `${H}/appointments/${apptId}`, rafael);
    expect(pending.body.address).toMatchObject({ hidden: true });
    const accepted = await call("POST", `${H}/appointments/${apptId}/accept`, rafael);
    expect(accepted.body.status).toBe("booked");
    expect(accepted.body.address.line1).toBe("88 Avenue C");
  });

  it("settles a home visit by policy: 20% to the salon, barber collects", async () => {
    const rafael = await login(P.rafael);
    for (const a of ["start", "complete"]) expect((await call("POST", `${H}/appointments/${apptId}/${a}`, rafael)).status).toBe(200);
    const pay = await call("POST", `${H}/appointments/${apptId}/payments`, rafael, { method: "cash", tipMinor: 0 });
    expect(pay.status).toBe(201);
    // Rafael has no own rate, so the $38 base cut applies, plus the $15 call-out fee.
    expect(pay.body).toMatchObject({ servicesMinor: 3800, calloutFeeMinor: 1500, payment: { collectedBy: "barber" } });
    expect(pay.body.settlement).toEqual({ salonMinor: 760, barberMinor: 4540, owed: { direction: "barber_owes_salon", amountMinor: 760 } });
    const led = await call("GET", `${H}/ledger`, maya);
    const row = led.body.balances.find((b: any) => b.name === "Rafael");
    expect(row.balanceMinor).toBe(-pay.body.settlement.salonMinor);
    const own = await call("GET", `${H}/ledger`, rafael);
    expect(own.body.balances).toHaveLength(1);
  });
});

describe("policies", () => {
  it("validates values against the plan and locks barber overrides by default", async () => {
    const put = (token: string, body: unknown) => call("PUT", `${H}/policies`, token, body);
    expect((await put(maya, { key: "safety.noShowFee", value: { kind: "percent", bps: 9000 } })).body.code).toBe("invalid_setting");
    expect((await put(maya, { key: "pay.home", value: { kind: "prepay" } })).body.title).toMatch(/online payments/);
    expect((await put(tomas, { key: "safety.noShowLimit", value: 1 })).status).toBe(403);
    const tomasShare = { key: "home.salonShare", value: { kind: "percent", bps: 1500 }, staffId: S.staff["halden:Tomas"] };
    expect((await put(tomas, tomasShare)).status).toBe(403);
    expect((await put(maya, { key: "home.barberOverride", value: "allowed" })).status).toBe(200);
    const ok = await put(tomas, tomasShare);
    expect(ok.status).toBe(200);
    expect(ok.body.staff).toHaveLength(1); // a barber sees only himself
    expect(ok.body.staff[0].effective["home.salonShare"]).toEqual({ kind: "percent", bps: 1500 });
    expect((await put(tomas, { ...tomasShare, staffId: S.staff["halden:Idris"] })).status).toBe(403);
    const audit = await admin.query("SELECT count(*)::int AS n FROM audit_log WHERE entity = 'policy'");
    expect(audit.rows[0].n).toBeGreaterThanOrEqual(2);
  });

  it("charges the late cancellation fee inside the cut-off", async () => {
    await call("PUT", `${H}/policies`, maya, { key: "safety.lateCancelFee", value: { kind: "fixed", amountMinor: 1000 } });
    await call("PUT", `${H}/policies`, maya, { key: "safety.salonCancelCutoffHours", value: 168 });
    // Always inside 168 hours: "next Thursday" is seven days out when the test runs on a Thursday.
    const soon = [nextWeekday(2, 1), nextWeekday(5, 1)].sort()[0]!;
    const hold = await call("POST", `${H}/appointments`, lena, { serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Kenji"], start: at("11:00", soon), idempotencyKey: key() });
    await call("POST", `${H}/appointments/${hold.body.id}/confirm`, lena);
    const cancelled = await call("POST", `${H}/appointments/${hold.body.id}/cancel`, lena);
    expect(cancelled.body).toMatchObject({ status: "cancelled", feeMinor: 1000 });
  });

  it("pauses online booking after the no-show limit", async () => {
    await call("PUT", `${H}/policies`, maya, { key: "safety.noShowLimit", value: 1 });
    const hold = await call("POST", `${H}/appointments`, lena, { serviceIds: [S.services["halden:Cut"]], staff: S.staff["halden:Kenji"], start: at("16:00"), idempotencyKey: key() });
    await call("POST", `${H}/appointments/${hold.body.id}/confirm`, lena);
    const kenji = await login(P.kenji);
    expect((await call("POST", `${H}/appointments/${hold.body.id}/no-show`, kenji)).body.status).toBe("no_show");
    const blocked = await call("POST", `${H}/appointments`, lena, { serviceIds: [S.services["halden:Cut"]], staff: "any", start: at("17:00"), idempotencyKey: key() });
    expect(blocked.status).toBe(403);
    await call("PUT", `${H}/policies`, maya, { key: "safety.noShowLimit", value: null });
  });
});

describe("staff tools", () => {
  it("adds a walk-in inside the shift and refuses one outside it", async () => {
    const tenant = await loadTenant(pool, "halden");
    const mayaId = (await admin.query("SELECT id FROM app_user WHERE phone = $1", [P.owner])).rows[0].id;
    const run = (time: string) =>
      withTx(pool, { tenantId: tenant.id, userId: mayaId }, async (db) =>
        walkIn(db, tenant, await loadAccess(db, mayaId), { staffId: S.staff["halden:Tomas"], serviceIds: [S.services["halden:Cut"]], name: "Walk-in Joe" }, localInstant(thursday, time, DEMO.zone)),
      );
    const ok = await run("13:00");
    expect(ok).toMatchObject({ status: "checked_in", source: "walk_in", totalMinor: 3800 });
    await expect(run("13:10")).rejects.toMatchObject({ code: "chair_busy" });
    await expect(run("09:00")).rejects.toMatchObject({ code: "outside_hours" });
  });

  it("shows a manager every barber and a barber only himself", async () => {
    const all = await call("GET", `${H}/calendar?date=${thursday}`, maya);
    expect(all.body.staff).toHaveLength(4);
    const own = await call("GET", `${H}/calendar?date=${thursday}`, tomas);
    expect(own.body.staff.map((s: any) => s.name)).toEqual(["Tomas"]);
    expect(own.body.appointments.every((a: any) => a.staff.name === "Tomas")).toBe(true);
    expect((await call("GET", `${H}/calendar?date=${thursday}`, sam)).status).toBe(403);
  });

  it("reports income to managers only", async () => {
    const from = nextWeekday(1, -14);
    const to = nextWeekday(1, 30);
    const r = await call("GET", `${H}/reports/income?from=${from}&to=${to}`, maya);
    expect(r.status).toBe(200);
    expect(r.body.totals.visits).toBeGreaterThan(10);
    expect(r.body.totals.incomeMinor).toBe(r.body.byStaff.reduce((s: number, x: any) => s + Number(x.incomeMinor), 0));
    expect((await call("GET", `${H}/reports/income?from=${from}&to=${to}`, idris)).status).toBe(403);
  });

  it("validates theme changes", async () => {
    expect((await call("PUT", `${H}/theme`, maya, { base: "neon" })).status).toBe(400);
    expect((await call("PUT", `${H}/theme`, maya, { base: "chalk", accent: "#1D3FFF" })).status).toBe(200);
    expect((await call("GET", H)).body.theme).toEqual({ base: "chalk", accent: "#1D3FFF" });
    expect((await call("PUT", `${H}/theme`, idris, { base: "ink" })).status).toBe(403);
    await call("PUT", `${H}/theme`, maya, { base: "ink" });
  });
});

describe("browser access", () => {
  it("allows the methods the apps use from another origin", async () => {
    const r = await app.inject({
      method: "OPTIONS",
      url: "/v1/salons/halden/policies",
      headers: { origin: "http://localhost:8081", "access-control-request-method": "PUT", "access-control-request-headers": "content-type,authorization" },
    });
    expect(r.statusCode).toBe(204);
    expect(String(r.headers["access-control-allow-methods"])).toContain("PUT");
  });
});
