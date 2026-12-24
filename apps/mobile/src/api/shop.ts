import type {
  CustomerRow, DaySheet, Gaps, GiftCard, Grant, LineShop, LineStatus, Pack, Product, Receipt, ReviewRow, ShopScreen, ShopToday, TimeOff,
} from "@strop/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, server, type StaffProfile } from "./client";
import { salonPath, useMe } from "./hooks";
import { storage } from "./storage";

/** Every key a write on the shop floor can change. */
export type ShopKey =
  | "today" | "line" | "screen" | "calendar" | "appointment" | "appt" | "day" | "days" | "gaps" | "reviews" | "time-off" | "receipt"
  | "products" | "availability" | "ledger" | "earnings" | "income";

export function useShopAccess(slug: string) {
  const me = useMe();
  const m = me.data?.memberships.find((x) => x.slug === slug);
  const role = m?.role ?? null;
  const shopSide = role === "owner" || role === "admin" || role === "desk";
  const can = (g: Grant) => role === "owner" || (shopSide && (m?.grants ?? []).includes(g));
  return { me, role, shopSide, can, manager: role === "owner" || role === "admin" };
}

export const useToday = (slug: string) =>
  useQuery({ queryKey: ["today", slug], queryFn: () => api<ShopToday>(`${salonPath(slug)}/today`), refetchInterval: 30_000 });

export const useLineShop = (slug: string, enabled = true) =>
  useQuery({ queryKey: ["line", slug, "shop"], queryFn: () => api<LineShop>(`${salonPath(slug)}/line/shop`), refetchInterval: 15_000, enabled });

export const useLineStatus = (slug: string) =>
  useQuery({ queryKey: ["line", slug, "public"], queryFn: () => api<LineStatus>(`${salonPath(slug)}/line`), refetchInterval: 20_000 });

export const useScreen = (slug: string) =>
  useQuery({ queryKey: ["screen", slug], queryFn: () => api<ShopScreen>(`${salonPath(slug)}/screen`), refetchInterval: 15_000, refetchIntervalInBackground: true });

export const useGaps = (slug: string, date: string) =>
  useQuery({ queryKey: ["gaps", slug, date], queryFn: () => api<Gaps>(`${salonPath(slug)}/gaps?date=${date}`) });

export type Audience = Gaps["audience"][number]["key"];
export interface OutreachResult {
  willSend: number;
  sent: number;
  skipped: { noConsent: number; tooSoon: number; noPhone: number };
}
export const useOutreachPreview = (slug: string, date: string, audiences: Audience[], text: string) =>
  useQuery({
    queryKey: ["gaps", slug, date, "preview", audiences.join(",")],
    queryFn: () => api<OutreachResult>(`${salonPath(slug)}/outreach`, { method: "POST", body: { date, audiences, text, preview: true } }),
    enabled: audiences.length > 0 && text.length > 0,
  });

export const useDaySheet = (slug: string, date: string) =>
  useQuery({ queryKey: ["day", slug, date], queryFn: () => api<DaySheet>(`${salonPath(slug)}/day?date=${date}`) });

export interface MonthDays {
  days: { date: string; takenMinor: number; visits: number; closed: boolean; differenceMinor: number | null }[];
  totalMinor: number;
}
export const useMonth = (slug: string, month: string) =>
  useQuery({ queryKey: ["days", slug, month], queryFn: () => api<MonthDays>(`${salonPath(slug)}/days?month=${month}`) });

export const useTimeOff = (slug: string, enabled: boolean) =>
  useQuery({ queryKey: ["time-off", slug], queryFn: async () => (await api<{ items: TimeOff[] }>(`${salonPath(slug)}/time-off`)).items, enabled });

export type ReviewFilter = "all" | "unanswered" | "low";
export const useReviews = (slug: string, filter: ReviewFilter) =>
  useQuery({ queryKey: ["reviews", slug, filter], queryFn: async () => (await api<{ reviews: ReviewRow[] }>(`${salonPath(slug)}/reviews?filter=${filter}`)).reviews });

export const useReceipt = (slug: string, id: string) =>
  useQuery({ queryKey: ["receipt", slug, id], queryFn: () => api<Receipt>(`${salonPath(slug)}/appointments/${id}/receipt`) });

export const useProducts = (slug: string) =>
  useQuery({ queryKey: ["products", slug], queryFn: async () => (await api<{ products: Product[] }>(`${salonPath(slug)}/products`)).products });

export const usePacks = (slug: string) =>
  useQuery({ queryKey: ["packs", slug], queryFn: async () => (await api<{ packs: Pack[] }>(`${salonPath(slug)}/packs`)).packs });

export const useCustomerSearch = (slug: string, q: string) =>
  useQuery({
    queryKey: ["customers", slug, q],
    queryFn: async () => (await api<{ customers: CustomerRow[] }>(`${salonPath(slug)}/customers?q=${encodeURIComponent(q)}&limit=8`)).customers,
    enabled: q.length >= 2,
  });

export const lookUpGiftCard = (slug: string, code: string) => api<GiftCard>(`${salonPath(slug)}/gift-cards/${encodeURIComponent(code.trim())}`);

/** A barber's own prices. Same data and key as `useStaffProfile`, but waits until somebody is picked. */
export const useBarberPrices = (slug: string, id: string | undefined) =>
  useQuery({ queryKey: ["profile", slug, id], queryFn: () => api<StaffProfile>(`${salonPath(slug)}/staff/${id}`), enabled: !!id });

/** One write to the salon, then refresh what it changes. */
export function useShopWrite<T = unknown>(slug: string, keys: ShopKey[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method = "POST", body = {} }: { path: string; method?: "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown }) =>
      api<T>(`${salonPath(slug)}/${path}`, { method, body: method === "DELETE" ? undefined : body }),
    onSuccess: () => {
      for (const k of keys) void qc.invalidateQueries({ queryKey: [k, slug] });
    },
  });
}

/** Keys a booking or a line change touches. */
export const FLOOR: ShopKey[] = ["today", "line", "screen", "calendar", "appointment", "appt", "day", "days", "gaps", "availability"];
/** Keys money touches. */
export const MONEY: ShopKey[] = ["today", "day", "days", "receipt", "appointment", "appt", "calendar", "ledger", "earnings", "income", "products"];

/** The month as a spreadsheet file. The API answers with text, so this does not go through `api`. */
export async function monthCsv(slug: string, from: string, to: string): Promise<string> {
  const get = async () =>
    fetch(`${server.get()}${salonPath(slug)}/reports/export?from=${from}&to=${to}`, { headers: { authorization: `Bearer ${await storage.get("strop.access")}` } });
  let r = await get();
  if (r.status === 401) {
    await api("/v1/me"); // renews the session
    r = await get();
  }
  const text = await r.text();
  if (r.ok) return text;
  let answer: { title?: string; code?: string } = {};
  try {
    answer = JSON.parse(text);
  } catch {
    /* not JSON: keep the plain words */
  }
  throw new ApiError(r.status, answer.code ?? "error", answer.title ?? "The file could not be made. Try again.");
}
