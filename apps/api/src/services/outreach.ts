import type { DueCustomer, Gaps } from "@strop/domain";
import { DateTime } from "luxon";
import type pg from "pg";
import { PHONE } from "../auth.js";
import { config, smsReady } from "../config.js";
import type { Access, Tenant } from "../context.js";
import { isShopSide, requireGrant, requireUser } from "../context.js";
import { type Db, many, withTx } from "../db.js";
import { badRequest, conflict, forbidden } from "../errors.js";
import { sendSms } from "../sms.js";
import { lockBook } from "./booking.js";
import { mainBranch } from "./catalog.js";

// ------------------------------------------------------------------ texts

/**
 * Queue a text inside the current transaction. It is sent after the commit, so a rolled back
 * booking never texts anyone, and a slow text service never holds a booking open.
 */
export async function queueText(db: Db, tenant: Tenant, kind: "line" | "offer" | "outreach", to: string | null, body: string, userId: string | null = null, extra: { expiresAt?: string; pref?: "news" } = {}) {
  if (!to || !PHONE.test(to)) return;
  await db.query("INSERT INTO notification (tenant_id, user_id, channel, template, payload) VALUES ($1, $2, 'sms', $3, $4)", [
    tenant.id,
    userId,
    `text_${kind}`,
    JSON.stringify({ to, body, ...extra }),
  ]);
}

/**
 * Send this salon's line and offer texts now: someone is waiting for them, day or night.
 * Everything else, outreach too, goes out with services/reminders.ts, which keeps quiet at night.
 * Each text is claimed before it is sent, so none goes out twice.
 */
export async function sendQueuedTexts(pool: pg.Pool, tenantId: string): Promise<number> {
  const ctx = { tenantId, userId: null };
  const claimed = await withTx(pool, ctx, (db) =>
    many<{ id: string; payload: { to: string; body: string } }>(
      db,
      `UPDATE notification SET status = 'sent', sent_at = now() WHERE id IN (
         SELECT id FROM notification WHERE status = 'queued' AND channel = 'sms' AND template IN ('text_line', 'text_offer') AND send_at <= now()
            AND coalesce((payload ->> 'expiresAt')::timestamptz > now(), true)
          ORDER BY send_at LIMIT 50 FOR UPDATE SKIP LOCKED) RETURNING id, payload`,
    ),
  );
  const failed: string[] = [];
  for (const t of claimed) await sendSms(t.payload.to, t.payload.body).catch(() => failed.push(t.id));
  if (failed.length) {
    await withTx(pool, ctx, (db) => db.query("UPDATE notification SET status = 'failed', sent_at = NULL WHERE id = ANY($1)", [failed]));
  }
  return claimed.length - failed.length;
}

// ------------------------------------------------------------------ who is due (pure)

const DAY_MS = 86_400_000;
/** Nobody hears from a salon more often than this. */
export const MAX_TEXTS = 2;
export const TEXT_WINDOW_DAYS = 30;
/** Not seen for this long: no longer "due", but gone quiet. */
export const LAPSED_DAYS = 90;

export interface VisitHistory {
  customerId: string;
  name: string;
  /** Completed visits, any order. */
  visits: { at: number; staffId: string }[];
  /** Has something booked from now on. */
  hasNext: boolean;
}
export interface Regular {
  customerId: string;
  name: string;
  /** The barber he sits with most; the latest one on a tie. */
  staffId: string;
  daysSince: number;
  usualDays: number;
  state: "due" | "lapsed" | "ok";
}

/** A regular came on two or more days. He is due once his own usual gap has passed and nothing is booked. */
export function regularOf(h: VisitHistory, now: number): Regular | null {
  const visits = [...h.visits].sort((a, b) => a.at - b.at);
  const last = visits.at(-1);
  if (!last) return null;
  const count = new Map<string, number>();
  for (const v of visits) count.set(v.staffId, (count.get(v.staffId) ?? 0) + 1);
  let staffId = last.staffId;
  for (const [id, n] of count) if (n > count.get(staffId)!) staffId = id;
  const daysSince = Math.floor((now - last.at) / DAY_MS);
  const gaps: number[] = [];
  for (let i = 1; i < visits.length; i++) {
    const g = Math.round((visits[i]!.at - visits[i - 1]!.at) / DAY_MS);
    if (g >= 1) gaps.push(g);
  }
  gaps.sort((a, b) => a - b);
  // Fewer than seven days apart is a repair or a family visit, not a rhythm.
  const usualDays = gaps.length ? Math.max(7, gaps[Math.floor(gaps.length / 2)]!) : 0;
  const state = h.hasNext ? "ok" : daysSince >= Math.max(LAPSED_DAYS, usualDays) ? "lapsed" : usualDays > 0 && daysSince >= usualDays ? "due" : "ok";
  return { customerId: h.customerId, name: h.name, staffId, daysSince, usualDays, state };
}

