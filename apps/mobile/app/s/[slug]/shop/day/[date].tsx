import type { DaySheet } from "@strop/domain";
import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { View } from "react-native";
import { tokens } from "../../../../../src/api/client";
import { useCalendar } from "../../../../../src/api/hooks";
import { MONEY, useDaySheet, useShopWrite } from "../../../../../src/api/shop";
import { difference, goBack, isDate, longDay, Night, plural, sheetDifference, type Shop, ShopGate, weekdayOf } from "../../../../../src/shop/common";
import { Figures, WhoGets } from "../../../../../src/shop/sheet";
import { clock, inZone, todayIn } from "../../../../../src/state/time";
import { Body, Button, Display, ErrorNote, Field, Load, Note, Rise, Screen, Section, SheetRow, Tally, TopBar, TotalLine } from "../../../../../src/ui/kit";

export default function Day() {
  const { slug, date, just } = useLocalSearchParams<{ slug: string; date: string; just?: string }>();
  return (
    <ShopGate slug={slug} path={`shop/day/${date}`} need={["closing", "reports"]}>
      {(shop) => (isDate(date) ? <DayPage key={date} shop={shop} date={date} just={just === "1"} /> : <Screen header={<TopBar onBack={() => goBack(slug)} />}><Display size={32}>No such day</Display></Screen>)}
    </ShopGate>
  );
}

function DayPage({ shop, date, just }: { shop: Shop; date: string; just: boolean }) {
  const q = useDaySheet(shop.slug, date);
  const [reopening, setReopening] = useState(false);
  const s = q.data;
  if (!s) return <Screen header={<TopBar onBack={() => goBack(shop.slug)} title={longDay(date)} />}><Load q={q} rows={6}>{() => null}</Load></Screen>;
  if (!s.close) return <OpenDay shop={shop} s={s} date={date} />;
  if (reopening) return <Reopen shop={shop} s={s} date={date} leave={() => setReopening(false)} />;
  return <Night><Closed shop={shop} s={s} date={date} just={just} reopen={() => setReopening(true)} /></Night>;
}

function OpenDay({ shop, s, date }: { shop: Shop; s: DaySheet; date: string }) {
  const past = date <= todayIn(shop.zone);
  return (
    <Screen header={<TopBar onBack={() => goBack(shop.slug)} title={longDay(date)} />}
      footer={past && shop.can("closing") ? <Button testID="day-close" label={`Close ${weekdayOf(date)}`} onPress={() => router.push(`/s/${shop.slug}/shop/close?date=${date}` as never)} /> : undefined}>
      <Display>{`${weekdayOf(date)} is not closed`}</Display>
      <Body tone="muted">{s.unresolved.length > 0 ? `${plural(s.unresolved.length, "visit")} still open. The drawer is not counted.` : "The drawer is not counted yet. These figures can still change."}</Body>
      <OpenFigures s={s} fmt={shop.money} />
      <Section title="Who gets what"><WhoGets s={s} fmt={shop.money} /></Section>
    </Screen>
  );
}
/** Not counted, so nothing is said about the drawer. */
function OpenFigures({ s, fmt }: { s: DaySheet; fmt: (m: number) => string }) {
  return <TotalLine label={plural(s.visits, "visit")} value={fmt(s.takenMinor)} size={60} testID="day-taken" />;
}

