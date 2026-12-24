import type { DayWindow, WaitlistItem } from "@strop/domain";
import { useMutation } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { api, type Appointment } from "../../../src/api/client";
import { closedSpans, openSpans, useRefreshBookings, useWaitlist } from "../../../src/api/customer";
import { salonPath, useAvailability, useServices, useSignedIn, useStaff } from "../../../src/api/hooks";
import { BigTime, ErrorLine, finish, goBack, Mixed, signIn, TapComb, useSecondsLeft, useShop, Wait } from "../../../src/customer/bits";
import { useDraft } from "../../../src/state/draft";
import { hourFrom, inZone, nextDays, noonOf } from "../../../src/state/time";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { Body, Button, Display, Hairline, RowArrow, Screen, Section, SheetRow, Toggle, TopBar } from "../../../src/ui/kit";

const WINDOWS: { key: DayWindow; from: number; to: number }[] = [
  { key: "morning", from: 0, to: 12 }, { key: "midday", from: 12, to: 15 }, { key: "afternoon", from: 15, to: 18 }, { key: "evening", from: 18, to: 24 },
];

export default function Waitlist() {
  const { slug, salon } = useShop();
  const { date } = useLocalSearchParams<{ date?: string }>();
  const { draft } = useDraft();
  const signedIn = useSignedIn();
  const q = useWaitlist(slug, true);
  const back = goBack(`/s/${slug}`);
  if (signedIn && !q.data) return <Screen header={<TopBar title={salon.name} onBack={back} />}><Wait q={q}>{() => null}</Wait></Screen>;
  const live = q.data?.filter((x) => x.status === "waiting" || x.status === "offered") ?? [];
  const offered = live.find((x) => x.offer && Date.parse(x.offer.expiresAt) > Date.now());
  if (offered) return <SpotOpened item={offered} back={back} />;
  const day = date ?? draft.date;
  const mine = day ? live.find((x) => x.date === day) : undefined;
  if (mine) return <OnList item={mine} back={back} />;
  if (day && draft.serviceIds.length) return <Ask date={day} back={back} />;
  return <Mine items={live} back={back} />;
}

function Mine({ items, back }: { items: WaitlistItem[]; back: () => void }) {
  const { slug, salon, zone, f, w } = useShop();
  return (
    <Screen header={<TopBar title={salon.name} onBack={back} />}>
      <Display>{w.waitlisted}</Display>
      {items.length === 0 ? <><Body tone="muted">{w.noServicePicked}</Body><Button label={w.pickService} onPress={() => router.replace(`/s/${slug}/book`)} testID="waitlist-pick" /></>
        : <View>{items.map((x, i) => <SheetRow key={x.id} first={i === 0} title={f.date(noonOf(x.date, zone))} sub={x.services} right={<RowArrow />} onPress={() => router.setParams({ date: x.date })} testID={`wait-${x.id}`} />)}</View>}
    </Screen>
  );
}

