import type { NewSalon, SalonSetup } from "@strop/domain";
import { DateTime, IANAZone } from "luxon";
import type { Access, Tenant } from "../context.js";
import { requireManager, requireOwner } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict, notFound } from "../errors.js";
import { useTenant } from "./account.js";
import { mainBranch } from "./catalog.js";
import { lockUser } from "./sessions.js";

export const MAX_SALONS = 5;

export interface DayHours {
  weekday: number;
  opens: string;
  closes: string;
}

const START = /^([01]\d|2[0-3]):[0-5]\d$/;
const END = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

/** Hours of a week: real times, each part ends after it starts, parts of one day do not overlap. */
export function checkWeek(rows: DayHours[]): DayHours[] {
  const sorted = [...rows].sort((a, b) => a.weekday - b.weekday || a.opens.localeCompare(b.opens));
  sorted.forEach((h, i) => {
    if (!Number.isInteger(h.weekday) || h.weekday < 1 || h.weekday > 7) throw badRequest("invalid_days", "Weekdays go from 1, Monday, to 7, Sunday");
    if (!START.test(h.opens) || !END.test(h.closes)) throw badRequest("invalid_hours", "Write times like 09:30");
    if (h.closes <= h.opens) throw badRequest("invalid_hours", "The end must be after the start");
    const before = sorted[i - 1];
    if (before?.weekday === h.weekday && h.opens < before.closes) throw badRequest("invalid_hours", "Hours on the same day overlap");
  });
  return sorted;
}

// ------------------------------------------------------------------ slug

/** "Halden Barber Co." -> "halden-barber-co" */
export function toSlug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 41)
    .replace(/-+$/, "");
}

export async function checkSlug(db: Db, raw: string) {
  const slug = toSlug(raw);
  if (slug.length < 2) return { slug, free: false, suggestion: null };
  const base = slug.slice(0, 38).replace(/-+$/, "");
  const options = [slug, ...Array.from({ length: 98 }, (_, i) => `${base}-${i + 2}`)];
  const taken = new Set((await many<{ slug: string }>(db, "SELECT slug::text FROM tenant WHERE slug::text = ANY($1)", [options])).map((r) => r.slug));
  if (!taken.has(slug)) return { slug, free: true, suggestion: null };
  return { slug, free: false, suggestion: options.find((s) => !taken.has(s)) ?? null };
}

// ------------------------------------------------------------------ open a salon

const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