function Closed({ shop, s, date, just, reopen }: { shop: Shop; s: DaySheet; date: string; just: boolean; reopen: () => void }) {
  const c = s.close!;
  const [all, setAll] = useState(!just);
  const next = DateTime.fromISO(date).plus({ days: 1 }).toISODate()!;
  const isToday = date === todayIn(shop.zone);
  const cal = useCalendar(shop.slug, isToday ? next : date);
  const booked = isToday ? cal.data?.appointments.filter((a) => ["booked", "requested", "checked_in"].includes(a.status)).length : undefined;
  const off = difference(sheetDifference(s), shop.money);
  const at = inZone(c.closedAt, shop.zone);
  const [leaving, setLeaving] = useState(false);
  return (
    <Screen
      header={<TopBar onBack={() => (just ? router.replace(`/s/${shop.slug}/shop` as never) : goBack(shop.slug))} title={shop.salon.name} />}
      footer={isToday ? <>
        <Button testID="day-tomorrow" label="See tomorrow" right={booked === undefined ? undefined : `${booked} booked`} onPress={() => router.push(`/s/${shop.slug}/shop/chair/all?date=${next}` as never)} />
        {just && <Button testID="day-sign-out" kind="line" label="Sign out for the night" busy={leaving} onPress={() => { setLeaving(true); router.replace("/signed-out" as never); void tokens.signOut(); }} />}
      </> : undefined}
    >
      <Rise gap={24}>
        <View style={{ paddingTop: just ? 48 : 8 }}><Tally count={s.visits} of={s.visits === 0 ? 5 : undefined} height={62} /></View>
        <Display size={50}>{`${weekdayOf(date)}\nis closed.`}</Display>
      </Rise>
      {just && <View style={{ flex: 1 }} />}
      <TotalLine label={plural(s.visits, "visit")} value={shop.money(s.takenMinor)} size={76} testID="day-taken" />
      <Body tone="muted">{`${c.closedBy} closed at ${at.toFormat("h:mm")}${at.toISODate() === date ? "" : ` on ${at.toFormat("cccc d LLLL")}`}. ${off ? `The drawer was ${off}.` : "The drawer agreed."}`}</Body>
      {c.note ? <Note>{c.note}</Note> : null}
      {!all ? <Button testID="day-details" kind="quiet" label="See the day sheet" onPress={() => setAll(true)} /> : (
        <>
          <Section title={longDay(date)}><Figures s={s} fmt={shop.money} size={44} /></Section>
          <Section title="Who gets what"><WhoGets s={s} fmt={shop.money} /></Section>
        </>
      )}
      {c.canReopen && shop.role === "owner" && <Button testID="day-reopen" kind="quiet" label={`Open ${weekdayOf(date)} again`} onPress={reopen} />}
    </Screen>
  );
}

function Reopen({ shop, s, date, leave }: { shop: Shop; s: DaySheet; date: string; leave: () => void }) {
  const [reason, setReason] = useState("");
  const act = useShopWrite<DaySheet>(shop.slug, [...MONEY, "today"]);
  const c = s.close!;
  const wd = weekdayOf(date);
  const until = inZone(c.closedAt, shop.zone).plus({ hours: 24 });
  const untilDay = until.toISODate() === todayIn(shop.zone) ? "today" : until.toISODate() === DateTime.now().setZone(shop.zone).plus({ days: 1 }).toISODate() ? "tomorrow" : `on ${until.toFormat("cccc")}`;
  return (
    <Screen
      header={<TopBar onBack={leave} title={longDay(date)} />}
      footer={<>
        <ErrorNote error={act.error} />
        <Button testID="reopen-yes" label={`Reopen ${wd}`} busy={act.isPending} disabled={reason.trim().length < 3} onPress={() => act.mutate({ path: "day/reopen", body: { date, reason: reason.trim() } }, { onSuccess: leave })} />
        <Button testID="reopen-no" kind="line" label="Leave it closed" onPress={leave} />
      </>}
    >
      <Display>{`Open ${wd} again?`}</Display>
      <TotalLine label={`Closed at ${clock(c.closedAt, shop.zone)}`} value={shop.money(s.takenMinor)} />
      <View>
        <SheetRow first left="1" title="What changes" sub="Money for this day can be corrected, and what the team gets with it" />
        <SheetRow left="2" title="What stays" sub="Every payment already taken" />
        <SheetRow left="24 h" title={`You have until ${until.toFormat("h:mm")} ${untilDay}`} sub="Count the drawer and close it again when you are done" />
      </View>
      <Field testID="reopen-reason" label="Why, for your books" value={reason} onChangeText={setReason} maxLength={300} placeholder="Say what was wrong" />
    </Screen>
  );
}
