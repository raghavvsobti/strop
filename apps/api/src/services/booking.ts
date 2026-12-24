import {
  type ChairAction,
  feeAmount,
  freeIntervals,
  localDate,
  MINUTE,
  nextStatus,
  pickStaff,
  type Place,
  quote,
  TransitionError,
  type AppointmentStatus,
  type Policy,
  contains,
} from "@strop/domain";
import { config } from "../config.js";
import type { Access, Tenant } from "../context.js";
import { isManager, isShopSide, requireStaffFor, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { AppError, badRequest, conflict, forbidden, fromPg, notFound } from "../errors.js";
import { availability, bookedMinutes, type StaffOption } from "./availability.js";
import { recordVisitPayment } from "./checkout.js";
import { offerFreed, passOnExpired, settleOffer } from "./waitlist.js";
import {
  closures,
  effectivePolicy,
  homeProfiles,
  loadRates,
  loadServices,
  mainBranch,
  offeredByStaff,
  openingHours,
  staffSchedule,
} from "./catalog.js";

export interface AddressInput {
  line1: string;
  city?: string;
  lat: number;
  lng: number;
  notes?: string;
}

export interface HoldInput {
  serviceIds: string[];
  staff: string;
  start: string;
  place: Place;
  address?: AddressInput;
  idempotencyKey: string;
  source: "app" | "website";
}

export interface ApptRow {
  id: string;
  status: AppointmentStatus;
  place: Place;
  service_start: Date;
  service_end: Date;
  staff_id: string;
  staff_user_id: string;
  customer_id: string;
  services_minor: number;
  callout_fee_minor: number;
  total_minor: number;
  fee_minor: number;
  currency: string;
  hold_expires_at: Date | null;
  respond_by: Date | null;
  policy_snapshot: Policy;
  address_id: string | null;
  created_by: string | null;
  group_id: string | null;
}

/**
 * One booking change at a time per salon, until the transaction ends. Take it before any row lock.
 * It keeps freed slots, offers, the line and group bookings in step. The database constraint
 * still guards a barber who works in several salons.
 */
export async function lockBook(db: Db): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('book:' || app_tenant()::text, 0))");
}

/** Find or create this user's customer record in the current tenant. */
export async function customerFor(db: Db, tenant: Tenant, userId: string, name?: string): Promise<{ id: string; no_show_count: number }> {
  const existing = await one<{ id: string; no_show_count: number }>(db, "SELECT id, no_show_count FROM customer WHERE user_id = $1", [userId]);
  if (existing) return existing;
  const u = await one<{ name: string; phone: string | null; verified: boolean }>(
    db,
    "SELECT name, phone, phone_verified_at IS NOT NULL AS verified FROM app_user WHERE id = $1",
    [userId],
  );
  // The shop may know him already, from an import or a walk-in. His verified number makes that card his.
  if (u?.phone && u.verified) {
    const claimed = await one<{ id: string; no_show_count: number }>(
      db,
      `UPDATE customer SET user_id = $1, name = CASE WHEN $3 <> '' THEN $3 ELSE name END
        WHERE id = (SELECT id FROM customer WHERE user_id IS NULL AND phone = $2 ORDER BY created_at, id LIMIT 1 FOR UPDATE) RETURNING id, no_show_count`,
      [userId, u.phone, u.name],
    );
    if (claimed) return claimed;
  }
  return (await one<{ id: string; no_show_count: number }>(
    db,
    `INSERT INTO customer (tenant_id, user_id, name, phone) VALUES ($1, $2, $3, $4) RETURNING id, no_show_count`,
    [tenant.id, userId, name || u?.name || "Guest", u?.phone ?? null],
  ))!;
}

export async function getAppt(db: Db, id: string): Promise<ApptRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound("Booking not found");
  const row = await one<ApptRow>(db, "SELECT * FROM appointment WHERE id = $1 FOR UPDATE", [id]);
  if (!row) throw notFound("Booking not found");
  return row;
}

