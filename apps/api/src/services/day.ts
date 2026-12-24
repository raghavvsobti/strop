import { type DaySheet, formatMoney, freeIntervals, localDate, type TenderMethod, totalMinutes } from "@strop/domain";
import { DateTime } from "luxon";
import type { Access, Tenant } from "../context.js";
import { hasGrant, requireGrant, requireOwner, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict, forbidden } from "../errors.js";
import { closures, mainBranch, openingHours, staffSchedule } from "./catalog.js";
import { type Deal, dealLabel, postRent, postWage } from "./deals.js";
import { isClosed, moneyLock } from "./money.js";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HOURS_24 = 24 * 3_600_000;

export function checkDate(date: string): string {
  if (!DAY.test(date) || !DateTime.fromISO(date).isValid) throw badRequest("invalid_date", "Date must be YYYY-MM-DD");
  return date;
}

// ------------------------------------------------------------------ the figures

/** What one barber did and gets on one day. */
export interface StaffDay {
  date: string;
  staffId: string;
  visits: number;
  /** Services and call-out as charged, less what packs covered, before discounts. */
  servicesMinor: number;
  discountsMinor: number;
  tipsMinor: number;
  /** His part of visits, tips included, before refunds and wage. */
  visitShareMinor: number;
  productShareMinor: number;
  /** Packs and gift cards, only in a one-man account. */
  otherShareMinor: number;
  refundShareMinor: number;
  wageMinor: number;
}

export interface Figures {
  staff: StaffDay[];
  /** Money rows per day: tenders above zero, refunds below. */
  money: { date: string; method: TenderMethod; collectedBy: "salon" | "barber"; amountMinor: number; tenders: number }[];
  sales: { date: string; kind: "product" | "pack" | "gift_card"; totalMinor: number }[];
  refunds: { date: string; amountMinor: number }[];
}

/**
 * Every money report reads this and nothing else: day sheet, month, income, earnings, evaluation.
 * Days are business dates: the local day the money moved.
 */
export async function figures(db: Db, from: string, to: string, staffId: string | null = null): Promise<Figures> {
  const p = [from, to, staffId];
  const staff = await many<StaffDay>(
    db,
    `SELECT date::text AS date, staff_id AS "staffId", sum(visits)::int AS visits, sum(services)::bigint AS "servicesMinor", sum(discounts)::bigint AS "discountsMinor",
            sum(tips)::bigint AS "tipsMinor", sum(visit)::bigint AS "visitShareMinor", sum(product)::bigint AS "productShareMinor",
            sum(other)::bigint AS "otherShareMinor", sum(back)::bigint AS "refundShareMinor", sum(wage)::bigint AS "wageMinor"
       FROM (
         SELECT p.business_date AS date, a.staff_id, 1 AS visits, p.amount_minor + p.discount_minor AS services, p.discount_minor AS discounts, p.tip_minor AS tips,
                p.barber_minor AS visit, 0::bigint AS product, 0::bigint AS other, 0::bigint AS back, 0::bigint AS wage
           FROM payment p JOIN appointment a ON a.id = p.appointment_id WHERE p.business_date BETWEEN $1 AND $2
         UNION ALL
         SELECT business_date, staff_id, 0, 0, 0, 0, 0, CASE WHEN kind = 'product' THEN barber_minor ELSE 0 END, CASE WHEN kind = 'product' THEN 0 ELSE barber_minor END, 0, 0
           FROM sale WHERE staff_id IS NOT NULL AND business_date BETWEEN $1 AND $2
         UNION ALL
         SELECT r.business_date, a.staff_id, 0, 0, 0, 0, 0, 0, 0, r.barber_minor, 0
           FROM refund r JOIN appointment a ON a.id = r.appointment_id WHERE r.business_date BETWEEN $1 AND $2
         UNION ALL
         SELECT business_date, staff_id, 0, 0, 0, 0, 0, 0, 0, 0, amount_minor FROM ledger_entry WHERE reason = 'wage' AND business_date BETWEEN $1 AND $2
       ) x WHERE $3::uuid IS NULL OR staff_id = $3 GROUP BY date, staff_id ORDER BY date`,
    p,
  );
  const range = [from, to];
  const money = await many<Figures["money"][number]>(
    db,
    `SELECT date::text AS date, method, "collectedBy", sum(amount)::bigint AS "amountMinor", sum(n)::int AS tenders FROM (
       SELECT business_date AS date, method, collected_by AS "collectedBy", amount_minor AS amount, 1 AS n FROM tender WHERE business_date BETWEEN $1 AND $2
       UNION ALL
       SELECT business_date, method, 'salon', -amount_minor, 0 FROM refund WHERE business_date BETWEEN $1 AND $2
     ) x GROUP BY date, method, "collectedBy" ORDER BY date, method`,
    range,
  );
  const sales = await many<Figures["sales"][number]>(
    db, `SELECT business_date::text AS date, kind, sum(total_minor)::bigint AS "totalMinor" FROM sale WHERE business_date BETWEEN $1 AND $2 GROUP BY 1, 2`, range,
  );
  const refunds = await many<Figures["refunds"][number]>(
    db, `SELECT business_date::text AS date, sum(amount_minor)::bigint AS "amountMinor" FROM refund WHERE business_date BETWEEN $1 AND $2 GROUP BY 1`, range,
  );
  return { staff, money, sales, refunds };
}

