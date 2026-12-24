import type { Cut } from "@strop/domain";
import type { Access, Tenant } from "../context.js";
import { requireStaffFor, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict } from "../errors.js";
import { getAppt } from "./booking.js";

export interface CutInput {
  title: string;
  neckMm: number;
  sidesFromMm: number;
  sidesToMm: number;
  topMm: number;
  beardMm: number | null;
  note: string;
}

/** Saved cuts, newest first. A child's cut from a family visit carries his name. */
export async function cutsOf(db: Db, where: { customerId: string } | { userId: string } | { id: string }, limit = 50): Promise<Cut[]> {
  const [col, value] = "id" in where ? ["k.id", where.id] : "userId" in where ? ["c.user_id", where.userId] : ["k.customer_id", where.customerId];
  const rows = await many<Record<string, any>>(
    db,
    `SELECT k.*, s.display_name, coalesce(a.service_start, k.created_at) AS at, a.guest_name
       FROM cut_record k JOIN staff s ON s.id = k.staff_id JOIN customer c ON c.id = k.customer_id LEFT JOIN appointment a ON a.id = k.appointment_id
      WHERE ${col} = $1 ORDER BY at DESC LIMIT $2`,
    [value, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    appointmentId: r.appointment_id,
    title: r.guest_name ? `${r.guest_name}: ${r.title}` : r.title,
    staff: { id: r.staff_id, name: r.display_name },
    at: r.at.toISOString(),
    neckMm: r.neck_tmm / 10,
    sidesFromMm: r.sides_from_tmm / 10,
    sidesToMm: r.sides_to_tmm / 10,
    topMm: r.top_tmm / 10,
    beardMm: r.beard_tmm === null ? null : r.beard_tmm / 10,
    note: r.note,
  }));
}

/** S GET /me/cuts */
export async function myCuts(db: Db, access: Access): Promise<{ cuts: Cut[] }> {
  return { cuts: await cutsOf(db, { userId: requireUser(access) }) };
}

/** S PUT /appointments/:id/cut: the barber who did it, or the shop. Saving again replaces it. */
export async function saveCut(db: Db, tenant: Tenant, access: Access, id: string, input: CutInput): Promise<Cut> {
  requireUser(access);
  const a = await getAppt(db, id);
  requireStaffFor(access, a.staff_id);
  if (!["checked_in", "in_chair", "completed"].includes(a.status)) throw conflict("not_started", "Save the cut once the customer is here");
  if (input.sidesFromMm > input.sidesToMm) throw badRequest("invalid_sides", "The sides go from the shorter length to the longer one");
  const items = await one<{ names: string | null }>(db, "SELECT string_agg(name, ', ' ORDER BY price_minor DESC) AS names FROM appointment_item WHERE appointment_id = $1", [id]);
  const tmm = (mm: number) => Math.round(mm * 10);
  const row = (await one<{ id: string }>(
    db,
    `INSERT INTO cut_record (tenant_id, customer_id, appointment_id, staff_id, title, neck_tmm, sides_from_tmm, sides_to_tmm, top_tmm, beard_tmm, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (appointment_id) DO UPDATE SET title = EXCLUDED.title, neck_tmm = EXCLUDED.neck_tmm, sides_from_tmm = EXCLUDED.sides_from_tmm,
       sides_to_tmm = EXCLUDED.sides_to_tmm, top_tmm = EXCLUDED.top_tmm, beard_tmm = EXCLUDED.beard_tmm, note = EXCLUDED.note
     RETURNING id`,
    [tenant.id, a.customer_id, id, a.staff_id, input.title.trim() || items?.names || "Cut", tmm(input.neckMm), tmm(input.sidesFromMm), tmm(input.sidesToMm),
      tmm(input.topMm), input.beardMm === null ? null : tmm(input.beardMm), input.note.trim()],
  ))!;
  return (await cutsOf(db, { id: row.id }))[0]!;
}
