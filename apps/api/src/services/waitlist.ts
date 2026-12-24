import { type DayWindow, type Interval, localDate, MINUTE, overlaps, type Slot, type WaitlistItem } from "@strop/domain";
import { DateTime } from "luxon";
import type { Access, Tenant } from "../context.js";
import { requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { AppError, badRequest, conflict, notFound } from "../errors.js";
import { availability, type StaffOption } from "./availability.js";
import { checkNoShows, confirm, customerFor, insertHold, lockBook, blockedPeriod } from "./booking.js";
import { effectivePolicy, mainBranch } from "./catalog.js";
import { queueText } from "./outreach.js";

export const WINDOWS = ["morning", "midday", "afternoon", "evening"] as const;
/** How long one person has to answer before the next one is asked. */
export const OFFER_MINUTES = 15;

// ------------------------------------------------------------------ pure

/** Morning to 12, midday 12 to 3, afternoon 3 to 6, evening from 6. */
export function windowOf(instant: number, zone: string): DayWindow {
  const h = DateTime.fromMillis(instant, { zone }).hour;
  return h < 12 ? "morning" : h < 15 ? "midday" : h < 18 ? "afternoon" : "evening";
}

/**
 * The start to offer from a freed period: inside the person's windows, touching the freed time,
 * late enough to answer and get there, and not next to one he already turned down. Nearest the old start wins.
 */
export function slotToOffer(args: {
  slots: readonly Slot[];
  freed: Interval;
  windows: readonly DayWindow[];
  zone: string;
  now: number;
  refused: readonly number[];
}): Slot | null {
  const earliest = args.now + (OFFER_MINUTES + 5) * MINUTE;
  let best: Slot | null = null;
  for (const s of args.slots) {
    if (s.start < earliest || !overlaps(s.blocked, args.freed) || !args.windows.includes(windowOf(s.start, args.zone))) continue;
    if (args.refused.some((r) => Math.abs(r - s.start) < 60 * MINUTE)) continue;
    if (!best || Math.abs(s.start - args.freed.start) < Math.abs(best.start - args.freed.start)) best = s;
  }
  return best;
}

// ------------------------------------------------------------------ offers

interface Entry {
  id: string;
  customer_id: string;
  user_id: string;
  service_ids: string[];
  windows: DayWindow[];
  phone: string | null;
  language: "en" | "ar";
}

/** A barber's time came free: hold it for the first person on the waitlist it suits, and tell him. Caller holds lockBook. */
export async function offerFreed(
  db: Db,
  tenant: Tenant,
  freed: Interval & { staffId: string },
  opts: { skipCustomerId?: string } = {},
  now = Date.now(),
): Promise<void> {
  if (freed.end <= now) return;
  const branch = await mainBranch(db);
  const date = localDate(freed.start, branch.timezone);
  const entries = await many<Entry>(
    db,
    `SELECT w.id, w.customer_id, w.user_id, w.service_ids, w.windows, u.phone, u.language
       FROM waitlist_entry w JOIN app_user u ON u.id = w.user_id AND u.deleted_at IS NULL
      WHERE w.date = $1 AND w.status = 'waiting' AND (w.staff_id = $2 OR w.staff_id IS NULL OR w.any_staff)
        AND w.customer_id IS DISTINCT FROM $3
      ORDER BY w.created_at, w.id LIMIT 200`,
    [date, freed.staffId, opts.skipCustomerId ?? null],
  );
  // People often want the same services: work out the open times once until an offer changes them.
  const cache = new Map<string, StaffOption | null>();
  for (const e of entries) {
    const k = [...e.service_ids].sort().join();
    if (!cache.has(k)) {
      const a = await availability(db, { date, serviceIds: e.service_ids, staff: freed.staffId, place: "salon" }, tenant.slotRules, now).catch((err) => {
        if (err instanceof AppError) return null; // he no longer does this service
        throw err;
      });
      cache.set(k, a?.options[0] ?? null);
    }
    const option = cache.get(k);
    if (!option) continue;
    const before = await many<{ start_at: Date }>(db, "SELECT start_at FROM waitlist_offer WHERE waitlist_id = $1 AND staff_id = $2", [e.id, freed.staffId]);
    const slot = slotToOffer({ slots: option.slots, freed, windows: e.windows, zone: branch.timezone, now, refused: before.map((b) => b.start_at.getTime()) });
    if (!slot) continue;
    const busy = await one(
      db,
      `SELECT 1 FROM appointment WHERE customer_id = $1 AND guest_name IS NULL AND status IN ('held','requested','booked','checked_in','in_chair')
          AND period && tstzrange($2, $3)`,
      [e.customer_id, new Date(slot.start), new Date(slot.end)],
    );
    if (busy) continue;
    const expiresAt = new Date(now + OFFER_MINUTES * MINUTE);
    const offerId = (await one<{ id: string }>(
      db,
      "INSERT INTO waitlist_offer (tenant_id, waitlist_id, staff_id, start_at, expires_at) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [tenant.id, e.id, freed.staffId, new Date(slot.start), expiresAt],
    ))!.id;
    let holdId: string;
    try {
      holdId = await insertHold(db, tenant, {
        branchId: branch.id, customerId: e.customer_id, userId: e.user_id, option, slot, place: "salon", source: "app",
        idempotencyKey: `offer:${offerId}`, expiresAt,
      });
    } catch (err) {
      // Another salon this barber works in took the time a moment ago.
      if (!(err instanceof AppError)) throw err;
      await db.query("DELETE FROM waitlist_offer WHERE id = $1", [offerId]);
      cache.clear();
      continue;
    }
    await db.query("UPDATE waitlist_offer SET appointment_id = $2 WHERE id = $1", [offerId, holdId]);
    await db.query("UPDATE waitlist_entry SET status = 'offered' WHERE id = $1", [e.id]);
    cache.clear();
    const t = (ms: number, f: string) => DateTime.fromMillis(ms, { zone: branch.timezone, locale: e.language }).toFormat(f);
    const when = t(slot.start, "cccc d LLL, h:mm a");
    const until = t(expiresAt.getTime(), "h:mm a");
    await queueText(
      db, tenant, "offer", e.phone,
      e.language === "ar"
        ? `${tenant.name}: توفر موعد ${when} مع ${option.staff.display_name}. نحجزه لك حتى ${until}. افتح التطبيق لتأخذه.`
        : `${tenant.name}: ${when} with ${option.staff.display_name} opened up. It is yours until ${until}. Open the app to take it.`,
      e.user_id, { expiresAt: expiresAt.toISOString() },
    );
  }
}

/** Close the open offer behind a held booking, if there is one. */
export async function settleOffer(db: Db, appointmentId: string, status: "taken" | "passed" | "expired"): Promise<boolean> {
  const o = await one<{ waitlist_id: string }>(
    db,
    "UPDATE waitlist_offer SET status = $2 WHERE appointment_id = $1 AND status = 'open' RETURNING waitlist_id",
    [appointmentId, status],
  );
  if (!o) return false;
  // Someone who let an offer go stays on the list for the next one.
  await db.query("UPDATE waitlist_entry SET status = $2 WHERE id = $1 AND status = 'offered'", [o.waitlist_id, status === "taken" ? "booked" : "waiting"]);
  return true;
}

/** Give an open offer's time back and ask the next person. */
async function release(db: Db, tenant: Tenant, o: { staff_id: string; appointment_id: string }, status: "passed" | "expired", now: number) {
  const freed = { staffId: o.staff_id, ...(await blockedPeriod(db, o.appointment_id)) };
  await settleOffer(db, o.appointment_id, status);
  await db.query("UPDATE appointment SET status = 'expired' WHERE id = $1 AND status = 'held'", [o.appointment_id]);
  await offerFreed(db, tenant, freed, {}, now);
}

/** Offers nobody answered in time go to the next person. Call it before taking any row lock. */
export async function passOnExpired(db: Db, tenant: Tenant, now = Date.now()): Promise<void> {
  if (!(await one(db, "SELECT 1 FROM waitlist_offer WHERE status = 'open' AND expires_at <= $1 LIMIT 1", [new Date(now)]))) return;
  await lockBook(db);
  const late = await many<{ staff_id: string; appointment_id: string }>(
    db,
    "SELECT staff_id, appointment_id FROM waitlist_offer WHERE status = 'open' AND expires_at <= $1 AND appointment_id IS NOT NULL ORDER BY expires_at",
    [new Date(now)],
  );
  for (const o of late) await release(db, tenant, o, "expired", now);
}

// ------------------------------------------------------------------ the customer's side

export async function waitlistItem(db: Db, id: string, now = Date.now()): Promise<WaitlistItem> {
  const w = (await one<Record<string, any>>(
    db,
    `SELECT w.*, s.display_name,
            (SELECT string_agg(sv.name, ', ' ORDER BY sv.kind DESC, sv.sort) FROM service sv WHERE sv.id = ANY(w.service_ids)) AS services,
            (SELECT count(*)::int FROM waitlist_entry x WHERE x.date = w.date AND x.status IN ('waiting','offered')
                AND (x.created_at, x.id) < (w.created_at, w.id)) AS ahead
       FROM waitlist_entry w LEFT JOIN staff s ON s.id = w.staff_id WHERE w.id = $1`,
    [id],
  ))!;
  const o = await one<Record<string, any>>(
    db,
    `SELECT o.id, o.staff_id, s.display_name, o.expires_at, a.service_start, a.service_end, a.total_minor
       FROM waitlist_offer o JOIN staff s ON s.id = o.staff_id JOIN appointment a ON a.id = o.appointment_id
      WHERE o.waitlist_id = $1 AND o.status = 'open' AND o.expires_at > $2`,
    [id, new Date(now)],
  );
  return {
    id: w.id,
    date: w.date,
    services: w.services ?? "",
    staff: w.staff_id ? { id: w.staff_id, name: w.display_name } : null,
    windows: w.windows,
    status: w.status === "offered" && !o ? "waiting" : w.status,
    ahead: w.ahead,
    offer: o
      ? {
          id: o.id, staffId: o.staff_id, staffName: o.display_name, start: o.service_start.toISOString(), end: o.service_end.toISOString(),
          priceMinor: o.total_minor, expiresAt: o.expires_at.toISOString(),
        }
      : null,
  };
}

export interface WaitlistInput {
  date: string;
  serviceIds: string[];
  staff: string;
  anyStaff: boolean;
  windows: DayWindow[];
}

export async function joinWaitlist(db: Db, tenant: Tenant, access: Access, input: WaitlistInput, now = Date.now()): Promise<WaitlistItem> {
  const userId = requireUser(access);
  await lockBook(db);
  const branch = await mainBranch(db);
  const today = localDate(now, branch.timezone);
  if (input.date < today) throw badRequest("past_date", "Pick today or a later day");
  if (input.date > DateTime.fromISO(today).plus({ days: tenant.slotRules.windowDays }).toISODate()!) throw badRequest("too_far", "That day is not open for booking yet");
  // Checks the services and the barber, and that someone works that day.
  const a = await availability(db, { date: input.date, serviceIds: input.serviceIds, staff: input.staff, place: "salon" }, tenant.slotRules, now);
  if (a.options.length === 0) throw badRequest("not_offered", "Nobody here does these services together");
  const working = (list: StaffOption[]) => list.some((o) => o.slots.length + o.taken.length > 0);
  if (!working(a.options)) {
    const others = input.staff !== "any" && input.anyStaff
      ? await availability(db, { date: input.date, serviceIds: input.serviceIds, staff: "any", place: "salon" }, tenant.slotRules, now)
      : null;
    if (!others || !working(others.options)) throw conflict("closed_day", "Nobody works at that time. Pick another day.");
  }
  const customer = await customerFor(db, tenant, userId);
  checkNoShows(customer, await effectivePolicy(db));
  if (await one(db, "SELECT 1 FROM waitlist_entry WHERE user_id = $1 AND date = $2 AND status IN ('waiting','offered')", [userId, input.date])) {
    throw conflict("already_waiting", "You are already on the list for that day");
  }
  const n = (await one<{ n: number }>(db, "SELECT count(*)::int AS n FROM waitlist_entry WHERE user_id = $1 AND date >= $2 AND status IN ('waiting','offered')", [userId, today]))!.n;
  if (n >= 10) throw conflict("too_many", "You are on ten lists already. Leave one first.");
  const id = (await one<{ id: string }>(
    db,
    `INSERT INTO waitlist_entry (tenant_id, customer_id, user_id, date, service_ids, staff_id, any_staff, windows, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, clock_timestamp()) RETURNING id`,
    [tenant.id, customer.id, userId, input.date, input.serviceIds, input.staff === "any" ? null : input.staff, input.staff === "any" || input.anyStaff, [...new Set(input.windows)]],
  ))!.id;
  return waitlistItem(db, id, now);
}

/** Live entries, and what became of the ones for today and later. */
export async function myWaitlist(db: Db, access: Access, now = Date.now()): Promise<{ items: WaitlistItem[] }> {
  const userId = requireUser(access);
  const branch = await mainBranch(db);
  const today = localDate(now, branch.timezone);
  await db.query("UPDATE waitlist_entry SET status = 'expired' WHERE user_id = $1 AND date < $2 AND status = 'waiting'", [userId, today]);
  const rows = await many<{ id: string }>(
    db,
    "SELECT id FROM waitlist_entry WHERE user_id = $1 AND date >= $2 AND status <> 'left' ORDER BY date, created_at",
    [userId, today],
  );
  const items = [];
  for (const r of rows) items.push(await waitlistItem(db, r.id, now));
  return { items };
}

export async function leaveWaitlist(db: Db, tenant: Tenant, access: Access, id: string, now = Date.now()): Promise<WaitlistItem> {
  const userId = requireUser(access);
  await lockBook(db);
  const w = await one<{ status: string }>(db, "SELECT status FROM waitlist_entry WHERE id = $1 AND user_id = $2 FOR UPDATE", [id, userId]);
  if (!w) throw notFound("You are not on this list");
  if (w.status === "booked") throw conflict("already_booked", "You took this one. Cancel the booking instead.");
  // Off the list first, so the time cannot come straight back to him.
  await db.query("UPDATE waitlist_entry SET status = 'left' WHERE id = $1", [id]);
  const o = await one<{ staff_id: string; appointment_id: string }>(db, "SELECT staff_id, appointment_id FROM waitlist_offer WHERE waitlist_id = $1 AND status = 'open'", [id]);
  if (o) await release(db, tenant, o, "passed", now);
  return waitlistItem(db, id, now);
}

async function myOffer(db: Db, access: Access, id: string) {
  const userId = requireUser(access);
  const o = await one<{ status: string; expires_at: Date; staff_id: string; appointment_id: string; waitlist_id: string }>(
    db,
    `SELECT o.status, o.expires_at, o.staff_id, o.appointment_id, o.waitlist_id
       FROM waitlist_offer o JOIN waitlist_entry w ON w.id = o.waitlist_id WHERE o.id = $1 AND w.user_id = $2`,
    [id, userId],
  );
  if (!o) throw notFound("Offer not found");
  return o;
}

export async function takeOffer(db: Db, tenant: Tenant, access: Access, id: string, now = Date.now()) {
  requireUser(access);
  await lockBook(db);
  const o = await myOffer(db, access, id);
  if (o.status === "taken") throw conflict("already_taken", "You already have this time");
  if (o.status !== "open" || o.expires_at.getTime() <= now) throw conflict("offer_expired", "This time went to the next person. You are still on the list.");
  return confirm(db, tenant, access, o.appointment_id);
}

export async function passOffer(db: Db, tenant: Tenant, access: Access, id: string, now = Date.now()): Promise<WaitlistItem> {
  requireUser(access);
  await lockBook(db);
  const o = await myOffer(db, access, id);
  if (o.status === "taken") throw conflict("already_taken", "You already took this time. Cancel the booking instead.");
  if (o.status === "open") await release(db, tenant, o, "passed", now);
  return waitlistItem(db, o.waitlist_id, now);
}
