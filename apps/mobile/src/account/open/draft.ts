import type { NewSalon } from "@strop/domain";
import { useSyncExternalStore } from "react";
import { storage } from "../../api/storage";
import { isSlug } from "../path";
import { currencyDigits, deviceCountry, deviceZone, digitsOf, toE164 } from "../places";

export interface DraftService { name: string; kind: "main" | "addon"; durationMin: number; /** As typed. Empty: not set yet. */ price: string }
export interface DraftDay { weekday: number; open: boolean; /** Hours as decimals, 9.5 = 9:30. */ from: number; to: number }
export interface OpenDraft {
  kind: "salon" | "solo";
  alsoBarber: boolean;
  name: string;
  slug: string;
  /** The person wrote the code himself, so the name no longer changes it. */
  slugOwn: boolean;
  address: string;
  phone: string;
  currency: string;
  timezone: string;
  days: DraftDay[];
  services: DraftService[];
}

const fresh = (): OpenDraft => {
  const c = deviceCountry();
  return {
    kind: "salon", alsoBarber: true, name: "", slug: "", slugOwn: false, address: "", phone: "", currency: c.currency, timezone: deviceZone(),
    days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, open: weekday !== 7, from: 10, to: 19 })),
    // Usual services and times. Prices are the owner's to write.
    services: [["Cut", "main", 30], ["Cut + beard", "main", 45], ["Beard", "addon", 20], ["Facial", "addon", 25], ["Kids cut", "main", 25]].map(([name, kind, durationMin]) => ({ name, kind, durationMin, price: "" }) as DraftService),
  };
};

const KEY = "strop.open";
let state: OpenDraft | null = null;
let loading: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

/** The salon being opened. Kept on the device, so a phone call or a reload loses nothing. */
function load() {
  loading ??= (async () => {
    let saved: Partial<OpenDraft> | null = null;
    try { saved = JSON.parse((await storage.get(KEY)) ?? "null"); } catch { /* start clean */ }
    const base = fresh();
    state = saved && Array.isArray(saved.days) && saved.days.length === 7 && Array.isArray(saved.services) ? { ...base, ...saved } : base;
    tell();
  })();
  return loading;
}
export function updateDraft(p: Partial<OpenDraft>) {
  if (!state) return;
  state = { ...state, ...p };
  tell();
  clearTimeout(timer);
  timer = setTimeout(() => { void storage.set(KEY, JSON.stringify(state)); }, 400);
}
export async function clearDraft() {
  clearTimeout(timer);
  state = fresh();
  tell();
  await storage.set(KEY, null);
}
const subscribe = (fn: () => void) => { listeners.add(fn); void load(); return () => listeners.delete(fn); };
export const useOpenDraft = () => useSyncExternalStore(subscribe, () => state, () => null);

/** "38", "38.50", "38,5" to minor units. null when it is not a price. */
export function toMinor(text: string, currency: string): number | null {
  const digits = currencyDigits(currency);
  const v = text.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[٫,]/g, ".");
  const m = /^(\d{1,9})(?:\.(\d+))?$/.exec(v);
  if (!m || (m[2]?.length ?? 0) > digits) return null;
  return Number(m[1]) * 10 ** digits + Number((m[2] ?? "").padEnd(digits, "0") || 0);
}
/** 9.5 -> "09:30" */
export const hhmm = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
/** 19 -> "7:00 PM" */
export const clock12 = (h: number) => `${((Math.floor(h) + 11) % 12) + 1}:${String(Math.round((h % 1) * 60)).padStart(2, "0")} ${h % 24 < 12 ? "AM" : "PM"}`;

export const STEPS = ["kind", "basics", "hours", "prices"] as const;
export type Step = (typeof STEPS)[number];
/** What is missing in a step, or null. */
export function missing(d: OpenDraft, step: Step): string | null {
  if (step === "basics") {
    if (d.name.trim().length < 2) return "Write the name.";
    if (!isSlug(d.slug)) return "Pick a code: small letters, digits and dashes, two or more.";
    if (d.address.trim().length < 3) return "Write the address, or the area you work in.";
    if (d.phone.trim() && !toE164(d.phone, deviceCountry().dial)) return "Check the salon phone, or leave it empty.";
  }
  if (step === "hours" && !d.days.some((x) => x.open)) return "Open at least one day.";
  if (step === "prices") {
    if (d.services.some((s) => s.price.trim() && !toMinor(s.price, d.currency))) return "One price is not a number.";
    if (!d.services.some((s) => s.kind === "main" && toMinor(s.price, d.currency))) return "Set a price for at least one main service.";
  }
  return null;
}

export function toNewSalon(d: OpenDraft): NewSalon {
  const phone = digitsOf(d.phone) ? toE164(d.phone, deviceCountry().dial) : null;
  return {
    kind: d.kind, name: d.name.trim(), slug: d.slug, address: d.address.trim(), ...(phone ? { phone } : {}), timezone: d.timezone, currency: d.currency,
    alsoBarber: d.kind === "solo" || d.alsoBarber,
    hours: d.days.filter((x) => x.open).map((x) => ({ weekday: x.weekday, opens: hhmm(x.from), closes: hhmm(x.to) })),
    services: d.services.filter((s) => s.name.trim() && toMinor(s.price, d.currency)).map((s) => ({ name: s.name.trim(), kind: s.kind, durationMin: s.durationMin, priceMinor: toMinor(s.price, d.currency)! })),
  };
}
