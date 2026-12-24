import { formatMoney, type Receipt, type TenderMethod } from "@strop/domain";
import type { Access, Tenant } from "../context.js";
import { requireGrant } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, conflict } from "../errors.js";
import { getAppt } from "./booking.js";
import { receipt } from "./checkout.js";
import { moneyLock, openDay, refuseRepeat } from "./money.js";

export interface RefundInput {
  appointmentId: string;
  amountMinor: number;
  /** both: the barber gives back his part of it. salon: the barber keeps his share. */
  bearer: "both" | "salon";
  method: TenderMethod;
  reason: string;
}

/** Give money back on a paid visit. It counts on today's sheet, not on the day of the visit. */
export async function refund(db: Db, tenant: Tenant, access: Access, input: RefundInput): Promise<Receipt> {
  requireGrant(access, "refunds");
  if (!input.reason.trim()) throw badRequest("reason_required", "Write the reason, for your books");
  await moneyLock(db, tenant);
  const a = await getAppt(db, input.appointmentId);
  const date = await openDay(db);
  const p = await one<Record<string, any>>(db, "SELECT amount_minor, tip_minor, barber_minor, pack_value_minor FROM payment WHERE appointment_id = $1", [a.id]);
  if (!p) throw conflict("not_paid", "This visit is not paid yet");
  await refuseRepeat(
    db,
    "SELECT 1 FROM refund WHERE appointment_id = $1 AND amount_minor = $2 AND method = $3 AND by_user = $4 AND at > now() - interval '5 seconds'",
    [a.id, input.amountMinor, input.method, access.userId],
  );
  const paid = await many<{ method: TenderMethod; amount_minor: number; gift_card_id: string | null }>(
    db, "SELECT method, amount_minor, gift_card_id FROM tender WHERE appointment_id = $1 ORDER BY at, id", [a.id],
  );
  const back = (await one<{ total: number; gift: number; barber: number }>(
    db,
    `SELECT coalesce(sum(amount_minor), 0)::bigint AS total, coalesce(sum(amount_minor) FILTER (WHERE method = 'gift_card'), 0)::bigint AS gift,
            coalesce(sum(barber_minor), 0)::bigint AS barber FROM refund WHERE appointment_id = $1`,
    [a.id],
  ))!;
  const sum = (rows: typeof paid) => rows.reduce((n, t) => n + t.amount_minor, 0);
  const money = (n: number) => formatMoney(n, tenant.currency);
  const left = sum(paid) - back.total;
  if (input.amountMinor > left) throw conflict("refund_too_big", left > 0 ? `Only ${money(left)} is left to give back` : "All of it was already given back");
  // Gift card money goes back onto the card, never out of the drawer.
  const gifts = paid.filter((t) => t.method === "gift_card");
  const giftLeft = sum(gifts) - back.gift;
  if (input.method === "gift_card" && input.amountMinor > giftLeft) {
    throw conflict("refund_method", giftLeft > 0 ? `Only ${money(giftLeft)} was paid with a gift card` : "This visit was not paid with a gift card");
  }
  if (input.method !== "gift_card" && input.amountMinor > left - giftLeft) {
    throw conflict("refund_method", `${money(giftLeft)} of this was paid with a gift card. Give that part back to the card.`);
  }

  const solo = tenant.kind === "solo";
  const sold = (await one<{ total: number; barber: number }>(
    db, "SELECT coalesce(sum(total_minor), 0)::bigint AS total, coalesce(sum(barber_minor), 0)::bigint AS barber FROM sale WHERE appointment_id = $1", [a.id],
  ))!;
  let barberMinor = 0;
  if (solo) barberMinor = input.method === "gift_card" ? 0 : input.amountMinor;
  else if (input.bearer === "both") {
    const got = p.barber_minor + sold.barber;
    const worth = p.amount_minor + p.tip_minor + p.pack_value_minor + sold.total;
    // Counted from the running total, so several part refunds round to the same as one whole refund.
    const upTo = (n: number) => Math.round((got * n) / worth);
    barberMinor = Math.max(0, Math.min(upTo(back.total + input.amountMinor) - upTo(back.total), got - back.barber, input.amountMinor));
  }
  await db.query(
    "INSERT INTO refund (tenant_id, appointment_id, amount_minor, barber_minor, method, reason, business_date, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [tenant.id, a.id, input.amountMinor, barberMinor, input.method, input.reason.trim(), date, access.userId],
  );
  if (input.method === "gift_card") {
    let skip = back.gift;
    let rest = input.amountMinor;
    for (const g of gifts) {
      const open = Math.max(0, g.amount_minor - skip);
      skip = Math.max(0, skip - g.amount_minor);
      const n = Math.min(open, rest);
      if (n > 0) await db.query("UPDATE gift_card SET balance_minor = balance_minor + $2 WHERE id = $1", [g.gift_card_id, n]);
      rest -= n;
    }
  }
  if (barberMinor > 0 && !solo) {
    await db.query(
      `INSERT INTO ledger_entry (tenant_id, staff_id, appointment_id, direction, amount_minor, reason, business_date) VALUES ($1,$2,$3,'barber_owes_salon',$4,'refund',$5)`,
      [tenant.id, a.staff_id, a.id, barberMinor, date],
    );
  }
  return receipt(db, tenant, access, a.id);
}
