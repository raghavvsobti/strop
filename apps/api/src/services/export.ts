import { type TenderMethod } from "@strop/domain";
import { DateTime } from "luxon";
import type { Access, Tenant } from "../context.js";
import { requireGrant } from "../context.js";
import { type Db, many } from "../db.js";
import { badRequest } from "../errors.js";
import { mainBranch } from "./catalog.js";
import { taxInside } from "./checkout.js";
import { checkDate } from "./day.js";

/** A cell that starts like a formula is shown as text, so a customer's name can never run in a spreadsheet. */
export function textCell(value: string): string {
  const s = value.replace(/[\r\n\t]+/g, " ");
  const safe = /^[\s\u00a0\ufeff]*[=+\-@|%\uff1d\uff0b\uff0d\uff20]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

const KIND: Record<string, string> = { product: "Products", pack: "Pack", gift_card: "Gift card" };
const METHOD: Record<TenderMethod, string> = { cash: "Cash", card: "Card", transfer: "Transfer", other: "Other", gift_card: "Gift card" };

/**
 * For the accountant: one row per payment method used, and one per refund (below zero).
 * Leaving out rows paid by gift card, the amounts add up to what the day sheets say was taken.
 * Tip and discount of a split payment stand on its first row only, so columns can be summed.
 */
export async function exportCsv(db: Db, tenant: Tenant, access: Access, from: string, to: string): Promise<string> {
  requireGrant(access, "reports");
  checkDate(from);
  checkDate(to);
  const days = DateTime.fromISO(to).diff(DateTime.fromISO(from), "days").days;
  if (days < 0) throw badRequest("invalid_range", "Pick a valid date range");
  if (days > 366) throw badRequest("range_too_long", "Pick a year or less");
  const zone = (await mainBranch(db)).timezone;
  const visitServices = (id: string) =>
    `concat_ws(', ', (SELECT string_agg(i.name, ', ' ORDER BY i.price_minor DESC, i.name) FROM appointment_item i WHERE i.appointment_id = ${id}),
       (SELECT string_agg(l.name || CASE WHEN l.qty > 1 THEN ' x ' || l.qty ELSE '' END, ', ' ORDER BY l.name) FROM sale_line l JOIN sale y ON y.id = l.sale_id WHERE y.appointment_id = ${id}))`;
  const rows = await many<Record<string, any>>(
    db,
    `SELECT * FROM (
       SELECT t.business_date::text AS date, t.at, t.id::text AS id, CASE WHEN t.appointment_id IS NOT NULL THEN 'visit' ELSE s.kind END AS kind,
              coalesce(t.appointment_id, t.sale_id)::text AS source, coalesce(p.receipt_no, '') AS receipt, coalesce(st.display_name, '') AS barber,
              CASE WHEN t.appointment_id IS NOT NULL THEN ${visitServices("t.appointment_id")}
                   ELSE (SELECT string_agg(l.name || CASE WHEN l.qty > 1 THEN ' x ' || l.qty ELSE '' END, ', ' ORDER BY l.name) FROM sale_line l WHERE l.sale_id = t.sale_id) END AS services,
              t.method, t.collected_by, t.amount_minor, coalesce(p.tip_minor, 0) AS tip, coalesce(p.discount_minor, 0) AS discount, NULL::bigint AS paid
         FROM tender t LEFT JOIN payment p ON p.appointment_id = t.appointment_id LEFT JOIN appointment a ON a.id = t.appointment_id
         LEFT JOIN sale s ON s.id = t.sale_id LEFT JOIN staff st ON st.id = coalesce(a.staff_id, s.staff_id)
        WHERE t.business_date BETWEEN $1 AND $2
       UNION ALL
       SELECT r.business_date::text, r.at, r.id::text, 'refund', r.id::text, coalesce(p.receipt_no, ''), st.display_name, ${visitServices("r.appointment_id")},
              r.method, 'salon', -r.amount_minor, p.tip_minor, 0, (SELECT sum(t.amount_minor)::bigint FROM tender t WHERE t.appointment_id = r.appointment_id)
         FROM refund r JOIN appointment a ON a.id = r.appointment_id JOIN staff st ON st.id = a.staff_id JOIN payment p ON p.appointment_id = r.appointment_id
        WHERE r.business_date BETWEEN $1 AND $2
     ) x ORDER BY date, at, source, id`,
    [from, to],
  );
  const digits = new Intl.NumberFormat("en-US", { style: "currency", currency: tenant.currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const money = (minor: number) => {
    const s = String(Math.abs(minor)).padStart(digits + 1, "0");
    return `${minor < 0 ? "-" : ""}${digits ? `${s.slice(0, -digits)}.${s.slice(-digits)}` : s}`;
  };
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(r.source, (totals.get(r.source) ?? 0) + r.amount_minor);
  const running = new Map<string, number>();
  const bps = tenant.tax.bps;
  const out = [["Date", "Time", "Kind", "Receipt", "Barber", "Services", "Method", "Collected by", "Amount", "Tip", "Discount", tenant.tax.label ? `${tenant.tax.label} included` : "Tax included", "Currency"].map(textCell).join(",")];
  for (const r of rows) {
    const refund = r.kind === "refund";
    const before = running.get(r.source) ?? 0;
    const first = !running.has(r.source);
    running.set(r.source, before + r.amount_minor);
    // Tax sits inside the price. None on a tip, and none on selling a gift card: it is due when the card is spent.
    let tax = 0;
    if (refund) {
      const taxed = r.paid > 0 ? Math.round((-r.amount_minor * (r.paid - r.tip)) / r.paid) : 0;
      tax = -taxInside(taxed, bps);
    } else if (r.kind !== "gift_card") {
      const all = totals.get(r.source)!;
      const whole = taxInside(all - r.tip, bps);
      const upTo = (n: number) => (all > 0 ? Math.round((whole * n) / all) : 0);
      tax = upTo(before + r.amount_minor) - upTo(before);
    }
    const time = DateTime.fromJSDate(r.at, { zone }).toFormat("HH:mm");
    out.push([
      r.date, time, textCell(refund ? "Refund" : (KIND[r.kind] ?? "Visit")), textCell(r.receipt), textCell(r.barber), textCell(r.services ?? ""),
      textCell(METHOD[r.method as TenderMethod] ?? r.method), textCell(r.collected_by === "barber" ? "Barber" : "Salon"),
      money(r.amount_minor), money(first && !refund ? r.tip : 0), money(first && !refund ? r.discount : 0), money(tax), tenant.currency,
    ].join(","));
  }
  // The mark at the start tells Excel the file is UTF-8, for Arabic names.
  return `\ufeff${out.join("\r\n")}\r\n`;
}
