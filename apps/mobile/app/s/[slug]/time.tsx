import { useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { api, type Appointment } from "../../../src/api/client";
import { salonPath, useAvailability, useSalon, useSignedIn } from "../../../src/api/hooks";
import { useDraft } from "../../../src/state/draft";
import { clock, meridiem, money, nextDays, partOfDay } from "../../../src/state/time";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { RADIUS, SPACE } from "../../../src/theme/tokens";
import { Body, Button, Display, ErrorNote, Hatch, Loading, Mono, Note, Screen, Section } from "../../../src/ui/kit";
import { LineField } from "../../../src/ui/LineField";

export default function PickTime() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const t = useTheme();
  const qc = useQueryClient();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const signedIn = useSignedIn();
  const { draft, update } = useDraft();
  const days = useMemo(() => nextDays(zone, 14), [zone]);
  const openDays = new Set(salon.openingHours.map((h) => h.weekday));
  const date = draft.date ?? days.find((d) => openDays.has(d.weekday))?.date ?? days[0]!.date;
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const idem = useRef(Crypto.randomUUID());

  const avail = useAvailability(slug, {
    date,
    serviceIds: draft.serviceIds,
    staff: draft.staff,
    place: draft.place,
    lat: draft.address?.lat,
    lng: draft.address?.lng,
  });

  const slots = useMemo(() => {
    const map = new Map<string, { names: string[]; prices: number[] }>();
    for (const o of avail.data?.options ?? []) {
      for (const s of o.slots) {
        const e = map.get(s) ?? { names: [], prices: [] };
        e.names.push(o.staffName);
        e.prices.push(o.quote.totalMinor);
        map.set(s, e);
      }
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [avail.data]);
  const groups = (["Morning", "Afternoon", "Evening"] as const).map((g) => ({ g, items: slots.filter(([iso]) => partOfDay(iso, zone) === g) }));
  const pick = selected ? slots.find(([iso]) => iso === selected)?.[1] : undefined;
  const single = draft.staff !== "any" ? avail.data?.options[0] : undefined;
  const prices = avail.data?.options.map((o) => o.quote.totalMinor) ?? [];
  const priceText = single
    ? money(single.quote.totalMinor, salon.currency)
    : prices.length
      ? Math.min(...prices) === Math.max(...prices)
        ? money(prices[0]!, salon.currency)
        : `${money(Math.min(...prices), salon.currency)} to ${money(Math.max(...prices), salon.currency)}`
      : "";
  const who = single?.staffName ?? (pick && pick.names.length === 1 ? pick.names[0] : null);
  const label = selected ? `Book ${clock(selected, zone)}${who ? ` with ${who}` : ""}` : "Pick a time";

  const book = async () => {
    if (!selected) return;
    if (!signedIn) {
      router.push(`/sign-in?next=/s/${slug}/time`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const appt = await api<Appointment>(`${salonPath(slug)}/appointments`, {
        method: "POST",
        body: {
          serviceIds: draft.serviceIds,
          staff: draft.staff,
          start: selected,
          place: draft.place,
          address: draft.place === "home" && draft.address ? { ...draft.address, line1: draft.address.line1 } : undefined,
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
    <View style={{ flex: 1, backgroundColor: t.ground }}>
      <Screen>
        <Body tone="accent" accessibilityRole="link" onPress={() => router.back()}>
          Back
        </Body>
        <Display size={34}>When?</Display>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SPACE(1) }}>
          {days.map((d) => {
            const closed = !openDays.has(d.weekday);
            const on = d.date === date;
            return (
              <Pressable
                key={d.date}
                disabled={closed && draft.place === "salon"}
                accessibilityRole="button"
                accessibilityLabel={`${d.short} ${d.day} ${d.month}${closed ? ", closed" : ""}`}
                accessibilityState={{ selected: on }}
                onPress={() => {
                  update({ date: d.date });
                  setSelected(null);
                }}
                testID={`day-${d.date}`}
                style={{ width: 56, height: 72, borderRadius: RADIUS.control, borderWidth: on ? 1.5 : 1, borderColor: on ? t.accent : t.line, alignItems: "center", justifyContent: "center", overflow: "hidden", backgroundColor: on ? t.raised : t.surface }}
              >
                {closed && draft.place === "salon" && <Hatch width={56} height={72} id={`d${d.date}`} />}
                <Body size={13} tone="muted">{d.short}</Body>
                <Mono size={20}>{d.day}</Mono>
              </Pressable>
            );
          })}
        </ScrollView>

        <LineField height={56} parting={{ x: 0.5, y: 0.5 }} part={selected ? 1 : 0.1} accentLine={!!selected} />

        {avail.isPending && draft.serviceIds.length > 0 && <Loading />}
        <ErrorNote error={avail.error ?? error} />
        {avail.data && slots.length === 0 && (
          <Note>
            {avail.data.options.length === 0 && draft.place === "home"
              ? "No barber visits this address. Try the salon instead."
              : "No open times this day. Try the next day."}
          </Note>
        )}
        {groups.map(({ g, items }) =>
          items.length === 0 ? null : (
            <Section key={g} title={g}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE(1) }}>
                {items.map(([iso, info]) => {
                  const on = iso === selected;
                  return (
                    <Pressable
                      key={iso}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={`${clock(iso, zone)} ${meridiem(iso, zone)}${draft.staff === "any" ? `, ${info.names.join(", ")}` : ""}`}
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
        {priceText ? (
          <Body tone="muted">
            {draft.place === "home" ? "Home visit, including call-out fee: " : "Price: "}
            <Mono>{priceText}</Mono>
          </Body>
        ) : null}
        <Button label={signedIn || !selected ? label : `Sign in to b${label.slice(1)}`} onPress={book} disabled={!selected} busy={busy} testID="book-slot" />
      </Screen>
    </View>
  );
}
