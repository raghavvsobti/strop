import type { NotifyPrefs } from "@strop/domain";
import { DateTime } from "luxon";
import type pg from "pg";
import { PHONE } from "../auth.js";
import { config } from "../config.js";
import { type Db, many, one, withTx } from "../db.js";
import { AppError } from "../errors.js";
import { sendSms } from "../sms.js";
import { eraseDeleted, NOTIFY_DEFAULTS } from "./account.js";
import { mainBranch } from "./catalog.js";
import { clearOld } from "./sessions.js";

// ------------------------------------------------------------------ the queue

export interface Text {
  /** To an account. His phone and his choices apply. */
  userId?: string | null;
  /** To a number without an account. */
  phone?: string | null;
  /** What kind of text, for the records. */
  template: string;
  text: string;
  /** Which of the person's own switches must be on. Leave out for texts he asked for himself. */
  pref?: keyof NotifyPrefs;
  /** Send at night too: for someone standing in line, or an offer that runs out. */
  anytime?: boolean;
  /** Of no use after this moment: dropped instead of sent late. */
  expiresAt?: Date;
  /** Sent one time per salon, template and this key. */
  once?: string;
  appointmentId?: string;
}

/** Put a text in the queue, in the caller's transaction. The dispatcher sends it within a minute. False when `once` was already used. */
export async function queueText(db: Db, tenantId: string, t: Text, at?: Date): Promise<boolean> {
  const { userId, template, expiresAt, ...payload } = t;
  const r = await db.query(
    `INSERT INTO notification (tenant_id, user_id, channel, template, payload, send_at) VALUES ($1, $2, 'sms', $3, $4, coalesce($5, now()))
     ON CONFLICT DO NOTHING`,
    [tenantId, userId ?? null, template, JSON.stringify({ ...payload, expiresAt: expiresAt?.toISOString() }), at ?? null],
  );
  return r.rowCount === 1;
}

// ------------------------------------------------------------------ quiet hours

const QUIET_FROM = 21;
const QUIET_TO = 8;
const quiet = (t: DateTime) => t.hour >= QUIET_FROM || t.hour < QUIET_TO;
const morning = (t: DateTime) => (t.hour >= QUIET_FROM ? t.plus({ days: 1 }) : t).set({ hour: QUIET_TO, minute: 0, second: 0, millisecond: 0 });
const eveningBefore = (t: DateTime) => (t.hour < QUIET_TO ? t.minus({ days: 1 }) : t).set({ hour: QUIET_FROM - 1, minute: 30, second: 0, millisecond: 0 });

/** When the day-before text is due. A day ahead, or the evening before that when it would fall in the night. */
export function dayBeforeAt(start: DateTime): DateTime {
  const t = start.minus({ days: 1 });
  return quiet(t) ? eveningBefore(t) : t;
}

/** When the two-hour text is due. Early visits get it at 08:00, very late ones just before the quiet hours. */
export function twoHoursAt(start: DateTime): DateTime {
  const t = start.minus({ hours: 2 });
  if (!quiet(t)) return t;
  return t.hour < QUIET_TO ? morning(t) : eveningBefore(t);
}

// ------------------------------------------------------------------ what is due

interface Shop {
  id: string;
  name: string;
  slug: string;
  zone: string;
  address: string;
}

interface Visit {
  id: string;
  key: string;
  place: "salon" | "home";
  service_start: Date;
  created_at: Date;
  user_id: string;
  language: "en" | "ar";
  notify_prefs: Partial<NotifyPrefs>;
  staff: string;
}

