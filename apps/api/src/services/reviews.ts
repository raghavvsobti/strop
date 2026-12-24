import type { ReviewRow } from "@strop/domain";
import type { Access } from "../context.js";
import { requireManager } from "../context.js";
import { type Db, many, one } from "../db.js";
import { notFound } from "../errors.js";

/** Under four stars is worth a call. */
export const LOW = 4;

async function rows(db: Db, where: string, params: unknown[] = []): Promise<ReviewRow[]> {
  const list = await many<Record<string, any>>(
    db,
    `SELECT r.*, c.name AS customer_name, s.display_name, a.service_start, a.started_at,
            (SELECT string_agg(i.name, ', ' ORDER BY i.price_minor DESC) FROM appointment_item i WHERE i.appointment_id = a.id) AS services
       FROM review r JOIN appointment a ON a.id = r.appointment_id JOIN customer c ON c.id = r.customer_id JOIN staff s ON s.id = r.staff_id
      WHERE ${where} ORDER BY r.created_at DESC, r.id LIMIT 200`,
    params,
  );
  return list.map((r) => ({
    id: r.id,
    appointmentId: r.appointment_id,
    by: r.customer_name,
    staff: { id: r.staff_id, name: r.display_name },
    services: r.services ?? "",
    at: r.created_at.toISOString(),
    cut: r.rating_cut,
    beard: r.rating_beard,
    service: r.rating_service,
    comment: r.comment,
    reply: r.reply_salon ?? r.reply_staff,
    hidden: r.status === "hidden",
    bookedAt: r.service_start.toISOString(),
    startedAt: r.started_at ? r.started_at.toISOString() : null,
  }));
}

/** S GET /reviews. "Unanswered" leaves out hidden ones and stars without words. */
export async function listReviews(db: Db, access: Access, filter: "all" | "unanswered" | "low"): Promise<{ reviews: ReviewRow[] }> {
  requireManager(access);
  const where = {
    all: "true",
    unanswered: "r.reply_salon IS NULL AND r.reply_staff IS NULL AND r.status = 'visible' AND (r.comment <> '' OR r.rating_service < 4)",
    low: `least(r.rating_service, r.rating_cut, r.rating_beard) < ${LOW}`,
  }[filter];
  return { reviews: await rows(db, where) };
}

async function change(db: Db, access: Access, id: string, sql: string, params: unknown[]): Promise<ReviewRow> {
  requireManager(access);
  if (!(await one(db, `UPDATE review SET ${sql} WHERE id = $1 RETURNING id`, [id, ...params]))) throw notFound("Review not found");
  return (await rows(db, "r.id = $1", [id]))[0]!;
}

export const replyToReview = (db: Db, access: Access, id: string, text: string) => change(db, access, id, "reply_salon = $2", [text.trim()]);
export const hideReview = (db: Db, access: Access, id: string, reason: string) => change(db, access, id, "status = 'hidden', hidden_reason = $2", [reason.trim()]);
export const showReview = (db: Db, access: Access, id: string) => change(db, access, id, "status = 'visible', hidden_reason = NULL", []);