export const total = <T>(rows: T[], pick: (row: T) => number): number => rows.reduce((n, r) => n + pick(r), 0);

/** All of a barber's day: visits, tips, products and wage, less his part of refunds. */
export const getsOf = (s: StaffDay): number => s.visitShareMinor + s.productShareMinor + s.otherShareMinor + s.wageMinor - s.refundShareMinor;

/** Money that came in, less money given back. A gift card was already paid for when it was bought. */
export const takenOf = (f: Pick<Figures, "money">): number => total(f.money.filter((m) => m.method !== "gift_card"), (m) => m.amountMinor);

const METHODS: TenderMethod[] = ["card", "cash", "transfer", "other", "gift_card"];
export function byMethod(f: Pick<Figures, "money">) {
  return METHODS.flatMap((method) => {
    const rows = f.money.filter((m) => m.method === method);
    return rows.length ? [{ method, amountMinor: total(rows, (m) => m.amountMinor), count: total(rows, (m) => m.tenders) }] : [];
  });
}

// ------------------------------------------------------------------ the day sheet

type DealRow = Deal & { active: boolean };

/** Barbers on a day wage who are on the rota for this day but have no wage entry yet, because nobody paid them a visit. */
async function wagesToCome(db: Db, date: string, staff: DealRow[], posted: Set<string>): Promise<Deal[]> {
  const branch = await mainBranch(db);
  if (date > localDate(Date.now(), branch.timezone)) return [];
  const day = DateTime.fromISO(date, { zone: branch.timezone });
  const from = day.minus({ days: 1 }).toJSDate();
  const to = day.plus({ days: 2 }).toJSDate();
  const out: Deal[] = [];
  for (const s of staff) {
    if (!s.active || s.deal !== "wage" || s.wage_day_minor <= 0 || posted.has(s.id) || localDate(s.deal_since.getTime(), branch.timezone) > date) continue;
    const sched = await staffSchedule(db, s.id, from, to);
    const working = totalMinutes(
      freeIntervals({
        date, timezone: branch.timezone, openingHours: await openingHours(db, branch.id), closures: await closures(db, branch.id, from, to),
        shifts: sched.shifts, shiftOverrides: sched.overrides, timeOff: sched.timeOff, durationMin: 1, now: 0,
      }),
    );
    if (working > 0) out.push(s);
  }
  return out;
}

const loadStaffDeals = (db: Db) =>
  many<DealRow>(
    db,
    `SELECT id, display_name AS name, deal, commission_bps, product_bps, rent_week_minor, wage_day_minor, wage_target_minor, wage_above_bps, deal_since, active
       FROM staff ORDER BY sort, display_name`,
  );

type Signed = Omit<DaySheet, "close" | "unresolved">;