// ------------------------------------------------------------------ audiences

interface Contact {
  id: string;
  user_id: string | null;
  phone: string | null;
  news: boolean;
  texts: number;
}

async function contacts(db: Db, customerIds: string[], now: number): Promise<Map<string, Contact>> {
  const rows = await many<Contact>(
    db,
    `SELECT c.id, c.user_id, coalesce(u.phone, c.phone) AS phone,
            coalesce((u.notify_prefs ->> 'news')::boolean AND u.deleted_at IS NULL, false) AS news,
            (SELECT count(*)::int FROM outreach o WHERE o.customer_id = c.id AND o.sent_at > $2) AS texts
       FROM customer c LEFT JOIN app_user u ON u.id = c.user_id WHERE c.id = ANY($1)`,
    [customerIds, new Date(now - TEXT_WINDOW_DAYS * DAY_MS)],
  );
  return new Map(rows.map((r) => [r.id, r]));
}

type Block = "noConsent" | "noPhone" | "tooSoon" | null;
/** Joining the waitlist for that day is a yes to texts about that day. */
function blockedBy(c: Contact | undefined, onWaitlist: boolean): Block {
  if (!c || (!c.news && !onWaitlist)) return "noConsent";
  if (!c.phone || !PHONE.test(c.phone)) return "noPhone";
  return c.texts >= MAX_TEXTS ? "tooSoon" : null;
}

export async function regulars(db: Db, now: number): Promise<Regular[]> {
  const rows = await many<{ id: string; name: string; visits: { at: string; staffId: string }[]; next: boolean }>(
    db,
    `SELECT c.id, c.name,
            json_agg(json_build_object('at', a.service_start, 'staffId', a.staff_id) ORDER BY a.service_start) AS visits,
            EXISTS (SELECT 1 FROM appointment n WHERE n.customer_id = c.id AND n.service_end > $1
                       AND n.status IN ('requested','booked','checked_in','in_chair')) AS next
       FROM customer c JOIN appointment a ON a.customer_id = c.id AND a.status = 'completed' AND a.service_start <= $1
       LEFT JOIN app_user u ON u.id = c.user_id
      WHERE u.deleted_at IS NULL
      GROUP BY c.id, c.name`,
    [new Date(now)],
  );
  return rows
    .map((r) => regularOf({ customerId: r.id, name: r.name, visits: r.visits.map((v) => ({ at: Date.parse(v.at), staffId: v.staffId })), hasNext: r.next }, now))
    .filter((r): r is Regular => r !== null);
}

/** S GET /due. A barber sees his own regulars, the shop sees everyone's or one barber's. */
export async function dueList(db: Db, access: Access, staffId: string | undefined, now = Date.now()): Promise<{ due: DueCustomer[] }> {
  requireUser(access);
  if (!isShopSide(access)) {
    if (!access.staffId || (staffId && staffId !== access.staffId)) throw forbidden();
    staffId = access.staffId;
  }
  const due = (await regulars(db, now)).filter((r) => r.state === "due" && (!staffId || r.staffId === staffId));
  const who = await contacts(db, due.map((d) => d.customerId), now);
  return {
    due: due
      .sort((a, b) => b.daysSince - b.usualDays - (a.daysSince - a.usualDays))
      .map((d) => ({
        customerId: d.customerId,
        name: d.name,
        weeksSince: Math.floor(d.daysSince / 7),
        usualWeeks: Math.max(1, Math.round(d.usualDays / 7)),
        staffId: d.staffId,
        canText: blockedBy(who.get(d.customerId), false) === null,
      })),
  };
}

