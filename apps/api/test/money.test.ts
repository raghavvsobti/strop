import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer } from "../src/server.js";
import { admin, app, call, DEMO, ids, login, pool } from "./helpers.js";

const P = DEMO.phones;
const H = "/v1/salons/halden";
const today = DateTime.now().setZone(DEMO.zone).toISODate()!;
let S: Awaited<ReturnType<typeof ids>>;
let sam: string, lena: string, maya: string, idris: string, tomas: string;
let tenant: string, branch: string, samId: string, lenaId: string;
const products: Record<string, string> = {};
const svc = (name: string) => S.services[`halden:${name}`]!;
const chair = (name: string) => S.staff[`halden:${name}`]!;
const q1 = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows[0];

beforeAll(async () => {
  S = await ids();
  [sam, lena, maya, idris, tomas] = await Promise.all([P.sam, P.lena, P.owner, P.idris, P.tomas].map(login));
  tenant = (await q1("SELECT id FROM tenant WHERE slug = 'halden'")).id;
  branch = (await q1("SELECT id FROM branch WHERE tenant_id = $1", [tenant])).id;
  samId = (await q1("SELECT c.id FROM customer c JOIN app_user u ON u.id = c.user_id WHERE u.phone = $1 AND c.tenant_id = $2", [P.sam, tenant])).id;
  lenaId = (await q1("SELECT c.id FROM customer c JOIN app_user u ON u.id = c.user_id WHERE u.phone = $1 AND c.tenant_id = $2", [P.lena, tenant])).id;
  for (const r of (await admin.query("SELECT id, name FROM product WHERE tenant_id = $1", [tenant])).rows) products[r.name.split(/[ ,]/)[0]] = r.id;
  // Test files share a database and run in any order: move what others did today out of the way.
  for (const t of ["payment", "tender", "refund", "sale", "ledger_entry"]) {
    await admin.query(`UPDATE ${t} SET business_date = business_date - 100 WHERE tenant_id IN (SELECT id FROM tenant WHERE slug IN ('halden', 'idris-cuts')) AND business_date = $1`, [today]);
  }
  await admin.query("UPDATE payment SET receipt_no = NULL WHERE tenant_id = $1", [tenant]);
  await admin.query(
    `UPDATE appointment SET status = 'cancelled' WHERE (service_start AT TIME ZONE $1)::date = $2 AND (status IN ('held','requested','booked','checked_in','in_chair')
       OR (status = 'completed' AND NOT EXISTS (SELECT 1 FROM payment p WHERE p.appointment_id = appointment.id)))`,
    [DEMO.zone, today],
  );
  await admin.query("UPDATE customer SET name = CASE id WHEN $1 THEN 'Sam Reyes' ELSE 'Lena Park' END WHERE id IN ($1, $2)", [samId, lenaId]);
  await admin.query("UPDATE tenant SET cash_float_minor = 10000 WHERE id = $1", [tenant]);
  await admin.query("UPDATE product SET stock = 500 WHERE tenant_id = $1 AND price_minor IS NOT NULL", [tenant]);
});
afterAll(async () => {
  // Other files share this database: leave the days open and the deals as they were seeded.
  await admin.query("UPDATE day_close SET reopened_at = now() WHERE reopened_at IS NULL");
  await admin.query("UPDATE staff SET deal = 'share', commission_bps = 6000 WHERE tenant_id = $1", [tenant]);
  // And take away the visits written here, so nobody is served, seen or owed because of this file.
  const mine = [made];
  await admin.query("DELETE FROM ledger_entry WHERE tenant_id = $1 AND (settled_at IS NULL OR appointment_id = ANY($2))", [tenant, made]);
  for (const t of ["tender", "refund", "payment", "appointment_item"]) await admin.query(`DELETE FROM ${t} WHERE appointment_id = ANY($1)`, mine);
  await admin.query("DELETE FROM sale_line WHERE sale_id IN (SELECT id FROM sale WHERE appointment_id = ANY($1))", mine);
  await admin.query("DELETE FROM sale WHERE appointment_id = ANY($1)", mine);
  await admin.query("DELETE FROM appointment WHERE id = ANY($1)", mine);
  await app.close();
  await pool.end();
  await admin.end();
});

