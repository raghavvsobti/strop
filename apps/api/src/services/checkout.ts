import { type CheckoutInput, type CheckoutQuote, formatMoney, type Receipt, resolveRate, type Settlement, type TenderMethod } from "@strop/domain";
import type { Access, Tenant } from "../context.js";
import { isShopSide, requireStaffFor } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict, notFound } from "../errors.js";
import { appointmentDto, type ApptRow, getAppt, nextStatusOr409 } from "./booking.js";
import { effectivePolicy, loadRates, loadServices, mainBranch, offeredByStaff } from "./catalog.js";
import { afterDiscount, barberGets, loadDeal, postWage } from "./deals.js";
import { addTenders, checkTenders, moneyLock, openDay, type TenderInput } from "./money.js";
import { customerPacks, packFor, type PackUse, usePack } from "./packs.js";
import { linesTotal, priceProducts, type ProductLine, recordProductSale } from "./stock.js";

export type BillInput = Omit<CheckoutInput, "tenders" | "collectedBy">;
type Line = CheckoutQuote["lines"][number];

interface Bill {
  lines: Line[];
  dueMinor: number;
  added: { serviceId: string; name: string; priceMinor: number; durationMin: number }[];
  servicesMinor: number;
  discountMinor: number;
  tipMinor: number;
  packMinor: number;
  pack: PackUse | null;
  products: ProductLine[];
  serviceIds: string[];
}

interface ItemRow {
  service_id: string;
  name: string;
  price_minor: number;
}

const itemsOf = (db: Db, id: string) =>
  many<ItemRow>(db, "SELECT service_id, name, price_minor FROM appointment_item WHERE appointment_id = $1 ORDER BY price_minor DESC, name", [id]);

const productLabel = (l: { name: string; qty: number }) => (l.qty > 1 ? `${l.name} x ${l.qty}` : l.name);

/** Lines of a visit, in the order they are printed. Bookings carry their own total, so that is what counts. */
function serviceLines(items: ItemRow[], servicesMinor: number, calloutMinor: number): Line[] {
  const adds = items.reduce((n, i) => n + i.price_minor, 0) === servicesMinor;
  const lines: Line[] = adds
    ? items.map((i) => ({ label: i.name, amountMinor: i.price_minor, kind: "service" as const }))
    : [{ label: items.map((i) => i.name).join(", ") || "Services", amountMinor: servicesMinor, kind: "service" }];
  if (calloutMinor > 0) lines.push({ label: "Call-out", amountMinor: calloutMinor, kind: "callout" });
  return lines;
}

/** Price the whole visit: booked and added services, products, pack, discount and tip. The server's prices only. */
async function makeBill(db: Db, tenant: Tenant, a: ApptRow, input: BillInput): Promise<Bill> {
  const items = await itemsOf(db, a.id);
  const added: Bill["added"] = [];
  if (input.addServiceIds?.length) {
    const services = await loadServices(db);
    const rates = await loadRates(db);
    const offered = (await offeredByStaff(db)).get(a.staff_id) ?? new Set<string>();
    for (const id of input.addServiceIds) {
      const s = services.find((x) => x.id === id);
      if (!s) throw badRequest("invalid_services", "One of the services does not exist");
      if (!offered.has(id)) throw badRequest("invalid_services", `${s.name} is not offered by this barber`);
      const r = resolveRate(s, rates, a.staff_id, a.place);
      added.push({ serviceId: id, name: s.name, priceMinor: r.priceMinor, durationMin: r.durationMin });
    }
  }
  const all: ItemRow[] = [...items, ...added.map((x) => ({ service_id: x.serviceId, name: x.name, price_minor: x.priceMinor }))];
  const servicesMinor = a.services_minor + added.reduce((n, x) => n + x.priceMinor, 0);
  const lines = serviceLines(all, servicesMinor, a.callout_fee_minor);

  const products = await priceProducts(db, input.products ?? []);
  for (const p of products) lines.push({ label: productLabel(p), amountMinor: p.qty * p.priceMinor, kind: "product" });

  const serviceIds = all.map((i) => i.service_id);
  let pack: PackUse | null = null;
  let packMinor = 0;
  if (input.customerPackId) {
    pack = await packFor(db, input.customerPackId, a.customer_id, serviceIds);
    packMinor = Math.min(servicesMinor, Math.max(...all.filter((i) => i.service_id === pack!.serviceId).map((i) => i.price_minor)));
    lines.push({ label: pack.name, amountMinor: -packMinor, kind: "pack" });
  }
  const discountMinor = input.discountMinor ?? 0;
  const visitMinor = servicesMinor + a.callout_fee_minor - packMinor;
  if (discountMinor > visitMinor) throw badRequest("discount_too_big", `The discount can be ${formatMoney(visitMinor, tenant.currency)} at most`);
  if (discountMinor > 0) lines.push({ label: "Discount", amountMinor: -discountMinor, kind: "discount" });
  if (input.tipMinor > 0) lines.push({ label: "Tip", amountMinor: input.tipMinor, kind: "tip" });
  return {
    lines, added, servicesMinor, discountMinor, tipMinor: input.tipMinor, packMinor, pack, products, serviceIds,
    dueMinor: visitMinor - discountMinor + input.tipMinor + linesTotal(products),
  };
}

