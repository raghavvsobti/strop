import { createContext, type ComponentProps, type ReactNode, useContext, useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Line } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";
import { Body, Button, Field, Icon, Num, Radio } from "../ui/kit";
import { useConsole } from "./frame";

// ------------------------------------------------------------------ money and numbers in fields

const minorDigits = (currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
/** "45.50" to 4550. Null when it is not an amount. */
export function toMinor(text: string, currency: string): number | null {
  const s = text.replace(/[\s,$]/g, "");
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return null;
  return Math.round(Number(s) * 10 ** minorDigits(currency));
}
export function fromMinor(minor: number, currency: string): string {
  const d = minorDigits(currency), v = minor / 10 ** d;
  return Number.isInteger(v) ? String(v) : v.toFixed(d);
}
/** Whole number, or null. */
export const toInt = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const percent = (v: number | null | undefined) => (v == null ? "None yet" : `${Math.round(v * 100)}%`);
export const cleanPhone = (s: string) => s.replace(/[\s().-]/g, "");
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const LONG_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** "9:30" to "09:30". */
export const padTime = (v: string) => (/^\d:/.test(v.trim()) ? `0${v.trim()}` : v.trim());
/** "17:00" to "5:00 pm". */
export function sayTime(v: string) {
  const [h = 0, m = 0] = v.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h % 24 < 12 ? "am" : "pm"}`;
}

// ------------------------------------------------------------------ forms: Enter in any field sends the form

const FormCtx = createContext<(() => void) | undefined>(undefined);
export function Form({ onSubmit, disabled, children, gap = 18 }: { onSubmit: () => void; disabled?: boolean; children: ReactNode; gap?: number }) {
  return <FormCtx.Provider value={disabled ? undefined : onSubmit}><View style={{ gap }}>{children}</View></FormCtx.Provider>;
}
export function Input(p: ComponentProps<typeof Field>) {
  const submit = useContext(FormCtx);
  return <Field onSubmitEditing={p.multiline ? undefined : submit} submitBehavior={p.multiline ? "newline" : "submit"} {...p} />;
}
/** Fields or blocks side by side, wrapping when there is no room. */
export function Row({ children, basis = 160, gap = 20, max }: { children: ReactNode[]; basis?: number; gap?: number; max?: number }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap }}>{children.map((c, i) => c ? <View key={i} style={{ flexGrow: 1, flexShrink: 1, flexBasis: basis, minWidth: 0, maxWidth: max }}>{c}</View> : null)}</View>;
}
/** Two columns on a wide screen, one on a phone. */
export function Split({ main, side, sideWidth = 436 }: { main: ReactNode; side: ReactNode; sideWidth?: number }) {
  const { width } = useConsole();
  const two = width >= 1160;
  return (
    <View style={{ flexDirection: two ? "row" : "column", gap: two ? 40 : 28, alignItems: two ? "flex-start" : "stretch" }}>
      <View style={{ flex: two ? 1 : undefined, minWidth: 0, gap: 24 }}>{main}</View>
      <View style={{ width: two ? sideWidth : "100%", gap: 20 }}>{side}</View>
    </View>
  );
}

export function Check({ label, sub, on, onChange, disabled, testID, bare }: { label: string; sub?: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; testID?: string; bare?: boolean }) {
  return (
    <Pressable testID={testID} accessibilityRole="checkbox" accessibilityLabel={label} aria-checked={on} aria-disabled={!!disabled} disabled={disabled} onPress={() => onChange(!on)} style={{ minHeight: 44, minWidth: 44, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 14, opacity: disabled ? 0.5 : 1 }}>
      <Radio square on={on} />
      {!bare && <View style={{ flex: 1 }}><Body weight={sub ? "semi" : "regular"}>{label}</Body>{sub && <Body size={14} tone="muted">{sub}</Body>}</View>}
    </Pressable>
  );
}

/** Several small on/off choices, for days and people. */
export function Picks<T extends string | number>({ items, value, onChange, label, testID }: { items: { key: T; label: string }[]; value: T[]; onChange: (v: T[]) => void; label: string; testID?: string }) {
  const t = useTheme();
  return (
    <View role="group" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {items.map((i) => {
        const on = value.includes(i.key);
        return (
          <Pressable key={i.key} testID={testID ? `${testID}-${i.key}` : undefined} accessibilityRole="checkbox" accessibilityLabel={i.label} aria-checked={on} onPress={() => onChange(on ? value.filter((x) => x !== i.key) : [...value, i.key])}
            style={{ minHeight: 44, minWidth: 48, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderRadius: Math.min(t.radius, 22), backgroundColor: on ? t.ink : t.raised }}>
            <Body size={15} weight={on ? "semi" : "regular"} tone={on ? "ground" : "ink"}>{i.label}</Body>
          </Pressable>
        );
      })}
    </View>
  );
}

export function StepButton({ to, label, onPress, disabled, testID }: { to: "back" | "next"; label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} aria-disabled={!!disabled} disabled={disabled} onPress={onPress} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: Math.min(t.radius, 22), backgroundColor: t.raised, opacity: disabled ? 0.4 : 1 }}>
      <Icon name={to} size={18} />
    </Pressable>
  );
}

/** Removing something asks once more, in place. */
export function Confirm({ label, ask, onYes, busy, testID }: { label: string; ask: string; onYes: () => void; busy?: boolean; testID?: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <View style={{ alignSelf: "flex-start" }}><Button small kind="stop" label={label} testID={testID} onPress={() => setOpen(true)} /></View>;
  return (
    <View style={{ gap: 10 }}>
      <Body>{ask}</Body>
      <View style={{ flexDirection: "row", gap: 10 }}><Button small kind="stop" label={label} busy={busy} testID={testID ? `${testID}-yes` : undefined} onPress={onYes} /><Button small kind="quiet" label="Keep it" onPress={() => setOpen(false)} /></View>
    </View>
  );
}

// ------------------------------------------------------------------ table

export interface Column<T> { key: string; label: string; cell: (row: T) => ReactNode; flex?: number; end?: boolean }
const Cell = ({ v }: { v: ReactNode }) => (typeof v === "string" || typeof v === "number" ? <Num>{v}</Num> : v);
/** Rows of the day sheet with headed columns. On a phone each row becomes one block with its labels beside the figures. */
export function Table<T>({ cols, rows, rowKey, foot, label, minWidth = 900 }: { cols: Column<T>[]; rows: T[]; rowKey: (r: T) => string; foot?: ReactNode[]; label: string; minWidth?: number }) {
  const t = useTheme();
  const { width } = useConsole();
  if (width < minWidth) {
    const block = (key: string, cells: ReactNode[]) => (
      <View key={key} style={{ paddingVertical: 12, borderBottomWidth: 1, borderColor: t.line, gap: 4 }}>
        {cells.map((v, i) => v == null || v === "" ? null : i === 0 ? <View key={i} style={{ minHeight: 32, justifyContent: "center" }}><Cell v={v} /></View> : (
          <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 16, minHeight: 30 }}><Body size={15} tone="muted">{cols[i]!.label}</Body><Cell v={v} /></View>
        ))}
      </View>
    );
    return <View accessibilityLabel={label} style={{ borderTopWidth: 1, borderColor: t.ink }}>{rows.map((r) => block(rowKey(r), cols.map((c) => c.cell(r))))}{foot && block("foot", foot)}</View>;
  }
  const line = (key: string, cells: ReactNode[], head?: boolean) => (
    <View key={key} role="row" style={{ flexDirection: "row", alignItems: "center", minHeight: head ? 36 : 72, borderBottomWidth: 1, borderColor: head ? t.ink : t.line, gap: 12, paddingEnd: 16 }}>
      {cells.map((v, i) => <View key={i} role={head ? "columnheader" : "cell"} style={{ flex: cols[i]!.flex ?? 1, minWidth: 0, alignItems: cols[i]!.end ? "flex-end" : "flex-start" }}>{head ? <Body size={14} weight="semi" tone="muted">{v}</Body> : <Cell v={v} />}</View>)}
    </View>
  );
  return <View role="table" accessibilityLabel={label}>{line("head", cols.map((c) => c.label), true)}{rows.map((r) => line(rowKey(r), cols.map((c) => c.cell(r))))}{foot && line("foot", foot)}</View>;
}

// ------------------------------------------------------------------ charts

/**
 * One bar per day or month. The best one is written out, the others on hover, focus or press.
 * Empty slots are low stubs, so a closed day is not read as a small day.
 */
export function Bars({ items, height = 230, say, label }: { items: { key: string; tick: string; value: number | null; now?: boolean; name: string }[]; height?: number; say: (v: number) => string; label: string }) {
  const t = useTheme();
  const { wide } = useConsole();
  const max = Math.max(1, ...items.map((i) => i.value ?? 0));
  const best = items.reduce((b, i, n) => ((i.value ?? 0) > (items[b]?.value ?? 0) ? n : b), 0);
  const [picked, setPicked] = useState<string | null>(null);
  const shown = items.find((i) => i.key === picked && (i.value ?? 0) > 0) ?? ((items[best]?.value ?? 0) > 0 ? items[best] : undefined);
  const every = !wide && items.length > 16 ? 5 : 1;
  return (
    <View role="group" accessibilityLabel={label}>
      <Body size={15} tone="muted">{shown ? `${shown.name}: ${say(shown.value!)}` : "No money in this time."}</Body>
      <View style={{ height, flexDirection: "row", alignItems: "flex-end", marginTop: 8 }}>
        {items.map((i) => {
          const has = (i.value ?? 0) > 0;
          return (
            <Pressable key={i.key} disabled={!has} accessibilityRole="button" accessibilityLabel={`${i.name}: ${has ? say(i.value!) : "nothing"}`} onPress={() => setPicked(i.key)} onFocus={() => setPicked(i.key)} onHoverIn={() => setPicked(i.key)} style={{ flex: 1, height, alignItems: "center", justifyContent: "flex-end" }}>
              <View style={{ width: "44%", maxWidth: 28, minWidth: 4, height: has ? Math.max(4, (i.value! / max) * (height - 4)) : 8, backgroundColor: !has ? t.line : i.now ? t.accent : picked && i.key !== shown?.key ? t.muted : t.ink }} />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: "row", paddingTop: 8 }}>{items.map((i, n) => <View key={i.key} style={{ flex: 1, alignItems: "center" }}>{n % every === 0 && <Num size={16} tone="muted" style={{ overflow: "visible" }}>{i.tick}</Num>}</View>)}</View>
      <View style={{ marginTop: 8, height: 4, borderTopWidth: 1.5, borderBottomWidth: 1, borderColor: t.ink }} />
    </View>
  );
}

/** A measure week by week, with first, last and the salon's middle written out. */
export function WeekBars({ title, values, middle, from, to, say }: { title: string; values: (number | null)[]; middle: number | null; from: number; to: number; say: (v: number) => string }) {
  const t = useTheme();
  const H = 120;
  const known = values.filter((v): v is number => v !== null);
  const y = (v: number) => Math.max(0.03, Math.min(1, (v - from) / (to - from))) * H;
  const first = known[0], last = known[known.length - 1];
  const lastAt = values.reduce<number>((b, v, i) => (v !== null ? i : b), -1);
  return (
    <View style={{ gap: 8 }} accessible accessibilityLabel={last === undefined ? `${title}: nothing yet` : `${title}: now ${say(last)}, from ${say(first!)}${middle !== null ? `, the salon's middle is ${say(middle)}` : ""}`}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}><Body size={18} weight="semi" style={{ flexShrink: 1 }}>{title}</Body>{last !== undefined && <Num size={44}>{say(last)}</Num>}</View>
      {last === undefined ? <Body tone="muted">Nothing to show yet.</Body> : (
        <>
          <View style={{ height: H, flexDirection: "row", alignItems: "flex-end" }}>
            {values.map((v, i) => <View key={i} style={{ flex: 1 }}><View style={{ width: "44%", minWidth: 6, height: v === null ? 4 : y(v), backgroundColor: v === null ? t.line : i === lastAt ? t.accent : t.ink }} /></View>)}
            {middle !== null && <View style={{ position: "absolute", bottom: Math.min(H - 2, y(middle)), start: 0, end: 0, height: 2 }}><Svg width="100%" height={2}><Line x1="0" y1="1" x2="100%" y2="1" stroke={t.alert} strokeWidth={2} strokeDasharray="6 4" /></Svg></View>}
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Body size={14} tone="muted">{plural(values.length, "week")} ago</Body><Body size={14} tone="muted">This week</Body></View>
          <Body size={15} tone="muted">From {say(first!)}.{middle !== null ? ` The dashed line is the salon's middle, ${say(middle)}.` : ""}</Body>
        </>
      )}
    </View>
  );
}