/** Work the sheet out from the money rows. */
async function liveSheet(db: Db, tenant: Tenant, date: string, floatMinor: number): Promise<Omit<DaySheet, "close">> {
  const branch = await mainBranch(db);
  const day = DateTime.fromISO(date, { zone: branch.timezone }).startOf("day");
  const bounds = [day.toJSDate(), day.plus({ days: 1 }).toJSDate()];
  const f = await figures(db, date, date);
  const open = await many<Record<string, any>>(
    db,
    `SELECT a.id, a.service_start, a.status, a.total_minor, coalesce(a.guest_name, c.name) AS customer, s.display_name AS staff_name,
            (SELECT string_agg(i.name, ', ' ORDER BY i.price_minor DESC, i.name) FROM appointment_item i WHERE i.appointment_id = a.id) AS services
       FROM appointment a JOIN customer c ON c.id = a.customer_id JOIN staff s ON s.id = a.staff_id
      WHERE a.service_start >= $1 AND a.service_start < $2
        AND (a.status IN ('booked','checked_in','in_chair') OR (a.status = 'completed' AND NOT EXISTS (SELECT 1 FROM payment p WHERE p.appointment_id = a.id)))
      ORDER BY a.service_start`,
    bounds,
  );
  const noShows = (await one<{ n: number }>(db, "SELECT count(*)::int AS n FROM appointment WHERE status = 'no_show' AND service_start >= $1 AND service_start < $2", bounds))!.n;
  const deals = await loadStaffDeals(db);
  const toCome = new Map(
    tenant.kind === "solo" ? [] : (await wagesToCome(db, date, deals, new Set(f.staff.filter((s) => s.wageMinor > 0).map((s) => s.staffId)))).map((d) => [d.id, d.wage_day_minor]),
  );
  const staff = deals.flatMap((d) => {
    const s = f.staff.find((x) => x.staffId === d.id);
    if (!s && !d.active) return [];
    const gets = (s ? getsOf(s) : 0) + (toCome.get(d.id) ?? 0);
    const tips = s?.tipsMinor ?? 0;
    const productShare = s?.productShareMinor ?? 0;
    return [{
      staffId: d.id, name: d.name, visits: s?.visits ?? 0, servicesMinor: s?.servicesMinor ?? 0, tipsMinor: tips,
      // Services share, day wage and refunds together, so share + tips + products is always what he gets.
      shareMinor: gets - tips - productShare,
      productShareMinor: productShare, getsMinor: gets, deal: d.deal, dealLabel: tenant.kind === "solo" ? "100%" : dealLabel(d),
    }];
  });
  const takenMinor = takenOf(f);
  const teamGetsMinor = total(staff, (s) => s.getsMinor);
  // Money a barber collected on a home visit is not in the drawer. A one-man account has one drawer: his.
  const drawer = f.money.filter((m) => m.method === "cash" && (m.collectedBy === "salon" || tenant.kind === "solo"));
  return {
    date,
    currency: tenant.currency,
    unresolved: open.map((a) => ({
      id: a.id, at: (a.service_start as Date).toISOString(), customer: a.customer, staffName: a.staff_name, services: a.services ?? "", status: a.status, totalMinor: a.total_minor,
      reason: a.status === "completed" ? "unpaid" : a.status === "booked" ? "not_arrived" : "in_chair",
    })),
    visits: total(f.staff, (s) => s.visits),
    noShows,
    servicesMinor: total(f.staff, (s) => s.servicesMinor),
    tipsMinor: total(f.staff, (s) => s.tipsMinor),
    productsMinor: total(f.sales.filter((s) => s.kind === "product"), (s) => s.totalMinor),
    packsAndGiftsMinor: total(f.sales.filter((s) => s.kind !== "product"), (s) => s.totalMinor),
    discountsMinor: total(f.staff, (s) => s.discountsMinor),
    refundsMinor: total(f.refunds, (r) => r.amountMinor),
    takenMinor,
    byMethod: byMethod(f).map(({ method, amountMinor }) => ({ method, amountMinor })),
    floatMinor,
    expectedCashMinor: floatMinor + total(drawer, (m) => m.amountMinor),
    staff,
    teamGetsMinor,
    salonKeepsMinor: takenMinor - teamGetsMinor,
  };
}

export async function daySheet(db: Db, tenant: Tenant, access: Access, date: string): Promise<DaySheet> {
  requireUser(access);
  if (!hasGrant(access, "closing") && !hasGrant(access, "reports")) throw forbidden();
  checkDate(date);
  const c = await one<Record<string, any>>(
    db,
    `SELECT d.totals, d.closed_at, d.counted_minor, d.note, u.name FROM day_close d LEFT JOIN app_user u ON u.id = d.closed_by WHERE d.date = $1 AND d.reopened_at IS NULL`,
    [date],
  );
  if (!c) return { ...(await liveSheet(db, tenant, date, tenant.cashFloatMinor)), close: null };
  return {
    ...(c.totals as Signed),
    unresolved: [],
    close: {
      closedAt: (c.closed_at as Date).toISOString(), closedBy: c.name ?? "", countedMinor: c.counted_minor, note: c.note,
      canReopen: access.role === "owner" && Date.now() - (c.closed_at as Date).getTime() < HOURS_24,
    },
  };
}

