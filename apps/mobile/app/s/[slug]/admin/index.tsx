import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import type { Appointment, Calendar } from "../../../../src/api/client";
import { useCalendars } from "../../../../src/api/console";
import { useAppointmentAction, useCalendar } from "../../../../src/api/hooks";
import { Page, useConsole } from "../../../../src/console/frame";
import { Confirm, plural, StepButton, Table } from "../../../../src/console/parts";
import { clock, inZone, money, STATUS_LABEL, todayIn } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { Body, Button, Display, Empty, ErrorNote, Initial, LinkText, Load, MoneyLine, Num, Segmented, Sheet, SheetRow, Skeleton, Tally } from "../../../../src/ui/kit";

const HOUR = 80;
const HIDDEN = ["cancelled", "declined", "expired", "held"];
const visible = (c: Calendar) => c.appointments.filter((a) => !HIDDEN.includes(a.status));
const services = (a: Appointment) => a.items.map((i) => i.name).join(" + ");
const over = (a: Appointment) => a.status === "completed" || a.status === "no_show";

/** The salon clock, once a minute, for the red line. */
function useNow(zone: string) {
  const [now, setNow] = useState(() => DateTime.now().setZone(zone));
  useEffect(() => {
    const id = setInterval(() => setNow(DateTime.now().setZone(zone)), 30_000);
    return () => clearInterval(id);
  }, [zone]);
  return now;
}

export default function DaySheetPage() {
  const { slug, zone, wide, can } = useConsole();
  const params = useLocalSearchParams<{ date?: string }>();
  const today = todayIn(zone);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.date ?? "") ? params.date! : today;
  const [view, setView] = useState<"day" | "week">("day");
  const [open, setOpen] = useState<string | null>(null);
  const day = DateTime.fromISO(date, { zone });
  const go = (d: DateTime) => router.setParams({ date: d.toISODate()! });
  const step = view === "day" ? { days: 1 } : { weeks: 1 };
  const cal = useCalendar(slug, date);
  const monday = day.startOf("week");
  return (
    <Page
      title={view === "day" ? day.toFormat(wide ? "cccc d LLLL" : "ccc d LLLL") : `Week of ${monday.toFormat("d LLLL")}`}
      actions={
        <>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <StepButton testID="day-back" to="back" label={view === "day" ? "The day before" : "The week before"} onPress={() => go(day.minus(step))} />
            <StepButton testID="day-next" to="next" label={view === "day" ? "The day after" : "The week after"} onPress={() => go(day.plus(step))} />
          </View>
          {date !== today && <Button small kind="quiet" testID="day-today" label="Today" onPress={() => go(DateTime.fromISO(today, { zone }))} />}
          <View style={{ width: 200 }}><Segmented label="Day or week" items={[{ key: "day", label: "Day" }, { key: "week", label: "Week" }]} value={view} onChange={setView} /></View>
          <Button small kind="line" testID="day-walk-in" label="Add walk-in" onPress={() => router.push(`/s/${slug}/shop/walk-in`)} />
          {can("closing") && <Button small testID="day-close" label="Close the day" onPress={() => router.push(`/s/${slug}/admin/close?date=${date > today ? today : date}`)} />}
        </>
      }
    >
      {view === "week" ? <Week monday={monday} onPick={(d) => { setView("day"); router.setParams({ date: d }); }} /> : (
        <Load q={cal} rows={8}>{(c) => c.staff.length === 0
          ? <Empty title="No barbers yet" text="Add the first one and his chair shows here." action={can("team") ? <Button label="Go to the team" onPress={() => router.push(`/s/${slug}/admin/team`)} /> : undefined} />
          : wide ? <Grid c={c} onOpen={setOpen} today={date === today} /> : <List c={c} onOpen={setOpen} />}</Load>
      )}
      <VisitSheet a={cal.data?.appointments.find((a) => a.id === open)} onClose={() => setOpen(null)} />
    </Page>
  );
}

