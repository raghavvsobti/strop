import { applyBps, localDate, type PayDeal, type Place, type Policy, settle } from "@strop/domain";
import { DateTime } from "luxon";
import type { Access, Tenant } from "../context.js";
import { requireManager, requireOwner } from "../context.js";
import { type Db, many, one } from "../db.js";
import { conflict, notFound } from "../errors.js";
import { ledger } from "./admin.js";
import { effectivePolicy, mainBranch } from "./catalog.js";
import { moneyLock } from "./money.js";

export interface Deal {
  id: string;
  name: string;
  deal: "share" | "rent" | "wage";
  commission_bps: number;
  product_bps: number;
  rent_week_minor: number;
  wage_day_minor: number;
  wage_target_minor: number;
  wage_above_bps: number;
  deal_since: Date;
}

const DEAL_COLUMNS = "id, display_name AS name, deal, commission_bps, product_bps, rent_week_minor, wage_day_minor, wage_target_minor, wage_above_bps, deal_since";

export async function loadDeal(db: Db, staffId: string): Promise<Deal> {
  const d = await one<Deal>(db, `SELECT ${DEAL_COLUMNS} FROM staff WHERE id = $1`, [staffId]);
  if (!d) throw notFound("Barber not found");
  return d;
}

/** Shown next to a barber's line. */
export function dealLabel(d: Deal): string {
  if (d.deal === "rent") return "Chair rent";
  if (d.deal === "wage") return "Wage plus";
  return `${d.commission_bps / 100}%`;
}

export interface VisitWork {
  place: Place;
  /** Services after discount. A pack visit counts at what the customer paid for it in the pack. */
  servicesMinor: number;
  calloutFeeMinor: number;
  tipMinor: number;
}

/**
 * What a barber gets from one paid visit under his deal.
 * share: his part, or the home visit rules. rent: all of it. wage: the tip, plus his part of
 * whatever this visit adds above the day's target; the day wage itself is a separate entry.
 */
export function barberGets(d: Deal, v: VisitWork, policy: Policy, workedBeforeMinor: number): number {
  const work = v.servicesMinor + v.calloutFeeMinor;
  if (d.deal === "rent") return work + v.tipMinor;
  if (d.deal === "wage") {
    const above = (total: number) => applyBps(Math.max(0, total - d.wage_target_minor), d.wage_above_bps);
    return v.tipMinor + above(workedBeforeMinor + work) - above(workedBeforeMinor);
  }
  return settle({
    place: v.place, servicesMinor: v.servicesMinor, calloutFeeMinor: v.calloutFeeMinor, tipMinor: v.tipMinor,
    commissionBps: d.commission_bps, collectedBy: "salon", policy,
  }).barberMinor;
}

/** A discount comes off the services first, then off the call-out fee. */
export function afterDiscount(servicesMinor: number, calloutFeeMinor: number, discountMinor: number): { servicesMinor: number; calloutFeeMinor: number } {
  const offServices = Math.min(discountMinor, servicesMinor);
  return { servicesMinor: servicesMinor - offServices, calloutFeeMinor: calloutFeeMinor - (discountMinor - offServices) };
}

/** Owe the day wage once per day. Returns true when it was new. */
export async function postWage(db: Db, tenant: Tenant, d: Deal, date: string): Promise<boolean> {
  if (d.deal !== "wage" || d.wage_day_minor <= 0) return false;
  const r = await db.query(
    `INSERT INTO ledger_entry (tenant_id, staff_id, direction, amount_minor, reason, business_date) VALUES ($1,$2,'salon_owes_barber',$3,'wage',$4)
     ON CONFLICT (tenant_id, staff_id, reason, business_date) WHERE reason IN ('wage', 'rent') DO NOTHING`,
    [tenant.id, d.id, d.wage_day_minor, date],
  );
  return r.rowCount === 1;
}

/**
 * Chair rent is due every Monday after the deal began. There is no nightly job, so the weeks that came due
 * are written the next time anyone looks at or changes the balances. Rent is owed, not taken:
 * it is not part of any day sheet, so a closed Monday does not matter here.
 */
export async function postRent(db: Db): Promise<void> {
  const zone = (await mainBranch(db)).timezone;
  await db.query(
    `INSERT INTO ledger_entry (tenant_id, staff_id, direction, amount_minor, reason, business_date)
     SELECT app_tenant(), s.id, 'barber_owes_salon', s.rent_week_minor, 'rent', d::date
       FROM staff s CROSS JOIN LATERAL generate_series((s.deal_since AT TIME ZONE $1)::date + 1, $2::date, interval '1 day') d
      WHERE s.active AND s.deal = 'rent' AND s.rent_week_minor > 0 AND extract(isodow FROM d) = 1
     ON CONFLICT (tenant_id, staff_id, reason, business_date) WHERE reason IN ('wage', 'rent') DO NOTHING`,
    [zone, localDate(Date.now(), zone)],
  );
}