/** Online booking pauses after too many missed visits. */
export function checkNoShows(customer: { no_show_count: number }, policy: Policy): void {
  if (customer.no_show_count >= policy["safety.noShowLimit"] && policy["safety.noShowLimit"] > 0) {
    throw forbidden("Online booking is paused for this account. Call the salon to book.");
  }
}

export interface HoldRow {
  branchId: string;
  customerId: string;
  userId: string;
  option: Pick<StaffOption, "staff" | "quote">;
  slot: { start: number; end: number; blocked: { start: number; end: number } };
  place: Place;
  addressId?: string | null;
  source: "app" | "website";
  idempotencyKey: string;
  expiresAt: Date;
  guestName?: string | null;
  groupId?: string | null;
}

/** Write one held booking with its services. Throws 409 slot_taken when the time is gone. */
export async function insertHold(db: Db, tenant: Tenant, h: HoldRow): Promise<string> {
  // Release this barber's stale holds and unanswered requests first, in every account,
  // so an expired hold never blocks the time while waiting for the cleanup job.
  await db.query("SELECT expire_stale($1)", [h.option.staff.user_id]);
  await db.query("SAVEPOINT hold");
  let id: string;
  try {
    id = (await one<{ id: string }>(
      db,
      `INSERT INTO appointment (tenant_id, branch_id, staff_id, staff_user_id, customer_id, period, service_start, service_end,
         status, source, place, address_id, services_minor, callout_fee_minor, total_minor, currency, hold_expires_at,
         idempotency_key, created_by, guest_name, group_id)
       VALUES ($1, $2, $3, $4, $5, tstzrange($6, $7, '[)'), $8, $9, 'held', $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
       RETURNING id`,
      [
        tenant.id, h.branchId, h.option.staff.id, h.option.staff.user_id, h.customerId,
        new Date(h.slot.blocked.start), new Date(h.slot.blocked.end), new Date(h.slot.start), new Date(h.slot.end),
        h.source, h.place, h.addressId ?? null,
        h.option.quote.servicesMinor, h.option.quote.calloutFeeMinor, h.option.quote.totalMinor, tenant.currency,
        h.expiresAt, h.idempotencyKey, h.userId, h.guestName ?? null, h.groupId ?? null,
      ],
    ))!.id;
  } catch (e) {
    await db.query("ROLLBACK TO SAVEPOINT hold");
    throw fromPg(e) ?? e;
  }
  await insertItems(db, tenant, id, h.option.quote.items);
  return id;
}

async function insertItems(db: Db, tenant: Tenant, id: string, items: StaffOption["quote"]["items"]) {
  for (const item of items) {
    await db.query(
      "INSERT INTO appointment_item (tenant_id, appointment_id, service_id, name, price_minor, duration_min) VALUES ($1,$2,$3,$4,$5,$6)",
      [tenant.id, id, item.serviceId, item.name, item.priceMinor, item.durationMin],
    );
  }
}