function Grid({ c, onOpen, today }: { c: Calendar; onOpen: (id: string) => void; today: boolean }) {
  const t = useTheme();
  const { zone } = useConsole();
  const now = useNow(zone);
  const list = visible(c);
  const day = DateTime.fromISO(c.date, { zone });
  // Hours since local midnight, so a visit that ends after midnight still sits at the bottom.
  const at = (iso: string) => { const d = inZone(iso, zone); return d.startOf("day").diff(day, "days").days * 24 + d.hour + d.minute / 60; };
  const starts = [...c.staff.flatMap((s) => s.working.map((w) => at(w.start))), ...list.map((a) => at(a.start))];
  const ends = [...c.staff.flatMap((s) => s.working.map((w) => at(w.end))), ...list.map((a) => at(a.end))];
  if (!starts.length) return <Empty title="Nobody works this day" text="There are no shifts and no visits." />;
  const from = Math.floor(Math.min(...starts)), to = Math.ceil(Math.max(...ends));
  const height = (to - from) * HOUR;
  const nowAt = now.hour + now.minute / 60;
  const line = today && nowAt > from && nowAt < to;
  const say = (h: number) => `${((Math.floor(h) + 11) % 12) + 1}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
  const off = (working: { start: string; end: string }[]) => {
    const spans = working.map((w) => ({ a: at(w.start), b: at(w.end) })).sort((x, y) => x.a - y.a);
    if (!spans.length) return [{ a: from, b: to, text: "Not in" }];
    const out: { a: number; b: number; text: string }[] = [];
    let cursor = from;
    spans.forEach((s, i) => { if (s.a > cursor + 0.01) out.push({ a: cursor, b: s.a, text: i === 0 ? `In at ${say(s.a)}` : "Break" }); cursor = Math.max(cursor, s.b); });
    if (cursor < to - 0.01) out.push({ a: cursor, b: to, text: `Out at ${say(cursor)}` });
    return out;
  };
  const late = (a: Appointment) => today && a.status === "booked" && at(a.start) < nowAt;
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: "row" }}>
        <View style={{ width: 58 }} />
        {c.staff.map((s) => (
          <View key={s.id} style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 6, paddingBottom: 12 }}>
            <Initial name={s.name} size={36} /><Body weight="semi" numberOfLines={1} style={{ flex: 1 }}>{s.name}</Body>
            <Num size={18} tone="muted">{plural(list.filter((a) => a.staff.id === s.id).length, "visit")}</Num>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", height }}>
        <View style={{ width: 56 }}>{Array.from({ length: to - from }, (_, i) => <Num key={i} tone="muted" size={20} style={{ position: "absolute", top: i * HOUR, end: 16 }}>{((from + i + 11) % 12) + 1}</Num>)}</View>
        <View style={{ width: 3, borderStartWidth: 1, borderEndWidth: 1, borderColor: t.line }} />
        <View style={{ flex: 1, flexDirection: "row" }}>
          {Array.from({ length: to - from }, (_, i) => <View key={i} style={{ position: "absolute", top: i * HOUR, start: 0, end: 0, height: 1, backgroundColor: t.line }} />)}
          {line && <View accessible accessibilityLabel={`Now, ${now.toFormat("h:mm")}`} style={{ position: "absolute", top: (nowAt - from) * HOUR, start: 0, end: 0, height: 2, backgroundColor: t.alert }} />}
          {c.staff.map((s, n) => (
            <View key={s.id} role="group" accessibilityLabel={s.name} style={{ flex: 1, minWidth: 0, borderStartWidth: n ? 1 : 0, borderColor: t.line }}>
              {off(s.working).map((b) => (
                <View key={b.a} style={{ position: "absolute", top: (b.a - from) * HOUR + 1, height: (b.b - b.a) * HOUR - 1, start: 0, end: 0, backgroundColor: t.ground, borderBottomWidth: 1, borderColor: t.line, alignItems: "center", justifyContent: "center" }}>
                  {(b.b - b.a) * HOUR >= 24 && <Body size={14} tone="muted">{b.text}</Body>}
                </View>
              ))}
              {list.filter((a) => a.staff.id === s.id).map((a) => {
                const h = Math.max(26, (at(a.end) - at(a.start)) * HOUR - 3);
                const chair = a.status === "in_chair", dash = late(a) || a.status === "requested";
                const tone = chair ? "onAccent" : over(a) || dash ? "muted" : "ink";
                const what = `${clock(a.start, zone)} ${services(a)}`;
                return (
                  <Pressable key={a.id} testID={`day-visit-${a.id}`} accessibilityRole="button" accessibilityLabel={`${a.customer.name}, ${what}, ${late(a) ? "not checked in" : STATUS_LABEL[a.status]}`} onPress={() => onOpen(a.id)}
                    style={({ pressed }) => ({
                      position: "absolute", top: (at(a.start) - from) * HOUR, height: h, start: 6, end: 6, overflow: "hidden", paddingHorizontal: 10, paddingTop: h < 32 ? 3 : 5, borderRadius: Math.min(t.radius, 10), opacity: pressed ? 0.8 : 1,
                      backgroundColor: chair ? t.accent : dash ? t.ground : over(a) ? t.raised : t.surface, borderWidth: dash ? 1 : 0, borderStyle: "dashed", borderColor: t.ink,
                    })}>
                    <View style={{ flexDirection: h < 48 ? "row" : "column", columnGap: 8 }}>
                      <Body size={15} weight="semi" tone={tone} numberOfLines={1} style={{ lineHeight: 19, flexShrink: 1 }}>{a.customer.name}{a.source === "walk_in" ? ", walk-in" : ""}</Body>
                      <Body size={14} tone={tone} numberOfLines={1} style={{ lineHeight: 19, flexShrink: 2, textDecorationLine: a.status === "no_show" ? "line-through" : "none" }}>{what}</Body>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </View>
      <Body size={15} tone="muted">{line ? `Red line is now, ${now.toFormat("h:mm")}. ` : ""}Dashed has not checked in. Darker visits are done, a line through means no show.</Body>
    </View>
  );
}

function List({ c, onOpen }: { c: Calendar; onOpen: (id: string) => void }) {
  const { zone } = useConsole();
  const [who, setWho] = useState("all");
  const list = visible(c).filter((a) => who === "all" || a.staff.id === who).sort((a, b) => a.start.localeCompare(b.start));
  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {[{ id: "all", name: "All chairs" }, ...c.staff].map((s) => <Button key={s.id} small kind={who === s.id ? "line" : "quiet"} testID={`day-who-${s.name.toLowerCase().replace(/\W+/g, "-")}`} label={s.name} onPress={() => setWho(s.id)} />)}
      </View>
      {list.length === 0 ? <Empty title="No visits" text="Bookings and walk-ins for this day show here." /> : (
        <View>{list.map((a, i) => <SheetRow key={a.id} first={i === 0} testID={`day-visit-${a.id}`} left={clock(a.start, zone)} leftTone={over(a) ? "muted" : undefined} tone={over(a) ? "muted" : undefined} title={a.customer.name} sub={`${services(a)} with ${a.staff.name}. ${STATUS_LABEL[a.status]}`} right={money(a.totalMinor, a.currency)} onPress={() => onOpen(a.id)} />)}</View>
      )}
    </View>
  );
}

function Week({ monday, onPick }: { monday: DateTime; onPick: (date: string) => void }) {
  const { slug, zone } = useConsole();
  const today = todayIn(zone);
  const dates = Array.from({ length: 7 }, (_, i) => monday.plus({ days: i }).toISODate()!);
  const qs = useCalendars(slug, dates);
  const failed = qs.find((q) => q.error);
  if (failed) return <ErrorNote error={failed.error} />;
  if (qs.some((q) => !q.data)) return <Skeleton rows={7} height={72} />;
  const staff = qs[0]!.data!.staff;
  const count = (c: Calendar, id?: string) => visible(c).filter((a) => a.status !== "no_show" && (!id || a.staff.id === id)).length;
  return (
    <Table label="Visits this week" rows={qs.map((q) => q.data!)} rowKey={(c) => c.date}
      cols={[
        { key: "day", label: "Day", flex: 1.4, cell: (c) => <LinkText testID={`week-${c.date}`} tone={c.date === today ? "accent" : "ink"} label={DateTime.fromISO(c.date).toFormat("ccc d LLL")} onPress={() => onPick(c.date)} /> },
        ...staff.map((s) => ({ key: s.id, label: s.name, end: true, cell: (c: Calendar) => (c.staff.find((x) => x.id === s.id)?.working.length || count(c, s.id) ? String(count(c, s.id)) : <Body tone="muted">Not in</Body>) })),
        { key: "all", label: "All visits", flex: 2, end: true, cell: (c) => { const n = count(c); return n ? <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>{n <= 30 && <Tally count={n} height={22} gap={6} />}<Num size={26}>{n}</Num></View> : <Body tone="muted">None</Body>; } },
      ]} />
  );
}

function VisitSheet({ a, onClose }: { a: Appointment | undefined; onClose: () => void }) {
  const { slug, zone } = useConsole();
  const qc = useQueryClient();
  const act = useAppointmentAction(slug);
  const run = (action: string) => a && act.mutate({ id: a.id, action }, { onSuccess: () => { for (const k of ["day", "today", "line"]) void qc.invalidateQueries({ queryKey: [k, slug] }); } });
  const close = () => { act.reset(); onClose(); };
  const away = (path: string) => { close(); router.push(path as never); };
  if (!a) return null;
  const paid = !!a.payment;
  const waiting = act.isPending ? act.variables?.action : null;
  const started = Date.parse(a.start) <= Date.now();
  return (
    <Sheet open onClose={close} label={a.customer.name}>
      <View style={{ gap: 4 }}>
        <Display size={30}>{a.customer.name}</Display>
        <Body tone="muted">{services(a)} with {a.staff.name}</Body>
        <Body tone="muted">{clock(a.start, zone)} to {clock(a.end, zone)}. {STATUS_LABEL[a.status]}{a.customer.phone ? `. ${a.customer.phone}` : ""}</Body>
      </View>
      {!!a.note && <Body>He says: {a.note}</Body>}
      <MoneyLine label={paid ? "Paid" : "To pay"} value={money(a.totalMinor, a.currency)} strong />
      <ErrorNote error={act.error} />
      {a.status === "requested" && <><Button testID="visit-accept" label="Accept" busy={waiting === "accept"} disabled={!!waiting} onPress={() => run("accept")} /><Button kind="line" testID="visit-decline" label="Decline" busy={waiting === "decline"} disabled={!!waiting} onPress={() => run("decline")} /></>}
      {a.status === "booked" && <Button testID="visit-check-in" label="Check in" busy={waiting === "check-in"} disabled={!!waiting} onPress={() => run("check-in")} />}
      {a.status === "checked_in" && <Button testID="visit-start" label="In the chair" busy={waiting === "start"} disabled={!!waiting} onPress={() => run("start")} />}
      {(a.status === "in_chair" || a.status === "completed") && !paid && <Button testID="visit-pay" label="Take payment" onPress={() => away(`/s/${slug}/checkout/${a.id}`)} />}
      {paid && <Button kind="line" testID="visit-receipt" label="See the receipt" onPress={() => away(`/s/${slug}/receipt/${a.id}`)} />}
      <Button kind="line" testID="visit-open" label="Open the visit card" onPress={() => away(`/s/${slug}/chair/visit/${a.id}`)} />
      {a.status === "booked" && (started
        ? <Confirm testID="visit-no-show" label="No show" ask={`Mark ${a.customer.name} as a no show? It counts on his record.`} busy={waiting === "no-show"} onYes={() => run("no-show")} />
        : <Confirm testID="visit-cancel" label="Cancel the visit" ask={`Cancel ${a.customer.name} at ${clock(a.start, zone)}?`} busy={waiting === "cancel"} onYes={() => run("cancel")} />)}
    </Sheet>
  );
}
