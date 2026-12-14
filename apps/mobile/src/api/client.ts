import type { AppointmentStatus, Policy, Quote, WeeklyHours } from "@strop/domain";
import { storage } from "./storage";

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

export const tokens = {
  async load() {
    accessToken = await storage.get("strop.access");
    refreshToken = await storage.get("strop.refresh");
  },
  async set(a: string | null, r: string | null) {
    accessToken = a;
    refreshToken = r;
    await storage.set("strop.access", a);
    await storage.set("strop.refresh", r);
    listeners.forEach((l) => l());
  },
  signedIn: () => accessToken !== null,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

async function tryRefresh(): Promise<boolean> {
  if (!refreshToken) return false;
  refreshing ??= (async () => {
    try {
      const r = await fetch(`${API_URL}/v1/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
      if (!r.ok) {
        await tokens.set(null, null);
        return false;
      }
      const body = await r.json();
      await tokens.set(body.accessToken, body.refreshToken);
      return true;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "offline", "Can't reach Strop. Check your connection.");
  }
  if (res.status === 401 && !retried && accessToken && (await tryRefresh())) return api<T>(path, init, true);
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, body?.code ?? "error", body?.title ?? "Something went wrong");
  return body as T;
}

// ------------------------------------------------------------------ types

export interface Salon {
  name: string;
  slug: string;
  kind: "salon" | "solo";
  currency: string;
  theme: { base?: string; accent?: string };
  branch: { name: string; address: string; timezone: string };
  openingHours: WeeklyHours[];
  cancellation: { salonCutoffHours: number; homeCutoffHours: number };
}
export interface Service {
  id: string;
  name: string;
  kind: "main" | "addon";
  priceMinor: number;
  durationMin: number;
  bookableAlone?: boolean;
}
export interface StaffMember {
  id: string;
  name: string;
  bio: string;
  serviceIds: string[];
  homeVisits: boolean;
  rating: { average: number; count: number } | null;
}
export interface AvailabilityOption {
  staffId: string;
  staffName: string;
  quote: Quote;
  slots: string[];
}
export interface Availability {
  date: string;
  timezone: string;
  currency: string;
  options: AvailabilityOption[];
  excluded: { staffId: string; reason: string }[];
}
export interface Appointment {
  id: string;
  status: AppointmentStatus;
  place: "salon" | "home";
  start: string;
  end: string;
  staff: { id: string; name: string };
  customer: { name: string; phone?: string | null };
  items: { serviceId: string; name: string; priceMinor: number; durationMin: number }[];
  servicesMinor: number;
  calloutFeeMinor: number;
  totalMinor: number;
  feeMinor: number;
  currency: string;
  source: string;
  holdExpiresAt: string | null;
  respondBy: string | null;
  address: { line1?: string; city?: string; hidden?: true; area?: string } | null;
  payment: { method: string; tipMinor: number; collectedBy: string; salonMinor?: number; barberMinor?: number } | null;
  review: { ratingCut: number | null; ratingBeard: number | null; ratingService: number; comment: string } | null;
}
export interface Me {
  user: { id: string; name: string; phone: string };
  memberships: { slug: string; name: string; kind: string; role: "owner" | "admin" | "barber" }[];
}
export interface Calendar {
  date: string;
  timezone: string;
  staff: { id: string; name: string; working: { start: string; end: string }[] }[];
  appointments: Appointment[];
}
export interface Policies {
  defaults: Policy;
  salon: Partial<Policy>;
  effective: Policy;
  staffOverridable: string[];
  staff: { id: string; name: string; commissionBps: number; overrides: Partial<Policy>; effective: Policy }[];
}
export interface IncomeReport {
  totals: { visits: number; incomeMinor: number; tipsMinor: number; salonMinor: number; barberMinor: number };
  byStaff: { staffId: string; name: string; visits: number; incomeMinor: number; tipsMinor: number }[];
  byService: { name: string; count: number; incomeMinor: number }[];
  byMethod: { method: string; count: number; amountMinor: number }[];
  noShowRate: number;
  currency: string | null;
}