const slots: Record<string, number> = {};
/** Every visit this file wrote, for the clean-up at the end. */
const made: string[] = [];
/** A visit that starts today and is in the chair. Written straight to the database, so any hour of the day works. */
async function visit(staff: string, o: { service?: string; price?: number; status?: string; customer?: string; home?: boolean; callout?: number } = {}): Promise<string> {
  const n = (slots[staff] = (slots[staff] ?? -1) + 1);
  const start = DateTime.fromISO(today, { zone: DEMO.zone }).startOf("day").plus({ minutes: n * 5 });
  const service = o.service ?? "Cut";
  const price = o.price ?? 3800;
  const callout = o.callout ?? 0;
  const customer = o.customer ?? lenaId;
  const address = o.home
    ? (await q1("INSERT INTO customer_address (tenant_id, customer_id, line1, lat, lng) VALUES ($1,$2,'1 Road',40.7,-73.9) RETURNING id", [tenant, customer])).id
    : null;
  const id = (await q1(
    `INSERT INTO appointment (tenant_id, branch_id, staff_id, staff_user_id, customer_id, period, service_start, service_end, status, source, place, address_id,
       services_minor, callout_fee_minor, total_minor, currency)
     SELECT $1, $2, s.id, s.user_id, $4, tstzrange($5, $6, '[)'), $5, $6, $7, 'app', $8, $9, $10::bigint, $11::bigint, $10::bigint + $11::bigint, 'USD' FROM staff s WHERE s.id = $3 RETURNING id`,
    [tenant, branch, chair(staff), customer, start.toJSDate(), start.plus({ minutes: 5 }).toJSDate(), o.status ?? "in_chair", o.home ? "home" : "salon", address, price, callout],
  )).id;
  made.push(id);
  await admin.query("INSERT INTO appointment_item (tenant_id, appointment_id, service_id, name, price_minor, duration_min) VALUES ($1,$2,$3,$4,$5,30)", [tenant, id, svc(service), service, price]);
  return id;
}
const pay = (id: string, token: string, body: Record<string, unknown>) => call("POST", `${H}/appointments/${id}/checkout`, token, { tipMinor: 0, ...body });
const cash = (amountMinor: number) => [{ method: "cash", amountMinor }];
/** Step over the double tap guard, which looks a few seconds back. */
const later = async () => {
  for (const t of ["sale", "refund", "stock_move"]) await admin.query(`UPDATE ${t} SET at = at - interval '1 minute' WHERE tenant_id = $1`, [tenant]);
  await admin.query("UPDATE customer_pack SET created_at = created_at - interval '1 minute'");
};
const day = async () => (await call("GET", `${H}/day?date=${today}`, maya)).body;
const giftCard = async (amountMinor: number) => {
  await later();
  const r = await call("POST", `${H}/gift-cards`, maya, { amountMinor, toName: "Marcus", tenders: [{ method: "card", amountMinor }] });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.code as string;
};
const packId = async () => (await call("GET", `${H}/packs`)).body.packs.find((p: any) => p.visits === 5).id as string;
const buyPack = async (customerId: string) => {
  await later();
  const r = await call("POST", `${H}/packs/${await packId()}/sell`, maya, { customerId, tenders: [{ method: "card", amountMinor: 17000 }] });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
};

