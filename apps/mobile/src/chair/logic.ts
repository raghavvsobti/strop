import type { Cut, TenderMethod } from "@strop/domain";
import { DateTime } from "luxon";
import type { Appointment, Service } from "../api/client";
import { clock } from "../state/time";

const MIN = 60_000;
export const ms = (iso: string) => Date.parse(iso);
export const services = (a: Appointment) => a.items.map((i) => i.name).join(", ") || "Visit";
export const minutesOf = (a: Appointment) => a.items.reduce((n, i) => n + i.durationMin, 0) || Math.round((ms(a.end) - ms(a.start)) / MIN);
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
export const isOver = (a: Appointment) => ["cancelled", "no_show", "declined", "expired"].includes(a.status);
export const isPaid = (a: Appointment) => a.payment !== null;
export const isUnpaid = (a: Appointment) => a.status === "completed" && !a.payment;
export const isAhead = (a: Appointment) => a.status === "booked" || a.status === "checked_in";
export const countWord = (n: number) => ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][n] ?? String(n);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** When the visit will really end: start plus its length, or the booked end when the start is not known. */
export function endsAt(a: Appointment): number {
  return a.startedAt ? ms(a.startedAt) + minutesOf(a) * MIN : ms(a.end);
}

/** The one thing to do next with a visit. */
export type Step = "answer" | "check_in" | "start" | "finish" | "take" | "arrive" | "outside" | null;
export function nextStep(a: Appointment): Step {
  if (a.status === "requested") return "answer";
  if (a.place === "home" && (a.status === "booked" || a.status === "checked_in" || a.status === "in_chair")) {
    if (!a.arrivedAt) return "arrive";
    if (!a.leftAt) return "outside";
    return "take";
  }
  if (a.status === "booked") return "check_in";
  if (a.status === "checked_in") return "start";
  if (a.status === "in_chair") return "finish";
  if (isUnpaid(a)) return "take";
  return null;
}

/** Who needs the barber now: the one in the chair, an unpaid visit, then whoever is here, then the next booking. */
export function nextUp(list: Appointment[]): Appointment | null {
  const live = [...list].sort((a, b) => ms(a.start) - ms(b.start));
  return live.find((a) => a.status === "in_chair" || (a.place === "home" && a.arrivedAt && !a.leftAt && !isOver(a) && a.status !== "completed"))
    ?? live.find(isUnpaid)
    ?? live.find((a) => a.status === "checked_in")
    ?? live.find((a) => a.status === "booked")
    ?? null;
}

/** Minutes the next booking would start late when the chair frees up at `free`. */
export function lateFor(free: number, next: Appointment | undefined | null): number {
  return next ? Math.max(0, Math.ceil((free - ms(next.start)) / MIN)) : 0;
}

export const serviceMinutes = (ids: string[], all: Service[] | undefined) => ids.reduce((n, id) => n + (all?.find((s) => s.id === id)?.durationMin ?? 0), 0);

/** "in 12 minutes", "12 minutes late", "now" */
export function untilWords(iso: string, now: number, zone: string): string {
  const m = Math.round((ms(iso) - now) / MIN);
  if (m === 0) return "now";
  if (m < 0) return m > -120 ? `${plural(-m, "minute")} late` : `was at ${clock(iso, zone)}`;
  return m < 60 ? `in ${plural(m, "minute")}` : `at ${clock(iso, zone)}`;
}

/** 19:40 or 1:02:05 */
export function countdown(msLeft: number): string {
  const s = Math.floor(Math.abs(msLeft) / 1000);
  const h = Math.floor(s / 3600);
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

/** "Mark H." from "Mark Hale" */
export const shortName = (n: string) => { const p = n.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1]!.charAt(0)}.` : n; };

export const minorDigits = (currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
/** Typed money to minor units. null when it is not an amount. */
export function parseMoney(text: string, currency: string): number | null {
  const clean = text.replace(/[^\d.,]/g, "").replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!/^\d+(\.\d*)?$/.test(clean)) return null;
  const v = Math.round(Number(clean) * 10 ** minorDigits(currency));
  return Number.isSafeInteger(v) ? v : null;
}
export const moneyText = (minor: number, currency: string) => { const d = minorDigits(currency); const v = minor / 10 ** d; return Number.isInteger(v) ? String(v) : v.toFixed(d); };

export interface Part { method: TenderMethod; amountMinor: number; giftCode?: string; balanceMinor?: number }
/** Parts are taken in order, never above what is left. The rest goes on the main method, so the sum is always what is due. */
export function buildTenders(dueMinor: number, parts: Part[], main: TenderMethod): { tenders: Part[]; restMinor: number } {
  let left = dueMinor;
  const out: Part[] = [];
  for (const p of parts) {
    const amountMinor = Math.min(left, p.amountMinor, p.balanceMinor ?? Infinity);
    if (amountMinor <= 0) continue;
    left -= amountMinor;
    out.push({ method: p.method, amountMinor, ...(p.giftCode ? { giftCode: p.giftCode } : {}) });
  }
  if (left > 0) {
    const same = out.find((p) => p.method === main && !p.giftCode);
    if (same) same.amountMinor += left;
    else out.push({ method: main, amountMinor: left });
  }
  return { tenders: out, restMinor: left };
}
export const METHOD: Record<TenderMethod, string> = { cash: "Cash", card: "Card", transfer: "Transfer", other: "Other", gift_card: "Gift card" };

/** Whole notes a customer may hand over for an amount. */
export function cashGuesses(minor: number, currency: string): number[] {
  const unit = 10 ** minorDigits(currency);
  const steps = [5, 10, 20, 50, 100].map((n) => Math.ceil(minor / (n * unit)) * n * unit);
  return [...new Set(steps)].filter((v) => v > minor).slice(0, 3);
}

const mm = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
export const cutLines = (c: Pick<Cut, "neckMm" | "sidesFromMm" | "sidesToMm" | "topMm" | "beardMm">): [string, string][] => [
  ["Neck", `${mm(c.neckMm)} mm`],
  ["Sides", c.sidesFromMm === c.sidesToMm ? `${mm(c.sidesFromMm)} mm` : `${mm(c.sidesFromMm)} to ${mm(c.sidesToMm)} mm`],
  ["Top", `${mm(c.topMm)} mm`],
  ...(c.beardMm === null ? [] : [["Beard", `${mm(c.beardMm)} mm`] as [string, string]]),
];

export const hourOf = (iso: string, zone: string) => { const d = DateTime.fromISO(iso, { zone }); return d.hour + d.minute / 60; };
/** "18:00" to "6:00" */
export const hm = (v: string) => { const [h = 0, m = 0] = v.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}`; };
export const toMin = (v: string) => { const [h = 0, m = 0] = v.split(":").map(Number); return h * 60 + m; };
export const fromMin = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
export const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const WEEK_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
