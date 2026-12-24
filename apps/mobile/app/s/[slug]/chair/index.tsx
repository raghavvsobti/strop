import type { MyChair } from "@strop/domain";
import { router } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useLineShop, useRequests } from "../../../../src/api/chair";
import { useCalendar, useSalon } from "../../../../src/api/hooks";
import { BlockSheet, WalkInSheet } from "../../../../src/chair/AddSheets";
import { hourOf, isAhead, isOver, isPaid, isUnpaid, ms, nextUp, plural, toMin } from "../../../../src/chair/logic";
import { NextPanel } from "../../../../src/chair/NextPanel";
import { ChairNav, SmallLink, useNow, useSlug, VisitRow, WithChair } from "../../../../src/chair/parts";
import { clock, dayLabel, todayIn } from "../../../../src/state/time";
import { Body, Button, Comb, Display, Empty, Icon, LinkText, Load, Num, RowArrow, Screen, Section, SheetRow } from "../../../../src/ui/kit";

export default function ChairToday() {
  return <WithChair tab="today">{(chair) => <Today chair={chair} />}</WithChair>;
}

const HIDDEN = ["held", "requested", "expired", "declined"];

function Today({ chair }: { chair: MyChair }) {
  const slug = useSlug();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const solo = salon.kind === "solo";
  const [offset, setOffset] = useState(0);
  const [sheet, setSheet] = useState<"block" | "walkin" | null>(null);
  const now = useNow(20_000);
  const day = DateTime.fromISO(todayIn(zone), { zone }).plus({ days: offset });
  const isToday = offset === 0;
  const cal = useCalendar(slug, day.toISODate()!);
  // A visit nobody finished yesterday keeps the chair busy, so it must show here.
  const before = useCalendar(slug, DateTime.fromISO(todayIn(zone), { zone }).minus({ days: 1 }).toISODate()!);
  const leftOver = (before.data?.appointments ?? []).filter((a) => a.staff.id === chair.staffId && (a.status === "checked_in" || a.status === "in_chair" || isUnpaid(a)));
  const asked = useRequests(slug);
  const requests = asked.data ?? [];
  const line = useLineShop(slug);
  const waiting = (line.data?.people ?? []).filter((p) => (p.status === "waiting" || p.status === "arrived") && (!p.staff || p.staff.id === chair.staffId));
  const go = (path: string) => () => router.push(`/s/${slug}/${path}` as never);

  const step = (d: number, label: string, icon: "back" | "next") => (
    <Pressable testID={`chair-day-${icon}`} accessibilityRole="button" accessibilityLabel={label} disabled={offset + d < 0 || offset + d > 60} onPress={() => setOffset(offset + d)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", opacity: offset + d < 0 ? 0.3 : 1 }}>
      <Icon name={icon} size={18} />
    </Pressable>
  );

  return (
    <Screen nav={<ChairNav slug={slug} current="today" badge={requests.length || undefined} />} onRefresh={() => { void cal.refetch(); void line.refetch(); void asked.refetch(); }} refreshing={cal.isRefetching}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 4 }}>
        <Display testID="chair-day">{day.toFormat("cccc")}</Display>
        <View style={{ flexDirection: "row", alignItems: "center", marginEnd: -12 }}>
          {step(-1, "The day before", "back")}
          <Num tone="muted">{day.toFormat("d LLL")}</Num>
          {step(1, "The day after", "next")}
        </View>
      </View>

      {requests.length > 0 && (
        <Section title={requests.length === 1 ? "A home visit wants an answer" : `${requests.length} home visits want an answer`}>
          <View>{requests.map((a, i) => (
            <SheetRow key={a.id} testID="chair-request" first={i === 0} selected left={clock(a.start, zone)} title={a.customer.name}
              sub={`${dayLabel(a.start, zone)}${a.respondBy ? `. Answer by ${clock(a.respondBy, zone)}` : ""}`} right={<RowArrow />} onPress={go(`chair/visit/${a.id}`)} />
          ))}</View>
        </Section>
      )}

      {isToday && leftOver.length > 0 && (
        <Section title="Still open from yesterday"><View>{leftOver.map((a, i) => <VisitRow key={a.id} slug={slug} a={a} zone={zone} first={i === 0} />)}</View></Section>
      )}

      <Load q={cal} rows={7}>{(c) => {
        const mine = c.appointments.filter((a) => a.staff.id === chair.staffId && !HIDDEN.includes(a.status));
        const next = isToday ? nextUp(mine) : null;
        const rest = mine.filter((a) => a.id !== next?.id && !isOver(a) && !isPaid(a));
        const past = mine.filter((a) => a.id !== next?.id && (isOver(a) || isPaid(a)));
        const shift = chair.hours.filter((h) => h.weekday === day.weekday);
        const live = mine.filter((a) => !isOver(a));
        const spans = live.map((a) => ({ start: hourOf(a.start, zone), end: hourOf(a.end, zone) || 24 }));
        const from = Math.floor(Math.min(...shift.map((h) => toMin(h.from) / 60), ...spans.map((s) => s.start)));
        const to = Math.ceil(Math.max(...shift.map((h) => toMin(h.to) / 60), ...spans.map((s) => s.end)));
        const nextBooked = mine.find((a) => isAhead(a) && ms(a.start) > now) ?? null;
        const settled = mine.length > 0 && mine.every((a) => isOver(a) || isPaid(a));
        return (
          <>
            {Number.isFinite(from) && to > from && (
              <View style={{ gap: 8 }}>
                <Comb from={from} to={to} tall="busy" height={96} now={isToday ? hourOf(new Date(now).toISOString(), zone) : null} busy={spans}
                  mark={next ? { start: hourOf(next.start, zone), end: hourOf(next.end, zone) || 24 } : null} label={`${plural(live.length, "visit")} on ${day.toFormat("cccc")}`} />
                <Body size={14} tone="muted">{next ? "Tall strokes are booked. The colored ones are next." : "Tall strokes are booked."}</Body>
              </View>
            )}

            {next && <NextPanel slug={slug} a={next} zone={zone} />}
            {isToday && settled && (
              <SheetRow first testID="chair-day-settled" left={String(mine.filter(isPaid).length)} title="Every visit is settled" sub={solo ? "Count the cash and close the day" : "See what is yours today"} right={<RowArrow />}
                onPress={go(solo ? "shop/close" : "chair/close")} />
            )}

            {isToday && waiting.length > 0 && (
              <Section title="In the line" action={<SmallLink testID="chair-open-line" label="Open the line" onPress={go("chair/line")} />}>
                <View>{waiting.slice(0, 3).map((p, i) => (
                  <SheetRow key={p.id} first={i === 0} left={String(p.position)} title={p.name} sub={`${p.services}, waiting ${plural(p.waitedMin, "minute")}`}
                    right={p.status === "arrived" ? <Body size={15} weight="semi" tone="accent">Here</Body> : undefined} onPress={go("chair/line")} />
                ))}</View>
              </Section>
            )}

            {rest.length > 0 && <Section title={next ? "After this" : "Booked"}><View>{rest.map((a, i) => <VisitRow key={a.id} slug={slug} a={a} zone={zone} first={i === 0} />)}</View></Section>}
            {mine.length === 0 && (shift.length === 0
              ? <Empty title="You are off" text={`No hours for you on ${day.toFormat("cccc")}.`} action={<Button kind="line" label="See my hours" onPress={go("chair/hours")} />} />
              : <Empty title={isToday ? "Nobody booked yet" : "Nothing booked"} text="Bookings show here as they come in." />)}
            {past.length > 0 && <Section title={isToday ? "Done today" : "Settled"}><View>{past.map((a, i) => <VisitRow key={a.id} slug={slug} a={a} zone={zone} first={i === 0} />)}</View></Section>}

            {isToday && (
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Button flex={1} kind="line" testID="chair-walkin" label="Add a walk-in" onPress={() => setSheet("walkin")} />
                <Button flex={1} kind="line" testID="chair-block" label="Block time" onPress={() => setSheet("block")} />
              </View>
            )}
            <View>
              {isToday && waiting.length === 0 && <LinkText testID="chair-line-link" label="The walk-in line" onPress={go("chair/line")} />}
              <LinkText testID="chair-due-link" label="Who is due back" onPress={go("chair/due")} />
              {isToday && <LinkText testID="chair-close-link" label="My day so far" onPress={go("chair/close")} />}
              {solo && <LinkText testID="chair-shop-close" label="Close the day" onPress={go("shop/close")} />}
              {solo && <LinkText testID="chair-prices" label="Prices" onPress={go("chair/home")} />}
              {solo && <LinkText testID="chair-shop" label="The rest of the shop" onPress={go("shop")} />}
            </View>
            <WalkInSheet open={sheet === "walkin"} onClose={() => setSheet(null)} slug={slug} staffId={chair.staffId} />
            <BlockSheet open={sheet === "block"} onClose={() => setSheet(null)} slug={slug} zone={zone} nextStart={nextBooked?.start ?? null} />
          </>
        );
      }}</Load>
    </Screen>
  );
}
