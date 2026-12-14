import { assertMinor, type Minor, sum } from "./money.js";

export type Place = "salon" | "home";
export type ServiceKind = "main" | "addon";

export interface ServiceBase {
  id: string;
  name: string;
  kind: ServiceKind;
  priceMinor: Minor;
  durationMin: number;
  /** Cleanup minutes after a salon booking. */
  bufferMin: number;
  /** Whether an add-on is bookable without a main service. */
  bookableAlone?: boolean;
}

/** An override. A null staffId means any barber; a null place means any place. */
export interface Rate {
  staffId: string | null;
  serviceId: string;
  place: Place | null;
  priceMinor: Minor;
  durationMin: number | null;
}

export type RateSource = "staff_place" | "staff" | "place" | "base";

export interface ResolvedRate {
  serviceId: string;
  name: string;
  priceMinor: Minor;
  durationMin: number;
  source: RateSource;
}

/**
 * Price and duration of one service for one barber at one place.
 * First match wins: barber + place, barber + any place, any barber + place, base.
 */
export function resolveRate(
  service: ServiceBase,
  rates: readonly Rate[],
  staffId: string,
  place: Place,
): ResolvedRate {
  const own = rates.filter((r) => r.serviceId === service.id);
  const order: [RateSource, (r: Rate) => boolean][] = [
    ["staff_place", (r) => r.staffId === staffId && r.place === place],
    ["staff", (r) => r.staffId === staffId && r.place === null],
    ["place", (r) => r.staffId === null && r.place === place],
  ];
  for (const [source, match] of order) {
    const hit = own.find(match);
    if (hit) {
      assertMinor(hit.priceMinor, "rate price");
      return {
        serviceId: service.id,
        name: service.name,
        priceMinor: hit.priceMinor,
        durationMin: hit.durationMin ?? service.durationMin,
        source,
      };
    }
  }
  return {
    serviceId: service.id,
    name: service.name,
    priceMinor: service.priceMinor,
    durationMin: service.durationMin,
    source: "base",
  };
}

export interface HomeTerms {
  calloutFeeMinor: Minor;
  minOrderMinor: Minor;
  travelBufferMin: number;
}

export interface Quote {
  items: ResolvedRate[];
  servicesMinor: Minor;
  calloutFeeMinor: Minor;
  totalMinor: Minor;
  durationMin: number;
  /** Minutes blocked before the service. */
  beforeMin: number;
  /** Minutes blocked after the service. */
  afterMin: number;
}

export class QuoteError extends Error {
  constructor(
    public code: "no_services" | "addon_alone" | "not_offered" | "below_min_order" | "unknown_service",
    message: string,
  ) {
    super(message);
  }
}

/** Full price and timing for a booking. Throws QuoteError for invalid combinations. */
export function quote(args: {
  services: readonly ServiceBase[];
  serviceIds: readonly string[];
  rates: readonly Rate[];
  staffId: string;
  offeredServiceIds: ReadonlySet<string>;
  place: Place;
  home?: HomeTerms;
}): Quote {
  if (args.serviceIds.length === 0) throw new QuoteError("no_services", "Pick at least one service");
  const picked = args.serviceIds.map((id) => {
    const s = args.services.find((x) => x.id === id);
    if (!s) throw new QuoteError("unknown_service", `Unknown service ${id}`);
    if (!args.offeredServiceIds.has(id)) throw new QuoteError("not_offered", `${s.name} is not offered by this barber`);
    return s;
  });
  const hasMain = picked.some((s) => s.kind === "main");
  const loneAddon = picked.find((s) => s.kind === "addon" && !s.bookableAlone);
  if (!hasMain && loneAddon) {
    throw new QuoteError("addon_alone", `${loneAddon.name} needs a main service`);
  }
  const items = picked.map((s) => resolveRate(s, args.rates, args.staffId, args.place));
  const servicesMinor = sum(items.map((i) => i.priceMinor));
  const durationMin = items.reduce((m, i) => m + i.durationMin, 0);

  if (args.place === "home") {
    if (!args.home) throw new Error("Home terms are required for a home visit");
    if (servicesMinor < args.home.minOrderMinor) {
      throw new QuoteError("below_min_order", "Home visits have a minimum order");
    }
    return {
      items,
      servicesMinor,
      calloutFeeMinor: args.home.calloutFeeMinor,
      totalMinor: servicesMinor + args.home.calloutFeeMinor,
      durationMin,
      beforeMin: args.home.travelBufferMin,
      afterMin: args.home.travelBufferMin,
    };
  }
  const afterMin = Math.max(0, ...picked.map((s) => s.bufferMin));
  return { items, servicesMinor, calloutFeeMinor: 0, totalMinor: servicesMinor, durationMin, beforeMin: 0, afterMin };
}
