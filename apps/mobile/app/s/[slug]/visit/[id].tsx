import { useMutation } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { api, type Appointment } from "../../../../src/api/client";
import { closedSpans, isOffline, openSpans, useRefreshBookings, useVisit, useVisits } from "../../../../src/api/customer";
import { salonPath, useAppointmentAction, useAvailability, useMyAppointments, useSignedIn } from "../../../../src/api/hooks";
import { Booked } from "../../../../src/customer/Booked";
import { BigTime, call, cancelRules, ErrorLine, goBack, openMaps, signIn, TapComb, useNow, useShop } from "../../../../src/customer/bits";
import { useDraft } from "../../../../src/state/draft";
import { dateIn, hourFrom, hourOf, inZone } from "../../../../src/state/time";
import { Body, Button, Display, Field, Icon, Initial, LinkText, Note, RowArrow, Screen, SheetRow, Skeleton, TopBar } from "../../../../src/ui/kit";

/** One visit, from booked to paid. What it shows follows where the visit is. */
export default function Visit() {
  const { slug, f, w } = useShop();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const signedIn = useSignedIn();
  const q = useVisit(slug, id);
  const mine = useMyAppointments(slug).data;
  const saved = useVisits(slug);
  const now = useNow();
  const [asking, setAsking] = useState(false);
  const [justCancelled, setJustCancelled] = useState(false);
  const back = goBack(`/s/${slug}/visits`);
  const a = q.data;

  if (!a) {
    if (!signedIn) return <Screen header={<TopBar onBack={back} />}><Display>{w.signInVisits}</Display><Body tone="muted">{w.signInText}</Body><Button label={w.signIn} onPress={() => signIn(`/s/${slug}/visit/${id}`)} testID="visit-sign-in" /></Screen>;
    const copy = isOffline(q.error) ? saved.visits?.find((v) => v.id === id) : undefined;
    if (copy) {
      return (
        <Screen header={<TopBar onBack={back} />}>
          <Note>{`${w.noConnection(f.clockM(saved.savedAt ?? new Date(now).toISOString()))} ${w.savedNote}`}</Note>
          <BigTime testID="visit-time">{f.clock(copy.start)}</BigTime>
          <Display size={30}>{f.date(copy.start)}</Display>
          <SheetRow first left={<Initial name={copy.staffName} />} title={copy.staffName} sub={copy.what} right={f.money(copy.totalMinor, copy.currency)} />
        </Screen>
      );
    }
    return <Screen header={<TopBar onBack={back} />}>{q.error ? <><ErrorLine error={q.error} /><Button kind="line" label={w.tryAgain} onPress={() => { void q.refetch(); }} testID="try-again" /></> : <Skeleton rows={5} />}</Screen>;
  }

  if (asking) return <Cancel a={a} onKeep={() => setAsking(false)} onDone={() => { setAsking(false); setJustCancelled(true); }} />;
  if (fresh && (a.status === "booked" || a.status === "requested")) return <Booked a={a} group={a.groupId ? [a, ...(mine ?? []).filter((x) => x.groupId === a.groupId && x.id !== a.id)].sort((x, y) => x.start.localeCompare(y.start)) : [a]} />;
  if (a.status === "cancelled") return <Cancelled a={a} fresh={justCancelled} />;
  const soon = a.status === "booked" && Date.parse(a.start) - now < 3 * 3_600_000;
  const stale = q.error ? <Note>{w.noConnection(f.clockM(new Date(q.dataUpdatedAt).toISOString()))}</Note> : null;
  if (soon) return <DayOf a={a} now={now} back={back} stale={stale} onCancel={() => setAsking(true)} />;
  if (a.status === "booked" || a.status === "requested") return <Detail a={a} now={now} back={back} stale={stale} onCancel={() => setAsking(true)} />;
  return <After a={a} back={back} stale={stale} />;
}

type P = { a: Appointment; back: () => void; stale: React.ReactNode };
const names = (a: Appointment) => a.items.map((i) => i.name).join(" + ");
const length = (a: Appointment) => a.items.reduce((n, i) => n + i.durationMin, 0);

/** The customer says he is coming. The barber sees it on his day. */
function Coming({ a, label }: { a: Appointment; label: string }) {
  const { slug, w } = useShop();
  const act = useAppointmentAction(slug);
  if (a.confirmedAt) return <Note>{w.knows(a.staff.name)}</Note>;
  return <View style={{ gap: 8 }}><Button label={label} busy={act.isPending} onPress={() => act.mutate({ id: a.id, action: "coming" })} testID="visit-coming" /><ErrorLine error={act.error} /></View>;
}

