import {
  freeIntervals,
  type Interval,
  intersect,
  type LinePlace,
  type LineShop,
  type LineStatus,
  localDate,
  localInstant,
  MINUTE,
  normalize,
  quote,
  type Quote,
  QuoteError,
  type Rate,
  type ServiceBase,
  type ShopScreen,
  subtract,
} from "@strop/domain";
import { DateTime } from "luxon";
import { PHONE } from "../auth.js";
import type { Access, Tenant } from "../context.js";
import { isShopSide, requireShopSide, requireStaffFor, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { AppError, badRequest, conflict, forbidden, notFound } from "../errors.js";
import { customerByPhone, customerFor, hasServed, lockBook, notify, getAppt, seatNow } from "./booking.js";
import { type Branch, closures, loadRates, loadServices, loadStaff, mainBranch, offeredByStaff, openingHours, personBusy, staffSchedule } from "./catalog.js";
import { queueText } from "./outreach.js";

// ------------------------------------------------------------------ pure

/** First name and initial, for anything other people can read. */
export function shortName(name: string): string {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  // A phone number typed as a name must not end up on the wall.
  if (!first || /\d{4,}/.test(first)) return "Guest";
  return last && /^\p{L}/u.test(last) ? `${first} ${[...last][0]!.toUpperCase()}.` : first;
}

export interface FloorVisit {
  id: string;
  status: string;
  start: number;
  end: number;
  /** Everything the booking blocks: buffers and travel too. */
  blocked: Interval;
  startedAt: number | null;
}

/** Someone who is late keeps his full time for this long. After that only the rest of his booking counts. */
export const LATE_GRACE_MIN = 15;

/**
 * When one barber's remaining visits will really happen. The visit in the chair ends its full length
 * after it began, an overrun counts five more minutes, and everything behind it moves back.
 */
export function remainingWork(visits: readonly FloorVisit[], now: number): (Interval & { id: string })[] {
  const rank = (v: FloorVisit) => (v.status === "in_chair" ? 0 : 1);
  const live = visits.filter((v) => ["held", "requested", "booked", "checked_in", "in_chair"].includes(v.status));
  live.sort((a, b) => rank(a) - rank(b) || a.start - b.start);
  const out: (Interval & { id: string })[] = [];
  let cursor = now;
  for (const v of live) {
    const length = v.blocked.end - v.blocked.start;
    let start: number;
    let end: number;
    if (v.status === "in_chair") {
      const before = v.start - v.blocked.start;
      start = Math.min((v.startedAt ?? v.start) - before, now);
      end = Math.max(start + length, now + 5 * MINUTE);
    } else if (v.status === "checked_in" || v.blocked.start >= now - LATE_GRACE_MIN * MINUTE) {
      start = Math.max(v.blocked.start, cursor);
      end = start + length;
    } else {
      if (v.blocked.end <= now) continue; // he never came and his time is over
      start = Math.max(cursor, now);
      end = Math.max(start, v.blocked.end);
    }
    out.push({ id: v.id, start, end });
    cursor = Math.max(cursor, end);
  }
  return out;
}

export interface LineChair {
  staffId: string;
  /** Time he can take someone from the line, from now on. */
  free: Interval[];
}
export interface LinePerson {
  id: string;
  /** Null: the first chair that comes free. */
  staffId: string | null;
  /** Minutes per barber, cleanup included. A barber who is missing cannot do it. */
  minutes: ReadonlyMap<string, number>;
}
export interface Placement extends Interval {
  staffId: string;
}

/** Walk the line in order and give each person the earliest chair with room for the whole visit. Null: no room left today. */
export function placeLine(chairs: readonly LineChair[], people: readonly LinePerson[]): Map<string, Placement | null> {
  const free = new Map(chairs.map((c) => [c.staffId, normalize(c.free)]));
  const out = new Map<string, Placement | null>();
  for (const p of people) {
    let best: Placement | null = null;
    for (const c of chairs) {
      const minutes = p.minutes.get(c.staffId);
      if (minutes === undefined || (p.staffId && p.staffId !== c.staffId)) continue;
      const gap = free.get(c.staffId)!.find((f) => f.end - f.start >= minutes * MINUTE);
      if (gap && (!best || gap.start < best.start)) best = { staffId: c.staffId, start: gap.start, end: gap.start + minutes * MINUTE };
    }
    if (best) free.set(best.staffId, subtract(free.get(best.staffId)!, [best]));
    out.set(p.id, best);
  }
  return out;
}

const waitOf = (start: number, now: number) => Math.max(0, Math.ceil((start - now) / MINUTE));

// ------------------------------------------------------------------ the floor on one day

export interface DayVisit extends FloorVisit {
  staffId: string;
  customerId: string;
  /** Who sits down. */
  person: string;
  place: "salon" | "home";
  source: string;
  totalMinor: number;
  confirmedAt: Date | null;
  arrivedAt: Date | null;
  leftAt: Date | null;
  paid: boolean;
}
export interface DayChair {
  staffId: string;
  name: string;
  working: Interval[];
  visits: DayVisit[];
  /** Busy in another account. No details, by design. */
  elsewhere: Interval[];
}
export interface Floor {
  branch: Branch;
  date: string;
  open: Interval[];
  chairs: DayChair[];
}

/** Every barber's day: working time, visits and time taken elsewhere. */
export async function loadFloor(db: Db, date: string, only?: string): Promise<Floor> {
  const branch = await mainBranch(db);
  const day = DateTime.fromISO(date, { zone: branch.timezone });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !day.isValid) throw badRequest("invalid_date", "Date must be YYYY-MM-DD");
  const from = day.toJSDate();
  const to = day.plus({ days: 1 }).toJSDate();
  const hours = await openingHours(db, branch.id);
  const closed = await closures(db, branch.id, from, to);
  const open = subtract(
    hours.filter((h) => h.weekday === day.weekday).map((h) => ({ start: localInstant(date, h.opens, branch.timezone), end: localInstant(date, h.closes, branch.timezone) })),
    closed,
  );
  const rows = await many<Record<string, any>>(
    db,
    `SELECT a.id, a.staff_id, a.customer_id, a.status, a.service_start, a.service_end, lower(a.period) AS b0, upper(a.period) AS b1, a.started_at,
            coalesce(a.guest_name, c.name) AS person, a.place, a.source, a.total_minor, a.confirmed_at, a.arrived_at, a.left_at,
            EXISTS (SELECT 1 FROM payment p WHERE p.appointment_id = a.id) AS paid
       FROM appointment a JOIN customer c ON c.id = a.customer_id
      WHERE a.service_start >= $1 AND a.service_start < $2 AND a.status NOT IN ('expired', 'cancelled', 'declined')
        AND NOT (a.status = 'held' AND a.hold_expires_at < now()) AND NOT (a.status = 'requested' AND a.respond_by < now())
      ORDER BY a.service_start`,
    [from, to],
  );
  const chairs: DayChair[] = [];
  for (const s of (await loadStaff(db, branch.id)).filter((x) => !only || x.id === only)) {
    const sched = await staffSchedule(db, s.id, from, to);
    const visits = rows
      .filter((r) => r.staff_id === s.id)
      .map((r): DayVisit => ({
        id: r.id, staffId: s.id, customerId: r.customer_id, status: r.status, start: r.service_start.getTime(), end: r.service_end.getTime(),
        blocked: { start: r.b0.getTime(), end: r.b1.getTime() }, startedAt: r.started_at?.getTime() ?? null, person: r.person, place: r.place,
        source: r.source, totalMinor: r.total_minor, confirmedAt: r.confirmed_at, arrivedAt: r.arrived_at, leftAt: r.left_at, paid: r.paid,
      }));
    const own = new Set(visits.map((v) => `${v.blocked.start}-${v.blocked.end}`));
    chairs.push({
      staffId: s.id,
      name: s.display_name,
      visits,
      working: freeIntervals({
        date, timezone: branch.timezone, openingHours: hours, closures: closed, shifts: sched.shifts, shiftOverrides: sched.overrides,
        timeOff: sched.timeOff, durationMin: 1, now: 0,
      }),
      elsewhere: (await personBusy(db, s.user_id, from, to)).filter((b) => !own.has(`${b.start}-${b.end}`)),
    });
  }
  return { branch, date, open, chairs };
}

