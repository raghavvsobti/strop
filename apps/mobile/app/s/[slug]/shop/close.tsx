import type { DaySheet } from "@strop/domain";
import { Redirect, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { ApiError, type Appointment } from "../../../../src/api/client";
import { FLOOR, MONEY, useDaySheet, useShopWrite } from "../../../../src/api/shop";
import { storage } from "../../../../src/api/storage";
import { difference, firstName, goBack, inWords, isDate, parseAmount, plural, type Shop, ShopGate, StepBar, weekdayOf } from "../../../../src/shop/common";
import { type Count, countTotal, Drawer, piles } from "../../../../src/shop/drawer";
import { Figures, WhoGets } from "../../../../src/shop/sheet";
import { clock, todayIn } from "../../../../src/state/time";
import { Body, Button, Display, ErrorNote, Field, LinkText, Load, MoneyLine, Note, Num, Panel, Rise, Screen, Section, Tally } from "../../../../src/ui/kit";

export default function CloseDay() {
  const { slug, date } = useLocalSearchParams<{ slug: string; date?: string }>();
  return (
    <ShopGate slug={slug} path={`shop/close${isDate(date) ? `?date=${date}` : ""}`} need="closing">
      {(shop) => { const d = isDate(date) ? date : todayIn(shop.zone); return <ClosePage key={d} shop={shop} date={d} />; }}
    </ShopGate>
  );
}

interface Draft { count: Count; total: string; note: string; float: string | null }
const EMPTY: Draft = { count: {}, total: "", note: "", float: null };

function ClosePage({ shop, date }: { shop: Shop; date: string }) {
  const q = useDaySheet(shop.slug, date);
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const place = `closeout.count.${shop.slug}.${date}`;
  // A count takes minutes. It survives a reload, a call, or a trip to the checkout.
  useEffect(() => {
    void storage.get(place).then((v) => {
      if (!v) return;
      try { setDraft({ ...EMPTY, ...JSON.parse(v) }); } catch { /* an old or broken draft: start clean */ }
    });
  }, [place]);
  const update = (p: Partial<Draft>) => setDraft((d) => {
    const next = { ...d, ...p };
    void storage.set(place, JSON.stringify(next));
    return next;
  });
  const { refetch } = q;
  useFocusEffect(useCallback(() => { void refetch(); }, [refetch]));

  const title = `Close ${weekdayOf(date)}`;
  const back = () => (step === 1 ? goBack(shop.slug) : setStep(step - 1));
  const s = q.data;
  if (s?.close) return <Redirect href={`/s/${shop.slug}/shop/day/${date}` as never} />;
  const header = <StepBar onBack={back} close={step === 1} title={title} step={step} />;
  if (!s) return <Screen header={header}><Load q={q} rows={6}>{() => null}</Load></Screen>;

  const counted = piles(shop.currency) ? countTotal(shop.currency, draft.count) : (parseAmount(draft.total, shop.currency) ?? 0);
  const floatMinor = draft.float === null ? s.floatMinor : (parseAmount(draft.float, shop.currency) ?? 0);
  const expected = s.expectedCashMinor - s.floatMinor + floatMinor;
  const p = { shop, s, date, header, draft, update, counted, floatMinor, expected, diff: counted - expected, go: setStep, refetch };
  // Something can open again while you count, for example a late walk-in.
  if (step === 1 || s.unresolved.length > 0) return <Visits {...p} header={<StepBar onBack={() => goBack(shop.slug)} close title={title} step={1} />} />;
  if (step === 2) return <Cash {...p} />;
  if (step === 3) return <Pay {...p} />;
  return <Sign {...p} forget={() => void storage.set(place, null)} />;
}

interface Step {
  shop: Shop; s: DaySheet; date: string; header: React.ReactNode; draft: Draft; update: (p: Partial<Draft>) => void;
  counted: number; floatMinor: number; expected: number; diff: number; go: (n: number) => void; refetch: () => unknown;
}

// ------------------------------------------------------------------ 1. finish open visits

type OpenVisit = DaySheet["unresolved"][number];

function Visits({ shop, s, header, go }: Step) {
  const n = s.unresolved.length;
  const [said, setSaid] = useState<string | null>(null);
  return (
    <Screen header={header} footer={<Button testID="close-next-cash" label={n === 0 ? "Next, count the cash" : `${plural(n, "visit")} to settle first`} disabled={n > 0} onPress={() => go(2)} />}>
      <Display>{n === 0 ? "Every visit is settled" : `${inWords(n)} ${n === 1 ? "visit is" : "visits are"} still open`}</Display>
      <Body tone="muted">{n === 0 ? "Nothing is left open. Now the drawer." : "Every visit needs an ending before the count."}</Body>
      {said && <Note>{said}</Note>}
      {s.unresolved.map((v) => <OpenCard key={v.id} v={v} shop={shop} say={setSaid} />)}
      <Section title="Settled" action={<Num tone="muted">{plural(s.visits, "visit")}</Num>}>
        {s.visits > 0 ? <Tally count={s.visits} height={48} /> : <Body tone="muted">No finished visits on this day.</Body>}
      </Section>
    </Screen>
  );
}

const WHY = { not_arrived: "never checked in", in_chair: "still in the chair", unpaid: "done, not paid" } as const;

function OpenCard({ v, shop, say }: { v: OpenVisit; shop: Shop; say: (t: string) => void }) {
  const act = useShopWrite<Appointment>(shop.slug, FLOOR);
  const [doing, setDoing] = useState("");
  const who = firstName(v.customer);
  const pay = () => router.push(`/s/${shop.slug}/checkout/${v.id}` as never);
  const run = (key: string, action: string, body: unknown, then: (a: Appointment) => void) => {
    setDoing(key);
    act.mutate({ path: `appointments/${v.id}/${action}`, body }, { onSuccess: then });
  };
  const busy = (k: string) => act.isPending && doing === k;
  const here = v.status === "checked_in";
  const waiting = v.reason === "not_arrived" || here;
  return (
    <Panel>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 14 }}>
        <Num size={42}>{clock(v.at, shop.zone)}</Num>
        <View style={{ flex: 1, paddingBottom: 2 }}>
          <Body weight="semi">{v.customer}</Body>
          <Body size={14} tone="muted">{`${v.services} with ${v.staffName}, ${here ? "checked in, never sat down" : v.reason === "not_arrived" && Date.parse(v.at) > Date.now() ? "not here yet" : WHY[v.reason]}`}</Body>
        </View>
      </View>
      <ErrorNote error={act.error} />
      {waiting ? (
        <>
          <Button small testID={`close-came-${v.id}`} label={`${who} came, take payment`} disabled={act.isPending} busy={busy("came")} onPress={() => run("came", "start", {}, pay)} />
          <Button small kind="line" testID={`close-no-show-${v.id}`} label="No-show, no charge" disabled={act.isPending} busy={busy("free")} onPress={() => run("free", "no-show", { waiveFee: true }, () => say(`${v.customer} is marked as a no-show. No charge.`))} />
          <Button small kind="line" testID={`close-no-show-fee-${v.id}`} label="No-show, charge the fee" disabled={act.isPending} busy={busy("fee")} onPress={() => run("fee", "no-show", {}, (a) => say(a.feeMinor > 0 ? `${v.customer} is marked as a no-show and owes ${shop.money(a.feeMinor)}.` : `${v.customer} is marked as a no-show. Your rules set no fee, so there is no charge.`))} />
          <Button small kind="quiet" testID={`close-cancel-${v.id}`} label="The shop cancelled it" disabled={act.isPending} busy={busy("cancel")} onPress={() => run("cancel", "cancel", {}, () => say(`${v.customer}'s visit is cancelled.`))} />
        </>
      ) : <Button small testID={`close-pay-${v.id}`} label={v.reason === "in_chair" ? "Finish and take payment" : "Take payment"} right={shop.money(v.totalMinor)} onPress={pay} />}
      <LinkText testID={`close-open-${v.id}`} label="Open the visit" size={15} onPress={() => router.push(`/s/${shop.slug}/chair/visit/${v.id}` as never)} />
    </Panel>
  );
}

