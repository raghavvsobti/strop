import { GRANTS, type Grant, type MyAccount, type NotifyPrefs } from "@strop/domain";
import type pg from "pg";
import { loadTenant } from "../context.js";
import { type Db, many, one, withTx } from "../db.js";
import { badRequest, conflict, unauthorized } from "../errors.js";
import { cancel } from "./booking.js";
import { lockUser, revoke } from "./sessions.js";

/** How long a deleted account can be taken back by signing in. */
export const UNDO_DAYS = 30;

export const NOTIFY_DEFAULTS: NotifyPrefs = { dayBefore: true, twoHours: true, late: true, rate: true, news: false };

/** Owners have every grant without a row saying so. A barber has none. */
export function grantsOf(role: string, grants: Record<string, boolean> | null): Grant[] {
  if (role === "owner") return [...GRANTS];
  if (role === "barber") return [];
  return GRANTS.filter((g) => grants?.[g]);
}

export const useTenant = (db: Db, tenantId: string) => db.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);

export async function myAccount(db: Db, userId: string): Promise<MyAccount> {
  const u = await one<Record<string, any>>(
    db,
    "SELECT id, name, phone, email::text AS email, language, notify_prefs, is_platform_owner FROM app_user WHERE id = $1 AND deleted_at IS NULL",
    [userId],
  );
  if (!u) throw unauthorized("Sign in first");
  const m = await many<Record<string, any>>(
    db,
    `SELECT t.slug::text AS slug, t.name, t.kind, g.role, g.grants
       FROM membership_grants($1) g JOIN tenant t ON t.id = g.tenant_id AND t.status = 'active' ORDER BY t.name`,
    [userId],
  );
  return {
    user: {
      id: u.id,
      name: u.name,
      phone: u.phone,
      email: u.email,
      language: u.language,
      notify: { ...NOTIFY_DEFAULTS, ...u.notify_prefs },
      platformOwner: u.is_platform_owner,
    },
    memberships: m.map((x) => ({ slug: x.slug, name: x.name, kind: x.kind, role: x.role, grants: grantsOf(x.role, x.grants) })),
  };
}

export interface AccountChange {
  name?: string;
  email?: string | null;
  language?: "en" | "ar";
  notify?: Partial<NotifyPrefs>;
}

export async function updateAccount(db: Db, userId: string, input: AccountChange): Promise<MyAccount> {
  await myAccount(db, userId);
  if (input.email && (await one(db, "SELECT 1 FROM app_user WHERE email = $1 AND id <> $2", [input.email, userId]))) {
    throw conflict("email_taken", "Another account uses this email");
  }
  try {
    await db.query(
      `UPDATE app_user SET name = coalesce($2, name), email = CASE WHEN $3 THEN $4::citext ELSE email END,
              language = coalesce($5, language), notify_prefs = notify_prefs || $6::jsonb WHERE id = $1`,
      [userId, input.name ?? null, input.email !== undefined, input.email || null, input.language ?? null, JSON.stringify(input.notify ?? {})],
    );
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw conflict("email_taken", "Another account uses this email");
    throw e;
  }
  if (input.name) {
    // Each salon keeps its own customer row: barbers should see the new name too.
    for (const { tenant_id } of await many<{ tenant_id: string }>(db, "SELECT tenant_id FROM customer_salons($1) ORDER BY 1", [userId])) {
      await useTenant(db, tenant_id);
      await db.query("UPDATE customer SET name = $2 WHERE user_id = $1", [userId, input.name]);
    }
    await useTenant(db, "");
  }
  return myAccount(db, userId);
}

const plain = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** Close the account. Details stay 30 days so signing in can undo it, then eraseDeleted removes them. */
export async function deleteAccount(db: Db, userId: string, confirmName: string) {
  const { user } = await myAccount(db, userId);
  if (plain(confirmName) !== plain(user.name)) throw badRequest("name_mismatch", "Type your name the way it is written on your account");
  await lockUser(db, userId);

  const work = await many<{ tenant_id: string; role: string }>(db, "SELECT tenant_id, role FROM membership_lookup($1)", [userId]);
  for (const m of work.filter((x) => x.role === "owner")) {
    await useTenant(db, m.tenant_id);
    // Lock first and count after, so two owners leaving at once cannot both go.
    await db.query("SELECT 1 FROM membership WHERE role = 'owner' ORDER BY id FOR UPDATE");
    if ((await otherOwners(db, userId)) === 0) {
      const t = await one<{ name: string }>(db, "SELECT name FROM tenant WHERE id = $1", [m.tenant_id]);
      throw conflict("owns_salon", `You are the only owner of ${t!.name.replace(/\.+$/, "")}. Make someone else the owner first.`);
    }
  }
  const booked = (await one<{ n: number }>(db, "SELECT count(*)::int AS n FROM person_busy($1, now(), now() + interval '2 years')", [userId]))!.n;
  if (booked) {
    throw conflict("has_bookings", `You have ${booked} visit${booked === 1 ? "" : "s"} booked at your chair. Move or cancel them first.`);
  }
  for (const m of work) {
    await useTenant(db, m.tenant_id);
    await db.query("UPDATE staff SET active = false WHERE user_id = $1 AND active", [userId]);
  }

  for (const { tenant_id } of await many<{ tenant_id: string }>(db, "SELECT tenant_id FROM customer_salons($1) ORDER BY 1", [userId])) {
    await useTenant(db, tenant_id);
    const t = (await one<{ slug: string; status: string }>(db, "SELECT slug::text, status FROM tenant WHERE id = $1", [tenant_id]))!;
    // Off the waitlist first, so a time freed below is not offered back to him.
    await db.query("UPDATE waitlist_entry SET status = 'left' WHERE user_id = $1 AND status = 'waiting'", [userId]);
    const visits = await many<{ id: string; created_by: string | null }>(
      db,
      `SELECT a.id, a.created_by FROM appointment a JOIN customer c ON c.id = a.customer_id
        WHERE c.user_id = $1 AND a.status IN ('held','requested','booked') AND a.service_start > now() ORDER BY a.service_start`,
      [userId],
    );
    for (const v of visits) {
      if (t.status !== "active") {
        await db.query("UPDATE appointment SET status = 'cancelled' WHERE id = $1", [v.id]);
        continue;
      }
      // The normal cancel, so late fees and the waitlist work as always. A visit the shop
      // booked for him is not "his" there, so that one is cancelled with the shop's rights.
      const role = v.created_by === userId ? null : ("owner" as const);
      await cancel(db, await loadTenant(db as unknown as pg.Pool, t.slug), { userId, role, grants: {}, staffId: null }, v.id);
    }
    await db.query("UPDATE queue_entry SET status = 'left' WHERE user_id = $1 AND status IN ('waiting','arrived')", [userId]);
    await db.query(
      "UPDATE waitlist_offer SET status = 'passed' WHERE status = 'open' AND waitlist_id IN (SELECT id FROM waitlist_entry WHERE user_id = $1)",
      [userId],
    );
    await db.query("UPDATE waitlist_entry SET status = 'left' WHERE user_id = $1 AND status IN ('waiting','offered')", [userId]);
  }
  await useTenant(db, "");
  await revoke(db, userId);
  const r = (await one<{ until: Date }>(
    db,
    "UPDATE app_user SET deleted_at = now() WHERE id = $1 RETURNING deleted_at + make_interval(days => $2) AS until",
    [userId, UNDO_DAYS],
  ))!;
  return { ok: true, undoUntil: r.until.toISOString() };
}