export type Audience = "due" | "waitlist" | "lapsed";

async function members(db: Db, audience: Audience, regular: Regular[], date: string | undefined, staffId: string | undefined): Promise<string[]> {
  if (audience === "waitlist") {
    if (!date) return [];
    const rows = await many<{ customer_id: string }>(
      db,
      `SELECT DISTINCT w.customer_id FROM waitlist_entry w JOIN app_user u ON u.id = w.user_id AND u.deleted_at IS NULL
        WHERE w.date = $1 AND w.status IN ('waiting', 'offered') AND ($2::uuid IS NULL OR w.staff_id = $2 OR w.staff_id IS NULL OR w.any_staff)`,
      [date, staffId ?? null],
    );
    return rows.map((r) => r.customer_id);
  }
  return regular.filter((r) => r.state === audience && (!staffId || r.staffId === staffId)).map((r) => r.customerId);
}

export async function audienceCounts(db: Db, date: string, now: number): Promise<Gaps["audience"]> {
  const regular = await regulars(db, now);
  const out: Gaps["audience"] = [];
  for (const key of ["due", "waitlist", "lapsed"] as const) {
    const list = await members(db, key, regular, date, undefined);
    const who = await contacts(db, list, now);
    out.push({ key, count: list.length, canText: list.filter((id) => blockedBy(who.get(id), key === "waitlist") === null).length });
  }
  return out;
}

export interface OutreachInput {
  date?: string;
  audiences: Audience[];
  staffId?: string;
  customerIds?: string[];
  text: string;
  preview: boolean;
}

/** Text people about free times. The server decides who may get it: news on or on the waitlist, and twice in 30 days at most. */
export async function outreach(db: Db, tenant: Tenant, access: Access, input: OutreachInput, now = Date.now()) {
  const userId = requireUser(access);
  if (!isShopSide(access)) {
    const own = access.staffId !== null && input.staffId === access.staffId;
    if (!own || input.audiences.some((a) => a !== "due")) throw forbidden("You can text your own customers who are due");
  } else requireGrant(access, "outreach");
  const text = input.text.trim();
  if (!text) throw badRequest("text_required", "Write the message first");
  if (input.date) {
    const branch = await mainBranch(db);
    if (input.date < DateTime.fromMillis(now, { zone: branch.timezone }).toISODate()!) throw badRequest("past_date", "Pick today or a later day");
  } else if (input.audiences.includes("waitlist")) throw badRequest("date_required", "Pick the day the waitlist is for");
  if (!input.preview && config.isProd && !smsReady()) throw conflict("texts_off", "Texting is not set up yet, so nothing was sent");
  await lockBook(db); // two sends at once cannot pass the monthly limit

  const regular = await regulars(db, now);
  const only = input.customerIds ? new Set(input.customerIds) : null;
  const people = new Map<string, Audience>();
  // Waitlist first: it is the audience that said yes to this day.
  for (const a of (["waitlist", "due", "lapsed"] as const).filter((x) => input.audiences.includes(x))) {
    for (const id of await members(db, a, regular, input.date, input.staffId)) if ((!only || only.has(id)) && !people.has(id)) people.set(id, a);
  }
  const who = await contacts(db, [...people.keys()], now);
  const skipped = { noConsent: 0, tooSoon: 0, noPhone: 0 };
  const body = text.toLowerCase().includes(tenant.name.toLowerCase()) ? text : `${tenant.name}: ${text}`;
  let willSend = 0;
  for (const [id, audience] of people) {
    const c = who.get(id);
    const block = blockedBy(c, audience === "waitlist");
    if (block) {
      skipped[block]++;
      continue;
    }
    willSend++;
    if (input.preview) continue;
    await db.query("INSERT INTO outreach (tenant_id, customer_id, audience, body, sent_by, sent_at) VALUES ($1,$2,$3,$4,$5,$6)", [
      tenant.id, id, audience, body, userId, new Date(now),
    ]);
    // He may switch news off before a text that waits for the morning goes out. The waitlist is its own yes.
    await queueText(db, tenant, "outreach", c!.phone, body, c!.user_id, audience === "waitlist" ? {} : { pref: "news" });
  }
  return { willSend, sent: input.preview ? 0 : willSend, skipped };
}
