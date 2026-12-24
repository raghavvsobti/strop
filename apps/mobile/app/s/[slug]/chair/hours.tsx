import type { MyChair, TimeOff } from "@strop/domain";
import { router } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { View } from "react-native";
import { useSend } from "../../../../src/api/chair";
import { useSalon } from "../../../../src/api/hooks";
import { fromMin, hm, plural, toMin, WEEK, WEEK_LONG } from "../../../../src/chair/logic";
import { RangePicker } from "../../../../src/chair/Month";
import { ChairNav, SmallLink, useSlug, WithChair } from "../../../../src/chair/parts";
import { inZone, todayIn } from "../../../../src/state/time";
import { Body, Button, Display, ErrorNote, Field, Num, RowArrow, Screen, Section, Segmented, Sheet, SheetRow, Stepper, Toggle } from "../../../../src/ui/kit";

export default function MyHours() {
  return <WithChair tab="hours">{(chair) => <Hours chair={chair} />}</WithChair>;
}
type Shift = MyChair["hours"][number];

function Hours({ chair }: { chair: MyChair }) {
  const slug = useSlug();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const send = useSend<MyChair>(slug, ["my-chair", "staff"]);
  const [day, setDay] = useState<number | null>(null);
  const [off, setOff] = useState(false);
  const [gone, setGone] = useState<TimeOff | null>(null);
  const saveDay = (weekday: number, shifts: Shift[], then?: () => void) =>
    send.mutate({ path: "my-chair/hours", method: "PUT", body: { hours: [...chair.hours.filter((h) => h.weekday !== weekday), ...shifts].sort((a, b) => a.weekday - b.weekday || a.from.localeCompare(b.from)) } }, { onSuccess: then });
  const open = (w: number) => salon.openingHours.filter((h) => h.weekday === w).sort((a, b) => a.opens.localeCompare(b.opens));
  const ahead = chair.timeOff.filter((x) => x.status !== "rejected").sort((a, b) => a.from.localeCompare(b.from));
  const flip = (w: number, on: boolean) => { const o = open(w); if (!send.isPending) saveDay(w, on ? o.map((h) => ({ weekday: w, from: h.opens, to: h.closes })) : []); };

  return (
    <Screen nav={<ChairNav slug={slug} current="hours" />}>
      <Display>Your hours</Display>
      <View>{WEEK.map((name, i) => {
        const w = i + 1;
        const mine = chair.hours.filter((h) => h.weekday === w);
        const shut = open(w).length === 0;
        return (
          <View key={w} style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ flex: 1 }}>
              <SheetRow testID={`hours-${name.toLowerCase()}`} first={i === 0} minHeight={56} left={name} leftTone={mine.length ? "ink" : "muted"} title={mine.length ? mine.map((h) => `${hm(h.from)} to ${hm(h.to)}`).join(", ") : shut ? "The shop is closed" : "Off"} tone={mine.length ? "ink" : "muted"}
                right={<View style={{ width: 52 }} />} label={`${WEEK_LONG[i]}, ${mine.length ? "change the hours" : "off"}`} onPress={mine.length ? () => { send.reset(); setDay(w); } : undefined} />
            </View>
            <View style={{ position: "absolute", end: 0 }}><Toggle testID={`hours-${name.toLowerCase()}-on`} label={`Work on ${WEEK_LONG[i]}`} on={mine.length > 0} disabled={send.isPending || (shut && !mine.length)} onChange={(on) => flip(w, on)} /></View>
          </View>
        );
      })}</View>
      {day === null && <ErrorNote error={send.error} />}
      <Body size={14} tone="muted">Tap a day to change the times. Visits already booked stay booked.</Body>

      <Section title="Time off" action={<SmallLink testID="timeoff-add" label="Add" onPress={() => setOff(true)} />}>
        {ahead.length === 0 ? <Body tone="muted">None planned.</Body> : <View>{ahead.map((x, i) => {
          // Whole days come as dates, first and last day included. Parts of a day come as instants.
          const a = inZone(x.from, zone);
          const b = inZone(x.to, zone);
          const days = Math.round(b.startOf("day").diff(a.startOf("day"), "days").days) + 1;
          const when = !x.allDay ? a.toFormat("d LLL") : days === 1 ? a.toFormat("d LLL") : a.month === b.month ? `${a.day}-${b.toFormat("d LLL")}` : `${a.toFormat("d LLL")} ${b.toFormat("d LLL")}`;
          return <SheetRow key={x.id} testID="timeoff-row" first={i === 0} lead={76} left={when} title={x.reason || (x.kind === "break" ? "Break" : x.kind === "leave" ? "Leave" : "Time off")}
            sub={`${x.status === "approved" ? "Approved" : "Waiting for the owner"}${x.bookings ? `. ${plural(x.bookings, "visit")} booked in it` : ""}`} right={<Num size={19}>{x.allDay ? plural(days, "day") : `${a.toFormat("h:mm")} to ${inZone(x.to, zone).toFormat("h:mm")}`}</Num>} onPress={() => setGone(x)} />;
        })}</View>}
      </Section>

      <SheetRow first testID="hours-home" left={chair.home?.enabled ? `${chair.home.radiusKm} km` : "Off"} title={salon.kind === "solo" ? "Home visits and prices" : "Home visits"} sub={chair.home?.enabled ? "On. Your times, distance and fee" : "Go to people's homes"} right={<RowArrow />} onPress={() => router.push(`/s/${slug}/chair/home` as never)} />

      <Sheet open={day !== null} onClose={() => setDay(null)} label="Hours for one day">
        {day !== null && <DayForm key={day} weekday={day} shifts={chair.hours.filter((h) => h.weekday === day)} open={open(day)} busy={send.isPending} error={send.error} onSave={(s) => saveDay(day, s, () => setDay(null))} />}
      </Sheet>
      <Sheet open={off} onClose={() => setOff(false)} label="Add time off">{off && <OffForm slug={slug} min={todayIn(zone)} solo={salon.kind === "solo"} onClose={() => setOff(false)} />}</Sheet>
      <Sheet open={!!gone} onClose={() => setGone(null)} label="Remove time off">{gone && <RemoveForm slug={slug} x={gone} onClose={() => setGone(null)} />}</Sheet>
    </Screen>
  );
}

