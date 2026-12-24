import { Pressable, TextInput, View } from "react-native";
import { money } from "../state/time";
import { useTheme } from "../theme/ThemeProvider";
import { Body, Icon, Num, Section } from "../ui/kit";
import { unitOf } from "./common";

/** Notes and coins people have in a drawer, biggest first, in whole units of money. */
const CASH: Record<string, { notes: number[]; coins: number[] }> = {
  USD: { notes: [100, 50, 20, 10, 5, 2, 1], coins: [0.25, 0.1, 0.05, 0.01] },
  CAD: { notes: [100, 50, 20, 10, 5], coins: [2, 1, 0.25, 0.1, 0.05] },
  AUD: { notes: [100, 50, 20, 10, 5], coins: [2, 1, 0.5, 0.2, 0.1, 0.05] },
  NZD: { notes: [100, 50, 20, 10, 5], coins: [2, 1, 0.5, 0.2, 0.1] },
  EUR: { notes: [200, 100, 50, 20, 10, 5], coins: [2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01] },
  GBP: { notes: [50, 20, 10, 5], coins: [2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01] },
  CHF: { notes: [200, 100, 50, 20, 10], coins: [5, 2, 1, 0.5, 0.2, 0.1, 0.05] },
  AED: { notes: [1000, 500, 200, 100, 50, 20, 10, 5], coins: [1, 0.5, 0.25] },
  SAR: { notes: [500, 200, 100, 50, 20, 10, 5], coins: [2, 1, 0.5, 0.25, 0.1, 0.05] },
  QAR: { notes: [500, 200, 100, 50, 10, 5, 1], coins: [0.5, 0.25] },
  KWD: { notes: [20, 10, 5, 1, 0.5, 0.25], coins: [0.1, 0.05, 0.02, 0.01, 0.005] },
  BHD: { notes: [20, 10, 5, 1, 0.5], coins: [0.1, 0.05, 0.025, 0.01, 0.005] },
  OMR: { notes: [50, 20, 10, 5, 1, 0.5, 0.1], coins: [0.05, 0.025, 0.01, 0.005] },
  JOD: { notes: [50, 20, 10, 5, 1], coins: [0.5, 0.25, 0.1, 0.05] },
  EGP: { notes: [200, 100, 50, 20, 10, 5], coins: [1, 0.5, 0.25] },
  TRY: { notes: [200, 100, 50, 20, 10, 5], coins: [5, 1, 0.5, 0.25] },
  INR: { notes: [500, 200, 100, 50, 20, 10], coins: [20, 10, 5, 2, 1] },
  SEK: { notes: [1000, 500, 200, 100, 50, 20], coins: [10, 5, 2, 1] },
  NOK: { notes: [1000, 500, 200, 100, 50], coins: [20, 10, 5, 1] },
  DKK: { notes: [1000, 500, 200, 100, 50], coins: [20, 10, 5, 2, 1, 0.5] },
  PLN: { notes: [500, 200, 100, 50, 20, 10], coins: [5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01] },
};

export type Count = Record<string, number>;
/** A note and a coin can have the same value, so the kind is part of the key. */
export function piles(currency: string): { key: string; minor: number; coin: boolean }[] | null {
  const c = CASH[currency];
  if (!c) return null;
  const u = unitOf(currency);
  return [...c.notes.map((v) => ({ key: `n${v}`, minor: Math.round(v * u), coin: false })), ...c.coins.map((v) => ({ key: `c${v}`, minor: Math.round(v * u), coin: true }))];
}
export const countTotal = (currency: string, count: Count) => (piles(currency) ?? []).reduce((n, p) => n + p.minor * (count[p.key] ?? 0), 0);

/** Notes, then coins. Tap plus and minus, or type how many. */
export function Drawer({ currency, count, onChange }: { currency: string; count: Count; onChange: (c: Count) => void }) {
  const all = piles(currency) ?? [];
  const rows = (coin: boolean) => all.filter((p) => p.coin === coin).map((p) => (
    <Pile key={p.key} name={money(p.minor, currency)} n={count[p.key] ?? 0} sum={money(p.minor * (count[p.key] ?? 0), currency)} id={p.key} onChange={(n) => onChange({ ...count, [p.key]: n })} />
  ));
  return (
    <>
      <Section title="Notes" gap={0}><View>{rows(false)}</View></Section>
      <Section title="Coins" gap={0}><View>{rows(true)}</View></Section>
    </>
  );
}

function Pile({ name, n, sum, id, onChange }: { name: string; n: number; sum: string; id: string; onChange: (n: number) => void }) {
  const t = useTheme();
  const key = (d: 1 | -1) => (
    <Pressable testID={`drawer-${id}-${d > 0 ? "plus" : "minus"}`} accessibilityRole="button" accessibilityLabel={`${name}: one ${d > 0 ? "more" : "less"}`} disabled={d < 0 && n === 0} onPress={() => onChange(Math.min(9999, Math.max(0, n + d)))}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: Math.min(t.radius, 22), backgroundColor: t.raised, alignItems: "center", justifyContent: "center", opacity: d < 0 && n === 0 ? 0.4 : pressed ? 0.7 : 1 })}>
      <Icon name={d > 0 ? "plus" : "minus"} size={18} weight={2.2} />
    </Pressable>
  );
  return (
    <View style={{ minHeight: 58, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderColor: t.line }}>
      <Num size={24} style={{ width: 66 }}>{name}</Num>
      {key(-1)}
      <TextInput testID={`drawer-${id}`} accessibilityLabel={`How many ${name}`} value={n === 0 ? "" : String(n)} placeholder="0" placeholderTextColor={t.muted} selectTextOnFocus keyboardType="number-pad" inputMode="numeric" maxLength={4} selectionColor={t.accent} maxFontSizeMultiplier={1.3}
        onChangeText={(v) => onChange(Number(v.replace(/\D/g, "").slice(0, 4) || 0))}
        style={{ width: 52, height: 48, padding: 0, textAlign: "center", color: t.ink, fontFamily: t.type.num, fontSize: 26, borderBottomWidth: 1, borderColor: t.line }} />
      {key(1)}
      <View style={{ flex: 1, alignItems: "flex-end" }}>{n > 0 ? <Num size={20} tone="muted">{sum}</Num> : <Body size={14} tone="muted"> </Body>}</View>
    </View>
  );
}