const site = () => config.corsOrigins.find((o) => /^https:\/\//.test(o)) ?? null;
const link = (shop: Shop, path: string) => (site() ? `${site()}/s/${shop.slug}/${path}` : null);

const WORDS = {
  en: {
    dayBefore: (s: Shop, v: Visit, day: "today" | "tomorrow", at: string, url: string | null) =>
      `${s.name}: ${v.place === "home" ? `${v.staff} comes to you ${day} at ${at}` : `see you ${day} at ${at} with ${v.staff}`}. To move or cancel: ${url ?? "open the app"}.`,
    twoHours: (s: Shop, v: Visit, at: string) =>
      `${s.name}: ${v.place === "home" ? `${v.staff} comes to you at ${at}.` : `your visit with ${v.staff} is at ${at}.${s.address ? ` ${s.address}.` : ""}`}`,
    rate: (s: Shop, v: Visit, url: string | null) => `${s.name}: how was your visit with ${v.staff}? Rate it: ${url ?? "open the app"}.`,
  },
  ar: {
    dayBefore: (s: Shop, v: Visit, day: "today" | "tomorrow", at: string, url: string | null) => {
      const when = `${day === "today" ? "اليوم" : "غدا"} الساعة ${at}`;
      return `${s.name}: ${v.place === "home" ? `يأتي إليك ${v.staff} ${when}` : `موعدك مع ${v.staff} ${when}`}. للتغيير أو الإلغاء: ${url ?? "افتح التطبيق"}.`;
    },
    twoHours: (s: Shop, v: Visit, at: string) =>
      `${s.name}: ${v.place === "home" ? `يأتي إليك ${v.staff} الساعة ${at}.` : `موعدك مع ${v.staff} الساعة ${at}.${s.address ? ` ${s.address}.` : ""}`}`,
    rate: (s: Shop, v: Visit, url: string | null) => `${s.name}: كيف كانت زيارتك مع ${v.staff}؟ قيمها: ${url ?? "افتح التطبيق"}.`,
  },
};

/** One row per visit of someone with an account. People who booked together get one text, for the first seat. */
const VISITS = `
  SELECT a.id, coalesce(a.group_id, a.id)::text AS key, a.place, a.service_start, a.created_at,
         c.user_id, u.language, u.notify_prefs, s.display_name AS staff
    FROM appointment a
    JOIN customer c ON c.id = a.customer_id
    JOIN app_user u ON u.id = c.user_id AND u.deleted_at IS NULL AND u.phone IS NOT NULL
    JOIN staff s ON s.id = a.staff_id
   WHERE (a.group_id IS NULL OR NOT EXISTS (
           SELECT 1 FROM appointment g WHERE g.group_id = a.group_id AND g.status NOT IN ('held','cancelled','expired','declined','no_show')
              AND (g.service_start, g.id) < (a.service_start, a.id)))`;

/** Queue the reminders and rating texts that are due in one salon. Safe to run again and on two servers: each key goes in once. */
async function queueDue(db: Db, shop: Shop, now: DateTime): Promise<void> {
  if (quiet(now)) return;
  const wants = (v: Visit, key: keyof NotifyPrefs) => ({ ...NOTIFY_DEFAULTS, ...v.notify_prefs })[key];
  const add = (v: Visit, template: string, pref: keyof NotifyPrefs, once: string, text: string, expiresAt: DateTime) =>
    queueText(db, shop.id, { userId: v.user_id, template, pref, once, text, appointmentId: v.id, expiresAt: expiresAt.toJSDate() }, now.toJSDate());

  const coming = await many<Visit>(db, `${VISITS} AND a.status = 'booked' AND a.service_start > $1 AND a.service_start < $1::timestamptz + interval '40 hours'`, [now.toJSDate()]);
  for (const v of coming) {
    const start = DateTime.fromJSDate(v.service_start, { zone: shop.zone });
    const words = WORDS[v.language];
    const at = start.setLocale(v.language).toFormat("h:mm a");
    const booked = v.created_at.getTime();
    // A visit moved to another time gets its reminders again, for the new time.
    const once = `${v.key}:${start.toUTC().toFormat("yyyyMMddHHmm")}`;
    // Someone who booked after the reminder was due knows about his visit already.
    const dayBefore = dayBeforeAt(start);
    if (wants(v, "dayBefore") && now >= dayBefore && booked < +dayBefore && now < start.minus({ hours: 4 })) {
      const day = start.hasSame(now, "day") ? "today" : "tomorrow";
      await add(v, "day_before", "dayBefore", once, words.dayBefore(shop, v, day, at, link(shop, `visit/${v.id}`)), start.minus({ hours: 3 }));
    }
    const twoHours = twoHoursAt(start);
    if (wants(v, "twoHours") && now >= twoHours && booked < +twoHours && now < start.minus({ minutes: 30 })) {
      await add(v, "two_hours", "twoHours", once, words.twoHours(shop, v, at), start.minus({ minutes: 15 }));
    }
  }

  const done = await many<Visit>(
    db,
    `${VISITS} AND a.status = 'completed' AND a.service_end <= $1::timestamptz - interval '1 hour' AND a.service_end > $1::timestamptz - interval '24 hours'
       AND NOT EXISTS (SELECT 1 FROM review r WHERE r.appointment_id = a.id)`,
    [now.toJSDate()],
  );
  for (const v of done.filter((x) => wants(x, "rate"))) {
    await add(v, "rate_cut", "rate", v.key, WORDS[v.language].rate(shop, v, link(shop, `rate/${v.id}`)), now.plus({ hours: 12 }));
  }
}

// ------------------------------------------------------------------ sending

export type Send = (to: string, body: string) => Promise<void>;

interface Queued {
  id: string;
  user_id: string | null;
  template: string;
  payload: Partial<Omit<Text, "expiresAt">> & { to?: string; body?: string; expiresAt?: string; tries?: number };
  user_phone: string | null;
  notify_prefs: Partial<NotifyPrefs> | null;
  gone: boolean;
}

/** Walk-in line and waitlist offers (services/outreach.ts): the person is waiting for these now. */
const ANYTIME = ["text_line", "text_offer"];
const MAX_TRIES = 3;
/** Most texts one salon sends per round, so a large mailing does not hold up the others. */
const PER_ROUND = 60;

/** Take the next text and mark it sent before it goes out. A crash can lose one text; it never sends one twice. */
async function takeNext(db: Db, shop: Shop, now: DateTime): Promise<{ id: string; to: string; body: string; tries: number } | "skipped" | null> {
  const n = await one<Queued>(
    db,
    `SELECT n.id, n.user_id, n.template, n.payload, u.phone AS user_phone, u.notify_prefs, u.deleted_at IS NOT NULL AS gone
       FROM notification n LEFT JOIN app_user u ON u.id = n.user_id
      WHERE n.channel = 'sms' AND n.status = 'queued' AND n.send_at <= $1 ORDER BY n.send_at, n.id LIMIT 1 FOR UPDATE OF n SKIP LOCKED`,
    [now.toJSDate()],
  );
  if (!n) return null;
  const p = n.payload;
  const body = p.text ?? p.body;
  const to = n.user_phone ?? p.phone ?? p.to;
  const set = async (status: string, at: Date | null = null) => {
    await db.query("UPDATE notification SET status = $2, sent_at = $3 WHERE id = $1", [n.id, status, at]);
    return "skipped" as const;
  };
  if (!body || !to || !PHONE.test(to)) return set("failed");
  const off = p.pref && n.user_id && !{ ...NOTIFY_DEFAULTS, ...n.notify_prefs }[p.pref];
  if (n.gone || off || (p.expiresAt && Date.parse(p.expiresAt) <= now.toMillis())) return set("cancelled");
  if (n.template === "day_before" || n.template === "two_hours") {
    // Cancelled or moved since it was queued: say nothing about the old time.
    const a = await one<{ start: Date }>(db, "SELECT service_start AS start FROM appointment WHERE id = $1 AND status = 'booked'", [p.appointmentId]);
    if (!a || !p.once?.endsWith(DateTime.fromJSDate(a.start).toUTC().toFormat("yyyyMMddHHmm"))) return set("cancelled");
  }
  if (!p.anytime && !ANYTIME.includes(n.template) && quiet(now)) {
    await db.query("UPDATE notification SET send_at = $2 WHERE id = $1", [n.id, morning(now).toJSDate()]);
    return "skipped";
  }
  await set("sent", now.toJSDate());
  return { id: n.id, to, body, tries: p.tries ?? 0 };
}

async function runShop(pool: pg.Pool, tenantId: string, at: Date, send: Send): Promise<number> {
  const ctx = { tenantId, userId: null };
  const shop = await withTx(pool, ctx, async (db): Promise<Shop | null> => {
    const t = await one<{ name: string; slug: string }>(db, "SELECT name, slug::text FROM tenant WHERE id = $1 AND status = 'active'", [tenantId]);
    if (!t) return null;
    const b = await mainBranch(db);
    const s = { id: tenantId, ...t, zone: b.timezone, address: b.address };
    await queueDue(db, s, DateTime.fromJSDate(at, { zone: s.zone }));
    return s;
  });
  if (!shop) return 0;
  const now = DateTime.fromJSDate(at, { zone: shop.zone });
  let sent = 0;
  for (let i = 0; i < PER_ROUND; i++) {
    const next = await withTx(pool, ctx, (db) => takeNext(db, shop, now));
    if (!next) break;
    if (next === "skipped") continue;
    try {
      await send(next.to, next.body);
      sent++;
    } catch (e) {
      // Only when the provider surely did not send it. After a timeout nobody knows, so that one is not repeated.
      const again = e instanceof AppError && e.code === "sms_busy" && next.tries + 1 < MAX_TRIES;
      await withTx(pool, ctx, (db) =>
        db.query("UPDATE notification SET status = $2, sent_at = NULL, send_at = $3, payload = payload || $4 WHERE id = $1", [
          next.id,
          again ? "queued" : "failed",
          now.plus({ minutes: again ? 5 : 0 }).toJSDate(),
          JSON.stringify({ tries: next.tries + 1 }),
        ]),
      );
    }
  }
  return sent;
}

/** One round over every salon with something to send. Returns how many texts went out. */
export async function dispatchTexts(pool: pg.Pool, opts: { now?: Date; send?: Send; onError?: (e: unknown) => void } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const shops = (await pool.query("SELECT tenant_id FROM salons_with_texts($1)", [now])).rows as { tenant_id: string }[];
  let sent = 0;
  for (const s of shops) {
    // One salon with a problem does not stop the texts of the others.
    try {
      sent += await runShop(pool, s.tenant_id, now, opts.send ?? sendSms);
    } catch (e) {
      if (!opts.onError) throw e;
      opts.onError(e);
    }
  }
  return sent;
}

/** Texts every minute; once an hour also old codes and accounts deleted 30 days ago. Returns a stop function that waits for the current round. */
export function startTexts(pool: pg.Pool, onError: (e: unknown) => void): () => Promise<void> {
  let round = 0;
  let running: Promise<void> | null = null;
  const tick = () => {
    if (running) return;
    const hourly = round++ % 60 === 0;
    running = (async () => {
      await dispatchTexts(pool, { onError });
      if (hourly) {
        await clearOld(pool);
        await eraseDeleted(pool);
      }
    })()
      .catch(onError)
      .finally(() => {
        running = null;
      });
  };
  const timer = setInterval(tick, 60_000);
  tick();
  return async () => {
    clearInterval(timer);
    await running;
  };
}
