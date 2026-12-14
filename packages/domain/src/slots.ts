import { DateTime } from "luxon";
import { contains, DAY, intersect, type Interval, MINUTE, normalize, subtract } from "./intervals.js";

/** Weekday follows ISO: 1 = Monday ... 7 = Sunday. Times are local wall clock "HH:mm". */
export interface WeeklyHours {
  weekday: number;
  opens: string;
  closes: string;
}

/** A dated change to a barber's shift. `starts`/`ends` null means a day off. */
export interface ShiftOverride {
  date: string;
  starts: string | null;
  ends: string | null;
}

export interface SlotRules {
  /** Spacing of start times, counted from local midnight. */
  stepMin: number;
  /** Earliest start, counted from now. */
  leadTimeMin: number;
  /** Latest bookable day, counted from now. */
  windowDays: number;
}

export const DEFAULT_SLOT_RULES: SlotRules = { stepMin: 15, leadTimeMin: 30, windowDays: 60 };

export interface DayAvailabilityInput {
  /** Local date "YYYY-MM-DD" in `timezone`. */
  date: string;
  /** IANA zone of the branch (or of the barber's home base). */
  timezone: string;
  /** Hours the place is open: salon opening hours, or a barber's home visit hours. */
  openingHours: readonly WeeklyHours[];
  closures?: readonly Interval[];
  shifts: readonly WeeklyHours[];
  shiftOverrides?: readonly ShiftOverride[];
  timeOff?: readonly Interval[];
  /** Blocked periods of this person, from every account they work in. */
  busy?: readonly Interval[];
  /** Total service minutes. */
  durationMin: number;
  /** Minutes blocked before the service, e.g. travel to a home visit. */
  beforeMin?: number;
  /** Minutes blocked after the service: cleanup buffer or travel back. */
  afterMin?: number;
  rules?: SlotRules;
  now: number;
}

export interface Slot {
  /** Service start, epoch ms. */
  start: number;
  /** Service end, epoch ms. */
  end: number;
  /** Full period the barber is blocked, including buffers. This is what gets stored. */
  blocked: Interval;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$|^24:00$/;

function parseHHMM(value: string): { hour: number; minute: number } {
  if (!HHMM.test(value)) throw new Error(`Invalid time "${value}", expected HH:mm`);
  const [h, m] = value.split(":").map(Number) as [number, number];
  return { hour: h, minute: m };
}

/** Instant of a local wall-clock time on a date. 24:00 means the next midnight. */
export function localInstant(date: string, time: string, zone: string): number {
  const { hour, minute } = parseHHMM(time);
  const day = DateTime.fromISO(date, { zone });
  if (!day.isValid) throw new Error(`Invalid date "${date}" or zone "${zone}"`);
  if (hour === 24) return day.plus({ days: 1 }).startOf("day").toMillis();
  return day.set({ hour, minute, second: 0, millisecond: 0 }).toMillis();
}

export function isoWeekday(date: string, zone: string): number {
  return DateTime.fromISO(date, { zone }).weekday;
}

function hoursToIntervals(date: string, zone: string, hours: readonly WeeklyHours[]): Interval[] {
  const weekday = isoWeekday(date, zone);
  return hours
    .filter((h) => h.weekday === weekday)
    .map((h) => ({ start: localInstant(date, h.opens, zone), end: localInstant(date, h.closes, zone) }));
}

function shiftIntervals(input: DayAvailabilityInput): Interval[] {
  const override = input.shiftOverrides?.find((o) => o.date === input.date);
  if (override) {
    if (!override.starts || !override.ends) return [];
    return [
      {
        start: localInstant(input.date, override.starts, input.timezone),
        end: localInstant(input.date, override.ends, input.timezone),
      },
    ];
  }
  return hoursToIntervals(input.date, input.timezone, input.shifts);
}

/** Free time of one barber on one day, before service length is considered. */
export function freeIntervals(input: DayAvailabilityInput): Interval[] {
  const open = hoursToIntervals(input.date, input.timezone, input.openingHours);
  const working = intersect(open, shiftIntervals(input));
  return subtract(working, [...(input.closures ?? []), ...(input.timeOff ?? []), ...(input.busy ?? [])]);
}

/**
 * Candidate start instants at every `stepMin` of local wall-clock time.
 * Times that do not exist (spring-forward gap) are skipped.
 */
function candidateStarts(date: string, zone: string, stepMin: number): number[] {
  if (!Number.isInteger(stepMin) || stepMin <= 0 || 1440 % stepMin !== 0) {
    throw new Error("stepMin must be a positive divisor of 1440");
  }
  const day = DateTime.fromISO(date, { zone });
  const out: number[] = [];
  for (let m = 0; m < 1440; m += stepMin) {
    const hour = Math.floor(m / 60);
    const minute = m % 60;
    const t = day.set({ hour, minute, second: 0, millisecond: 0 });
    if (t.hour !== hour || t.minute !== minute) continue; // inside a DST gap
    out.push(t.toMillis());
  }
  return [...new Set(out)];
}

/** Bookable start times for one barber on one day. */
export function daySlots(input: DayAvailabilityInput): Slot[] {
  if (!Number.isInteger(input.durationMin) || input.durationMin <= 0) {
    throw new Error("durationMin must be a positive whole number");
  }
  const rules = input.rules ?? DEFAULT_SLOT_RULES;
  const before = (input.beforeMin ?? 0) * MINUTE;
  const after = (input.afterMin ?? 0) * MINUTE;
  const duration = input.durationMin * MINUTE;
  const earliest = input.now + rules.leadTimeMin * MINUTE;
  const latest = input.now + rules.windowDays * DAY;
  const free = normalize(freeIntervals(input));
  if (free.length === 0) return [];

  const slots: Slot[] = [];
  for (const start of candidateStarts(input.date, input.timezone, rules.stepMin)) {
    if (start < earliest || start > latest) continue;
    const blocked = { start: start - before, end: start + duration + after };
    if (free.some((f) => contains(f, blocked))) {
      slots.push({ start, end: start + duration, blocked });
    }
  }
  return slots;
}

export interface StaffSlot extends Slot {
  staffIds: string[];
}

/** Merge per-barber slots for "any barber": one entry per start time, listing who is free. */
export function mergeAnyStaff(perStaff: ReadonlyMap<string, readonly Slot[]>): StaffSlot[] {
  const byStart = new Map<number, StaffSlot>();
  for (const [staffId, slots] of perStaff) {
    for (const s of slots) {
      const existing = byStart.get(s.start);
      if (existing) existing.staffIds.push(staffId);
      else byStart.set(s.start, { ...s, staffIds: [staffId] });
    }
  }
  return [...byStart.values()].sort((a, b) => a.start - b.start);
}

/** Pick the free barber with the fewest booked minutes that day. Ties go to the first listed. */
export function pickStaff(candidates: readonly string[], bookedMinutes: ReadonlyMap<string, number>): string {
  if (candidates.length === 0) throw new Error("No barber is free at this time");
  let best = candidates[0]!;
  for (const id of candidates) {
    if ((bookedMinutes.get(id) ?? 0) < (bookedMinutes.get(best) ?? 0)) best = id;
  }
  return best;
}

/** Local date string for an instant in a zone. */
export function localDate(instant: number, zone: string): string {
  return DateTime.fromMillis(instant, { zone }).toISODate()!;
}
