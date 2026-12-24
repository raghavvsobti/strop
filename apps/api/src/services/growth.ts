import { type Agreement, freeIntervals, type Growth, type Interval, intersect, localDate, MINUTE, totalMinutes } from "@strop/domain";
import { DateTime } from "luxon";
import type { Access, Tenant } from "../context.js";
import { hasGrant, requireGrant, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { forbidden, notFound } from "../errors.js";
import { closures, loadStaff, mainBranch, openingHours, staffSchedule } from "./catalog.js";
import { shortName } from "./line.js";

/** A visit that starts within five minutes of its time counts as on time. */
export const ON_TIME_MIN = 5;

type Metric = "cut" | "beard" | "service" | "returning" | "booked" | "onTime";
const METRICS: Metric[] = ["cut", "beard", "service", "returning", "booked", "onTime"];

export interface GrowthVisit {
  staffId: string;
  start: number;
  end: number;
  status: string;
  walkIn: boolean;
  startedAt: number | null;
  returning: boolean;
  cut: number | null;
  beard: number | null;
  service: number | null;
}

const mean = (v: (number | null)[]) => {
  const x = v.filter((n): n is number => n !== null);
  return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null;
};
const round = (n: number | null, d: number) => (n === null ? null : Math.round(n * 10 ** d) / 10 ** d);

export function median(values: (number | null)[]): number | null {
  const v = values.filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

/** Null means nothing to measure. It is never shown as zero. */
export function measure(visits: readonly GrowthVisit[], workingMin: number): Record<Metric, number | null> & { visits: number } {
  const done = visits.filter((v) => v.status === "completed");
  const bookedMin = visits.filter((v) => v.status !== "no_show").reduce((n, v) => n + (v.end - v.start) / MINUTE, 0);
  const timed = done.filter((v) => !v.walkIn && v.startedAt !== null);
  return {
    cut: round(mean(done.map((v) => v.cut)), 1),
    beard: round(mean(done.map((v) => v.beard)), 1),
    service: round(mean(done.map((v) => v.service)), 1),
    returning: done.length ? round(done.filter((v) => v.returning).length / done.length, 2) : null,
    booked: workingMin > 0 ? round(Math.min(1, bookedMin / workingMin), 2) : null,
    onTime: timed.length ? round(timed.filter((v) => v.startedAt! <= v.start + ON_TIME_MIN * MINUTE).length / timed.length, 2) : null,
    visits: done.length,
  };
}

const VISITS = `SELECT a.staff_id, a.service_start, a.service_end, a.status, a.source, a.started_at, r.rating_cut, r.rating_beard, r.rating_service,
    EXISTS (SELECT 1 FROM appointment b WHERE b.customer_id = a.customer_id AND b.staff_id = a.staff_id AND b.status = 'completed'
              AND b.service_start < a.service_start) AS returning
  FROM appointment a LEFT JOIN review r ON r.appointment_id = a.id
 WHERE a.service_start >= $1 AND a.service_start < $2 AND a.status IN ('booked','checked_in','in_chair','completed','no_show')`;

async function loadVisits(db: Db, from: Date, to: Date): Promise<GrowthVisit[]> {
  return (await many<Record<string, any>>(db, VISITS, [from, to])).map((r) => ({
    staffId: r.staff_id, start: r.service_start.getTime(), end: r.service_end.getTime(), status: r.status, walkIn: r.source === "walk_in",
    startedAt: r.started_at?.getTime() ?? null, returning: r.returning, cut: r.rating_cut, beard: r.rating_beard, service: r.rating_service,
  }));
}

/** Working time per barber and day between two local days. */
async function workingDays(db: Db, start: DateTime, end: DateTime): Promise<{ staffId: string; date: DateTime; working: Interval[] }[]> {
  const branch = await mainBranch(db);
  const hours = await openingHours(db, branch.id);
  const closed = await closures(db, branch.id, start.toJSDate(), end.toJSDate());
  const out = [];
  for (const s of await loadStaff(db, branch.id)) {
    const sched = await staffSchedule(db, s.id, start.toJSDate(), end.toJSDate());
    for (let d = start; d < end; d = d.plus({ days: 1 })) {
      const working = freeIntervals({
        date: d.toISODate()!, timezone: branch.timezone, openingHours: hours, closures: closed, shifts: sched.shifts, shiftOverrides: sched.overrides,
        timeOff: sched.timeOff, durationMin: 1, now: 0,
      });
      if (working.length) out.push({ staffId: s.id, date: d, working });
    }
  }
  return out;
}

async function agreementsOf(db: Db, staffId: string): Promise<Agreement[]> {
  return many<Agreement>(db, "SELECT id, text, due, done FROM agreement WHERE staff_id = $1 ORDER BY done, due NULLS LAST, created_at", [staffId]);
}

/** S GET /staff/:id/growth: the same page for the owner and for the barber himself. */
export async function growth(db: Db, access: Access, staffId: string, weeks: number, now = Date.now()): Promise<Growth> {
  requireUser(access);
  if (!hasGrant(access, "evaluation") && access.staffId !== staffId) throw forbidden();
  const s = await one<{ display_name: string }>(db, "SELECT display_name FROM staff WHERE id = $1", [staffId]);
  if (!s) throw notFound("Barber not found");
  const zone = (await mainBranch(db)).timezone;
  const today = DateTime.fromMillis(now, { zone }).startOf("day");
  const first = today.startOf("week").minus({ weeks: weeks - 1 });
  const end = today.plus({ days: 1 });
  const visits = await loadVisits(db, first.toJSDate(), end.toJSDate());
  const days = await workingDays(db, first, end);
  const minutes = (id: string, from: number, to: number) =>
    days.filter((d) => d.staffId === id && d.date.toMillis() >= from && d.date.toMillis() < to).reduce((n, d) => n + totalMinutes(d.working), 0);
  // Weeks before a barber's first visit here were not empty, he was not here.
  const began = await many<{ staff_id: string; first: Date }>(db, "SELECT staff_id, min(service_start) AS first FROM appointment GROUP BY staff_id");
  const beganAt = (id: string) => DateTime.fromJSDate(began.find((b) => b.staff_id === id)?.first ?? end.toJSDate(), { zone }).startOf("day").toMillis();

  const own: Growth["weeks"] = [];
  for (let w = first; w < end; w = w.plus({ weeks: 1 })) {
    const [from, to] = [w.toMillis(), w.plus({ weeks: 1 }).toMillis()];
    own.push({ from: w.toISODate()!, ...measure(visits.filter((v) => v.staffId === staffId && v.start >= from && v.start < to), minutes(staffId, Math.max(from, beganAt(staffId)), to)) });
  }
  const team = [...new Set(days.map((d) => d.staffId))].map((id) => measure(visits.filter((v) => v.staffId === id), minutes(id, beganAt(id), end.toMillis())));
  const mid = Object.fromEntries(METRICS.map((m) => [m, round(median(team.map((t) => t[m])), ["cut", "beard", "service"].includes(m) ? 1 : 2)])) as Growth["median"];
  const q = await one<{ comment: string; name: string; services: string | null }>(
    db,
    `SELECT r.comment, c.name, (SELECT string_agg(i.name, ', ' ORDER BY i.price_minor DESC) FROM appointment_item i WHERE i.appointment_id = r.appointment_id) AS services
       FROM review r JOIN customer c ON c.id = r.customer_id
      WHERE r.staff_id = $1 AND r.status = 'visible' AND r.comment <> '' AND r.rating_service >= 4 AND r.created_at >= $2
      ORDER BY r.rating_service DESC, r.created_at DESC LIMIT 1`,
    [staffId, first.toJSDate()],
  );
  return {
    staffId,
    name: s.display_name,
    weeks: own,
    median: mid,
    quote: q ? { text: q.comment, by: q.services ? `${shortName(q.name)}, ${q.services}` : shortName(q.name) } : null,
    agreements: await agreementsOf(db, staffId),
  };
}

/** S POST /staff/:id/agreements */
export async function addAgreement(db: Db, tenant: Tenant, access: Access, staffId: string, input: { text: string; due?: string | null }): Promise<Agreement> {
  requireGrant(access, "evaluation");
  if (!(await one(db, "SELECT 1 FROM staff WHERE id = $1", [staffId]))) throw notFound("Barber not found");
  return (await one<Agreement>(
    db,
    "INSERT INTO agreement (tenant_id, staff_id, text, due, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id, text, due, done",
    [tenant.id, staffId, input.text.trim(), input.due ?? null, access.userId],
  ))!;
}

/** S PATCH /agreements/:id. Either side ticks it done; only the shop rewrites it. */
export async function changeAgreement(db: Db, access: Access, id: string, input: { done?: boolean; text?: string; due?: string | null }): Promise<Agreement> {
  requireUser(access);
  const a = await one<{ staff_id: string }>(db, "SELECT staff_id FROM agreement WHERE id = $1", [id]);
  const manager = hasGrant(access, "evaluation");
  if (!a || (!manager && a.staff_id !== access.staffId)) throw notFound("Agreement not found");
  if (!manager && (input.text !== undefined || input.due !== undefined)) throw forbidden("You can mark it done. Ask the shop to change the words.");
  return (await one<Agreement>(
    db,
    `UPDATE agreement SET done = coalesce($2, done), text = coalesce($3, text), due = CASE WHEN $4 THEN $5::date ELSE due END
      WHERE id = $1 RETURNING id, text, due, done`,
    [id, input.done ?? null, input.text?.trim() ?? null, input.due !== undefined, input.due ?? null],
  ))!;
}

export interface Heat {
  hours: number[];
  days: { weekday: number; fill: (number | null)[] }[];
}

/** Share of working minutes that were booked, per weekday and hour. Null when nobody works then. */
export function heatOf(working: readonly Interval[], booked: readonly Interval[], zone: string): Heat {
  const cells = new Map<string, { work: number; busy: number }>();
  const add = (list: readonly Interval[], key: "work" | "busy") => {
    for (const i of list) {
      let t = i.start;
      while (t < i.end) {
        const d = DateTime.fromMillis(t, { zone });
        const stop = Math.min(i.end, d.startOf("hour").plus({ hours: 1 }).toMillis());
        const k = `${d.weekday}-${d.hour}`;
        if (!cells.has(k)) cells.set(k, { work: 0, busy: 0 });
        cells.get(k)![key] += stop - t;
        t = stop;
      }
    }
  };
  add(working, "work");
  add(booked, "busy");
  const used = [...cells].filter(([, c]) => c.work > 0).map(([k]) => Number(k.split("-")[1]));
  if (!used.length) return { hours: [], days: [] };
  const from = Math.min(...used);
  const hours = Array.from({ length: Math.max(...used) - from + 1 }, (_, i) => from + i);
  return {
    hours,
    days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
      weekday,
      fill: hours.map((h) => {
        const c = cells.get(`${weekday}-${h}`);
        return c && c.work > 0 ? round(Math.min(1, c.busy / c.work), 2) : null;
      }),
    })),
  };
}

/** S GET /reports/heat: the last full days, up to yesterday. */
export async function heat(db: Db, access: Access, weeks: number, now = Date.now()): Promise<Heat> {
  requireGrant(access, "reports");
  const zone = (await mainBranch(db)).timezone;
  const end = DateTime.fromMillis(now, { zone }).startOf("day");
  const began = await one<{ first: Date | null }>(db, "SELECT min(service_start) AS first FROM appointment");
  // Days before the shop used the app say nothing about how full it was.
  const start = DateTime.max(end.minus({ weeks }), began?.first ? DateTime.fromJSDate(began.first, { zone }).startOf("day") : end)!;
  const days = await workingDays(db, start, end);
  const visits = (await loadVisits(db, start.toJSDate(), end.toJSDate())).filter((v) => v.status !== "no_show");
  const booked = days.flatMap((d) =>
    intersect(d.working, visits.filter((v) => v.staffId === d.staffId && localDate(v.start, zone) === d.date.toISODate()).map((v) => ({ start: v.start, end: v.end }))),
  );
  return heatOf(days.flatMap((d) => d.working), booked, zone);
}
