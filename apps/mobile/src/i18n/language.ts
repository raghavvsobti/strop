import { useSyncExternalStore } from "react";
import { storage } from "../api/storage";

export type Language = "en" | "ar";
let current: Language = "en";
const listeners = new Set<() => void>();

/** The language of the customer's screens. Kept on the device; the account copy only chooses the language of texts. */
export const language = {
  get: () => current,
  async load() {
    const v = await storage.get("strop.language");
    if (v === "ar" || v === "en") current = v;
  },
  async set(v: Language) {
    current = v;
    await storage.set("strop.language", v);
    listeners.forEach((l) => l());
  },
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useLanguage() {
  const v = useSyncExternalStore(subscribe, language.get, language.get);
  return { language: v, rtl: v === "ar", setLanguage: language.set };
}
