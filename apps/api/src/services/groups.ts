import { randomUUID } from "node:crypto";
import { type GroupOptions, localDate, MINUTE, overlaps, type Slot } from "@strop/domain";
import { config } from "../config.js";
import type { Access, Tenant } from "../context.js";
import { requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict, notFound } from "../errors.js";
import { availability, bookedMinutes, type StaffOption } from "./availability.js";
import { appointmentDto, checkNoShows, confirm, customerFor, insertHold, lockBook } from "./booking.js";
import { effectivePolicy, mainBranch } from "./catalog.js";
import { passOnExpired } from "./waitlist.js";

export interface GroupPerson {
  serviceIds: string[];
  staff: string;
}

// ------------------------------------------------------------------ pure

export interface SeatChoice {
  staffId: string;
  slots: readonly Slot[];
}
export interface Seat {
  staffId: string;
  slot: Slot;
}
/** Back to back means the next person sits down within this time. */
export const BACK_TO_BACK_GAP_MIN = 30;

/**
 * Seats for everyone starting at `start`, or null. `people[i]` lists the barbers person i may have, best first.
 * Together: one start, a different chair each. Back to back: in the order given, each one right after the last.
 */
export function seatGroup(people: readonly (readonly SeatChoice[])[], start: number, together: boolean): Seat[] | null {
  const seat = (i: number, taken: Seat[]): Seat[] | null => {
    if (i === people.length) return taken;
    const prev = taken.at(-1);
    const options: Seat[] = [];
    for (const c of people[i]!) {
      const free = (s: Slot) => !taken.some((t) => t.staffId === c.staffId && overlaps(t.slot.blocked, s.blocked));
      const slot =
        together || !prev
          ? c.slots.find((s) => s.start === start && free(s))
          : c.slots.find((s) => s.start >= prev.slot.end && s.start <= prev.slot.end + BACK_TO_BACK_GAP_MIN * MINUTE && free(s));
      if (slot) options.push({ staffId: c.staffId, slot });
    }
    // Shortest wait first; on a tie the earlier-listed barber.
    if (!together && prev) options.sort((a, b) => a.slot.start - b.slot.start);
    for (const o of options) {
      const done = seat(i + 1, [...taken, o]);
      if (done) return done;
    }
    return null;
  };
  return seat(0, []);
}

// ------------------------------------------------------------------ service

interface Plan {
  start: number;
  seats: (Seat & { option: StaffOption })[];
}

async function plan(db: Db, tenant: Tenant, date: string, people: GroupPerson[], together: boolean, only: number | null, now: number): Promise<Plan[]> {
  if (people.length < 2 || people.length > 4) throw badRequest("group_size", "A group is two to four people");
  const branch = await mainBranch(db);
  const options: StaffOption[][] = [];
  for (const p of people) options.push((await availability(db, { date, serviceIds: p.serviceIds, staff: p.staff, place: "salon" }, tenant.slotRules, now)).options);
  const load = await bookedMinutes(db, date, branch.timezone);
  const choices = options.map((list) =>
    [...list].sort((a, b) => (load.get(a.staff.id) ?? 0) - (load.get(b.staff.id) ?? 0)).map((o) => ({ staffId: o.staff.id, slots: o.slots })),
  );
  const starts = only !== null ? [only] : [...new Set(options[0]!.flatMap((o) => o.slots.map((s) => s.start)))].sort((a, b) => a - b);
  return starts.flatMap((start) => {
    const seats = seatGroup(choices, start, together);
    return seats ? [{ start, seats: seats.map((s, i) => ({ ...s, option: options[i]!.find((o) => o.staff.id === s.staffId)! })) }] : [];
  });
}

/** S GET /availability/group */
export async function groupAvailability(db: Db, tenant: Tenant, q: { date: string; together: boolean; people: GroupPerson[] }, now = Date.now()): Promise<GroupOptions> {
  const plans = await plan(db, tenant, q.date, q.people, q.together, null, now);
  return {
    options: plans.map((p) => ({
      start: new Date(p.start).toISOString(),
      seats: p.seats.map((s) => ({
        staffId: s.staffId, staffName: s.option.staff.display_name, start: new Date(s.slot.start).toISOString(), end: new Date(s.slot.end).toISOString(),
        priceMinor: s.option.quote.totalMinor,
      })),
      totalMinor: p.seats.reduce((n, s) => n + s.option.quote.totalMinor, 0),
    })),
  };
}

export interface GroupInput {
  start: string;
  together: boolean;
  people: (GroupPerson & { name: string })[];
  idempotencyKey: string;
}

async function groupDto(db: Db, access: Access, groupId: string) {
  const rows = await many<{ id: string }>(db, "SELECT id FROM appointment WHERE group_id = $1 AND created_by = $2 ORDER BY idempotency_key", [groupId, access.userId]);
  if (rows.length === 0) throw notFound("Booking not found");
  const appointments = [];
  for (const r of rows) appointments.push(await appointmentDto(db, r.id, access));
  return { groupId, appointments };
}

/** S POST /appointments/group: every chair is held, or none. It all happens in one transaction. */
export async function holdGroup(db: Db, tenant: Tenant, access: Access, input: GroupInput, now = Date.now()) {
  const userId = requireUser(access);
  await lockBook(db);
  const prior = await one<{ group_id: string }>(db, "SELECT group_id FROM appointment WHERE created_by = $1 AND idempotency_key = $2 AND group_id IS NOT NULL", [
    userId,
    `${input.idempotencyKey}#0`,
  ]);
  if (prior) return groupDto(db, access, prior.group_id);
  await passOnExpired(db, tenant, now);
  const start = Date.parse(input.start);
  const branch = await mainBranch(db);
  const customer = await customerFor(db, tenant, userId, input.people[0]?.name);
  checkNoShows(customer, await effectivePolicy(db));
  const [found] = await plan(db, tenant, localDate(start, branch.timezone), input.people, input.together, start, now);
  if (!found) throw conflict("slot_unavailable", "Those chairs are no longer free together. Pick another time.");
  const groupId = randomUUID();
  for (const [i, s] of found.seats.entries()) {
    await insertHold(db, tenant, {
      branchId: branch.id, customerId: customer.id, userId, option: s.option, slot: s.slot, place: "salon", source: "app",
      idempotencyKey: `${input.idempotencyKey}#${i}`, expiresAt: new Date(Date.now() + config.holdMinutes * MINUTE),
      guestName: i === 0 ? null : input.people[i]!.name.trim(), groupId,
    });
  }
  return groupDto(db, access, groupId);
}

/** S POST /groups/:id/confirm: all of them, or none. */
export async function confirmGroup(db: Db, tenant: Tenant, access: Access, groupId: string) {
  const userId = requireUser(access);
  await lockBook(db);
  const rows = await many<{ id: string; status: string }>(db, "SELECT id, status FROM appointment WHERE group_id = $1 AND created_by = $2 ORDER BY idempotency_key", [groupId, userId]);
  if (rows.length === 0) throw notFound("Booking not found");
  // An error in any of them rolls the whole transaction back.
  for (const r of rows) {
    if (r.status === "expired") throw conflict("hold_expired", "The chairs were held for 5 minutes and have been released. Pick the time again.");
    await confirm(db, tenant, access, r.id);
  }
  return { appointments: (await groupDto(db, access, groupId)).appointments };
}
