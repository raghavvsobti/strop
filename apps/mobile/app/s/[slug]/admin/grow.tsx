import type { Gaps, Pack } from "@strop/domain";
import { DateTime } from "luxon";
import { useState } from "react";
import { View } from "react-native";
import { type OutreachResult, useDue, useGaps, useHeat, usePacks, useWrite } from "../../../../src/api/console";
import { useManageServices, useServices } from "../../../../src/api/hooks";
import { Page, useConsole } from "../../../../src/console/frame";
import { Check, Form, fromMinor, HeatStrokes, Input, LONG_DAYS, plural, QUIET, Row, sayTime, StepButton, toInt, toMinor } from "../../../../src/console/parts";
import { clock, money, todayIn } from "../../../../src/state/time";
import { Body, Button, Display, Empty, ErrorNote, Load, Note, Num, Section, Segmented, Sheet, SheetRow } from "../../../../src/ui/kit";

const AUDIENCE = { due: ["Regulars who are due", "Past their usual gap"], waitlist: ["On the waitlist", "They asked for this day"], lapsed: ["Not seen for a while", "Used to come, then stopped"] } as const;

export default function GrowPage() {
  const { slug, can, zone, wide } = useConsole();
  const [weeks, setWeeks] = useState<"4" | "1">("4");
  const heat = useHeat(slug, Number(weeks), can("reports"));
  const due = useDue(slug, can("outreach"));
  const [date, setDate] = useState(todayIn(zone));
  const gaps = useGaps(slug, date, can("outreach"));
  const [write, setWrite] = useState(false);
  const day = DateTime.fromISO(date);
  const dayName = date === todayIn(zone) ? "today" : day.toFormat("cccc d LLLL");
  const quietest = heat.data?.days.flatMap((d) => d.fill.map((f, i) => ({ f, day: d.weekday, hour: heat.data!.hours[i]! }))).filter((x): x is { f: number; day: number; hour: number } => x.f !== null && x.f < QUIET).sort((a, b) => a.f - b.f) ?? [];
  return (
    <Page title={can("reports") ? "Quiet hours" : "Grow"} actions={can("reports") ? <View style={{ width: 280 }}><Segmented label="Time" items={[{ key: "4", label: "Last 4 weeks" }, { key: "1", label: "This week" }]} value={weeks} onChange={setWeeks} /></View> : undefined}>
      {can("reports") && (
        <Load q={heat} rows={6}>{(h) => h.days.every((d) => d.fill.every((f) => f === null)) ? <Empty title="No open hours yet" text="Set opening hours and take a few bookings. The quiet hours show here." /> : (
          <>
            <Body tone="muted">Five strokes is a full hour. Colored hours are the ones to fill{quietest[0] ? `. The quietest is ${LONG_DAYS[quietest[0].day - 1]} at ${sayTime(`${quietest[0].hour}:00`)}` : ""}.</Body>
            <HeatStrokes hours={h.hours} days={h.days} />
          </>
        )}</Load>
      )}
      {can("outreach") && (
        <Row basis={340} gap={40}>
          <Section title="Empty chairs" action={<View style={{ flexDirection: "row", gap: 6 }}><StepButton to="back" label="The day before" disabled={date <= todayIn(zone)} onPress={() => setDate(day.minus({ days: 1 }).toISODate()!)} /><StepButton testID="grow-next-day" to="next" label="The day after" onPress={() => setDate(day.plus({ days: 1 }).toISODate()!)} /></View>}>
            <Load q={gaps}>{(g) => (
              <View style={{ gap: 14 }}>
                <Body tone="muted">{g.emptyMin ? `${Math.floor(g.emptyMin / 60)} h ${g.emptyMin % 60} min empty ${date === todayIn(zone) ? "today" : `on ${dayName}`}.` : `No empty time ${date === todayIn(zone) ? "left today" : `on ${dayName}`}.`}</Body>
                {g.chairs.some((c) => c.gaps.length) && <View>{g.chairs.filter((c) => c.gaps.length).map((c, i) => <SheetRow key={c.staffId} first={i === 0} left={String(c.gaps.length)} title={c.name} sub={c.gaps.map((x) => `${clock(x.start, zone)} to ${clock(x.end, zone)}`).join(", ")} />)}</View>}
                <View style={{ alignSelf: "flex-start" }}><Button small testID="grow-write" label="Write to customers" onPress={() => setWrite(true)} /></View>
                {write && <Outreach g={g} dayName={dayName} onClose={() => setWrite(false)} />}
              </View>
            )}</Load>
          </Section>
          <Section title="Who is due" action={due.data ? <Num size={28}>{due.data.length}</Num> : undefined}>
            <Load q={due}>{(list) => list.length === 0 ? <Body tone="muted">Nobody is past his usual gap. Regulars show here when they are.</Body> : (
              <View>{list.slice(0, wide ? 10 : 6).map((d, i) => <SheetRow key={d.customerId} first={i === 0} left={`${d.weeksSince} wk`} title={d.name} sub={`Usually every ${plural(d.usualWeeks, "week")}${d.canText ? "" : ". Has not turned on texts"}`} />)}
                {list.length > (wide ? 10 : 6) && <Body tone="muted" style={{ paddingTop: 10 }}>And {list.length - (wide ? 10 : 6)} more.</Body>}</View>
            )}</Load>
          </Section>
        </Row>
      )}
      <Packs />
    </Page>
  );
}

