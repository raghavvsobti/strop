import {
  type HomeTerms,
  type Interval,
  type Rate,
  type ServiceBase,
  type ShiftOverride,
  type WeeklyHours,
  resolvePolicy,
  type Policy,
} from "@strop/domain";
import { type Db, many, one } from "../db.js";
import { notFound } from "../errors.js";

export interface Branch {
  id: string;
  name: string;
  timezone: string;
  address: string;
  phone: string;
}

export interface StaffRow {
  id: string;
  user_id: string;
  display_name: string;
  bio: string;
  commission_bps: number;
  sort: number;
}

export interface HomeProfile extends HomeTerms {
  staffId: string;
  enabled: boolean;
  baseLat: number;
  baseLng: number;
  radiusKm: number;
  autoAccept: boolean;
  acceptWithinMin: number;
  homeHours: WeeklyHours[];
}

const range = (r: { lower: Date; upper: Date }): Interval => ({ start: r.lower.getTime(), end: r.upper.getTime() });

export async function mainBranch(db: Db): Promise<Branch> {
  const b = await one<Branch>(db, "SELECT id, name, timezone, address, phone FROM branch ORDER BY name LIMIT 1");
  if (!b) throw notFound("This salon has no location yet");
  return b;
}

export async function loadServices(db: Db): Promise<ServiceBase[]> {
  const rows = await many<{
    id: string;
    name: string;
    kind: "main" | "addon";
    price_minor: number;
    duration_min: number;
    buffer_min: number;
    bookable_alone: boolean;
  }>(db, "SELECT * FROM service WHERE active ORDER BY sort, name");
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    priceMinor: r.price_minor,
    durationMin: r.duration_min,
    bufferMin: r.buffer_min,
    bookableAlone: r.bookable_alone,
  }));
}

export async function loadRates(db: Db): Promise<Rate[]> {
  const rows = await many<{ staff_id: string | null; service_id: string; place: "salon" | "home" | null; price_minor: number; duration_min: number | null }>(
    db,
    "SELECT staff_id, service_id, place, price_minor, duration_min FROM rate",
  );
  return rows.map((r) => ({
    staffId: r.staff_id,
    serviceId: r.service_id,
    place: r.place,
    priceMinor: r.price_minor,
    durationMin: r.duration_min,
  }));
}

export async function loadStaff(db: Db, branchId: string): Promise<StaffRow[]> {
  return many<StaffRow>(
    db,
    "SELECT id, user_id, display_name, bio, commission_bps, sort FROM staff WHERE active AND branch_id = $1 ORDER BY sort, display_name",
    [branchId],
  );
}

export async function offeredByStaff(db: Db): Promise<Map<string, Set<string>>> {
  const rows = await many<{ staff_id: string; service_id: string }>(db, "SELECT staff_id, service_id FROM staff_service");
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!out.has(r.staff_id)) out.set(r.staff_id, new Set());
    out.get(r.staff_id)!.add(r.service_id);
  }
  return out;
}

export async function openingHours(db: Db, branchId: string): Promise<WeeklyHours[]> {
  return many<WeeklyHours>(db, "SELECT weekday, opens, closes FROM opening_hours WHERE branch_id = $1", [branchId]);
}

export async function closures(db: Db, branchId: string, from: Date, to: Date): Promise<Interval[]> {
  const rows = await many<{ lower: Date; upper: Date }>(
    db,
    "SELECT lower(period) AS lower, upper(period) AS upper FROM closure WHERE branch_id = $1 AND period && tstzrange($2, $3)",
    [branchId, from, to],
  );
  return rows.map(range);
}

export interface StaffSchedule {
  shifts: WeeklyHours[];
  overrides: ShiftOverride[];
  timeOff: Interval[];
}

export async function staffSchedule(db: Db, staffId: string, from: Date, to: Date): Promise<StaffSchedule> {
  // One connection runs one query at a time, so these run in sequence.
  const shifts = await many<WeeklyHours>(db, "SELECT weekday, starts AS opens, ends AS closes FROM shift WHERE staff_id = $1", [staffId]);
  const overrides = await many<ShiftOverride>(db, "SELECT date, starts, ends FROM shift_override WHERE staff_id = $1", [staffId]);
  const off = await many<{ lower: Date; upper: Date }>(
    db,
    "SELECT lower(period) AS lower, upper(period) AS upper FROM time_off WHERE staff_id = $1 AND status = 'approved' AND period && tstzrange($2, $3)",
    [staffId, from, to],
  );
  return { shifts, overrides, timeOff: off.map(range) };
}

/** Busy time of a person across every account, via a function that returns periods only. */
export async function personBusy(db: Db, userId: string, from: Date, to: Date): Promise<Interval[]> {
  const rows = await many<{ starts: Date; ends: Date }>(db, "SELECT starts, ends FROM person_busy($1, $2, $3)", [userId, from, to]);
  return rows.map((r) => ({ start: r.starts.getTime(), end: r.ends.getTime() }));
}

export async function homeProfiles(db: Db): Promise<Map<string, HomeProfile>> {
  const rows = await many<Record<string, unknown>>(db, "SELECT * FROM home_profile WHERE enabled");
  return new Map(
    rows.map((r) => [
      r.staff_id as string,
      {
        staffId: r.staff_id as string,
        enabled: r.enabled as boolean,
        baseLat: r.base_lat as number,
        baseLng: r.base_lng as number,
        radiusKm: Number(r.radius_km),
        calloutFeeMinor: r.callout_fee_minor as number,
        minOrderMinor: r.min_order_minor as number,
        travelBufferMin: r.travel_buffer_min as number,
        autoAccept: r.auto_accept as boolean,
        acceptWithinMin: r.accept_within_min as number,
        homeHours: r.home_hours as WeeklyHours[],
      },
    ]),
  );
}

/** Great-circle distance in kilometres. */
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export async function policyLayers(db: Db): Promise<{ salon: Record<string, unknown>; staff: Map<string, Record<string, unknown>> }> {
  const rows = await many<{ staff_id: string | null; key: string; value: unknown }>(db, "SELECT staff_id, key, value FROM policy");
  const salon: Record<string, unknown> = {};
  const staff = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    if (r.staff_id === null) salon[r.key] = r.value;
    else {
      if (!staff.has(r.staff_id)) staff.set(r.staff_id, {});
      staff.get(r.staff_id)![r.key] = r.value;
    }
  }
  return { salon, staff };
}

export async function effectivePolicy(db: Db, staffId?: string): Promise<Policy> {
  const layers = await policyLayers(db);
  return resolvePolicy(layers.salon, staffId ? layers.staff.get(staffId) : {});
}
