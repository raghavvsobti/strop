import type { PlatformSalon } from "@strop/domain";
import { type Db, many, one } from "../db.js";
import { forbidden, notFound } from "../errors.js";
import { useTenant } from "./account.js";

async function requirePlatformOwner(db: Db, userId: string): Promise<void> {
  if (!(await one(db, "SELECT 1 FROM app_user WHERE id = $1 AND is_platform_owner AND deleted_at IS NULL", [userId]))) throw forbidden();
}

async function salons(db: Db, slug: string | null): Promise<PlatformSalon[]> {
  const rows = await many<Record<string, any>>(
    db,
    `SELECT t.slug::text AS slug, t.name, t.kind, t.status, t.created_at, coalesce(p.chairs, 0) AS chairs, p.last_closed, p.last_closed_at
       FROM tenant t LEFT JOIN platform_salons() p ON p.tenant_id = t.id
      WHERE $1::citext IS NULL OR t.slug = $1::citext ORDER BY t.created_at DESC, t.name`,
    [slug],
  );
  return rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    kind: r.kind,
    status: r.status,
    chairs: r.chairs,
    createdAt: r.created_at.toISOString(),
    lastClosed: r.last_closed,
    lastClosedAt: r.last_closed_at?.toISOString() ?? null,
  }));
}

export async function platformSalons(db: Db, userId: string) {
  await requirePlatformOwner(db, userId);
  return { salons: await salons(db, null) };
}

export async function setSalonStatus(db: Db, userId: string, slug: string, status: "active" | "suspended") {
  await requirePlatformOwner(db, userId);
  const old = await one<{ id: string; status: string }>(db, "SELECT id, status FROM tenant WHERE slug = $1 FOR UPDATE", [slug]);
  if (!old) throw notFound("No salon with that name");
  if (old.status !== status) {
    await db.query("UPDATE tenant SET status = $2 WHERE id = $1", [old.id, status]);
    await useTenant(db, old.id);
    await db.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, diff) VALUES ($1, $2, 'update', 'tenant', $1, $3)", [
      old.id,
      userId,
      JSON.stringify({ status: { from: old.status, to: status } }),
    ]);
  }
  return (await salons(db, slug))[0]!;
}