describe("a whole random day adds up", () => {
  // Small seeded generator: the same day every run, printed on failure.
  const seed = Number(process.env.MONEY_SEED ?? 20261217);
  let state = seed;
  const rnd = (n: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * n);
  };

  it(`tenders, drawer, shares and reports agree (seed ${seed})`, async () => {
    const put = (name: string, body: unknown) => call("PUT", `${H}/pay-deals/${chair(name)}`, maya, body);
    expect((await put("Idris", { deal: "share", commissionPercent: 60, productPercent: 10 })).status).toBe(200);
    expect((await put("Tomas", { deal: "share", commissionPercent: 55.5, productPercent: 12.5 })).status).toBe(200);
    expect((await put("Kenji", { deal: "wage", wageDayMinor: 12000, wageTargetMinor: 20000, wageAbovePercent: 30, productPercent: 10 })).status).toBe(200);
    expect((await put("Rafael", { deal: "rent", rentWeekMinor: 25000, productPercent: 5 })).status).toBe(200);
    const productBps: Record<string, number> = { Idris: 1000, Tomas: 1250, Kenji: 1000, Rafael: 500 };
    const price: Record<string, number> = { Matte: 1800, Beard: 1600, Sea: 1500 };
    const bps = (n: number, b: number) => Math.round((n * b) / 10_000);
    const balances = async () => Object.fromEntries((await call("GET", `${H}/ledger`, maya)).body.balances.map((b: any) => [b.name, b.balanceMinor]));
    const balancesBefore = await balances();

    // The test keeps its own books, worked out from the rules and not from the API's answers.
    const books = { taken: 0, drawer: 0, tips: 0, products: 0, packsGifts: 0, discounts: 0, refunds: 0, services: 0, visits: 0 };
    const gets: Record<string, number> = { Idris: 0, Tomas: 0, Kenji: 0, Rafael: 0 };
    const held: Record<string, number> = { Idris: 0, Tomas: 0, Kenji: 0, Rafael: 0 };
    let kenjiWork = 0;
    const gifts: { code: string; left: number }[] = [];
    const packs: { id: string; left: number }[] = [];
    const paid: { id: string; staff: string; money: number; gift: number; back: number }[] = [];
    const take = (tenders: { method: string; amountMinor: number }[], byBarber?: string) => {
      for (const t of tenders) {
        if (t.method === "gift_card") continue;
        books.taken += t.amountMinor;
        if (byBarber) held[byBarber]! += t.amountMinor;
        else if (t.method === "cash") books.drawer += t.amountMinor;
      }
    };

    for (let i = 0; i < 45; i++) {
      await later();
      const what = i < 4 ? 0 : rnd(10);
      if (what === 7) {
        const amount = 1000 + rnd(9000);
        gifts.push({ code: await giftCard(amount), left: amount });
        books.packsGifts += amount;
        books.taken += amount;
      } else if (what === 8) {
        packs.push({ id: (await buyPack(lenaId)).id, left: 5 });
        books.packsGifts += 17000;
        books.taken += 17000;
      } else if (what === 9) {
        const qty = 1 + rnd(3);
        const seller = rnd(2) ? ["Idris", "Tomas", "Kenji", "Rafael"][rnd(4)]! : null;
        const tenders = cash(price.Sea! * qty);
        const r = await call("POST", `${H}/sales`, maya, { items: [{ productId: products.Sea, qty }], ...(seller ? { staffId: chair(seller) } : {}), tenders });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
        books.products += price.Sea! * qty;
        if (seller) gets[seller]! += bps(price.Sea! * qty, productBps[seller]!);
        take(tenders);
      } else if (what === 6 && paid.length) {
        const v = paid[rnd(paid.length)]!;
        const left = v.money - v.back;
        if (left < 1) continue;
        const amount = 1 + rnd(left);
        const method = rnd(2) ? "cash" : "card";
        const r = await call("POST", `${H}/refunds`, maya, { appointmentId: v.id, amountMinor: amount, bearer: rnd(2) ? "both" : "salon", method, reason: "Not happy" });
        expect(r.status, JSON.stringify(r.body)).toBe(200);
        v.back += amount;
        books.refunds += amount;
        books.taken -= amount;
        if (method === "cash") books.drawer -= amount;
        const back = Number((await q1("SELECT barber_minor FROM refund WHERE appointment_id = $1 ORDER BY at DESC LIMIT 1", [v.id])).barber_minor);
        expect(back).toBeGreaterThanOrEqual(0);
        expect(back).toBeLessThanOrEqual(amount);
        gets[v.staff]! -= back;
      } else {
        const staff = ["Idris", "Tomas", "Kenji", "Rafael"][i < 4 ? i : rnd(4)]!;
        const home = staff === "Idris" && rnd(3) === 0;
        const services = 2000 + rnd(5000);
        const callout = home ? 1500 : 0;
        const id = await visit(staff, { price: services, home, callout });
        const tip = rnd(3) ? rnd(1500) : 0;
        const pack = !home && rnd(3) === 0 ? packs.find((p) => p.left > 0) : undefined;
        const cover = pack ? services : 0;
        const discount = pack || rnd(4) ? 0 : rnd(1500);
        const items = rnd(3) === 0 ? [{ productId: products.Matte!, qty: 1 }, ...(rnd(2) ? [{ productId: products.Beard!, qty: 2 }] : [])] : [];
        const goods = items.reduce((n, x) => n + x.qty * (x.productId === products.Matte ? price.Matte! : price.Beard!), 0);
        const due = services + callout - cover - discount + tip + goods;
        const tenders: { method: string; amountMinor: number; giftCode?: string }[] = [];
        let rest = due;
        const gift = gifts.find((g) => g.left > 0);
        let giftUsed = 0;
        if (gift && rnd(2) && rest > 0) {
          giftUsed = Math.min(rest, gift.left, 500 + rnd(3000));
          gift.left -= giftUsed;
          rest -= giftUsed;
          tenders.push({ method: "gift_card", amountMinor: giftUsed, giftCode: gift.code });
        }
        const inCash = rnd(3) === 0 ? rest : rnd(rest + 1);
        if (inCash) tenders.push({ method: "cash", amountMinor: inCash });
        if (rest - inCash) tenders.push({ method: ["card", "transfer", "other"][rnd(3)]!, amountMinor: rest - inCash });
        const r = await pay(id, maya, { tipMinor: tip, discountMinor: discount, products: items, customerPackId: pack?.id, tenders });
        expect(r.status, JSON.stringify(r.body)).toBe(200);
        expect(r.body.receipt.totalMinor).toBe(due);
        expect(r.body.receipt.lines.reduce((n: number, l: any) => n + l.amountMinor, 0)).toBe(due);
        expect(r.body.receipt.tenders.reduce((n: number, t: any) => n + t.amountMinor, 0)).toBe(due);
        if (pack) pack.left--;
        paid.push({ id, staff, money: rest, gift: giftUsed, back: 0 });
        take(tenders, home ? "Idris" : undefined); // the seeded policy: the barber collects at home
        books.visits++;
        books.services += services + callout - cover;
        books.discounts += discount;
        books.tips += tip;
        books.products += goods;
        const worth = pack ? 3400 : services - discount; // 170 for five visits is 34 a visit
        gets[staff]! += tip + bps(goods, productBps[staff]!);
        if (staff === "Rafael") gets[staff]! += worth;
        else if (staff === "Kenji") kenjiWork += worth;
        else if (home) gets[staff]! += worth + callout - bps(worth, 2000); // the salon takes 20% of the service
        else gets[staff]! += bps(worth, staff === "Idris" ? 6000 : 5550);
      }
    }
    gets.Kenji! += 12000 + bps(Math.max(0, kenjiWork - 20000), 3000);

    const d = await day();
    expect(d).toMatchObject({
      visits: books.visits, takenMinor: books.taken, tipsMinor: books.tips, productsMinor: books.products, packsAndGiftsMinor: books.packsGifts,
      discountsMinor: books.discounts, refundsMinor: books.refunds, servicesMinor: books.services, floatMinor: 10000, expectedCashMinor: 10000 + books.drawer, unresolved: [], close: null,
    });
    const line = (name: string) => d.staff.find((s: any) => s.name === name);
    for (const name of Object.keys(gets)) {
      expect(line(name).getsMinor, name).toBe(gets[name]);
      expect(line(name).shareMinor + line(name).tipsMinor + line(name).productShareMinor, name).toBe(gets[name]);
    }
    // Rows in the database, not the API's own sums.
    const rows = await q1(
      `SELECT (SELECT sum(amount_minor) FROM tender WHERE tenant_id = $1 AND business_date = $2 AND method <> 'gift_card')::bigint
            - (SELECT coalesce(sum(amount_minor), 0) FROM refund WHERE tenant_id = $1 AND business_date = $2 AND method <> 'gift_card')::bigint AS net`,
      [tenant, today],
    );
    expect(Number(rows.net)).toBe(d.takenMinor);
    expect(d.teamGetsMinor + d.salonKeepsMinor).toBe(d.takenMinor);
    const onCards = d.byMethod.find((m: any) => m.method === "gift_card")?.amountMinor ?? 0;
    expect(d.byMethod.reduce((n: number, m: any) => n + m.amountMinor, 0) - onCards).toBe(d.takenMinor);
    // What was earned, less what gift cards had already paid for, is what came in.
    expect(d.servicesMinor - d.discountsMinor + d.tipsMinor + d.productsMinor + d.packsAndGiftsMinor - d.refundsMinor - onCards).toBe(d.takenMinor);

    // Balances moved by exactly what each barber gets, less what he already holds.
    const after = await balances();
    for (const name of Object.keys(gets)) expect(after[name] - balancesBefore[name], `${name} balance`).toBe(gets[name]! - held[name]!);

    // Every report tells the same story.
    const income = (await call("GET", `${H}/reports/income?from=${today}&to=${today}`, maya)).body;
    expect(income.totals).toMatchObject({ takenMinor: d.takenMinor, barberMinor: d.teamGetsMinor, salonMinor: d.salonKeepsMinor, tipsMinor: d.tipsMinor, visits: d.visits, incomeMinor: books.services - books.discounts });
    expect(income.byMethod.map((m: any) => [m.method, m.amountMinor])).toEqual(d.byMethod.map((m: any) => [m.method, m.amountMinor]));
    const callouts = Number((await q1("SELECT coalesce(sum(a.callout_fee_minor), 0) AS n FROM payment p JOIN appointment a ON a.id = p.appointment_id WHERE p.tenant_id = $1 AND p.business_date = $2", [tenant, today])).n);
    expect(income.byService.reduce((n: number, s: any) => n + s.incomeMinor, 0) + callouts).toBe(books.services);
    const evaluation = (await call("GET", `${H}/reports/evaluation?from=${today}&to=${today}`, maya)).body;
    for (const name of Object.keys(gets)) {
      const e = (await call("GET", `${H}/staff/${chair(name)}/earnings?from=${today}&to=${today}`, maya)).body;
      expect(e).toMatchObject({ earnedMinor: gets[name], tipsMinor: line(name).tipsMinor, visits: line(name).visits });
      expect(evaluation.staff.find((s: any) => s.name === name).incomeMinor).toBe(income.byStaff.find((s: any) => s.name === name).incomeMinor);
    }
    const month = (await call("GET", `${H}/days?month=${today.slice(0, 7)}`, maya)).body;
    expect(month.days.find((x: any) => x.date === today)).toMatchObject({ takenMinor: d.takenMinor, visits: d.visits, closed: false, differenceMinor: null });
    expect(month.totalMinor).toBe(month.days.reduce((n: number, x: any) => n + x.takenMinor, 0));

    // The accountant's file adds up to the same figure.
    const csv = await app.inject({ method: "GET", url: `${H}/reports/export?from=${today}&to=${today}`, headers: { authorization: `Bearer ${maya}` } });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    const cells = csv.body.replace(/^\ufeff/, "").trim().split("\r\n").slice(1).map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "")));
    const cents = (s: string) => Math.round(Number(s) * 100);
    expect(cells.filter((c) => c[6] !== "Gift card").reduce((n, c) => n + cents(c[8]!), 0)).toBe(d.takenMinor);
    expect(cells.reduce((n, c) => n + cents(c[10]!), 0)).toBe(d.discountsMinor);
  }, 60_000);
});

