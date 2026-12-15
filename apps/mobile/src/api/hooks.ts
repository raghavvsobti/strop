import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import {
  api,
  type Appointment,
  type Availability,
  type Calendar,
  type Earnings,
  type Evaluation,
  type ManagedService,
  type StaffProfile,
  type Team,
  type IncomeReport,
  type Me,
  type Policies,
  type Salon,
  type Service,
  type StaffMember,
  tokens,
} from "./client";

export function useSignedIn(): boolean {
  return useSyncExternalStore(tokens.subscribe, tokens.signedIn, tokens.signedIn);
}

const base = (slug: string) => `/v1/salons/${encodeURIComponent(slug)}`;

export const useSalon = (slug: string) =>
  useQuery({ queryKey: ["salon", slug], queryFn: () => api<Salon>(base(slug)), staleTime: 60_000 });

export const useServices = (slug: string) =>
  useQuery({ queryKey: ["services", slug], queryFn: async () => (await api<{ services: Service[] }>(`${base(slug)}/services`)).services });

export const useStaff = (slug: string) =>
  useQuery({ queryKey: ["staff", slug], queryFn: async () => (await api<{ staff: StaffMember[] }>(`${base(slug)}/staff`)).staff });

export function useAvailability(
  slug: string,
  args: { date: string; serviceIds: string[]; staff: string; place: "salon" | "home"; lat?: number; lng?: number },
) {
  const params = new URLSearchParams({ date: args.date, serviceIds: args.serviceIds.join(","), staff: args.staff, place: args.place });
  if (args.lat !== undefined) params.set("lat", String(args.lat));
  if (args.lng !== undefined) params.set("lng", String(args.lng));
  return useQuery({
    queryKey: ["availability", slug, params.toString()],
    queryFn: () => api<Availability>(`${base(slug)}/availability?${params}`),
    enabled: args.serviceIds.length > 0 && (args.place === "salon" || args.lat !== undefined),
    staleTime: 15_000,
  });
}

export const useMe = () => {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/v1/me"), enabled: signedIn });
};

export function useMyAppointments(slug: string) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: ["mine", slug],
    queryFn: async () => (await api<{ appointments: Appointment[] }>(`${base(slug)}/me/appointments`)).appointments,
    enabled: signedIn,
  });
}

export const useAppointment = (slug: string, id: string | undefined) =>
  useQuery({ queryKey: ["appt", slug, id], queryFn: () => api<Appointment>(`${base(slug)}/appointments/${id}`), enabled: !!id });

export const useStaffProfile = (slug: string, id: string) =>
  useQuery({ queryKey: ["profile", slug, id], queryFn: () => api<StaffProfile>(`${base(slug)}/staff/${id}`) });

export const useEvaluation = (slug: string, from: string, to: string) =>
  useQuery({ queryKey: ["evaluation", slug, from, to], queryFn: () => api<Evaluation>(`${base(slug)}/reports/evaluation?from=${from}&to=${to}`) });

export const useEarnings = (slug: string, staffId: string | undefined, from: string, to: string) =>
  useQuery({
    queryKey: ["earnings", slug, staffId, from, to],
    queryFn: () => api<Earnings>(`${base(slug)}/staff/${staffId}/earnings?from=${from}&to=${to}`),
    enabled: !!staffId,
  });

export const useTeam = (slug: string) => useQuery({ queryKey: ["team", slug], queryFn: () => api<Team>(`${base(slug)}/team`) });

export const useManageServices = (slug: string) =>
  useQuery({ queryKey: ["manage-services", slug], queryFn: () => api<{ services: ManagedService[] }>(`${base(slug)}/manage/services`) });

/** Owner changes: send, then refresh everything that shows the catalog. */
export function useManage<T>(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: "POST" | "PATCH" | "PUT"; body: unknown }) => api<T>(`${base(slug)}/${path}`, { method, body }),
    onSuccess: () => {
      for (const k of ["team", "manage-services", "services", "staff", "availability", "salon", "profile"]) qc.invalidateQueries({ queryKey: [k, slug] });
    },
  });
}

export const useCalendar = (slug: string, date: string) =>
  useQuery({
    queryKey: ["calendar", slug, date],
    queryFn: () => api<Calendar>(`${base(slug)}/calendar?date=${date}`),
    refetchInterval: 20_000,
  });

export const usePolicies = (slug: string) =>
  useQuery({ queryKey: ["policies", slug], queryFn: () => api<Policies>(`${base(slug)}/policies`) });

export const useIncome = (slug: string, from: string, to: string) =>
  useQuery({ queryKey: ["income", slug, from, to], queryFn: () => api<IncomeReport>(`${base(slug)}/reports/income?from=${from}&to=${to}`) });

export const useLedger = (slug: string) =>
  useQuery({
    queryKey: ["ledger", slug],
    queryFn: () => api<{ balances: { staffId: string; name: string; balanceMinor: number; entries: number }[] }>(`${base(slug)}/ledger`),
  });

/** Post to an appointment action and refresh every view that shows bookings. */
export function useAppointmentAction(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, body }: { id: string; action: string; body?: unknown }) =>
      api<Appointment>(`${base(slug)}/appointments/${id}/${action}`, { method: "POST", body: body ?? {} }),
    onSuccess: (appt) => {
      qc.setQueryData(["appt", slug, appt.id], appt);
      qc.invalidateQueries({ queryKey: ["calendar", slug] });
      qc.invalidateQueries({ queryKey: ["mine", slug] });
      qc.invalidateQueries({ queryKey: ["availability", slug] });
      qc.invalidateQueries({ queryKey: ["ledger", slug] });
    },
  });
}

export const salonPath = base;
