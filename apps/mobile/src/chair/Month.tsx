import { DateTime } from "luxon";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { Body, Icon, Num } from "../ui/kit";

/** Pick a first and last day. The first tap starts, the second ends. */
export function RangePicker({ min, from, to, onChange }: { min: string; from: string | null; to: string | null; onChange: (from: string, to: string | null) => void }) {
  const t = useTheme();
  const [month, setMonth] = useState(() => DateTime.fromISO(from ?? min).startOf("month"));
  const lead = month.weekday - 1;
  const cells = [...Array.from({ length: lead }, () => null), ...Array.from({ length: month.daysInMonth! }, (_, i) => month.plus({ days: i }).toISODate()!)];
  const pick = (d: string) => (!from || to || d < from ? onChange(d, null) : onChange(from, d));
  const arrow = (d: number, icon: "back" | "next", off: boolean) => (
    <Pressable testID={`month-${icon}`} accessibilityRole="button" accessibilityLabel={d < 0 ? "Month before" : "Month after"} disabled={off} onPress={() => setMonth(month.plus({ months: d }))} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", opacity: off ? 0.3 : 1 }}><Icon name={icon} size={18} /></Pressable>
  );
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>{arrow(-1, "back", month.toISODate()! <= min)}<Body weight="semi">{month.toFormat("LLLL yyyy")}</Body>{arrow(1, "next", false)}</View>
      <View style={{ flexDirection: "row" }}>{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <View key={i} style={{ width: `${100 / 7}%`, alignItems: "center" }}><Body size={14} tone="muted">{d}</Body></View>)}</View>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {cells.map((d, i) => {
          if (!d) return <View key={`x${i}`} style={{ width: `${100 / 7}%`, height: 44 }} />;
          const on = !!from && d >= from && d <= (to ?? from);
          const off = d < min;
          return (
            <Pressable key={d} testID={`day-${d}`} accessibilityRole="button" aria-selected={on} aria-disabled={off} accessibilityLabel={DateTime.fromISO(d).toFormat("cccc d LLLL")} disabled={off} onPress={() => pick(d)}
              style={{ width: `${100 / 7}%`, height: 44, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.accent : "transparent" }}>
              <Num tone={on ? "onAccent" : off ? "muted" : "ink"} style={off ? { opacity: 0.5 } : undefined}>{Number(d.slice(8))}</Num>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
