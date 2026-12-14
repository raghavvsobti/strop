/** Money is always an integer count of minor units (cents) plus an ISO 4217 code. */
export type Minor = number;

export function assertMinor(value: number, label = "amount"): asserts value is Minor {
  if (!Number.isSafeInteger(value)) throw new Error(`${label} must be a whole number of minor units`);
}

/** Basis points: 10 000 = 100 percent. Rounds half away from zero. */
export function applyBps(amount: Minor, bps: number): Minor {
  assertMinor(amount);
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new Error("bps must be 0..10000");
  const raw = (amount * bps) / 10_000;
  return Math.sign(raw) * Math.round(Math.abs(raw));
}

export function sum(values: readonly Minor[]): Minor {
  return values.reduce((a, b) => a + b, 0);
}

export function formatMoney(amount: Minor, currency: string, locale = "en-US"): string {
  const digits = new Intl.NumberFormat(locale, { style: "currency", currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;
  const value = amount / 10 ** digits;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(value) ? 0 : digits,
  }).format(value);
}
