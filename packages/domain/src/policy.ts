import { z } from "zod";

/** A fee charged for a late cancellation or a no-show. */
export const Fee = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("fixed"), amountMinor: z.number().int().min(0) }),
  z.object({ kind: z.literal("percent"), bps: z.number().int().min(0).max(10_000) }),
]);
export type Fee = z.infer<typeof Fee>;

export const NoShowFee = z.union([Fee, z.object({ kind: z.literal("keep_deposit") })]);
export type NoShowFee = z.infer<typeof NoShowFee>;

export const SalonShare = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  /** The salon keeps what the barber's commission leaves, as for salon bookings. */
  z.object({ kind: z.literal("commission") }),
  z.object({ kind: z.literal("percent"), bps: z.number().int().min(0).max(10_000) }),
  z.object({ kind: z.literal("fixed"), amountMinor: z.number().int().min(0) }),
]);
export type SalonShare = z.infer<typeof SalonShare>;

export const PayTiming = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("after") }),
  z.object({
    kind: z.literal("deposit"),
    amount: z.union([
      z.object({ kind: z.literal("fixed"), amountMinor: z.number().int().min(1) }),
      z.object({ kind: z.literal("percent"), bps: z.number().int().min(1).max(10_000) }),
    ]),
    newCustomersOnly: z.boolean(),
  }),
  z.object({ kind: z.literal("prepay") }),
]);
export type PayTiming = z.infer<typeof PayTiming>;

/** Every configurable policy key, its type and its platform default. */
export const POLICY_SCHEMA = {
  "home.salonShare": { schema: SalonShare, default: { kind: "commission" } as SalonShare },
  "home.shareBase": { schema: z.enum(["service", "service_and_callout"]), default: "service" as const },
  "home.tips": { schema: z.enum(["barber", "split"]), default: "barber" as const },
  "home.barberOverride": { schema: z.enum(["allowed", "locked"]), default: "locked" as const },
  "collect.home": { schema: z.enum(["salon", "barber", "customer_choice"]), default: "salon" as const },
  "pay.salon": { schema: PayTiming, default: { kind: "after" } as PayTiming },
  "pay.home": { schema: PayTiming, default: { kind: "after" } as PayTiming },
  "safety.verifiedPhoneHome": { schema: z.boolean(), default: true },
  "safety.newCustomersHome": { schema: z.enum(["allowed", "deposit", "blocked"]), default: "allowed" as const },
  "safety.homeCancelCutoffHours": { schema: z.number().int().min(0).max(168), default: 6 },
  "safety.salonCancelCutoffHours": { schema: z.number().int().min(0).max(168), default: 2 },
  "safety.lateCancelFee": { schema: Fee, default: { kind: "none" } as Fee },
  "safety.noShowFee": { schema: NoShowFee, default: { kind: "none" } as NoShowFee },
  "safety.noShowLimit": { schema: z.number().int().min(0).max(50), default: 3 },
  "safety.liveArrival": { schema: z.boolean(), default: true },
} as const;

export type PolicyKey = keyof typeof POLICY_SCHEMA;
export type Policy = { [K in PolicyKey]: z.infer<(typeof POLICY_SCHEMA)[K]["schema"]> };
export const POLICY_KEYS = Object.keys(POLICY_SCHEMA) as PolicyKey[];

/** Keys a barber may set for himself when the owner allows overrides. */
export const STAFF_OVERRIDABLE: readonly PolicyKey[] = ["home.salonShare", "home.shareBase", "home.tips", "collect.home"];

/** Features that need online payments, not yet available on the platform. */
export const ONLINE_PAYMENTS_ENABLED = false;

/** Ceilings the platform owner sets per plan. */
export interface PlanLimits {
  maxFeeBps: number;
  maxFeeMinor: number;
  maxSalonShareBps: number;
}

export const DEFAULT_LIMITS: PlanLimits = { maxFeeBps: 5_000, maxFeeMinor: 10_000, maxSalonShareBps: 5_000 };

export function platformDefaults(): Policy {
  const out = {} as Record<string, unknown>;
  for (const key of POLICY_KEYS) out[key] = structuredClone(POLICY_SCHEMA[key].default);
  return out as Policy;
}

export class PolicyError extends Error {
  constructor(
    public key: string,
    message: string,
  ) {
    super(message);
  }
}

function checkFee(key: string, fee: { kind: string; bps?: number; amountMinor?: number }, limits: PlanLimits) {
  if (fee.kind === "percent" && (fee.bps ?? 0) > limits.maxFeeBps) {
    throw new PolicyError(key, `Fee is above the plan limit of ${limits.maxFeeBps / 100}%`);
  }
  if (fee.kind === "fixed" && (fee.amountMinor ?? 0) > limits.maxFeeMinor) {
    throw new PolicyError(key, "Fee is above the plan limit");
  }
}

/** Parse and check one value. Returns the parsed value or throws PolicyError. */
export function validatePolicyValue<K extends PolicyKey>(
  key: K,
  value: unknown,
  limits: PlanLimits = DEFAULT_LIMITS,
  onlinePayments = ONLINE_PAYMENTS_ENABLED,
): Policy[K] {
  const entry = POLICY_SCHEMA[key];
  if (!entry) throw new PolicyError(key, "Unknown setting");
  const parsed = entry.schema.safeParse(value);
  if (!parsed.success) throw new PolicyError(key, parsed.error.issues[0]?.message ?? "Invalid value");
  const v = parsed.data as Policy[K];

  if (key === "safety.lateCancelFee" || key === "safety.noShowFee") checkFee(key, v as Fee, limits);
  if (key === "home.salonShare") {
    const s = v as SalonShare;
    if (s.kind === "percent" && s.bps > limits.maxSalonShareBps) {
      throw new PolicyError(key, `Salon share is above the plan limit of ${limits.maxSalonShareBps / 100}%`);
    }
  }
  if (!onlinePayments) {
    const needsOnline =
      ((key === "pay.salon" || key === "pay.home") && (v as PayTiming).kind !== "after") ||
      (key === "safety.newCustomersHome" && v === "deposit") ||
      (key === "safety.noShowFee" && (v as NoShowFee).kind === "keep_deposit");
    if (needsOnline) throw new PolicyError(key, "This option needs online payments, which are not switched on yet");
  }
  return v;
}

export interface PolicyLayer {
  [key: string]: unknown;
}

/**
 * Effective policy: barber override (only overridable keys, only when the salon allows it),
 * then the salon's own setting, then the platform default.
 */
export function resolvePolicy(salon: PolicyLayer, staff: PolicyLayer = {}): Policy {
  const out = platformDefaults() as Record<string, unknown>;
  for (const key of POLICY_KEYS) {
    if (key in salon) out[key] = salon[key];
  }
  if (out["home.barberOverride"] === "allowed") {
    for (const key of STAFF_OVERRIDABLE) {
      if (key in staff) out[key] = staff[key];
    }
  }
  return out as Policy;
}
