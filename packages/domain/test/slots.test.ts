import { DateTime } from "luxon";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  daySlots,
  freeIntervals,
  intersect,
  localInstant,
  mergeAnyStaff,
  normalize,
  pickStaff,
  subtract,
  type DayAvailabilityInput,
  type WeeklyHours,
} from "../src/index.js";

const ZONE = "America/New_York";
const weekdays = (opens: string, closes: string, days = [1, 2, 3, 4, 5, 6]): WeeklyHours[] =>
  days.map((weekday) => ({ weekday, opens, closes }));
const at = (date: string, time: string, zone = ZONE) => localInstant(date, time, zone);
const fmt = (ms: number, zone = ZONE) => DateTime.fromMillis(ms, { zone }).toFormat("HH:mm");

// Thursday 17 Dec 2026, booked from Monday morning.
const base = (over: Partial<DayAvailabilityInput> = {}): DayAvailabilityInput => ({
  date: "2026-12-17",
  timezone: ZONE,
  openingHours: weekdays("10:00", "19:00"),
  shifts: weekdays("10:00", "18:00"),
  durationMin: 30,
  now: at("2026-12-14", "09:00"),
  ...over,
});

describe("interval helpers", () => {
  it("merges touching intervals", () => {
    expect(normalize([{ start: 5, end: 10 }, { start: 0, end: 5 }])).toEqual([{ start: 0, end: 10 }]);
  });
  it("subtracts a hole from the middle", () => {
    expect(subtract([{ start: 0, end: 10 }], [{ start: 3, end: 5 }])).toEqual([
      { start: 0, end: 3 },
      { start: 5, end: 10 },
    ]);
  });
  it("intersect and subtract agree with a point model", () => {
    const arb = fc.array(
      fc.tuple(fc.integer({ min: 0, max: 60 }), fc.integer({ min: 1, max: 20 })).map(([s, l]) => ({ start: s, end: s + l })),
      { maxLength: 6 },
    );
    fc.assert(
      fc.property(arb, arb, (a, b) => {
        const inside = (list: { start: number; end: number }[], p: number) => list.some((i) => p >= i.start && p < i.end);
        const inter = intersect(a, b);
        const diff = subtract(a, b);
        for (let p = 0; p < 85; p++) {
          expect(inside(inter, p)).toBe(inside(a, p) && inside(b, p));
          expect(inside(diff, p)).toBe(inside(a, p) && !inside(b, p));
        }
      }),
    );
  });
});