function Outreach({ g, dayName, onClose }: { g: Gaps; dayName: string; onClose: () => void }) {
  const { slug } = useConsole();
  const [who, setWho] = useState(g.audience.filter((a) => a.canText > 0).map((a) => a.key));
  const [text, setText] = useState(g.suggestedText);
  const check = useWrite<OutreachResult>(slug, []);
  const send = useWrite<OutreachResult>(slug, ["due", "gaps"]);
  const body = (preview: boolean) => ({ path: "outreach", method: "POST" as const, body: { date: g.date, audiences: who, text: text.trim(), preview } });
  const p = check.data;
  const edit = (fn: () => void) => { fn(); check.reset(); send.reset(); };
  if (send.data) return <Sheet open onClose={onClose} label="Sent"><Display size={30}>Sent to {plural(send.data.sent, "person", "people")}</Display><Body tone="muted">Their bookings land on the day sheet.</Body><Button label="Done" onPress={onClose} /></Sheet>;
  return (
    <Sheet open onClose={onClose} label="Write to customers">
      <Display size={28}>Fill {dayName}</Display>
      <View>{g.audience.map((a) => <Check key={a.key} testID={`grow-who-${a.key}`} label={AUDIENCE[a.key][0]} sub={`${AUDIENCE[a.key][1]}. ${a.count} in all, ${a.canText} can get a text`} on={who.includes(a.key)} disabled={!a.canText} onChange={(v) => edit(() => setWho(v ? [...who, a.key] : who.filter((x) => x !== a.key)))} />)}</View>
      <Input testID="grow-text" label="Message" multiline maxLength={300} value={text} onChangeText={(v) => edit(() => setText(v))} hint={`${text.length} of 300`} />
      <Body size={14} tone="muted">Only people who said yes to texts, and never more than 2 in 30 days.</Body>
      {p && <Note>{plural(p.willSend, "person", "people")} will get it. Left out: {p.skipped.noConsent} without a yes to texts, {p.skipped.tooSoon} texted lately, {p.skipped.noPhone} without a number.</Note>}
      <ErrorNote error={check.error ?? send.error} />
      {p && p.willSend > 0 ? <Button testID="grow-send" label={`Send to ${plural(p.willSend, "person", "people")}`} busy={send.isPending} onPress={() => send.mutate(body(false))} />
        : <Button testID="grow-check" label="See who gets it" busy={check.isPending} disabled={!who.length || !text.trim()} onPress={() => check.mutate(body(true))} />}
    </Sheet>
  );
}