/** What is left of a barber's working time from now on, after his real remaining work. */
export function freeFromNow(c: DayChair, now: number): Interval[] {
  return subtract(intersect(c.working, [{ start: now, end: Number.MAX_SAFE_INTEGER }]), [...remainingWork(c.visits, now), ...c.elsewhere]);
}

// ------------------------------------------------------------------ the line

interface EntryRow {
  id: string;
  customer_id: string;
  user_id: string | null;
  name: string;
  phone: string | null;
  language: "en" | "ar" | null;
  service_ids: string[];
  staff_id: string | null;
  staff_name: string | null;
  position: number;
  status: LinePlace["status"];
  joined_at: Date;
  told_next_at: Date | null;
  appointment_id: string | null;
}

const ENTRY = `SELECT q.*, s.display_name AS staff_name, coalesce(u.phone, c.phone) AS phone, u.language
  FROM queue_entry q JOIN customer c ON c.id = q.customer_id LEFT JOIN app_user u ON u.id = q.user_id LEFT JOIN staff s ON s.id = q.staff_id`;

interface LineView {
  floor: Floor;
  live: EntryRow[];
  placed: Map<string, Placement | null>;
  services: ServiceBase[];
  priceFor: (serviceIds: string[], staffId: string) => Quote | null;
  minutesFor: (serviceIds: string[]) => Map<string, number>;
}