/** Other people who own the current salon and have not deleted their account. */
export async function otherOwners(db: Db, userId: string): Promise<number> {
  return (await one<{ n: number }>(
    db,
    `SELECT count(*)::int AS n FROM membership m JOIN app_user u ON u.id = m.user_id AND u.deleted_at IS NULL
      WHERE m.role = 'owner' AND m.status = 'active' AND m.user_id <> $1`,
    [userId],
  ))!.n;
}

/** Signing in within 30 days. Cancelled visits stay cancelled; a barber gets back the chair the delete switched off. */
export async function restoreAccount(db: Db, userId: string): Promise<void> {
  await db.query("SELECT set_config('app.user_id', $1, true)", [userId]);
  for (const m of await many<{ tenant_id: string }>(db, "SELECT tenant_id FROM membership_lookup($1)", [userId])) {
    await useTenant(db, m.tenant_id);
    await db.query(
      `UPDATE staff s SET active = true WHERE s.user_id = $1 AND NOT s.active
          AND $1 = (SELECT l.actor_id FROM audit_log l WHERE l.entity = 'staff' AND l.entity_id = s.id AND l.diff ? 'active'
                       AND l.at >= (SELECT deleted_at FROM app_user WHERE id = $1) ORDER BY l.id DESC LIMIT 1)`,
      [userId],
    );
  }
  await useTenant(db, "");
  await db.query("UPDATE app_user SET deleted_at = NULL WHERE id = $1", [userId]);
}

/** Remove the personal details of accounts deleted more than 30 days ago. Amounts stay for the salon's books. */
export async function eraseDeleted(pool: pg.Pool): Promise<number> {
  const due = await pool.query("SELECT id FROM app_user WHERE erased_at IS NULL AND deleted_at < now() - make_interval(days => $1) LIMIT 100", [UNDO_DAYS]);
  for (const { id } of due.rows as { id: string }[]) {
    await withTx(pool, { tenantId: null, userId: null }, async (db) => {
      await lockUser(db, id);
      // Look again under the lock: he may have just signed in, or another server was faster.
      if (!(await one(db, "SELECT 1 FROM app_user WHERE id = $1 AND deleted_at IS NOT NULL AND erased_at IS NULL", [id]))) return;
      for (const t of await many<{ tenant_id: string }>(db, "SELECT tenant_id FROM customer_salons($1) ORDER BY 1", [id])) {
        await useTenant(db, t.tenant_id);
        const mine = "(SELECT id FROM customer WHERE user_id = $1)";
        await db.query(`UPDATE customer_address SET label = '', line1 = 'Removed', city = '', lat = 0, lng = 0, notes = '' WHERE customer_id IN ${mine}`, [id]);
        await db.query(`UPDATE appointment SET customer_note = '', guest_name = NULL WHERE customer_id IN ${mine}`, [id]);
        await db.query(`UPDATE queue_entry SET name = 'Deleted' WHERE customer_id IN ${mine}`, [id]);
        await db.query(`DELETE FROM cut_record WHERE customer_id IN ${mine}`, [id]);
        await db.query("UPDATE customer SET name = 'Deleted', phone = NULL, skin_note = '', preferences = '', user_id = NULL WHERE user_id = $1", [id]);
      }
      for (const t of await many<{ tenant_id: string }>(db, "SELECT tenant_id FROM membership_lookup($1)", [id])) {
        await useTenant(db, t.tenant_id);
        await db.query("DELETE FROM home_profile WHERE staff_id IN (SELECT id FROM staff WHERE user_id = $1)", [id]);
        await db.query("UPDATE membership SET status = 'removed', grants = '{}' WHERE user_id = $1", [id]);
      }
      await db.query("UPDATE app_user SET phone = NULL, email = NULL, name = '', erased_at = now() WHERE id = $1", [id]);
      await db.query("DELETE FROM refresh_token WHERE user_id = $1", [id]);
    });
  }
  return due.rows.length;
}
