import type { Calendar, StaffMember } from "../api/client";

const TAKES = ["held", "requested", "booked", "checked_in", "in_chair"];
export interface Open { id: string; name: string; at: number; until: number }

/** Somebody still in the chair keeps it at least five more minutes, as the server counts it.
 * For each barber who does these services: the first time today with room for them. */
export function firstOpen(cal: Calendar, staff: StaffMember[], serviceIds: string[], minutes: number, now: number): Open[] {
  const out: Open[] = [];
  for (const s of cal.staff) {
    const offers = staff.find((x) => x.id === s.id)?.serviceIds ?? [];
    if (!serviceIds.every((id) => offers.includes(id))) continue;
    const busy = cal.appointments.filter((a) => a.staff.id === s.id && TAKES.includes(a.status)).map((a) => [Date.parse(a.start), a.status === "in_chair" ? Math.max(now + 5 * 60_000, Date.parse(a.end)) : Date.parse(a.end)] as const).sort((a, b) => a[0] - b[0]);
    let found: Open | null = null;
    for (const w of s.working) {
      let at = Math.max(now, Date.parse(w.start));
      const end = Date.parse(w.end);
      for (const [from, to] of [...busy, [end, end] as const]) {
        if (to <= at && from < end) continue;
        if (Math.min(from, end) - at >= minutes * 60_000) { found = { id: s.id, name: s.name, at, until: Math.min(from, end) }; break; }
        at = Math.max(at, to);
      }
      if (found) break;
    }
    if (found) out.push(found);
  }
  return out.sort((a, b) => a.at - b.at);
}