const blockMinutes = (q: Quote) => q.durationMin + q.afterMin;

function pricer(services: ServiceBase[], rates: Rate[], offered: Map<string, Set<string>>) {
  return (serviceIds: string[], staffId: string): Quote | null => {
    try {
      return quote({ services, serviceIds, rates, staffId, offeredServiceIds: offered.get(staffId) ?? new Set(), place: "salon" });
    } catch (e) {
      if (e instanceof QuoteError) return null;
      throw e;
    }
  };
}

async function loadLine(db: Db, now: number): Promise<LineView> {
  const branch = await mainBranch(db);
  const date = localDate(now, branch.timezone);
  const floor = await loadFloor(db, date);
  const services = await loadServices(db);
  const priceFor = pricer(services, await loadRates(db), await offeredByStaff(db));
  // Yesterday's line is over, even when nobody cleared it.
  const live = await many<EntryRow>(db, `${ENTRY} WHERE q.status IN ('waiting','arrived') AND q.joined_at >= $1 ORDER BY q.position, q.joined_at`, [
    new Date(localInstant(date, "00:00", branch.timezone)),
  ]);
  const minutesFor = (ids: string[]) => {
    const m = new Map<string, number>();
    for (const c of floor.chairs) {
      const q = priceFor(ids, c.staffId);
      if (q) m.set(c.staffId, blockMinutes(q));
    }
    return m;
  };
  const chairs = floor.chairs.map((c) => ({ staffId: c.staffId, free: freeFromNow(c, now) }));
  const placed = placeLine(chairs, live.map((e) => ({ id: e.id, staffId: e.staff_id, minutes: minutesFor(e.service_ids) })));
  return { floor, live, placed, services, priceFor, minutesFor };
}

/** Where a new person would sit, per wish. Everyone already in line goes first. */
function newcomer(v: LineView, now: number, minutes: ReadonlyMap<string, number>, staffId: string | null): Placement | null {
  const people = v.live.map((e) => ({ id: e.id, staffId: e.staff_id, minutes: v.minutesFor(e.service_ids) }));
  const chairs = v.floor.chairs.map((c) => ({ staffId: c.staffId, free: freeFromNow(c, now) }));
  return placeLine(chairs, [...people, { id: "new", staffId, minutes }]).get("new") ?? null;
}

function toPlace(v: LineView, e: EntryRow, now: number): LinePlace {
  const index = v.live.findIndex((x) => x.id === e.id);
  const spot = v.placed.get(e.id) ?? null;
  // No room left today: say the end of the working day rather than invent a time.
  const lastEnd = Math.max(now, ...v.floor.chairs.flatMap((c) => c.working.map((w) => w.end)));
  const at = index < 0 ? now : (spot?.start ?? lastEnd);
  const staffId = e.staff_id ?? spot?.staffId ?? v.floor.chairs.find((c) => v.priceFor(e.service_ids, c.staffId))?.staffId;
  return {
    id: e.id,
    name: e.name,
    position: index + 1,
    ahead: Math.max(0, index),
    waitMin: waitOf(at, now),
    expectedAt: new Date(at).toISOString(),
    status: e.status,
    staff: e.staff_id ? { id: e.staff_id, name: e.staff_name! } : null,
    serviceIds: e.service_ids,
    services: e.service_ids.map((id) => v.services.find((s) => s.id === id)?.name).filter(Boolean).join(", "),
    priceMinor: (staffId && v.priceFor(e.service_ids, staffId)?.totalMinor) || 0,
    joinedAt: e.joined_at.toISOString(),
    appointmentId: e.appointment_id,
  };
}

