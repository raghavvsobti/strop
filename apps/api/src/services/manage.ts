import { freeIntervals, resolveRate, totalMinutes } from "@strop/domain";
import { DateTime } from "luxon";
import { PHONE } from "../auth.js";
import type { Access, Tenant } from "../context.js";
import { hasGrant, isManager, requireGrant, requireManager, requireOwner, requireStaffFor, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict, forbidden, notFound } from "../errors.js";
import { closures, loadRates, loadServices, mainBranch, openingHours, staffSchedule } from "./catalog.js";
import { figures, getsOf, total } from "./day.js";
import { postRent } from "./deals.js";

const UUID = /^[0-9a-f-]{36}$/i;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function rangeOf(from: string, to: string, zone: string, maxDays = 92) {
  const start = DateTime.fromISO(from, { zone });
  const end = DateTime.fromISO(to, { zone }).plus({ days: 1 });
  if (!start.isValid || !end.isValid || end <= start) throw badRequest("invalid_range", "Pick a valid date range");
  if (end.diff(start, "days").days > maxDays) throw badRequest("range_too_long", `Pick ${maxDays} days or fewer`);
  return { start, end, params: [start.toJSDate(), end.toJSDate()] as [Date, Date] };
}

const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

// ------------------------------------------------------------------ public barber profile

/** What a customer sees about one barber: prices, ratings and recent reviews. */
export async function staffProfile(db: Db, staffId: string) {
  if (!UUID.test(staffId)) throw notFound("Barber not found");
  const s = await one<{ id: string; display_name: string; bio: string }>(db, "SELECT id, display_name, bio FROM staff WHERE id = $1 AND active", [staffId]);
  if (!s) throw notFound("Barber not found");
  const services = await loadServices(db);
  const rates = await loadRates(db);
  const offered = new Set((await many<{ service_id: string }>(db, "SELECT service_id FROM staff_service WHERE staff_id = $1", [staffId])).map((r) => r.service_id));
  const home = await one<{ callout_fee_minor: number; radius_km: string }>(db, "SELECT callout_fee_minor, radius_km FROM home_profile WHERE staff_id = $1 AND enabled", [staffId]);
  const r = (await one<{ n: number; cut: number | null; beard: number | null; service: number | null }>(
    db,
    `SELECT count(*)::int AS n, avg(rating_cut)::float AS cut, avg(rating_beard)::float AS beard, avg(rating_service)::float AS service
       FROM review WHERE staff_id = $1 AND status = 'visible'`,
    [staffId],
  ))!;
  const reviews = await many<{ name: string; rating_service: number; comment: string; created_at: Date; reply_staff: string | null }>(
    db,
    `SELECT c.name, r.rating_service, r.comment, r.created_at, coalesce(r.reply_salon, r.reply_staff) AS reply_staff
       FROM review r JOIN customer c ON c.id = r.customer_id
      WHERE r.staff_id = $1 AND r.status = 'visible' AND r.comment <> '' ORDER BY r.created_at DESC LIMIT 10`,
    [staffId],
  );
  const shown = r.n >= 5; // public averages appear after five reviews
  return {
    id: s.id,
    name: s.display_name,
    bio: s.bio,
    homeVisits: home ? { calloutFeeMinor: home.callout_fee_minor, radiusKm: Number(home.radius_km) } : null,
    services: services
      .filter((sv) => offered.has(sv.id))
      .map((sv) => {
        const salon = resolveRate(sv, rates, staffId, "salon");
        const atHome = home ? resolveRate(sv, rates, staffId, "home") : null;
        return { id: sv.id, name: sv.name, kind: sv.kind, durationMin: salon.durationMin, priceMinor: salon.priceMinor, homePriceMinor: atHome?.priceMinor ?? null };
      }),
    rating: shown ? { count: r.n, cut: round1(r.cut), beard: round1(r.beard), service: round1(r.service) } : null,
    reviewCount: r.n,
    // First name and initial only: reviews are public.
    reviews: reviews.map((x) => {
      const [first = "Customer", last] = x.name.trim().split(/\s+/);
      return { by: last ? `${first} ${last[0]}.` : first, ratingService: x.rating_service, comment: x.comment, at: x.created_at.toISOString(), reply: x.reply_staff };
    }),
  };
}

// ------------------------------------------------------------------ evaluation

