import type { NewSalon, NotifyPrefs, PlatformSalon, Session } from "@strop/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { deviceLabel, forgetDevice, rememberPerson } from "../account/device";
import { isSlug } from "../account/path";
import { todayIn } from "../state/time";
import { api, ApiError, type Appointment, type Calendar, type Me, type Salon, tokens } from "./client";
import { salonPath, useSignedIn } from "./hooks";

// ------------------------------------------------------------------ sign-in

export const startCode = (phone: string) => api<{ devCode?: string }>("/v1/auth/otp/start", { method: "POST", body: { phone } });

/** Check the code, keep the session, and read who this is. */
export async function finishCode(phone: string, code: string): Promise<Me | null> {
  const r = await api<{ accessToken: string; refreshToken: string }>("/v1/auth/otp/verify", { method: "POST", body: { phone, code, device: deviceLabel() } });
  await tokens.set(r.accessToken, r.refreshToken);
  // Signed in by now. When this read fails the next screen asks again.
  const me = await api<Me>("/v1/me").catch(() => null);
  await rememberPerson({ name: me?.user.name ?? "", phone });
  return me;
}

/** True while a sign-out runs, so screens that need an account do not send the person to sign-in. */
let leaving = false;
export const isLeaving = () => leaving;
/** End the session here and on the server, and forget what this device knew about the person. */
export async function leave(go: () => void, endSession = true) {
  leaving = true;
  try {
    await forgetDevice();
    if (endSession) await tokens.signOut();
    else await tokens.set(null, null);
    go();
  } finally {
    setTimeout(() => { leaving = false; }, 1500);
  }
}

// ------------------------------------------------------------------ me

export interface MePatch { name?: string; email?: string | null; language?: "en" | "ar"; notify?: NotifyPrefs }
export function useUpdateMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: MePatch) => api<Me>("/v1/me", { method: "PATCH", body }),
    onSuccess: (me) => {
      qc.setQueryData(["me"], me);
      void rememberPerson({ name: me.user.name, phone: me.user.phone });
    },
  });
}

export function useSessions() {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: ["sessions"], queryFn: async () => (await api<{ sessions: Session[] }>("/v1/me/sessions")).sessions, enabled: signedIn });
}
export function useEndSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/v1/me/sessions/${id}`, { method: "DELETE" }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}
export const signOutEverywhere = () => api("/v1/me/sign-out-everywhere", { method: "POST", body: {} });
export const deleteMe = (confirmName: string) => api<{ ok: true; undoUntil: string }>("/v1/me", { method: "DELETE", body: { confirmName } });

// ------------------------------------------------------------------ salons

/** The salon a screen belongs to. Quiet when there is none. */
export const useSalonMaybe = (slug: string | null | undefined) =>
  useQuery({ queryKey: ["salon", slug], queryFn: () => api<Salon>(salonPath(slug!)), staleTime: 60_000, enabled: !!slug });

export function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => { const id = setTimeout(() => setV(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}
/** Is this salon code free? Asks a moment after the last letter. */
export function useSlugCheck(slug: string) {
  const asked = useDebounced(slug);
  const q = useQuery({
    queryKey: ["slug", asked],
    queryFn: () => api<{ slug: string; free: boolean; suggestion: string | null }>(`/v1/slugs/${encodeURIComponent(asked)}`),
    enabled: isSlug(asked), staleTime: 10_000,
  });
  return { ...q, settled: asked === slug && q.data !== undefined && !q.isFetching };
}
export function useOpenSalon() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: NewSalon) => api<{ slug: string }>("/v1/salons", { method: "POST", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export interface ImportResult { added: number; doubles: number; invalid: { row: number; reason: string }[] }
/** Send customers in parts of 1000. The server counts rows from 1; `row` here counts from 0 over the whole list. */
export function useImport(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rows: { name: string; phone: string }[]) => {
      const sum: ImportResult = { added: 0, doubles: 0, invalid: [] };
      for (let i = 0; i < rows.length; i += 1000) {
        const r = await api<ImportResult>(`${salonPath(slug)}/customers/import`, { method: "POST", body: { rows: rows.slice(i, i + 1000) } });
        sum.added += r.added; sum.doubles += r.doubles;
        sum.invalid.push(...r.invalid.map((x) => ({ ...x, row: x.row - 1 + i })));
      }
      return sum;
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["customers", slug] }); void qc.invalidateQueries({ queryKey: ["setup", slug] }); },
  });
}

/** Visits of today that still need something: not arrived, in the chair, or not paid. */
export async function openVisits(slug: string, zone: string): Promise<Appointment[]> {
  const cal = await api<Calendar>(`${salonPath(slug)}/calendar?date=${todayIn(zone)}`);
  const now = Date.now();
  return cal.appointments.filter((a) =>
    a.status === "checked_in" || a.status === "in_chair" || (a.status === "booked" && Date.parse(a.start) < now) || (a.status === "completed" && !a.payment && a.totalMinor > 0));
}

// ------------------------------------------------------------------ platform

export function usePlatformSalons(on: boolean) {
  return useQuery({ queryKey: ["platform"], queryFn: async () => (await api<{ salons: PlatformSalon[] }>("/v1/platform/salons")).salons, enabled: on });
}
export function useSalonStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, status }: { slug: string; status: PlatformSalon["status"] }) => api(`/v1/platform/salons/${encodeURIComponent(slug)}/status`, { method: "POST", body: { status } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["platform"] }),
  });
}

export const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404;
