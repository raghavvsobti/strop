import { useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { api, type Appointment } from "../../../src/api/client";
import { salonPath, useAppointment, useAvailability, useSalon, useSignedIn } from "../../../src/api/hooks";
import { useDraft } from "../../../src/state/draft";
import { clock, dayLabel, meridiem, money, nextDays, partOfDay } from "../../../src/state/time";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { RADIUS, SPACE } from "../../../src/theme/tokens";
import { BackLink, Body, Button, Display, ErrorNote, Hatch, Mono, Note, Screen, Section, Skeleton } from "../../../src/ui/kit";
import { LineField } from "../../../src/ui/LineField";

/** Pick a day and time. With ?move=<booking id> it moves an existing booking instead. */
export default function PickTime() {
  const { slug, move } = useLocalSearchParams<{ slug: string; move?: string }>();
  const t = useTheme();
  const qc = useQueryClient();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const signedIn = useSignedIn();
  const { draft, update } = useDraft();
  const moving = useAppointment(slug, move).data;
  const what = move
    ? { serviceIds: moving?.items.map((i) => i.serviceId) ?? [], staff: moving?.staff.id ?? "any", place: moving?.place ?? "salon", lat: moving?.address?.lat, lng: moving?.address?.lng }
    : { serviceIds: draft.serviceIds, staff: draft.staff, place: draft.place, lat: draft.address?.lat, lng: draft.address?.lng };

  const days = useMemo(() => nextDays(zone, 14), [zone]);
  const openDays = new Set(salon.openingHours.map((h) => h.weekday));
  const [pickedDate, setPickedDate] = useState<string | null>(draft.date);
  // Moving a booking opens on its own day; a new booking opens on the first open day.
  const movingDate = moving ? DateTime.fromISO(moving.start, { zone }).toISODate() : null;
  const date = pickedDate ?? movingDate ?? days.find((d) => openDays.has(d.weekday))?.date ?? days[0]!.date;
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const idem = useRef(Crypto.randomUUID());

  const avail = useAvailability(slug, { date, ...what });

  // One chip per start time: open when any barber is free, taken when every barber is busy.
  const chips = useMemo(() => {
    const open = new Map<string, string[]>();
    const taken = new Set<string>();
    for (const o of avail.data?.options ?? []) {
      for (const s of o.slots) open.set(s, [...(open.get(s) ?? []), o.staffName]);
      for (const s of o.taken) taken.add(s);
    }
    const all = [...open.keys(), ...[...taken].filter((s) => !open.has(s))].sort();
    return all.map((iso) => ({ iso, names: open.get(iso) ?? null }));
  }, [avail.data]);
  const openCount = chips.filter((c) => c.names).length;
  const groups = (["Morning", "Afternoon", "Evening"] as const).map((g) => ({ g, items: chips.filter((c) => partOfDay(c.iso, zone) === g) }));
  const pick = selected ? chips.find((c) => c.iso === selected)?.names : undefined;
  const single = what.staff !== "any" ? avail.data?.options[0] : undefined;
  const prices = avail.data?.options.map((o) => o.quote.totalMinor) ?? [];
  const priceText = move
    ? moving
      ? money(moving.totalMinor, moving.currency)
      : ""
    : single
      ? money(single.quote.totalMinor, salon.currency)
      : prices.length
        ? Math.min(...prices) === Math.max(...prices)
          ? money(prices[0]!, salon.currency)
          : `${money(Math.min(...prices), salon.currency)} to ${money(Math.max(...prices), salon.currency)}`
        : "";
  const who = single?.staffName ?? (pick && pick.length === 1 ? pick[0] : null);
  const label = !selected ? "Pick a time" : move ? `Move to ${clock(selected, zone)}` : `Book ${clock(selected, zone)}${who ? ` with ${who}` : ""}`;

  const submit = async () => {
    if (!selected) return;
    if (!signedIn) {
      router.push(`/sign-in?next=/s/${slug}/time`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (move) {
        const done = await api<Appointment>(`${salonPath(slug)}/appointments/${move}/reschedule`, { method: "POST", body: { start: selected } });
        qc.setQueryData(["appt", slug, move], done);
        for (const k of ["mine", "availability", "calendar"]) qc.invalidateQueries({ queryKey: [k, slug] });
        router.replace(`/s/${slug}/visit/${move}?fresh=1`);
        return;
      }
      const appt = await api<Appointment>(`${salonPath(slug)}/appointments`, {
        method: "POST",
        body: {
          serviceIds: draft.serviceIds,
          staff: draft.staff,
          start: selected,
          place: draft.place,
          address: draft.place === "home" && draft.address ? draft.address : undefined,
          idempotencyKey: idem.current,
          source: "app",
        },
      });
      idem.current = Crypto.randomUUID();
      router.push(`/s/${slug}/confirm/${appt.id}`);
    } catch (e) {
      setError(e);
      setSelected(null);
      idem.current = Crypto.randomUUID();
      qc.invalidateQueries({ queryKey: ["availability", slug] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          {priceText ? (
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
              <Body size={13} tone="muted">
                {selected ? `${dayLabel(selected, zone)} · ${clock(selected, zone)} ${meridiem(selected, zone)}` : what.place === "home" ? "Home visit, with call-out fee" : "Price"}
              </Body>
              <Mono>{priceText}</Mono>
            </View>
          ) : null}
          <Button label={signedIn || !selected ? label : `Sign in to b${label.slice(1)}`} onPress={submit} disabled={!selected} busy={busy} testID="book-slot" />
        </>
      }
    >
      <BackLink onPress={() => (router.canGoBack() ? router.back() : router.replace(`/s/${slug}`))} />
      <Display size={34}>{move ? "Move to when?" : "When?"}</Display>
      {move && moving && (
        <Note>
          Now {dayLabel(moving.start, zone)} at {clock(moving.start, zone)} {meridiem(moving.start, zone)} with {moving.staff.name}. Same barber, same price.
        </Note>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SPACE(1) }}>
        {days.map((d) => {
          const closed = !openDays.has(d.weekday) && what.place === "salon";
          const on = d.date === date;
          return (
            <Pressable
              key={d.date}
              disabled={closed}
              accessibilityRole="button"
              accessibilityLabel={`${d.short} ${d.day} ${d.month}${closed ? ", closed" : ""}`}
              accessibilityState={{ selected: on, disabled: closed }}
              onPress={() => {
                setPickedDate(d.date);
                if (!move) update({ date: d.date });
                setSelected(null);
              }}
              testID={`day-${d.date}`}
              style={{ width: 56, height: 72, borderRadius: RADIUS.control, borderWidth: on ? 1.5 : 1, borderColor: on ? t.accent : t.line, alignItems: "center", justifyContent: "center", overflow: "hidden", backgroundColor: on ? t.raised : t.surface }}
            >
              {closed && <Hatch width={56} height={72} id={`d${d.date}`} />}
              <Body size={13} tone="muted">{d.short}</Body>
              <Mono size={20} tone={closed ? "muted" : "ink"}>{d.day}</Mono>
            </Pressable>
          );
        })}
      </ScrollView>

      <LineField height={56} parting={{ x: 0.5, y: 0.5 }} part={selected ? 1 : 0.1} accentLine={!!selected} />

      {avail.isPending && what.serviceIds.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE(1) }} accessibilityLabel="Loading times">
          {Array.from({ length: 9 }, (_, i) => (
            <View key={i} style={{ width: 92 }}>
              <Skeleton rows={1} height={52} />
            </View>
          ))}
        </View>
      )}
      <ErrorNote error={avail.error ?? error} />
      {avail.data && openCount === 0 && (
        <Note>
          {avail.data.options.length === 0 && what.place === "home" ? "No barber visits this address. Try the salon instead." : "No open times this day. Try the next day."}
        </Note>
      )}
      {openCount > 0 &&
        groups.map(({ g, items }) =>
          items.length === 0 ? null : (
            <Section key={g} title={g}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE(1) }}>
                {items.map(({ iso, names }) => {
                  const on = iso === selected;
                  if (!names) {
                    return (
                      <View
                        key={iso}
                        accessibilityLabel={`${clock(iso, zone)} ${meridiem(iso, zone)}, taken`}
                        testID={`taken-${clock(iso, zone)}`}
                        style={{ width: 92, height: 52, borderRadius: RADIUS.control, borderWidth: 1, borderColor: t.line, alignItems: "center", justifyContent: "center", overflow: "hidden" }}
                      >
                        <Hatch width={92} height={52} id={`t${iso}`} />
                        <Mono size={20} tone="muted" style={{ textDecorationLine: "line-through" }}>{clock(iso, zone)}</Mono>
                      </View>
                    );
                  }
                  return (
                    <Pressable
                      key={iso}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={`${clock(iso, zone)} ${meridiem(iso, zone)}${what.staff === "any" ? `, ${names.join(", ")}` : ""}`}
                      onPress={() => setSelected(on ? null : iso)}
                      testID={`slot-${clock(iso, zone)}`}
                      style={{ width: 92, height: 52, borderRadius: RADIUS.control, borderWidth: on ? 1.5 : 1, borderColor: on ? t.accent : t.line, backgroundColor: on ? t.accent : t.surface, alignItems: "center", justifyContent: "center" }}
                    >
                      <Mono size={20} tone={on ? "onAccent" : "ink"}>{clock(iso, zone)}</Mono>
                    </Pressable>
                  );
                })}
              </View>
            </Section>
          ),
        )}
      {chips.some((c) => !c.names) && openCount > 0 && <Note>Hatched times are taken.</Note>}
    </Screen>
  );
}