export interface Scorecard {
  staffId: string;
  name: string;
  visits: number;
  incomeMinor: number;
  tipsMinor: number;
  reviews: number;
  ratingCut: number | null;
  ratingBeard: number | null;
  ratingService: number | null;
  noShows: number;
  /** Share of visits by customers who had been to this barber before. */
  returningRate: number | null;
  /** Booked minutes over working minutes. */
  utilization: number | null;
}

function median(values: (number | null)[]): number | null {
  const v = values.filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

/**
 * One scorecard per barber for a date range, next to the salon median.
 * No single combined rank: measures stay separate. A barber sees only his own card.
 */
export async function evaluation(db: Db, access: Access, from: string, to: string) {
  requireUser(access);
  const manager = hasGrant(access, "evaluation");
  if (!manager && !access.staffId) throw forbidden();
  const branch = await mainBranch(db);
  const { start, end, params } = rangeOf(from, to, branch.timezone);
  const staff = await many<{ id: string; display_name: string }>(db, "SELECT id, display_name FROM staff WHERE active ORDER BY sort, display_name");
  const stats = await many<Record<string, any>>(
    db,
    `SELECT a.staff_id,
            count(*) FILTER (WHERE a.status = 'completed')::int AS visits,
            count(*) FILTER (WHERE a.status = 'no_show')::int AS no_shows,
            coalesce(sum(extract(epoch FROM (a.service_end - a.service_start)) / 60)
              FILTER (WHERE a.status IN ('booked','checked_in','in_chair','completed')), 0)::float AS booked_min,
            count(*) FILTER (WHERE a.status = 'completed' AND EXISTS (
              SELECT 1 FROM appointment b WHERE b.customer_id = a.customer_id AND b.staff_id = a.staff_id
                 AND b.status = 'completed' AND b.service_start < a.service_start))::int AS returning
       FROM appointment a WHERE a.service_start >= $1 AND a.service_start < $2 GROUP BY a.staff_id`,
    params,
  );
  const ratings = await many<Record<string, any>>(
    db,
    `SELECT r.staff_id, count(*)::int AS n, avg(r.rating_cut)::float AS cut, avg(r.rating_beard)::float AS beard, avg(r.rating_service)::float AS service
       FROM review r JOIN appointment a ON a.id = r.appointment_id
      WHERE a.service_start >= $1 AND a.service_start < $2 GROUP BY r.staff_id`,
    params,
  );
  const hours = await openingHours(db, branch.id);
  const closed = await closures(db, branch.id, params[0], params[1]);
  const money = await figures(db, start.toISODate()!, end.minus({ days: 1 }).toISODate()!);
  const cards: Scorecard[] = [];
  for (const s of staff) {
    const st = stats.find((x) => x.staff_id === s.id);
    const rt = ratings.find((x) => x.staff_id === s.id);
    const paid = money.staff.filter((x) => x.staffId === s.id);
    const sched = await staffSchedule(db, s.id, params[0], params[1]);
    let working = 0;
    for (let d = start; d < end; d = d.plus({ days: 1 })) {
      working += totalMinutes(
        freeIntervals({ date: d.toISODate()!, timezone: branch.timezone, openingHours: hours, closures: closed, shifts: sched.shifts, shiftOverrides: sched.overrides, timeOff: sched.timeOff, durationMin: 1, now: 0 }),
      );
    }
    const visits = st?.visits ?? 0;
    cards.push({
      staffId: s.id,
      name: s.display_name,
      visits,
      incomeMinor: total(paid, (x) => x.servicesMinor - x.discountsMinor),
      tipsMinor: total(paid, (x) => x.tipsMinor),
      reviews: rt?.n ?? 0,
      ratingCut: round1(rt?.cut ?? null),
      ratingBeard: round1(rt?.beard ?? null),
      ratingService: round1(rt?.service ?? null),
      noShows: st?.no_shows ?? 0,
      returningRate: visits ? (st?.returning ?? 0) / visits : null,
      utilization: working > 0 ? Math.min(1, (st?.booked_min ?? 0) / working) : null,
    });
  }
  const salon = {
    ratingCut: round1(median(cards.map((c) => c.ratingCut))),
    ratingBeard: round1(median(cards.map((c) => c.ratingBeard))),
    ratingService: round1(median(cards.map((c) => c.ratingService))),
    returningRate: median(cards.map((c) => c.returningRate)),
    utilization: median(cards.map((c) => c.utilization)),
    incomeMinor: median(cards.map((c) => c.incomeMinor)),
  };
  return { from, to, salonMedian: salon, staff: manager ? cards : cards.filter((c) => c.staffId === access.staffId) };
}

/** A barber's own money for a date range, by the day it was paid. Each day matches his line on that day sheet. */
export async function earnings(db: Db, access: Access, staffId: string, from: string, to: string) {
  if (!UUID.test(staffId)) throw notFound("Barber not found");
  requireStaffFor(access, staffId);
  const branch = await mainBranch(db);
  const { start, end } = rangeOf(from, to, branch.timezone);
  const rows = (await figures(db, start.toISODate()!, end.minus({ days: 1 }).toISODate()!, staffId)).staff;
  const byDay = [];
  for (let d = start; d < end; d = d.plus({ days: 1 })) {
    const r = rows.find((x) => x.date === d.toISODate());
    byDay.push({ date: d.toISODate()!, visits: r?.visits ?? 0, earnedMinor: r ? getsOf(r) : 0, tipsMinor: r?.tipsMinor ?? 0 });
  }
  return {
    from,
    to,
    visits: total(byDay, (d) => d.visits),
    earnedMinor: total(byDay, (d) => d.earnedMinor),
    tipsMinor: total(byDay, (d) => d.tipsMinor),
    byDay,
  };
}

// ------------------------------------------------------------------ team

export interface BarberInput {
  name: string;
  phone: string;
  commissionPercent: number;
  days: number[];
  from: string;
  to: string;
  serviceIds?: string[];
}

function checkShift(days: number[], from: string, to: string) {
  if (!days.length || days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw badRequest("invalid_days", "Pick the working days");
  if (!HHMM.test(from) || !HHMM.test(to) || to <= from) throw badRequest("invalid_hours", "Working hours must be like 10:00 to 18:00");
}

export async function listTeam(db: Db, access: Access) {
  requireManager(access, "team");
  const staff = await many<Record<string, any>>(
    db,
    `SELECT s.id, s.display_name, s.commission_bps, s.active, u.phone, (h.staff_id IS NOT NULL AND h.enabled) AS home
       FROM staff s JOIN app_user u ON u.id = s.user_id LEFT JOIN home_profile h ON h.staff_id = s.id
      ORDER BY s.active DESC, s.sort, s.display_name`,
  );
  const shifts = await many<{ staff_id: string; weekday: number; starts: string; ends: string }>(db, "SELECT staff_id, weekday, starts, ends FROM shift ORDER BY weekday");
  const offered = await many<{ staff_id: string; service_id: string }>(db, "SELECT staff_id, service_id FROM staff_service");
  return {
    staff: staff.map((s) => ({
      id: s.id as string,
      name: s.display_name as string,
      phone: s.phone as string,
      commissionPercent: s.commission_bps / 100,
      active: s.active as boolean,
      homeVisits: s.home as boolean,
      shifts: shifts.filter((x) => x.staff_id === s.id).map((x) => ({ weekday: x.weekday, from: x.starts, to: x.ends })),
      serviceIds: offered.filter((x) => x.staff_id === s.id).map((x) => x.service_id),
    })),
  };
}

/** Add a barber. He signs in with this phone number and lands on his chair. */
export async function addBarber(db: Db, tenant: Tenant, access: Access, input: BarberInput) {
  requireManager(access, "team");
  if (tenant.kind === "solo") throw conflict("solo_account", "A master barber account has one barber. Ask Strop to convert it to a salon.");
  if (!PHONE.test(input.phone)) throw badRequest("invalid_phone", "Use the full number with country code, like +971501234567");
  if (!input.name.trim()) throw badRequest("name_required", "Add the barber's name");
  if (!(input.commissionPercent >= 0 && input.commissionPercent <= 100)) throw badRequest("invalid_commission", "Commission is between 0 and 100");
  checkShift(input.days, input.from, input.to);
  const branch = await mainBranch(db);
  const user = (await one<{ id: string }>(
    db,
    `INSERT INTO app_user (phone, name) VALUES ($1, $2)
     ON CONFLICT (phone) DO UPDATE SET name = CASE WHEN app_user.name = '' THEN EXCLUDED.name ELSE app_user.name END RETURNING id`,
    [input.phone, input.name.trim()],
  ))!;
  if (await one(db, "SELECT 1 FROM staff WHERE user_id = $1", [user.id])) throw conflict("already_on_team", "This phone number is already on the team");
  const membership =
    (await one<{ id: string }>(db, "SELECT id FROM membership WHERE user_id = $1", [user.id])) ??
    (await one<{ id: string }>(db, "INSERT INTO membership (tenant_id, user_id, role) VALUES ($1, $2, 'barber') RETURNING id", [tenant.id, user.id]))!;
  await db.query("UPDATE membership SET status = 'active' WHERE id = $1", [membership.id]);
  const sort = (await one<{ n: number }>(db, "SELECT coalesce(max(sort), 0)::int + 1 AS n FROM staff"))!.n;
  const staff = (await one<{ id: string }>(
    db,
    "INSERT INTO staff (tenant_id, membership_id, user_id, branch_id, display_name, commission_bps, sort) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
    [tenant.id, membership.id, user.id, branch.id, input.name.trim(), Math.round(input.commissionPercent * 100), sort],
  ))!;
  for (const d of new Set(input.days)) {
    await db.query("INSERT INTO shift (tenant_id, staff_id, weekday, starts, ends) VALUES ($1,$2,$3,$4,$5)", [tenant.id, staff.id, d, input.from, input.to]);
  }
  const all = (await many<{ id: string }>(db, "SELECT id FROM service WHERE active")).map((s) => s.id);
  for (const sid of input.serviceIds ?? all) {
    if (!all.includes(sid)) throw badRequest("unknown_service", "One of the services does not exist");
    await db.query("INSERT INTO staff_service (tenant_id, staff_id, service_id) VALUES ($1,$2,$3)", [tenant.id, staff.id, sid]);
  }
  return listTeam(db, access);
}

export async function updateBarber(
  db: Db,
  tenant: Tenant,
  access: Access,
  staffId: string,
  input: { commissionPercent?: number; active?: boolean; days?: number[]; from?: string; to?: string; serviceIds?: string[] },
) {
  requireManager(access, "team");
  if (!UUID.test(staffId) || !(await one(db, "SELECT 1 FROM staff WHERE id = $1", [staffId]))) throw notFound("Barber not found");
  if (input.commissionPercent !== undefined) {
    // What a barber earns is the owner's decision, like the rest of his pay deal.
    requireOwner(access);
    if (!(input.commissionPercent >= 0 && input.commissionPercent <= 100)) throw badRequest("invalid_commission", "Commission is between 0 and 100");
    await db.query("UPDATE staff SET commission_bps = $2 WHERE id = $1", [staffId, Math.round(input.commissionPercent * 100)]);
  }
  // Rent already due is written down before the chair is switched off. Coming back starts the deal afresh.
  if (input.active !== undefined) await postRent(db);
  if (input.active === false) {
    const future = (await one<{ n: number }>(
      db,
      "SELECT count(*)::int AS n FROM appointment WHERE staff_id = $1 AND status IN ('requested','booked','checked_in','in_chair') AND service_end > now()",
      [staffId],
    ))!.n;
    if (future > 0) throw conflict("has_bookings", `This barber has ${future} upcoming booking${future === 1 ? "" : "s"}. Move or cancel them first.`);
    if (tenant.kind === "solo") throw conflict("solo_account", "A master barber account needs its barber");
    await db.query("UPDATE staff SET active = false WHERE id = $1", [staffId]);
  } else if (input.active === true) {
    await db.query("UPDATE staff SET active = true, deal_since = CASE WHEN active THEN deal_since ELSE now() END WHERE id = $1", [staffId]);
  }
  if (input.days || input.from || input.to) {
    if (!input.days || !input.from || !input.to) throw badRequest("invalid_hours", "Send days, from and to together");
    checkShift(input.days, input.from, input.to);
    await db.query("DELETE FROM shift WHERE staff_id = $1", [staffId]);
    for (const d of new Set(input.days)) {
      await db.query("INSERT INTO shift (tenant_id, staff_id, weekday, starts, ends) VALUES ($1,$2,$3,$4,$5)", [tenant.id, staffId, d, input.from, input.to]);
    }
  }
  if (input.serviceIds) {
    await db.query("DELETE FROM staff_service WHERE staff_id = $1", [staffId]);
    for (const sid of new Set(input.serviceIds)) {
      if (!UUID.test(sid) || !(await one(db, "SELECT 1 FROM service WHERE id = $1", [sid]))) throw badRequest("unknown_service", "One of the services does not exist");
      await db.query("INSERT INTO staff_service (tenant_id, staff_id, service_id) VALUES ($1,$2,$3)", [tenant.id, staffId, sid]);
    }
  }
  return listTeam(db, access);
}

// ------------------------------------------------------------------ services

export interface ServiceInput {
  name: string;
  kind: "main" | "addon";
  durationMin: number;
  priceMinor: number;
  bufferMin?: number;
  bookableAlone?: boolean;
}

export async function listAllServices(db: Db, access: Access) {
  requireManager(access);
  const rows = await many<Record<string, any>>(db, "SELECT * FROM service ORDER BY active DESC, sort, name");
  return {
    services: rows.map((r) => ({
      id: r.id as string, name: r.name as string, kind: r.kind as "main" | "addon", durationMin: r.duration_min as number,
      bufferMin: r.buffer_min as number, priceMinor: r.price_minor as number, bookableAlone: r.bookable_alone as boolean, active: r.active as boolean,
    })),
  };
}

export async function addService(db: Db, tenant: Tenant, access: Access, input: ServiceInput) {
  requireManager(access);
  requireGrant(access, "prices");
  if (!input.name.trim()) throw badRequest("name_required", "Name the service");
  if (await one(db, "SELECT 1 FROM service WHERE lower(name) = lower($1) AND active", [input.name.trim()])) throw conflict("duplicate", "A service with this name exists");
  const sort = (await one<{ n: number }>(db, "SELECT coalesce(max(sort), 0)::int + 1 AS n FROM service"))!.n;
  const s = (await one<{ id: string }>(
    db,
    "INSERT INTO service (tenant_id, name, kind, bookable_alone, duration_min, buffer_min, price_minor, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
    [tenant.id, input.name.trim(), input.kind, input.bookableAlone ?? input.kind === "main", input.durationMin, input.bufferMin ?? 5, input.priceMinor, sort],
  ))!;
  // Every active barber offers a new service until the owner says otherwise.
  await db.query("INSERT INTO staff_service (tenant_id, staff_id, service_id) SELECT $1, id, $2 FROM staff WHERE active", [tenant.id, s.id]);
  return listAllServices(db, access);
}

export async function updateService(db: Db, access: Access, id: string, input: Partial<ServiceInput> & { active?: boolean }) {
  requireManager(access);
  if (input.priceMinor !== undefined) requireGrant(access, "prices");
  if (!UUID.test(id) || !(await one(db, "SELECT 1 FROM service WHERE id = $1", [id]))) throw notFound("Service not found");
  const sets: string[] = [];
  const vals: unknown[] = [id];
  const set = (col: string, v: unknown) => {
    vals.push(v);
    sets.push(`${col} = $${vals.length}`);
  };
  if (input.name !== undefined) set("name", input.name.trim());
  if (input.durationMin !== undefined) set("duration_min", input.durationMin);
  if (input.priceMinor !== undefined) set("price_minor", input.priceMinor);
  if (input.bufferMin !== undefined) set("buffer_min", input.bufferMin);
  if (input.active !== undefined) set("active", input.active);
  if (sets.length) await db.query(`UPDATE service SET ${sets.join(", ")} WHERE id = $1`, vals);
  // Booked visits keep the price they were booked at: it is copied onto each booking.
  return listAllServices(db, access);
}

/** A barber's own price for a service, at one place or anywhere. The audit log on `rate` keeps who changed what. */
export async function setRate(
  db: Db, tenant: Tenant, access: Access, input: { staffId: string; serviceId: string; place: "salon" | "home" | null; priceMinor: number | null },
): Promise<{ ok: true }> {
  requireGrant(access, "prices");
  if (!(await one(db, "SELECT 1 FROM staff WHERE id = $1", [input.staffId]))) throw notFound("Barber not found");
  if (!(await one(db, "SELECT 1 FROM service WHERE id = $1", [input.serviceId]))) throw notFound("Service not found");
  if (input.priceMinor === null) {
    await db.query("DELETE FROM rate WHERE staff_id = $1 AND service_id = $2 AND place IS NOT DISTINCT FROM $3", [input.staffId, input.serviceId, input.place]);
  } else {
    await db.query(
      `INSERT INTO rate (tenant_id, staff_id, service_id, place, price_minor) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id, staff_id, service_id, place) DO UPDATE SET price_minor = EXCLUDED.price_minor`,
      [tenant.id, input.staffId, input.serviceId, input.place, input.priceMinor],
    );
  }
  return { ok: true };
}

export { isManager };