/** The caller becomes the owner. In a one-person shop, or when he also cuts, he gets a chair with the opening hours. */
export async function openSalon(db: Db, userId: string, input: NewSalon): Promise<{ slug: string }> {
  if (toSlug(input.slug) !== input.slug || input.slug.length < 2) throw badRequest("invalid_slug", "Use small letters, numbers and dashes only");
  if (!IANAZone.isValidZone(input.timezone)) throw badRequest("invalid_timezone", "Pick a time zone from the list");
  const currency = input.currency.toUpperCase();
  if (!CURRENCIES.has(currency)) throw badRequest("invalid_currency", "Pick a currency from the list");
  const hours = checkWeek(input.hours);
  const names = new Set(input.services.map((s) => s.name.toLowerCase()));
  if (names.size !== input.services.length) throw badRequest("duplicate", "Two services have the same name");

  await lockUser(db, userId);
  const user = await one<{ name: string }>(db, "SELECT name FROM app_user WHERE id = $1 AND deleted_at IS NULL", [userId]);
  if (!user) throw notFound("Account not found");
  const owned = (await one<{ n: number }>(db, "SELECT count(*)::int AS n FROM membership_lookup($1) WHERE role = 'owner'", [userId]))!.n;
  if (owned >= MAX_SALONS) throw conflict("too_many_salons", `One person can open ${MAX_SALONS} salons. Write to us if you need more.`);

  await db.query(
    `INSERT INTO plan (name, limits) VALUES ('Standard', '{"maxFeeBps":5000,"maxFeeMinor":10000,"maxSalonShareBps":5000}') ON CONFLICT (name) DO NOTHING`,
  );
  const tenant = await one<{ id: string }>(
    db,
    `INSERT INTO tenant (kind, name, slug, plan_id, currency, theme)
     VALUES ($1, $2, $3, (SELECT id FROM plan WHERE name = 'Standard'), $4, '{"base":"ledger"}') ON CONFLICT (slug) DO NOTHING RETURNING id`,
    [input.kind, input.name, input.slug, currency],
  );
  if (!tenant) throw conflict("slug_taken", "This name is taken. Pick another one.");
  const t = tenant.id;
  await useTenant(db, t);
  const branch = (await one<{ id: string }>(
    db,
    "INSERT INTO branch (tenant_id, name, timezone, address, phone) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    [t, input.name, input.timezone, input.address, input.phone ?? ""],
  ))!.id;
  await writeHours(db, t, branch, hours);
  const membership = (await one<{ id: string }>(db, "INSERT INTO membership (tenant_id, user_id, role) VALUES ($1, $2, 'owner') RETURNING id", [t, userId]))!.id;
  for (const [i, s] of input.services.entries()) {
    await db.query(
      "INSERT INTO service (tenant_id, name, kind, bookable_alone, duration_min, buffer_min, price_minor, sort) VALUES ($1, $2, $3, $4, $5, 5, $6, $7)",
      [t, s.name, s.kind, s.kind === "main", s.durationMin, s.priceMinor, i],
    );
  }
  if (input.kind === "solo" || input.alsoBarber) {
    // Alone, all of it is his. In a team he starts on the usual share, changed later under Pay.
    const staff = (await one<{ id: string }>(
      db,
      `INSERT INTO staff (tenant_id, membership_id, user_id, branch_id, display_name, commission_bps) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [t, membership, userId, branch, user.name || input.name, input.kind === "solo" ? 10_000 : 6_000],
    ))!.id;
    await writeShifts(db, t, staff, hours);
    await db.query("INSERT INTO staff_service (tenant_id, staff_id, service_id) SELECT $1, $2, id FROM service", [t, staff]);
  }
  return { slug: input.slug };
}

async function writeHours(db: Db, tenantId: string, branchId: string, hours: DayHours[]) {
  await db.query("DELETE FROM opening_hours WHERE branch_id = $1", [branchId]);
  for (const h of hours) {
    await db.query("INSERT INTO opening_hours (tenant_id, branch_id, weekday, opens, closes) VALUES ($1, $2, $3, $4, $5)", [tenantId, branchId, h.weekday, h.opens, h.closes]);
  }
}

export async function writeShifts(db: Db, tenantId: string, staffId: string, hours: DayHours[]) {
  await db.query("DELETE FROM shift WHERE staff_id = $1", [staffId]);
  for (const h of hours) {
    await db.query("INSERT INTO shift (tenant_id, staff_id, weekday, starts, ends) VALUES ($1, $2, $3, $4, $5)", [tenantId, staffId, h.weekday, h.opens, h.closes]);
  }
}

// ------------------------------------------------------------------ setup

/** Whole local days, both ends included. */
export function localDays(from: string, to: string, zone: string): { start: Date; end: Date } {
  const start = DateTime.fromISO(from, { zone }).startOf("day");
  const end = DateTime.fromISO(to, { zone }).startOf("day").plus({ days: 1 });
  if (!start.isValid || !end.isValid || end <= start) throw badRequest("invalid_range", "The last day must be on or after the first day");
  if (end.toMillis() <= Date.now()) throw badRequest("in_the_past", "These days are over");
  if (end.diff(start, "days").days > 366) throw badRequest("range_too_long", "Pick a year or less");
  return { start: start.toJSDate(), end: end.toJSDate() };
}

/** A moment before an exclusive end, as a local date. */
export const lastDay = (end: Date, zone: string) => DateTime.fromJSDate(end, { zone }).minus({ milliseconds: 1 }).toISODate()!;

export async function getSetup(db: Db, tenant: Tenant, access: Access): Promise<SalonSetup> {
  requireManager(access);
  const branch = await mainBranch(db);
  // Read again: this also answers a change made a moment ago in the same transaction.
  const t = (await one<Record<string, any>>(db, "SELECT name, cash_float_minor, tax FROM tenant WHERE id = $1", [tenant.id]))!;
  const phone = (await one<{ phone: string }>(db, "SELECT phone FROM branch WHERE id = $1", [branch.id]))!.phone;
  const hours = await many<DayHours>(db, "SELECT weekday, opens, closes FROM opening_hours WHERE branch_id = $1 ORDER BY weekday, opens", [branch.id]);
  const closed = await many<{ id: string; lower: Date; upper: Date; reason: string }>(
    db,
    "SELECT id, lower(period) AS lower, upper(period) AS upper, reason FROM closure WHERE branch_id = $1 AND upper(period) > now() ORDER BY 2",
    [branch.id],
  );
  const counts = (await one<SalonSetup["counts"]>(
    db,
    `SELECT (SELECT count(*)::int FROM service WHERE active) AS services, (SELECT count(*)::int FROM staff WHERE active) AS barbers,
            (SELECT count(*)::int FROM customer) AS customers`,
  ))!;
  return {
    name: t.name,
    slug: tenant.slug,
    address: branch.address,
    phone,
    timezone: branch.timezone,
    currency: tenant.currency,
    cashFloatMinor: t.cash_float_minor,
    tax: { label: "", bps: 0, number: "", ...t.tax },
    hours,
    closures: closed.map((c) => ({
      id: c.id,
      from: DateTime.fromJSDate(c.lower, { zone: branch.timezone }).toISODate()!,
      to: lastDay(c.upper, branch.timezone),
      reason: c.reason,
    })),
    counts,
  };
}

export interface SetupChange {
  name?: string;
  address?: string;
  phone?: string;
  cashFloatMinor?: number;
  tax?: { label?: string; bps?: number; number?: string };
}

export async function updateSetup(db: Db, tenant: Tenant, access: Access, input: SetupChange) {
  requireOwner(access);
  const branch = await mainBranch(db);
  await db.query("UPDATE tenant SET name = coalesce($2, name), cash_float_minor = coalesce($3, cash_float_minor), tax = tax || $4::jsonb WHERE id = $1", [
    tenant.id,
    input.name ?? null,
    input.cashFloatMinor ?? null,
    JSON.stringify(input.tax ?? {}),
  ]);
  await db.query("UPDATE branch SET address = coalesce($2, address), phone = coalesce($3, phone), name = CASE WHEN name = $4 THEN coalesce($5, name) ELSE name END WHERE id = $1", [
    branch.id,
    input.address ?? null,
    input.phone ?? null,
    tenant.name,
    input.name ?? null,
  ]);
  return getSetup(db, tenant, access);
}

export async function setHours(db: Db, tenant: Tenant, access: Access, hours: DayHours[]) {
  requireManager(access);
  const week = checkWeek(hours);
  await writeHours(db, tenant.id, (await mainBranch(db)).id, week);
  return getSetup(db, tenant, access);
}

export async function addClosure(db: Db, tenant: Tenant, access: Access, input: { from: string; to: string; reason: string }) {
  requireManager(access);
  const branch = await mainBranch(db);
  const { start, end } = localDays(input.from, input.to, branch.timezone);
  await db.query("INSERT INTO closure (tenant_id, branch_id, period, reason) VALUES ($1, $2, tstzrange($3, $4, '[)'), $5)", [tenant.id, branch.id, start, end, input.reason]);
  return getSetup(db, tenant, access);
}

export async function removeClosure(db: Db, tenant: Tenant, access: Access, id: string) {
  requireManager(access);
  const r = await db.query("DELETE FROM closure WHERE id = $1", [id]);
  if (!r.rowCount) throw notFound("That closed time is already gone");
  return getSetup(db, tenant, access);
}
