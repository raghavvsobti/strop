import type {
  CheckoutInput, CheckoutQuote, Cut, CustomerCard, DueCustomer, GiftCard, Growth, LineShop, MyChair, Product, Receipt, TimeOff,
} from "@strop/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, type Appointment } from "./client";
import { salonPath, useSignedIn } from "./hooks";

/** No access is an answer, not a failure to repeat. */
const denied = (e: unknown) => e instanceof ApiError && (e.status === 403 || e.status === 404);

export const useMyChair = (slug: string) => {
  const on = useSignedIn();
  return useQuery({ queryKey: ["my-chair", slug], queryFn: () => api<MyChair>(`${salonPath(slug)}/my-chair`), enabled: on });
};

/** Everything that shows a booking or money for it. */
export function useRefresh(slug: string) {
  const qc = useQueryClient();
  return (...extra: string[]) => {
    for (const k of ["appt", "appointment", "calendar", "requests", "availability", "line", "line-shop", "ledger", "earnings", "today", "day", "card", ...extra]) void qc.invalidateQueries({ queryKey: [k, slug] });
  };
}

/** Send a change, then refresh what it touches. */
export function useSend<T = unknown, B = unknown>(slug: string, extra: string[] = []) {
  const refresh = useRefresh(slug);
  return useMutation({
    mutationFn: ({ path, method = "POST", body }: { path: string; method?: "POST" | "PUT" | "PATCH" | "DELETE"; body?: B }) =>
      api<T>(`${salonPath(slug)}/${path}`, { method, body: body === undefined && method !== "DELETE" ? {} : body }),
    onSuccess: () => refresh(...extra),
  });
}

/** Home visits waiting for his answer, on any day. */
export function useRequests(slug: string) {
  const on = useSignedIn();
  return useQuery({ queryKey: ["requests", slug], queryFn: async () => (await api<{ appointments: Appointment[] }>(`${salonPath(slug)}/my-chair/requests`)).appointments, enabled: on, refetchInterval: 30_000 });
}

export const useLineShop = (slug: string) =>
  useQuery({ queryKey: ["line-shop", slug], queryFn: () => api<LineShop>(`${salonPath(slug)}/line/shop`), refetchInterval: 20_000 });

export const useCard = (slug: string, customerId: string | undefined) =>
  useQuery({ queryKey: ["card", slug, customerId], queryFn: () => api<CustomerCard>(`${salonPath(slug)}/customers/${customerId}/card`), enabled: !!customerId });

export function useSaveCard(slug: string, customerId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { skinNote?: string; preferences?: string }) => api<CustomerCard>(`${salonPath(slug)}/customers/${customerId}/card`, { method: "PUT", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["card", slug, customerId] }),
  });
}

export function useSaveCut(slug: string, id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Omit<Cut, "id" | "appointmentId" | "staff" | "at">) => api<Cut>(`${salonPath(slug)}/appointments/${id}/cut`, { method: "PUT", body }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["card", slug] }); void qc.invalidateQueries({ queryKey: ["cuts", slug] }); },
  });
}

export type QuoteInput = Omit<CheckoutInput, "tenders" | "collectedBy">;
export const useCheckoutQuote = (slug: string, id: string, body: QuoteInput, enabled: boolean) =>
  useQuery({
    queryKey: ["quote", slug, id, JSON.stringify(body)],
    queryFn: () => api<CheckoutQuote>(`${salonPath(slug)}/appointments/${id}/quote`, { method: "POST", body }),
    enabled, placeholderData: keepPreviousData, staleTime: 10_000,
  });

export function useCheckout(slug: string, id: string) {
  const qc = useQueryClient();
  const refresh = useRefresh(slug);
  return useMutation({
    mutationFn: (body: CheckoutInput) => api<{ receipt: Receipt; appointment: Appointment }>(`${salonPath(slug)}/appointments/${id}/checkout`, { method: "POST", body }),
    onSuccess: (r) => {
      qc.setQueryData(["appt", slug, id], r.appointment);
      refresh("products", "packs", "income", "receipt");
    },
  });
}

export const useReceipt = (slug: string, id: string, enabled: boolean) =>
  useQuery({ queryKey: ["receipt", slug, id], queryFn: () => api<Receipt>(`${salonPath(slug)}/appointments/${id}/receipt`), enabled });

/** Things to sell. Empty when this person may not see the shelf. */
export const useShelf = (slug: string) =>
  useQuery({
    queryKey: ["products", slug, "shelf"],
    queryFn: async () => {
      try {
        return (await api<{ products: Product[] }>(`${salonPath(slug)}/products`)).products.filter((p) => p.active && p.priceMinor !== null);
      } catch (e) {
        if (denied(e)) return [];
        throw e;
      }
    },
  });

export const findGiftCard = (slug: string, code: string) => api<GiftCard>(`${salonPath(slug)}/gift-cards/${encodeURIComponent(code)}`);

export const useDue = (slug: string, staffId: string | undefined) =>
  useQuery({
    queryKey: ["due", slug, staffId],
    queryFn: async () => (await api<{ due: DueCustomer[] }>(`${salonPath(slug)}/due?staffId=${staffId}`)).due,
    enabled: !!staffId,
  });
export interface OutreachResult { willSend: number; sent: number; skipped: { noConsent: number; tooSoon: number; noPhone: number } }

export const useGrowth = (slug: string, staffId: string | undefined) =>
  useQuery({ queryKey: ["growth", slug, staffId], queryFn: () => api<Growth>(`${salonPath(slug)}/staff/${staffId}/growth?weeks=12`), enabled: !!staffId });

export type { TimeOff };
