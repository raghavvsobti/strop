import { settle } from "@strop/domain";
import { useState } from "react";
import { View } from "react-native";
import { useCard, useMyChair, useRefresh, useSend } from "../api/chair";
import type { Appointment } from "../api/client";
import { useAppointmentAction, usePolicies } from "../api/hooks";
import { clock, inZone, money } from "../state/time";
import { Body, Button, Display, ErrorNote, Note, Num, RowArrow, Screen, Section, Sheet, SheetRow, TopBar, TotalLine } from "../ui/kit";
import { CustomerCardView } from "./CardParts";
import { endsAt, firstName, minutesOf, ms, plural, services, untilWords } from "./logic";
import { callUrl, openMaps, openUrl, SmallLink, smsUrl, useNow } from "./parts";

interface P { slug: string; a: Appointment; zone: string; onBack: () => void; solo: boolean }
const lineOf = (a: Appointment) => [a.address?.line1, a.address?.city].filter(Boolean).join(", ");
const notesOf = (a: Appointment) => (a.address as { notes?: string } | null)?.notes ?? "";

/** What the barber makes on a home visit, when the shop's rule is one we can state. Null means: do not guess. */
function useHomeShare(slug: string, a: Appointment, solo: boolean): { minor: number; words: string } | null {
  const q = usePolicies(slug);
  const chair = useMyChair(slug);
  if (solo) return { minor: a.totalMinor, words: "You keep all of it. Tips are yours too." };
  const me = q.data?.staff.find((s) => s.id === a.staff.id);
  // On rent or a day wage the home share does not apply, so say only the total.
  if (!me || chair.data?.deal !== "share") return null;
  const { barberMinor } = settle({ place: "home", servicesMinor: a.servicesMinor, calloutFeeMinor: a.calloutFeeMinor, tipMinor: 0, commissionBps: me.commissionBps, collectedBy: "salon", policy: me.effective });
  const rule = me.effective["home.salonShare"];
  const what = me.effective["home.shareBase"] === "service" ? "the services" : "the services and the visit fee";
  const tips = me.effective["home.tips"] === "barber" ? " Tips are all yours." : "";
  const words = rule.kind === "none" ? "The shop takes nothing."
    : rule.kind === "percent" ? `The shop keeps ${rule.bps / 100}% of ${what}.`
    : rule.kind === "fixed" ? `The shop keeps ${money(rule.amountMinor, a.currency)}.`
    : `You get ${me.commissionBps / 100}% of ${what}.`;
  return { minor: barberMinor, words: words + tips };
}

export function HomeRequest({ slug, a, zone, onBack, solo }: P) {
  const act = useAppointmentAction(slug);
  const refresh = useRefresh(slug);
  const share = useHomeShare(slug, a, solo);
  const home = useMyChair(slug).data?.home;
  const now = useNow(15_000);
  const left = a.respondBy ? Math.ceil((ms(a.respondBy) - now) / 60_000) : null;
  const gone = left !== null && left <= 0;
  const [sent, setSent] = useState<string | null>(null);
  const send = (action: "accept" | "decline") => { setSent(action); act.mutate({ id: a.id, action }, { onSettled: () => refresh(), onSuccess: () => { if (action === "decline") onBack(); } }); };
  return (
    <Screen header={<TopBar onBack={onBack} title="Home visit request" />}
      footer={gone ? <Body tone="muted">The time to answer has passed. The request was released.</Body> : (
        <>
          <ErrorNote error={act.error} />
          <Button testID="home-accept" label={`Accept ${clock(a.start, zone)}`} busy={act.isPending && sent === "accept"} disabled={act.isPending} onPress={() => send("accept")} />
          <Button testID="home-decline" kind="line" label="Decline" busy={act.isPending && sent === "decline"} disabled={act.isPending} onPress={() => send("decline")} />
          {left !== null && <Body size={14} tone="muted" style={{ textAlign: "center" }}>Answer within {plural(left, "minute")}</Body>}
        </>
      )}>
      <Display>{firstName(a.customer.name)} wants you at home</Display>
      <View style={{ gap: 4 }}><Num size={84}>{clock(a.start, zone)}</Num><Body size={17}>{inZone(a.start, zone).toFormat("cccc d LLLL, h:mm a")}</Body></View>
      <View>
        <SheetRow first left="At" title={a.address?.area ?? "Address after you accept"} sub={a.address?.area ? "The full address shows after you accept" : home ? `Inside your ${home.radiusKm} km` : undefined} />
        {a.items.map((i) => <SheetRow key={i.serviceId} left={String(i.durationMin)} title={i.name} sub={plural(i.durationMin, "minute")} right={money(i.priceMinor, a.currency)} />)}
        {a.calloutFeeMinor > 0 && <SheetRow left="+" title="Home visit fee" right={money(a.calloutFeeMinor, a.currency)} />}
      </View>
      {!!a.note && <Note>{a.note}</Note>}
      {share ? <View style={{ gap: 12 }}><TotalLine testID="home-earn" label="You earn" value={money(share.minor, a.currency)} /><Body size={15} tone="muted">{share.words}</Body></View> : <TotalLine label="Total" value={money(a.totalMinor, a.currency)} />}
    </Screen>
  );
}

