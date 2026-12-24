import type { MyChair, TimeOff } from "@strop/domain";
import { DateTime } from "luxon";
import { type Access, hasGrant, isManager, requireGrant, requireUser, type Tenant } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict, forbidden, notFound } from "../errors.js";
import { mainBranch, openingHours } from "./catalog.js";
import { checkWeek, type DayHours, lastDay, localDays, writeShifts } from "./setup.js";

function requireChair(access: Access): string {
  requireUser(access);
  if (!access.staffId) throw forbidden("You have no chair in this salon");
  return access.staffId;
}

export async function myChair(db: Db, access: Access): Promise<MyChair> {
  const staffId = requireChair(access);
  const s = (await one<{ display_name: string; bio: string; deal: MyChair["deal"] }>(db, "SELECT display_name, bio, deal FROM staff WHERE id = $1", [staffId]))!;
  const h = await one<Record<string, any>>(db, "SELECT * FROM home_profile WHERE staff_id = $1", [staffId]);
  return {
    staffId,
    deal: s.deal,
    name: s.display_name,
    bio: s.bio,
    hours: await many(db, `SELECT weekday, starts AS "from", ends AS "to" FROM shift WHERE staff_id = $1 ORDER BY weekday, starts`, [staffId]),
    timeOff: await timeOffRows(db, { staffId }),
    home: h && {
      enabled: h.enabled,
      radiusKm: Number(h.radius_km),
      calloutFeeMinor: h.callout_fee_minor,
      minOrderMinor: h.min_order_minor,
      travelMin: h.travel_buffer_min,
      autoAccept: h.auto_accept,
      lat: h.base_lat,
      lng: h.base_lng,
      hours: h.home_hours,
    },
  };
}

/** His own week. Each part must fit inside the hours the shop is open. */
export async function setMyHours(db: Db, tenant: Tenant, access: Access, hours: { weekday: number; from: string; to: string }[]) {
  const staffId = requireChair(access);
  const week = checkWeek(hours.map((h) => ({ weekday: h.weekday, opens: h.from, closes: h.to })));
  const open: DayHours[] = [];
  // Join parts that touch, so 09:00 to 13:00 and 13:00 to 18:00 count as one.
  for (const h of checkWeek(await openingHours(db, (await mainBranch(db)).id))) {
    const last = open.at(-1);
    if (last?.weekday === h.weekday && last.closes === h.opens) last.closes = h.closes;
    else open.push({ ...h });
  }
  if (week.some((h) => !open.some((o) => o.weekday === h.weekday && o.opens <= h.opens && h.closes <= o.closes))) {
    throw badRequest("outside_opening_hours", "Your hours must be inside the hours the shop is open");
  }
  await writeShifts(db, tenant.id, staffId, week);
  return myChair(db, access);
}

export async function setMyHome(db: Db, tenant: Tenant, access: Access, input: NonNullable<MyChair["home"]>) {
  const staffId = requireChair(access);
  const hours = checkWeek(input.hours);
  if (input.enabled && !hours.length) throw badRequest("invalid_hours", "Pick the hours you visit homes");
  await db.query(
    `INSERT INTO home_profile (staff_id, tenant_id, enabled, radius_km, callout_fee_minor, min_order_minor, travel_buffer_min, auto_accept, base_lat, base_lng, home_hours)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (staff_id) DO UPDATE SET enabled = EXCLUDED.enabled, radius_km = EXCLUDED.radius_km, callout_fee_minor = EXCLUDED.callout_fee_minor,
       min_order_minor = EXCLUDED.min_order_minor, travel_buffer_min = EXCLUDED.travel_buffer_min, auto_accept = EXCLUDED.auto_accept,
       base_lat = EXCLUDED.base_lat, base_lng = EXCLUDED.base_lng, home_hours = EXCLUDED.home_hours`,
    [staffId, tenant.id, input.enabled, input.radiusKm, input.calloutFeeMinor, input.minOrderMinor, input.travelMin, input.autoAccept, input.lat, input.lng, JSON.stringify(hours)],
  );
  return myChair(db, access);
}

// ------------------------------------------------------------------ time off

async function timeOffRows(db: Db, where: { staffId?: string; id?: string }): Promise<TimeOff[]> {
  const zone = (await mainBranch(db)).timezone;
  const rows = await many<Record<string, any>>(
    db,
    `SELECT o.id, o.staff_id, s.display_name, lower(o.period) AS starts, upper(o.period) AS ends, o.kind, o.status, COALESCE(o.reason, '') AS reason,
            (SELECT count(*)::int FROM appointment a WHERE a.staff_id = o.staff_id AND a.period && o.period
                AND a.status IN ('requested','booked','checked_in','in_chair')) AS bookings
       FROM time_off o JOIN staff s ON s.id = o.staff_id
      WHERE ($1::uuid IS NULL OR o.staff_id = $1) AND CASE WHEN $2::uuid IS NULL THEN upper(o.period) > now() ELSE o.id = $2 END
      ORDER BY starts, s.sort`,
    [where.staffId ?? null, where.id ?? null],
  );
  return rows.map((r) => {
    const from = DateTime.fromJSDate(r.starts, { zone });
    const to = DateTime.fromJSDate(r.ends, { zone });
    const allDay = +from === +from.startOf("day") && +to === +to.startOf("day");
    return {
      id: r.id,
      staffId: r.staff_id,
      staffName: r.display_name,
      from: allDay ? from.toISODate()! : r.starts.toISOString(),
      to: allDay ? lastDay(r.ends, zone) : r.ends.toISOString(),
      allDay,
      kind: r.kind,
      status: r.status,
      bookings: r.bookings, reason: r.reason,
    };
  });
}

