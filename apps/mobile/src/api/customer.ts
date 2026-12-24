import type { Cut, GroupOptions, LinePlace, LineStatus, MyPack, Pack, Receipt, ShopScreen, Usual, WaitlistItem } from "@strop/domain";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useEffect, useMemo, useState } from "react";
import { hourOf, nextDays } from "../state/time";
import { api, ApiError, type Appointment, type Availability, type AvailabilityOption, type Salon, type StaffProfile, tokens } from "./client";
import { salonPath, useMyAppointments, useServices, useSignedIn, useStaff } from "./hooks";
import { storage } from "./storage";

const LIVE = 15_000;
export const isOffline = (e: unknown) => e instanceof ApiError && e.status === 0;

// ------------------------------------------------------------------ copies kept on the device

/** One visit as the lists show it. Small, so a copy fits in the phone's keychain. */
export interface VisitLite {
  id: string;
  status: Appointment["status"];
  start: string;
  end: string;
  staffId: string;
  staffName: string;
  what: string;
  totalMinor: number;
  currency: string;
  place: "salon" | "home";
  guest: string | null;
  rated: number | null;
}
export const lite = (a: Appointment): VisitLite => ({
  id: a.id, status: a.status, start: a.start, end: a.end, staffId: a.staff.id, staffName: a.staff.name, what: a.items.map((i) => i.name).join(" + "),
  totalMinor: a.totalMinor, currency: a.currency, place: a.place, guest: a.guestOf ? a.customer.name : null, rated: a.review?.ratingCut ?? a.review?.ratingService ?? null,
});

interface SavedVisits { slug: string; at: string; visits: VisitLite[] }
const VISITS_KEY = "strop.visits";
// One person's visits must not wait on the phone for the next person.
tokens.subscribe(() => {
  if (!tokens.signedIn()) void storage.set(VISITS_KEY, null);
});

/** This customer's visits, newest first. Without a connection: the copy saved last time, with when that was. */
export function useVisits(slug: string) {
  const signedIn = useSignedIn();
  const q = useMyAppointments(slug);
  const [saved, setSaved] = useState<SavedVisits | null>(null);
  const failed = !!q.error;
  useEffect(() => {
    if (!q.data || !signedIn) return;
    const copy: SavedVisits = { slug, at: new Date(q.dataUpdatedAt).toISOString(), visits: q.data.filter((a) => a.status !== "held").slice(0, 7).map(lite) };
    void storage.set(VISITS_KEY, JSON.stringify(copy));
  }, [q.data, q.dataUpdatedAt, signedIn, slug]);
  useEffect(() => {
    if (!failed || q.data) return;
    void storage.get(VISITS_KEY).then((raw) => {
      try {
        const v = raw ? (JSON.parse(raw) as SavedVisits) : null;
        setSaved(v?.slug === slug ? v : null);
      } catch {
        setSaved(null);
      }
    });
  }, [failed, q.data, slug]);
  const live = useMemo(() => q.data?.filter((a) => a.status !== "held" && a.status !== "expired").map(lite), [q.data]);
  const usable = isOffline(q.error) && signedIn ? saved : null;
  return {
    signedIn,
    visits: live ?? usable?.visits,
    /** Set when the list is a copy, with when it was last fresh. */
    savedAt: !failed ? null : live ? new Date(q.dataUpdatedAt).toISOString() : (usable?.at ?? null),
    isPending: signedIn && !live && !usable && q.isPending,
    error: live || usable ? null : q.error,
    refetch: q.refetch,
  };
}

