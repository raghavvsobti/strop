import type { DueCustomer, MyChair } from "@strop/domain";
import { useState } from "react";
import { View } from "react-native";
import { type OutreachResult, useDue, useSend } from "../../../../src/api/chair";
import { useSalon } from "../../../../src/api/hooks";
import { countWord, firstName, plural, shortName } from "../../../../src/chair/logic";
import { SmallLink, useBack, useSlug, WithChair } from "../../../../src/chair/parts";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { Body, Button, Display, Empty, ErrorNote, Field, Hairline, Load, Screen, Sheet, TopBar } from "../../../../src/ui/kit";

export default function DueList() {
  return <WithChair>{(chair) => <Due chair={chair} />}</WithChair>;
}

function Due({ chair }: { chair: MyChair }) {
  const slug = useSlug();
  const back = useBack(slug);
  const q = useDue(slug, chair.staffId);
  const [to, setTo] = useState<DueCustomer[] | null>(null);
  const can = (q.data ?? []).filter((d) => d.canText);
  return (
    <Screen header={<TopBar onBack={back} title="Your regulars" />} footer={can.length > 1 ? <Button testID="due-text-all" label={`Text all ${countWord(can.length).toLowerCase()}`} onPress={() => setTo(can)} /> : undefined}>
      <Load q={q} rows={6}>{(due) => due.length === 0 ? <Empty title="Nobody is due" text="People show here when they pass their usual gap between visits." /> : (
        <>
          <View style={{ gap: 8 }}>
            <Display testID="due-title">{due.length === 1 ? "One is due back" : `${countWord(due.length)} are due back`}</Display>
            <Body tone="muted">Strokes are weeks since the last visit. The colored ones are past their usual gap.</Body>
          </View>
          <View>{due.map((d) => (
            <View key={d.customerId} testID="due-row">
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 8 }}>
                <View style={{ width: 112 }}><Body weight="semi">{shortName(d.name)}</Body><Body size={14} tone="muted">every {plural(d.usualWeeks, "week")}</Body></View>
                <Weeks since={d.weeksSince} usual={d.usualWeeks} />
                {d.canText ? <SmallLink testID="due-text" label="Text" onPress={() => setTo([d])} /> : <Body size={14} tone="muted">No texts</Body>}
              </View>
              <Hairline />
            </View>
          ))}</View>
          {due.some((d) => !d.canText) && <Body size={14} tone="muted">"No texts" means they have not turned on news from the shop, or had two texts this month.</Body>}
        </>
      )}</Load>
      <Sheet open={!!to} onClose={() => setTo(null)} label="Text them">{to && <TextForm key={to.map((x) => x.customerId).join()} slug={slug} staffId={chair.staffId} name={chair.name} to={to} onClose={() => setTo(null)} />}</Sheet>
    </Screen>
  );
}

function Weeks({ since, usual }: { since: number; usual: number }) {
  const t = useTheme();
  const n = Math.min(since, 16);
  return (
    <View accessible accessibilityLabel={`${plural(since, "week")} since the last visit`} style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 5, alignItems: "center" }}>
      {Array.from({ length: n }, (_, i) => <View key={i} style={{ width: 6, height: 30, backgroundColor: i < usual ? t.ink : t.accent }} />)}
      {since > n && <Body size={14} tone="muted">+{since - n}</Body>}
    </View>
  );
}

function TextForm({ slug, staffId, name, to, onClose }: { slug: string; staffId: string; name: string; to: DueCustomer[]; onClose: () => void }) {
  const salon = useSalon(slug).data!;
  const [text, setText] = useState(`It has been a while since your last visit. Want to book with ${name} at ${salon.name}?`);
  const send = useSend<OutreachResult>(slug, ["due"]);
  const one = to.length === 1 ? firstName(to[0]!.name) : null;
  const r = send.data;
  if (r) {
    const missed = r.skipped.noConsent + r.skipped.tooSoon + r.skipped.noPhone;
    return (
      <>
        <Display size={28}>{r.sent > 0 ? (one ? `Sent to ${one}` : `Sent to ${r.sent}`) : "Nothing was sent"}</Display>
        {missed > 0 && <Body tone="muted">{plural(missed, "person was", "people were")} left out: no news turned on, no phone, or texted twice in 30 days.</Body>}
        <Button testID="due-sent-done" label="Done" onPress={onClose} />
      </>
    );
  }
  return (
    <>
      <Display size={28}>{one ? `Text ${one}` : `Text ${to.length} people`}</Display>
      <Field testID="due-message" label="Message" value={text} onChangeText={setText} multiline maxLength={300} size={18} hint={`${300 - text.length} letters left. It comes from ${salon.name.replace(/\.$/, "")}.`} />
      <ErrorNote error={send.error} />
      <Button testID="due-send" label={one ? "Send the text" : `Send ${to.length} texts`} busy={send.isPending} disabled={!text.trim()}
        onPress={() => send.mutate({ path: "outreach", body: { audiences: ["due"], staffId, customerIds: to.map((x) => x.customerId), text: text.trim(), preview: false } })} />
    </>
  );
}
