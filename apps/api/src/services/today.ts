import { type Gaps, type Interval, intersect, MINUTE, type Need, normalize, type ShopToday, subtract, totalMinutes } from "@strop/domain";
import { DateTime } from "luxon";
import type { Access, Tenant } from "../context.js";
import { hasGrant, isManager, requireGrant, requireShopSide } from "../context.js";
import { type Db, many, one } from "../db.js";
import { type DayChair, freeFromNow, loadFloor, remainingWork, shortName } from "./line.js";
import { audienceCounts, regulars } from "./outreach.js";
import { passOnExpired } from "./waitlist.js";

/** An empty hour is worth filling. Shorter holes are breathing space. */
export const GAP_MIN = 60;
const FILL_MIN = 30;

const iso = (i: Interval) => ({ start: new Date(i.start).toISOString(), end: new Date(i.end).toISOString() });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Holes of at least `minutes` in a barber's working day. */
export function gapsIn(working: readonly Interval[], busy: readonly Interval[], minutes: number, from = 0): Interval[] {
  return subtract(intersect(working, [{ start: from, end: Number.MAX_SAFE_INTEGER }]), busy).filter((g) => g.end - g.start >= minutes * MINUTE);
}

function chairNow(c: DayChair, now: number): ShopToday["chairs"][number] {
  const work = remainingWork(c.visits, now);
  const sitting = c.visits.find((v) => v.status === "in_chair");
  const shift = c.working.find((w) => w.start <= now && now < w.end);
  const elsewhere = c.elsewhere.find((b) => b.start <= now && now < b.end);
  const next = [...work, ...c.elsewhere].map((w) => w.start).filter((s) => s > now).sort((a, b) => a - b)[0];
  const until = sitting ? work.find((w) => w.id === sitting.id)!.end : elsewhere ? elsewhere.end : shift ? Math.min(next ?? shift.end, shift.end) : null;
  return {
    staffId: c.staffId,
    name: c.name,
    state: sitting ? "busy" : elsewhere || !shift ? "off" : "free",
    until: until === null ? null : new Date(until).toISOString(),
    done: c.visits.filter((v) => v.status === "completed").length,
    busy: c.visits.map((v) => ({ ...iso(v), status: v.status })),
    working: c.working.map(iso),
  };
}

