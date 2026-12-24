import type { ShopScreen } from "@strop/domain";
import { useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useEffect, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useScreen } from "../../../src/api/shop";
import { Night, plural, useNow, useStayLit } from "../../../src/shop/common";
import { clock } from "../../../src/state/time";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { Body, Display, ErrorNote, Loading, Num } from "../../../src/ui/kit";

/** The screen on the wall. Public, first names only, refreshes by itself. Sizes follow the screen, to be read from three metres. */
export default function Wall() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <Night><WallPage slug={slug} /></Night>;
}

function WallPage({ slug }: { slug: string }) {
  const t = useTheme();
  const q = useScreen(slug);
  const local = useNow(1000);
  useStayLit();
  // The clock on a wall screen is often wrong. Follow the shop's.
  const [drift, setDrift] = useState(0);
  useEffect(() => { if (q.data) setDrift(Date.parse(q.data.now) - q.dataUpdatedAt); }, [q.data, q.dataUpdatedAt]);
  const { width, height } = useWindowDimensions();
  const now = local + drift;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.ground }}>
      {q.data ? <Board s={q.data} now={now} width={width} height={height} stale={local - q.dataUpdatedAt > 90_000} />
        : <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>{q.error ? <ErrorNote error={q.error} /> : <Loading />}</View>}
    </SafeAreaView>
  );
}

function Board({ s, now, width, height, stale }: { s: ShopScreen; now: number; width: number; height: number; stale: boolean }) {
  const t = useTheme();
  const zone = s.timezone;
  const on = s.chairs.filter((c) => c.state !== "off" || c.next);
  const flat = width > height;
  const perRow = Math.max(1, Math.min(on.length, flat ? (on.length > 4 ? Math.ceil(on.length / 2) : 4) : width < 520 ? 1 : 2));
  const rows = Math.max(1, Math.ceil(on.length / perRow));
  // One unit: 1 on a full HD wall screen with one row of chairs.
  const u = Math.max(0.34, Math.min(width / (perRow * 480), height / (flat ? 1080 * (rows > 1 ? rows * 0.66 : 1) : rows * 560 + 320)));
  const z = (n: number) => Math.round(n * u);
  const small = (n: number) => Math.max(14, z(n));
  const soonest = on.reduce<string | null>((m, c) => (c.next && (!m || c.next.at < m) ? c.next.at : m), null);
  const doing = (c: ShopScreen["chairs"][number]) => (c.state === "busy" ? (c.with ? `${c.with} in the chair` : "Busy") : c.state === "free" ? "Free now" : "Not in yet");
  const pad = Math.max(18, z(72));
  const gap = Math.max(14, z(36));
  const col = (width - pad * 2 - gap * (perRow - 1)) / perRow;
  const line = !s.line.open ? "The walk-in line is shut for now" : `${s.line.waitMin !== null && s.line.waitMin > 1 ? `Walk-in wait, about ${plural(s.line.waitMin, "minute")}` : "Walk in now, almost no wait"}. Join on your phone with the code`;
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, padding: pad, gap: z(40) }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap }}>
        <Display size={Math.max(24, z(60))} style={{ flexShrink: 1 }}>{s.name}</Display>
        <Num testID="screen-clock" size={Math.max(28, z(72))}>{DateTime.fromMillis(now, { zone }).toFormat("h:mm")}</Num>
      </View>
      {on.length === 0 ? <View style={{ flex: 1, justifyContent: "center" }}><Display size={Math.max(32, z(110))}>No chairs open right now</Display></View> : (
        <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", columnGap: gap, rowGap: z(48) }}>
          {on.map((c) => (
            <View key={c.staffId} testID={`screen-${c.staffId}`} style={{ width: col, borderTopWidth: Math.max(2, z(4)), borderColor: t.ink, paddingTop: z(28), justifyContent: "space-between", gap: z(28) }}>
              <View style={{ gap: z(10) }}>
                <Body size={small(46)} weight="semi" numberOfLines={1}>{c.name}</Body>
                <Body size={small(32)} tone="muted" numberOfLines={1}>{doing(c)}</Body>
              </View>
              {c.next ? (
                <View style={{ gap: z(6) }}>
                  <Body size={small(32)} tone="muted">Next</Body>
                  <Num size={Math.max(56, z(178))} tone={c.next.at === soonest ? "accent" : "ink"}>{clock(c.next.at, zone)}</Num>
                  <Body size={small(52)} weight="semi" numberOfLines={1}>{c.next.name}</Body>
                  <Body size={small(32)} tone="muted" numberOfLines={1}>{c.then ? `Then ${clock(c.then.at, zone)}, ${c.then.name}` : "\u00a0"}</Body>
                </View>
              ) : (
                <View style={{ gap: z(6) }}><Body size={small(32)} tone="muted">Next</Body><Body size={small(52)} weight="semi">{c.state === "free" ? "Walk in" : "Nobody booked"}</Body><Body size={small(32)}>{"\u00a0"}</Body></View>
              )}
            </View>
          ))}
        </View>
      )}
      <View style={{ borderTopWidth: Math.max(1.5, z(3)), borderColor: t.ink }}>
        <View style={{ height: z(4) + 1 }} />
        <View style={{ borderTopWidth: Math.max(1.5, z(3)), borderColor: t.ink, paddingTop: z(28), flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: gap, rowGap: 8 }}>
          <Body testID="screen-line" size={Math.max(16, z(38))} weight="semi" style={{ flexShrink: 1 }}>{line}</Body>
          {s.line.open && <Num size={Math.max(36, z(100))} tone="accent">{s.slug}</Num>}
        </View>
        {stale && <Body size={small(28)} tone="alert">{`No connection. Last news at ${clock(s.now, zone)}.`}</Body>}
      </View>
    </ScrollView>
  );
}
