import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useCard, useRefresh, useSend } from "../../../../../src/api/chair";
import type { Appointment } from "../../../../../src/api/client";
import { useAppointment, useAppointmentAction, useSalon } from "../../../../../src/api/hooks";
import { CustomerCardView } from "../../../../../src/chair/CardParts";
import { HomeRequest, HomeSafe, OnTheWay } from "../../../../../src/chair/HomeVisit";
import { InChair } from "../../../../../src/chair/InChair";
import { firstName, isUnpaid, ms, nextStep, plural, services, untilWords } from "../../../../../src/chair/logic";
import { callUrl, Night, openUrl, SignedIn, smsUrl, useBack, useNow, useSlug, useViewer } from "../../../../../src/chair/parts";
import { clock, dayLabel, money, STATUS_LABEL, todayIn, inZone } from "../../../../../src/state/time";
import { Body, Button, Display, ErrorNote, LinkText, Load, Note, Screen, Sheet, SheetRow, Tally, TopBar } from "../../../../../src/ui/kit";

export default function Visit() {
  return <SignedIn><VisitGate /></SignedIn>;
}

function VisitGate() {
  const slug = useSlug();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useAppointment(slug, id);
  const back = useBack(slug);
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const solo = salon.kind === "solo";
  const a = q.data;
  if (!a) return <Screen header={<TopBar onBack={back} title="Visit" />}><Load q={q} rows={6}>{() => null}</Load></Screen>;
  const step = nextStep(a);
  const p = { slug, a, zone, onBack: back, solo };
  if (step === "answer") return <HomeRequest {...p} />;
  if (step === "arrive") return <OnTheWay {...p} />;
  if (step === "outside") return <Night><HomeSafe {...p} helpPhone={(salon.branch as { phone?: string }).phone || null} /></Night>;
  if (step === "finish") return <Night><InChair slug={slug} a={a} zone={zone} onBack={back} /></Night>;
  return <VisitCard {...p} />;
}

