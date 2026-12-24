import { applyBps, localDate, type Product } from "@strop/domain";
import type { Access, Tenant } from "../context.js";
import { isShopSide, requireGrant, requireShopSide, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict, forbidden, notFound } from "../errors.js";
import { mainBranch } from "./catalog.js";
import { addTenders, checkTenders, moneyLock, openDay, refuseRepeat, type TenderInput } from "./money.js";

export async function listProducts(db: Db, access: Access, id?: string): Promise<{ products: Product[] }> {
  requireUser(access);
  if (!isShopSide(access) && !access.staffId) throw forbidden();
  const month = `${localDate(Date.now(), (await mainBranch(db)).timezone).slice(0, 7)}-01`;
  const rows = await many<Record<string, any>>(
    db,
    `SELECT p.*, coalesce((SELECT sum(l.qty) FROM sale_line l JOIN sale s ON s.id = l.sale_id WHERE l.product_id = p.id AND s.business_date >= $1), 0)::int AS sold
       FROM product p WHERE $2::uuid IS NULL OR p.id = $2 ORDER BY p.active DESC, p.price_minor IS NULL, p.name`,
    [month, id ?? null],
  );
  return {
    products: rows.map((p) => ({
      id: p.id, name: p.name, barcode: p.barcode, priceMinor: p.price_minor, stock: p.stock, reorderAt: p.reorder_at, soldThisMonth: p.sold, active: p.active,
    })),
  };
}

const oneProduct = async (db: Db, access: Access, id: string): Promise<Product> => (await listProducts(db, access, id)).products[0]!;

export interface ProductInput {
  name: string;
  barcode?: string | null;
  priceMinor?: number | null;
  stock?: number;
  reorderAt?: number;
}

async function barcodeFree(db: Db, barcode: string | null, id: string | null): Promise<void> {
  if (barcode && (await one(db, "SELECT 1 FROM product WHERE barcode = $1 AND id IS DISTINCT FROM $2", [barcode, id]))) {
    throw conflict("duplicate_barcode", "Another product has this barcode");
  }
}

export async function addProduct(db: Db, tenant: Tenant, access: Access, input: ProductInput): Promise<Product> {
  requireGrant(access, "prices");
  await moneyLock(db, tenant);
  const barcode = input.barcode?.trim() || null;
  await barcodeFree(db, barcode, null);
  if (await one(db, "SELECT 1 FROM product WHERE lower(name) = lower($1) AND active", [input.name.trim()])) throw conflict("duplicate", "A product with this name exists");
  const id = (await one<{ id: string }>(
    db,
    "INSERT INTO product (tenant_id, name, barcode, price_minor, stock, reorder_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
    [tenant.id, input.name.trim(), barcode, input.priceMinor ?? null, input.stock ?? 0, input.reorderAt ?? 0],
  ))!.id;
  if (input.stock) await move(db, tenant, access, id, input.stock, "count");
  return oneProduct(db, access, id);
}

export async function updateProduct(db: Db, tenant: Tenant, access: Access, id: string, input: Partial<Omit<ProductInput, "stock">> & { active?: boolean }): Promise<Product> {
  requireGrant(access, "prices");
  await moneyLock(db, tenant);
  const p = await one<Record<string, any>>(db, "SELECT * FROM product WHERE id = $1 FOR UPDATE", [id]);
  if (!p) throw notFound("Product not found");
  const barcode = input.barcode === undefined ? p.barcode : input.barcode?.trim() || null;
  await barcodeFree(db, barcode, id);
  await db.query("UPDATE product SET name = $2, barcode = $3, price_minor = $4, reorder_at = $5, active = $6 WHERE id = $1", [
    id, input.name?.trim() ?? p.name, barcode, input.priceMinor === undefined ? p.price_minor : input.priceMinor, input.reorderAt ?? p.reorder_at, input.active ?? p.active,
  ]);
  return oneProduct(db, access, id);
}

async function move(db: Db, tenant: Tenant, access: Access, productId: string, delta: number, reason: string, saleId: string | null = null) {
  await db.query("INSERT INTO stock_move (tenant_id, product_id, delta, reason, sale_id, by_user) VALUES ($1,$2,$3,$4,$5,$6)", [
    tenant.id, productId, delta, reason, saleId, access.userId,
  ]);
}

/** A delivery adds, shop use takes away, a count corrects either way. `delta` is always the change. */
export async function moveStock(db: Db, tenant: Tenant, access: Access, id: string, input: { delta: number; reason: "delivery" | "shop_use" | "count" }): Promise<Product> {
  requireShopSide(access);
  if (input.delta === 0) throw badRequest("invalid_delta", "Say how many");
  if (input.reason === "delivery" && input.delta < 0) throw badRequest("invalid_delta", "A delivery adds stock");
  if (input.reason === "shop_use" && input.delta > 0) throw badRequest("invalid_delta", "Shop use takes stock away");
  await moneyLock(db, tenant);
  const p = await one<{ stock: number }>(db, "SELECT stock FROM product WHERE id = $1 FOR UPDATE", [id]);
  if (!p) throw notFound("Product not found");
  // One second only: tapping +1 again on purpose is normal here.
  await refuseRepeat(
    db,
    "SELECT 1 FROM stock_move WHERE product_id = $1 AND delta = $2 AND reason = $3 AND by_user = $4 AND at > now() - interval '1 second'",
    [id, input.delta, input.reason, access.userId],
  );
  if (p.stock + input.delta < 0) throw conflict("out_of_stock", `Only ${p.stock} on the shelf`);
  await db.query("UPDATE product SET stock = stock + $2 WHERE id = $1", [id, input.delta]);
  await move(db, tenant, access, id, input.delta, input.reason);
  return oneProduct(db, access, id);
}