/** Reserve a time for 5 minutes while the customer confirms. */
export async function createHold(db: Db, tenant: Tenant, access: Access, input: HoldInput, now = Date.now()) {
  const userId = requireUser(access);
  if (!input.idempotencyKey || input.idempotencyKey.length > 100) throw badRequest("idempotency_key", "Idempotency key required");
  await lockBook(db);
  const prior = await one<{ id: string }>(db, "SELECT id FROM appointment WHERE created_by = $1 AND idempotency_key = $2", [
    userId,
    input.idempotencyKey,
  ]);
  if (prior) return appointmentDto(db, prior.id, access);

  await passOnExpired(db, tenant, now);
  const start = Date.parse(input.start);
  if (Number.isNaN(start)) throw badRequest("invalid_start", "Start time is not valid");
  const branch = await mainBranch(db);
  const date = localDate(start, branch.timezone);
  const customer = await customerFor(db, tenant, userId);
  const policy = await effectivePolicy(db);

  checkNoShows(customer, policy);
  if (input.place === "home") {
    if (policy["safety.verifiedPhoneHome"]) {
      const user = await one<{ phone_verified_at: Date | null }>(db, "SELECT phone_verified_at FROM app_user WHERE id = $1", [userId]);
      if (!user?.phone_verified_at) throw forbidden("Verify your phone number to book a home visit");
    }
    if (policy["safety.newCustomersHome"] === "blocked") {
      const visits = await one<{ n: number }>(
        db,
        "SELECT count(*)::int AS n FROM appointment WHERE customer_id = $1 AND status = 'completed' AND place = 'salon'",
        [customer.id],
      );
      if ((visits?.n ?? 0) === 0) throw forbidden("Home visits open after your first visit at the salon");
    }
    if (!input.address) throw badRequest("address_required", "Add the address for the home visit");
  }

  const avail = await availability(
    db,
    { date, serviceIds: input.serviceIds, staff: input.staff, place: input.place, lat: input.address?.lat, lng: input.address?.lng },
    tenant.slotRules,
    now,
  );
  const free = avail.options.filter((o) => o.slots.some((s) => s.start === start));
  if (free.length === 0) throw conflict("slot_unavailable", "That time is no longer open. Pick another time.");
  const chosenId =
    free.length === 1 ? free[0]!.staff.id : pickStaff(free.map((o) => o.staff.id), await bookedMinutes(db, date, branch.timezone));
  const option = free.find((o) => o.staff.id === chosenId)!;
  const slot = option.slots.find((s) => s.start === start)!;

  let addressId: string | null = null;
  if (input.place === "home" && input.address) {
    const a = input.address;
    addressId = (await one<{ id: string }>(
      db,
      `INSERT INTO customer_address (tenant_id, customer_id, line1, city, lat, lng, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [tenant.id, customer.id, a.line1, a.city ?? "", a.lat, a.lng, a.notes ?? ""],
    ))!.id;
  }

  const id = await insertHold(db, tenant, {
    branchId: branch.id,
    customerId: customer.id,
    userId,
    option,
    slot,
    place: input.place,
    addressId,
    source: input.source,
    idempotencyKey: input.idempotencyKey,
    expiresAt: new Date(Date.now() + config.holdMinutes * MINUTE),
  });
  return appointmentDto(db, id, access);
}

/** Customer confirms a hold. Salon visits are booked; home visits wait for the barber unless he auto-accepts. */
export async function confirm(db: Db, tenant: Tenant, access: Access, id: string) {
  const userId = requireUser(access);
  await lockBook(db);
  const a = await getAppt(db, id);
  if (a.created_by !== userId) throw notFound("Booking not found");
  if (a.status !== "held") throw conflict("not_held", "This booking is already confirmed or closed");
  if (a.hold_expires_at && a.hold_expires_at.getTime() < Date.now()) {
    await db.query("UPDATE appointment SET status = 'expired' WHERE id = $1", [id]);
    throw conflict("hold_expired", "The time was held for 5 minutes and has been released. Pick it again.");
  }
  const policy = await effectivePolicy(db, a.staff_id);
  let status: AppointmentStatus = nextStatus(a.status, "confirm");
  let respondBy: Date | null = null;
  if (a.place === "home") {
    const home = (await homeProfiles(db)).get(a.staff_id);
    if (!home?.autoAccept) {
      status = "requested";
      respondBy = new Date(Date.now() + (home?.acceptWithinMin ?? 30) * MINUTE);
    }
  }
  await db.query(
    `UPDATE appointment SET status = $2, respond_by = $3, hold_expires_at = NULL, policy_snapshot = $4 WHERE id = $1`,
    [id, status, respondBy, JSON.stringify(policy)],
  );
  await settleOffer(db, id, "taken");
  await notify(db, tenant, a, status === "requested" ? "home_request" : "booking_confirmed");
  return appointmentDto(db, id, access);
}

export async function notify(db: Db, tenant: Tenant, a: ApptRow, template: string) {
  const customerUser = await one<{ user_id: string | null }>(db, "SELECT user_id FROM customer WHERE id = $1", [a.customer_id]);
  const targets: [string | null, string][] = [
    [a.staff_user_id, "push"],
    [customerUser?.user_id ?? null, "push"],
  ];
  for (const [user, channel] of targets) {
    if (!user) continue;
    await db.query(
      "INSERT INTO notification (tenant_id, user_id, channel, template, payload) VALUES ($1, $2, $3, $4, $5)",
      [tenant.id, user, channel, template, JSON.stringify({ appointmentId: a.id })],
    );
  }
}

/** The time a booking blocks, buffers and travel included. */
export async function blockedPeriod(db: Db, id: string): Promise<{ start: number; end: number }> {
  const b = (await one<{ lower: Date; upper: Date }>(db, "SELECT lower(period) AS lower, upper(period) AS upper FROM appointment WHERE id = $1", [id]))!;
  return { start: b.lower.getTime(), end: b.upper.getTime() };
}

/** Cancel. Customers inside the cut-off are charged the late cancellation fee set by policy. */
export async function cancel(db: Db, tenant: Tenant, access: Access, id: string) {
  const userId = requireUser(access);
  await lockBook(db);
  const a = await getAppt(db, id);
  const byCustomer = a.created_by === userId && !isShopSide(access) && access.staffId !== a.staff_id;
  if (!byCustomer) {
    // Another customer must not learn that this booking exists.
    if (!isShopSide(access) && !access.staffId) throw notFound("Booking not found");
    requireStaffFor(access, a.staff_id);
  }
  const to = nextStatusOr409(a.status, "cancel");
  // Once he has arrived, only the shop or his barber can close the visit.
  if (byCustomer && a.status === "checked_in") throw conflict("invalid_status", "You are checked in. Tell the front desk if you have to go.");
  const freed = { staffId: a.staff_id, ...(await blockedPeriod(db, id)) };
  if (a.status === "held") {
    // Nothing was booked yet, so there is nothing to cancel and nobody to tell.
    await db.query("UPDATE appointment SET status = 'expired' WHERE id = $1", [id]);
    if (await settleOffer(db, id, "passed")) await offerFreed(db, tenant, freed);
    return appointmentDto(db, id, access);
  }
  let fee = 0;
  let late = false;
  if (byCustomer && a.status === "booked") {
    const p = a.policy_snapshot;
    const cutoffH = a.place === "home" ? p["safety.homeCancelCutoffHours"] : p["safety.salonCancelCutoffHours"];
    if (cutoffH !== undefined && a.service_start.getTime() - Date.now() < cutoffH * 3_600_000) {
      late = true;
      fee = feeAmount(p["safety.lateCancelFee"] ?? { kind: "none" }, a.total_minor);
    }
  }
  await db.query("UPDATE appointment SET status = $2, fee_minor = $3, late_cancel = $4 WHERE id = $1", [id, to, fee, late]);
  await notify(db, tenant, a, "booking_cancelled");
  await offerFreed(db, tenant, freed, { skipCustomerId: a.customer_id });
  return appointmentDto(db, id, access);
}

export function nextStatusOr409(from: AppointmentStatus, action: ChairAction): AppointmentStatus {
  try {
    return nextStatus(from, action);
  } catch (e) {
    if (e instanceof TransitionError) throw conflict("invalid_status", e.message);
    throw e;
  }
}

/** Barber or manager moves a booking along: accept, decline, check in, start, complete, no-show. */
export async function chairAction(db: Db, tenant: Tenant, access: Access, id: string, action: ChairAction, opts: { waiveFee?: boolean } = {}) {
  if (action === "no_show") await lockBook(db);
  const a = await getAppt(db, id);
  requireStaffFor(access, a.staff_id);
  if (opts.waiveFee && !isShopSide(access)) throw forbidden("Ask the front desk to waive the fee");
  const to = nextStatusOr409(a.status, action);
  if ((action === "accept" || action === "decline") && a.respond_by && a.respond_by.getTime() < Date.now()) {
    await db.query("UPDATE appointment SET status = 'expired' WHERE id = $1", [id]);
    throw conflict("request_expired", "This request was not answered in time and has been released");
  }
  let fee = a.fee_minor;
  if (action === "no_show") {
    fee = opts.waiveFee ? 0 : feeAmount(a.policy_snapshot["safety.noShowFee"] ?? { kind: "none" }, a.total_minor);
    await db.query("UPDATE customer SET no_show_count = no_show_count + 1 WHERE id = $1", [a.customer_id]);
  }
  await db.query("UPDATE appointment SET status = $2, fee_minor = $3, respond_by = CASE WHEN $2 = 'booked' THEN NULL ELSE respond_by END WHERE id = $1", [
    id,
    to,
    fee,
  ]);
  if (action === "no_show") {
    await offerFreed(db, tenant, { staffId: a.staff_id, ...(await blockedPeriod(db, id)) }, { skipCustomerId: a.customer_id });
  }
  if (action === "accept") await notify(db, tenant, a, "home_accepted");
  if (action === "decline") await notify(db, tenant, a, "home_declined");
  return appointmentDto(db, id, access);
}

/** Move an upcoming booking to a new time with the same barber, services and price. */
export async function reschedule(db: Db, tenant: Tenant, access: Access, id: string, input: { start: string }, now = Date.now()) {
  const userId = requireUser(access);
  await lockBook(db);
  await passOnExpired(db, tenant, now);
  const a = await getAppt(db, id);
  const byCustomer = a.created_by === userId && !isShopSide(access) && access.staffId !== a.staff_id;
  if (!byCustomer) {
    // Another customer must not learn that this booking exists.
    if (!isShopSide(access) && !access.staffId) throw notFound("Booking not found");
    requireStaffFor(access, a.staff_id);
  }
  if (a.status !== "booked" && a.status !== "requested") throw conflict("invalid_status", "Only an upcoming booking can be moved");
  const start = Date.parse(input.start);
  if (Number.isNaN(start)) throw badRequest("invalid_start", "Start time is not valid");
  if (byCustomer && a.status === "booked") {
    const p = a.policy_snapshot;
    const cutoffH = a.place === "home" ? p["safety.homeCancelCutoffHours"] : p["safety.salonCancelCutoffHours"];
    if (cutoffH !== undefined && a.service_start.getTime() - now < cutoffH * 3_600_000) {
      throw conflict("too_late", "It is too close to the visit to move it online. Call the salon.");
    }
  }
  const branch = await mainBranch(db);
  const old = await blockedPeriod(db, id);
  const items = await many<{ service_id: string }>(db, "SELECT service_id FROM appointment_item WHERE appointment_id = $1", [id]);
  const addr = a.address_id ? await one<{ lat: number; lng: number }>(db, "SELECT lat, lng FROM customer_address WHERE id = $1", [a.address_id]) : null;
  await db.query("SELECT expire_stale($1)", [a.staff_user_id]);
  const avail = await availability(
    db,
    { date: localDate(start, branch.timezone), serviceIds: items.map((i) => i.service_id), staff: a.staff_id, place: a.place, lat: addr?.lat, lng: addr?.lng },
    tenant.slotRules,
    now,
    { ignoreBusy: old, ignoreLeadTime: !byCustomer },
  );
  const slot = avail.options[0]?.slots.find((s) => s.start === start);
  if (!slot) throw conflict("slot_unavailable", "That time is not open. Pick another time.");
  let status: AppointmentStatus = a.status;
  let respondBy: Date | null = a.respond_by;
  if (a.place === "home" && byCustomer) {
    const home = avail.options[0]?.home;
    if (home?.autoAccept) {
      status = "booked";
      respondBy = null;
    } else {
      status = "requested";
      respondBy = new Date(Date.now() + (home?.acceptWithinMin ?? 30) * MINUTE);
    }
  }
  await db.query("SAVEPOINT move");
  try {
    await db.query(
      "UPDATE appointment SET period = tstzrange($2, $3, '[)'), service_start = $4, service_end = $5, status = $6, respond_by = $7, confirmed_at = NULL WHERE id = $1",
      [id, new Date(slot.blocked.start), new Date(slot.blocked.end), new Date(slot.start), new Date(slot.end), status, respondBy],
    );
  } catch (e) {
    await db.query("ROLLBACK TO SAVEPOINT move");
    throw fromPg(e) ?? e;
  }
  await notify(db, tenant, a, "booking_changed");
  await offerFreed(db, tenant, { staffId: a.staff_id, ...old }, { skipCustomerId: a.customer_id }, now);
  return appointmentDto(db, id, access);
}

export interface PaymentInput {
  method: "cash" | "card" | "transfer" | "other";
  tipMinor: number;
  collectedBy?: "salon" | "barber";
}

/** Record payment for a completed visit, split it and log who owes whom. */
export async function recordPayment(db: Db, tenant: Tenant, access: Access, id: string, input: PaymentInput) {
  return recordVisitPayment(db, tenant, access, id, input);
}

export interface WalkInInput {
  staffId: string;
  serviceIds: string[];
  name: string;
  phone?: string;
}

/** Bookings that let a barber see a customer: his own, asked for, booked or done. */
export const SERVED = "('requested','booked','checked_in','in_chair','completed','no_show')";

export async function hasServed(db: Db, staffId: string | null, customerId: string): Promise<boolean> {
  if (!staffId) return false;
  return !!(await one(db, `SELECT 1 FROM appointment WHERE customer_id = $1 AND staff_id = $2 AND status IN ${SERVED} LIMIT 1`, [customerId, staffId]));
}

const firstName = (n: string) => n.trim().split(/\s+/)[0]!.toLowerCase();

/** The customer with this phone number, or a new one. A barber cannot use a number to find someone he never served. */
export async function customerByPhone(db: Db, tenant: Tenant, access: Access, name: string, phone: string | null): Promise<string> {
  const known = phone
    ? await one<{ id: string; name: string }>(db, "SELECT id, name FROM customer WHERE phone = $1 ORDER BY user_id IS NULL, created_at LIMIT 1", [phone])
    : null;
  if (known && (isShopSide(access) || firstName(known.name) === firstName(name) || (await hasServed(db, access.staffId, known.id)))) return known.id;
  return (await one<{ id: string }>(db, "INSERT INTO customer (tenant_id, name, phone) VALUES ($1, $2, $3) RETURNING id", [tenant.id, name, phone]))!.id;
}

/** Add a walk-in starting now. The database still refuses any overlap. */
export async function walkIn(db: Db, tenant: Tenant, access: Access, input: WalkInInput, now = Date.now()) {
  requireStaffFor(access, input.staffId);
  const name = input.name.trim();
  if (!name) throw badRequest("name_required", "Add the customer's name");
  await lockBook(db);
  const customerId = await customerByPhone(db, tenant, access, name, input.phone ?? null);
  return seatNow(db, tenant, access, { staffId: input.staffId, serviceIds: input.serviceIds, customerId, name }, now);
}

/** Put a known customer in a chair now, as a checked-in walk-in. */
export async function seatNow(
  db: Db,
  tenant: Tenant,
  access: Access,
  input: { staffId: string; serviceIds: string[]; customerId: string; name: string },
  now = Date.now(),
) {
  requireStaffFor(access, input.staffId);
  const branch = await mainBranch(db);
  const staff = await one<{ id: string; user_id: string }>(db, "SELECT id, user_id FROM staff WHERE id = $1 AND active", [input.staffId]);
  if (!staff) throw notFound("Barber not found");
  const services = await loadServices(db);
  const rates = await loadRates(db);
  const offered = await offeredByStaff(db);
  let price;
  try {
    price = quote({ services, serviceIds: input.serviceIds, rates, staffId: staff.id, offeredServiceIds: offered.get(staff.id) ?? new Set(), place: "salon" });
  } catch (e) {
    throw badRequest("invalid_services", (e as Error).message);
  }
  const start = Math.floor(now / (5 * MINUTE)) * 5 * MINUTE;
  const end = start + price.durationMin * MINUTE;
  const blockedEnd = end + price.afterMin * MINUTE;
  const date = localDate(start, branch.timezone);
  const sched = await staffSchedule(db, staff.id, new Date(start - 86_400_000), new Date(start + 86_400_000));
  const free = freeIntervals({
    date,
    timezone: branch.timezone,
    openingHours: await openingHours(db, branch.id),
    closures: await closures(db, branch.id, new Date(start - 86_400_000), new Date(start + 86_400_000)),
    shifts: sched.shifts,
    shiftOverrides: sched.overrides,
    timeOff: sched.timeOff,
    durationMin: price.durationMin,
    now,
  });
  if (!free.some((f) => contains(f, { start, end }))) {
    throw conflict("outside_hours", "The barber is not working for the full length of this visit");
  }
  const known = (await one<{ name: string }>(db, "SELECT name FROM customer WHERE id = $1", [input.customerId]))!;
  // Someone else on the same phone number: the card stays with the account holder, the chair shows who sits down.
  const guest = firstName(known.name) === firstName(input.name) ? null : input.name;
  const policy = await effectivePolicy(db, staff.id);
  await db.query("SELECT expire_stale($1)", [staff.user_id]);
  await db.query("SAVEPOINT walkin");
  let id: string;
  try {
    id = (await one<{ id: string }>(
      db,
      `INSERT INTO appointment (tenant_id, branch_id, staff_id, staff_user_id, customer_id, period, service_start, service_end,
         status, source, place, services_minor, total_minor, currency, policy_snapshot, created_by, guest_name)
       VALUES ($1,$2,$3,$4,$5, tstzrange($6,$7,'[)'), $6, $8, 'checked_in', 'walk_in', 'salon', $9, $9, $10, $11, $12, $13)
       RETURNING id`,
      [tenant.id, branch.id, staff.id, staff.user_id, input.customerId, new Date(start), new Date(blockedEnd), new Date(end),
        price.totalMinor, tenant.currency, JSON.stringify(policy), access.userId, guest],
    ))!.id;
  } catch (e) {
    await db.query("ROLLBACK TO SAVEPOINT walkin");
    const mapped = fromPg(e);
    if (mapped) throw new AppError(409, "chair_busy", "This barber has a booking in that time");
    throw e;
  }
  await insertItems(db, tenant, id, price.items);
  return appointmentDto(db, id, access);
}

export interface ReviewInput {
  ratingCut?: number;
  ratingBeard?: number;
  ratingService: number;
  comment?: string;
}

export async function review(db: Db, tenant: Tenant, access: Access, id: string, input: ReviewInput) {
  const userId = requireUser(access);
  const a = await getAppt(db, id);
  const owner = await one(db, "SELECT 1 FROM customer WHERE id = $1 AND user_id = $2", [a.customer_id, userId]);
  if (!owner) throw notFound("Booking not found");
  if (a.status !== "completed") throw conflict("not_completed", "You can review a visit once it is done");
  const valid = (n: unknown) => n === undefined || n === null || (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 5);
  if (!valid(input.ratingCut) || !valid(input.ratingBeard) || !Number.isInteger(input.ratingService) || !valid(input.ratingService)) {
    throw badRequest("invalid_rating", "Ratings go from 1 to 5");
  }
  if ((input.comment ?? "").length > 1000) throw badRequest("comment_too_long", "Keep the note under 1000 characters");
  try {
    await db.query("SAVEPOINT review");
    await db.query(
      `INSERT INTO review (tenant_id, appointment_id, staff_id, customer_id, rating_cut, rating_beard, rating_service, comment)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [tenant.id, id, a.staff_id, a.customer_id, input.ratingCut ?? null, input.ratingBeard ?? null, input.ratingService, input.comment ?? ""],
    );
  } catch (e) {
    await db.query("ROLLBACK TO SAVEPOINT review");
    if ((e as { code?: string }).code === "23505") throw conflict("already_reviewed", "You already reviewed this visit");
    throw e;
  }
  return appointmentDto(db, id, access);
}

/** Booking as seen by the caller. The address reaches the barber only after he accepts. */
export async function appointmentDto(db: Db, id: string, access: Access) {
  const a = await one<Record<string, any>>(
    db,
    `SELECT a.*, s.display_name AS staff_name, c.id AS cust_id, c.name AS customer_name, c.phone AS customer_phone, c.user_id AS customer_user_id,
            ad.line1, ad.city, ad.lat, ad.lng, ad.notes AS address_notes,
            p.method AS pay_method, p.tip_minor, p.collected_by, p.salon_minor, p.barber_minor,
            r.rating_cut, r.rating_beard, r.rating_service, r.comment AS review_comment
       FROM appointment a
       JOIN staff s ON s.id = a.staff_id
       JOIN customer c ON c.id = a.customer_id
       LEFT JOIN customer_address ad ON ad.id = a.address_id
       LEFT JOIN payment p ON p.appointment_id = a.id
       LEFT JOIN review r ON r.appointment_id = a.id
      WHERE a.id = $1`,
    [id],
  );
  if (!a) throw notFound("Booking not found");
  const isCustomer = access.userId !== null && a.customer_user_id === access.userId;
  const isStaffSide = isShopSide(access) || access.staffId === a.staff_id;
  if (!isCustomer && !isStaffSide) throw notFound("Booking not found");
  const items = await many<{ service_id: string; name: string; price_minor: number; duration_min: number }>(
    db,
    "SELECT service_id, name, price_minor, duration_min FROM appointment_item WHERE appointment_id = $1 ORDER BY name",
    [id],
  );
  const addressVisible =
    a.place === "home" && a.line1 && (isCustomer || !["held", "requested", "declined", "expired"].includes(a.status));
  return {
    id: a.id as string,
    status: a.status as AppointmentStatus,
    place: a.place as Place,
    start: (a.service_start as Date).toISOString(),
    end: (a.service_end as Date).toISOString(),
    staff: { id: a.staff_id as string, name: a.staff_name as string },
    customer: {
      ...(isStaffSide ? { id: a.cust_id as string } : {}),
      name: (a.guest_name ?? a.customer_name) as string,
      phone: isStaffSide ? (a.customer_phone as string | null) : undefined,
    },
    /** Set when the person in the chair is not the account holder, as in a family booking. */
    guestOf: a.guest_name ? (a.customer_name as string) : null,
    groupId: (a.group_id ?? null) as string | null,
    note: a.customer_note as string,
    confirmedAt: a.confirmed_at ? (a.confirmed_at as Date).toISOString() : null,
    arrivedAt: a.arrived_at ? (a.arrived_at as Date).toISOString() : null,
    startedAt: a.started_at ? (a.started_at as Date).toISOString() : null,
    leftAt: a.left_at ? (a.left_at as Date).toISOString() : null,
    items: items.map((i) => ({ serviceId: i.service_id, name: i.name, priceMinor: i.price_minor, durationMin: i.duration_min })),
    servicesMinor: a.services_minor as number,
    calloutFeeMinor: a.callout_fee_minor as number,
    totalMinor: a.total_minor as number,
    feeMinor: a.fee_minor as number,
    currency: (a.currency as string).trim(),
    source: a.source as string,
    holdExpiresAt: a.hold_expires_at ? (a.hold_expires_at as Date).toISOString() : null,
    respondBy: a.respond_by ? (a.respond_by as Date).toISOString() : null,
    address: addressVisible
      ? { line1: a.line1, city: a.city, lat: a.lat, lng: a.lng, notes: a.address_notes }
      : a.place === "home"
        ? { hidden: true as const, area: a.city || "Shared after the barber accepts" }
        : null,
    payment: a.pay_method
      ? {
          method: a.pay_method,
          tipMinor: a.tip_minor,
          collectedBy: a.collected_by,
          ...(isManager(access) || access.staffId === a.staff_id ? { salonMinor: a.salon_minor, barberMinor: a.barber_minor } : {}),
        }
      : null,
    review:
      a.rating_service !== null
        ? { ratingCut: a.rating_cut, ratingBeard: a.rating_beard, ratingService: a.rating_service, comment: a.review_comment }
        : null,
  };
}

export type AppointmentDto = Awaited<ReturnType<typeof appointmentDto>>;
