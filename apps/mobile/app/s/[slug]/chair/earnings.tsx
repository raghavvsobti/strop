import type { MyChair } from "@strop/domain";
import { router } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { View } from "react-native";
import { useEarnings, useLedger, useSalon } from "../../../../src/api/hooks";
import { plural } from "../../../../src/chair/logic";
import { ChairNav, useSlug, WithChair } from "../../../../src/chair/parts";
import { money, todayIn } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { Body, Display, Load, MoneyLine, Num, RowArrow, Screen, Segmented, SheetRow, TotalLine } from "../../../../src/ui/kit";

export default function Earnings() {
  return <WithChair tab="earnings">{(chair) => <Mine chair={chair} />}</WithChair>;
}
type Span = "today" | "week" | "month";

function Mine({ chair }: { chair: MyChair }) {
  const slug = useSlug();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const solo = salon.kind === "solo";
  const [span, setSpan] = useState<Span>("week");
  const [back, setBack] = useState(0);
  const now = DateTime.fromISO(todayIn(zone), { zone });
  const unit = span === "today" ? "day" : span;
  const start = now.startOf(unit).minus({ [`${unit}s`]: back });
  const last = start.endOf(unit);
  const q = useEarnings(slug, chair.staffId, start.toISODate()!, last.toISODate()!);
  const ledger = useLedger(slug);
  const balance = ledger.data?.balances.find((b) => b.staffId === chair.staffId)?.balanceMinor;
  const title = back === 0 ? { today: now.toFormat("cccc d LLLL"), week: "This week", month: now.toFormat("LLLL") }[span]
    : span === "today" ? start.toFormat("cccc d LLLL") : span === "week" ? `${start.toFormat("d LLL")} to ${last.toFormat("d LLL")}` : start.toFormat("LLLL yyyy");
  return (
    <Screen nav={<ChairNav slug={slug} current="earnings" />} onRefresh={() => { void q.refetch(); void ledger.refetch(); }} refreshing={q.isRefetching}>
      <Display>Your earnings</Display>
      <Segmented label="Time" value={span} onChange={(v) => { setSpan(v); setBack(0); }} items={[{ key: "today", label: "Day" }, { key: "week", label: "Week" }, { key: "month", label: "Month" }]} />
      <Load q={q} rows={7}>{(e) => {
        const top = Math.max(1, ...e.byDay.map((d) => d.earnedMinor));
        const rows = span === "month" ? e.byDay.filter((d) => d.visits > 0) : e.byDay.filter((d) => d.visits > 0 || chair.hours.some((h) => h.weekday === DateTime.fromISO(d.date).weekday));
        return (
          <>
            <View style={{ gap: 4 }}>
              <Num size={92} testID="earnings-total" adjustsFontSizeToFit>{money(e.earnedMinor, salon.currency)}</Num>
              <Body tone="muted">{title}, {plural(e.visits, "visit")}, tips included</Body>
            </View>
            {span !== "today" && (rows.length ? <View style={{ gap: 6 }}>{rows.map((d) => <DayBar key={d.date} date={d.date} value={d.earnedMinor} top={top} today={todayIn(zone)} text={money(d.earnedMinor, salon.currency)} month={span === "month"} />)}</View> : <Body tone="muted">Nothing taken in this time.</Body>)}
            <View style={{ gap: 4 }}>
              <MoneyLine label={solo ? "Visits" : "Your share of the visits"} value={money(e.earnedMinor - e.tipsMinor, salon.currency)} />
              <MoneyLine label="Tips" value={money(e.tipsMinor, salon.currency)} />
            </View>
          </>
        );
      }}</Load>
      {!solo && balance !== undefined && (
        <View style={{ gap: 8 }}>
          <TotalLine testID="earnings-balance" label={balance < 0 ? "You owe the shop" : "The shop owes you"} value={money(Math.abs(balance), salon.currency)} />
          <Body size={14} tone="muted">{balance === 0 ? "Everything is paid out." : "All unpaid visits together, not only this time."}</Body>
        </View>
      )}
      <View>
        <SheetRow first testID="earnings-earlier" left="-1" title={span === "today" ? "The day before" : span === "week" ? "The week before" : "The month before"} right={<RowArrow />} onPress={() => setBack(back + 1)} />
        {back > 0 && <SheetRow testID="earnings-now" left="Now" title="Back to now" right={<RowArrow />} onPress={() => setBack(0)} />}
        <SheetRow testID="earnings-growth" left="12" title="How you are doing" sub="The last 12 weeks" right={<RowArrow />} onPress={() => router.push(`/s/${slug}/chair/growth` as never)} />
      </View>
    </Screen>
  );
}

/** A day as strokes. The fullest day fills the row. */
function DayBar({ date, value, top, today, text, month }: { date: string; value: number; top: number; today: string; text: string; month: boolean }) {
  const t = useTheme();
  const n = 26;
  const on = Math.round((value / top) * n);
  const d = DateTime.fromISO(date);
  return (
    <View accessible accessibilityLabel={`${d.toFormat("cccc d LLLL")}, ${date > today ? "to come" : text}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 34 }}>
      <Body size={15} weight="semi" style={{ width: month ? 58 : 38 }}>{d.toFormat(month ? "ccc d" : "ccc")}</Body>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-end", height: 24, gap: 3 }}>
        {Array.from({ length: n }, (_, i) => <View key={i} style={{ flex: 1, height: i < on ? 24 : 5, backgroundColor: i < on ? (date === today ? t.accent : t.ink) : t.line }} />)}
      </View>
      <Num size={19} tone={date > today || !value ? "muted" : "ink"} style={{ minWidth: 72, textAlign: "right" }}>{date > today ? "To come" : text}</Num>
    </View>
  );
}
