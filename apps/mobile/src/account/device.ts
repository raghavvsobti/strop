import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { storage } from "../api/storage";
import { isSlug } from "./path";

/** What this device remembers between visits: salons opened, the last workplace, and who was signed in. */
export interface KnownSalon { slug: string; name: string; kind: "salon" | "solo"; address: string }
export interface KnownPerson { name: string; phone: string }
export interface DeviceMemory { salons: KnownSalon[]; /** A salon code, or "personal" for the customer side. */ place: string | null; person: KnownPerson | null }

const KEY = "strop.device";
let state: DeviceMemory = { salons: [], place: null, person: null };
let ready = false;
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function load(): Promise<void> {
  loading ??= (async () => {
    try {
      const v = JSON.parse((await storage.get(KEY)) ?? "null");
      if (v && typeof v === "object") {
        state = {
          salons: Array.isArray(v.salons) ? v.salons.filter((s: KnownSalon) => isSlug(s?.slug) && typeof s.name === "string").slice(0, 5) : [],
          place: typeof v.place === "string" ? v.place : null,
          person: v.person && typeof v.person.phone === "string" ? { name: String(v.person.name ?? ""), phone: v.person.phone } : null,
        };
      }
    } catch { /* damaged or missing: start clean */ }
    ready = true;
    listeners.forEach((l) => l());
  })();
  return loading;
}

async function update(change: (s: DeviceMemory) => DeviceMemory) {
  await load();
  state = change(state);
  listeners.forEach((l) => l());
  await storage.set(KEY, JSON.stringify(state));
}

/** Call when a salon has opened. The latest is first. */
export const rememberSalon = (s: KnownSalon) =>
  update((m) => ({ ...m, salons: [{ slug: s.slug, name: s.name.slice(0, 80), kind: s.kind, address: (s.address ?? "").slice(0, 100) }, ...m.salons.filter((x) => x.slug !== s.slug)].slice(0, 5) }));
export const forgetSalon = (slug: string) => update((m) => ({ ...m, salons: m.salons.filter((x) => x.slug !== slug), place: m.place === slug ? null : m.place }));
export const rememberPlace = (place: string) => update((m) => ({ ...m, place }));
export const rememberPerson = (person: KnownPerson | null) => update((m) => ({ ...m, person }));
export const forgetDevice = () => update(() => ({ salons: [], place: null, person: null }));

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  void load();
  return () => listeners.delete(fn);
};
/** null until the device has been read. */
export const useDevice = (): DeviceMemory | null => useSyncExternalStore(subscribe, () => (ready ? state : null), () => null);

/** "Chrome on Windows", "iPhone". Shown in the list of signed-in devices. */
export function deviceLabel(): string {
  if (Platform.OS === "ios") return Platform.isPad ? "iPad" : "iPhone";
  if (Platform.OS === "android") {
    const c = Platform.constants as { Manufacturer?: string; Model?: string };
    return [c.Manufacturer, c.Model].filter(Boolean).join(" ").slice(0, 80) || "Android phone";
  }
  const ua = globalThis.navigator?.userAgent ?? "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Browser";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

/** Where customers book on the web. Unknown in a phone build without EXPO_PUBLIC_WEB_URL. */
export function bookingLink(slug: string): string | null {
  const base = (process.env.EXPO_PUBLIC_WEB_URL ?? "").replace(/\/$/, "") || (Platform.OS === "web" ? globalThis.location?.origin ?? "" : "");
  return base ? `${base}/s/${slug}` : null;
}
