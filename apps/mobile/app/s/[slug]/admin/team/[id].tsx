import type { Growth } from "@strop/domain";
import { useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { Platform, View } from "react-native";
import { useGrowth, useWrite } from "../../../../../src/api/console";
import { Page, useConsole } from "../../../../../src/console/frame";
import { Check, Form, Input, percent, plural, Row, WeekBars } from "../../../../../src/console/parts";
import { Body, Button, ErrorNote, Hairline, Load, Note, Section, Segmented, SheetRow } from "../../../../../src/ui/kit";

type Key = "beard" | "returning" | "cut" | "service" | "booked" | "onTime";
const one = (v: number) => v.toFixed(1);
const MEASURES: { key: Key; title: string; rating: boolean }[] = [
  { key: "beard", title: "Beard rating", rating: true }, { key: "returning", title: "Customers who came back", rating: false },
  { key: "cut", title: "Cut rating", rating: true }, { key: "booked", title: "Chair booked", rating: false },
  { key: "service", title: "Service rating", rating: true }, { key: "onTime", title: "Started on time", rating: false },
];

/** Only what the figures say: where the last weeks moved, and where he is under the salon's middle. */
function talk(g: Growth) {
  const out: { mark: string; bad: boolean; title: string; sub: string }[] = [];
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  for (const m of MEASURES) {
    const v = g.weeks.map((w) => w[m.key]).filter((x): x is number => x !== null);
    const say = m.rating ? one : percent;
    if (v.length >= 4) {
      const half = Math.floor(v.length / 2), a = mean(v.slice(0, half)), b = mean(v.slice(half)), d = b - a;
      if (Math.abs(d) >= (m.rating ? 0.2 : 0.05)) out.push({ mark: d > 0 ? "+" : "-", bad: d < 0, title: `${m.title} ${d > 0 ? "is up" : "is down"}`, sub: `${say(a)} in the first half, ${say(b)} since` });
    }
    const mid = g.median[m.key];
    if (v.length && mid !== null) {
      const avg = mean(v);
      if (mid - avg >= (m.rating ? 0.2 : 0.08)) out.push({ mark: say(avg), bad: true, title: `${m.title} is under the middle`, sub: `The salon's middle is ${say(mid)}` });
    }
  }
  return out.slice(0, 5);
}

export default function BarberPage() {
  const { slug } = useConsole();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [weeks, setWeeks] = useState<"4" | "12">("12");
  const q = useGrowth(slug, id, Number(weeks));
  return (
    <Page title={q.data?.name ?? "Barber"} actions={
      <>
        <View style={{ width: 260 }}><Segmented label="Time" items={[{ key: "4", label: "4 weeks" }, { key: "12", label: "12 weeks" }]} value={weeks} onChange={setWeeks} /></View>
        {Platform.OS === "web" && <Button small kind="line" testID="barber-print" label="Print for the talk" onPress={() => window.print()} />}
      </>
    }>
      <Load q={q} rows={8}>{(g) => {
        const points = talk(g);
        const visits = g.weeks.reduce((n, w) => n + w.visits, 0);
        return (
          <View style={{ gap: 36 }}>
            <Row basis={340} gap={48}>{MEASURES.map((m) => <WeekBars key={m.key} title={m.title} values={g.weeks.map((w) => w[m.key])} middle={g.median[m.key]} from={m.rating ? 3 : 0} to={m.rating ? 5 : 1} say={m.rating ? one : percent} />)}</Row>
            <Body size={14} tone="muted">Ratings are drawn from 3 to 5, shares from 0% to 100%.</Body>
            <Row basis={340} gap={48}>
              <Section title="What to talk about">
                {points.length === 0 ? <Body tone="muted">{visits ? "Nothing moved much, and nothing is far under the salon's middle." : "No visits in this time."}</Body>
                  : <View>{points.map((p, i) => <SheetRow key={p.title} first={i === 0} left={p.mark} leftTone={p.bad ? "alert" : "accent"} title={p.title} sub={p.sub} />)}</View>}
                {g.quote && <Note>{g.quote.by}: {g.quote.text}</Note>}
              </Section>
              <Agreed g={g} />
            </Row>
            <Body size={15} tone="muted">{g.name} sees the same page on his phone. Nothing here is hidden from him. {plural(visits, "visit")} in this time.</Body>
          </View>
        );
      }}</Load>
    </Page>
  );
}

function Agreed({ g }: { g: Growth }) {
  const { slug } = useConsole();
  const save = useWrite(slug, ["growth"]);
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const badDue = due && !(/^\d{4}-\d{2}-\d{2}$/.test(due) && DateTime.fromISO(due).isValid) ? "Write it like 2027-01-15, or leave it empty" : null;
  const off = !text.trim() || !!badDue || save.isPending;
  const add = () => save.mutate({ path: `staff/${g.staffId}/agreements`, method: "POST", body: { text: text.trim(), ...(due ? { due } : {}) } }, { onSuccess: () => { setText(""); setDue(""); } });
  return (
    <Section title="Agreed together">
      <View>
        <Hairline />
        {g.agreements.length === 0 && <Body tone="muted" style={{ paddingVertical: 12 }}>Nothing agreed yet. Write it down here and both of you see it.</Body>}
        {g.agreements.map((a) => <View key={a.id}><Check testID={`agreed-${a.id}`} label={a.text} sub={a.due ? DateTime.fromISO(a.due).toFormat("d LLLL") : "No date"} on={a.done} disabled={save.isPending} onChange={(done) => save.mutate({ path: `agreements/${a.id}`, method: "PATCH", body: { done } })} /><Hairline /></View>)}
      </View>
      <Form onSubmit={add} disabled={off} gap={12}>
        <Row basis={150}><Input testID="agreed-text" label="Add something" value={text} onChangeText={setText} maxLength={200} /><Input testID="agreed-due" label="By, if there is a date" placeholder="2027-01-15" value={due} onChangeText={setDue} error={badDue} /></Row>
        <ErrorNote error={save.error} />
        <View style={{ alignSelf: "flex-start" }}><Button small kind="line" testID="agreed-add" label="Add" busy={save.isPending} disabled={off && !save.isPending} onPress={add} /></View>
      </Form>
    </Section>
  );
}