/** The salon itself, from this device when it cannot be reached, so the app still opens. */
export function useSavedSalon<Q extends { data: Salon | undefined; error: unknown; isPending: boolean; isError: boolean }>(slug: string, q: Q): Q {
  const [saved, setSaved] = useState<Salon | null>(null);
  const key = `strop.salon.${slug}`;
  useEffect(() => {
    if (q.data) void storage.set(key, JSON.stringify(q.data));
  }, [q.data, key]);
  const off = !q.data && isOffline(q.error);
  const qc = useQueryClient();
  useEffect(() => {
    if (!off) return;
    void storage.get(key).then((raw) => {
      try {
        const v = raw ? (JSON.parse(raw) as Salon) : null;
        if (v?.slug !== slug) return;
        setSaved(v);
        // Screens below read the same query. Marked old, so it is asked for again as soon as possible.
        qc.setQueryData(["salon", slug], v, { updatedAt: 0 });
      } catch {
        /* no usable copy */
      }
    });
  }, [off, key, slug, qc]);
  // A failed refresh keeps the salon on screen. Only a salon we never had is an error.
  const data = q.data ?? (off && saved?.slug === slug ? saved : undefined);
  return data ? { ...q, data, isPending: false, isError: false, error: null } : q;
}

// ------------------------------------------------------------------ what a customer sees

export function useUsual(slug: string) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: ["usual", slug],
    queryFn: async () => (await api<{ usual: Usual | null }>(`${salonPath(slug)}/me/usual`)).usual,
    enabled: signedIn,
    staleTime: 30_000,
  });
}

export const useLine = (slug: string) =>
  useQuery({
    queryKey: ["line", slug],
    queryFn: () => api<LineStatus>(`${salonPath(slug)}/line`),
    refetchInterval: LIVE,
  });

/** Chairs right now, from the wall screen: who is about to finish. */
export const useChairsNow = (slug: string, on: boolean) =>
  useQuery({ queryKey: ["screen", slug], queryFn: () => api<ShopScreen>(`${salonPath(slug)}/screen`), enabled: on, refetchInterval: LIVE });

export function useLineAction(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { join: { serviceIds: string[]; staff: string } } | { id: string; action: "arrive" | "leave" | "let-one-go" }) =>
      "join" in a
        ? api<LinePlace>(`${salonPath(slug)}/line`, { method: "POST", body: a.join })
        : api<LinePlace>(`${salonPath(slug)}/line/${a.id}/${a.action}`, { method: "POST", body: {} }),
    onSuccess: (mine) => {
      qc.setQueryData<LineStatus>(["line", slug], (s) => (s ? { ...s, mine } : s));
      void qc.invalidateQueries({ queryKey: ["line", slug] });
    },
  });
}

export function useWaitlist(slug: string, live = false) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: ["waitlist", slug],
    queryFn: async () => (await api<{ items: WaitlistItem[] }>(`${salonPath(slug)}/me/waitlist`)).items,
    enabled: signedIn,
    refetchInterval: live ? LIVE : 60_000,
  });
}

export function useCuts(slug: string) {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: ["cuts", slug], queryFn: async () => (await api<{ cuts: Cut[] }>(`${salonPath(slug)}/me/cuts`)).cuts, enabled: signedIn });
}
export const usePacks = (slug: string) =>
  useQuery({ queryKey: ["packs", slug], queryFn: async () => (await api<{ packs: Pack[] }>(`${salonPath(slug)}/packs`)).packs.filter((p) => p.active) });
export function useMyPacks(slug: string) {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: ["my-packs", slug], queryFn: async () => (await api<{ packs: MyPack[] }>(`${salonPath(slug)}/me/packs`)).packs, enabled: signedIn });
}
export const useReceipt = (slug: string, id: string, on = true) =>
  useQuery({ queryKey: ["receipt", slug, id], queryFn: () => api<Receipt>(`${salonPath(slug)}/appointments/${id}/receipt`), enabled: on, retry: (n, e) => !(e instanceof ApiError && e.status < 500 && e.status > 0) && n < 2 });

