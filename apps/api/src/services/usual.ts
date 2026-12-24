import type { Usual } from "@strop/domain";
import { DateTime } from "luxon";
import type { Access, Tenant } from "../context.js";
import { requireUser } from "../context.js";
import { type Db, one } from "../db.js";
import { openStarts } from "./availability.js";
import { passOnExpired } from "./waitlist.js";

/**
 * Up to `limit` starts close to the usual hour, one per day while days last.
 * The first is the best match for the usual weekday and hour; the rest follow in time order.
 */
export function pickUsualTimes(starts: readonly number[], usual: number, zone: string, limit = 4): number[] {
  const minuteOf = (d: DateTime) => d.hour * 60 + d.minute;
  const u = DateTime.fromMillis(usual, { zone });
  const scored = [...starts].sort((a, b) => a - b).map((at) => {
    const d = DateTime.fromMillis(at, { zone });
    const off = Math.abs(minuteOf(d) - minuteOf(u));
    return { at, day: d.toISODate()!, off, score: off + (d.weekday === u.weekday ? 0 : 120) };
  });
  const byDay = new Map<string, (typeof scored)[number]>();
  for (const s of scored) if (!byDay.has(s.day) || s.off < byDay.get(s.day)!.off) byDay.set(s.day, s);
  const days = [...byDay.values()];
  if (days.length === 0) return [];
  const best = days.reduce((a, b) => (b.score < a.score ? b : a));
  const rest = days.filter((d) => d !== best).slice(0, limit - 1).map((d) => d.at);
  // Few open days: add other times, at least an hour from the ones already there.
  for (const s of scored) {
    if (rest.length + 1 >= limit) break;
    if ([best.at, ...rest].every((x) => Math.abs(x - s.at) >= 3_600_000)) rest.push(s.at);
  }
  return [best.at, ...rest.sort((a, b) => a - b)];
}

/** S GET /me/usual */
export async function myUsual(db: Db, tenant: Tenant, access: Access, now = Date.now()): Promise<{ usual: Usual | null }> {
  const userId = requireUser(access);
  await passOnExpired(db, tenant, now);
  const last = await one<{ id: string; staff_id: string; service_start: Date }>(
    db,
    `SELECT a.id, a.staff_id, a.service_start FROM appointment a JOIN customer c ON c.id = a.customer_id
      WHERE c.user_id = $1 AND a.status = 'completed' AND a.place = 'salon' AND a.guest_name IS NULL
        AND EXISTS (SELECT 1 FROM appointment_item i WHERE i.appointment_id = a.id)
      ORDER BY a.service_start DESC LIMIT 1`,
    [userId],
  );
  if (!last) return { usual: null };
  const items = (await one<{ ids: string[] }>(db, "SELECT array_agg(service_id ORDER BY price_minor DESC) AS ids FROM appointment_item WHERE appointment_id = $1", [last.id]))!;
  const serviceIds = [...new Set(items.ids)];
  const zone = (await one<{ timezone: string }>(db, "SELECT timezone FROM branch ORDER BY name LIMIT 1"))!.timezone;
  const today = DateTime.fromMillis(now, { zone }).startOf("day");
  const dates = Array.from({ length: Math.min(14, tenant.slotRules.windowDays + 1) }, (_, i) => today.plus({ days: i }).toISODate()!);
  // Null when the barber left or a service is gone: then there is no "same as last time".
  const open = await openStarts(db, last.staff_id, serviceIds, dates, tenant.slotRules, now);
  if (!open) return { usual: null };
  return {
    usual: {
      serviceIds,
      label: open.quote.items.map((i) => i.name).join(", "),
      staffId: open.staff.id,
      staffName: open.staff.display_name,
      priceMinor: open.quote.totalMinor,
      durationMin: open.quote.durationMin,
      lastVisit: last.service_start.toISOString(),
      next: pickUsualTimes(open.slots.map((s) => s.start), last.service_start.getTime(), zone).map((t) => new Date(t).toISOString()),
    },
  };
}