function Places({ a }: { a: Appointment }) {
  const { salon, f, w } = useShop();
  const phone = salon.branch.phone;
  return (
    <View>
      <SheetRow first left={<Initial name={a.staff.name} />} title={a.guestOf ? `${a.staff.name}. ${w.forGuest(a.customer.name)}` : a.staff.name} sub={w.detailDur(names(a), length(a))} right={f.money(a.totalMinor, a.currency)} />
      {a.place === "home" ? <SheetRow left={<Icon name="pin" />} title={a.address?.line1 ? f.iso(a.address.line1) : w.atMyPlace} sub={w.atMyPlace} />
        : !!salon.branch.address && <SheetRow testID="visit-maps" left={<Icon name="pin" />} title={salon.branch.address} sub={w.openMaps} right={<RowArrow />} onPress={() => openMaps(`${salon.name}, ${salon.branch.address}`)} />}
      {!!phone && <SheetRow testID="visit-call" left={<Icon name="phone" />} title={w.callSalon(salon.name)} sub={`\u2066${phone}\u2069`} right={<RowArrow />} onPress={() => call(phone)} />}
    </View>
  );
}

function NoteField({ a }: { a: Appointment }) {
  const { slug, w } = useShop();
  const refresh = useRefreshBookings(slug);
  const [text, setText] = useState(a.note);
  const save = useMutation({ mutationFn: () => api<Appointment>(`${salonPath(slug)}/appointments/${a.id}/note`, { method: "PUT", body: { note: text.trim() } }), onSuccess: refresh });
  const dirty = text.trim() !== a.note.trim();
  return (
    <View style={{ gap: 10 }}>
      <Field testID="visit-note" label={w.noteFor(a.staff.name)} value={text} onChangeText={(v) => { setText(v); save.reset(); }} placeholder={w.noteHint} maxLength={300} multiline hint={!dirty && save.isSuccess ? w.noteSaved : undefined} />
      {dirty && <Button small kind="quiet" label={w.saveNote} busy={save.isPending} onPress={() => save.mutate()} testID="visit-note-save" />}
      <ErrorLine error={save.error} />
    </View>
  );
}

function Detail({ a, now, back, stale, onCancel }: P & { now: number; onCancel: () => void }) {
  const { slug, salon, f, w } = useShop();
  const rules = cancelRules(a, salon, f, now);
  const requested = a.status === "requested";
  const near = Date.parse(a.start) - now < 48 * 3_600_000;
  return (
    <Screen header={<TopBar onBack={back} />} footer={
      <>
        {rules.canMove && <Button label={w.moveVisit} onPress={() => router.push(`/s/${slug}/time?move=${a.id}`)} testID="visit-move" />}
        <Button kind="stop" label={w.cancelVisit} onPress={onCancel} testID="visit-cancel" />
      </>
    }>
      {stale}
      <View style={{ gap: 8 }}>
        <BigTime testID="visit-time">{f.clock(a.start)}</BigTime>
        <Display size={30}>{f.date(a.start)}</Display>
        {requested && <Body tone="muted" testID="visit-status">{`${w.waitingFor(a.staff.name)}. ${a.respondBy ? w.answersBy(a.staff.name, f.clockM(a.respondBy)) : ""}`}</Body>}
      </View>
      {!requested && near && <Coming a={a} label={w.iWillBe} />}
      <Places a={a} />
      <NoteField key={a.id} a={a} />
      <Body size={15} tone="muted" testID="visit-policy">{requested ? w.cancelRequest : rules.text}</Body>
    </Screen>
  );
}

