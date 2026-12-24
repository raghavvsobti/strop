import { randomInt } from "node:crypto";
import { formatMoney, type GiftCard } from "@strop/domain";
import { PHONE } from "../auth.js";
import type { Access, Tenant } from "../context.js";
import { isShopSide, requireShopSide, requireUser } from "../context.js";
import { type Db, one } from "../db.js";
import { badRequest, conflict, forbidden, notFound } from "../errors.js";
import { addTenders, checkTenders, moneyLock, openDay, refuseRepeat, type TenderInput } from "./money.js";

// No 0/O, 1/I/L: codes are read out loud and typed by hand.
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function newCode(): string {
  const s = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

function cleanCode(code: string): string {
  const s = code.toUpperCase().replace(/[^0-9A-Z]/g, "");
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

const noCard = () => notFound("No gift card with that code");

/** Take money off a gift card. The balance never goes below zero. */
export async function redeemGift(db: Db, tenant: Tenant, code: string, amountMinor: number): Promise<string> {
  const card = await one<{ id: string; balance_minor: number }>(db, "SELECT id, balance_minor FROM gift_card WHERE code = $1 FOR UPDATE", [cleanCode(code)]);
  if (!card) throw noCard();
  if (card.balance_minor < amountMinor) {
    throw conflict("gift_card_low", `This gift card has ${formatMoney(card.balance_minor, tenant.currency)} left`);
  }
  await db.query("UPDATE gift_card SET balance_minor = balance_minor - $2 WHERE id = $1", [card.id, amountMinor]);
  return card.id;
}

export async function findGift(db: Db, access: Access, code: string): Promise<GiftCard> {
  requireUser(access);
  if (!isShopSide(access) && !access.staffId) throw forbidden();
  const c = await one<{ code: string; amount_minor: number; balance_minor: number; to_name: string }>(
    db, "SELECT code, amount_minor, balance_minor, to_name FROM gift_card WHERE code = $1", [cleanCode(code)],
  );
  if (!c) throw noCard();
  return { code: c.code, amountMinor: c.amount_minor, balanceMinor: c.balance_minor, toName: c.to_name };
}

export interface GiftInput {
  amountMinor: number;
  toName: string;
  toPhone?: string;
  message?: string;
  tenders: TenderInput[];
}

export async function sellGift(db: Db, tenant: Tenant, access: Access, input: GiftInput): Promise<GiftCard> {
  requireShopSide(access);
  if (input.toPhone && !PHONE.test(input.toPhone)) throw badRequest("invalid_phone", "Use the full number with country code, like +15551234567");
  if (input.tenders.some((t) => t.method === "gift_card")) throw badRequest("gift_for_gift", "A gift card cannot be paid for with a gift card");
  await moneyLock(db, tenant);
  const date = await openDay(db);
  const toName = input.toName.trim();
  await refuseRepeat(
    db,
    `SELECT 1 FROM gift_card g JOIN sale s ON s.id = g.sale_id
      WHERE g.amount_minor = $1 AND g.to_name = $2 AND g.to_phone IS NOT DISTINCT FROM $3 AND s.by_user = $4 AND s.at > now() - interval '5 seconds'`,
    [input.amountMinor, toName, input.toPhone ?? null, access.userId],
  );
  const tenders = checkTenders(tenant, input.tenders, input.amountMinor);
  const sale = await giftOrPackSale(db, tenant, access, { kind: "gift_card", totalMinor: input.amountMinor, name: "Gift card", date });
  let code = newCode();
  while (await one(db, "SELECT 1 FROM gift_card WHERE code = $1", [code])) code = newCode();
  await db.query(
    `INSERT INTO gift_card (tenant_id, code, amount_minor, balance_minor, to_name, to_phone, message, sale_id) VALUES ($1,$2,$3,$3,$4,$5,$6,$7)`,
    [tenant.id, code, input.amountMinor, toName, input.toPhone ?? null, input.message?.trim() ?? "", sale],
  );
  await addTenders(db, tenant, { saleId: sale, date }, tenders);
  return { code, amountMinor: input.amountMinor, balanceMinor: input.amountMinor, toName };
}

/** Packs and gift cards are money to the salon. In a one-man account the man is the salon. */
export async function giftOrPackSale(
  db: Db, tenant: Tenant, access: Access,
  s: { kind: "gift_card" | "pack"; totalMinor: number; name: string; date: string; customerId?: string },
): Promise<string> {
  const solo = tenant.kind === "solo" ? await one<{ id: string }>(db, "SELECT id FROM staff WHERE active ORDER BY sort LIMIT 1") : null;
  const id = (await one<{ id: string }>(
    db,
    `INSERT INTO sale (tenant_id, staff_id, customer_id, kind, total_minor, barber_minor, business_date, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [tenant.id, solo?.id ?? null, s.customerId ?? null, s.kind, s.totalMinor, solo ? s.totalMinor : 0, s.date, access.userId],
  ))!.id;
  await db.query("INSERT INTO sale_line (tenant_id, sale_id, name, qty, price_minor) VALUES ($1,$2,$3,1,$4)", [tenant.id, id, s.name, s.totalMinor]);
  return id;
}

export function giftText(tenant: Tenant, card: GiftCard, message?: string): string {
  const words = message?.trim() ? ` "${message.trim()}"` : "";
  return `${card.toName}, you have a gift card for ${tenant.name}: ${formatMoney(card.amountMinor, tenant.currency)}. Code ${card.code}.${words}`;
}