// ------------------------------------------------------------------ 2. count the drawer

const NOTE_MIN = 3;

function Cash({ shop, s, header, draft, update, counted, expected, floatMinor, diff, go }: Step) {
  const [editFloat, setEditFloat] = useState(false);
  const fmt = shop.money;
  const off = difference(diff, fmt);
  const explained = !off || draft.note.trim().length >= NOTE_MIN;
  const floatOk = draft.float === null || parseAmount(draft.float, shop.currency) !== null;
  const took = expected - floatMinor;
  return (
    <Screen header={header} footer={<Button testID="close-next-pay" label={explained ? "Next, pay the team" : counted === 0 ? "Count the drawer" : "Say why it differs"} disabled={!explained || !floatOk} onPress={() => go(3)} />}>
      <Display>Count the drawer</Display>
      {piles(shop.currency) ? <Drawer currency={shop.currency} count={draft.count} onChange={(count) => update({ count })} />
        : <Field testID="drawer-total" label="Cash in the drawer" value={draft.total} onChangeText={(total) => update({ total })} keyboardType="decimal-pad" size={28} />}
      <View>
        <MoneyLine strong label="Counted" value={fmt(counted)} testID="close-counted" />
        <MoneyLine label="Expected" sub={`${fmt(floatMinor)} float and ${took < 0 ? `${fmt(-took)} cash given back` : `${fmt(took)} cash taken`}`} value={fmt(expected)} testID="close-expected" />
        {editFloat ? <Field testID="close-float" label="In the drawer this morning" value={draft.float ?? ""} onChangeText={(float) => update({ float })} keyboardType="decimal-pad" autoFocus error={floatOk ? null : "Write an amount, like 100"} />
          : <LinkText testID="close-float-change" size={15} label="The float was different" onPress={() => setEditFloat(true)} />}
      </View>
      <Panel style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
        <Num testID="close-difference" size={30} tone={off ? "alert" : "accent"}>{off ?? "Exact"}</Num>
        <Body size={15} style={{ flex: 1, minWidth: 140 }}>{off ? "Add a note so your books explain it." : "Drawer and day sheet agree."}</Body>
      </Panel>
      {off && <Field testID="close-note" label="Note" value={draft.note} onChangeText={(note) => update({ note })} maxLength={300} placeholder="What happened" hint={draft.note.trim() && !explained ? "A few words more" : undefined} />}
    </Screen>
  );
}

