import { useMutation } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { api, type Appointment } from "../../../src/api/client";
import { useGroupOptions, usePriceList, useRefreshBookings } from "../../../src/api/customer";
import { salonPath, useMe, useSignedIn } from "../../../src/api/hooks";
import { type DayCell, DayStrip, ErrorLine, goBack, signIn, useShop } from "../../../src/customer/bits";
import { type GroupPerson, useDraft } from "../../../src/state/draft";
import { nextDays } from "../../../src/state/time";
import { Body, Button, Display, Field, Initial, LinkText, Radio, Screen, Section, Segmented, Sheet, SheetRow, Skeleton, TopBar } from "../../../src/ui/kit";

/** Two to four people in one booking. All chairs are held together, or none. */
export default function Group() {
  const { slug, salon, zone, f, w, openWeekdays } = useShop();
  const { go } = useLocalSearchParams<{ go?: string }>();
  const signedIn = useSignedIn();
  const me = useMe().data;
  const { draft, update } = useDraft();
  const { services, staff, total } = usePriceList(slug);
  const refresh = useRefreshBookings(slug);
  const [editing, setEditing] = useState<number | null>(null);
  const main = services.data?.find((s) => s.kind === "main");
  const people: GroupPerson[] = draft.group?.people ?? (main ? [{ name: "", serviceIds: draft.serviceIds.length ? draft.serviceIds : [main.id], staff: draft.staff }] : []);
  const together = draft.group?.together ?? true;
  const put = (p: GroupPerson[], t = together) => update({ group: { people: p, together: t }, start: null });
  const days: DayCell[] = nextDays(zone, 28).map((d) => ({ date: d.date, weekday: d.weekday, day: d.day, off: !openWeekdays.includes(d.weekday) }));
  const date = days.find((d) => d.date === draft.date && !d.off)?.date ?? days.find((d) => !d.off)?.date ?? days[0]!.date;
  const enough = people.length >= 2;
  const q = useGroupOptions(slug, { date, together, people }, enough);
  const options = q.data?.options ?? [];
  const pick = options.find((o) => o.start === draft.start) ?? null;
  const nameOf = (i: number) => people[i]!.name || (i === 0 ? (me?.user.name.split(" ")[0] ?? w.you2) : "");
  const what = (p: GroupPerson) => p.serviceIds.map((id) => services.data?.find((s) => s.id === id)?.name).filter(Boolean).join(" + ");

  const hold = useMutation({
    mutationFn: (start: string) => api<{ groupId: string; appointments: Appointment[] }>(`${salonPath(slug)}/appointments/group`, { method: "POST", body: { start, together, people: people.map((p) => ({ ...p, name: p.name || (me?.user.name ?? w.you2) })), idempotencyKey: Crypto.randomUUID() } }),
    onSuccess: (r) => { r.appointments.forEach(refresh); router.push(`/s/${slug}/confirm/${r.appointments[0]!.id}`); },
    onError: () => refresh(),
  });
  const submit = () => {
    if (!pick || hold.isPending) return;
    if (!signedIn) signIn(`/s/${slug}/group?go=1`);
    else hold.mutate(pick.start);
  };
  // Back from signing in with everything chosen: hold it, once.
  const went = useRef(false);
  useEffect(() => {
    if (go !== "1" || !signedIn || !me || !pick || went.current) return;
    went.current = true;
    hold.mutate(pick.start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go, signedIn, me, pick?.start]);

  return (
    <Screen header={<TopBar title={salon.name} onBack={goBack(`/s/${slug}`)} />} footer={<Button label={enough ? w.holdChairs(people.length, together) : w.addSomeone} right={pick ? f.money(pick.totalMinor, salon.currency) : undefined} disabled={enough && !pick} busy={hold.isPending} onPress={() => (enough ? submit() : setEditing(people.length))} testID="group-hold" />}>
      <Display>{w.whoComing}</Display>
      {!services.data || !staff.data ? (services.error ? <ErrorLine error={services.error} /> : <Skeleton rows={2} />) : (
        <View>
          {people.map((p, i) => {
            const t = total(p.serviceIds, p.staff);
            const barber = staff.data.find((s) => s.id === p.staff)?.name;
            return <SheetRow key={i} first={i === 0} testID={`person-${i}`} left={<Initial name={nameOf(i)} />} title={nameOf(i)} sub={barber ? w.withWho(what(p), barber) : `${what(p)}. ${w.anyone}`} right={t ? f.money(t.min, salon.currency) : undefined} onPress={() => setEditing(i)} />;
          })}
        </View>
      )}
      {people.length < 4 && enough && <Button kind="line" small icon="plus" label={w.addSomeone} onPress={() => setEditing(people.length)} testID="group-add" />}
      {!enough && <Body tone="muted">{w.twoPlus}</Body>}
      {enough && (
        <>
          <Section title={w.together}><Segmented label={w.together} items={[{ key: "same", label: w.sameTime }, { key: "after", label: w.backToBack }]} value={together ? "same" : "after"} onChange={(k) => put(people, k === "same")} /></Section>
          <DayStrip days={days} value={date} onChange={(d) => update({ date: d, start: null })} />
          {q.isPending ? <Skeleton rows={3} height={64} /> : q.error ? <ErrorLine error={q.error} /> : options.length === 0 ? <Body tone="muted">{w.noGroup}</Body> : (
            <View accessibilityRole="radiogroup">
              {options.slice(0, 8).map((o, i) => (
                <SheetRow key={o.start} first={i === 0} role="radio" selected={pick?.start === o.start} testID={`group-${f.clock(o.start)}`} left={f.clock(o.start)} title={[...new Set(o.seats.map((s) => s.staffName))].join(w.and)}
                  sub={o.seats.map((s, n) => w.groupSeat(nameOf(n), f.clock(s.end))).join(w.comma)} right={<Radio on={pick?.start === o.start} />} onPress={() => update({ start: o.start, date })} />
              ))}
            </View>
          )}
        </>
      )}
      <ErrorLine error={hold.error} />
      {editing !== null && services.data && (
        <PersonSheet key={editing} first={editing === 0} person={people[editing] ?? { name: "", serviceIds: main ? [main.id] : [], staff: "any" }} existing={editing < people.length}
          onClose={() => setEditing(null)}
          onRemove={() => { put(people.filter((_, i) => i !== editing)); setEditing(null); }}
          onDone={(p) => { put(editing < people.length ? people.map((x, i) => (i === editing ? p : x)) : [...people, p]); setEditing(null); }} />
      )}
    </Screen>
  );
}

function PersonSheet({ person, first, existing, onClose, onDone, onRemove }: { person: GroupPerson; first: boolean; existing: boolean; onClose: () => void; onDone: (p: GroupPerson) => void; onRemove: () => void }) {
  const { slug, salon, f, w } = useShop();
  const { services, staff, price } = usePriceList(slug);
  const [p, setP] = useState(person);
  const ok = (id: string) => p.serviceIds.every((s) => staff.data?.find((x) => x.id === id)?.serviceIds.includes(s));
  const list = services.data ?? [];
  const toggle = (id: string, kind: "main" | "addon") => {
    const has = p.serviceIds.includes(id);
    const next = has ? p.serviceIds.filter((x) => x !== id) : [...p.serviceIds.filter((x) => kind === "addon" || list.find((s) => s.id === x)?.kind !== "main"), id];
    setP({ ...p, serviceIds: next, staff: p.staff === "any" || next.every((s) => staff.data?.find((x) => x.id === p.staff)?.serviceIds.includes(s)) ? p.staff : "any" });
  };
  const chosen = list.filter((s) => p.serviceIds.includes(s.id));
  const valid = chosen.length > 0 && (chosen.some((s) => s.kind === "main") || chosen.every((s) => s.bookableAlone)) && (first || p.name.trim().length > 0);
  return (
    <Sheet open onClose={onClose} label={w.addSomeone}>
      {first ? <Display size={28}>{w.you2}</Display> : <Field autoFocus={!existing} testID="person-name" label={w.groupName} value={p.name} onChangeText={(name) => setP({ ...p, name })} maxLength={60} autoCapitalize="words" />}
      <View>{list.map((s, i) => { const x = price(s.id, p.staff); return <SheetRow key={s.id} first={i === 0} minHeight={54} lead={40} role={s.kind === "main" ? "radio" : "checkbox"} selected={p.serviceIds.includes(s.id)} testID={`person-service-${s.id}`} left={<Radio square={s.kind === "addon"} on={p.serviceIds.includes(s.id)} />} title={s.name} right={x ? f.money(x.min, salon.currency) : undefined} onPress={() => toggle(s.id, s.kind)} />; })}</View>
      <Section title={w.who}>
        <View accessibilityRole="radiogroup">
          {[{ id: "any", name: w.anyone }, ...(staff.data ?? []).filter((s) => ok(s.id))].map((s, i) => <SheetRow key={s.id} first={i === 0} minHeight={50} lead={40} role="radio" selected={p.staff === s.id} testID={`person-who-${s.id}`} left={<Radio on={p.staff === s.id} />} title={s.name} onPress={() => setP({ ...p, staff: s.id })} />)}
        </View>
      </Section>
      <Button label={w.done} disabled={!valid} onPress={() => onDone({ ...p, name: p.name.trim() })} testID="person-done" />
      {existing && !first && <LinkText tone="alert" label={w.remove} onPress={onRemove} testID="person-remove" />}
    </Sheet>
  );
}
