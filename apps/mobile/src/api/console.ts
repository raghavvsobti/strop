import type {
  AccessList, CustomerCard, CustomerRow, DaySheet, DueCustomer, Gaps, Growth, Pack, PayDeal, Product, ReviewRow, SalonSetup, TimeOff,
} from "@strop/domain";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Platform } from "react-native";
import { api, ApiError, type Calendar, type Policies, server, type StaffProfile } from "./client";
import { salonPath } from "./hooks";
import { storage } from "./storage";

const get = <T>(slug: string, path: string) => api<T>(`${salonPath(slug)}/${path}`);

export interface MonthDays { days: { date: string; takenMinor: number; visits: number; closed: boolean; differenceMinor: number }[]; totalMinor: number }
export interface Heat { hours: number[]; days: { weekday: number; fill: (number | null)[] }[] }
export interface OutreachResult { willSend: number; sent: number; skipped: { noConsent: number; tooSoon: number; noPhone: number } }
export interface ImportResult { added: number; doubles: number; invalid: { row: number; reason: string }[] }

export const useDaySheet = (slug: string, date: string) => useQuery({ queryKey: ["day", slug, date], queryFn: () => get<DaySheet>(slug, `day?date=${date}`) });
export const useMonths = (slug: string, months: string[]) =>
  useQueries({ queries: months.map((m) => ({ queryKey: ["days", slug, m], queryFn: () => get<MonthDays>(slug, `days?month=${m}`) })) });
export const useCalendars = (slug: string, dates: string[]) =>
  useQueries({ queries: dates.map((d) => ({ queryKey: ["calendar", slug, d], queryFn: () => get<Calendar>(slug, `calendar?date=${d}`) })) });
export const useProfiles = (slug: string, ids: string[]) =>
  useQueries({ queries: ids.map((id) => ({ queryKey: ["profile", slug, id], queryFn: () => get<StaffProfile>(slug, `staff/${id}`) })) });
export const useHeat = (slug: string, weeks: number, enabled: boolean) => useQuery({ queryKey: ["heat", slug, weeks], queryFn: () => get<Heat>(slug, `reports/heat?weeks=${weeks}`), enabled });
export const useDue = (slug: string, enabled: boolean) => useQuery({ queryKey: ["due", slug], queryFn: async () => (await get<{ due: DueCustomer[] }>(slug, "due")).due, enabled });
export const useGaps = (slug: string, date: string, enabled: boolean) => useQuery({ queryKey: ["gaps", slug, date], queryFn: () => get<Gaps>(slug, `gaps?date=${date}`), enabled });
export const usePacks = (slug: string) => useQuery({ queryKey: ["packs", slug], queryFn: async () => (await get<{ packs: Pack[] }>(slug, "packs")).packs });
export const useGrowth = (slug: string, id: string, weeks: number) => useQuery({ queryKey: ["growth", slug, id, weeks], queryFn: () => get<Growth>(slug, `staff/${id}/growth?weeks=${weeks}`) });
export const useTimeOff = (slug: string, enabled: boolean) => useQuery({ queryKey: ["time-off", slug], queryFn: async () => (await get<{ items: TimeOff[] }>(slug, "time-off")).items, enabled });
export const useDeals = (slug: string) => useQuery({ queryKey: ["deals", slug], queryFn: async () => (await get<{ deals: PayDeal[] }>(slug, "pay-deals")).deals });
export const useProducts = (slug: string) => useQuery({ queryKey: ["products", slug], queryFn: async () => (await get<{ products: Product[] }>(slug, "products")).products });
export const useReviews = (slug: string, filter: string) => useQuery({ queryKey: ["reviews", slug, filter], queryFn: async () => (await get<{ reviews: ReviewRow[] }>(slug, `reviews?filter=${filter}`)).reviews });
export const useAccess = (slug: string) => useQuery({ queryKey: ["access", slug], queryFn: () => get<AccessList>(slug, "access") });
export const useSetup = (slug: string) => useQuery({ queryKey: ["setup", slug], queryFn: () => get<SalonSetup>(slug, "setup") });
export const useCustomers = (slug: string, q: string) =>
  useQuery({ queryKey: ["customers", slug, q], queryFn: async () => (await get<{ customers: CustomerRow[] }>(slug, `customers?limit=100&q=${encodeURIComponent(q)}`)).customers, placeholderData: (old) => old });
export const useCustomerCard = (slug: string, id: string) => useQuery({ queryKey: ["card", slug, id], queryFn: () => get<CustomerCard>(slug, `customers/${id}/card`) });

export interface Write { path: string; method: "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown }
/** Send one change, then refresh the named queries of this salon. */
export function useWrite<T = unknown>(slug: string, refresh: string[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method, body }: Write) => api<T>(`${salonPath(slug)}/${path}`, { method, body: body ?? (method === "POST" ? {} : undefined) }),
    onSuccess: () => { for (const k of refresh) void qc.invalidateQueries({ queryKey: [k, slug] }); },
  });
}

/** Rules are saved one at a time. If one is refused, the ones before it stay saved and the page shows the truth again. */
export function useSaveRules(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ staffId, changes }: { staffId: string | null; changes: [string, unknown][] }) => {
      for (const [key, value] of changes) await api<Policies>(`${salonPath(slug)}/policies`, { method: "PUT", body: { key, value, staffId } });
    },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: ["policies", slug] }), qc.invalidateQueries({ queryKey: ["salon", slug] })]),
  });
}

/** There is no share sheet package in the app, so files are for the web only. */
export const CAN_DOWNLOAD = Platform.OS === "web";

export async function downloadExport(slug: string, from: string, to: string) {
  const call = async () => {
    const token = await storage.get("strop.access");
    return fetch(`${server.get()}${salonPath(slug)}/reports/export?from=${from}&to=${to}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  };
  let res: Response;
  try {
    res = await call();
    if (res.status === 401) {
      await api("/v1/me"); // renews the session
      res = await call();
    }
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError(0, "offline", "Can't reach the salon. Check your connection.");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.code ?? "error", body?.title ?? "The file could not be made. Try again.");
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}-${from}-to-${to}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
