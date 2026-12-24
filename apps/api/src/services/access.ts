import { type AccessList, GRANTS, type Grant } from "@strop/domain";
import { PHONE } from "../auth.js";
import { type Access, requireOwner, type Tenant } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict, notFound } from "../errors.js";
import { grantsOf, otherOwners } from "./account.js";

export const GRANT_LABELS: Record<Grant, string> = {
  reports: "See all income",
  policies: "Change the rules",
  team: "Manage the team",
  evaluation: "See how barbers are doing",
  refunds: "Give refunds",
  prices: "Change prices",
  closing: "Close the day",
  outreach: "Text customers",
  look: "Look and logo",
};

const toJson = (grants: Grant[]) => JSON.stringify(Object.fromEntries(grants.map((g) => [g, true])));

export async function listAccess(db: Db, access: Access): Promise<AccessList> {
  requireOwner(access);
  const rows = await many<Record<string, any>>(
    db,
    `SELECT m.id, m.role, m.grants, m.user_id, coalesce(nullif(u.name, ''), s.display_name, '') AS name, coalesce(u.phone, '') AS phone
       FROM membership m JOIN app_user u ON u.id = m.user_id LEFT JOIN staff s ON s.membership_id = m.id
      WHERE m.status = 'active' AND u.deleted_at IS NULL AND (m.role <> 'barber' OR s.active)
      ORDER BY array_position(ARRAY['owner','admin','desk','barber'], m.role), s.sort NULLS FIRST, name`,
  );
  return {
    people: rows.map((r) => ({
      membershipId: r.id,
      name: r.name,
      phone: r.phone,
      role: r.role,
      grants: grantsOf(r.role, r.grants),
      you: r.user_id === access.userId,
    })),
    grants: GRANTS.map((key) => ({ key, label: GRANT_LABELS[key] })),
  };
}

export async function addAccess(db: Db, tenant: Tenant, access: Access, input: { name: string; phone: string; role: "admin" | "desk"; grants: Grant[] }) {
  requireOwner(access);
  if (!PHONE.test(input.phone)) throw badRequest("invalid_phone", "Use the full number with country code, like +971501234567");
  const user = (await one<{ id: string }>(
    db,
    `INSERT INTO app_user (phone, name) VALUES ($1, $2)
     ON CONFLICT (phone) DO UPDATE SET name = CASE WHEN app_user.name = '' THEN EXCLUDED.name ELSE app_user.name END RETURNING id`,
    [input.phone, input.name],
  ))!;
  const had = await one<{ role: string; status: string }>(db, "SELECT role, status FROM membership WHERE user_id = $1 FOR UPDATE", [user.id]);
  if (had?.status === "active" && had.role !== "barber") throw conflict("already_has_access", "This phone number already has access here");
  // A barber can also run the desk: he keeps his chair and gets the new role.
  await db.query(
    `INSERT INTO membership (tenant_id, user_id, role, grants) VALUES ($1, $2, $3, $4)
     ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = EXCLUDED.role, grants = EXCLUDED.grants, status = 'active'`,
    [tenant.id, user.id, input.role, toJson(input.grants)],
  );
  return listAccess(db, access);
}

/** The person to change. Barbers are changed under Team. The last owner stays. */
async function target(db: Db, id: string) {
  await db.query("SELECT 1 FROM membership WHERE role = 'owner' ORDER BY id FOR UPDATE");
  const m = await one<{ id: string; user_id: string; role: string; grants: Record<string, boolean> }>(
    db,
    "SELECT id, user_id, role, grants FROM membership WHERE id = $1 AND status = 'active' AND role <> 'barber' FOR UPDATE",
    [id],
  );
  if (!m) throw notFound("This person has no access here");
  if (m.role === "owner" && (await otherOwners(db, m.user_id)) === 0) throw conflict("last_owner", "A salon needs an owner. This one cannot be changed.");
  return m;
}

export async function updateAccess(db: Db, access: Access, id: string, input: { role?: "admin" | "desk"; grants?: Grant[] }) {
  requireOwner(access);
  const m = await target(db, id);
  if (m.role === "owner" && !input.role) throw conflict("owner_has_all", "An owner can do everything. Change the role first.");
  await db.query("UPDATE membership SET role = $2, grants = $3 WHERE id = $1", [id, input.role ?? m.role, input.grants ? toJson(input.grants) : m.grants]);
  return after(db, access, m.user_id);
}

export async function removeAccess(db: Db, access: Access, id: string) {
  requireOwner(access);
  const m = await target(db, id);
  // Someone with a chair goes back to being a barber. Everyone else is out.
  const chair = await one(db, "SELECT 1 FROM staff WHERE membership_id = $1 AND active", [id]);
  await db.query("UPDATE membership SET grants = '{}', role = $2, status = $3 WHERE id = $1", [id, chair ? "barber" : m.role === "owner" ? "admin" : m.role, chair ? "active" : "removed"]);
  return after(db, access, m.user_id);
}

/** An owner who changed himself may no longer read the list, but still gets the result of his own change. */
const after = (db: Db, access: Access, changed: string) => (changed === access.userId ? listAccess(db, { ...access, role: "owner" }) : listAccess(db, access));
