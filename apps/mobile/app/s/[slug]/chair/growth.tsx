import type { Agreement, Growth } from "@strop/domain";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useGrowth, useSend } from "../../../../src/api/chair";
import { firstName } from "../../../../src/chair/logic";
import { useBack, useSlug, WithChair } from "../../../../src/chair/parts";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { Body, Button, Display, Empty, ErrorNote, Hairline, Load, Num, Panel, Radio, Screen, Section, Sheet, SheetRow, TopBar } from "../../../../src/ui/kit";
import { DateTime } from "luxon";

export default function GrowthScreen() {
  return <WithChair>{(chair) => <Mine staffId={chair.staffId} />}</WithChair>;
}

const METRICS = [
  { key: "cut", label: "Cut rating", up: "Cuts are up", rate: true },
  { key: "beard", label: "Beard rating", up: "Beards are up", rate: true },
  { key: "service", label: "Service rating", up: "Service is up", rate: true },
  { key: "returning", label: "Came back", up: "More people come back", rate: false },
  { key: "booked", label: "Chair booked", up: "Your chair is fuller", rate: false },
  { key: "onTime", label: "Starts on time", up: "You start on time more", rate: false },
] as const;
type Metric = (typeof METRICS)[number];
const show = (m: Metric, v: number | null) => (v === null ? "No data" : m.rate ? v.toFixed(1) : `${Math.round(v * 100)}%`);

/** First half of the weeks against the second half. */
function halves(g: Growth, m: Metric) {
  const avg = (w: Growth["weeks"]) => { const v = w.map((x) => x[m.key]).filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const mid = Math.floor(g.weeks.length / 2);
  return { was: avg(g.weeks.slice(0, mid)), is: avg(g.weeks.slice(mid)) };
}

function Mine({ staffId }: { staffId: string }) {
  const slug = useSlug();
  const back = useBack(slug);
  const q = useGrowth(slug, staffId);
  const [chosen, setChosen] = useState<Metric["key"] | null>(null);
  const [talk, setTalk] = useState(false);
  const agreed = q.data?.agreements ?? [];
  return (
    <Screen header={<TopBar onBack={back} title="Last 12 weeks" />} footer={agreed.length > 0 ? <Button testID="growth-agreed" label="See what we agreed" onPress={() => setTalk(true)} /> : undefined}>
      <Load q={q} rows={6}>{(g) => {
        const has = METRICS.filter((m) => g.weeks.some((w) => w[m.key] !== null));
        if (!has.length) return <Empty title="Nothing to show yet" text="Ratings and numbers show here after your first visits." />;
        // Ratings run 1 to 5 and shares 0 to 1: compare both as a part of their range.
        const gain = (m: Metric) => { const { was, is } = halves(g, m); return was === null || is === null ? 0 : (is - was) / (m.rate ? 4 : 1); };
        const best = [...has].sort((a, b) => gain(b) - gain(a))[0]!;
        const m = has.find((x) => x.key === chosen) ?? best;
        return (
          <>
            <Display testID="growth-title">{gain(best) > 0.01 ? `${best.up}, ${firstName(g.name)}` : `Holding steady, ${firstName(g.name)}`}</Display>
            <Chart g={g} m={m} />
            <View>
              <Hairline />
              {has.map((x) => {
                const { was, is } = halves(g, x);
                const on = x.key === m.key;
                return (
                  <Pressable key={x.key} testID={`growth-${x.key}`} accessibilityRole="radio" aria-checked={on} accessibilityLabel={`${x.label}, ${show(x, is)}, was ${show(x, was)}`} onPress={() => setChosen(x.key)}>
                    <View style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12 }}>
                      <Body weight="semi" tone={on ? "accent" : "ink"} style={{ flex: 1 }}>{x.label}</Body>
                      <Num>{show(x, is)}</Num>
                      <Body size={14} tone="muted" style={{ width: 78, textAlign: "right" }}>{was === null ? "" : `was ${show(x, was)}`}</Body>
                    </View>
                    <Hairline />
                  </Pressable>
                );
              })}
            </View>
            <Body size={14} tone="muted">The last six weeks against the six before.</Body>
            {g.quote && <Panel><Body size={15} tone="muted">What a customer said</Body><Body size={19} weight="medium">{g.quote.text}</Body><Body size={15} tone="muted">{g.quote.by}</Body></Panel>}
          </>
        );
      }}</Load>
      <Sheet open={talk} onClose={() => setTalk(false)} label="What we agreed">
        <Section title="What we agreed"><AgreedList slug={slug} list={agreed} /></Section>
        <Button kind="line" label="Close" onPress={() => setTalk(false)} />
      </Sheet>
    </Screen>
  );
}

function AgreedList({ slug, list }: { slug: string; list: Agreement[] }) {
  const send = useSend<Agreement>(slug, ["growth"]);
  return (
    <>
      <View>{list.map((x, i) => (
        <SheetRow key={x.id} testID={`agreement-${i}`} role="checkbox" first={i === 0} selected={x.done} label={x.text} left={<Radio square on={x.done} />} title={x.text} sub={x.done ? "Done" : x.due ? `By ${DateTime.fromISO(x.due).toFormat("d LLL")}` : ""}
          onPress={() => { if (!send.isPending) send.mutate({ path: `agreements/${x.id}`, method: "PATCH", body: { done: !x.done } }); }} />
      ))}</View>
      <ErrorNote error={send.error} />
    </>
  );
}

/** One stroke per week. The dashed line is the middle of the shop. */
function Chart({ g, m }: { g: Growth; m: Metric }) {
  const t = useTheme();
  const values = g.weeks.map((w) => w[m.key]);
  const median = g.median[m.key];
  const all = [...values, median].filter((v): v is number => v !== null);
  const lo = m.rate ? Math.max(0, Math.min(4, Math.floor(Math.min(...all)) - 0.5)) : 0;
  const hi = m.rate ? 5 : Math.min(1, Math.ceil(Math.max(0.1, ...all) * 11.5) / 10);
  const H = 130;
  const h = (v: number) => Math.max(4, ((v - lo) / (hi - lo)) * H);
  const latest = [...values].reverse().find((v) => v !== null) ?? null;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><Body tone="muted">{m.label}</Body><Num size={40}>{show(m, latest)}</Num></View>
      <View accessible accessibilityLabel={`${m.label} by week. ${values.map((v) => show(m, v)).join(", ")}`} style={{ height: H, flexDirection: "row", alignItems: "flex-end" }}>
        {values.map((v, i) => <View key={i} style={{ flex: 1 }}><View style={{ width: 12, height: v === null ? 3 : h(v), backgroundColor: v === null ? t.line : i === values.length - 1 ? t.accent : t.ink }} /></View>)}
        {median !== null && <View style={{ position: "absolute", start: 0, end: 0, bottom: h(median), flexDirection: "row", gap: 5, overflow: "hidden" }}>{Array.from({ length: 60 }, (_, i) => <View key={i} style={{ width: 7, height: 2, backgroundColor: t.muted }} />)}</View>}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Body size={14} tone="muted">12 weeks ago</Body><Body size={14} tone="muted">This week</Body></View>
      <Body size={14} tone="muted">{median !== null ? `Dashed is the middle of the shop, ${show(m, median)}. ` : ""}{m.rate && lo > 0 ? `Strokes start at ${lo}.` : ""}</Body>
    </View>
  );
}