/** The last three hours: how long is left, the day as a comb, and one thing to press. */
function DayOf({ a, now, back, stale, onCancel }: P & { now: number; onCancel: () => void }) {
  const { slug, salon, zone, f, w } = useShop();
  const mins = Math.ceil((Date.parse(a.start) - now) / 60_000);
  const day = useAvailability(slug, { date: dateIn(a.start, zone), serviceIds: a.items.map((i) => i.serviceId), staff: a.staff.id, place: "salon" });
  const hours = salon.openingHours.filter((h) => h.weekday === inZone(a.start, zone).weekday);
  const nowIso = new Date(now).toISOString();
  const mark = { start: hourOf(a.start, zone), end: hourOf(a.start, zone) + length(a) / 60 };
  const from = Math.floor(Math.min(mark.start, ...hours.map((h) => hourFrom(h.opens)))), to = Math.ceil(Math.max(mark.end, ...hours.map((h) => hourFrom(h.closes))));
  const phone = salon.branch.phone;
  const rules = cancelRules(a, salon, f, now);
  const upcoming = mins > 0;
  return (
    <Screen header={<TopBar title={salon.name} onBack={back} />} footer={
      <>
        <Coming a={a} label={a.place === "home" ? w.iWillBe : w.onMyWay} />
        {!!phone && <Button kind="line" label={w.late} icon="phone" onPress={() => call(phone)} testID="visit-late" />}
      </>
    }>
      {stale}
      {upcoming ? (
        <View style={{ gap: 4 }}>
          <BigTime size={136} testID="visit-minutes">{mins > 90 ? f.clock(a.start) : String(mins)}</BigTime>
          <Display size={32}>{mins > 90 ? f.date(a.start) : a.place === "home" ? w.minutesToDoor(mins) : w.minutesToChair(mins)}</Display>
        </View>
      ) : <Display size={44}>{w.startingNow}</Display>}
      {a.place === "salon" && (
        <View style={{ gap: 6 }}>
          <TapComb from={from} to={to} mark={mark} now={hourOf(nowIso, zone)} busy={closedSpans(openSpans(day.data?.options ?? [], zone), from, to)} label={`${f.clockM(a.start)}, ${a.staff.name}`} />
          <Body size={14} tone="muted">{w.redLine}</Body>
        </View>
      )}
      <View>
        <SheetRow first left={f.clock(a.start)} title={names(a)} sub={a.guestOf ? `${a.staff.name}. ${w.forGuest(a.customer.name)}` : a.staff.name} right={f.money(a.totalMinor, a.currency)} />
        {a.place === "salon" ? !!salon.branch.address && <SheetRow testID="visit-maps" left={<Icon name="pin" />} title={salon.branch.address} sub={w.openMaps} right={<RowArrow />} onPress={() => openMaps(`${salon.name}, ${salon.branch.address}`)} /> : <SheetRow left={<Icon name="pin" />} title={f.iso(a.address?.line1 ?? "")} sub={w.atMyPlace} />}
      </View>
      <NoteField key={a.id} a={a} />
      <View style={{ gap: 4 }}>
        <Body size={15} tone="muted" testID="visit-policy">{rules.text}</Body>
        <View style={{ flexDirection: "row", gap: 24, flexWrap: "wrap" }}>
          {rules.canMove && <LinkText label={w.moveVisit} onPress={() => router.push(`/s/${slug}/time?move=${a.id}`)} testID="visit-move" />}
          <LinkText tone="alert" label={w.cancelVisit} onPress={onCancel} testID="visit-cancel" />
        </View>
      </View>
    </Screen>
  );
}

function Cancel({ a, onKeep, onDone }: { a: Appointment; onKeep: () => void; onDone: () => void }) {
  const { slug, salon, f, w } = useShop();
  const act = useAppointmentAction(slug);
  const refresh = useRefreshBookings(slug);
  const rules = cancelRules(a, salon, f, useNow());
  const fee = f.money(rules.feeNow, a.currency);
  return (
    <Screen header={<TopBar onBack={onKeep} />} footer={
      <>
        <Button label={w.keep} disabled={act.isPending} onPress={onKeep} testID="cancel-keep" />
        <Button kind="stop" busy={act.isPending} label={rules.feeNow > 0 ? w.cancelPay(fee) : w.cancelIt} onPress={() => act.mutate({ id: a.id, action: "cancel" }, { onSuccess: (x) => { refresh(x); onDone(); } })} testID="cancel-yes" />
      </>
    }>
      <Display testID="cancel-title">{w.cancelQ(f.near(a.start), f.clock(a.start))}</Display>
      <Body size={17} tone={rules.feeNow > 0 ? "alert" : "muted"} testID="cancel-policy">
        {`${a.status === "requested" ? w.cancelRequest : rules.feeNow > 0 ? w.feeNow(fee, salon.name) : rules.inside ? rules.text : w.itIsFree(f.clockM(rules.until), f.day(rules.until))} ${w.getsBack(a.staff.name)}`}
      </Body>
      {rules.canMove && <View style={{ gap: 0 }}><Body>{w.preferDay}</Body><LinkText label={w.moveInstead} onPress={() => { onKeep(); router.push(`/s/${slug}/time?move=${a.id}`); }} testID="cancel-move" /></View>}
      <ErrorLine error={act.error} />
    </Screen>
  );
}