/** S GET /today */
export async function shopToday(db: Db, tenant: Tenant, access: Access, now = Date.now()): Promise<ShopToday> {
  requireShopSide(access);
  await passOnExpired(db, tenant, now);
  const zone = (await one<{ timezone: string }>(db, "SELECT timezone FROM branch ORDER BY name LIMIT 1"))!.timezone;
  const today = DateTime.fromMillis(now, { zone });
  const date = today.toISODate()!;
  const floor = await loadFloor(db, date);
  const visits = floor.chairs.flatMap((c) => c.visits.map((v) => ({ ...v, staffName: c.name })));
  const clock = (ms: number) => DateTime.fromMillis(ms, { zone }).toFormat("h:mm");
  const day = (d: string) => DateTime.fromISO(d, { zone }).toFormat("d LLL");

  let takenMinor: number | null = null;
  let expectedMinor: number | null = null;
  let lastWeekByNowMinor: number | null = null;
  if (hasGrant(access, "reports")) {
    // Gift cards were paid for when they were bought. Money given back is a negative row. Same sum as the day sheet.
    const taken = async (d: string, by: Date) =>
      (await one<{ n: number }>(db, "SELECT coalesce(sum(amount_minor), 0)::bigint AS n FROM tender WHERE business_date = $1 AND at <= $2 AND method <> 'gift_card'", [d, by]))!.n;
    takenMinor = await taken(date, new Date(now + MINUTE));
    const open = visits.filter((v) => ["requested", "booked", "checked_in", "in_chair"].includes(v.status) || (v.status === "completed" && !v.paid));
    expectedMinor = takenMinor + open.reduce((n, v) => n + v.totalMinor, 0);
    const back = today.minus({ weeks: 1 });
    lastWeekByNowMinor = await taken(back.toISODate()!, back.toJSDate());
  }

  const needs: Need[] = [];
  const push = (kind: Need["kind"], title: string, detail: string, refId: string | null, figure: string) => needs.push({ kind, title, detail, refId, figure });

  // Someone's safety first, then people waiting, then money, then the rest.
  for (const v of visits.filter((x) => x.place === "home" && x.arrivedAt && !x.leftAt)) {
    const due = v.arrivedAt!.getTime() + (v.end - v.start);
    if (now > due + 10 * MINUTE) push("home_check", `Is ${v.staffName} fine?`, `Inside since ${clock(v.arrivedAt!.getTime())}, should be out by ${clock(due)}`, v.id, clock(due));
  }
  for (const v of visits.filter((x) => x.status === "booked" && now - x.start >= 5 * MINUTE)) {
    push("late", `${shortName(v.person)} has not arrived`, `Booked for ${clock(v.start)} with ${v.staffName}`, v.id, plural(Math.floor((now - v.start) / MINUTE), "min", "min"));
  }
  for (const v of visits.filter((x) => x.status === "completed" && !x.paid && now - x.end >= 5 * MINUTE)) {
    push("unpaid", `${shortName(v.person)} has not paid`, `Done with ${v.staffName}`, v.id, clock(v.start));
  }
  const soon = visits.filter((x) => x.status === "booked" && x.source !== "walk_in" && !x.confirmedAt && x.start > now && x.start - now <= 120 * MINUTE);
  if (soon.length) {
    const history = await many<{ customer_id: string; missed: number; done: number }>(
      db,
      `SELECT customer_id, count(*) FILTER (WHERE status = 'no_show')::int AS missed, count(*) FILTER (WHERE status = 'completed')::int AS done
         FROM appointment WHERE customer_id = ANY($1) GROUP BY customer_id`,
      [soon.map((s) => s.customerId)],
    );
    // Regulars who always come need no chasing.
    for (const v of soon) {
      const h = history.find((x) => x.customer_id === v.customerId);
      if (!h || h.missed > 0 || h.done === 0) {
        push("unconfirmed", `${shortName(v.person)} has not confirmed`, h?.missed ? `Missed ${plural(h.missed, "visit")} before` : "First visit here", v.id, clock(v.start));
      }
    }
  }
  const empty = floor.chairs.map((c) => ({ c, gaps: freeFromNow(c, now).filter((g) => g.end - g.start >= GAP_MIN * MINUTE) })).filter((x) => x.gaps.length);
  if (empty.length) {
    const due = (await regulars(db, now)).filter((r) => r.state === "due").length;
    const first = empty[0]!;
    const g = first.gaps[0]!;
    push(
      "gap",
      empty.length === 1 ? `${first.c.name} is free, ${clock(g.start)} to ${clock(g.end)}` : `${empty.length} chairs have an empty hour`,
      due ? `${plural(due, "regular")} ${due === 1 ? "is" : "are"} due a cut` : empty.map((x) => x.c.name).join(", "),
      date,
      String(empty.length),
    );
  }
  if (isManager(access)) {
    const low = await many<{ id: string; rating_service: number; staff: string; comment: string }>(
      db,
      `SELECT r.id, r.rating_service, s.display_name AS staff, r.comment FROM review r JOIN staff s ON s.id = r.staff_id
        WHERE r.rating_service < 4 AND r.reply_salon IS NULL AND r.reply_staff IS NULL AND r.status = 'visible' AND r.created_at > $1
        ORDER BY r.created_at DESC`,
      [today.minus({ days: 30 }).toJSDate()],
    );
    if (low.length === 1) push("review", `A ${low[0]!.rating_service}-star review`, `About ${low[0]!.staff}${low[0]!.comment ? `: ${low[0]!.comment.slice(0, 80)}` : ""}`, low[0]!.id, "1");
    else if (low.length) push("review", `${low.length} low reviews to answer`, `About ${[...new Set(low.map((l) => l.staff))].join(", ")}`, low[0]!.id, String(low.length));
  }
  if (hasGrant(access, "team")) {
    const asks = await many<{ id: string; name: string; d0: string; d1: string }>(
      db,
      `SELECT t.id, s.display_name AS name, to_char(lower(t.period) AT TIME ZONE $1, 'YYYY-MM-DD') AS d0,
              to_char((upper(t.period) - interval '1 second') AT TIME ZONE $1, 'YYYY-MM-DD') AS d1
         FROM time_off t JOIN staff s ON s.id = t.staff_id WHERE t.status = 'requested' AND upper(t.period) > $2 ORDER BY lower(t.period)`,
      [zone, new Date(now)],
    );
    for (const a of asks) push("time_off", `${a.name} asks for time off`, a.d0 === a.d1 ? day(a.d0) : `${day(a.d0)} to ${day(a.d1)}`, a.id, day(a.d0));
  }
  if (hasGrant(access, "closing")) {
    const missed = await one<{ d: string }>(
      db,
      `SELECT max(t.business_date) AS d FROM tender t WHERE t.business_date < $1::date AND t.business_date >= $1::date - 7
          AND NOT EXISTS (SELECT 1 FROM day_close c WHERE c.date = t.business_date AND c.reopened_at IS NULL)`,
      [date],
    );
    if (missed?.d) push("not_closed", `${DateTime.fromISO(missed.d, { zone }).toFormat("cccc")} was not closed`, "Count the drawer and sign", missed.d, day(missed.d));
  }
  const stock = await many<{ id: string; name: string; stock: number }>(db, "SELECT id, name, stock FROM product WHERE active AND stock <= reorder_at AND reorder_at > 0 ORDER BY stock, name");
  if (stock.length === 1) push("low_stock", `${stock[0]!.name} is running low`, `${stock[0]!.stock} left`, stock[0]!.id, String(stock[0]!.stock));
  else if (stock.length) push("low_stock", `${stock.length} products are running low`, stock.map((s) => s.name).join(", "), null, String(stock.length));

  return {
    date,
    now: new Date(now).toISOString(),
    takenMinor,
    expectedMinor,
    lastWeekByNowMinor,
    visitsDone: visits.filter((v) => v.status === "completed").length,
    closed: !!(await one(db, "SELECT 1 FROM day_close WHERE date = $1 AND reopened_at IS NULL", [date])),
    needs,
    chairs: floor.chairs.map((c) => chairNow(c, now)),
  };
}