const paidAlready = (db: Db, id: string) => one(db, "SELECT 1 FROM payment WHERE appointment_id = $1", [id]);

export async function quoteCheckout(db: Db, tenant: Tenant, access: Access, id: string, input: BillInput): Promise<CheckoutQuote> {
  const a = await getAppt(db, id);
  requireStaffFor(access, a.staff_id);
  if (await paidAlready(db, id)) throw conflict("already_paid", "This visit is already paid");
  const bill = await makeBill(db, tenant, a, input);
  const packs = (await customerPacks(db, { customerId: a.customer_id }, true)).filter((p) => bill.serviceIds.includes(p.serviceId));
  return { lines: bill.lines, dueMinor: bill.dueMinor, packs };
}

/** Who holds the money after a home visit. In the salon it is always the salon. */
async function collector(db: Db, tenant: Tenant, a: ApptRow, asked?: "salon" | "barber"): Promise<"salon" | "barber"> {
  if (tenant.kind === "solo") return "barber";
  if (a.place !== "home") return "salon";
  const rule = (await visitPolicy(db, a))["collect.home"];
  if (rule !== "customer_choice") return rule;
  if (!asked) throw badRequest("collected_by_required", "Say who took the money: salon or barber");
  return asked;
}

const visitPolicy = async (db: Db, a: ApptRow) => (a.policy_snapshot["home.salonShare"] ? a.policy_snapshot : effectivePolicy(db, a.staff_id));

/**
 * The one place a visit is paid. Locks first, so of two taps the second finds the visit paid (409 already_paid)
 * and packs, gift cards and stock are never spent twice.
 */
