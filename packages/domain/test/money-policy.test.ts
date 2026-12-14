import { describe, expect, it } from "vitest";
import {
  applyBps,
  feeAmount,
  formatMoney,
  nextStatus,
  PolicyError,
  quote,
  QuoteError,
  resolvePolicy,
  resolveRate,
  settle,
  TransitionError,
  validatePolicyValue,
  type Rate,
  type ServiceBase,
} from "../src/index.js";

const services: ServiceBase[] = [
  { id: "cut", name: "Cut", kind: "main", priceMinor: 3800, durationMin: 30, bufferMin: 5 },
  { id: "beard", name: "Beard", kind: "addon", priceMinor: 2400, durationMin: 20, bufferMin: 5, bookableAlone: true },
  { id: "facial", name: "Facial", kind: "addon", priceMinor: 3000, durationMin: 25, bufferMin: 10 },
];
const rates: Rate[] = [
  { staffId: null, serviceId: "cut", place: "home", priceMinor: 5000, durationMin: null },
  { staffId: "idris", serviceId: "cut", place: null, priceMinor: 4500, durationMin: 35 },
  { staffId: "idris", serviceId: "cut", place: "home", priceMinor: 6000, durationMin: null },
];
const offered = new Set(["cut", "beard", "facial"]);

describe("money", () => {
  it("rounds basis points half away from zero", () => {
    expect(applyBps(1005, 5000)).toBe(503);
    expect(applyBps(1000, 2000)).toBe(200);
    expect(() => applyBps(10.5, 100)).toThrow();
    expect(() => applyBps(100, 10_001)).toThrow();
  });
  it("formats", () => {
    expect(formatMoney(3800, "USD")).toBe("$38");
    expect(formatMoney(3850, "USD")).toBe("$38.50");
  });
});

describe("price resolution", () => {
  const cut = services[0]!;
  it("follows barber+place, barber, place, base", () => {
    expect(resolveRate(cut, rates, "idris", "home")).toMatchObject({ priceMinor: 6000, durationMin: 30, source: "staff_place" });
    expect(resolveRate(cut, rates, "idris", "salon")).toMatchObject({ priceMinor: 4500, durationMin: 35, source: "staff" });
    expect(resolveRate(cut, rates, "tomas", "home")).toMatchObject({ priceMinor: 5000, source: "place" });
    expect(resolveRate(cut, rates, "tomas", "salon")).toMatchObject({ priceMinor: 3800, source: "base" });
  });

  it("quotes a salon booking with add-ons and the longest buffer", () => {
    const q = quote({ services, serviceIds: ["cut", "facial"], rates, staffId: "tomas", offeredServiceIds: offered, place: "salon" });
    expect(q).toMatchObject({ servicesMinor: 6800, totalMinor: 6800, durationMin: 55, afterMin: 10, beforeMin: 0 });
  });

  it("quotes a home visit with call-out fee and travel", () => {
    const q = quote({
      services,
      serviceIds: ["cut", "beard"],
      rates,
      staffId: "idris",
      offeredServiceIds: offered,
      place: "home",
      home: { calloutFeeMinor: 1500, minOrderMinor: 4000, travelBufferMin: 30 },
    });
    expect(q).toMatchObject({ servicesMinor: 8400, calloutFeeMinor: 1500, totalMinor: 9900, beforeMin: 30, afterMin: 30 });
  });

  it("rejects bad combinations", () => {
    const go = (ids: string[], extra: Partial<Parameters<typeof quote>[0]> = {}) =>
      quote({ services, serviceIds: ids, rates, staffId: "tomas", offeredServiceIds: offered, place: "salon", ...extra });
    expect(() => go([])).toThrow(QuoteError);
    expect(() => go(["facial"])).toThrow(/needs a main service/);
    expect(go(["beard"]).totalMinor).toBe(2400); // bookable alone
    expect(() => go(["cut"], { offeredServiceIds: new Set(["beard"]) })).toThrow(/not offered/);
    expect(() =>
      go(["beard"], { place: "home", home: { calloutFeeMinor: 0, minOrderMinor: 4000, travelBufferMin: 0 } }),
    ).toThrow(/minimum order/);
  });
});