// ------------------------------------------------------------------ 3. who gets what

function Pay({ shop, s, header, go }: Step) {
  return (
    <Screen header={header} footer={<Button testID="close-next-sign" label="Next, check and close" onPress={() => go(4)} />}>
      <Display>Who gets what</Display>
      <WhoGets s={s} fmt={shop.money} />
      <Body size={15} tone="muted">Each barber sees only their own line.</Body>
    </Screen>
  );
}

// ------------------------------------------------------------------ 4. sign

function Sign({ shop, s, date, header, draft, counted, floatMinor, diff, go, refetch, forget }: Step & { forget: () => void }) {
  const close = useShopWrite<DaySheet>(shop.slug, [...MONEY, "today"]);
  const note = diff === 0 ? "" : draft.note.trim();
  const sign = () => close.mutate({ path: "day/close", body: { date, floatMinor, countedMinor: counted, ...(note ? { note } : {}) } }, {
    onSuccess: () => { forget(); router.replace(`/s/${shop.slug}/shop/day/${date}?just=1` as never); },
    onError: (e) => {
      // The day moved on while we counted: show what is new.
      if (e instanceof ApiError && e.status === 409) void refetch();
      if (e instanceof ApiError && e.code === "visits_open") go(1);
      if (e instanceof ApiError && e.code === "note_required") go(2);
    },
  });
  return (
    <Screen header={header} footer={<>
      <ErrorNote error={close.error} />
      <Button testID="close-sign" label="Sign and close" busy={close.isPending} onPress={sign} />
    </>}>
      <Rise>
        <Display>{`Close ${weekdayOf(date)}?`}</Display>
        <Figures s={s} fmt={shop.money} diff={diff} />
        {note ? <Note>{`Note: ${note}`}</Note> : null}
        <Note>{shop.role === "owner" ? "Closing locks the day sheet. You can reopen it for 24 hours." : "Closing locks the day sheet. The owner can reopen it for 24 hours."}</Note>
      </Rise>
    </Screen>
  );
}