async function payVisit(
  db: Db, tenant: Tenant, access: Access, id: string,
  input: BillInput & { collectedBy?: "salon" | "barber" },
  tendersFor: (dueMinor: number) => TenderInput[],
  finishFirst: boolean,
): Promise<Settlement> {
  await moneyLock(db, tenant);
  const a = await getAppt(db, id);
  requireStaffFor(access, a.staff_id);
  if (await paidAlready(db, id)) throw conflict("already_paid", "This visit is already paid");
  if (a.status !== "completed" && !(finishFirst && a.status === "in_chair")) throw conflict("not_completed", "Finish the visit before taking payment");
  const date = await openDay(db);
  const bill = await makeBill(db, tenant, a, input);
  const collectedBy = await collector(db, tenant, a, input.collectedBy);
  const tenders = checkTenders(tenant, tendersFor(bill.dueMinor), bill.dueMinor);

  if (a.status === "in_chair") await db.query("UPDATE appointment SET status = $2 WHERE id = $1", [id, nextStatusOr409(a.status, "complete")]);
  for (const s of bill.added) {
    await db.query("INSERT INTO appointment_item (tenant_id, appointment_id, service_id, name, price_minor, duration_min) VALUES ($1,$2,$3,$4,$5,$6)", [
      tenant.id, id, s.serviceId, s.name, s.priceMinor, s.durationMin,
    ]);
  }
  if (bill.added.length) {
    await db.query("UPDATE appointment SET services_minor = $2, total_minor = $2 + callout_fee_minor WHERE id = $1", [id, bill.servicesMinor]);
  }
  if (bill.pack) await usePack(db, bill.pack.id);

  // What the visit itself was charged, without tip and products.
  const amountMinor = bill.servicesMinor + a.callout_fee_minor - bill.packMinor - bill.discountMinor;
  const giftMinor = tenders.filter((t) => t.method === "gift_card").reduce((n, t) => n + t.amountMinor, 0);
  const packValue = bill.pack?.valueMinor ?? 0;
  const solo = tenant.kind === "solo";
  const deal = await loadDeal(db, a.staff_id);
  let barberMinor: number;
  if (solo) {
    // He already got the gift card and pack money on the day he sold them.
    barberMinor = amountMinor + bill.tipMinor - Math.min(giftMinor, amountMinor + bill.tipMinor);
  } else {
    const worked = (await one<{ n: number }>(
      db,
      `SELECT coalesce(sum(p.amount_minor + p.pack_value_minor), 0)::bigint AS n FROM payment p JOIN appointment x ON x.id = p.appointment_id
        WHERE p.business_date = $1 AND x.staff_id = $2 AND p.received_at >= $3`,
      [date, a.staff_id, deal.deal_since],
    ))!.n;
    const net = afterDiscount(bill.servicesMinor - bill.packMinor, a.callout_fee_minor, bill.discountMinor);
    barberMinor = barberGets(
      deal,
      { place: a.place, servicesMinor: net.servicesMinor + packValue, calloutFeeMinor: net.calloutFeeMinor, tipMinor: bill.tipMinor },
      await visitPolicy(db, a),
      worked,
    );
    await postWage(db, tenant, deal, date);
  }
  // Below zero on a pack visit: the salon pays the barber out of what the pack brought in earlier.
  const salonMinor = amountMinor + bill.tipMinor - barberMinor;
  const methods = [...new Set(tenders.map((t) => t.method))];
  const method = methods.length > 1 ? "split" : (methods[0] ?? (bill.pack ? "pack" : "other"));
  const n = (await one<{ n: number }>(db, "SELECT count(*)::int + 1 AS n FROM payment WHERE business_date = $1", [date]))!.n;
  const receiptNo = `${date.slice(5, 7)}${date.slice(8, 10)}-${String(n).padStart(4, "0")}`;
  await db.query(
    `INSERT INTO payment (tenant_id, appointment_id, amount_minor, tip_minor, method, collected_by, salon_minor, barber_minor, received_by,
       discount_minor, business_date, receipt_no, customer_pack_id, pack_minor, pack_value_minor)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [tenant.id, id, amountMinor, bill.tipMinor, method, collectedBy, salonMinor, barberMinor, access.userId,
      bill.discountMinor, date, receiptNo, bill.pack?.id ?? null, bill.packMinor, packValue],
  );
  const sale = bill.products.length
    ? await recordProductSale(db, tenant, access, { lines: bill.products, staffId: a.staff_id, appointmentId: id, customerId: a.customer_id, date })
    : null;
  await addTenders(db, tenant, { appointmentId: id, date, collectedBy }, tenders);

  // Who owes whom: what he gets, less what is already in his pocket.
  let owedMinor = 0;
  if (!solo) {
    const held = collectedBy === "barber" ? bill.dueMinor - giftMinor : 0;
    const heldProducts = Math.min(held, sale?.totalMinor ?? 0);
    owedMinor = barberMinor - (held - heldProducts);
    await owe(db, tenant, a, date, "visit", owedMinor);
    if (sale) await owe(db, tenant, a, date, "product", sale.barberMinor - heldProducts);
  }
  return {
    salonMinor,
    barberMinor,
    owed: owedMinor === 0 ? null : { direction: owedMinor > 0 ? "salon_owes_barber" : "barber_owes_salon", amountMinor: Math.abs(owedMinor) },
  };
}

/** Above zero the salon owes the barber, below zero he owes the salon. */
async function owe(db: Db, tenant: Tenant, a: ApptRow, date: string, reason: "visit" | "product", minor: number) {
  if (minor === 0) return;
  await db.query(
    "INSERT INTO ledger_entry (tenant_id, staff_id, appointment_id, direction, amount_minor, reason, business_date) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [tenant.id, a.staff_id, a.id, minor > 0 ? "salon_owes_barber" : "barber_owes_salon", Math.abs(minor), reason, date],
  );
}

export async function checkout(db: Db, tenant: Tenant, access: Access, id: string, input: CheckoutInput) {
  await payVisit(db, tenant, access, id, input, () => input.tenders, true);
  return { receipt: await receipt(db, tenant, access, id), appointment: await appointmentDto(db, id, access) };
}

/** The older /payments route: one method, no extras. Same rules, same rows. */
export async function recordVisitPayment(
  db: Db, tenant: Tenant, access: Access, id: string,
  input: { method: Exclude<TenderMethod, "gift_card">; tipMinor: number; collectedBy?: "salon" | "barber" },
) {
  if (!Number.isSafeInteger(input.tipMinor) || input.tipMinor < 0) throw badRequest("invalid_tip", "Tip must be zero or more");
  const settlement = await payVisit(
    db, tenant, access, id, { tipMinor: input.tipMinor, collectedBy: input.collectedBy }, (due) => [{ method: input.method, amountMinor: due }], false,
  );
  return { ...(await appointmentDto(db, id, access)), settlement };
}

/** Tax already inside a price that includes it. */
export const taxInside = (minor: number, bps: number) => (bps > 0 ? Math.round((minor * bps) / (10_000 + bps)) : 0);

export async function receipt(db: Db, tenant: Tenant, access: Access, id: string): Promise<Receipt> {
  const r = await one<Record<string, any>>(
    db,
    `SELECT a.*, c.user_id AS customer_user_id, c.name AS customer_name, s.display_name AS staff_name,
            p.id AS payment_id, p.tip_minor, p.discount_minor, p.pack_minor, p.receipt_no, p.received_at, p.business_date::text AS paid_on,
            (SELECT k.name FROM customer_pack cp JOIN pack k ON k.id = cp.pack_id WHERE cp.id = p.customer_pack_id) AS pack_name,
            (SELECT coalesce(sum(f.amount_minor), 0)::bigint FROM refund f WHERE f.appointment_id = a.id) AS refunded,
            (SELECT count(*)::int FROM appointment x WHERE x.customer_id = a.customer_id AND x.status = 'completed' AND x.service_start <= a.service_start) AS visit_no
       FROM appointment a JOIN customer c ON c.id = a.customer_id JOIN staff s ON s.id = a.staff_id LEFT JOIN payment p ON p.appointment_id = a.id
      WHERE a.id = $1`,
    [id],
  );
  const mine = r && access.userId !== null && r.customer_user_id === access.userId;
  if (!r || !(mine || isShopSide(access) || access.staffId === r.staff_id)) throw notFound("Receipt not found");
  if (!r.payment_id) throw conflict("not_paid", "This visit is not paid yet");
  const lines = serviceLines(await itemsOf(db, id), r.services_minor, r.callout_fee_minor);
  const products = await many<{ name: string; qty: number; price_minor: number }>(
    db, "SELECT l.name, l.qty, l.price_minor FROM sale_line l JOIN sale s ON s.id = l.sale_id WHERE s.appointment_id = $1 ORDER BY l.name", [id],
  );
  for (const p of products) lines.push({ label: productLabel(p), amountMinor: p.qty * p.price_minor, kind: "product" });
  if (r.pack_minor > 0) lines.push({ label: r.pack_name ?? "Pack", amountMinor: -r.pack_minor, kind: "pack" });
  if (r.discount_minor > 0) lines.push({ label: "Discount", amountMinor: -r.discount_minor, kind: "discount" });
  if (r.tip_minor > 0) lines.push({ label: "Tip", amountMinor: r.tip_minor, kind: "tip" });
  const tenders = await many<{ method: TenderMethod; amount_minor: number }>(db, "SELECT method, amount_minor FROM tender WHERE appointment_id = $1 ORDER BY amount_minor DESC, id", [id]);
  const totalMinor = lines.reduce((n, l) => n + l.amountMinor, 0);
  const tax = tenant.tax;
  return {
    // Visits paid before receipts had numbers get a steady one from the visit itself.
    number: r.receipt_no ?? `${r.paid_on.slice(5, 7)}${r.paid_on.slice(8, 10)}-${id.slice(0, 4).toUpperCase()}`,
    salon: { name: tenant.name, address: (await mainBranch(db)).address },
    at: (r.received_at as Date).toISOString(),
    staffName: r.staff_name,
    customerName: r.guest_name ?? r.customer_name,
    lines,
    totalMinor,
    // Prices include tax. A tip is not taxed.
    tax: tax.bps > 0 ? { label: tax.label, percent: tax.bps / 100, number: tax.number, amountMinor: taxInside(totalMinor - r.tip_minor, tax.bps) } : null,
    tenders: tenders.map((t) => ({ method: t.method, amountMinor: t.amount_minor })),
    refundedMinor: r.refunded,
    visitNo: r.visit_no,
    currency: tenant.currency,
  };
}