function Ask({ date, back }: { date: string; back: () => void }) {
  const { slug, salon, zone, f, w, openWeekdays } = useShop();
  const t = useTheme();
  const signedIn = useSignedIn();
  const refresh = useRefreshBookings(slug);
  const { draft, update } = useDraft();
  const services = useServices(slug).data;
  const who = useStaff(slug).data?.find((s) => s.id === draft.staff);
  const day = useAvailability(slug, { date, serviceIds: draft.serviceIds, staff: draft.staff, place: "salon" });
  const noon = noonOf(date, zone);
  const hours = salon.openingHours.filter((h) => h.weekday === inZone(noon, zone).weekday).sort((a, b) => a.opens.localeCompare(b.opens));
  const opens = hours[0] ? hourFrom(hours[0].opens) : 9, closes = hours.length ? hourFrom(hours[hours.length - 1]!.closes) : 18;
  const windows = WINDOWS.map((x) => ({ ...x, from: Math.max(x.from, opens), to: Math.min(x.to, closes) })).filter((x) => x.to > x.from);
  const [picked, setPicked] = useState<DayWindow[] | null>(null);
  const chosen = picked ?? windows.map((x) => x.key);
  const [anyStaff, setAnyStaff] = useState(true);
  const join = useMutation({
    mutationFn: () => api<WaitlistItem>(`${salonPath(slug)}/waitlist`, { method: "POST", body: { date, serviceIds: draft.serviceIds, staff: draft.staff, anyStaff: draft.staff === "any" || anyStaff, windows: chosen } }),
    onSuccess: () => refresh(),
  });
  const hm = (h: number) => f.hm(`${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`);
  const all = chosen.length === windows.length;
  const label = draft.serviceIds.map((id) => services?.find((s) => s.id === id)?.name).filter(Boolean).join(" + ");
  const open = openSpans(day.data?.options ?? [], zone);
  const other = nextDays(zone, 28).find((d) => d.date > date && openWeekdays.includes(d.weekday)) ?? nextDays(zone, 28).find((d) => d.date !== date && openWeekdays.includes(d.weekday));
  return (
    <Screen header={<TopBar title={who ? w.withWho(label, who.name) : label} onBack={back} />} footer={
      <>
        <ErrorLine error={join.error} />
        <Button label={w.putMe} disabled={!chosen.length} busy={join.isPending} onPress={() => (signedIn ? join.mutate() : signIn(`/s/${slug}/waitlist?date=${date}`))} testID="waitlist-join" />
        {other && <Button kind="line" label={w.seeInstead(f.names.days[other.weekday - 1]!)} onPress={() => { update({ date: other.date, start: null }); router.replace(`/s/${slug}/time?date=${other.date}`); }} testID="waitlist-other-day" />}
      </>
    }>
      <View><Display testID="waitlist-title">{day.data && !open.length ? w.dayFull(f.day(noon)) : w.waitTitle(f.day(noon))}</Display><Body tone="muted">{f.dayMonth(noon)}</Body></View>
      <TapComb from={Math.floor(opens)} to={Math.ceil(closes)} busy={closedSpans(open, Math.floor(opens), Math.ceil(closes))} height={open.length ? 92 : 50} label={w.dayFull(f.day(noon))} />
      <Body tone="muted">{w.peopleCancel}</Body>
      <Section title={w.iCouldCome}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {[...windows.map((x) => ({ key: x.key as string, from: x.from, to: x.to, on: !all && chosen.includes(x.key), press: () => setPicked(all ? [x.key] : chosen.includes(x.key) ? chosen.filter((k) => k !== x.key) : [...chosen, x.key]) })),
            { key: "any", from: opens, to: closes, on: all, press: () => setPicked(windows.map((x) => x.key)) }].map((x) => (
            <Pressable key={x.key} testID={`window-${x.key}`} accessibilityRole="checkbox" aria-checked={x.on} accessibilityLabel={`${w.win[x.key]}, ${w.winSpan(hm(x.from), hm(x.to))}`} onPress={x.press}
              style={{ flexGrow: 1, flexBasis: "47%", minHeight: 66, paddingHorizontal: 14, paddingVertical: 10, borderRadius: Math.min(t.radius, 20), backgroundColor: x.on ? t.accent : t.raised }}>
              <Body weight="semi" tone={x.on ? "onAccent" : "ink"}>{w.win[x.key]}</Body><Mixed size={18} tone={x.on ? "onAccent" : "ink"}>{w.winSpan(hm(x.from), hm(x.to))}</Mixed>
            </Pressable>
          ))}
        </View>
      </Section>
      {who && <View><Hairline /><View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 60 }}><Body weight="semi" style={{ flex: 1 }}>{w.anotherFine}</Body><Toggle on={anyStaff} onChange={setAnyStaff} label={w.anotherFine} testID="waitlist-any-staff" /></View><Hairline /></View>}
    </Screen>
  );
}

