import type { LinePlace, LineStatus } from "@strop/domain";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useChairsNow, useLine, useLineAction, usePriceList } from "../../../src/api/customer";
import { useSignedIn } from "../../../src/api/hooks";
import { BigTime, ErrorLine, goBack, Night, openMaps, Pair, signIn, useNow, useShop, Wait } from "../../../src/customer/bits";
import { nth } from "../../../src/i18n/customer";
import { useDraft } from "../../../src/state/draft";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { Body, Button, Display, Icon, Note, Num, Radio, RowArrow, Screen, Section, Segmented, SheetRow, TopBar } from "../../../src/ui/kit";

export default function Line() {
  const { slug, salon } = useShop();
  const q = useLine(slug);
  // The answer to "leave" stays on screen, though the line itself no longer lists us.
  const [ended, setEnded] = useState<LinePlace | null>(null);
  const back = goBack(`/s/${slug}`);
  if (!q.data) return <Screen header={<TopBar title={salon.name} onBack={back} />}><Wait q={q} rows={5}>{() => null}</Wait></Screen>;
  const mine = q.data.mine;
  if (mine && ["waiting", "arrived"].includes(mine.status)) return <Night><InLine me={mine} back={back} stale={q.error ? new Date(q.dataUpdatedAt).toISOString() : null} onEnd={setEnded} /></Night>;
  if (mine?.status === "seated" || mine?.status === "skipped") return <Ended me={mine} back={back} again={mine.status === "skipped" ? () => setEnded(null) : undefined} line={q.data} />;
  if (ended) return <Ended me={ended} back={back} again={() => setEnded(null)} line={q.data} />;
  return <Join line={q.data} back={back} />;
}

function Join({ line, back }: { line: LineStatus; back: () => void }) {
  const { slug, salon, f, w } = useShop();
  const signedIn = useSignedIn();
  const now = useNow();
  const { services, staff, total } = usePriceList(slug);
  const { draft, update } = useDraft();
  const act = useLineAction(slug);
  const [chair, setChair] = useState("any");
  const list = (services.data ?? []).filter((s) => s.kind === "main" || s.bookableAlone);
  const service = list.find((s) => draft.serviceIds[0] === s.id) ?? list[0];
  const ids = service ? [service.id] : [];
  const can = (id: string) => !!staff.data?.find((s) => s.id === id)?.serviceIds.includes(service?.id ?? "");
  const chairs = line.byStaff.filter((s) => can(s.staffId));
  const who = chair !== "any" && chairs.some((s) => s.staffId === chair) ? chair : "any";
  const wait = who === "any" ? line.waitMin : (chairs.find((s) => s.staffId === who)?.waitMin ?? line.waitMin);
  const ahead = who === "any" ? line.ahead : (chairs.find((s) => s.staffId === who)?.ahead ?? line.ahead);
  const at = (min: number) => f.clock(new Date(now + min * 60_000).toISOString());
  const p = total(ids, who);
  const price = p ? (p.min === p.max ? f.money(p.min, salon.currency) : w.from(f.money(p.min, salon.currency))) : undefined;
  if (!line.open) {
    return (
      <Screen header={<TopBar title={salon.name} onBack={back} />}>
        <Display testID="line-closed">{w.lineClosed}</Display>
        <Body tone="muted" size={17}>{f.language === "en" && line.closedReason ? line.closedReason : w.lineClosedText}</Body>
        <Button label={w.bookChair} onPress={() => router.replace(`/s/${slug}/book`)} testID="book-a-chair" />
      </Screen>
    );
  }
  return (
    <Screen header={<TopBar title={salon.name} onBack={back} />} footer={
      <>
        <ErrorLine error={act.error} />
        <Button label={w.holdPlace} right={price} disabled={!service} busy={act.isPending} testID="line-join" onPress={() => (signedIn ? act.mutate({ join: { serviceIds: ids, staff: who } }) : signIn(`/s/${slug}/line`))} />
      </>
    }>
      <Display>{w.joinLine}</Display>
      <View style={{ flexDirection: "row", columnGap: 40, rowGap: 12, flexWrap: "wrap" }}>
        <View>{/* Past an hour and a half nobody counts minutes: say when. */}
          <BigTime size={110} testID="line-wait">{wait === null ? "–" : wait > 90 ? at(wait) : String(wait)}</BigTime><Body>{wait !== null && wait > 90 ? w.aboutThen(w.span(wait)) : w.minutesAbout}</Body></View>
        <View><BigTime size={110} testID="line-ahead">{String(ahead)}</BigTime><Body>{w.peopleAhead(ahead)}</Body></View>
      </View>
      {list.length > 0 && list.length <= 3 && !f.rtl ? <Segmented label={w.services} items={list.map((s) => ({ key: s.id, label: s.name }))} value={service?.id ?? ""} onChange={(id) => update({ serviceIds: [id] })} />
        : <View accessibilityRole="radiogroup">{list.map((s, i) => <SheetRow key={s.id} first={i === 0} minHeight={52} lead={40} role="radio" selected={s.id === service?.id} left={<Radio on={s.id === service?.id} />} title={s.name} right={w.min(s.durationMin)} onPress={() => update({ serviceIds: [s.id] })} testID={`line-service-${s.id}`} />)}</View>}
      <Section title={w.whoseChair}>
        <View accessibilityRole="radiogroup" accessibilityLabel={w.whoseChair}>
          <SheetRow first role="radio" selected={who === "any"} testID="line-any" left={line.waitMin === null ? "–" : at(line.waitMin)} title={w.firstFree} sub={w.aheadOf(line.ahead)} right={<Radio on={who === "any"} />} onPress={() => setChair("any")} />
          {chairs.map((s) => <SheetRow key={s.staffId} role="radio" selected={who === s.staffId} testID={`line-${s.staffId}`} left={at(s.waitMin)} title={s.name} sub={w.aheadOf(s.ahead)} right={<Radio on={who === s.staffId} />} onPress={() => setChair(s.staffId)} />)}
        </View>
      </Section>
      <Note>{w.waitAnywhere}</Note>
    </Screen>
  );
}

