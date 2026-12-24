import type { AppointmentStatus, LayoutName, MyAccount, Policy, Quote, ThemeName, WeeklyHours } from "@strop/domain";
import { storage } from "./storage";

const BUILT_IN_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/$/, "");
/** Test builds let the tester type the server address. Store builds never show this. */
export const SERVER_SETTING = process.env.EXPO_PUBLIC_SERVER_SETTING === "1";
let apiUrl = BUILT_IN_URL || "http://localhost:4000";
const serverListeners = new Set<() => void>();

export const server = {
  get: () => apiUrl,
  builtIn: BUILT_IN_URL,
  async load() {
    if (!SERVER_SETTING) return;
    const saved = await storage.get("strop.server");
    if (saved) apiUrl = saved;
  },
  /** Point the app at another backend. Signs out, since accounts belong to one server. */
  async set(url: string) {
    const clean = url.trim().replace(/\/$/, "");
    if (!/^https?:\/\/[^\s/]+/.test(clean)) throw new Error("Write the full address, like https://strop-api.onrender.com");
    apiUrl = clean;
    await storage.set("strop.server", clean);
    await tokens.set(null, null);
    serverListeners.forEach((l) => l());
  },
  subscribe(fn: () => void) {
    serverListeners.add(fn);
    return () => serverListeners.delete(fn);
  },
};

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
    await server.load();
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
  /** End this session on the server too, then forget it here. Works offline: the device still signs out. */
  async signOut() {
    const token = refreshToken;
    if (token) {
      // Never let a slow network keep somebody signed in on this phone.
      const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(5000) : undefined;
      await fetch(`${apiUrl}/v1/auth/logout`, { signal, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: token }) }).catch(() => {});
    }
    await tokens.set(null, null);
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

async function tryRefresh(): Promise<boolean> {
  if (!refreshToken) return false;
  refreshing ??= (async () => {
    try {
      const r = await fetch(`${apiUrl}/v1/auth/refresh`, {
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
    res = await fetch(`${apiUrl}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "offline", SERVER_SETTING ? `Can't reach the server at ${apiUrl}.` : "Can't reach the salon. Check your connection.");
  }
  if (res.status === 401 && !retried && accessToken && (await tryRefresh())) return api<T>(path, init, true);
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    if (res.ok) throw new ApiError(res.status, "bad_answer", "The server sent something we could not read. Try again.");
  }
  if (!res.ok) throw new ApiError(res.status, body?.code ?? "error", body?.title ?? "Something went wrong");
  return body as T;
}

// ------------------------------------------------------------------ types

export interface Salon {
  name: string;
  slug: string;
  kind: "salon" | "solo";
  currency: string;
  theme: { base?: ThemeName; accent?: string; layout?: LayoutName };
  branch: { name: string; address: string; timezone: string; phone?: string };
  openingHours: WeeklyHours[];
  cancellation: { salonCutoffHours: number; homeCutoffHours: number; lateFee?: Policy["safety.lateCancelFee"] };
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
  taken: string[];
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
  /** `id` and `phone` reach the shop side only. */
  customer: { id?: string; name: string; phone?: string | null };
  /** The account holder, when somebody else sits in the chair. */
  guestOf: string | null;
  groupId: string | null;
  note: string;
  confirmedAt: string | null;
  arrivedAt: string | null;
  startedAt: string | null;
  leftAt: string | null;
  items: { serviceId: string; name: string; priceMinor: number; durationMin: number }[];
  servicesMinor: number;
  calloutFeeMinor: number;
  totalMinor: number;
  feeMinor: number;
  currency: string;
  source: string;
  holdExpiresAt: string | null;
  respondBy: string | null;
  address: { line1?: string; city?: string; lat?: number; lng?: number; hidden?: true; area?: string } | null;
  payment: { method: string; tipMinor: number; collectedBy: string; salonMinor?: number; barberMinor?: number } | null;
  review: { ratingCut: number | null; ratingBeard: number | null; ratingService: number; comment: string } | null;
}
export type Me = MyAccount;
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

export interface StaffProfile {
  id: string;
  name: string;
  bio: string;
  homeVisits: { calloutFeeMinor: number; radiusKm: number } | null;
  services: { id: string; name: string; kind: "main" | "addon"; durationMin: number; priceMinor: number; homePriceMinor: number | null }[];
  rating: { count: number; cut: number | null; beard: number | null; service: number | null } | null;
  reviewCount: number;
  reviews: { by: string; ratingService: number; comment: string; at: string; reply: string | null }[];
}
export interface Scorecard {
  staffId: string;
  name: string;
  visits: number;
  incomeMinor: number;
  tipsMinor: number;
  reviews: number;
  ratingCut: number | null;
  ratingBeard: number | null;
  ratingService: number | null;
  noShows: number;
  returningRate: number | null;
  utilization: number | null;
}
export interface Evaluation {
  salonMedian: { ratingCut: number | null; ratingBeard: number | null; ratingService: number | null; returningRate: number | null; utilization: number | null; incomeMinor: number | null };
  staff: Scorecard[];
}
export interface Earnings {
  visits: number;
  earnedMinor: number;
  tipsMinor: number;
  byDay: { date: string; visits: number; earnedMinor: number; tipsMinor: number }[];
}
export interface TeamMember {
  id: string;
  name: string;
  phone: string;
  commissionPercent: number;
  active: boolean;
  homeVisits: boolean;
  shifts: { weekday: number; from: string; to: string }[];
  serviceIds: string[];
}
export interface Team {
  staff: TeamMember[];
}
export interface ManagedService {
  id: string;
  name: string;
  kind: "main" | "addon";
  durationMin: number;
  bufferMin: number;
  priceMinor: number;
  bookableAlone: boolean;
  active: boolean;
}