/** One visit, asked again every 20 seconds while something can still change. */
export const useVisit = (slug: string, id: string) =>
  useQuery({
    queryKey: ["appt", slug, id],
    queryFn: () => api<Appointment>(`${salonPath(slug)}/appointments/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data && ["requested", "booked", "checked_in", "in_chair"].includes(q.state.data.status) ? 20_000 : false),
  });

export function useGroupOptions(slug: string, args: { date: string; together: boolean; people: { serviceIds: string[]; staff: string }[] }, on: boolean) {
  const p = new URLSearchParams({ date: args.date, together: args.together ? "1" : "0", people: JSON.stringify(args.people.map(({ serviceIds, staff }) => ({ serviceIds, staff }))) });
  return useQuery({ queryKey: ["availability", slug, "group", p.toString()], queryFn: () => api<GroupOptions>(`${salonPath(slug)}/availability/group?${p}`), enabled: on, staleTime: 15_000 });
}

// ------------------------------------------------------------------ open times

export interface Wanted {
  serviceIds: string[];
  staff: string;
  place: "salon" | "home";
  lat?: number;
  lng?: number;
}
const dayUrl = (slug: string, date: string, w: Wanted) => {
  const p = new URLSearchParams({ date, serviceIds: w.serviceIds.join(","), staff: w.staff, place: w.place });
  if (w.lat !== undefined) p.set("lat", String(w.lat));
  if (w.lng !== undefined) p.set("lng", String(w.lng));
  return { key: ["availability", slug, p.toString()], url: `${salonPath(slug)}/availability?${p}` };
};
const canAsk = (w: Wanted) => w.serviceIds.length > 0 && (w.place === "salon" || w.lat !== undefined);

/** Several days at once, for layouts that show how full each day is. Shares its answers with useAvailability. */
export function useDaysOpen(slug: string, dates: string[], w: Wanted, on: boolean) {
  const qs = useQueries({
    queries: dates.map((d) => {
      const { key, url } = dayUrl(slug, d, w);
      return { queryKey: key, queryFn: () => api<Availability>(url), enabled: on && canAsk(w), staleTime: 60_000 };
    }),
  });
  return new Map(dates.map((d, i) => [d, qs[i]!.data ? new Set(qs[i]!.data!.options.flatMap((o) => o.slots)).size : null]));
}

export interface NextFree {
  /** The first day that has a time. */
  date: string;
  day: Availability;
  /** Each barber's first open start that day, soonest first. */
  chairs: { staffId: string; name: string; start: string; option: AvailabilityOption }[];
}
/** The soonest open day, looking a week and a bit ahead. Null when there is none. */
export function useNextFree(slug: string, zone: string, openWeekdays: number[], w: Wanted) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["availability", slug, "next", w],
    enabled: canAsk(w),
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<NextFree | null> => {
      for (const d of nextDays(zone, 9)) {
        if (w.place === "salon" && !openWeekdays.includes(d.weekday)) continue;
        const { key, url } = dayUrl(slug, d.date, w);
        const day = await api<Availability>(url);
        qc.setQueryData(key, day);
        const chairs = day.options.filter((o) => o.slots.length).map((o) => ({ staffId: o.staffId, name: o.staffName, start: o.slots[0]!, option: o })).sort((a, b) => a.start.localeCompare(b.start));
        if (chairs.length) return { date: d.date, day, chairs };
      }
      return null;
    },
  });
}

/** Open time as blocks: every stretch a visit of this length can sit in. */
export function openSpans(o: { slots: string[]; quote: { durationMin: number } }[], zone: string): { start: number; end: number }[] {
  const all = o.flatMap((x) => x.slots.map((s) => ({ start: hourOf(s, zone), end: hourOf(s, zone) + x.quote.durationMin / 60 }))).sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  for (const s of all) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end + 1e-6) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}
/** Everything between `from` and `to` that is not open. */
export function closedSpans(open: { start: number; end: number }[], from: number, to: number) {
  const out: { start: number; end: number }[] = [];
  let at = from;
  for (const s of open) {
    if (s.start > at + 1e-6) out.push({ start: at, end: s.start });
    at = Math.max(at, s.end);
  }
  if (at < to - 1e-6) out.push({ start: at, end: to });
  return out;
}

// ------------------------------------------------------------------ prices

export interface Price { min: number; max: number; durationMin: number }
/** What a service costs with one barber, or the range across all of them, in the shop or at home. */
export function usePriceList(slug: string) {
  const services = useServices(slug);
  const staff = useStaff(slug);
  const profiles = useQueries({
    queries: (staff.data ?? []).map((s) => ({ queryKey: ["profile", slug, s.id], queryFn: () => api<StaffProfile>(`${salonPath(slug)}/staff/${s.id}`), staleTime: 60_000 })),
  });
  const loaded = profiles.flatMap((p) => (p.data ? [p.data] : []));
  const price = (serviceId: string, who = "any", place: "salon" | "home" = "salon"): Price | null => {
    const from = loaded.filter((p) => (who === "any" || p.id === who) && (place === "salon" || p.homeVisits));
    const hits = from.flatMap((p) => p.services.filter((s) => s.id === serviceId).map((s) => ({ minor: place === "home" ? (s.homePriceMinor ?? s.priceMinor) : s.priceMinor, d: s.durationMin })));
    if (!hits.length) {
      const base = services.data?.find((s) => s.id === serviceId);
      return base && place === "salon" ? { min: base.priceMinor, max: base.priceMinor, durationMin: base.durationMin } : null;
    }
    return { min: Math.min(...hits.map((h) => h.minor)), max: Math.max(...hits.map((h) => h.minor)), durationMin: hits[0]!.d };
  };
  /** One visit of several services. A range only covers barbers who do all of them. */
  const total = (ids: string[], who = "any", place: "salon" | "home" = "salon"): Price | null => {
    if (!ids.length) return null;
    const sums = loaded
      .filter((p) => (who === "any" || p.id === who) && (place === "salon" || p.homeVisits) && ids.every((id) => p.services.some((s) => s.id === id)))
      .map((p) => {
        const own = ids.map((id) => p.services.find((s) => s.id === id)!);
        return { minor: own.reduce((n, s) => n + (place === "home" ? (s.homePriceMinor ?? s.priceMinor) : s.priceMinor), 0) + (place === "home" ? (p.homeVisits?.calloutFeeMinor ?? 0) : 0), d: own.reduce((n, s) => n + s.durationMin, 0) };
      });
    if (!sums.length) return null;
    return { min: Math.min(...sums.map((s) => s.minor)), max: Math.max(...sums.map((s) => s.minor)), durationMin: sums[0]!.d };
  };
  return { services, staff, price, total, profile: (id: string) => loaded.find((p) => p.id === id) };
}

// ------------------------------------------------------------------ booking

export interface HoldInput {
  serviceIds: string[];
  staff: string;
  start: string;
  place: "salon" | "home";
  address?: { line1: string; city?: string; lat: number; lng: number; notes?: string };
}

/** Everything that shows bookings or open times. */
export function useRefreshBookings(slug: string) {
  const qc = useQueryClient();
  return (a?: Appointment) => {
    if (a) qc.setQueryData(["appt", slug, a.id], a);
    for (const k of ["mine", "availability", "usual", "waitlist", "calendar"]) void qc.invalidateQueries({ queryKey: [k, slug] });
  };
}

/** Reserve a time for five minutes. The server decides the price and, for "any", the barber. */
export function useHold(slug: string) {
  const refresh = useRefreshBookings(slug);
  return useMutation({
    mutationFn: (h: HoldInput) => api<Appointment>(`${salonPath(slug)}/appointments`, { method: "POST", body: { ...h, idempotencyKey: Crypto.randomUUID(), source: "app" } }),
    onSuccess: refresh,
    // Somebody may have taken it: show the day as it is now.
    onError: () => refresh(),
  });
}
export function useConfirm(slug: string) {
  const refresh = useRefreshBookings(slug);
  return useMutation({
    mutationFn: async (x: { id: string; groupId: string | null }) => {
      if (!x.groupId) return api<Appointment>(`${salonPath(slug)}/appointments/${x.id}/confirm`, { method: "POST", body: {} });
      const all = (await api<{ appointments: Appointment[] }>(`${salonPath(slug)}/groups/${x.groupId}/confirm`, { method: "POST", body: {} })).appointments;
      return all.find((a) => a.id === x.id) ?? all[0]!;
    },
    onSuccess: refresh,
  });
}
/** Let a held time go, for somebody who changes his mind. Nobody waits for the answer: the hold ends by itself anyway. */
export function releaseHold(slug: string, ids: string[]) {
  return Promise.all(ids.map((id) => api(`${salonPath(slug)}/appointments/${id}/cancel`, { method: "POST", body: {} }).catch(() => null)));
}