function useLeave() {
  const { slug } = useShop();
  const refresh = useRefreshBookings(slug);
  return useMutation({ mutationFn: (id: string) => api(`${salonPath(slug)}/waitlist/${id}`, { method: "DELETE" }), onSuccess: () => { refresh(); router.replace(`/s/${slug}`); } });
}

function OnList({ item, back }: { item: WaitlistItem; back: () => void }) {
  const { slug, salon, zone, f, w } = useShop();
  const leave = useLeave();
  const noon = noonOf(item.date, zone);
  return (
    <Screen header={<TopBar title={salon.name} onBack={back} />} footer={<><Button label={w.backTo(salon.name)} onPress={() => router.replace(`/s/${slug}`)} testID="back-home" /><Button kind="stop" label={w.leaveList} busy={leave.isPending} onPress={() => leave.mutate(item.id)} testID="waitlist-leave" /></>}>
      <View style={{ gap: 8 }}><Display testID="waitlist-on">{w.onList(f.day(noon))}</Display><Body size={17} tone="muted">{w.aheadList(item.ahead)}</Body></View>
      <View>
        <SheetRow first title={f.date(noon)} sub={item.windows.map((x) => w.win[x]).join(w.comma)} />
        <SheetRow title={item.services} sub={item.staff?.name ?? w.anyone} />
      </View>
      <Body tone="muted">{w.weText}</Body>
      <ErrorLine error={leave.error} />
    </Screen>
  );
}

const OFFER_MIN = 15;
function SpotOpened({ item, back }: { item: WaitlistItem; back: () => void }) {
  const { slug, salon, f, w } = useShop();
  const t = useTheme();
  const refresh = useRefreshBookings(slug);
  const o = item.offer!;
  const left = useSecondsLeft(o.expiresAt) ?? 0;
  const mins = Math.max(1, Math.ceil(left / 60));
  const take = useMutation({ mutationFn: () => api<Appointment>(`${salonPath(slug)}/offers/${o.id}/take`, { method: "POST", body: {} }), onSuccess: (a) => { refresh(a); finish(slug, `/s/${slug}/visit/${a.id}?fresh=1`); }, onError: () => refresh() });
  const pass = useMutation({ mutationFn: () => api<WaitlistItem>(`${salonPath(slug)}/offers/${o.id}/pass`, { method: "POST", body: {} }), onSuccess: () => refresh() });
  return (
    <Screen header={<TopBar close onBack={back} />} footer={
      <>
        <Button label={w.take(f.clock(o.start))} right={f.money(o.priceMinor, salon.currency)} busy={take.isPending} disabled={left === 0 || pass.isPending} onPress={() => take.mutate()} testID="offer-take" />
        <Button kind="line" label={w.pass} busy={pass.isPending} disabled={take.isPending} onPress={() => pass.mutate()} testID="offer-pass" />
      </>
    }>
      <View style={{ flex: 1, justifyContent: "center", gap: 16 }}>
        <Display size={46} testID="offer-title">{w.spotOpen(f.near(o.start))}</Display>
        <BigTime size={136}>{f.clock(o.start)}</BigTime>
        <Body size={17}>{`${w.withDone(o.staffName, item.services, f.clockM(o.end))}. ${f.dayMonth(o.start)}`}</Body>
        <View aria-hidden style={{ flexDirection: "row", alignItems: "flex-end", gap: 5, height: 36 }}>
          {Array.from({ length: OFFER_MIN }, (_, i) => <View key={i} style={{ flex: 1, height: i < mins ? 36 : 10, backgroundColor: i < mins ? t.accent : t.line }} />)}
        </View>
        <Body tone="muted">{w.yoursFor(mins)}</Body>
        <ErrorLine error={take.error ?? pass.error} />
      </View>
    </Screen>
  );
}