export interface ProductLine {
  productId: string;
  name: string;
  qty: number;
  priceMinor: number;
}

/** Price products from the shelf. The same product twice becomes one line. */
export async function priceProducts(db: Db, items: { productId: string; qty: number }[]): Promise<ProductLine[]> {
  const qty = new Map<string, number>();
  for (const i of items) qty.set(i.productId, (qty.get(i.productId) ?? 0) + i.qty);
  const out: ProductLine[] = [];
  for (const [id, n] of qty) {
    const p = await one<{ name: string; price_minor: number | null; stock: number; active: boolean }>(db, "SELECT name, price_minor, stock, active FROM product WHERE id = $1", [id]);
    if (!p) throw notFound("Product not found");
    if (!p.active || p.price_minor === null) throw badRequest("not_for_sale", `${p.name} is not for sale`);
    if (p.stock < n) throw conflict("out_of_stock", `${p.name}: only ${p.stock} on the shelf`);
    out.push({ productId: id, name: p.name, qty: n, priceMinor: p.price_minor });
  }
  return out;
}

export const linesTotal = (lines: ProductLine[]) => lines.reduce((n, l) => n + l.qty * l.priceMinor, 0);

/** Record sold products, take them off the shelf and work out the seller's share. Caller holds the money lock. */
export async function recordProductSale(
  db: Db, tenant: Tenant, access: Access,
  s: { lines: ProductLine[]; staffId: string | null; appointmentId?: string; customerId?: string; date: string },
): Promise<{ id: string; totalMinor: number; barberMinor: number }> {
  const totalMinor = linesTotal(s.lines);
  const staff = s.staffId ? await one<{ product_bps: number }>(db, "SELECT product_bps FROM staff WHERE id = $1", [s.staffId]) : null;
  const barberMinor = !staff ? 0 : tenant.kind === "solo" ? totalMinor : applyBps(totalMinor, staff.product_bps);
  const id = (await one<{ id: string }>(
    db,
    `INSERT INTO sale (tenant_id, appointment_id, staff_id, customer_id, kind, total_minor, barber_minor, business_date, by_user)
     VALUES ($1,$2,$3,$4,'product',$5,$6,$7,$8) RETURNING id`,
    [tenant.id, s.appointmentId ?? null, s.staffId, s.customerId ?? null, totalMinor, barberMinor, s.date, access.userId],
  ))!.id;
  for (const l of s.lines) {
    await db.query("INSERT INTO sale_line (tenant_id, sale_id, product_id, name, qty, price_minor) VALUES ($1,$2,$3,$4,$5,$6)", [tenant.id, id, l.productId, l.name, l.qty, l.priceMinor]);
    const r = await db.query("UPDATE product SET stock = stock - $2 WHERE id = $1 AND stock >= $2", [l.productId, l.qty]);
    if (r.rowCount === 0) throw conflict("out_of_stock", `Not enough ${l.name} on the shelf`);
    await move(db, tenant, access, l.productId, -l.qty, "sale", id);
  }
  return { id, totalMinor, barberMinor };
}

/** Products over the counter. */
export async function counterSale(
  db: Db, tenant: Tenant, access: Access,
  input: { items: { productId: string; qty: number }[]; staffId?: string; tenders: TenderInput[] },
): Promise<{ saleId: string; totalMinor: number }> {
  requireShopSide(access);
  await moneyLock(db, tenant);
  const date = await openDay(db);
  let staffId = input.staffId ?? null;
  if (staffId && !(await one(db, "SELECT 1 FROM staff WHERE id = $1 AND active", [staffId]))) throw notFound("Barber not found");
  if (!staffId && tenant.kind === "solo") staffId = access.staffId;
  const lines = await priceProducts(db, input.items);
  await refuseRepeat(
    db,
    `SELECT 1 FROM sale s WHERE s.kind = 'product' AND s.appointment_id IS NULL AND s.by_user = $1 AND s.staff_id IS NOT DISTINCT FROM $2
        AND s.at > now() - interval '5 seconds'
        AND (SELECT string_agg(l.product_id || ':' || l.qty, ',' ORDER BY l.product_id::text) FROM sale_line l WHERE l.sale_id = s.id) = $3`,
    [access.userId, staffId, lines.map((l) => [l.productId, l.qty] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([p, q]) => `${p}:${q}`).join(",")],
  );
  const tenders = checkTenders(tenant, input.tenders, linesTotal(lines));
  const sale = await recordProductSale(db, tenant, access, { lines, staffId, date });
  await addTenders(db, tenant, { saleId: sale.id, date }, tenders);
  if (sale.barberMinor > 0 && tenant.kind !== "solo") {
    await db.query(
      "INSERT INTO ledger_entry (tenant_id, staff_id, direction, amount_minor, reason, business_date) VALUES ($1,$2,'salon_owes_barber',$3,'product',$4)",
      [tenant.id, staffId, sale.barberMinor, date],
    );
  }
  return { saleId: sale.id, totalMinor: sale.totalMinor };
}
