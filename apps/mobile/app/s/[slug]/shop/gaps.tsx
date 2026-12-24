import { useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { type Audience, type OutreachResult, useGaps, useOutreachPreview, useShopWrite } from "../../../../src/api/shop";
import { dayFrame, goBack, inWords, isDate, longDay, plural, type Shop, ShopGate, spans } from "../../../../src/shop/common";
import { clock, todayIn } from "../../../../src/state/time";
import { Body, Button, Comb, Display, ErrorNote, Field, LinkText, Load, Note, Panel, Radio, Screen, Section, Segmented, SheetRow, TopBar } from "../../../../src/ui/kit";

export default function FillGaps() {
  const { slug, date } = useLocalSearchParams<{ slug: string; date?: string }>();
  return <ShopGate slug={slug} path="shop/gaps" need="outreach">{(shop) => <GapsPage shop={shop} first={isDate(date) ? date : todayIn(shop.zone)} />}</ShopGate>;
}

const WHO: Record<Audience, { title: string; sub: string }> = {
  due: { title: "Due for a cut", sub: "Past their usual gap" },
  waitlist: { title: "On the waitlist", sub: "Asked for this day" },
  lapsed: { title: "Not seen in 3 months", sub: "They used to come" },
};

function emptyTitle(min: number) {
  if (min < 15) return "No empty chairs";
  if (min < 60) return `${min} empty minutes`;
  const h = Math.round(min / 60);
  return `${inWords(h)} empty ${h === 1 ? "hour" : "hours"}`;
}

function GapsPage({ shop, first }: { shop: Shop; first: string }) {
  const today = todayIn(shop.zone);
  const [date, setDate] = useState(first);
  const [audiences, setAudiences] = useState<Audience[]>(["due", "waitlist"]);
  const [text, setText] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [sent, setSent] = useState<OutreachResult | null>(null);
  const q = useGaps(shop.slug, date);
  const send = useShopWrite<OutreachResult>(shop.slug, ["gaps"]);
  const message = (text ?? q.data?.suggestedText ?? "").trim();
  // The count follows who is picked, not every letter typed.
  const preview = useOutreachPreview(shop.slug, date, audiences, q.data ? q.data.suggestedText || shop.salon.name : "");
  useEffect(() => { setSent(null); }, [date]);
  const tomorrow = DateTime.fromISO(today).plus({ days: 1 });
  const days = [{ key: today, label: "Today" }, { key: tomorrow.toISODate()!, label: "Tomorrow" }, { key: tomorrow.plus({ days: 1 }).toISODate()!, label: tomorrow.plus({ days: 1 }).toFormat("cccc") }];
  const n = preview.data?.willSend ?? 0;
  const left = preview.data?.skipped;
  const flip = (k: Audience) => setAudiences((a) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k]));

  if (sent) {
    return (
      <Screen header={<TopBar close onBack={() => goBack(shop.slug)} />} footer={<Button testID="gaps-done" label="Done" onPress={() => goBack(shop.slug)} />}>
        <Display>{sent.sent === 0 ? "No texts sent" : `${plural(sent.sent, "text")} sent`}</Display>
        <Body tone="muted">Bookings show up in the day as people answer.</Body>
        <Skipped s={sent.skipped} />
      </Screen>
    );
  }
  return (
    <Screen
      header={<TopBar onBack={() => goBack(shop.slug)} title={longDay(date)} />}
      footer={<>
        <ErrorNote error={send.error ?? preview.error} />
        <Button testID="gaps-send" busy={send.isPending} disabled={!q.data || preview.isPending || n === 0 || message.length === 0}
          label={audiences.length === 0 ? "Pick who gets it" : preview.isPending && q.data ? "Counting" : n === 0 ? "Nobody to text" : `Text ${plural(n, "person", "people")}`}
          onPress={() => send.mutate({ path: "outreach", body: { date, audiences, text: message, preview: false } }, { onSuccess: setSent })} />
      </>}
    >
      <Segmented label="Day" items={days.some((d) => d.key === date) ? days : [...days.slice(0, 2), { key: date, label: DateTime.fromISO(date).toFormat("ccc d") }]} value={date} onChange={(d) => { setDate(d); setText(null); }} />
      <Load q={q} rows={6}>{(g) => {
        const chairs = g.chairs.map((c) => ({ ...c, busyS: spans(c.busy, shop.zone, date), notWorking: c.working.length === 0 }));
        const { from, to } = dayFrame(shop.salon, date, chairs.flatMap((c) => c.busyS));
        const due = g.audience.find((a) => a.key === "due")?.count ?? 0;
        return (
          <>
            <Display>{emptyTitle(g.emptyMin)}</Display>
            <View style={{ gap: 14 }}>
              {chairs.filter((c) => !c.notWorking).map((c, i, a) => (
                <View key={c.staffId} style={{ gap: 4 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                    <Body size={15} weight="medium">{c.name}</Body>
                    <Body size={14} tone="muted" style={{ flexShrink: 1, textAlign: "right" }}>{c.gaps.length === 0 ? "Full" : c.gaps.slice(0, 2).map((x) => `${clock(x.start, shop.zone)} to ${clock(x.end, shop.zone)}`).join(", ") + (c.gaps.length > 2 ? ` and ${c.gaps.length - 2} more` : "")}</Body>
                  </View>
                  <Comb from={from} to={to} busy={c.busyS} tall="busy" height={i === a.length - 1 ? 52 : 30} labels={i === a.length - 1} label={`${c.name}: ${plural(c.gaps.length, "gap")}`} />
                </View>
              ))}
              {chairs.every((c) => c.notWorking) && <Body tone="muted">Nobody works this day.</Body>}
            </View>
            {g.emptyMin >= 15 && <Body tone="muted">{`Short strokes are empty.${due > 0 ? ` ${plural(due, "regular")} usually ${due === 1 ? "comes" : "come"} about now and ${due === 1 ? "has" : "have"} not booked.` : ""}`}</Body>}
            <Panel>
              {editing ? <Field testID="gaps-text" label="Text message" value={text ?? g.suggestedText} onChangeText={setText} multiline maxLength={300} size={17} hint={`${message.length} of 300`} /> : <Body testID="gaps-message">{message}</Body>}
              <LinkText testID="gaps-edit" label={editing ? "Done" : "Edit"} onPress={() => setEditing(!editing)} />
            </Panel>
            <Section title="Who gets it">
              <View>{g.audience.map((a, i) => (
                <SheetRow key={a.key} first={i === 0} role="checkbox" testID={`gaps-${a.key}`} left={String(a.count)} title={WHO[a.key].title}
                  sub={a.count === 0 ? "Nobody right now" : a.key === "waitlist" ? WHO.waitlist.sub : `${WHO[a.key].sub}. ${a.canText} said yes to offers`}
                  right={<Radio square on={audiences.includes(a.key)} />} onPress={() => flip(a.key)} />
              ))}</View>
            </Section>
            {left && audiences.length > 0 && <Skipped s={left} />}
            <Body size={15} tone="muted">Nobody hears from you more than twice a month.</Body>
          </>
        );
      }}</Load>
    </Screen>
  );
}

function Skipped({ s }: { s: OutreachResult["skipped"] }) {
  const why = [s.noConsent && `${s.noConsent} did not say yes to offers`, s.tooSoon && `${s.tooSoon} heard from you twice this month`, s.noPhone && `${s.noPhone} left no phone number`].filter(Boolean) as string[];
  return why.length ? <Note tone="muted">{`Left out: ${why.join(", ")}.`}</Note> : null;
}