function Packs() {
  const { slug, can, currency } = useConsole();
  const packs = usePacks(slug);
  const [edit, setEdit] = useState<Pack | "new" | null>(null);
  return (
    <Section title="Packs" action={can("prices") ? <Button small kind="line" testID="pack-add" label="Add a pack" onPress={() => setEdit("new")} /> : undefined}>
      <Body tone="muted">Visits paid ahead, at a lower price. The money comes in the day the pack is sold.</Body>
      <Load q={packs}>{(list) => list.length === 0 ? <Body tone="muted">No packs yet.</Body> : (
        <View>{list.map((p, i) => <SheetRow key={p.id} first={i === 0} testID={`pack-${i}`} left={String(p.visits)} title={p.active ? p.name : `${p.name}, not sold now`} tone={p.active ? undefined : "muted"} sub={`${p.serviceName}, good for ${p.validDays} days. One by one ${money(p.insteadOfMinor, currency)}`} right={money(p.priceMinor, currency)} onPress={can("prices") ? () => setEdit(p) : undefined} />)}</View>
      )}</Load>
      {edit && <PackSheet pack={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </Section>
  );
}
function PackSheet({ pack, onClose }: { pack: Pack | null; onClose: () => void }) {
  const { slug, currency, manager } = useConsole();
  const pub = useServices(slug);
  const all = useManageServices(slug);
  const services = (manager ? all.data?.services.filter((s) => s.active) : undefined) ?? pub.data ?? [];
  const save = useWrite(slug, ["packs"]);
  const [f, setF] = useState({ name: pack?.name ?? "", serviceId: pack?.serviceId ?? "", visits: String(pack?.visits ?? 5), price: pack ? fromMinor(pack.priceMinor, currency) : "", days: String(pack?.validDays ?? 365), active: pack?.active ?? true });
  const visits = toInt(f.visits), price = toMinor(f.price, currency), days = toInt(f.days);
  const service = services.find((s) => s.id === f.serviceId);
  const instead = service && visits ? service.priceMinor * visits : null;
  const off = !f.name.trim() || !f.serviceId || !visits || price === null || !days || save.isPending;
  const go = () => save.mutate({ path: pack ? `packs/${pack.id}` : "packs", method: pack ? "PATCH" : "POST", body: { name: f.name.trim(), serviceId: f.serviceId, visits, priceMinor: price, validDays: days, ...(pack ? { active: f.active } : {}) } }, { onSuccess: onClose });
  return (
    <Sheet open onClose={onClose} label="Pack">
      <Display size={28}>{pack ? pack.name : "New pack"}</Display>
      <Form onSubmit={go} disabled={off}>
        <Input testID="pack-name" label="Name" value={f.name} onChangeText={(name) => setF({ ...f, name })} maxLength={60} />
        <View accessibilityRole="radiogroup" accessibilityLabel="What each visit covers">{services.map((s, i) => <SheetRow key={s.id} first={i === 0} lead={0} minHeight={48} role="radio" selected={s.id === f.serviceId} title={s.name} right={money(s.priceMinor, currency)} testID={`pack-service-${i}`} onPress={() => setF({ ...f, serviceId: s.id })} />)}</View>
        <Row basis={110}>
          <Input testID="pack-visits" label="Visits" inputMode="numeric" value={f.visits} onChangeText={(v) => setF({ ...f, visits: v })} />
          <Input testID="pack-price" label={`Price, ${currency}`} inputMode="decimal" value={f.price} onChangeText={(v) => setF({ ...f, price: v })} />
          <Input testID="pack-days" label="Good for, days" inputMode="numeric" value={f.days} onChangeText={(v) => setF({ ...f, days: v })} />
        </Row>
        {instead !== null && price !== null && <Note tone={price >= instead ? "alert" : undefined}>{price < instead ? `One by one it is ${money(instead, currency)}. The customer saves ${money(instead - price, currency)}.` : `One by one it is ${money(instead, currency)}, so this pack saves nothing.`}</Note>}
        {pack && <Check testID="pack-active" label="On sale" on={f.active} onChange={(active) => setF({ ...f, active })} />}
      </Form>
      <ErrorNote error={save.error} />
      <Button testID="pack-save" label="Save" busy={save.isPending} disabled={off && !save.isPending} onPress={go} />
    </Sheet>
  );
}