function statusOf(v: LineView, queueOpen: boolean, now: number) {
  const isOpen = v.floor.open.some((o) => o.start <= now && now < o.end);
  const main = v.services.find((s) => s.kind === "main") ?? v.services[0];
  const minutes = main ? v.minutesFor([main.id]) : new Map<string, number>();
  const spot = newcomer(v, now, minutes, null);
  const closedReason = !isOpen
    ? "The shop is closed now"
    : !queueOpen
      ? "The line is closed for now"
      : !spot
        ? "No chair comes free again today"
        : null;
  return { open: closedReason === null, closedReason, spot, minutes };
}

/** S GET /line. Public: numbers only, and the caller's own place. */
export async function lineStatus(db: Db, tenant: Tenant, access: Access, now = Date.now()): Promise<LineStatus> {
  const v = await loadLine(db, now);
  const s = statusOf(v, tenant.queueOpen, now);
  const mine = access.userId ? v.live.find((e) => e.user_id === access.userId) : undefined;
  return {
    open: s.open,
    closedReason: s.closedReason,
    ahead: v.live.length,
    waitMin: s.open ? waitOf(s.spot!.start, now) : null,
    byStaff: s.open
      ? v.floor.chairs.flatMap((c) => {
          const spot = newcomer(v, now, s.minutes, c.staffId);
          if (!spot) return [];
          const ahead = [...v.placed.values()].filter((p) => p?.staffId === c.staffId && p.start < spot.start).length;
          return [{ staffId: c.staffId, name: c.name, ahead, waitMin: waitOf(spot.start, now) }];
        })
      : [],
    mine: mine ? toPlace(v, mine, now) : null,
  };
}

/** Text whoever now has one person left ahead of him, once. */
async function tellNext(db: Db, tenant: Tenant, now: number): Promise<void> {
  const v = await loadLine(db, now);
  for (const e of v.live.slice(0, 2)) {
    if (e.told_next_at) continue;
    const p = toPlace(v, e, now);
    await db.query("UPDATE queue_entry SET told_next_at = $2 WHERE id = $1", [e.id, new Date(now)]);
    if (e.status === "arrived") continue; // he is standing there
    const min = p.waitMin;
    const body =
      e.language === "ar"
        ? `${tenant.name}: ${p.ahead ? "بقي شخص واحد قبلك" : "دورك التالي"}. الوقت المتوقع ${min} دقيقة.`
        : `${tenant.name}: ${p.ahead ? "one person is ahead of you" : "you are next"}. ${min > 0 ? `About ${min} minute${min === 1 ? "" : "s"}.` : "Your chair is ready."}`;
    await queueText(db, tenant, "line", e.phone, body, e.user_id);
  }
}

interface AddInput {
  customerId: string;
  userId: string | null;
  name: string;
  serviceIds: string[];
  staff: string;
}

