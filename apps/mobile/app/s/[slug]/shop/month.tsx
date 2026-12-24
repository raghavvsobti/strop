import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { Platform, Share, View } from "react-native";
import { type MonthDays, monthCsv, useMonth } from "../../../../src/api/shop";
import { difference, longDay, plural, type Shop, ShopGate, ShopNav, weekdayOf } from "../../../../src/shop/common";
import { todayIn } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { flow, Body, Button, Display, ErrorNote, Load, Num, Screen, Section, SheetRow } from "../../../../src/ui/kit";

export default function Month() {
  const { slug, month } = useLocalSearchParams<{ slug: string; month?: string }>();
  return <ShopGate slug={slug} path="shop/month" need="reports">{(shop) => <MonthPage shop={shop} first={/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? "") ? month! : todayIn(shop.zone).slice(0, 7)} />}</ShopGate>;
}

function MonthPage({ shop, first }: { shop: Shop; first: string }) {
  const [month, setMonth] = useState(first);
  const q = useMonth(shop.slug, month);
  const today = todayIn(shop.zone);
  const start = DateTime.fromISO(`${month}-01`);
  const isNow = month === today.slice(0, 7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const move = (n: number) => { setError(null); setMonth(start.plus({ months: n }).toFormat("yyyy-MM")); };

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const from = `${month}-01`;
      const to = isNow ? today : start.endOf("month").toISODate()!;
      const csv = await monthCsv(shop.slug, from, to);
      if (Platform.OS === "web") {
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `${shop.slug}-${month}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } else await Share.share({ title: `${shop.salon.name}, ${start.toFormat("LLLL yyyy")}`, message: csv });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen nav={<ShopNav shop={shop} current="money" />} onRefresh={() => { void q.refetch(); }} refreshing={q.isRefetching}
      header={<Display size={38} style={{ paddingTop: 12 }}>{start.toFormat(isNow || start.year === DateTime.fromISO(today).year ? "LLLL" : "LLLL yyyy")}</Display>}>
      <Load q={q} rows={7}>{(m) => {
        const open = m.days.filter((d) => d.takenMinor !== 0 || d.visits > 0 || d.closed);
        const total = shop.money(m.totalMinor);
        const rows = [...open].filter((d) => d.date <= today).sort((a, b) => b.date.localeCompare(a.date));
        return (
          <>
            <View style={{ gap: 6 }}>
              <Num testID="month-total" size={total.length > 8 ? 64 : 88} adjustsFontSizeToFit>{total}</Num>
              <Body size={15} tone="muted">{open.length === 0 ? "Nothing taken this month" : `Taken in ${plural(open.length, "open day")}, tips included`}</Body>
            </View>
            <Bars m={m} start={start} today={today} />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button small kind="quiet" testID="month-prev" flex={1} icon="back" label={start.minus({ months: 1 }).toFormat("LLLL")} onPress={() => move(-1)} />
              <Button small kind="quiet" testID="month-next" flex={1} icon="next" label={start.plus({ months: 1 }).toFormat("LLLL")} disabled={isNow} onPress={() => move(1)} />
            </View>
            {rows.length > 0 && (
              <Section title="Days">
                <View>{rows.map((d, i) => {
                  const diff = d.closed ? difference(d.differenceMinor ?? 0, shop.money) : null;
                  const note = !d.closed ? (d.date === today ? "open" : "not closed") : diff;
                  return <SheetRow key={d.date} first={i === 0} minHeight={52} testID={`month-day-${d.date}`} left={String(DateTime.fromISO(d.date).day)} label={`${longDay(d.date)}, ${shop.money(d.takenMinor)}${note ? `, ${note}` : ""}`}
                    title={note ? `${weekdayOf(d.date)}, ${note}` : weekdayOf(d.date)} right={shop.money(d.takenMinor)} onPress={() => router.push(`/s/${shop.slug}/shop/day/${d.date}` as never)} />;
                })}</View>
              </Section>
            )}
            <ErrorNote error={error} />
            <Button testID="month-export" kind="line" label="Send to my accountant" busy={busy} disabled={open.length === 0} onPress={() => { void send(); }} />
          </>
        );
      }}</Load>
    </Screen>
  );
}

/** One stroke a day, as tall as what came in. */
function Bars({ m, start, today }: { m: MonthDays; start: DateTime; today: string }) {
  const t = useTheme();
  const max = Math.max(1, ...m.days.map((d) => d.takenMinor));
  const n = start.daysInMonth ?? 30;
  return (
    <View accessible accessibilityLabel={`Takings by day in ${start.toFormat("LLLL")}`} {...flow("ltr")} style={{ gap: 6, direction: "ltr" }}>
      <View style={{ height: 104, flexDirection: "row", alignItems: "flex-end" }}>
        {Array.from({ length: n }, (_, i) => {
          const date = start.plus({ days: i }).toISODate()!;
          const v = Math.max(0, m.days.find((d) => d.date === date)?.takenMinor ?? 0);
          return <View key={date} style={{ flex: 1 }}><View style={{ width: 5, height: v > 0 ? Math.max(8, (v / max) * 104) : 6, backgroundColor: v === 0 ? t.line : date === today ? t.accent : t.ink }} /></View>;
        })}
      </View>
      <View style={{ flexDirection: "row" }}>{Array.from({ length: n }, (_, i) => <View key={i} style={{ flex: 1 }}>{i % 7 === 0 && i < n - 1 && <Num size={14} tone="muted" style={{ width: 24, maxWidth: 24 }}>{String(i + 1)}</Num>}</View>)}</View>
    </View>
  );
}