describe("daySlots", () => {
  it("offers every 15 minutes inside the shift and salon hours", () => {
    const slots = daySlots(base());
    expect(fmt(slots[0]!.start)).toBe("10:00");
    expect(fmt(slots.at(-1)!.start)).toBe("17:30"); // shift ends 18:00, 30 min service
    expect(slots).toHaveLength(31);
  });

  it("never offers a time when the salon is closed that weekday", () => {
    expect(daySlots(base({ date: "2026-12-20" }))).toEqual([]); // Sunday
  });

  it("uses the shorter of salon hours and shift", () => {
    const slots = daySlots(base({ shifts: weekdays("08:00", "21:00") }));
    expect(fmt(slots[0]!.start)).toBe("10:00");
    expect(fmt(slots.at(-1)!.start)).toBe("18:30");
  });

  it("skips existing bookings, time off and closures", () => {
    const slots = daySlots(
      base({
        busy: [{ start: at("2026-12-17", "11:00"), end: at("2026-12-17", "12:00") }],
        timeOff: [{ start: at("2026-12-17", "13:00"), end: at("2026-12-17", "14:00") }],
        closures: [{ start: at("2026-12-17", "16:00"), end: at("2026-12-17", "19:00") }],
      }),
    ).map((s) => fmt(s.start));
    expect(slots).toContain("10:30");
    expect(slots).not.toContain("10:45"); // would run into 11:00 booking
    expect(slots).not.toContain("11:30");
    expect(slots).toContain("12:00");
    expect(slots).not.toContain("13:00");
    expect(slots).toContain("14:00");
    expect(slots.at(-1)).toBe("15:30");
  });

  it("keeps the cleanup buffer clear after the service", () => {
    const slots = daySlots(
      base({ afterMin: 10, busy: [{ start: at("2026-12-17", "11:00"), end: at("2026-12-17", "12:00") }] }),
    ).map((s) => fmt(s.start));
    expect(slots).not.toContain("10:30"); // 10:30 to 11:00 plus 10 min buffer hits 11:00
    expect(slots).toContain("10:15");
  });

  it("blocks travel before and after a home visit", () => {
    const [first] = daySlots(base({ beforeMin: 30, afterMin: 30, durationMin: 45 }));
    expect(fmt(first!.start)).toBe("10:30");
    expect(first!.blocked.start).toBe(at("2026-12-17", "10:00"));
    expect(first!.blocked.end).toBe(at("2026-12-17", "11:45"));
  });

  it("applies a shift override and a day off", () => {
    const late = daySlots(base({ shiftOverrides: [{ date: "2026-12-17", starts: "15:00", ends: "19:00" }] }));
    expect(fmt(late[0]!.start)).toBe("15:00");
    expect(daySlots(base({ shiftOverrides: [{ date: "2026-12-17", starts: null, ends: null }] }))).toEqual([]);
  });

  it("respects lead time and booking window", () => {
    const now = at("2026-12-17", "12:05");
    const slots = daySlots(base({ now }));
    expect(fmt(slots[0]!.start)).toBe("12:45"); // 30 min lead time, next 15 min mark
    expect(daySlots(base({ now: at("2026-09-01", "09:00") }))).toEqual([]); // beyond 60 days
  });

  it("handles the spring-forward gap", () => {
    // 8 Mar 2026: clocks jump from 02:00 to 03:00 in New York. A 24h shop.
    const slots = daySlots({
      date: "2026-03-08",
      timezone: ZONE,
      openingHours: [{ weekday: 7, opens: "00:00", closes: "24:00" }],
      shifts: [{ weekday: 7, opens: "00:00", closes: "24:00" }],
      durationMin: 60,
      rules: { stepMin: 60, leadTimeMin: 0, windowDays: 60 },
      now: at("2026-03-07", "00:00"),
    });
    const hours = slots.map((s) => fmt(s.start));
    expect(hours).not.toContain("02:00");
    expect(hours).toContain("03:00");
    // A 23-hour day has 23 one-hour starts that fit.
    expect(slots).toHaveLength(23);
    for (const s of slots) expect(s.end - s.start).toBe(3_600_000);
  });

  it("handles the fall-back day without duplicate times", () => {
    const slots = daySlots({
      date: "2026-11-01",
      timezone: ZONE,
      openingHours: [{ weekday: 7, opens: "00:00", closes: "24:00" }],
      shifts: [{ weekday: 7, opens: "00:00", closes: "24:00" }],
      durationMin: 60,
      rules: { stepMin: 60, leadTimeMin: 0, windowDays: 60 },
      now: at("2026-10-31", "00:00"),
    });
    const starts = slots.map((s) => s.start);
    expect(new Set(starts).size).toBe(starts.length);
    expect(slots.length).toBeGreaterThanOrEqual(24);
  });

  it("works in a zone without daylight saving", () => {
    const slots = daySlots(base({ timezone: "Asia/Dubai", now: localInstant("2026-12-14", "09:00", "Asia/Dubai") }));
    expect(fmt(slots[0]!.start, "Asia/Dubai")).toBe("10:00");
  });

  it("never returns a slot overlapping busy time (property)", () => {
    const busyArb = fc.array(
      fc.tuple(fc.integer({ min: 0, max: 36 }), fc.integer({ min: 1, max: 8 })).map(([q, len]) => ({
        start: at("2026-12-17", "10:00") + q * 900_000,
        end: at("2026-12-17", "10:00") + (q + len) * 900_000,
      })),
      { maxLength: 5 },
    );
    fc.assert(
      fc.property(busyArb, fc.integer({ min: 1, max: 12 }), fc.integer({ min: 0, max: 3 }), (busy, q, buf) => {
        const slots = daySlots(base({ busy, durationMin: q * 15, afterMin: buf * 5 }));
        for (const s of slots) {
          for (const b of busy) expect(s.blocked.start < b.end && b.start < s.blocked.end).toBe(false);
          expect(s.blocked.end).toBeLessThanOrEqual(at("2026-12-17", "18:00"));
        }
      }),
    );
  });

  it("rejects bad input", () => {
    expect(() => daySlots(base({ durationMin: 0 }))).toThrow();
    expect(() => daySlots(base({ rules: { stepMin: 7, leadTimeMin: 0, windowDays: 1 } }))).toThrow();
    expect(() => localInstant("2026-12-17", "25:00", ZONE)).toThrow();
  });

  it("freeIntervals returns nothing for a closed day", () => {
    expect(freeIntervals(base({ date: "2026-12-20" }))).toEqual([]);
  });
});

describe("any barber", () => {
  it("merges free barbers per start time and picks the least booked", () => {
    const a = daySlots(base({ busy: [{ start: at("2026-12-17", "10:00"), end: at("2026-12-17", "11:00") }] }));
    const b = daySlots(base());
    const merged = mergeAnyStaff(new Map([["idris", a], ["tomas", b]]));
    expect(merged[0]!.staffIds).toEqual(["tomas"]);
    const eleven = merged.find((s) => fmt(s.start) === "11:00")!;
    expect(eleven.staffIds.sort()).toEqual(["idris", "tomas"]);
    expect(pickStaff(["idris", "tomas"], new Map([["idris", 60], ["tomas", 120]]))).toBe("idris");
    expect(pickStaff(["idris", "tomas"], new Map())).toBe("idris");
    expect(() => pickStaff([], new Map())).toThrow();
  });
});
