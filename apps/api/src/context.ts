import { DEFAULT_LIMITS, type PlanLimits, type SlotRules } from "@strop/domain";
import type pg from "pg";
import { type Db, one } from "./db.js";
import { forbidden, notFound, unauthorized } from "./errors.js";

export interface Tenant {
  id: string;
  kind: "salon" | "solo";
  name: string;
  slug: string;
  currency: string;
  theme: Record<string, unknown>;
  slotRules: SlotRules;
  limits: PlanLimits;
}

export type Role = "owner" | "admin" | "barber";
export type Grant = "reports" | "policies" | "team" | "evaluation";

export interface Access {
  userId: string | null;
  role: Role | null;
  grants: Record<string, boolean>;
  /** The staff record of this user in this tenant, if any. */
  staffId: string | null;
}

/** Tenant lookup by slug. The tenant table holds no customer data and is outside row level security. */
export async function loadTenant(pool: pg.Pool, slug: string): Promise<Tenant> {
  const r = await pool.query(
    `SELECT t.id, t.kind, t.name, t.slug::text, t.currency, t.theme, t.slot_rules, p.limits
       FROM tenant t LEFT JOIN plan p ON p.id = t.plan_id
      WHERE t.slug = $1 AND t.status = 'active'`,
    [slug],
  );
  const row = r.rows[0];
  if (!row) throw notFound("No salon with that name");
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    slug: row.slug,
    currency: row.currency.trim(),
    theme: row.theme,
    slotRules: row.slot_rules,
    limits: { ...DEFAULT_LIMITS, ...(row.limits ?? {}) },
  };
}

export async function loadAccess(db: Db, userId: string | null): Promise<Access> {
  if (!userId) return { userId: null, role: null, grants: {}, staffId: null };
  const m = await one<{ role: Role; grants: Record<string, boolean>; staff_id: string | null }>(
    db,
    `SELECT m.role, m.grants, s.id AS staff_id
       FROM membership m LEFT JOIN staff s ON s.membership_id = m.id AND s.active
      WHERE m.user_id = $1 AND m.status = 'active'`,
    [userId],
  );
  return { userId, role: m?.role ?? null, grants: m?.grants ?? {}, staffId: m?.staff_id ?? null };
}

export function requireUser(a: Access): string {
  if (!a.userId) throw unauthorized();
  return a.userId;
}

/** Owners have every grant. Admins need the named grant. */
export function requireManager(a: Access, grant?: Grant): void {
  requireUser(a);
  if (a.role === "owner") return;
  if (a.role === "admin" && (!grant || a.grants[grant])) return;
  throw forbidden();
}

export function isManager(a: Access): boolean {
  return a.role === "owner" || a.role === "admin";
}

/** Managers act on any barber; a barber acts only on his own bookings. */
export function requireStaffFor(a: Access, staffId: string): void {
  requireUser(a);
  if (isManager(a)) return;
  if (a.role === "barber" || a.staffId) {
    if (a.staffId === staffId) return;
  }
  throw forbidden();
}
