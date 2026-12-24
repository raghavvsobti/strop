import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { View } from "react-native";
import { CAN_DOWNLOAD, downloadExport, useMonths } from "../../../../src/api/console";
import { useIncome } from "../../../../src/api/hooks";
import { Page, useConsole } from "../../../../src/console/frame";
import { Bars, Form, Input, plural, Row, StepButton } from "../../../../src/console/parts";
import { money, todayIn } from "../../../../src/state/time";
import { Body, Button, ErrorNote, LinkText, Load, MoneyLine, Num, Section, Segmented, SheetRow, Skeleton, TotalLine } from "../../../../src/ui/kit";

type Period = "week" | "month" | "year" | "dates";
const METHOD: Record<string, string> = { cash: "Cash", card: "Card", transfer: "Transfer", other: "Other", gift_card: "Gift card", pack: "Pack", split: "More than one way" };
const iso = (d: DateTime) => d.toISODate()!;
const good = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && DateTime.fromISO(v).isValid;

export default function IncomePage() {
  const { slug, zone, currency, wide } = useConsole();
  const m = (v: number) => money(v, currency);
  const today = DateTime.fromISO(todayIn(zone));
  const [period, setPeriod] = useState<Period>("month");
  const [anchor, setAnchor] = useState(iso(today));
  const [range, setRange] = useState({ from: iso(today.minus({ days: 13 })), to: iso(today) });
  const [text, setText] = useState(range);
  const a = DateTime.fromISO(anchor);
  const from = period === "dates" ? DateTime.fromISO(range.from) : a.startOf(period);
  const end = period === "dates" ? DateTime.fromISO(range.to) : a.endOf(period).startOf("day");
  const to = period !== "dates" && end > today ? today : end;
  const byMonth = period === "year" || to.diff(from, "days").days > 62;

  const months: string[] = [];
  for (let x = from.startOf("month"); x <= to; x = x.plus({ months: 1 })) months.push(x.toFormat("yyyy-MM"));
  const qs = useMonths(slug, months);
  const report = useIncome(slug, iso(from), iso(to));
  const failed = qs.find((q) => q.error)?.error;
  const ready = qs.every((q) => q.data);
  const days = qs.flatMap((q) => q.data?.days ?? []).filter((d) => d.date >= iso(from) && d.date <= iso(to));
  const total = days.reduce((n, d) => n + d.takenMinor, 0);
  const worked = days.filter((d) => d.visits > 0 || d.takenMinor !== 0);
  const best = worked.reduce<(typeof days)[number] | null>((b, d) => (!b || d.takenMinor > b.takenMinor ? d : b), null);
  const byDate = new Map(days.map((d) => [d.date, d.takenMinor]));

  const bars = [];
  if (byMonth) {
    const last = period === "year" ? a.endOf("year") : to;
    for (let x = from.startOf("month"); x <= last; x = x.plus({ months: 1 })) {
      const key = x.toFormat("yyyy-MM");
      bars.push({ key, tick: x.toFormat("LLL"), name: x.toFormat("LLLL yyyy"), value: days.filter((d) => d.date.startsWith(key)).reduce((n, d) => n + d.takenMinor, 0), now: x.hasSame(today, "month") });
    }
  } else for (let x = from; x <= end; x = x.plus({ days: 1 })) bars.push({ key: iso(x), tick: period === "week" ? x.toFormat("ccc") : x.toFormat("d"), name: x.toFormat("cccc d LLLL"), value: byDate.get(iso(x)) ?? null, now: x.hasSame(today, "day") });

  const current = period !== "dates" && a.hasSame(today, period);
  const name = period === "week" ? (current ? "This week" : `${from.toFormat("d LLL")} to ${end.toFormat("d LLL yyyy")}`) : period === "month" ? `${a.toFormat(a.hasSame(today, "year") ? "LLLL" : "LLLL yyyy")}${current ? " so far" : ""}` : period === "year" ? `${a.year}${current ? " so far" : ""}` : `${from.toFormat("d LLL yyyy")} to ${to.toFormat("d LLL yyyy")}`;
  const move = (n: number) => { if (period !== "dates") setAnchor(iso(a.plus({ [`${period}s`]: n }))); };
  const badDates = !good(text.from) || !good(text.to) ? "Write dates like 2026-12-24" : text.from > text.to ? "The first date must come before the last" : null;
  const file = useMutation({ mutationFn: () => downloadExport(slug, iso(from), iso(to)) });

  return (
    <Page title={name} actions={
      <>
        {period !== "dates" && <View style={{ flexDirection: "row", gap: 6 }}><StepButton testID="income-back" to="back" label={`The ${period} before`} onPress={() => move(-1)} /><StepButton testID="income-next" to="next" label={`The ${period} after`} disabled={current} onPress={() => move(1)} /></View>}
        <View style={{ width: wide ? 340 : 300, maxWidth: "100%" }}><Segmented label="Time" items={[{ key: "week", label: "Week" }, { key: "month", label: "Month" }, { key: "year", label: "Year" }, { key: "dates", label: "Dates" }]} value={period} onChange={setPeriod} /></View>
        {CAN_DOWNLOAD && <Button small kind="line" testID="income-download" label="Download for accountant" busy={file.isPending} onPress={() => file.mutate()} />}
      </>
    }>
      <ErrorNote error={file.error} />
      {period === "dates" && (
        <Form onSubmit={() => setRange(text)} disabled={!!badDates}>
          <View style={{ maxWidth: 620 }}><Row basis={170}>
            <Input testID="income-from" label="From" value={text.from} onChangeText={(v) => setText({ ...text, from: v })} placeholder="2026-12-01" error={badDates} />
            <Input testID="income-to" label="To" value={text.to} onChangeText={(v) => setText({ ...text, to: v })} placeholder="2026-12-24" />
            <View style={{ paddingTop: 20 }}><Button small testID="income-show" label="Show" disabled={!!badDates} onPress={() => setRange(text)} /></View>
          </Row></View>
        </Form>
      )}
      {failed ? <ErrorNote error={failed} /> : !ready ? <Skeleton rows={4} height={80} /> : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", columnGap: 48, rowGap: 16 }}>
            <Num testID="income-total" size={wide ? 128 : 72}>{m(total)}</Num>
            <View style={{ flexShrink: 1, flexDirection: "row", flexWrap: "wrap", columnGap: 40, rowGap: 12, paddingBottom: wide ? 14 : 0 }}>
              <Fact label="Open days" value={String(worked.length)} />
              {best && <Fact label="Best day" value={`${DateTime.fromISO(best.date).toFormat(byMonth ? "d LLL" : "ccc d")}, ${m(best.takenMinor)}`} />}
              {worked.length > 0 && <Fact label="Average day" value={m(Math.round(total / worked.length))} />}
            </View>
          </View>
          <Bars key={`${period}${iso(from)}`} label="Money taken" items={bars} say={m} height={wide ? 210 : 160} />
        </>
      )}
      <Load q={report}>{(r) => (
        <View style={{ gap: 28 }}>
          <Row basis={320} gap={40}>
            <Section title="By service">
              {r.byService.length === 0 ? <Body tone="muted">No paid visits in this time.</Body> : <View>{r.byService.map((s, i) => <SheetRow key={s.name} first={i === 0} minHeight={52} left={String(s.count)} title={s.name} right={m(s.incomeMinor)} />)}</View>}
            </Section>
            <Section title="Where it goes, from paid visits" gap={6}>
              <MoneyLine label="Services" value={m(r.totals.incomeMinor)} />
              <MoneyLine label="Tips" value={m(r.totals.tipsMinor)} />
              <MoneyLine label="The team gets" value={m(r.totals.barberMinor)} />
              <TotalLine label="Salon keeps" value={m(r.totals.salonMinor)} />
            </Section>
          </Row>
          <Row basis={320} gap={40}>
            <Section title="By barber"><View>{r.byStaff.map((s, i) => <SheetRow key={s.staffId} first={i === 0} minHeight={52} left={String(s.visits)} title={s.name} sub={`${m(s.tipsMinor)} in tips`} right={m(s.incomeMinor)} />)}</View></Section>
            <Section title="How they paid"><View>{r.byMethod.map((s, i) => <SheetRow key={s.method} first={i === 0} minHeight={52} left={String(s.count)} title={METHOD[s.method] ?? s.method} right={m(s.amountMinor)} />)}</View></Section>
          </Row>
          <Body tone="muted">{plural(r.totals.visits, "paid visit")}. {Math.round(r.noShowRate * 100)}% of bookings did not show. Products, packs and gift cards are in the total at the top, not in these lists.</Body>
          {!byMonth && worked.some((d) => !d.closed && d.date < iso(today)) && (
            <Section title="Days not closed"><View>{worked.filter((d) => !d.closed && d.date < iso(today)).slice(-7).map((d, i) => <SheetRow key={d.date} first={i === 0} minHeight={52} left={DateTime.fromISO(d.date).toFormat("d LLL")} title={DateTime.fromISO(d.date).toFormat("cccc")} right={<View style={{ flexDirection: "row", alignItems: "center", gap: 20 }}><Num>{m(d.takenMinor)}</Num><LinkText label="Close it" onPress={() => router.push(`/s/${slug}/admin/close?date=${d.date}`)} /></View>} />)}</View></Section>
          )}
        </View>
      )}</Load>
    </Page>
  );
}
function Fact({ label, value }: { label: string; value: string }) {
  return <View><Body size={15} tone="muted">{label}</Body><Num size={34}>{value}</Num></View>;
}