/** Every barber's deal, and last week (Monday to Sunday) worked out as if the deal had already applied. Products are not in it. */
export async function payDeals(db: Db, tenant: Tenant, access: Access): Promise<{ deals: PayDeal[] }> {
  requireOwner(access);
  const zone = (await mainBranch(db)).timezone;
  const monday = DateTime.now().setZone(zone).startOf("week").minus({ weeks: 1 });
  const staff = await many<Deal>(db, `SELECT ${DEAL_COLUMNS} FROM staff WHERE active ORDER BY sort, display_name`);
  const visits = await many<Record<string, any>>(
    db,
    `SELECT a.staff_id, a.place, a.services_minor, a.callout_fee_minor, p.pack_minor, p.pack_value_minor, p.discount_minor, p.tip_minor, p.business_date
       FROM payment p JOIN appointment a ON a.id = p.appointment_id
      WHERE p.business_date BETWEEN $1 AND $2 ORDER BY p.business_date, p.received_at, p.id`,
    [monday.toISODate(), monday.plus({ days: 6 }).toISODate()],
  );
  const deals: PayDeal[] = [];
  for (const d of staff) {
    const policy = await effectivePolicy(db, d.id);
    let sales = 0, tips = 0, gets = 0;
    const byDay = new Map<string, number>();
    for (const v of visits.filter((x) => x.staff_id === d.id)) {
      const net = afterDiscount(v.services_minor - v.pack_minor, v.callout_fee_minor, v.discount_minor);
      const work: VisitWork = { place: v.place, servicesMinor: net.servicesMinor + v.pack_value_minor, calloutFeeMinor: net.calloutFeeMinor, tipMinor: v.tip_minor };
      const before = byDay.get(v.business_date) ?? 0;
      const worth = work.servicesMinor + work.calloutFeeMinor;
      gets += tenant.kind === "solo" ? worth + work.tipMinor : barberGets(d, work, policy, before);
      byDay.set(v.business_date, before + worth);
      sales += worth;
      tips += v.tip_minor;
    }
    if (tenant.kind !== "solo") {
      if (d.deal === "wage") gets += byDay.size * d.wage_day_minor;
      if (d.deal === "rent") gets -= d.rent_week_minor;
    }
    deals.push({
      staffId: d.id, name: d.name, deal: d.deal,
      commissionPercent: d.commission_bps / 100, productPercent: d.product_bps / 100, rentWeekMinor: d.rent_week_minor,
      wageDayMinor: d.wage_day_minor, wageTargetMinor: d.wage_target_minor, wageAbovePercent: d.wage_above_bps / 100,
      lastWeek: { salesMinor: sales, tipsMinor: tips, getsMinor: gets, keepsMinor: sales + tips - gets },
    });
  }
  return { deals };
}

export interface DealInput {
  deal: "share" | "rent" | "wage";
  commissionPercent?: number;
  productPercent?: number;
  rentWeekMinor?: number;
  wageDayMinor?: number;
  wageTargetMinor?: number;
  wageAbovePercent?: number;
}

export async function setPayDeal(db: Db, tenant: Tenant, access: Access, staffId: string, input: DealInput): Promise<{ deals: PayDeal[] }> {
  requireOwner(access);
  if (tenant.kind === "solo") throw conflict("solo_account", "You keep everything you take, so there is no deal to set");
  await moneyLock(db, tenant);
  // Weeks already due stay at the old rent.
  await postRent(db);
  const d = await loadDeal(db, staffId);
  if (input.deal !== d.deal) {
    // A day wage on top of visits already shared out today would pay him twice.
    const today = localDate(Date.now(), (await mainBranch(db)).timezone);
    const paid = await one(db, "SELECT 1 FROM payment p JOIN appointment a ON a.id = p.appointment_id WHERE a.staff_id = $1 AND p.business_date = $2", [staffId, today]);
    if (paid) throw conflict("deal_day_started", "He already has paid visits today. Change his deal before the first visit tomorrow.");
  }
  const bps = (percent: number | undefined, old: number) => (percent === undefined ? old : Math.round(percent * 100));
  await db.query(
    `UPDATE staff SET deal = $2, commission_bps = $3, product_bps = $4, rent_week_minor = $5, wage_day_minor = $6, wage_target_minor = $7, wage_above_bps = $8,
            deal_since = CASE WHEN deal <> $2 THEN now() ELSE deal_since END WHERE id = $1`,
    [
      staffId, input.deal, bps(input.commissionPercent, d.commission_bps), bps(input.productPercent, d.product_bps), input.rentWeekMinor ?? d.rent_week_minor,
      input.wageDayMinor ?? d.wage_day_minor, input.wageTargetMinor ?? d.wage_target_minor, bps(input.wageAbovePercent, d.wage_above_bps),
    ],
  );
  return payDeals(db, tenant, access);
}

/** Mark everything owed to and by this barber as paid out. Doing it twice changes nothing. */
export async function settleUp(db: Db, tenant: Tenant, access: Access, staffId: string) {
  requireManager(access, "team");
  await moneyLock(db, tenant);
  await loadDeal(db, staffId);
  await postRent(db);
  await db.query("UPDATE ledger_entry SET settled_at = now() WHERE staff_id = $1 AND settled_at IS NULL", [staffId]);
  return ledger(db, access);
}
