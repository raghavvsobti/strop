import {
  daySlots,
  type DayAvailabilityInput,
  type Interval,
  DAY,
  type Place,
  quote,
  type Quote,
  QuoteError,
  type Slot,
  type SlotRules,
} from "@strop/domain";
import { DateTime } from "luxon";
import type { Db } from "../db.js";
import { badRequest } from "../errors.js";
import {
  closures,
  distanceKm,
  homeProfiles,
  loadRates,
  loadServices,
  loadStaff,
  mainBranch,
  offeredByStaff,
  openingHours,
  personBusy,
  staffSchedule,
  type Branch,
  type HomeProfile,
  type StaffRow,
} from "./catalog.js";

export interface AvailabilityQuery {
  date: string;
  serviceIds: string[];
  /** A staff id, or "any". */
  staff: string;
  place: Place;
  lat?: number;
  lng?: number;
}

export interface StaffOption {
  staff: StaffRow;
  quote: Quote;
  slots: Slot[];
  /** Start times inside working hours that are already taken. */
  taken: number[];
  home?: HomeProfile;
}

export interface Availability {
  branch: Branch;
  options: StaffOption[];
  /** Barbers ruled out, with the reason, so the app explains why. */
  excluded: { staffId: string; reason: string }[];
}

/**
 * Open start times per barber for one local day. Reads only this tenant's rows,
 * except busy periods, which come from every account the barber works in.
 */
export async function availability(
  db: Db,
  q: AvailabilityQuery,
  rules: SlotRules,
  now = Date.now(),
  opts: { ignoreLeadTime?: boolean; ignoreBusy?: Interval } = {},
): Promise<Availability> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date)) throw badRequest("invalid_date", "Date must be YYYY-MM-DD");
  const branch = await mainBranch(db);
  const day = DateTime.fromISO(q.date, { zone: branch.timezone });
  if (!day.isValid) throw badRequest("invalid_date", "Date is not valid");
  // A day plus margin either side, enough for travel buffers that cross midnight.
  const from = new Date(day.toMillis() - DAY);
  const to = new Date(day.toMillis() + 2 * DAY);

  const services = await loadServices(db);
  const rates = await loadRates(db);
  const staffList = await loadStaff(db, branch.id);
  const offered = await offeredByStaff(db);
  const hours = await openingHours(db, branch.id);
  const closed = await closures(db, branch.id, from, to);
  const homes = q.place === "home" ? await homeProfiles(db) : new Map<string, HomeProfile>();

  if (q.place === "home" && (q.lat === undefined || q.lng === undefined)) {
    throw badRequest("address_required", "Add the address for the home visit");
  }
  const candidates = q.staff === "any" ? staffList : staffList.filter((s) => s.id === q.staff);
  if (q.staff !== "any" && candidates.length === 0) throw badRequest("unknown_staff", "That barber is not available here");

  const options: StaffOption[] = [];
  const excluded: { staffId: string; reason: string }[] = [];
  for (const s of candidates) {
    let home: HomeProfile | undefined;
    if (q.place === "home") {
      home = homes.get(s.id);
      if (!home) {
        excluded.push({ staffId: s.id, reason: "no_home_visits" });
        continue;
      }
      if (distanceKm(home.baseLat, home.baseLng, q.lat!, q.lng!) > home.radiusKm) {
        excluded.push({ staffId: s.id, reason: "outside_area" });
        continue;
      }
    }
    let price: Quote;
    try {
      price = quote({
        services,
        serviceIds: q.serviceIds,
        rates,
        staffId: s.id,
        offeredServiceIds: offered.get(s.id) ?? new Set(),
        place: q.place,
        home,
      });
    } catch (e) {
      if (e instanceof QuoteError) {
        if (q.staff !== "any" || e.code === "no_services" || e.code === "addon_alone" || e.code === "unknown_service") {
          throw badRequest(e.code, e.message);
        }
        excluded.push({ staffId: s.id, reason: e.code });
        continue;
      }
      throw e;
    }
    const sched = await staffSchedule(db, s.id, from, to);
    const allBusy = await personBusy(db, s.user_id, from, to);
    const skip = opts.ignoreBusy;
    const busy = skip ? allBusy.filter((b) => !(b.start === skip.start && b.end === skip.end)) : allBusy;
    const slotInput: DayAvailabilityInput = {
      date: q.date,
      timezone: branch.timezone,
      openingHours: q.place === "home" ? home!.homeHours : hours,
      closures: q.place === "home" ? [] : closed,
      shifts: sched.shifts,
      shiftOverrides: sched.overrides,
      timeOff: sched.timeOff,
      busy,
      durationMin: price.durationMin,
      beforeMin: price.beforeMin,
      afterMin: price.afterMin,
      rules: opts.ignoreLeadTime ? { ...rules, leadTimeMin: 0, stepMin: 5 } : rules,
      now,
    };
    const slots = daySlots(slotInput);
    const open = new Set(slots.map((x) => x.start));
    const taken = daySlots({ ...slotInput, busy: [] }).map((x) => x.start).filter((t) => !open.has(t));
    options.push({ staff: s, quote: price, slots, taken, home });
  }
  return { branch, options, excluded };
}