export function OnTheWay({ slug, a, zone, onBack }: P) {
  const send = useSend<Appointment>(slug);
  const act = useAppointmentAction(slug);
  const refresh = useRefresh(slug);
  const travel = useMyChair(slug).data?.home?.travelMin;
  const now = useNow(15_000);
  const [ask, setAsk] = useState(false);
  const [card, setCard] = useState(false);
  const [noLink, setNoLink] = useState(false);
  const name = firstName(a.customer.name);
  const open = (r: Promise<boolean> | undefined) => { void r?.then((ok) => setNoLink(!ok)); };
  const soon = ms(a.start) - now < 6 * 3_600_000;
  const late = now > ms(a.start);
  return (
    <Screen header={<TopBar onBack={onBack} title={`${a.customer.name}, ${services(a)}`} right={<SmallLink label="Card" onPress={() => setCard(true)} />} />}
      footer={
        <>
          <ErrorNote error={send.error} />
          {soon && <Button testID="home-arrived" label="I have arrived" busy={send.isPending} onPress={() => send.mutate({ path: `appointments/${a.id}/inside` })} />}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Button flex={1} kind={soon ? "line" : "primary"} testID="home-directions" label="Directions" onPress={() => open(openMaps(a.address))} />
            {!!a.customer.phone && <Button flex={1} kind="line" testID="home-call" label={`Call ${name}`} onPress={() => open(openUrl(callUrl(a.customer.phone!)))} />}
          </View>
        </>
      }>
      <View style={{ gap: 6 }}>
        <Num size={108}>{clock(a.start, zone)}</Num>
        <Body size={17} tone={late ? "alert" : "muted"}>{inZone(a.start, zone).toFormat("cccc d LLLL")}, {untilWords(a.start, now, zone)}.</Body>
      </View>
      <View>
        <SheetRow first testID="home-address" left="At" title={lineOf(a) || "No address"} sub={notesOf(a) || "Opens in maps"} right={<RowArrow />} onPress={() => open(openMaps(a.address))} />
        {travel ? <SheetRow left={clock(new Date(ms(a.start) - travel * 60_000).toISOString(), zone)} title="Leave by" sub={`You keep ${plural(travel, "minute")} for the way`} /> : null}
        <SheetRow left={String(minutesOf(a))} title={services(a)} right={money(a.totalMinor, a.currency)} />
      </View>
      {!!a.note && <Note>{a.note}</Note>}
      {noLink && <Body tone="alert">This phone could not open that. The address is {lineOf(a)}{a.customer.phone ? `, the number is ${a.customer.phone}` : ""}.</Body>}
      {!!a.customer.phone && <Button small kind="quiet" testID="home-text" label={`Text ${name}`} onPress={() => open(openUrl(smsUrl(a.customer.phone!)))} />}
      {late && <Button small kind="stop" testID="visit-no-show" label={`${name} is not there`} onPress={() => setAsk(true)} />}
      <Sheet open={ask} onClose={() => setAsk(false)} label="Did not show">
        <Display size={28}>Nobody at the door?</Display>
        <Body tone="muted">The visit is marked as not shown and your time opens again. Call first if you have not.</Body>
        <ErrorNote error={act.error} />
        <Button kind="stop" testID="visit-no-show-yes" label={`${name} did not show`} busy={act.isPending} onPress={() => act.mutate({ id: a.id, action: "no-show" }, { onSuccess: () => { refresh(); setAsk(false); onBack(); } })} />
      </Sheet>
      <Sheet open={card} onClose={() => setCard(false)} label="Customer card"><CustomerCardView slug={slug} a={a} zone={zone} /><Button kind="line" label="Close" onPress={() => setCard(false)} /></Sheet>
    </Screen>
  );
}