/** S GET /gaps: open time still worth filling on one day, and who could be asked. */
export async function gaps(db: Db, tenant: Tenant, access: Access, date: string | undefined, now = Date.now()): Promise<Gaps> {
  requireGrant(access, "outreach");
  await passOnExpired(db, tenant, now);
  const zone = (await one<{ timezone: string }>(db, "SELECT timezone FROM branch ORDER BY name LIMIT 1"))!.timezone;
  const today = DateTime.fromMillis(now, { zone });
  const floor = await loadFloor(db, date ?? today.toISODate()!);
  const chairs = floor.chairs
    .filter((c) => c.working.length)
    .map((c) => {
      const live = c.visits.filter((v) => v.status !== "no_show").map((v) => v.blocked);
      const busy = normalize([...live, ...c.elsewhere]);
      return { c, busy, gaps: gapsIn(c.working, busy, FILL_MIN, now) };
    });
  const day = DateTime.fromISO(floor.date, { zone });
  const diff = Math.round(day.diff(today.startOf("day"), "days").days);
  const when = diff === 0 ? "today" : diff === 1 ? "tomorrow" : `on ${day.toFormat("cccc d LLL")}`;
  // Real openings only: the next quarter hour inside each gap.
  const quarter = (ms: number) => Math.ceil(ms / (15 * MINUTE)) * 15 * MINUTE;
  const offers = chairs
    .flatMap((x) => x.gaps.map((g) => ({ name: x.c.name, at: quarter(g.start), end: g.end })))
    .filter((o) => o.end - o.at >= FILL_MIN * MINUTE)
    .sort((a, b) => a.at - b.at)
    .slice(0, 3)
    .map((o) => `${o.name} at ${DateTime.fromMillis(o.at, { zone }).toFormat("h:mm")}`);
  return {
    date: floor.date,
    emptyMin: chairs.reduce((n, x) => n + totalMinutes(x.gaps), 0),
    chairs: chairs.map((x) => ({ staffId: x.c.staffId, name: x.c.name, working: x.c.working.map(iso), busy: x.busy.map(iso), gaps: x.gaps.map(iso) })),
    audience: await audienceCounts(db, floor.date, now),
    suggestedText: offers.length ? `${tenant.name} has time ${when}: ${offers.join(", ")}. Book in the app.` : "",
  };
}
