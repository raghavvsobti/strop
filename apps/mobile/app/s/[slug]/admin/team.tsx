import { router } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { Scorecard, Team, TeamMember } from "../../../../src/api/client";
import { useTimeOff, useWrite } from "../../../../src/api/console";
import { useEvaluation, useManageServices, useTeam } from "../../../../src/api/hooks";
import { Page, useConsole } from "../../../../src/console/frame";
import { cleanPhone, Confirm, Form, HHMM, Input, padTime, percent, Picks, plural, Row, sayTime, toInt, WEEKDAYS } from "../../../../src/console/parts";
import { money, todayIn } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { Body, Button, Display, Empty, ErrorNote, Initial, Load, MoneyLine, Note, Num, RateMark, Section, Segmented, Sheet, SheetRow } from "../../../../src/ui/kit";

const REFRESH = ["team", "staff", "evaluation", "calendar", "availability", "deals", "profile", "access"];

export default function TeamPage() {
  const { slug, zone, salon, can } = useConsole();
  const [span, setSpan] = useState<"7" | "30" | "90">("30");
  const [edit, setEdit] = useState<TeamMember | "new" | null>(null);
  return (
    <Page title="Team" actions={
      <>
        {can("evaluation") && <View style={{ width: 300 }}><Segmented label="Time" items={[{ key: "7", label: "7 days" }, { key: "30", label: "30 days" }, { key: "90", label: "90 days" }]} value={span} onChange={setSpan} /></View>}
        {can("team") && salon.kind === "salon" && <Button small testID="team-invite" label="Add a barber" onPress={() => setEdit("new")} />}
      </>
    }>
      {can("evaluation") && <Cards days={Number(span)} today={todayIn(zone)} />}
      {can("team") && <><Away /><People onEdit={setEdit} /></>}
      {edit && <BarberSheet who={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

function Cards({ days, today }: { days: number; today: string }) {
  const { slug } = useConsole();
  const ev = useEvaluation(slug, DateTime.fromISO(today).minus({ days: days - 1 }).toISODate()!, today);
  return (
    <Load q={ev} rows={6}>{(e) => {
      const s = e.salonMedian;
      const middle = [s.ratingCut !== null && `cut ${s.ratingCut.toFixed(1)}`, s.ratingBeard !== null && `beard ${s.ratingBeard.toFixed(1)}`, s.returningRate !== null && `returning ${percent(s.returningRate)}`, s.utilization !== null && `chair booked ${percent(s.utilization)}`].filter(Boolean).join(", ");
      if (!e.staff.length) return <Empty title="No barbers yet" text="Add the first one to see how his chair does." />;
      return (
        <>
          {!!middle && <Body tone="muted" style={{ maxWidth: 740 }}>Salon middle: {middle}. No ranking, since a full chair and a loved chair are different strengths.</Body>}
          <Row basis={380} gap={20}>{e.staff.map((c) => <Card key={c.staffId} c={c} days={days} />)}</Row>
        </>
      );
    }}</Load>
  );
}
function Card({ c, days }: { c: Scorecard; days: number }) {
  const { slug, currency } = useConsole();
  const t = useTheme();
  return (
    <Pressable testID={`team-card-${c.name.toLowerCase()}`} accessibilityRole="link" accessibilityLabel={`${c.name}, ${plural(c.visits, "visit")}, ${money(c.incomeMinor, currency)}. Open his page`} onPress={() => router.push(`/s/${slug}/admin/team/${c.staffId}`)}
      style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => ({ backgroundColor: hovered || pressed ? t.raised : t.surface, borderRadius: Math.min(t.radius, 24), padding: 20, gap: 14 })}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <Initial name={c.name} size={60} />
        <View style={{ flex: 1, minWidth: 0 }}><Body size={24} weight="semi" style={{ lineHeight: 30 }}>{c.name}</Body><Body size={15} tone="muted">{plural(c.visits, "visit")}, {days} days</Body></View>
        <Num size={40}>{money(c.incomeMinor, currency)}</Num>
      </View>
      <Row basis={200} gap={24}>
        <View>{([["Cut", c.ratingCut], ["Beard", c.ratingBeard], ["Service", c.ratingService]] as const).map(([l, v]) => (
          <View key={l} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 12 }}><Body style={{ flex: 1 }}>{l}</Body>{v === null ? <Body size={15} tone="muted">Not rated yet</Body> : <><RateMark value={v} /><Num style={{ width: 28, textAlign: "right" }}>{v.toFixed(1)}</Num></>}</View>
        ))}</View>
        <View><MoneyLine label="Returning" value={percent(c.returningRate)} /><MoneyLine label="Chair booked" value={percent(c.utilization)} /><MoneyLine label="No-shows" value={String(c.noShows)} /></View>
      </Row>
    </Pressable>
  );
}

function Away() {
  const { slug, zone } = useConsole();
  const q = useTimeOff(slug, true);
  const act = useWrite(slug, ["time-off", "calendar", "today", "availability"]);
  const asked = q.data?.filter((x) => x.status === "requested") ?? [];
  if (q.error) return <Section title="Time off asked for"><ErrorNote error={q.error} /></Section>;
  if (!asked.length) return null;
  const when = (iso: string, allDay: boolean) => DateTime.fromISO(iso, { zone }).toFormat(allDay ? "ccc d LLL" : "ccc d LLL, h:mm a");
  return (
    <Section title="Time off asked for">
      <ErrorNote error={act.error} />
      <View>{asked.map((x, i) => (
        <SheetRow key={x.id} first={i === 0} left={<Initial name={x.staffName} size={40} />} title={x.staffName} sub={`${when(x.from, x.allDay)} to ${when(x.to, x.allDay)}${x.bookings ? `. ${plural(x.bookings, "visit")} booked in that time` : ""}`}
          right={<View style={{ flexDirection: "row", gap: 8, paddingVertical: 8 }}>
            <Button small testID={`away-yes-${i}`} label="Yes" busy={act.isPending && act.variables?.path === `time-off/${x.id}/approve`} disabled={act.isPending} onPress={() => act.mutate({ path: `time-off/${x.id}/approve`, method: "POST" })} />
            <Button small kind="line" testID={`away-no-${i}`} label="No" busy={act.isPending && act.variables?.path === `time-off/${x.id}/reject`} disabled={act.isPending} onPress={() => act.mutate({ path: `time-off/${x.id}/reject`, method: "POST" })} />
          </View>} />
      ))}</View>
    </Section>
  );
}

function shiftText(m: TeamMember) {
  if (!m.shifts.length) return "No hours set";
  const by = new Map<string, number[]>();
  for (const s of m.shifts) { const k = `${sayTime(s.from)} to ${sayTime(s.to)}`; by.set(k, [...(by.get(k) ?? []), s.weekday]); }
  return [...by].map(([k, d]) => `${d.sort().map((x) => WEEKDAYS[x - 1]).join(" ")}, ${k}`).join(". ");
}
function People({ onEdit }: { onEdit: (m: TeamMember) => void }) {
  const { slug } = useConsole();
  const team = useTeam(slug);
  return (
    <Section title="Hours and phone numbers">
      <Load q={team}>{(d) => <View>{d.staff.map((m, i) => <SheetRow key={m.id} first={i === 0} testID={`team-member-${m.name.toLowerCase()}`} left={<Initial name={m.name} size={40} />} title={m.active ? m.name : `${m.name}, removed`} tone={m.active ? undefined : "muted"} sub={`${m.phone}. ${shiftText(m)}`} right={<Body size={15} weight="semi" tone="accent" style={{ textDecorationLine: "underline" }}>Change</Body>} onPress={() => onEdit(m)} />)}</View>}</Load>
    </Section>
  );
}

/** Add a barber, or change his hours and services. Pay deals live on their own page. */
function BarberSheet({ who, onClose }: { who: TeamMember | null; onClose: () => void }) {
  const { slug, salon, owner } = useConsole();
  const save = useWrite<Team>(slug, REFRESH);
  const services = useManageServices(slug);
  const first = who?.shifts[0];
  const mixed = !!who && who.shifts.some((s) => s.from !== first!.from || s.to !== first!.to);
  const [f, setF] = useState({ name: "", phone: "+", share: "60", from: first?.from ?? "10:00", to: first?.to ?? "18:00" });
  const [days, setDays] = useState<number[]>(who ? [...new Set(who.shifts.map((s) => s.weekday))] : [1, 2, 3, 4, 5, 6]);
  const [offers, setOffers] = useState<string[] | null>(who?.serviceIds ?? null);
  const active = services.data?.services.filter((s) => s.active) ?? [];
  const from = padTime(f.from), to = padTime(f.to), share = toInt(f.share);
  const badTime = !HHMM.test(from) || !HHMM.test(to) ? "Write times like 10:00 and 18:00" : to <= from ? "The end must come after the start" : null;
  const hoursTouched = !who || from !== first?.from || to !== first?.to || days.length !== new Set(who.shifts.map((s) => s.weekday)).size || days.some((d) => !who.shifts.some((s) => s.weekday === d));
  const off = !!badTime || !days.length || (!who && (!f.name.trim() || cleanPhone(f.phone).length < 8 || share === null || share > 100)) || save.isPending;
  const go = () => save.mutate(who
    ? { path: `team/${who.id}`, method: "PATCH", body: { ...(hoursTouched ? { days, from, to } : {}), ...(offers ? { serviceIds: offers } : {}) } }
    : { path: "team", method: "POST", body: { name: f.name.trim(), phone: cleanPhone(f.phone), commissionPercent: share, days, from, to, ...(offers ? { serviceIds: offers } : {}) } }, { onSuccess: onClose });
  return (
    <Sheet open onClose={onClose} label={who ? who.name : "Add a barber"}>
      <Display size={28}>{who ? who.name : "Add a barber"}</Display>
      <Form onSubmit={go} disabled={off}>
        {!who && <>
          <Input testID="barber-name" autoFocus label="Name" value={f.name} onChangeText={(name) => setF({ ...f, name })} maxLength={60} />
          <Input testID="barber-phone" label="Mobile number, with country code" inputMode="tel" value={f.phone} onChangeText={(phone) => setF({ ...f, phone })} />
          <Input testID="barber-share" label="His part of each service, in percent" inputMode="numeric" value={f.share} onChangeText={(v) => setF({ ...f, share: v })} hint={owner ? "Rent and wage deals are under Pay." : undefined} />
        </>}
        <View style={{ gap: 8 }}><Body size={14} weight="semi" tone="muted">Working days</Body><Picks testID="barber-day" label="Working days" items={WEEKDAYS.map((label, i) => ({ key: i + 1, label }))} value={days} onChange={setDays} /></View>
        <Row><Input testID="barber-from" label="Starts" value={f.from} onChangeText={(v) => setF({ ...f, from: v })} error={badTime} /><Input testID="barber-to" label="Ends" value={f.to} onChangeText={(v) => setF({ ...f, to: v })} /></Row>
        {mixed && hoursTouched && <Note>His days have different hours now. Saving gives every day the same hours.</Note>}
        {active.length > 0 && <View style={{ gap: 8 }}><Body size={14} weight="semi" tone="muted">He offers</Body><Picks testID="barber-offers" label="He offers" items={active.map((s) => ({ key: s.id, label: s.name }))} value={offers ?? active.map((s) => s.id)} onChange={setOffers} /></View>}
      </Form>
      {!who && <Body size={14} tone="muted">He signs in with this number and sees his own chair.</Body>}
      <ErrorNote error={save.error} />
      <Button testID="barber-save" label={who ? "Save" : "Add to the team"} busy={save.isPending} disabled={off && !save.isPending} onPress={go} />
      {who && salon.kind === "salon" && (who.active
        ? <Confirm testID="barber-remove" label="Remove from the team" ask={`Remove ${who.name}? He can no longer be booked. His past visits and money stay.`} busy={save.isPending} onYes={() => save.mutate({ path: `team/${who.id}`, method: "PATCH", body: { active: false } }, { onSuccess: onClose })} />
        : <Button kind="line" testID="barber-restore" label="Bring back" busy={save.isPending} onPress={() => save.mutate({ path: `team/${who.id}`, method: "PATCH", body: { active: true } }, { onSuccess: onClose })} />)}
    </Sheet>
  );
}
