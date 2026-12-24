import type { CustomerCard, MyPack } from "@strop/domain";
import type { Access, Tenant } from "../context.js";
import { isShopSide, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { conflict, forbidden, notFound } from "../errors.js";
import { appointmentDto, getAppt, hasServed, nextStatusOr409, notify } from "./booking.js";
import { cutsOf } from "./cuts.js";

async function requireCard(db: Db, access: Access, customerId: string) {
  requireUser(access);
  if (!isShopSide(access) && !access.staffId) throw forbidden();
  const c = await one<Record<string, any>>(
    db,
    "SELECT c.*, coalesce(u.phone, c.phone) AS any_phone FROM customer c LEFT JOIN app_user u ON u.id = c.user_id WHERE c.id = $1",
    [customerId],
  );
  // To a barber, a customer he never served looks the same as one who does not exist.
  if (!c || (!isShopSide(access) && !(await hasServed(db, access.staffId, customerId)))) throw notFound("Customer not found");
  return c;
}

async function livePacks(db: Db, customerId: string): Promise<MyPack[]> {
  const rows = await many<Record<string, any>>(
    db,
    `SELECT cp.id, p.name, cp.service_id, s.name AS service_name, cp.visits, cp.used, cp.expires_at
       FROM customer_pack cp JOIN pack p ON p.id = cp.pack_id JOIN service s ON s.id = cp.service_id
      WHERE cp.customer_id = $1 AND cp.used < cp.visits AND cp.expires_at > now() ORDER BY cp.expires_at`,
    [customerId],
  );
  return rows.map((r) => ({
    id: r.id, name: r.name, serviceId: r.service_id, serviceName: r.service_name, visits: r.visits, left: r.visits - r.used, expiresAt: r.expires_at.toISOString(),
  }));
}

/** S GET /customers/:id/card */
export async function customerCard(db: Db, access: Access, id: string): Promise<CustomerCard> {
  const c = await requireCard(db, access, id);
  const n = (await one<Record<string, any>>(
    db,
    `SELECT count(*) FILTER (WHERE status = 'completed')::int AS visits, count(*) FILTER (WHERE status = 'no_show')::int AS no_shows,
            count(*) FILTER (WHERE late_cancel)::int AS late, max(service_start) FILTER (WHERE status = 'completed') AS last
       FROM appointment WHERE customer_id = $1`,
    [id],
  ))!;
  const tips = (await one<{ paid: number; tip: number }>(
    db,
    `SELECT coalesce(sum(amount_minor), 0)::bigint AS paid, coalesce(sum(tip_minor), 0)::bigint AS tip FROM (
       SELECT p.amount_minor, p.tip_minor FROM payment p JOIN appointment a ON a.id = p.appointment_id
        WHERE a.customer_id = $1 AND p.amount_minor > 0 ORDER BY p.received_at DESC LIMIT 10) t`,
    [id],
  ))!;
  return {
    id: c.id,
    name: c.name,
    phone: c.any_phone,
    visits: n.visits,
    noShows: n.no_shows,
    lateCancels: n.late,
    lastVisit: n.last ? n.last.toISOString() : null,
    usualTipPercent: tips.paid > 0 ? Math.round((tips.tip * 100) / tips.paid) : null,
    skinNote: c.skin_note,
    preferences: c.preferences,
    cuts: await cutsOf(db, { customerId: id }, 10),
    packs: await livePacks(db, id),
  };
}

/** S PUT /customers/:id/card */
export async function saveCard(db: Db, access: Access, id: string, input: { skinNote?: string; preferences?: string }): Promise<CustomerCard> {
  await requireCard(db, access, id);
  await db.query("UPDATE customer SET skin_note = coalesce($2, skin_note), preferences = coalesce($3, preferences) WHERE id = $1", [
    id,
    input.skinNote?.trim() ?? null,
    input.preferences?.trim() ?? null,
  ]);
  return customerCard(db, access, id);
}

// ------------------------------------------------------------------ marks on a visit

/** The customer's own booking, or 404. */
async function ownVisit(db: Db, access: Access, id: string) {
  const userId = requireUser(access);
  const a = await getAppt(db, id);
  if (!(await one(db, "SELECT 1 FROM customer WHERE id = $1 AND user_id = $2", [a.customer_id, userId]))) throw notFound("Booking not found");
  return a;
}

/** S PUT /appointments/:id/note */
export async function setNote(db: Db, access: Access, id: string, note: string) {
  const a = await ownVisit(db, access, id);
  if (!["held", "requested", "booked", "checked_in"].includes(a.status)) throw conflict("invalid_status", "This visit has already started or ended");
  await db.query("UPDATE appointment SET customer_note = $2 WHERE id = $1", [id, note.trim()]);
  return appointmentDto(db, id, access);
}

/** S POST /appointments/:id/coming. Saying yes twice is fine. */
export async function markComing(db: Db, tenant: Tenant, access: Access, id: string) {
  const a = await ownVisit(db, access, id);
  if (a.status !== "booked") throw conflict("invalid_status", "Only an upcoming booking can be confirmed");
  const r = await db.query("UPDATE appointment SET confirmed_at = now() WHERE id = $1 AND confirmed_at IS NULL", [id]);
  if (r.rowCount) await notify(db, tenant, a, "customer_coming");
  return appointmentDto(db, id, access);
}

/** S POST /appointments/:id/inside | /outside. The barber's own mark on a home visit. Going in starts it; checkout ends it. */
export async function homeMark(db: Db, access: Access, id: string, mark: "inside" | "outside") {
  requireUser(access);
  if (!access.staffId) throw forbidden();
  const a = (await getAppt(db, id)) as Awaited<ReturnType<typeof getAppt>> & { arrived_at: Date | null };
  if (a.staff_id !== access.staffId) throw forbidden();
  if (a.place !== "home") throw conflict("not_home", "This is not a home visit");
  if (mark === "inside") {
    if (a.status !== "in_chair") {
      const to = nextStatusOr409(a.status, "start");
      await db.query("UPDATE appointment SET status = $2 WHERE id = $1", [id, to]);
    }
    await db.query("UPDATE appointment SET arrived_at = coalesce(arrived_at, now()) WHERE id = $1", [id]);
  } else {
    if (!a.arrived_at) throw conflict("not_inside", "Mark that you are inside first");
    await db.query("UPDATE appointment SET left_at = coalesce(left_at, now()) WHERE id = $1", [id]);
  }
  return appointmentDto(db, id, access);
}

/** S GET /my-chair/requests: home visits still waiting for this barber's answer, any day. */
export async function myRequests(db: Db, access: Access) {
  requireUser(access);
  if (!access.staffId) throw forbidden();
  const rows = await many<{ id: string }>(
    db,
    "SELECT id FROM appointment WHERE staff_id = $1 AND status = 'requested' AND (respond_by IS NULL OR respond_by > now()) ORDER BY respond_by, service_start",
    [access.staffId],
  );
  const appointments = [];
  for (const r of rows) appointments.push(await appointmentDto(db, r.id, access));
  return { appointments };
}