async function add(db: Db, tenant: Tenant, input: AddInput, now: number, force: boolean): Promise<string> {
  const v = await loadLine(db, now);
  const staffId = input.staff === "any" ? null : input.staff;
  if (staffId && !v.floor.chairs.some((c) => c.staffId === staffId)) throw badRequest("unknown_staff", "That barber is not available here");
  const minutes = v.minutesFor(input.serviceIds);
  if (staffId ? !minutes.has(staffId) : minutes.size === 0) throw badRequest("invalid_services", "Pick services this barber does. An extra needs a main service.");
  const s = statusOf(v, tenant.queueOpen, now);
  if (!force) {
    if (!s.open && s.closedReason !== "No chair comes free again today") throw conflict("line_closed", s.closedReason!);
    if (!newcomer(v, now, minutes, staffId)) throw conflict("no_chair_today", staffId ? "This barber has no time left today" : "No chair comes free again today");
  }
  await db.query("UPDATE queue_entry SET status = 'left' WHERE status IN ('waiting','arrived') AND joined_at < $1", [
    new Date(localInstant(v.floor.date, "00:00", v.floor.branch.timezone)),
  ]);
  const position = (v.live.at(-1)?.position ?? 0) + 1;
  // Whoever joins near the front sees it on the screen and needs no text.
  return (await one<{ id: string }>(
    db,
    `INSERT INTO queue_entry (tenant_id, customer_id, user_id, name, service_ids, staff_id, position, joined_at, told_next_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [tenant.id, input.customerId, input.userId, input.name, input.serviceIds, staffId, position, new Date(now), v.live.length <= 1 ? new Date(now) : null],
  ))!.id;
}

async function placeOf(db: Db, id: string, now: number): Promise<LinePlace> {
  const v = await loadLine(db, now);
  const e = v.live.find((x) => x.id === id) ?? (await one<EntryRow>(db, `${ENTRY} WHERE q.id = $1`, [id]))!;
  return toPlace(v, e, now);
}

/** S POST /line: a signed-in customer takes a place. */
export async function joinLine(db: Db, tenant: Tenant, access: Access, input: { serviceIds: string[]; staff: string }, now = Date.now()): Promise<LinePlace> {
  const userId = requireUser(access);
  await lockBook(db);
  const customer = await customerFor(db, tenant, userId);
  const v = await loadLine(db, now);
  if (v.live.some((e) => e.user_id === userId)) throw conflict("already_in_line", "You are already in line");
  const { name } = (await one<{ name: string }>(db, "SELECT name FROM customer WHERE id = $1", [customer.id]))!;
  return placeOf(db, await add(db, tenant, { customerId: customer.id, userId, name, ...input }, now, false), now);
}

/** Load a live entry the caller may act on. Strangers do not learn that it exists. */
async function liveEntry(db: Db, id: string, allowed: (e: EntryRow) => boolean): Promise<EntryRow> {
  const e = await one<EntryRow>(db, `${ENTRY} WHERE q.id = $1`, [id]);
  if (!e || !allowed(e)) throw notFound("Not in line");
  if (e.status !== "waiting" && e.status !== "arrived") throw conflict("not_in_line", "This place in line is already closed");
  return e;
}

/** The customer, about his own place. The front desk may do the same for him. */
export async function linePlaceAction(db: Db, tenant: Tenant, access: Access, id: string, action: "arrive" | "leave" | "let-one-go", now = Date.now()): Promise<LinePlace> {
  const userId = requireUser(access);
  await lockBook(db);
  const e = await liveEntry(db, id, (x) => x.user_id === userId || isShopSide(access));
  if (action === "arrive") await db.query("UPDATE queue_entry SET status = 'arrived', arrived_at = coalesce(arrived_at, $2) WHERE id = $1", [id, new Date(now)]);
  if (action === "leave") await db.query("UPDATE queue_entry SET status = 'left' WHERE id = $1", [id]);
  if (action === "let-one-go") {
    const v = await loadLine(db, now);
    const next = v.live[v.live.findIndex((x) => x.id === e.id) + 1];
    if (!next) throw conflict("nobody_behind", "Nobody is behind you");
    await db.query("UPDATE queue_entry SET position = CASE WHEN id = $1 THEN $4::float8 ELSE $3::float8 END WHERE id IN ($1, $2)", [id, next.id, e.position, next.position]);
  }
  if (action !== "arrive") await tellNext(db, tenant, now);
  return placeOf(db, id, now);
}

/** Shop floor or a barber: who may look at the line. */
function requireFloor(access: Access) {
  requireUser(access);
  if (!isShopSide(access) && !access.staffId) throw forbidden();
}

/** S GET /line/shop. A barber gets phone numbers and full names only of people he has served or who wait for him. */
export async function lineShop(db: Db, tenant: Tenant, access: Access, now = Date.now(), open = tenant.queueOpen): Promise<LineShop> {
  requireFloor(access);
  const v = await loadLine(db, now);
  const people = [];
  for (const e of v.live) {
    const known = isShopSide(access) || e.staff_id === access.staffId || (await hasServed(db, access.staffId, e.customer_id));
    const p = toPlace(v, e, now);
    people.push({ ...p, name: known ? p.name : shortName(p.name), phone: known ? e.phone : null, waitedMin: Math.max(0, Math.floor((now - e.joined_at.getTime()) / MINUTE)) });
  }
  return { open, people };
}

export function cleanPhone(input: string | undefined): string | null {
  const raw = (input ?? "").replace(/[\s().-]/g, "").replace(/^00/, "+");
  if (!raw) return null;
  if (!PHONE.test(raw)) throw badRequest("invalid_phone", "Use the full number with country code, like +15551234567");
  return raw;
}

export async function lineShopAdd(db: Db, tenant: Tenant, access: Access, input: { name: string; phone?: string; serviceIds: string[]; staff: string }, now = Date.now()): Promise<LineShop> {
  requireFloor(access);
  if (!isShopSide(access) && input.staff !== "any") requireStaffFor(access, input.staff);
  const name = input.name.trim();
  if (!name) throw badRequest("name_required", "Add the customer's name");
  const phone = cleanPhone(input.phone);
  await lockBook(db);
  const customerId = await customerByPhone(db, tenant, access, name, phone);
  const v = await loadLine(db, now);
  if (phone && v.live.some((e) => e.customer_id === customerId && e.name.toLowerCase() === name.toLowerCase())) throw conflict("already_in_line", `${name} is already in line`);
  // The shop may add someone after it closed the line to phones.
  await add(db, tenant, { customerId, userId: null, name, serviceIds: input.serviceIds, staff: input.staff }, now, true);
  return lineShop(db, tenant, access, now);
}

/** S PUT /line/shop */
export async function setLineOpen(db: Db, tenant: Tenant, access: Access, open: boolean, now = Date.now()): Promise<LineShop> {
  requireShopSide(access);
  await db.query("UPDATE tenant SET queue_open = $2 WHERE id = $1", [tenant.id, open]);
  return lineShop(db, tenant, access, now, open);
}

/** S POST /line/:id/seat: from the line to a chair, now. */
export async function seatFromLine(db: Db, tenant: Tenant, access: Access, id: string, staffId: string, now = Date.now()) {
  requireFloor(access);
  requireStaffFor(access, staffId);
  await lockBook(db);
  const e = await liveEntry(db, id, () => true);
  // Someone who asked for another barber is not his to take.
  if (!isShopSide(access) && e.staff_id && e.staff_id !== access.staffId) throw forbidden("This customer is waiting for another barber");
  const inChair = await one(
    db,
    "SELECT 1 FROM appointment WHERE staff_id = $1 AND status = 'in_chair' AND service_start > $2",
    [staffId, new Date(now - 12 * 60 * MINUTE)],
  );
  if (inChair) throw conflict("chair_busy", "Finish the visit in this chair first");
  const appt = await seatNow(db, tenant, access, { staffId, serviceIds: e.service_ids, customerId: e.customer_id, name: e.name }, now);
  await db.query("UPDATE queue_entry SET status = 'seated', appointment_id = $2 WHERE id = $1", [id, appt.id]);
  await tellNext(db, tenant, now);
  return appt;
}

/** S POST /line/:id/skip: called and not there. */
export async function skipInLine(db: Db, tenant: Tenant, access: Access, id: string, now = Date.now()): Promise<LineShop> {
  requireFloor(access);
  await lockBook(db);
  const e = await liveEntry(db, id, () => true);
  if (!isShopSide(access) && e.staff_id && e.staff_id !== access.staffId) throw forbidden("This customer is waiting for another barber");
  await db.query("UPDATE queue_entry SET status = 'skipped' WHERE id = $1", [id]);
  await tellNext(db, tenant, now);
  return lineShop(db, tenant, access, now);
}

/** S POST /line/:id/assign. A barber may move an entry that waits for him or for anyone. */
export async function assignInLine(db: Db, tenant: Tenant, access: Access, id: string, staffId: string | null, now = Date.now()): Promise<LineShop> {
  requireFloor(access);
  await lockBook(db);
  const e = await liveEntry(db, id, () => true);
  if (!isShopSide(access) && e.staff_id && e.staff_id !== access.staffId) throw forbidden("This customer is waiting for another barber");
  if (staffId) {
    const v = await loadLine(db, now);
    if (!v.floor.chairs.some((c) => c.staffId === staffId)) throw notFound("Barber not found");
    if (!v.priceFor(e.service_ids, staffId)) throw badRequest("not_offered", "This barber does not do these services");
  }
  await db.query("UPDATE queue_entry SET staff_id = $2 WHERE id = $1", [id, staffId]);
  await tellNext(db, tenant, now);
  return lineShop(db, tenant, access, now);
}

// ------------------------------------------------------------------ wall screen and door tablet

/** S GET /screen. Public, so first names and initials only, and nothing about home visits. */
export async function shopScreen(db: Db, tenant: Tenant, now = Date.now()): Promise<ShopScreen> {
  const v = await loadLine(db, now);
  const s = statusOf(v, tenant.queueOpen, now);
  const iso = (n: number) => new Date(n).toISOString();
  return {
    name: tenant.name,
    slug: tenant.slug,
    timezone: v.floor.branch.timezone,
    now: iso(now),
    line: { open: s.open, ahead: v.live.length, waitMin: s.open ? waitOf(s.spot!.start, now) : null },
    chairs: v.floor.chairs.map((c) => {
      const work = remainingWork(c.visits, now);
      const inside = c.visits.find((x) => x.status === "in_chair");
      const away = inside?.place === "home" || c.elsewhere.some((b) => b.start <= now && now < b.end);
      const working = c.working.some((w) => w.start <= now && now < w.end);
      const sitting = inside && !away ? inside : undefined;
      const queue = [
        ...c.visits
          .filter((x) => x.place === "salon" && ["booked", "checked_in"].includes(x.status))
          .flatMap((x) => {
            const w = work.find((y) => y.id === x.id);
            return w ? [{ start: Math.max(w.start, x.start), name: x.person }] : [];
          }),
        ...v.live.flatMap((e) => {
          const p = v.placed.get(e.id);
          return p?.staffId === c.staffId ? [{ start: p.start, name: e.name }] : [];
        }),
      ]
        .sort((a, b) => a.start - b.start)
        .map((x) => ({ at: iso(x.start), name: shortName(x.name) }));
      return {
        staffId: c.staffId,
        name: c.name,
        state: sitting ? ("busy" as const) : away || !working ? ("off" as const) : ("free" as const),
        with: sitting ? shortName(sitting.person) : null,
        endsAt: sitting ? iso(work.find((w) => w.id === sitting.id)!.end) : null,
        next: queue[0] ?? null,
        then: queue[1] ?? null,
      };
    }),
  };
}

/** S POST /screen/check-in. One answer for "no booking" and "unknown number", so the tablet cannot be used to look people up. */
export async function screenCheckIn(db: Db, tenant: Tenant, phone: string, now = Date.now()) {
  const none = () => new AppError(404, "no_booking", "We found no booking for today with that number. Ask at the desk.");
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length < 8 || digits.length > 15) throw none();
  await lockBook(db);
  const branch = await mainBranch(db);
  const day = DateTime.fromMillis(now, { zone: branch.timezone }).startOf("day");
  // The country code may be left out at the shop's own door, so match on the end of the number.
  const rows = await many<{ id: string; customer_id: string; group_id: string | null; status: string; service_start: Date; person: string; staff_name: string }>(
    db,
    `SELECT a.id, a.customer_id, a.group_id, a.status, a.service_start, coalesce(a.guest_name, c.name) AS person, s.display_name AS staff_name
       FROM appointment a JOIN customer c ON c.id = a.customer_id JOIN staff s ON s.id = a.staff_id LEFT JOIN app_user u ON u.id = c.user_id
      WHERE a.service_start >= $1 AND a.service_start < $2 AND a.place = 'salon' AND a.status IN ('booked', 'checked_in')
        AND right(regexp_replace(coalesce(u.phone, c.phone), '\\D', '', 'g'), length($3)) = $3
      ORDER BY a.status = 'checked_in', a.service_start`,
    [day.toJSDate(), day.plus({ days: 1 }).toJSDate(), digits],
  );
  const first = rows[0];
  if (!first || rows.some((r) => r.customer_id !== first.customer_id)) throw none();
  const arriving = rows.filter((r) => r.status === "booked" && (r.id === first.id || (first.group_id && r.group_id === first.group_id)));
  for (const r of arriving) {
    await db.query("UPDATE appointment SET status = 'checked_in' WHERE id = $1 AND status = 'booked'", [r.id]);
    await notify(db, tenant, await getAppt(db, r.id), "checked_in");
  }
  return { name: shortName(first.person), staffName: first.staff_name, at: first.service_start.toISOString() };
}