function useAgain(a: Appointment) {
  const { slug } = useShop();
  const { reset, update } = useDraft();
  return () => {
    reset();
    update({ serviceIds: a.items.map((i) => i.serviceId), staff: a.staff.id });
    router.push(`/s/${slug}/time`);
  };
}

function Cancelled({ a, fresh }: { a: Appointment; fresh: boolean }) {
  const { slug, salon, f, w } = useShop();
  const { visits } = useVisits(slug);
  const again = useAgain(a);
  const count = visits && visits.length < 50 ? visits.filter((v) => v.status === "completed").length : null;
  return (
    <Screen header={<TopBar close onBack={goBack(`/s/${slug}`)} />} footer={<><Button label={w.bookAnother} onPress={again} testID="book-another" /><Button kind="line" label={w.backTo(salon.name)} onPress={() => router.replace(`/s/${slug}`)} testID="back-home" /></>}>
      <View style={{ flex: 1, justifyContent: "center", gap: 12 }}>
        <BigTime struck size={112}>{f.clock(a.start)}</BigTime>
        {!fresh && <Body>{f.date(a.start)}</Body>}
        <Display testID="visit-cancelled">{a.feeMinor > 0 ? w.cancelledFee(f.money(a.feeMinor, a.currency)) : w.cancelledFree}</Display>
        <Body size={17} tone="muted">{`${a.feeMinor > 0 ? w.feeDue(f.money(a.feeMinor, a.currency)) : w.hasBack(a.staff.name)}${count !== null ? ` ${w.countStays(salon.name, count)}` : ""}`}</Body>
      </View>
    </Screen>
  );
}

/** From the door to the receipt, and the ways a visit can end without one. */
function After({ a, back, stale }: P) {
  const { slug, f, w } = useShop();
  const again = useAgain(a);
  const live = a.status === "checked_in" || a.status === "in_chair";
  const done = a.status === "completed";
  const title = { checked_in: w.checkedIn, in_chair: w.inTheChair, completed: w.doneTitle, no_show: w.noShow, declined: w.declined, expired: w.expired }[a.status as string] ?? "";
  const text = { checked_in: w.takeSeat(a.staff.name), no_show: w.missedText, declined: w.declinedText(a.staff.name), expired: w.expiredText }[a.status as string];
  return (
    <Screen header={<TopBar onBack={back} />} footer={
      live ? undefined : a.status === "held" ? <Button label={w.finishBooking} onPress={() => router.replace(`/s/${slug}/confirm/${a.id}`)} testID="visit-finish" /> : (
        <>
          {done && !a.review && <Button label={w.rateVisit(a.staff.name)} onPress={() => router.push(`/s/${slug}/rate/${a.id}`)} testID="visit-rate" />}
          <Button kind={done && !a.review ? "line" : "primary"} label={w.bookAgain} onPress={again} testID="visit-again" />
        </>
      )
    }>
      {stale}
      <View style={{ gap: 6 }}>
        <Display size={44} testID="visit-status">{title}</Display>
        <Body size={17} tone="muted">{text ?? f.list(f.date(a.start), f.clockM(a.start))}</Body>
      </View>
      <View>
        <SheetRow first left={<Initial name={a.staff.name} />} title={a.staff.name} sub={w.detailDur(names(a), length(a))} right={f.money(a.totalMinor, a.currency)} />
        {done && a.payment && <SheetRow testID="visit-receipt" left={<Icon name="check" />} title={w.receipt} right={<RowArrow />} onPress={() => router.push(`/s/${slug}/receipt/${a.id}`)} />}
        {done && <SheetRow testID="visit-cut" left={<Icon name="menu" />} title={w.yourCut} right={<RowArrow />} onPress={() => router.push(`/s/${slug}/cut`)} />}
      </View>
      {(live || (done && !a.payment)) && a.place === "salon" && <Note>{done ? w.notPaid : `${w.payHere}. ${w.payHereText}`}</Note>}
      {live && a.place === "home" && <Note>{w.atDoor}</Note>}
      {a.feeMinor > 0 && <Note>{w.feeDue(f.money(a.feeMinor, a.currency))}</Note>}
      {a.review && <Body tone="muted">{`${w.ratedAlready} ${w.youRated(a.review.ratingCut ?? a.review.ratingService)}`}</Body>}
    </Screen>
  );
}
