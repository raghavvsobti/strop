import { formatMoney, localDate, type TenderMethod } from "@strop/domain";
import type { Tenant } from "../context.js";
import { type Db, one } from "../db.js";
import { badRequest, conflict } from "../errors.js";
import { mainBranch } from "./catalog.js";
import { redeemGift } from "./gifts.js";

export interface TenderInput {
  method: TenderMethod;
  amountMinor: number;
  giftCode?: string;
}

/**
 * One money write at a time per salon, until the transaction ends. Always the FIRST lock taken,
 * before any row lock, so two writes never wait for each other.
 */
export async function moneyLock(db: Db, tenant: Tenant): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('closeout-money:' || $1, 0))", [tenant.id]);
}

export async function isClosed(db: Db, date: string): Promise<boolean> {
  return !!(await one(db, "SELECT 1 FROM day_close WHERE date = $1 AND reopened_at IS NULL", [date]));
}

/** The salon's local day that money coming in now belongs to. Refuses when that day is closed. Call after moneyLock. */
export async function openDay(db: Db): Promise<string> {
  const date = localDate(Date.now(), (await mainBranch(db)).timezone);
  if (await isClosed(db, date)) throw conflict("day_closed", "Today is already closed. Reopen the day to take or return money.");
  return date;
}

/** Drop empty lines and check that the rest is exactly what is due. */
export function checkTenders(tenant: Tenant, tenders: TenderInput[], dueMinor: number): TenderInput[] {
  const used = tenders.filter((t) => t.amountMinor !== 0);
  for (const t of used) {
    if (!Number.isSafeInteger(t.amountMinor) || t.amountMinor < 0) throw badRequest("invalid_amount", "Each payment must be more than zero");
    if (t.method === "gift_card" && !t.giftCode) throw badRequest("gift_code_required", "Add the code of the gift card");
  }
  const got = used.reduce((n, t) => n + t.amountMinor, 0);
  if (got !== dueMinor) {
    throw badRequest("tenders_mismatch", `${formatMoney(dueMinor, tenant.currency)} is due, but the payments add up to ${formatMoney(got, tenant.currency)}`);
  }
  return used;
}

/** Write one row per payment method and take gift card money off its card. */
export async function addTenders(
  db: Db,
  tenant: Tenant,
  to: { appointmentId?: string; saleId?: string; date: string; collectedBy?: "salon" | "barber" },
  tenders: TenderInput[],
): Promise<void> {
  for (const t of tenders) {
    const gift = t.method === "gift_card" ? await redeemGift(db, tenant, t.giftCode!, t.amountMinor) : null;
    await db.query(
      `INSERT INTO tender (tenant_id, appointment_id, sale_id, method, amount_minor, collected_by, gift_card_id, business_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      // Gift card money already sits with the salon, whoever holds the rest.
      [tenant.id, to.appointmentId ?? null, to.saleId ?? null, t.method, t.amountMinor, gift ? "salon" : (to.collectedBy ?? "salon"), gift, to.date],
    );
  }
}

/** A second identical write within a few seconds is a double tap, not a new one. `sql` finds the first. */
export async function refuseRepeat(db: Db, sql: string, params: unknown[]): Promise<void> {
  if (await one(db, sql, params)) throw conflict("just_recorded", "This was just recorded. Wait a few seconds if you want to do it again.");
}