export async function closeDay(
  db: Db, tenant: Tenant, access: Access, input: { date: string; floatMinor: number; countedMinor: number; note?: string },
): Promise<DaySheet> {
  requireGrant(access, "closing");
  const date = checkDate(input.date);
  const today = localDate(Date.now(), (await mainBranch(db)).timezone);
  if (date > today) throw badRequest("future_day", "This day has not come yet");
  await moneyLock(db, tenant);
  if (await isClosed(db, date)) throw conflict("already_closed", "This day is already closed");
  await postRent(db);
  const sheet = await liveSheet(db, tenant, date, input.floatMinor);
  if (sheet.unresolved.length) {
    const n = sheet.unresolved.length;
    throw conflict("visits_open", n === 1 ? "One visit is still open. Settle it first." : `${n} visits are still open. Settle them first.`);
  }
  const note = input.note?.trim() ?? "";
  if (input.countedMinor !== sheet.expectedCashMinor && !note) {
    const diff = input.countedMinor - sheet.expectedCashMinor;
    throw badRequest("note_required", `The drawer is ${formatMoney(Math.abs(diff), tenant.currency)} ${diff < 0 ? "short" : "over"}. Add a note.`);
  }
  if (tenant.kind !== "solo") {
    // The sheet already shows the wage of a barber who had no visits. From here on it is owed.
    const deals = await loadStaffDeals(db);
    for (const d of await wagesToCome(db, date, deals, await wagesOn(db, date))) await postWage(db, tenant, d, date);
  }
  const { unresolved: _none, ...signed } = sheet;
  await db.query(
    "INSERT INTO day_close (tenant_id, date, float_minor, expected_minor, counted_minor, note, totals, closed_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [tenant.id, date, input.floatMinor, sheet.expectedCashMinor, input.countedMinor, note, JSON.stringify(signed), access.userId],
  );
  return daySheet(db, tenant, access, date);
}

const wagesOn = async (db: Db, date: string) =>
  new Set((await many<{ staff_id: string }>(db, "SELECT staff_id FROM ledger_entry WHERE reason = 'wage' AND business_date = $1", [date])).map((r) => r.staff_id));

export async function reopenDay(db: Db, tenant: Tenant, access: Access, input: { date: string; reason: string }): Promise<DaySheet> {
  requireOwner(access);
  const date = checkDate(input.date);
  if (!input.reason.trim()) throw badRequest("reason_required", "Write why, for your books");
  await moneyLock(db, tenant);
  const c = await one<{ id: string; closed_at: Date }>(db, "SELECT id, closed_at FROM day_close WHERE date = $1 AND reopened_at IS NULL FOR UPDATE", [date]);
  if (!c) throw conflict("not_closed", "This day is not closed");
  if (Date.now() - c.closed_at.getTime() >= HOURS_24) throw conflict("too_late", "A day can be reopened for 24 hours after it was closed");
  await db.query("UPDATE day_close SET reopened_by = $2, reopened_at = now(), reopen_reason = $3 WHERE id = $1", [c.id, access.userId, input.reason.trim()]);
  return daySheet(db, tenant, access, date);
}

/** Every day of the month so far, with what was taken. `differenceMinor` is counted less expected, null while open. */
export async function monthDays(db: Db, access: Access, month: string) {
  requireGrant(access, "reports");
  const first = DateTime.fromISO(`${month}-01`);
  if (!/^\d{4}-\d{2}$/.test(month) || !first.isValid) throw badRequest("invalid_month", "Month must be YYYY-MM");
  const today = localDate(Date.now(), (await mainBranch(db)).timezone);
  const last = first.endOf("month").toISODate()!;
  const f = await figures(db, first.toISODate()!, last);
  const closes = await many<{ date: string; diff: number }>(
    db, "SELECT date::text AS date, counted_minor - expected_minor AS diff FROM day_close WHERE reopened_at IS NULL AND date BETWEEN $1 AND $2", [first.toISODate(), last],
  );
  const days = [];
  for (let d = first; d.toISODate()! <= last && d.toISODate()! <= today; d = d.plus({ days: 1 })) {
    const date = d.toISODate()!;
    const c = closes.find((x) => x.date === date);
    days.push({
      date, takenMinor: takenOf({ money: f.money.filter((m) => m.date === date) }), visits: total(f.staff.filter((s) => s.date === date), (s) => s.visits),
      closed: !!c, differenceMinor: c ? c.diff : null,
    });
  }
  return { days, totalMinor: total(days, (d) => d.takenMinor) };
}