/** While inside somebody's home: when he went in, when he should be out, and a way to get help. */
export function HomeSafe({ slug, a, zone, onBack, solo, helpPhone }: P & { helpPhone: string | null }) {
  const send = useSend<Appointment>(slug);
  const visits = useCard(slug, a.customer.id).data?.visits;
  const now = useNow(15_000);
  const [noLink, setNoLink] = useState(false);
  const [help, setHelp] = useState(false);
  const due = Math.max(endsAt(a), ms(a.arrivedAt!) + minutesOf(a) * 60_000);
  const over = now > due;
  const since = clock(a.arrivedAt!, zone);
  const by = clock(new Date(due).toISOString(), zone);
  const call = (n: string) => { void openUrl(callUrl(n)).then((ok) => setNoLink(!ok)); };
  return (
    <Screen header={<TopBar onBack={onBack} title={`${a.customer.name}, ${a.address?.line1 ?? "home visit"}`} />}
      footer={
        <>
          <ErrorNote error={send.error} />
          <Button testID="home-outside" label="Done, I am outside" busy={send.isPending} onPress={() => send.mutate({ path: `appointments/${a.id}/outside` })} />
          <Button kind="stop" testID="home-help" label="Call for help" onPress={() => setHelp(true)} />
        </>
      }>
      <View style={{ flexGrow: 1, justifyContent: "center", gap: 12 }}>
        <Num size={124}>{since}</Num>
        <Display size={32}>Inside since {since}</Display>
        <Body size={17} tone={over ? "alert" : "muted"}>{over ? `You were due out at ${by}. Press the button when you are outside.` : solo ? `You should be out by ${by}.` : `The shop can see that you are inside until ${by}.`}</Body>
      </View>
      <Section title="This visit"><View>
        <SheetRow first left={by} title="Time to be outside" sub={solo ? "Press the button when you leave" : "After that the shop sees that you are late out"} />
        {visits !== undefined && <SheetRow left={String(visits)} title={visits === 1 ? "Visit with you or the shop" : "Visits with you or the shop"} sub={visits === 0 ? "First time" : undefined} />}
      </View></Section>
      <Sheet open={help} onClose={() => setHelp(false)} label="Call for help">
        <Display size={28}>Who should we call?</Display>
        <Button kind="stop" testID="home-help-emergency" label="Emergency services" onPress={() => call(emergencyFor(zone))} right={emergencyFor(zone)} />
        {helpPhone && <Button kind="line" testID="home-help-shop" label="The shop" onPress={() => call(helpPhone)} />}
        {noLink && <Body tone="alert">This device cannot make calls. Use another phone.</Body>}
      </Sheet>
    </Screen>
  );
}

/** 911 in the Americas that use it, 999 in the Gulf and UK, 112 elsewhere. Every GSM phone routes 112 to the local service. */
function emergencyFor(zone: string) {
  if (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Mexico_City|Indiana|Kentucky)|^Pacific\/Honolulu/.test(zone)) return "911";
  if (/^(Asia\/(Dubai|Bahrain|Qatar|Riyadh)|Europe\/London)$/.test(zone)) return "999";
  return "112";
}