function DayForm({ weekday, shifts, open, busy, error, onSave }: { weekday: number; shifts: Shift[]; open: { opens: string; closes: string }[]; busy: boolean; error: unknown; onSave: (s: Shift[]) => void }) {
  const lo = open.length ? toMin(open[0]!.opens) : 0;
  const hi = open.length ? toMin(open[open.length - 1]!.closes) : 1440;
  const [from, setFrom] = useState(toMin(shifts[0]!.from));
  const [to, setTo] = useState(toMin(shifts[shifts.length - 1]!.to));
  const [pause, setPause] = useState<[number, number] | null>(shifts.length > 1 ? [toMin(shifts[0]!.to), toMin(shifts[1]!.from)] : null);
  const t = (n: number) => hm(fromMin(n));
  const line = (label: string, v: number, set: (n: number) => void, min: number, max: number, testID: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 52 }}><Body weight="semi">{label}</Body><Stepper testID={testID} label={label} value={v} step={15} min={min} max={max} format={t} onChange={set} /></View>
  );
  const make = (): Shift[] => (pause ? [{ weekday, from: fromMin(from), to: fromMin(pause[0]) }, { weekday, from: fromMin(pause[1]), to: fromMin(to) }] : [{ weekday, from: fromMin(from), to: fromMin(to) }]);
  const ok = from < to && (!pause || (from < pause[0] && pause[0] < pause[1] && pause[1] < to));
  return (
    <>
      <Display size={28}>{WEEK_LONG[weekday - 1]}</Display>
      <Body tone="muted">The shop is open {t(lo)} to {t(hi)}.</Body>
      {line("Start", from, setFrom, lo, to - 15, "day-from")}
      {line("End", to, setTo, from + 15, hi, "day-to")}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Body weight="semi">A break every week</Body><Toggle testID="day-break" label="A break every week" on={!!pause} onChange={(on) => { const mid = Math.round((from + to) / 2 / 15) * 15; setPause(on ? [mid - 15, mid + 15] : null); }} /></View>
      {pause && line("Break from", pause[0], (v) => setPause([v, Math.max(v + 15, pause[1])]), from + 15, to - 30, "break-from")}
      {pause && line("Break to", pause[1], (v) => setPause([pause[0], v]), pause[0] + 15, to - 15, "break-to")}
      {!ok && <Body tone="alert">The break must sit inside the day.</Body>}
      <ErrorNote error={error} />
      <Button testID="day-save" label="Save" busy={busy} disabled={!ok} onPress={() => onSave(make())} />
    </>
  );
}

function OffForm({ slug, min, solo, onClose }: { slug: string; min: string; solo: boolean; onClose: () => void }) {
  const send = useSend<TimeOff>(slug, ["my-chair", "time-off"]);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [kind, setKind] = useState<"leave" | "other">("leave");
  const [reason, setReason] = useState("");
  const d = (s: string) => DateTime.fromISO(s).toFormat("ccc d LLL");
  if (send.data) {
    const x = send.data;
    return (
      <>
        <Display size={28}>{x.status === "approved" ? "Time off is set" : "Sent to the owner"}</Display>
        {x.status !== "approved" && <Body tone="muted">You can still be booked on those days until the owner says yes.</Body>}
        {x.bookings > 0 && <Body tone="alert" weight="medium">{plural(x.bookings, "visit is", "visits are")} already booked in that time. Move or cancel them.</Body>}
        <Button testID="timeoff-done" label="Done" onPress={onClose} />
      </>
    );
  }
  return (
    <>
      <Display size={28}>Time off</Display>
      <RangePicker min={min} from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
      <Body tone="muted">{!from ? "Tap the first day, then the last." : !to ? `${d(from)}. Tap the last day, or save one day.` : `${d(from)} to ${d(to)}`}</Body>
      <Segmented label="Kind" value={kind} onChange={setKind} items={[{ key: "leave", label: "Leave" }, { key: "other", label: "Something else" }]} />
      <Field testID="timeoff-reason" label={solo ? "Note, if you want one" : "Note for the owner, if you want one"} value={reason} onChangeText={setReason} maxLength={120} />
      <ErrorNote error={send.error} />
      <Button testID="timeoff-save" label={solo ? "Block these days" : "Ask for time off"} disabled={!from} busy={send.isPending} onPress={() => send.mutate({ path: "time-off", body: { from: from!, to: to ?? from!, kind, ...(reason.trim() ? { reason: reason.trim() } : {}) } })} />
    </>
  );
}

function RemoveForm({ slug, x, onClose }: { slug: string; x: TimeOff; onClose: () => void }) {
  const send = useSend(slug, ["my-chair", "time-off"]);
  return (
    <>
      <Display size={28}>{x.status === "approved" ? "Work after all?" : "Take back the request?"}</Display>
      <Body tone="muted">Those hours open for booking again.</Body>
      <ErrorNote error={send.error} />
      <Button kind="stop" testID="timeoff-remove" label="Remove the time off" busy={send.isPending} onPress={() => send.mutate({ path: `time-off/${x.id}`, method: "DELETE" }, { onSuccess: onClose })} />
      <Button kind="line" label="Keep it" onPress={onClose} />
    </>
  );
}
