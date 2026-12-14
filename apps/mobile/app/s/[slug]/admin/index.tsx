import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import type { Appointment } from "../../../../src/api/client";
import { useCalendar, usePolicies, useSalon, useSignedIn } from "../../../../src/api/hooks";
import { clock, inZone, todayIn } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { RADIUS, SPACE } from "../../../../src/theme/tokens";
import { AdminNav } from "../../../../src/ui/AdminNav";
import { ApptActions } from "../../../../src/ui/ApptActions";
import { Body, Button, Display, ErrorNote, Hatch, Loading, Mono, Note, Screen } from "../../../../src/ui/kit";
import { WalkIn } from "../../../../src/ui/WalkIn";

const HOUR = 64;
const FIRST = 9;
const LAST = 21;

/** Live day calendar: one column per barber. */
export default function AdminCalendar() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const t = useTheme();
  const signedIn = useSignedIn();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const { width } = useWindowDimensions();
  const [offset, setOffset] = useState(0);
  const date = DateTime.fromISO(todayIn(zone), { zone }).plus({ days: offset }).toISODate()!;
  const cal = useCalendar(slug, date);
  const policies = usePolicies(slug);
  const [selected, setSelected] = useState<string | null>(null);
  const [walkIn, setWalkIn] = useState(false);
  const wide = width >= 1000;
  const now = DateTime.now().setZone(zone);

  const columns = useMemo(() => {
    const by = new Map<string, Appointment[]>();
    for (const a of cal.data?.appointments ?? []) {
      if (["cancelled", "declined", "expired", "held"].includes(a.status)) continue;
      by.set(a.staff.id, [...(by.get(a.staff.id) ?? []), a]);
    }
    return by;
  }, [cal.data]);

  if (!signedIn) {
    return (
      <Screen>
        <Display size={32}>Sign in to manage {salon.name}</Display>
        <Button label="Sign in" onPress={() => router.push(`/sign-in?next=/s/${slug}/admin`)} />
      </Screen>
    );
  }
  const sel = cal.data?.appointments.find((a) => a.id === selected);
  const top = (iso: string) => {
    const d = inZone(iso, zone);
    return (d.hour + d.minute / 60 - FIRST) * HOUR;
  };
  /** Minutes of the visible day when a barber is not working, as bands to hatch. */
  const offBands = (working: { start: string; end: string }[]) => {
    const bands: { from: number; to: number }[] = [];
    let cursor = FIRST * 60;
    const mins = (iso: string) => {
      const d = inZone(iso, zone);
      return d.hour * 60 + d.minute;
    };
    for (const w of [...working].sort((a, b) => a.start.localeCompare(b.start))) {
      const a = Math.max(FIRST * 60, mins(w.start));
      const b = Math.min(LAST * 60, mins(w.end) || 24 * 60);
      if (a > cursor) bands.push({ from: cursor, to: a });
      cursor = Math.max(cursor, b);
    }
    if (cursor < LAST * 60) bands.push({ from: cursor, to: LAST * 60 });
    return bands;
  };
  const colWidth = wide ? Math.max(150, (Math.min(width, 1440) - 56 - 420 - 96) / Math.max(1, cal.data?.staff.length ?? 1)) : 150;

  const grid = (
    <ScrollView horizontal showsHorizontalScrollIndicator>
      <View style={{ flexDirection: "row" }}>
        <View style={{ width: 56, marginTop: 40 }}>
          {Array.from({ length: LAST - FIRST }, (_, i) => (
            <View key={i} style={{ height: HOUR }}>
              <Mono size={12} tone="muted">{DateTime.fromObject({ hour: FIRST + i }).toFormat("h a")}</Mono>
            </View>
          ))}
        </View>
        {cal.data?.staff.map((s) => (
          <View key={s.id} style={{ width: colWidth, borderLeftWidth: 1, borderLeftColor: t.line }}>
            <View style={{ height: 40, justifyContent: "center", paddingHorizontal: SPACE(1) }}>
              <Body weight="semi">{s.name}</Body>
            </View>
            <View style={{ height: (LAST - FIRST) * HOUR, position: "relative" }}>
              {Array.from({ length: LAST - FIRST }, (_, i) => (
                <View key={i} style={{ position: "absolute", top: i * HOUR, left: 0, right: 0, height: 1, backgroundColor: t.line }} />
              ))}
              {offBands(s.working).map((b) => (
                <View key={b.from} accessibilityLabel={`${s.name} not working`} style={{ position: "absolute", top: ((b.from - FIRST * 60) / 60) * HOUR, height: ((b.to - b.from) / 60) * HOUR, left: 0, right: 0, overflow: "hidden" }}>
                  <Hatch width="100%" height={((b.to - b.from) / 60) * HOUR} id={`c${s.id.slice(0, 6)}${b.from}`} />
                </View>
              ))}
              {offset === 0 && now.hour >= FIRST && now.hour < LAST && (
                <View style={{ position: "absolute", top: (now.hour + now.minute / 60 - FIRST) * HOUR, left: 0, right: 0, height: 2, backgroundColor: t.accent }} />
              )}
              {(columns.get(s.id) ?? []).map((a) => {
                const h = Math.max(28, top(a.end) - top(a.start) - 2);
                const on = a.id === selected;
                const dim = a.status === "completed" || a.status === "no_show";
                return (
                  <Pressable
                    key={a.id}
                    testID={`block-${a.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${clock(a.start, zone)} ${a.customer.name}, ${a.status.replace("_", " ")}`}
                    onPress={() => setSelected(a.id)}
                    style={{
                      position: "absolute",
                      top: top(a.start) + 1,
                      height: h,
                      left: 4,
                      right: 4,
                      borderRadius: RADIUS.control,
                      paddingHorizontal: SPACE(0.75),
                      paddingVertical: h < 44 ? 4 : SPACE(0.75),
                      backgroundColor: a.status === "in_chair" ? t.accent : t.surface,
                      borderWidth: on ? 2 : 1,
                      borderStyle: a.status === "requested" ? "dashed" : "solid",
                      borderColor: on ? t.accent : t.line,
                      opacity: dim ? 0.6 : 1,
                      overflow: "hidden",
                    }}
                  >
                    <View style={{ flexDirection: h < 44 ? "row" : "column", gap: h < 44 ? SPACE(0.75) : 0, alignItems: h < 44 ? "center" : "flex-start" }}>
                      <Mono size={12} tone={a.status === "in_chair" ? "onAccent" : "muted"}>{clock(a.start, zone)}</Mono>
                      <Body size={13} weight="semi" numberOfLines={1} style={{ flexShrink: 1 }} tone={a.status === "in_chair" ? "onAccent" : "ink"}>
                        {a.customer.name}
                      </Body>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );

  const side = (
    <View style={{ width: wide ? 400 : "100%", gap: SPACE(2) }}>
      {walkIn && cal.data ? (
        <WalkIn slug={slug} staff={cal.data.staff} currency={salon.currency} onDone={() => setWalkIn(false)} />
      ) : (
        <>
          {offset === 0 && <Button label="Add walk-in" onPress={() => setWalkIn(true)} testID="admin-walk-in" />}
          {sel ? <ApptActions slug={slug} a={sel} zone={zone} collectHome={policies.data?.effective["collect.home"]} /> : <Note>Select a booking to see it here.</Note>}
        </>
      )}
    </View>
  );

  return (
    <Screen maxWidth={1440}>
      <View style={{ gap: SPACE(2) }}>
        <AdminNav slug={slug} current="calendar" name={salon.name} />
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE(2), flexWrap: "wrap" }}>
          <Display size={36}>{DateTime.fromISO(date, { zone }).toFormat("cccc d LLLL")}</Display>
          <Body tone="accent" accessibilityRole="button" onPress={() => setOffset(offset - 1)}>Previous</Body>
          <Body tone="accent" accessibilityRole="button" onPress={() => setOffset(0)}>Today</Body>
          <Body tone="accent" accessibilityRole="button" onPress={() => setOffset(offset + 1)}>Next</Body>
        </View>
        {cal.isPending && <Loading />}
        <ErrorNote error={cal.error} />
        {wide ? (
          <View style={{ flexDirection: "row", gap: SPACE(3), alignItems: "flex-start" }}>
            <View style={{ flex: 1 }}>{grid}</View>
            {side}
          </View>
        ) : (
          <>
            {side}
            {grid}
          </>
        )}
      </View>
    </Screen>
  );
}