const timeOffById = async (db: Db, id: string) => (await timeOffRows(db, { id }))[0]!;

/** Current and coming time off. */
export async function listTimeOff(db: Db, access: Access) {
  requireUser(access);
  if (isManager(access) || hasGrant(access, "team")) return { items: await timeOffRows(db, {}) };
  return { items: await timeOffRows(db, { staffId: requireChair(access) }) };
}

export interface TimeOffInput {
  from: string;
  to: string;
  kind: TimeOff["kind"];
  reason: string;
  staffId?: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function addTimeOff(db: Db, tenant: Tenant, access: Access, input: TimeOffInput): Promise<TimeOff> {
  requireUser(access);
  const staffId = input.staffId ?? requireChair(access);
  if (staffId !== access.staffId) requireGrant(access, "team");
  if (!(await one(db, "SELECT 1 FROM staff WHERE id = $1 AND active", [staffId]))) throw notFound("Barber not found");

  let start: Date;
  let end: Date;
  if (DATE.test(input.from) && DATE.test(input.to)) {
    ({ start, end } = localDays(input.from, input.to, (await mainBranch(db)).timezone));
  } else {
    if (DATE.test(input.from) || DATE.test(input.to)) throw badRequest("invalid_range", "Send two days or two times");
    start = new Date(input.from);
    end = new Date(input.to);
    if (!(end > start)) throw badRequest("invalid_range", "The end must be after the start");
    if (end.getTime() <= Date.now()) throw badRequest("in_the_past", "This time is over");
    if (end.getTime() - start.getTime() > 366 * 86_400_000) throw badRequest("range_too_long", "Pick a year or less");
  }
  const same = await one(db, "SELECT 1 FROM time_off WHERE staff_id = $1 AND period = tstzrange($2, $3, '[)') AND status <> 'rejected'", [staffId, start, end]);
  if (same) throw conflict("already_asked", "This time off is already there");
  // Whoever may approve does not have to ask.
  let status = hasGrant(access, "team") ? "approved" : "requested";
  // Nor does a barber who takes a short break in empty time: asking would leave him bookable meanwhile.
  if (status === "requested" && input.kind === "break" && end.getTime() - start.getTime() <= 60 * 60_000) {
    const busy = await one(
      db,
      `SELECT 1 FROM appointment WHERE staff_id = $1 AND period && tstzrange($2, $3, '[)') AND status IN ('held','requested','booked','checked_in','in_chair')`,
      [staffId, start, end],
    );
    const day = DateTime.fromJSDate(start).setZone((await mainBranch(db)).timezone).startOf("day");
    const taken = (await one<{ m: number }>(
      db,
      `SELECT coalesce(sum(extract(epoch FROM upper(period) - lower(period))) / 60, 0)::int AS m FROM time_off
        WHERE staff_id = $1 AND kind = 'break' AND status = 'approved' AND period && tstzrange($2, $3, '[)')`,
      [staffId, day.toJSDate(), day.plus({ days: 1 }).toJSDate()],
    ))!.m;
    if (!busy && taken + (end.getTime() - start.getTime()) / 60_000 <= 90) status = "approved";
  }
  const row = (await one<{ id: string }>(
    db,
    "INSERT INTO time_off (tenant_id, staff_id, period, kind, status, reason) VALUES ($1, $2, tstzrange($3, $4, '[)'), $5, $6, $7) RETURNING id",
    [tenant.id, staffId, start, end, input.kind, status, input.reason],
  ))!;
  return timeOffById(db, row.id);
}

export async function answerTimeOff(db: Db, access: Access, id: string, status: "approved" | "rejected"): Promise<TimeOff> {
  requireGrant(access, "team");
  const row = await one<{ status: string }>(db, "SELECT status FROM time_off WHERE id = $1 FOR UPDATE", [id]);
  if (!row) throw notFound("Time off not found");
  if (row.status !== "requested") throw conflict("already_answered", "This request was already answered");
  await db.query("UPDATE time_off SET status = $2 WHERE id = $1", [id, status]);
  return timeOffById(db, id);
}

export async function removeTimeOff(db: Db, access: Access, id: string) {
  requireUser(access);
  const any = hasGrant(access, "team");
  if (!any) requireChair(access);
  // Someone else's time off looks the same as none at all.
  const r = await db.query("DELETE FROM time_off WHERE id = $1 AND ($2 OR staff_id = $3)", [id, any, access.staffId]);
  if (!r.rowCount) throw notFound("Time off not found");
  return { ok: true };
}
