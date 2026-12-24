import { type MyPack, type Pack } from "@strop/domain";
import type { Access, Tenant } from "../context.js";
import { isShopSide, requireGrant, requireShopSide, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict, notFound } from "../errors.js";
import { giftOrPackSale } from "./gifts.js";
import { addTenders, checkTenders, moneyLock, openDay, refuseRepeat, type TenderInput } from "./money.js";

/** Customers see what is on sale. The shop also sees packs it has switched off. */
export async function listPacks(db: Db, access: Access, id?: string): Promise<{ packs: Pack[] }> {
  const rows = await many<Record<string, any>>(
    db,
    `SELECT p.*, s.name AS service_name, s.price_minor * p.visits AS instead_of
       FROM pack p JOIN service s ON s.id = p.service_id
      WHERE ($1::uuid IS NULL OR p.id = $1) AND (p.active OR $2) ORDER BY p.active DESC, p.sort, p.price_minor`,
    [id ?? null, isShopSide(access)],
  );
  return {
    packs: rows.map((p) => ({
      id: p.id, name: p.name, serviceId: p.service_id, serviceName: p.service_name, visits: p.visits, priceMinor: p.price_minor,
      insteadOfMinor: p.instead_of, validDays: p.valid_days, active: p.active,
    })),
  };
}

export interface PackInput {
  name: string;
  serviceId: string;
  visits: number;
  priceMinor: number;
  validDays?: number;
}

export async function addPack(db: Db, tenant: Tenant, access: Access, input: PackInput): Promise<Pack> {
  requireGrant(access, "prices");
  await moneyLock(db, tenant);
  if (!(await one(db, "SELECT 1 FROM service WHERE id = $1 AND active", [input.serviceId]))) throw badRequest("unknown_service", "Pick a service from your list");
  if (await one(db, "SELECT 1 FROM pack WHERE lower(name) = lower($1) AND active", [input.name.trim()])) throw conflict("duplicate", "A pack with this name exists");
  const id = (await one<{ id: string }>(
    db,
    `INSERT INTO pack (tenant_id, name, service_id, visits, price_minor, valid_days, sort)
     VALUES ($1,$2,$3,$4,$5,$6,(SELECT coalesce(max(sort), 0) + 1 FROM pack)) RETURNING id`,
    [tenant.id, input.name.trim(), input.serviceId, input.visits, input.priceMinor, input.validDays ?? 365],
  ))!.id;
  return (await listPacks(db, access, id)).packs[0]!;
}

/** Packs already sold keep their service, visits and end date. */
export async function updatePack(db: Db, access: Access, id: string, input: Partial<PackInput> & { active?: boolean }): Promise<Pack> {
  requireGrant(access, "prices");
  const p = await one<Record<string, any>>(db, "SELECT * FROM pack WHERE id = $1 FOR UPDATE", [id]);
  if (!p) throw notFound("Pack not found");
  if (input.serviceId && !(await one(db, "SELECT 1 FROM service WHERE id = $1 AND active", [input.serviceId]))) throw badRequest("unknown_service", "Pick a service from your list");
  await db.query("UPDATE pack SET name = $2, service_id = $3, visits = $4, price_minor = $5, valid_days = $6, active = $7 WHERE id = $1", [
    id, input.name?.trim() ?? p.name, input.serviceId ?? p.service_id, input.visits ?? p.visits, input.priceMinor ?? p.price_minor, input.validDays ?? p.valid_days, input.active ?? p.active,
  ]);
  return (await listPacks(db, access, id)).packs[0]!;
}

