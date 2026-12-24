import type { CustomerRow } from "@strop/domain";
import { PHONE } from "../auth.js";
import { type Access, isShopSide, requireManager, requireUser, type Tenant } from "../context.js";
import { type Db, many } from "../db.js";
import { forbidden } from "../errors.js";

/** The shop sees everyone. A barber sees people he has served, with his own visits counted. */
export async function listCustomers(db: Db, access: Access, q: string, limit: number): Promise<{ customers: CustomerRow[] }> {
  requireUser(access);
  const shop = isShopSide(access);
  if (!shop && !access.staffId) throw forbidden();
  const text = q.trim().replace(/[\\%_]/g, "\\$&");
  const digits = q.replace(/\D/g, "");
  const rows = await many<{ id: string; name: string; phone: string | null; visits: number; last_visit: Date | null }>(
    db,
    `SELECT c.id, c.name, c.phone, count(a.id)::int AS visits, max(a.service_start) AS last_visit
       FROM customer c LEFT JOIN appointment a ON a.customer_id = c.id AND a.status = 'completed' AND ($1::uuid IS NULL OR a.staff_id = $1)
      WHERE ($2 = '' OR c.name ILIKE '%' || $2 || '%' OR ($3 <> '' AND c.phone LIKE '%' || $3 || '%'))
      GROUP BY c.id HAVING $1::uuid IS NULL OR count(a.id) > 0
      ORDER BY last_visit DESC NULLS LAST, c.name, c.id LIMIT $4`,
    [shop ? null : access.staffId, text, digits.length >= 3 ? digits : "", limit],
  );
  return { customers: rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone, visits: r.visits, lastVisit: r.last_visit?.toISOString() ?? null })) };
}

export interface ImportRow {
  name?: unknown;
  phone?: unknown;
}

/** Why a row cannot be used, or the clean row. */
function readRow(row: ImportRow): { name: string; phone: string } | string {
  const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  const name = text(row.name);
  if (!name) return "No name";
  if (name.length > 80) return "The name is longer than 80 characters";
  const phone = text(row.phone).replace(/[\s().\-/]/g, "").replace(/^00/, "+");
  if (!phone) return "No phone number";
  if (!phone.startsWith("+")) return "The phone number needs its country code, like +971501234567";
  if (!PHONE.test(phone)) return "This is not a phone number";
  return { name, phone };
}

/**
 * Add customers from another app or a paper book. They get no text and are not linked to an account,
 * so nobody is signed up for news. `row` counts from 1.
 */
export async function importCustomers(db: Db, tenant: Tenant, access: Access, rows: ImportRow[]) {
  requireManager(access);
  // Two imports of the same file at once would both see an empty list.
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('import:' || $1, 0))", [tenant.id]);
  const known = new Set((await many<{ phone: string }>(db, "SELECT phone FROM customer WHERE phone IS NOT NULL")).map((r) => r.phone));
  const invalid: { row: number; reason: string }[] = [];
  const add: { name: string; phone: string }[] = [];
  let doubles = 0;
  rows.forEach((raw, i) => {
    const r = readRow(raw);
    if (typeof r === "string") invalid.push({ row: i + 1, reason: r });
    else if (known.has(r.phone)) doubles++;
    else {
      known.add(r.phone);
      add.push(r);
    }
  });
  if (add.length) {
    await db.query("INSERT INTO customer (tenant_id, name, phone) SELECT $1, * FROM unnest($2::text[], $3::text[])", [tenant.id, add.map((r) => r.name), add.map((r) => r.phone)]);
  }
  return { added: add.length, doubles, invalid };
}