/** Booked minutes per barber on a day, for fair "any barber" assignment. */
export async function bookedMinutes(db: Db, date: string, zone: string): Promise<Map<string, number>> {
  const day = DateTime.fromISO(date, { zone });
  const r = await db.query(
    `SELECT staff_id, sum(extract(epoch FROM (service_end - service_start)) / 60)::int AS minutes
       FROM appointment
      WHERE status IN ('held','requested','booked','checked_in','in_chair','completed')
        AND service_start >= $1 AND service_start < $2
      GROUP BY staff_id`,
    [day.toJSDate(), day.plus({ days: 1 }).toJSDate()],
  );
  return new Map(r.rows.map((x) => [x.staff_id as string, x.minutes as number]));
}

/**
 * Open salon start times of one barber over several days, loading the schedule once.
 * Null when he cannot do these services.
 */
export async function openStarts(
  db: Db,
  staffId: string,
  serviceIds: string[],
  dates: string[],
  rules: SlotRules,
  now = Date.now(),
): Promise<{ staff: StaffRow; quote: Quote; slots: Slot[]; branch: Branch } | null> {
  const branch = await mainBranch(db);
  const staff = (await loadStaff(db, branch.id)).find((s) => s.id === staffId);
  if (!staff || dates.length === 0) return null;
  let price: Quote;
  try {
    price = quote({
      services: await loadServices(db),
      serviceIds,
      rates: await loadRates(db),
      staffId,
      offeredServiceIds: (await offeredByStaff(db)).get(staffId) ?? new Set(),
      place: "salon",
    });
  } catch (e) {
    if (e instanceof QuoteError) return null;
    throw e;
  }
  const sorted = [...dates].sort();
  const from = new Date(DateTime.fromISO(sorted[0]!, { zone: branch.timezone }).toMillis() - DAY);
  const to = new Date(DateTime.fromISO(sorted.at(-1)!, { zone: branch.timezone }).toMillis() + 2 * DAY);
  const sched = await staffSchedule(db, staffId, from, to);
  const input = {
    timezone: branch.timezone,
    openingHours: await openingHours(db, branch.id),
    closures: await closures(db, branch.id, from, to),
    shifts: sched.shifts,
    shiftOverrides: sched.overrides,
    timeOff: sched.timeOff,
    busy: await personBusy(db, staff.user_id, from, to),
    durationMin: price.durationMin,
    beforeMin: price.beforeMin,
    afterMin: price.afterMin,
    rules,
    now,
  };
  return { staff, quote: price, branch, slots: sorted.flatMap((date) => daySlots({ ...input, date })) };
}
