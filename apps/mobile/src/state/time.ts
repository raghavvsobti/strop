import type { WeeklyHours } from "@strop/domain";
import { formatMoney } from "@strop/domain";
import { DateTime } from "luxon";

export const money = (minor: number, currency = "USD") => formatMoney(minor, currency);

export const inZone = (iso: string, zone: string) => DateTime.fromISO(iso, { zone });

/** "4:30" */
export const clock = (iso: string, zone: string) => inZone(iso, zone).toFormat("h:mm");
/** "PM" */
export const meridiem = (iso: string, zone: string) => inZone(iso, zone).toFormat("a");
/** "Thu 17 Dec" */
export const dayLabel = (iso: string, zone: string) => inZone(iso, zone).toFormat("ccc d LLL");

export const todayIn = (zone: string) => DateTime.now().setZone(zone).toISODate()!;

export function nextDays(zone: string, count: number) {
  const start = DateTime.now().setZone(zone).startOf("day");
  return Array.from({ length: count }, (_, i) => {
    const d = start.plus({ days: i });
    return { date: d.toISODate()!, weekday: d.weekday, short: d.toFormat("ccc"), day: d.toFormat("d"), month: d.toFormat("LLL") };
  });
}

/** "Open until 7:00 PM", "Opens 10:00 AM", "Closed today" */
export function openStatus(hours: WeeklyHours[], zone: string): { open: boolean; label: string } {
  const now = DateTime.now().setZone(zone);
  const today = hours.filter((h) => h.weekday === now.weekday).sort((a, b) => a.opens.localeCompare(b.opens));
  const hm = now.toFormat("HH:mm");
  const fmt = (v: string) => DateTime.fromFormat(v === "24:00" ? "23:59" : v, "HH:mm").toFormat("h:mm a");
  const current = today.find((h) => hm >= h.opens && hm < h.closes);
  if (current) return { open: true, label: `Open until ${fmt(current.closes)}` };
  const later = today.find((h) => h.opens > hm);
  if (later) return { open: false, label: `Opens ${fmt(later.opens)}` };
  return { open: false, label: "Closed for today" };
}

export function partOfDay(iso: string, zone: string): "Morning" | "Afternoon" | "Evening" {
  const h = inZone(iso, zone).hour;
  return h < 12 ? "Morning" : h < 17 ? "Afternoon" : "Evening";
}

export const STATUS_LABEL: Record<string, string> = {
  held: "Held",
  requested: "Waiting for barber",
  booked: "Booked",
  checked_in: "Checked in",
  in_chair: "In the chair",
  completed: "Done",
  cancelled: "Cancelled",
  no_show: "No show",
  expired: "Released",
  declined: "Declined",
};

/** An instant as an hour of the salon's day: 16.5 is 4:30 in the afternoon. */
export const hourOf = (iso: string, zone: string) => {
  const d = inZone(iso, zone);
  return d.hour + d.minute / 60;
};
/** "16:30" as 16.5 */
export const hourFrom = (hm: string) => {
  const [h, m] = hm.split(":").map(Number) as [number, number];
  return h + m / 60;
};
/** The local day an instant falls on, "2026-12-17". */
export const dateIn = (iso: string, zone: string) => inZone(iso, zone).toISODate()!;
/** Noon of a local day as an instant, safe for formatting that day. */
export const noonOf = (date: string, zone: string) => DateTime.fromISO(`${date}T12:00`, { zone }).toUTC().toISO()!;