function VisitCard({ slug, a, zone, onBack }: { slug: string; a: Appointment; zone: string; onBack: () => void }) {
  const { shopSide } = useViewer(slug);
  const now = useNow(20_000);
  const act = useAppointmentAction(slug);
  const refresh = useRefresh(slug);
  const noShow = useSend<Appointment>(slug);
  const visits = useCard(slug, a.customer.id).data?.visits ?? 0;
  const [sheet, setSheet] = useState<"contact" | "noshow" | "cancel" | null>(null);
  const [noLink, setNoLink] = useState(false);
  const name = firstName(a.customer.name);
  const step = nextStep(a);
  const today = inZone(a.start, zone).toISODate() === todayIn(zone);
  const send = (action: string) => act.mutate({ id: a.id, action }, { onSuccess: () => { refresh(); setSheet(null); } });
  const pay = () => router.push(`/s/${slug}/checkout/${a.id}` as never);
  const cut = () => router.push(`/s/${slug}/chair/cut/${a.id}` as never);
  const call = (url: string) => { void openUrl(url).then((ok) => setNoLink(!ok)); };
  const close = () => { act.reset(); noShow.reset(); setNoLink(false); setSheet(null); };

  const footer = (
    <>
      {!sheet && <ErrorNote error={act.error} />}
      {step === "check_in" && today && <Button testID="visit-check-in" label={`Check in ${name}`} busy={act.isPending && !sheet} onPress={() => send("check-in")} />}
      {step === "start" && <Button testID="visit-start" label={`Start ${name}`} busy={act.isPending} onPress={() => send("start")} />}
      {step === "take" && <Button testID="visit-take" label={`Take ${money(a.totalMinor, a.currency)}`} onPress={pay} />}
      {a.payment && <Button testID="visit-save-cut" label="Save the cut" onPress={cut} />}
      {a.status === "booked" && (
        <View style={{ flexDirection: "row", gap: 10 }}>
          {!!a.customer.phone && <Button flex={1} kind="line" testID="visit-contact" label="Call or text" onPress={() => setSheet("contact")} />}
          {ms(a.start) <= now
            ? <Button flex={1} kind="stop" testID="visit-no-show" label="Did not show" onPress={() => setSheet("noshow")} />
            : <Button flex={1} kind="stop" testID="visit-cancel" label="Cancel visit" onPress={() => setSheet("cancel")} />}
        </View>
      )}
      {a.payment && <Button kind="line" testID="visit-receipt" label="See the receipt" onPress={pay} />}
    </>
  );
  const live = step !== null || a.payment !== null;

  return (
    <Screen header={<TopBar onBack={onBack} title={`${clock(a.start, zone)}, ${services(a)}`} />} footer={live ? footer : undefined}>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <Display testID="visit-name" style={{ flexShrink: 1 }}>{a.customer.name}</Display>
          {visits > 0 && visits <= 15 && <Tally count={visits} height={38} />}
        </View>
        <Body tone="muted">
          {a.status === "booked" ? `${today ? "" : `${dayLabel(a.start, zone)}, `}${untilWords(a.start, now, zone)}${a.confirmedAt ? ". Said yes" : ""}` : isUnpaid(a) ? "Done, not paid yet" : a.payment ? `Paid${a.payment.tipMinor ? `, with a ${money(a.payment.tipMinor, a.currency)} tip` : ""}` : STATUS_LABEL[a.status]}
          {shopSide ? `. With ${a.staff.name}` : ""}{a.guestOf ? `. Booked by ${a.guestOf}` : ""}
        </Body>
      </View>
      {!!a.note && <Note>Today: {a.note}</Note>}
      {a.feeMinor > 0 && <SheetRow first left="!" leftTone="alert" title="Fee for this visit" right={money(a.feeMinor, a.currency)} />}
      <CustomerCardView slug={slug} a={a} zone={zone} />
      <View>{a.items.map((i, n) => <SheetRow key={i.serviceId} first={n === 0} left={String(i.durationMin)} title={i.name} sub={plural(i.durationMin, "minute")} right={money(i.priceMinor, a.currency)} />)}</View>
      {step === "start" && !!a.customer.phone && <LinkText label="Call or text" onPress={() => setSheet("contact")} />}

      <Sheet open={sheet === "contact"} onClose={close} label="Call or text">
        <Display size={28}>{a.customer.name}</Display>
        <Body selectable size={20}>{a.customer.phone}</Body>
        <Button testID="visit-call" label={`Call ${name}`} onPress={() => call(callUrl(a.customer.phone!))} />
        <Button kind="line" testID="visit-text" label={`Text ${name}`} onPress={() => call(smsUrl(a.customer.phone!))} />
        {noLink && <Body tone="alert">This device cannot do that. Use the number above.</Body>}
      </Sheet>
      <Sheet open={sheet === "noshow"} onClose={close} label="Did not show">
        <Display size={28}>{name} did not show?</Display>
        <Body tone="muted">The visit is closed and counts as a no-show on the card.{shopSide ? "" : " If the shop charges a fee for this, it is added."}</Body>
        <ErrorNote error={act.error ?? noShow.error} />
        <Button kind="stop" testID="visit-no-show-yes" label="Did not show" busy={act.isPending} disabled={noShow.isPending} onPress={() => send("no-show")} />
        {shopSide && <Button kind="line" testID="visit-no-show-waive" label="Did not show, no fee" busy={noShow.isPending} disabled={act.isPending} onPress={() => noShow.mutate({ path: `appointments/${a.id}/no-show`, body: { waiveFee: true } }, { onSuccess: () => setSheet(null) })} />}
      </Sheet>
      <Sheet open={sheet === "cancel"} onClose={close} label="Cancel visit">
        <Display size={28}>Cancel this visit?</Display>
        <Body tone="muted">The time opens again for others. Tell {name} if you have not.</Body>
        <ErrorNote error={act.error} />
        <Button kind="stop" testID="visit-cancel-yes" label="Cancel the visit" busy={act.isPending} onPress={() => send("cancel")} />
        <Button kind="line" label="Keep it" onPress={close} />
      </Sheet>
    </Screen>
  );
}