describe("checkout", () => {
  it("prices the bill on the server and matches the checkout board: product, pack, gift card, card", async () => {
    const pack = await buyPack(samId);
    const code = await giftCard(2000);
    const id = await visit("Tomas", { customer: samId });
    const bill = { tipMinor: 400, products: [{ productId: products.Matte, qty: 1 }], customerPackId: pack.id, addServiceIds: [svc("Beard")] };
    const quote = await call("POST", `${H}/appointments/${id}/quote`, tomas, bill);
    expect(quote.status, JSON.stringify(quote.body)).toBe(200);
    expect(quote.body.lines).toEqual([
      { label: "Cut", amountMinor: 3800, kind: "service" },
      { label: "Beard", amountMinor: 2400, kind: "service" },
      { label: "Matte clay, 100 ml", amountMinor: 1800, kind: "product" },
      { label: "Pack of five cuts", amountMinor: -3800, kind: "pack" },
      { label: "Tip", amountMinor: 400, kind: "tip" },
    ]);
    expect(quote.body.dueMinor).toBe(4600);
    expect(quote.body.packs.map((p: any) => p.id)).toContain(pack.id);
    const wrong = await pay(id, tomas, { ...bill, tenders: cash(4700) });
    expect([wrong.status, wrong.body.code]).toEqual([400, "tenders_mismatch"]);
    const r = await pay(id, tomas, { ...bill, tenders: [{ method: "gift_card", amountMinor: 2000, giftCode: code.toLowerCase().replace("-", " ") }, { method: "card", amountMinor: 2600 }] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.receipt).toMatchObject({ totalMinor: 4600, lines: quote.body.lines, refundedMinor: 0, currency: "USD", staffName: "Tomas", customerName: "Sam Reyes" });
    expect(r.body.receipt.number).toMatch(new RegExp(`^${today.slice(5, 7)}${today.slice(8)}-\\d{4}$`));
    expect(r.body.appointment).toMatchObject({ status: "completed", servicesMinor: 6200, payment: { method: "split", tipMinor: 400 } });
    expect((await call("GET", `${H}/gift-cards/${code}`, tomas)).body.balanceMinor).toBe(0);
    expect((await call("GET", `${H}/me/packs`, sam)).body.packs.find((p: any) => p.id === pack.id).left).toBe(4);
    // The customer sees his receipt, a stranger learns nothing.
    expect((await call("GET", `${H}/appointments/${id}/receipt`, sam)).body.totalMinor).toBe(4600);
    expect((await call("GET", `${H}/appointments/${id}/receipt`, lena)).status).toBe(404);
    expect((await call("GET", `${H}/appointments/${id}/receipt`)).status).toBe(404);
  });

  it("takes payment once, however often the button is tapped", async () => {
    const id = await visit("Idris");
    const taps = await Promise.all(Array.from({ length: 6 }, () => pay(id, idris, { products: [{ productId: products.Beard, qty: 1 }], tenders: cash(5400) })));
    expect(taps.map((t) => t.status).sort()).toEqual([200, 409, 409, 409, 409, 409]);
    expect(new Set(taps.filter((t) => t.status === 409).map((t) => t.body.code))).toEqual(new Set(["already_paid"]));
    expect(Number((await q1("SELECT sum(amount_minor) AS n FROM tender WHERE appointment_id = $1", [id])).n)).toBe(5400);
    expect((await call("POST", `${H}/appointments/${id}/payments`, idris, { method: "cash" })).status).toBe(409);
  });

  it("refuses other chairs, unfinished visits, strange packs and big discounts, and leaves nothing behind", async () => {
    const id = await visit("Idris");
    const full = { tenders: cash(3800) };
    expect((await pay(id, tomas, full)).status).toBe(403);
    expect((await pay(id, sam, full)).status).toBe(403);
    expect((await call("POST", `${H}/appointments/${id}/checkout`, undefined, { tipMinor: 0, ...full })).status).toBe(401);
    const booked = await visit("Idris", { status: "booked" });
    expect((await pay(booked, idris, full)).body.code).toBe("not_completed");
    await admin.query("UPDATE appointment SET status = 'cancelled' WHERE id = $1", [booked]);
    const samPack = (await call("GET", `${H}/me/packs`, sam)).body.packs[0].id;
    expect((await pay(id, idris, { customerPackId: samPack, tenders: [] })).status).toBe(404); // Lena's visit, Sam's pack
    expect((await pay(id, idris, { discountMinor: 3801, tenders: [] })).body.code).toBe("discount_too_big");
    expect((await pay(id, idris, { tenders: [{ method: "cash", amountMinor: 38.5 }] })).status).toBe(400);
    expect((await pay(id, idris, { tenders: [{ method: "cash", amountMinor: 4000 }, { method: "card", amountMinor: -200 }] })).status).toBe(400);
    expect((await pay(id, idris, { tenders: [{ method: "gift_card", amountMinor: 3800, giftCode: "NOPE-NOPE" }] })).status).toBe(404);
    expect((await pay(id, idris, { products: [{ productId: products.Matte, qty: 999 }], tenders: [] })).body.code).toBe("out_of_stock");
    expect((await pay(id, idris, { products: [{ productId: products.Neck, qty: 1 }], tenders: [] })).body.code).toBe("not_for_sale");
    expect((await call("GET", `${H}/appointments/${id}`, idris)).body).toMatchObject({ status: "in_chair", payment: null });
    expect((await pay(id, idris, full)).status).toBe(200);
  });

  it("never spends a pack visit or a gift card twice", async () => {
    const pack = await buyPack(lenaId);
    await admin.query("UPDATE customer_pack SET used = 4 WHERE id = $1", [pack.id]);
    const visits = await Promise.all(["Idris", "Tomas", "Rafael"].map((s) => visit(s)));
    const withPack = await Promise.all(visits.map((id) => pay(id, maya, { customerPackId: pack.id, tenders: [] })));
    expect(withPack.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(withPack.find((r) => r.status === 409)!.body.code).toBe("pack_empty");
    const left = visits.filter((_, i) => withPack[i]!.status === 409);
    const code = await giftCard(5000);
    const withGift = await Promise.all(left.map((id) => pay(id, maya, { tenders: [{ method: "gift_card", amountMinor: 3800, giftCode: code }] })));
    expect(withGift.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await call("GET", `${H}/gift-cards/${code}`, maya)).body.balanceMinor).toBe(1200);
    const rest = left[withGift.findIndex((r) => r.status === 409)]!;
    expect((await pay(rest, maya, { tenders: cash(3800) })).status).toBe(200);
  });
});

describe("gift card codes", () => {
  it("cannot be tried one after the other", async () => {
    const limited = buildServer(pool, { limits: true });
    const look = async (token: string) => (await limited.inject({ url: `${H}/gift-cards/ABCD-2345`, headers: { authorization: `Bearer ${token}` } })).statusCode;
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push(await look(idris));
    expect(codes.slice(0, 20).every((c) => c === 404)).toBe(true);
    expect(codes.slice(20)).toEqual([429, 429]);
    expect(await look(maya)).toBe(404); // counted per person: one busy till does not stop another
    await limited.close();
    expect((await call("GET", `${H}/gift-cards/ABCD-2345`, sam)).status).toBe(403);
  });
});

describe("refunds", () => {
  const give = (token: string, appointmentId: string, amountMinor: number, more = {}) =>
    call("POST", `${H}/refunds`, token, { appointmentId, amountMinor, bearer: "both", method: "cash", reason: "Free cut", ...more });

  it("splits the refund by what each earned, and never gives back more than was paid", async () => {
    const id = await visit("Idris", { price: 4400 });
    expect((await give(maya, id, 100)).body.code).toBe("not_paid");
    await pay(id, idris, { tenders: cash(4400) });
    expect((await give(idris, id, 2000)).status).toBe(403);
    expect((await give(maya, id, 2000, { reason: " " })).body.code).toBe("reason_required");
    const before = (await day()).staff.find((s: any) => s.name === "Idris").getsMinor;
    const r = await give(maya, id, 2000);
    expect(r.body).toMatchObject({ totalMinor: 4400, refundedMinor: 2000 });
    expect((await day()).staff.find((s: any) => s.name === "Idris").getsMinor).toBe(before - 1200); // his 60%
    expect((await give(maya, id, 2000)).body.code).toBe("just_recorded");
    await later();
    const rush = await Promise.all([900, 901, 902, 903, 904].map((n) => give(maya, id, n, { bearer: "salon" })));
    expect(rush.filter((x) => x.status === 200)).toHaveLength(2);
    expect(rush.find((x) => x.status !== 200)!.body.code).toBe("refund_too_big");
    const paid = await q1("SELECT sum(amount_minor)::int AS n, sum(barber_minor)::int AS barber FROM refund WHERE appointment_id = $1", [id]);
    expect(paid.n).toBeLessThanOrEqual(4400);
    expect(paid.barber).toBe(1200);
  });

  it("puts gift card money back on the card and not into a hand", async () => {
    const code = await giftCard(3000);
    const id = await visit("Tomas");
    await pay(id, maya, { tenders: [{ method: "gift_card", amountMinor: 3000, giftCode: code }, { method: "cash", amountMinor: 800 }] });
    expect((await give(maya, id, 801)).body.code).toBe("refund_method");
    expect((await give(maya, id, 3001, { method: "gift_card" })).body.code).toBe("refund_method");
    const taken = (await day()).takenMinor;
    expect((await give(maya, id, 2500, { method: "gift_card" })).status).toBe(200);
    expect((await call("GET", `${H}/gift-cards/${code}`, maya)).body.balanceMinor).toBe(2500);
    expect((await day()).takenMinor).toBe(taken);
    expect((await give(maya, id, 800)).status).toBe(200);
    expect((await day()).takenMinor).toBe(taken - 800);
  });
});

describe("shelf, packs and prices", () => {
  it("keeps stock right under parallel sales and a double tap", async () => {
    const made = await call("POST", `${H}/products`, maya, { name: "Last comb", priceMinor: 700, stock: 1, barcode: "123" });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ stock: 1, soldThisMonth: 0, active: true });
    expect((await call("POST", `${H}/products`, maya, { name: "Other", barcode: "123" })).body.code).toBe("duplicate_barcode");
    expect((await call("POST", `${H}/products`, idris, { name: "Mine", priceMinor: 1 })).status).toBe(403);
    const sell = (staffId?: string) => call("POST", `${H}/sales`, maya, { items: [{ productId: made.body.id, qty: 1 }], staffId, tenders: cash(700) });
    const both = await Promise.all([sell(chair("Idris")), sell(chair("Tomas"))]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const stock = (body: unknown, token = maya) => call("POST", `${H}/products/${made.body.id}/stock`, token, body);
    expect((await stock({ delta: -1, reason: "shop_use" })).body.code).toBe("out_of_stock");
    expect((await stock({ delta: 5, reason: "delivery" }, idris)).status).toBe(403);
    expect((await Promise.all([stock({ delta: 5, reason: "delivery" }), stock({ delta: 5, reason: "delivery" })])).map((r) => r.status).sort()).toEqual([200, 409]);
    const list = (await call("GET", `${H}/products`, idris)).body.products;
    expect(list.find((p: any) => p.id === made.body.id)).toMatchObject({ stock: 5, soldThisMonth: 1 });
    expect((await call("GET", `${H}/products`, sam)).status).toBe(403);
    await later();
    expect((await Promise.all([sell(), sell()])).map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("sells packs from the list, only to be used by their owner", async () => {
    const list = (await call("GET", `${H}/packs`)).body.packs;
    expect(list[0]).toMatchObject({ name: "Pack of five cuts", serviceName: "Cut", visits: 5, priceMinor: 17000, insteadOfMinor: 19000 });
    const made = await call("POST", `${H}/packs`, maya, { name: "Three beards", serviceId: svc("Beard"), visits: 3, priceMinor: 6000 });
    expect(made.status).toBe(201);
    expect((await call("PATCH", `${H}/packs/${made.body.id}`, maya, { active: false })).body.active).toBe(false);
    expect((await call("GET", `${H}/packs`)).body.packs.map((p: any) => p.id)).not.toContain(made.body.id);
    expect((await call("POST", `${H}/packs/${made.body.id}/sell`, maya, { customerId: samId, tenders: cash(6000) })).body.code).toBe("not_for_sale");
    expect((await call("POST", `${H}/packs`, idris, { name: "X", serviceId: svc("Cut"), visits: 1, priceMinor: 1 })).status).toBe(403);
    await later();
    const sell = () => call("POST", `${H}/packs/${list[0].id}/sell`, maya, { customerId: samId, tenders: cash(17000) });
    expect((await Promise.all([sell(), sell()])).map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("sets and removes a barber's own price", async () => {
    const put = (token: string, priceMinor: number | null) => call("PUT", `${H}/manage/rates`, token, { staffId: chair("Tomas"), serviceId: svc("Cut"), place: null, priceMinor });
    const price = async () => (await call("GET", `${H}/staff/${chair("Tomas")}`)).body.services.find((s: any) => s.name === "Cut").priceMinor;
    expect((await put(tomas, 9900)).status).toBe(403);
    expect((await put(maya, 4100)).body).toEqual({ ok: true });
    expect((await put(maya, 4200)).status).toBe(200);
    expect(await price()).toBe(4200);
    await put(maya, null);
    expect(await price()).toBe(3800);
    expect((await q1("SELECT count(*)::int AS n FROM audit_log WHERE entity = 'rate' AND entity_id IS NOT NULL AND tenant_id = $1 AND actor_id IS NOT NULL", [tenant])).n).toBe(3);
  });
});

describe("deals and balances", () => {
  it("shows last week under the deal and only to the owner", async () => {
    expect((await call("GET", `${H}/pay-deals`, idris)).status).toBe(403);
    const deals = (await call("GET", `${H}/pay-deals`, maya)).body.deals;
    expect(deals.map((d: any) => d.deal)).toEqual(["share", "share", "wage", "rent"]);
    for (const d of deals) expect(d.lastWeek.getsMinor + d.lastWeek.keepsMinor).toBe(d.lastWeek.salesMinor + d.lastWeek.tipsMinor);
    expect(deals[3].lastWeek.keepsMinor).toBe(25000);
  });

  it("owes rent every Monday once, and settles once", async () => {
    await admin.query("UPDATE staff SET deal_since = now() - interval '14 days' WHERE id = $1", [chair("Rafael")]);
    await Promise.all([1, 2, 3].map(() => call("GET", `${H}/ledger`, maya)));
    const rent = await admin.query("SELECT business_date::text AS d, amount_minor FROM ledger_entry WHERE staff_id = $1 AND reason = 'rent'", [chair("Rafael")]);
    expect(rent.rows).toHaveLength(2);
    for (const r of rent.rows) expect(DateTime.fromISO(r.d).weekday).toBe(1);
    expect((await call("POST", `${H}/ledger/settle`, idris, { staffId: chair("Idris") })).status).toBe(403);
    const done = await call("POST", `${H}/ledger/settle`, maya, { staffId: chair("Rafael") });
    expect(done.body.balances.find((b: any) => b.name === "Rafael")).toMatchObject({ balanceMinor: 0, entries: 0 });
    expect((await call("GET", `${H}/ledger`, maya)).body.balances.find((b: any) => b.name === "Rafael").balanceMinor).toBe(0);
  });

  it("gives a one-man account everything, once, gift cards included", async () => {
    const solo = "/v1/salons/idris-cuts";
    const sold = await call("POST", `${solo}/gift-cards`, idris, { amountMinor: 6500, toName: "Ann", tenders: cash(6500) });
    expect(sold.status, JSON.stringify(sold.body)).toBe(201);
    const t = await q1("SELECT s.id, s.tenant_id, s.user_id, s.branch_id FROM staff s JOIN tenant t ON t.id = s.tenant_id WHERE t.slug = 'idris-cuts'");
    const c = (await q1("INSERT INTO customer (tenant_id, name) VALUES ($1, 'Ann') RETURNING id", [t.tenant_id])).id;
    const at = DateTime.fromISO(today, { zone: DEMO.zone }).plus({ hours: 20 });
    const id = (await q1(
      `INSERT INTO appointment (tenant_id, branch_id, staff_id, staff_user_id, customer_id, period, service_start, service_end, status, source, services_minor, total_minor, currency)
       VALUES ($1,$2,$3,$4,$5, tstzrange($6,$7), $6, $7, 'in_chair', 'app', 6500, 6500, 'USD') RETURNING id`,
      [t.tenant_id, t.branch_id, t.id, t.user_id, c, at.toJSDate(), at.plus({ minutes: 40 }).toJSDate()],
    )).id;
    const r = await call("POST", `${solo}/appointments/${id}/checkout`, idris, { tipMinor: 1000, tenders: [{ method: "gift_card", amountMinor: 6500, giftCode: sold.body.code }, { method: "cash", amountMinor: 1000 }] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const d = (await call("GET", `${solo}/day?date=${today}`, idris)).body;
    expect(d).toMatchObject({ takenMinor: 7500, teamGetsMinor: 7500, salonKeepsMinor: 0, expectedCashMinor: 7500 });
    expect((await call("GET", `${solo}/ledger`, idris)).body.balances[0].balanceMinor).toBe(0);
  });
});

describe("export", () => {
  it("turns formulas into text and works out the tax inside the price", async () => {
    await admin.query(`UPDATE tenant SET tax = '{"label":"VAT","bps":500,"number":"T1"}' WHERE id = $1`, [tenant]);
    await admin.query("UPDATE staff SET display_name = '=HYPERLINK(\"http://x\",\"y\")' WHERE id = $1", [chair("Tomas")]);
    const id = await visit("Tomas", { price: 10500 });
    const r = await pay(id, maya, { tipMinor: 1000, tenders: [{ method: "cash", amountMinor: 4000 }, { method: "card", amountMinor: 7500 }] });
    expect(r.body.receipt.tax).toEqual({ label: "VAT", percent: 5, number: "T1", amountMinor: 500 });
    const csv = (await app.inject({ method: "GET", url: `${H}/reports/export?from=${today}&to=${today}`, headers: { authorization: `Bearer ${maya}` } })).body;
    const mine = csv.split("\r\n").filter((l) => l.includes(`"${r.body.receipt.number}"`));
    expect(mine).toHaveLength(2);
    expect(mine[0]).toContain(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(csv).not.toMatch(/(^|,)"?[=+@]/m);
    expect(mine.reduce((n, l) => n + Math.round(Number(l.split(",").at(-2)) * 100), 0)).toBe(500);
    expect((await call("GET", `${H}/reports/export?from=${today}&to=${today}`, idris)).status).toBe(403);
    await admin.query("UPDATE staff SET display_name = 'Tomas' WHERE id = $1", [chair("Tomas")]);
    await admin.query(`UPDATE tenant SET tax = '{"label":"","bps":0,"number":""}' WHERE id = $1`, [tenant]);
  });
});

describe("closing the day", () => {
  const close = (token: string, body: Record<string, unknown>) => call("POST", `${H}/day/close`, token, { date: today, floatMinor: 10000, ...body });

  it("wants every visit settled and a note when the drawer is off", async () => {
    const open = await visit("Idris");
    expect((await day()).unresolved).toMatchObject([{ id: open, reason: "in_chair", customer: "Lena Park", services: "Cut" }]);
    expect((await close(maya, { countedMinor: 0 })).body.code).toBe("visits_open");
    await call("POST", `${H}/appointments/${open}/complete`, idris);
    expect((await day()).unresolved[0].reason).toBe("unpaid");
    await pay(open, idris, { tenders: cash(3800) });
    const d = await day();
    expect((await close(maya, { countedMinor: d.expectedCashMinor - 200 })).body.code).toBe("note_required");
    expect((await close(idris, { countedMinor: d.expectedCashMinor })).status).toBe(403);
    expect((await close(maya, { date: DateTime.fromISO(today).plus({ days: 1 }).toISODate(), countedMinor: 0 })).body.code).toBe("future_day");
    expect((await call("GET", `${H}/day?date=${today}`, idris)).status).toBe(403);
  });

  it("closes once, locks all money for that day, and the owner can reopen it for 24 hours", async () => {
    // Both are open visits, but on another day, so they do not hold up the close.
    const waiting = await visit("Idris");
    const old = await visit("Tomas", { status: "completed" });
    await admin.query(
      `UPDATE appointment SET service_start = service_start - interval '400 days', service_end = service_end - interval '400 days',
         period = tstzrange(lower(period) - interval '400 days', upper(period) - interval '400 days') WHERE id = ANY($1)`,
      [[waiting, old]],
    );
    const paidId = (await q1("SELECT appointment_id AS id FROM payment WHERE tenant_id = $1 AND business_date = $2 AND method = 'cash' ORDER BY received_at DESC LIMIT 1", [tenant, today])).id;
    const before = await day();
    await later();
    // A payment and the close at the same moment: either it is on the signed sheet, or it is refused.
    const [r1, r2, racing] = await Promise.all([
      close(maya, { countedMinor: before.expectedCashMinor - 200, note: "Two short" }),
      close(maya, { countedMinor: before.expectedCashMinor - 200, note: "Two short" }),
      pay(old, maya, { tenders: [{ method: "card", amountMinor: 3800 }] }),
    ]);
    expect([r1!.status, r2!.status].sort()).toEqual([200, 409]);
    expect([r1!, r2!].find((r) => r.status === 409)!.body.code).toBe("already_closed");
    const signed = await day();
    expect(signed.takenMinor).toBe(before.takenMinor + (racing!.status === 200 ? 3800 : 0));
    if (racing!.status !== 200) expect(racing!.body.code).toBe("day_closed");
    expect(signed.close).toMatchObject({ closedBy: "Maya Halden", countedMinor: before.expectedCashMinor - 200, note: "Two short", canReopen: true });

    const card = [{ method: "card", amountMinor: 1500 }];
    const writes = [
      await pay(waiting, maya, { tenders: cash(3800) }),
      await call("POST", `${H}/refunds`, maya, { appointmentId: paidId, amountMinor: 1, bearer: "salon", method: "cash", reason: "x" }),
      await call("POST", `${H}/sales`, maya, { items: [{ productId: products.Sea, qty: 1 }], tenders: card }),
      await call("POST", `${H}/gift-cards`, maya, { amountMinor: 1500, toName: "Zed", tenders: card }),
      await call("POST", `${H}/packs/${await packId()}/sell`, maya, { customerId: samId, tenders: [{ method: "card", amountMinor: 17000 }] }),
    ];
    for (const w of writes) expect([w.status, w.body.code]).toEqual([409, "day_closed"]);
    // The database refuses too, whoever asks.
    await expect(admin.query("INSERT INTO tender (tenant_id, method, amount_minor, business_date) VALUES ($1, 'cash', 1, $2)", [tenant, today])).rejects.toMatchObject({ constraint: "day_closed" });
    expect(await day()).toEqual(signed);
    const month = (await call("GET", `${H}/days?month=${today.slice(0, 7)}`, maya)).body.days.find((x: any) => x.date === today);
    expect(month).toMatchObject({ closed: true, differenceMinor: -200, takenMinor: signed.takenMinor });
    const income = (await call("GET", `${H}/reports/income?from=${today}&to=${today}`, maya)).body.totals;
    expect(income).toMatchObject({ takenMinor: signed.takenMinor, salonMinor: signed.salonKeepsMinor, barberMinor: signed.teamGetsMinor });

    const reopen = (token: string, reason = "Forgot one") => call("POST", `${H}/day/reopen`, token, { date: today, reason });
    expect((await reopen(idris)).status).toBe(403);
    expect((await reopen(maya, " ")).body.code).toBe("reason_required");
    await admin.query("UPDATE day_close SET closed_at = now() - interval '25 hours' WHERE tenant_id = $1", [tenant]);
    expect((await reopen(maya)).body.code).toBe("too_late");
    expect((await day()).close.canReopen).toBe(false);
    await admin.query("UPDATE day_close SET closed_at = now() WHERE tenant_id = $1", [tenant]);
    expect((await reopen(maya)).body).toMatchObject({ close: null, takenMinor: signed.takenMinor });
    expect((await reopen(maya)).body.code).toBe("not_closed");
    expect((await pay(waiting, maya, { tenders: cash(3800) })).status).toBe(200);
    expect((await close(maya, { countedMinor: (await day()).expectedCashMinor })).status).toBe(200);
  });

  it("owes the day wage to a barber on the rota who had no visits, once", async () => {
    // Last Thursday: a working day for Kenji. Take his visits away and put him on a wage since before then.
    let d = DateTime.fromISO(today).minus({ days: 1 });
    while (d.weekday !== 4) d = d.minus({ days: 1 });
    const date = d.toISODate()!;
    await admin.query("UPDATE staff SET deal_since = now() - interval '30 days' WHERE id = $1", [chair("Kenji")]);
    const sheet = (await call("GET", `${H}/day?date=${date}`, maya)).body;
    const kenji = (s: any) => s.staff.find((x: any) => x.name === "Kenji").getsMinor;
    const own = (await call("GET", `${H}/staff/${chair("Kenji")}/earnings?from=${date}&to=${date}`, maya)).body.earnedMinor;
    expect(kenji(sheet)).toBe(own + 12000);
    const closed = await call("POST", `${H}/day/close`, maya, { date, floatMinor: 0, countedMinor: sheet.expectedCashMinor - sheet.floatMinor });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    expect(kenji(closed.body)).toBe(kenji(sheet));
    expect((await call("GET", `${H}/staff/${chair("Kenji")}/earnings?from=${date}&to=${date}`, maya)).body.earnedMinor).toBe(own + 12000);
  });
});
