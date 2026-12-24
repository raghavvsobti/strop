import type { LinePlace, LineShop, MyChair } from "@strop/domain";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useLineShop, useSend } from "../../../../src/api/chair";
import { useCalendar, useSalon, useServices, useStaff } from "../../../../src/api/hooks";
import { endsAt, firstName, isAhead, lateFor, ms, nextUp, plural, serviceMinutes } from "../../../../src/chair/logic";
import { NextPanel } from "../../../../src/chair/NextPanel";
import { callUrl, ChairNav, openUrl, useBack, useNow, useSlug, useViewer, VisitRow, WithChair } from "../../../../src/chair/parts";
import { clock, money, todayIn } from "../../../../src/state/time";
import { Body, Button, Display, Empty, ErrorNote, LinkText, Load, Note, Num, Screen, Section, Sheet, SheetRow, TopBar } from "../../../../src/ui/kit";

type Person = LineShop["people"][number];
export default function ChairLine() {
  return <WithChair tab="today">{(chair) => <Line chair={chair} />}</WithChair>;
}

/** Booked and walk-in in one list, with what taking somebody does to the next booking. */
function Line({ chair }: { chair: MyChair }) {
  const slug = useSlug();
  const back = useBack(slug);
  const { shopSide } = useViewer(slug);
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const line = useLineShop(slug);
  const cal = useCalendar(slug, todayIn(zone));
  const catalog = useServices(slug).data;
  const team = (useStaff(slug).data ?? []).filter((s) => s.id !== chair.staffId);
  const send = useSend<unknown>(slug, ["screen"]);
  const now = useNow(20_000);
  const [picked, setPicked] = useState<Person | null>(null);

  const mine = (cal.data?.appointments ?? []).filter((a) => a.staff.id === chair.staffId);
  const current = nextUp(mine);
  const busy = mine.find((a) => a.status === "in_chair");
  const booked = mine.filter(isAhead).sort((a, b) => ms(a.start) - ms(b.start));
  const free = busy ? Math.max(now, endsAt(busy)) : now;
  /** The next booking, and by how many minutes it slips if this person goes first. */
  const push = (p: LinePlace) => {
    const next = booked[0] ?? null;
    const late = next ? lateFor(free + serviceMinutes(p.serviceIds, catalog) * 60_000, next) : 0;
    return { next, late: next && ms(next.start) > now ? late : 0 };
  };
  const run = (path: string, body?: unknown, then?: () => void) => send.mutate({ path, body }, { onSuccess: () => { setPicked(null); then?.(); } });
  const seat = (p: Person) => run(`line/${p.id}/seat`, { staffId: chair.staffId }, () => router.replace(`/s/${slug}/chair` as never));

  return (
    <Screen header={<TopBar onBack={back} title="The line" />} nav={<ChairNav slug={slug} current="today" />} onRefresh={() => { void line.refetch(); }} refreshing={line.isRefetching}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><Display>Next up</Display><Num size={24} tone="muted">{clock(new Date(now).toISOString(), zone)}</Num></View>
      {current && <NextPanel slug={slug} a={current} zone={zone} />}
      <Load q={line}>{(l) => {
        const people = l.people.filter((p) => (p.status === "waiting" || p.status === "arrived") && (!p.staff || p.staff.id === chair.staffId));
        const first = people[0];
        const p = first ? push(first) : null;
        const after = booked.filter((b) => b.id !== current?.id);
        return (
          <>
            {!l.open && <Note>The line is closed. Nobody new can join.</Note>}
            {people.length === 0 ? <Empty title="Nobody is waiting" text={l.open ? "Walk-ins show here when they join the line." : undefined} /> : (
              <Section title={current ? "After this" : "Waiting"}>
                <View>{people.map((x, i) => (
                  <SheetRow key={x.id} testID={`line-person-${i}`} first={i === 0} selected={i === 0} left={x.status === "arrived" ? "Here" : clock(x.expectedAt, zone)} title={x.name}
                    sub={`Walk-in, waiting ${plural(x.waitedMin, "minute")}. ${x.services}${x.staff ? "" : ". Any barber"}`} right={money(x.priceMinor, salon.currency)} onPress={() => setPicked(x)} />
                ))}</View>
              </Section>
            )}
            {first && p?.next && p.late > 0 && <Note>{firstName(first.name)} would push {firstName(p.next.customer.name)} at {clock(p.next.start, zone)} {plural(p.late, "minute")} late.</Note>}
            {!picked && <ErrorNote error={send.error} />}
            {first && !busy && current?.status !== "checked_in" && <Button kind={current ? "line" : "primary"} testID="line-seat-first" label={`Take ${firstName(first.name)} now`} busy={send.isPending && !picked} onPress={() => seat(first)} />}
            {after.length > 0 && <Section title="Booked"><View>{after.map((a, i) => <VisitRow key={a.id} slug={slug} a={a} zone={zone} first={i === 0} />)}</View></Section>}
            {shopSide && <LinkText testID="line-toggle" label={l.open ? "Close the line for today" : "Open the line"} onPress={() => { if (!send.isPending) send.mutate({ path: "line/shop", method: "PUT", body: { open: !l.open } }); }} />}
          </>
        );
      }}</Load>
      <Sheet open={!!picked} onClose={() => { send.reset(); setPicked(null); }} label="A person in the line">
        {picked && (() => {
          const { next, late } = push(picked);
          const name = firstName(picked.name);
          return (
            <>
              <Display size={28}>{picked.name}</Display>
              <Body tone="muted">{picked.services}. Waiting {plural(picked.waitedMin, "minute")}.</Body>
              {next && <Body weight="medium" tone={late ? "alert" : "ink"}>{late ? `${next.customer.name} at ${clock(next.start, zone)} would start ${plural(late, "minute")} late.` : `Next booking is ${next.customer.name} at ${clock(next.start, zone)}.`}</Body>}
              {busy && <Body tone="muted">{busy.customer.name} is still in your chair.</Body>}
              <ErrorNote error={send.error} />
              <Button testID="line-seat" label={`Take ${name} now`} disabled={!!busy} busy={send.isPending} onPress={() => seat(picked)} />
              {picked.phone && <Button kind="line" label={`Call ${name}`} onPress={() => { void openUrl(callUrl(picked.phone!)); }} />}
              {team.length > 0 && <Section title={`Give ${name} to`}><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{team.map((s) => <Button key={s.id} small kind="quiet" testID={`line-give-${s.name.toLowerCase()}`} label={s.name} disabled={send.isPending} onPress={() => run(`line/${picked.id}/assign`, { staffId: s.id })} />)}</View></Section>}
              <Button kind="stop" testID="line-skip" label={`${name} is not here, skip`} disabled={send.isPending} onPress={() => run(`line/${picked.id}/skip`)} />
            </>
          );
        })()}
      </Sheet>
    </Screen>
  );
}
