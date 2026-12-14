import { applyBps, assertMinor, type Minor } from "./money.js";
import type { Policy } from "./policy.js";
import type { Place } from "./pricing.js";

export type Collector = "salon" | "barber";

export interface SettlementInput {
  place: Place;
  servicesMinor: Minor;
  calloutFeeMinor: Minor;
  tipMinor: Minor;
  /** Barber's share of salon bookings, in basis points. */
  commissionBps: number;
  collectedBy: Collector;
  policy: Pick<Policy, "home.salonShare" | "home.shareBase" | "home.tips">;
  /** Solo accounts have no salon to pay. */
  solo?: boolean;
}

export interface Settlement {
  salonMinor: Minor;
  barberMinor: Minor;
  /** What one side owes the other after this payment, if anything. */
  owed: { direction: "salon_owes_barber" | "barber_owes_salon"; amountMinor: Minor } | null;
}

/** Split one paid visit between the salon and the barber, and work out who owes whom. */
export function settle(input: SettlementInput): Settlement {
  assertMinor(input.servicesMinor, "services");
  assertMinor(input.calloutFeeMinor, "call-out fee");
  assertMinor(input.tipMinor, "tip");
  const gross = input.servicesMinor + input.calloutFeeMinor + input.tipMinor;
  if (input.solo) return { salonMinor: 0, barberMinor: gross, owed: null };

  let salonMinor: Minor;
  if (input.place === "salon") {
    salonMinor = input.servicesMinor - applyBps(input.servicesMinor, input.commissionBps);
    // Call-out fees do not apply in the salon. Tips go to the barber.
  } else {
    const base =
      input.policy["home.shareBase"] === "service_and_callout"
        ? input.servicesMinor + input.calloutFeeMinor
        : input.servicesMinor;
    const share = input.policy["home.salonShare"];
    let fromBase: Minor;
    switch (share.kind) {
      case "none":
        fromBase = 0;
        break;
      case "commission":
        fromBase = base - applyBps(base, input.commissionBps);
        break;
      case "percent":
        fromBase = applyBps(base, share.bps);
        break;
      case "fixed":
        fromBase = Math.min(share.amountMinor, base);
        break;
    }
    salonMinor = fromBase;
    if (input.policy["home.tips"] === "split" && base > 0) {
      salonMinor += Math.round((input.tipMinor * fromBase) / base);
    }
  }
  const barberMinor = gross - salonMinor;
  const owedAmount = input.collectedBy === "salon" ? barberMinor : salonMinor;
  const owed =
    owedAmount > 0
      ? {
          direction: input.collectedBy === "salon" ? ("salon_owes_barber" as const) : ("barber_owes_salon" as const),
          amountMinor: owedAmount,
        }
      : null;
  return { salonMinor, barberMinor, owed };
}

/** Fee for a late cancellation or no-show, on the booking total. */
export function feeAmount(fee: { kind: string; bps?: number; amountMinor?: number }, totalMinor: Minor): Minor {
  if (fee.kind === "fixed") return Math.min(fee.amountMinor ?? 0, totalMinor);
  if (fee.kind === "percent") return applyBps(totalMinor, fee.bps ?? 0);
  return 0;
}