describe("policy", () => {
  it("resolves barber override only when allowed and only for allowed keys", () => {
    const salon = { "home.salonShare": { kind: "percent", bps: 2000 }, "safety.noShowLimit": 5 };
    const staff = { "home.salonShare": { kind: "percent", bps: 1500 }, "safety.noShowLimit": 1 };
    expect(resolvePolicy(salon, staff)["home.salonShare"]).toEqual({ kind: "percent", bps: 2000 });
    const allowed = resolvePolicy({ ...salon, "home.barberOverride": "allowed" }, staff);
    expect(allowed["home.salonShare"]).toEqual({ kind: "percent", bps: 1500 });
    expect(allowed["safety.noShowLimit"]).toBe(5);
    expect(resolvePolicy({})["safety.homeCancelCutoffHours"]).toBe(6);
  });

  it("validates values against the schema and plan limits", () => {
    expect(validatePolicyValue("safety.noShowLimit", 4)).toBe(4);
    expect(() => validatePolicyValue("safety.noShowLimit", -1)).toThrow(PolicyError);
    expect(() => validatePolicyValue("safety.noShowFee", { kind: "percent", bps: 9000 })).toThrow(/plan limit/);
    expect(() => validatePolicyValue("home.salonShare", { kind: "percent", bps: 9000 })).toThrow(/plan limit/);
    expect(() => validatePolicyValue("nope" as never, 1)).toThrow(/Unknown/);
  });

  it("blocks options that need online payments until they ship", () => {
    const deposit = { kind: "deposit", amount: { kind: "percent", bps: 2000 }, newCustomersOnly: false };
    expect(() => validatePolicyValue("pay.home", deposit)).toThrow(/online payments/);
    expect(validatePolicyValue("pay.home", deposit, undefined, true)).toEqual(deposit);
    expect(() => validatePolicyValue("safety.newCustomersHome", "deposit")).toThrow(/online payments/);
  });
});

describe("settlement", () => {
  const policy = { "home.salonShare": { kind: "percent", bps: 2000 }, "home.shareBase": "service", "home.tips": "barber" } as const;

  it("matches the Policies screen example: $60 home cut, 20%, barber collects", () => {
    const s = settle({ place: "home", servicesMinor: 6000, calloutFeeMinor: 0, tipMinor: 0, commissionBps: 6000, collectedBy: "barber", policy });
    expect(s).toEqual({ salonMinor: 1200, barberMinor: 4800, owed: { direction: "barber_owes_salon", amountMinor: 1200 } });
  });

  it("salon bookings split by commission and tips go to the barber", () => {
    const s = settle({ place: "salon", servicesMinor: 5000, calloutFeeMinor: 0, tipMinor: 800, commissionBps: 6000, collectedBy: "salon", policy });
    expect(s).toEqual({ salonMinor: 2000, barberMinor: 3800, owed: { direction: "salon_owes_barber", amountMinor: 3800 } });
  });

  it("applies share to call-out fee and splits tips when configured", () => {
    const s = settle({
      place: "home",
      servicesMinor: 4500,
      calloutFeeMinor: 1500,
      tipMinor: 1000,
      commissionBps: 6000,
      collectedBy: "salon",
      policy: { ...policy, "home.shareBase": "service_and_callout", "home.tips": "split" },
    });
    expect(s.salonMinor).toBe(1200 + 200);
    expect(s.barberMinor).toBe(7000 - 1400);
    expect(s.salonMinor + s.barberMinor).toBe(7000);
  });

  it("caps a fixed share at the base and handles none and solo", () => {
    const fixed = settle({ place: "home", servicesMinor: 800, calloutFeeMinor: 0, tipMinor: 0, commissionBps: 0, collectedBy: "barber", policy: { ...policy, "home.salonShare": { kind: "fixed", amountMinor: 1000 } } });
    expect(fixed.salonMinor).toBe(800);
    const none = settle({ place: "home", servicesMinor: 800, calloutFeeMinor: 0, tipMinor: 0, commissionBps: 0, collectedBy: "barber", policy: { ...policy, "home.salonShare": { kind: "none" } } });
    expect(none).toEqual({ salonMinor: 0, barberMinor: 800, owed: null });
    const solo = settle({ place: "salon", servicesMinor: 800, calloutFeeMinor: 0, tipMinor: 100, commissionBps: 0, collectedBy: "barber", policy, solo: true });
    expect(solo).toEqual({ salonMinor: 0, barberMinor: 900, owed: null });
  });

  it("works out fees", () => {
    expect(feeAmount({ kind: "percent", bps: 5000 }, 4000)).toBe(2000);
    expect(feeAmount({ kind: "fixed", amountMinor: 9000 }, 4000)).toBe(4000);
    expect(feeAmount({ kind: "none" }, 4000)).toBe(0);
  });
});

describe("status", () => {
  it("allows only valid transitions", () => {
    expect(nextStatus("held", "confirm")).toBe("booked");
    expect(nextStatus("requested", "accept")).toBe("booked");
    expect(nextStatus("checked_in", "start")).toBe("in_chair");
    expect(() => nextStatus("completed", "cancel")).toThrow(TransitionError);
    expect(() => nextStatus("held", "complete")).toThrow(/Cannot complete/);
  });
});