/** Under this share booked, an hour counts as quiet. */
export const QUIET = 0.3;
/** How full each hour of the week is, in five strokes. Quiet hours take the accent. */
export function HeatStrokes({ hours, days }: { hours: number[]; days: { weekday: number; fill: (number | null)[] }[] }) {
  const t = useTheme();
  const { wide } = useConsole();
  const H = wide ? 36 : 26, day = wide ? 56 : 34, gap = wide ? 8 : 3;
  return (
    <View role="group" accessibilityLabel="How full each hour is" style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", gap }}><View style={{ width: day }} />{hours.map((h) => <View key={h} style={{ flex: 1 }}><Num size={wide ? 18 : 14} tone="muted">{((h + 11) % 12) + 1}</Num></View>)}</View>
      {days.filter((d) => d.fill.some((f) => f !== null)).map((d) => (
        <View key={d.weekday} style={{ flexDirection: "row", gap, alignItems: "center" }}>
          <Body size={wide ? 16 : 14} weight="semi" style={{ width: day }}>{WEEKDAYS[d.weekday - 1]}</Body>
          {d.fill.map((f, i) => (
            <View key={i} accessible accessibilityLabel={`${LONG_DAYS[d.weekday - 1]} ${sayTime(`${hours[i]}:00`)}: ${f === null ? "closed" : `${Math.round(f * 100)}% booked`}`} style={{ flex: 1, height: H, flexDirection: "row", alignItems: "flex-end", gap: wide ? 3 : 1 }}>
              {f !== null && [0, 1, 2, 3, 4].map((n) => {
                const quiet = f < QUIET, on = n < Math.round(f * 5);
                return <View key={n} style={{ flex: 1, height: on ? H : wide ? 8 : 5, backgroundColor: on ? (quiet ? t.accent : t.ink) : f < 0.1 && n === 0 ? t.accent : t.line }} />;
              })}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** Stock as strokes: what is on the shelf, and the empty places up to the reorder line. */
export function Shelf({ stock, reorderAt }: { stock: number; reorderAt: number }) {
  const t = useTheme();
  const low = stock < reorderAt;
  const n = Math.min(24, Math.max(stock, reorderAt));
  return <View accessible accessibilityLabel={`${stock} left`} style={{ height: 26, flexDirection: "row", alignItems: "flex-end", gap: 4 }}>{Array.from({ length: n }, (_, i) => <View key={i} style={{ width: 6, height: i < stock ? 26 : 8, backgroundColor: i < stock ? (low ? t.alert : t.ink) : t.line }} />)}</View>;
}