function InLine({ me, back, stale, onEnd }: { me: LinePlace; back: () => void; stale: string | null; onEnd: (p: LinePlace) => void }) {
  const { slug, salon, f, w } = useShop();
  const t = useTheme();
  const act = useLineAction(slug);
  const [leaving, setLeaving] = useState(false);
  const chairs = useChairsNow(slug, true).data?.chairs ?? [];
  // The chair he is most likely to get: his barber's, or the one that opens first.
  const next = chairs.filter((c) => c.state === "busy" && c.endsAt && (!me.staff || c.staffId === me.staff.id)).sort((a, b) => a.endsAt!.localeCompare(b.endsAt!))[0];
  const strokes = Math.min(me.ahead, 12);
  const go = (action: "arrive" | "leave" | "let-one-go") => act.mutate({ id: me.id, action }, { onSuccess: (p) => action === "leave" && onEnd(p) });
  return (
    <Screen header={<TopBar title={salon.name} onBack={back} />} footer={
      leaving ? (
        <>
          <Body weight="semi">{w.leaveQ}</Body>
          <Button label={w.stay} onPress={() => setLeaving(false)} testID="line-stay" />
          <Button kind="stop" label={w.leaveLine} busy={act.isPending} onPress={() => go("leave")} testID="line-leave-yes" />
        </>
      ) : (
        <>
          <ErrorLine error={act.error} />
          {me.status === "arrived" ? <Note>{w.atDoorDone}</Note> : <Button label={w.amAtDoor} busy={act.isPending} onPress={() => go("arrive")} testID="line-arrive" />}
          <Pair>
            <Button flex={1} kind="line" label={w.letOne} disabled={act.isPending} onPress={() => go("let-one-go")} testID="line-let-one-go" />
            <Button flex={1} kind="line" label={w.leaveLine} onPress={() => setLeaving(true)} testID="line-leave" />
          </Pair>
        </>
      )
    }>
      {stale && <Note>{w.noConnection(f.clockM(stale))}</Note>}
      <View style={{ gap: 4 }}>
        <BigTime size={150} testID="line-position">{f.language === "en" ? nth(me.position) : String(me.position)}</BigTime>
        <Display size={30} testID="line-status">{w.inLine(me.waitMin)}</Display>
      </View>
      <View style={{ gap: 12 }}>
        <View aria-hidden style={{ flexDirection: "row", alignItems: "flex-end", gap: 10, height: 96 }}>
          {Array.from({ length: strokes }, (_, i) => <View key={i} style={{ width: 24, flexShrink: 1, height: 74, backgroundColor: t.ink }} />)}
          <View style={{ width: 24, height: 96, backgroundColor: t.accent }} />
        </View>
        <Body size={15} tone="muted">{w.brightYou}</Body>
      </View>
      <View>
        <SheetRow first left={f.clock(me.expectedAt)} title={w.expectedTitle} sub={`${me.services}. ${me.staff?.name ?? w.firstFree}`} right={f.money(me.priceMinor, salon.currency)} />
        {next && <SheetRow left={<Num size={26}>{next.name.charAt(0)}</Num>} title={next.name} sub={w.lineSub(w.inTheChair, w.range("", f.clock(next.endsAt!)).trim())} />}
        {!!salon.branch.address && <SheetRow testID="line-maps" left={<Icon name="pin" />} title={salon.branch.address} sub={w.openMaps} right={<RowArrow />} onPress={() => openMaps(`${salon.name}, ${salon.branch.address}`)} />}
      </View>
    </Screen>
  );
}

function Ended({ me, back, again, line }: { me: LinePlace; back: () => void; again?: () => void; line: LineStatus }) {
  const { slug, salon, w } = useShop();
  const [joining, setJoining] = useState(false);
  if (joining) return <Join line={{ ...line, mine: null }} back={back} />;
  const [title, text] = me.status === "seated" ? [w.seated(me.staff?.name ?? salon.name), w.seatedText] : me.status === "skipped" ? [w.skipped, w.skippedText] : [w.leftLine, ""];
  return (
    <Screen header={<TopBar title={salon.name} onBack={back} />}>
      <View style={{ flex: 1, justifyContent: "center", gap: 12 }}><Display size={44} testID="line-ended">{title}</Display>{!!text && <Body size={17} tone="muted">{text}</Body>}</View>
      {me.status === "seated" && me.appointmentId ? <Button label={w.seeVisit} onPress={() => router.replace(`/s/${slug}/visit/${me.appointmentId}`)} testID="line-visit" />
        : <><Button label={w.backTo(salon.name)} onPress={() => router.replace(`/s/${slug}`)} testID="back-home" />{again && <Button kind="line" label={w.joinAgain} onPress={() => { again(); setJoining(true); }} testID="line-again" />}</>}
    </Screen>
  );
}