/** Packs a customer owns, the ones he can still use first. */
export async function customerPacks(db: Db, where: { customerId?: string; userId?: string; id?: string }, usableOnly = false): Promise<MyPack[]> {
  const rows = await many<Record<string, any>>(
    db,
    `SELECT cp.id, p.name, cp.service_id, s.name AS service_name, cp.visits, cp.visits - cp.used AS left, cp.expires_at
       FROM customer_pack cp JOIN pack p ON p.id = cp.pack_id JOIN service s ON s.id = cp.service_id JOIN customer c ON c.id = cp.customer_id
      WHERE ($1::uuid IS NULL OR cp.customer_id = $1) AND ($2::uuid IS NULL OR c.user_id = $2) AND ($3::uuid IS NULL OR cp.id = $3)
        AND (NOT $4 OR (cp.used < cp.visits AND cp.expires_at > now()))
      ORDER BY (cp.used < cp.visits AND cp.expires_at > now()) DESC, cp.expires_at`,
    [where.customerId ?? null, where.userId ?? null, where.id ?? null, usableOnly],
  );
  return rows.map((r) => ({
    id: r.id, name: r.name, serviceId: r.service_id, serviceName: r.service_name, visits: r.visits, left: r.left, expiresAt: (r.expires_at as Date).toISOString(),
  }));
}

export async function myPacks(db: Db, access: Access): Promise<{ packs: MyPack[] }> {
  return { packs: await customerPacks(db, { userId: requireUser(access) }) };
}

export async function sellPack(db: Db, tenant: Tenant, access: Access, packId: string, input: { customerId: string; tenders: TenderInput[] }): Promise<MyPack> {
  requireShopSide(access);
  await moneyLock(db, tenant);
  const date = await openDay(db);
  const p = await one<Record<string, any>>(db, "SELECT * FROM pack WHERE id = $1", [packId]);
  if (!p) throw notFound("Pack not found");
  if (!p.active) throw conflict("not_for_sale", "This pack is no longer sold");
  if (!(await one(db, "SELECT 1 FROM customer WHERE id = $1", [input.customerId]))) throw notFound("Customer not found");
  await refuseRepeat(db, "SELECT 1 FROM customer_pack WHERE customer_id = $1 AND pack_id = $2 AND created_at > now() - interval '5 seconds'", [input.customerId, packId]);
  const tenders = checkTenders(tenant, input.tenders, p.price_minor);
  const sale = await giftOrPackSale(db, tenant, access, { kind: "pack", totalMinor: p.price_minor, name: p.name, date, customerId: input.customerId });
  const id = (await one<{ id: string }>(
    db,
    `INSERT INTO customer_pack (tenant_id, customer_id, pack_id, service_id, visits, expires_at, sale_id)
     VALUES ($1,$2,$3,$4,$5, now() + make_interval(days => $6), $7) RETURNING id`,
    [tenant.id, input.customerId, packId, p.service_id, p.visits, p.valid_days, sale],
  ))!.id;
  await addTenders(db, tenant, { saleId: sale, date }, tenders);
  return (await customerPacks(db, { id }))[0]!;
}

export interface PackUse {
  id: string;
  name: string;
  serviceId: string;
  /** What the customer paid for this one visit when he bought the pack. */
  valueMinor: number;
}

/** Check that this customer can use this pack for one of these services. Uses nothing yet. */
export async function packFor(db: Db, id: string, customerId: string, serviceIds: string[]): Promise<PackUse> {
  const p = await one<Record<string, any>>(
    db,
    `SELECT cp.*, p.name, coalesce(s.total_minor, p.price_minor) AS paid, cp.expires_at <= now() AS expired
       FROM customer_pack cp JOIN pack p ON p.id = cp.pack_id LEFT JOIN sale s ON s.id = cp.sale_id
      WHERE cp.id = $1 AND cp.customer_id = $2`,
    [id, customerId],
  );
  if (!p) throw notFound("This customer does not have that pack");
  if (p.used >= p.visits) throw conflict("pack_empty", "No visits left in this pack");
  if (p.expired) throw conflict("pack_expired", "This pack has run out");
  if (!serviceIds.includes(p.service_id)) throw badRequest("pack_wrong_service", "This pack does not cover any service in this visit");
  // Shares of the price that add up to exactly what was paid once every visit is used.
  const upTo = (n: number) => Math.round((p.paid * n) / p.visits);
  return { id: p.id, name: p.name, serviceId: p.service_id, valueMinor: upTo(p.used + 1) - upTo(p.used) };
}

export async function usePack(db: Db, id: string): Promise<void> {
  const r = await db.query("UPDATE customer_pack SET used = used + 1 WHERE id = $1 AND used < visits AND expires_at > now()", [id]);
  if (r.rowCount === 0) throw conflict("pack_empty", "No visits left in this pack");
}
