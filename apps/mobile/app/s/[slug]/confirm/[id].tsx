import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { ApiError } from "../../../../src/api/client";
import { releaseHold, useConfirm, useRefreshBookings, useVisit } from "../../../../src/api/customer";
import { useMyAppointments } from "../../../../src/api/hooks";
import { BigTime, cancelRules, ErrorLine, finish, mmss, useSecondsLeft, useShop, Wait } from "../../../../src/customer/bits";
import { useDraft } from "../../../../src/state/draft";
import { Body, Button, Display, Initial, LinkText, Screen, SheetRow, TopBar, TotalLine } from "../../../../src/ui/kit";

/** The held time, its price and the salon's rules, before anything is booked. */
export default function ConfirmBooking() {
  const { slug, salon, f, w } = useShop();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useVisit(slug, id);
  const mine = useMyAppointments(slug);
  const confirm = useConfirm(slug);
  const refresh = useRefreshBookings(slug);
  const { update } = useDraft();
  const left = useSecondsLeft(q.data?.holdExpiresAt);
  const [leaving, setLeaving] = useState(false);

  const a = q.data;
  // A family booking is held as one. Show everybody in it.
  const all = a?.groupId ? [a, ...(mine.data ?? []).filter((x) => x.groupId === a.groupId && x.id !== a.id && x.status === a.status)].sort((x, y) => x.start.localeCompare(y.start)) : a ? [a] : [];
  const over = a?.status === "expired" || (a?.status === "held" && left === 0) || (confirm.error instanceof ApiError && confirm.error.code === "hold_expired");

  const back = async () => {
    if (leaving) return;
    setLeaving(true);
    if (a?.status === "held" && !over) await releaseHold(slug, all.map((x) => x.id));
    update({ start: null });
    refresh();
    if (a?.groupId) router.replace(`/s/${slug}/group`);
    else if (router.canGoBack()) router.back();
    else router.replace(`/s/${slug}/time`);
  };
  const book = () => confirm.mutate({ id, groupId: a!.groupId }, { onSuccess: () => { update({ start: null, group: null }); finish(slug, `/s/${slug}/visit/${id}?fresh=1`); } });

  if (!a) return <Screen header={<TopBar onBack={() => router.replace(`/s/${slug}`)} />}><Wait q={q} rows={5}>{() => null}</Wait></Screen>;
  if (over) {
    return (
      <Screen header={<TopBar onBack={() => { void back(); }} />}>
        <View style={{ flex: 1, justifyContent: "center", gap: 16 }}>
          <BigTime struck>{f.clock(a.start)}</BigTime>
          <Display testID="hold-over">{w.holdOver}</Display>
          <Body tone="muted" size={17}>{w.holdOverText(f.clock(a.start))}</Body>
        </View>
        <Button label={w.pickAgain} busy={leaving} onPress={() => { void back(); }} testID="hold-pick-again" />
      </Screen>
    );
  }
  if (a.status !== "held") return <Screen header={<TopBar onBack={() => router.replace(`/s/${slug}`)} />}><Display>{w.alreadyBooked}</Display><Button label={w.seeVisit} onPress={() => router.replace(`/s/${slug}/visit/${id}`)} testID="confirm-see-visit" /></Screen>;

  const total = all.reduce((n, x) => n + x.totalMinor, 0);
  const end = all.reduce((e, x) => (x.end > e ? x.end : e), a.end);
  const home = a.place === "home";
  const start = all[0]!.start;
  return (
    <Screen header={<TopBar onBack={() => { void back(); }} />} footer={
      <>
        <Button label={all.length > 1 ? w.bookAll(all.length) : home ? w.sendRequest(a.staff.name) : w.bookWith(f.clock(a.start), a.staff.name)} busy={confirm.isPending} disabled={leaving} onPress={book} testID="confirm-book" />
        {left !== null && <Body size={15} tone="muted" style={{ textAlign: "center", fontVariant: ["tabular-nums"] }} testID="hold-left" accessibilityLabel={w.heldFor(w.minutes(Math.max(1, Math.round(left / 60))))}>{w.heldFor(mmss(left))}</Body>}
      </>
    }>
      <View style={{ gap: 10 }}>
        <Display>{w.right}</Display>
        <BigTime testID="confirm-time">{f.clock(start)}</BigTime>
        <Body testID="confirm-date">{w.doneBy(f.date(start), f.clockM(end))}</Body>
      </View>
      <View>
        {all.map((x, i) => all.length > 1 ? (
          <SheetRow key={x.id} first={i === 0} left={f.clock(x.start)} title={x.customer.name} sub={w.withWho(x.items.map((it) => it.name).join(" + "), x.staff.name)} right={f.money(x.totalMinor, x.currency)} />
        ) : (
          <View key={x.id}>
            <SheetRow first left={<Initial name={x.staff.name} />} title={x.staff.name} sub={home ? (x.address?.line1 ?? w.atMyPlace) : salon.name} right={<LinkText label={w.change} onPress={() => { void back(); }} testID="confirm-change" />} />
            {x.items.map((it) => <SheetRow key={it.serviceId} left={String(it.durationMin)} title={it.name} sub={w.minutes(it.durationMin)} right={f.money(it.priceMinor, x.currency)} />)}
            {x.calloutFeeMinor > 0 && <SheetRow title={w.callout} right={f.money(x.calloutFeeMinor, x.currency)} />}
          </View>
        ))}
      </View>
      <View style={{ gap: 8 }}>
        <TotalLine label={w.payAfter} value={f.money(total, a.currency)} testID="confirm-total" />
        <Body size={15} tone="muted">{home ? w.atDoor : w.atShop}</Body>
      </View>
      <Body size={15} tone="muted" testID="confirm-policy">{cancelRules({ ...a, status: "booked", totalMinor: a.totalMinor }, salon, f).text}</Body>
      {home && <Body size={15} tone="muted">{`${w.homeAfter(a.staff.name)} ${w.answersIn}`}</Body>}
      <ErrorLine error={confirm.error} />
    </Screen>
  );
}
