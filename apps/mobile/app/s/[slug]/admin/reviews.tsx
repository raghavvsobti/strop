import type { ReviewRow } from "@strop/domain";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useReviews, useWrite } from "../../../../src/api/console";
import { Page, useConsole } from "../../../../src/console/frame";
import { Form, Input, Split } from "../../../../src/console/parts";
import { clock, inZone } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { Body, Button, Display, Empty, ErrorNote, Load, MoneyLine, Num, Section, Segmented, Sheet } from "../../../../src/ui/kit";

const lowest = (r: ReviewRow) => Math.min(...[r.service, r.cut, r.beard].filter((x): x is number => x !== null));

export default function ReviewsPage() {
  const { slug, zone, width } = useConsole();
  const [filter, setFilter] = useState<"all" | "unanswered" | "low">("all");
  const q = useReviews(slug, filter);
  const [id, setId] = useState<string | null>(null);
  const [shown, setShown] = useState(20);
  const two = width >= 1160;
  const t = useTheme();
  const picked = q.data?.find((r) => r.id === id) ?? (two ? q.data?.[0] : undefined);
  const list = (rows: ReviewRow[]) => (
    <View style={{ gap: 16 }}><View>{rows.slice(0, shown).map((r) => {
      const n = lowest(r), on = two && r.id === picked?.id;
      return (
        <Pressable key={r.id} testID={`review-${r.id}`} accessibilityRole="button" aria-selected={on} onPress={() => setId(r.id)} style={{ flexDirection: "row", gap: 16, paddingVertical: 16, paddingHorizontal: on ? 14 : 0, backgroundColor: on ? t.surface : "transparent", borderBottomWidth: 1, borderColor: t.line }}>
          <Num size={44} tone={n < 4 ? "alert" : "ink"} style={{ width: 38 }} accessibilityLabel={`${n} of 5`}>{n}</Num>
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Body size={15} tone="muted"><Body weight="semi">{r.by} </Body>{r.services} with {r.staff.name}, {inZone(r.at, zone).toFormat("d LLLL")}</Body>
            {r.comment ? <Body size={18}>{r.comment}</Body> : <Body tone="muted">No words, only the rating.</Body>}
            <Body size={15} weight="semi" tone={r.hidden || r.reply || n >= 4 ? "muted" : "alert"}>{r.hidden ? "Hidden from your page" : r.reply ? "Answered" : n >= 4 ? "Shown on your page" : "Not answered"}</Body>
          </View>
        </Pressable>
      );
    })}</View>{rows.length > shown && <Button small kind="line" testID="review-more" label={`Show more, ${rows.length - shown} left`} onPress={() => setShown(shown + 20)} />}</View>
  );
  return (
    <Page title="Reviews" actions={<View style={{ width: 320, maxWidth: "100%" }}><Segmented label="Show" items={[{ key: "all", label: "All" }, { key: "unanswered", label: "To answer" }, { key: "low", label: "Under 4" }]} value={filter} onChange={(f) => { setFilter(f); setId(null); setShown(20); }} /></View>}>
      <Load q={q} rows={5}>{(rows) => rows.length === 0
        ? <Empty title={filter === "all" ? "No reviews yet" : filter === "low" ? "None under 4" : "All answered"} text={filter === "all" ? "Customers can rate a visit once it is paid." : undefined} />
        : two ? <Split sideWidth={480} main={list(rows)} side={picked ? <Answer key={picked.id} r={picked} /> : null} /> : list(rows)}</Load>
      {!two && picked && <Sheet open onClose={() => setId(null)} label={`Answer ${picked.by}`}><Answer key={picked.id} r={picked} /></Sheet>}
    </Page>
  );
}

function Answer({ r }: { r: ReviewRow }) {
  const { slug, zone, can } = useConsole();
  const reply = useWrite(slug, ["reviews", "profile", "today"]);
  const show = useWrite(slug, ["reviews", "profile", "today"]);
  const [text, setText] = useState(r.reply ?? "");
  const [hiding, setHiding] = useState(false);
  const [reason, setReason] = useState("");
  const wait = r.startedAt ? Math.round((Date.parse(r.startedAt) - Date.parse(r.bookedAt)) / 60000) : null;
  const send = () => reply.mutate({ path: `reviews/${r.id}/reply`, method: "POST", body: { text: text.trim() } });
  const hide = () => show.mutate({ path: `reviews/${r.id}/hide`, method: "POST", body: { reason: reason.trim() } }, { onSuccess: () => setHiding(false) });
  const off = !text.trim() || text.trim() === r.reply || reply.isPending;
  return (
    <View style={{ gap: 20 }}>
      <Display size={28}>Answer {r.by}</Display>
      <Form onSubmit={send} disabled={off}><Input testID="review-reply" label="Your reply" multiline value={text} onChangeText={setText} maxLength={500} size={17} hint="Everyone sees the reply." /></Form>
      <ErrorNote error={reply.error} />
      <Button testID="review-send" label={r.reply ? "Change the reply" : "Send reply"} busy={reply.isPending} disabled={off && !reply.isPending} onPress={send} />
      <Section title="What happened" gap={0}>
        <MoneyLine label="Booked for" value={clock(r.bookedAt, zone)} />
        <MoneyLine label="In the chair" value={r.startedAt ? clock(r.startedAt, zone) : "Not noted"} />
        {wait !== null && wait > 0 && <MoneyLine label="He waited" value={`${wait} min`} tone={wait >= 10 ? "alert" : undefined} />}
        <MoneyLine label="Service" value={String(r.service)} />
        {r.cut !== null && <MoneyLine label="Cut" value={String(r.cut)} />}
        {r.beard !== null && <MoneyLine label="Beard" value={String(r.beard)} />}
      </Section>
      {can("refunds") && <Button kind="line" testID="review-refund" label="Give money back" onPress={() => router.push(`/s/${slug}/shop/refund/${r.appointmentId}`)} />}
      <ErrorNote error={show.error} />
      {r.hidden ? <Button kind="line" testID="review-show" label="Show it on your page again" busy={show.isPending} onPress={() => show.mutate({ path: `reviews/${r.id}/show`, method: "POST" })} />
        : !hiding ? <Button kind="stop" testID="review-hide" label="Hide it from your page" onPress={() => setHiding(true)} />
        : <Form onSubmit={hide} disabled={!reason.trim() || show.isPending}><Input testID="review-reason" autoFocus label="Why it should not show" value={reason} onChangeText={setReason} maxLength={200} hint="Kept with your name. Hide what is rude or not about you, not what is only low." /><Button kind="stop" testID="review-hide-yes" label="Hide it" busy={show.isPending} disabled={!reason.trim()} onPress={hide} /></Form>}
    </View>
  );
}
