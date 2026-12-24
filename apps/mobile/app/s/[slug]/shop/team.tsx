import type { TimeOff } from "@strop/domain";
import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { View } from "react-native";
import { useEvaluation } from "../../../../src/api/hooks";
import { useShopWrite, useTimeOff } from "../../../../src/api/shop";
import { plural, type Shop, ShopGate, ShopNav } from "../../../../src/shop/common";
import { inZone, todayIn } from "../../../../src/state/time";
import { Body, Button, Display, ErrorNote, Initial, LinkText, Load, Num, RateMark, Screen, Section, SheetRow } from "../../../../src/ui/kit";

export default function Team() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <ShopGate slug={slug} path="shop/team" need={["evaluation", "team"]}>{(shop) => <TeamPage shop={shop} />}</ShopGate>;
}

const pct = (n: number | null) => (n === null ? null : `${Math.round(n * 100)}%`);

function TeamPage({ shop }: { shop: Shop }) {
  return (
    <Screen nav={<ShopNav shop={shop} current="team" />} header={<Display size={38} style={{ paddingTop: 12 }}>Team</Display>}>
      {shop.can("evaluation") && <Scores shop={shop} />}
      {shop.can("team") && <LinkText testID="team-invite" label="Invite a barber" onPress={() => router.push(`/s/${shop.slug}/admin/team` as never)} />}
      {shop.can("team") && <Asks shop={shop} />}
    </Screen>
  );
}

function Scores({ shop }: { shop: Shop }) {
  const today = todayIn(shop.zone);
  const q = useEvaluation(shop.slug, DateTime.fromISO(today).minus({ days: 29 }).toISODate()!, today);
  return (
    <>
      <Body tone="muted">Last 30 days. No ranking: a full chair and a loved chair are different strengths.</Body>
      <Load q={q}>{(e) => e.staff.length === 0 ? <Body>No barbers yet.</Body> : (
        <View>{e.staff.map((s, i) => {
          const parts = [s.returningRate !== null && `${pct(s.returningRate)} returning`, s.utilization !== null && `${pct(s.utilization)} booked`].filter(Boolean).join(", ");
          return <SheetRow key={s.staffId} first={i === 0} minHeight={80} testID={`team-${s.staffId}`} left={<Initial name={s.name} />} title={s.name} sub={s.visits === 0 ? "No visits yet" : parts}
            right={s.ratingService !== null ? <RateMark value={s.ratingService} /> : <Body size={14} tone="muted">Not rated</Body>} onPress={() => router.push(`/s/${shop.slug}/admin/team/${s.staffId}` as never)} />;
        })}</View>
      )}</Load>
    </>
  );
}

function when(o: TimeOff, zone: string) {
  const a = inZone(o.from, zone);
  // Whole days come as dates, the last one included.
  const b = inZone(o.to, zone);
  if (!o.allDay) return `${a.toFormat("h:mm")} ${a.toFormat("d LLL")}`;
  return a.hasSame(b, "day") ? a.toFormat("d LLL") : a.hasSame(b, "month") ? `${a.day}-${b.day} ${b.toFormat("LLL")}` : `${a.toFormat("d LLL")} ${b.toFormat("d LLL")}`;
}

function Asks({ shop }: { shop: Shop }) {
  const q = useTimeOff(shop.slug, true);
  const act = useShopWrite(shop.slug, ["time-off", "today", "calendar", "availability", "gaps"]);
  const [on, setOn] = useState("");
  const answer = (o: TimeOff, yes: boolean) => { setOn(`${o.id}${yes}`); act.mutate({ path: `time-off/${o.id}/${yes ? "approve" : "reject"}` }); };
  const coming = (q.data ?? []).filter((o) => o.status === "approved" && inZone(o.to, shop.zone).toISODate()! >= todayIn(shop.zone)).sort((a, b) => a.from.localeCompare(b.from));
  const asks = (q.data ?? []).filter((o) => o.status === "requested");
  const word = (o: TimeOff) => (o.kind === "break" ? "break" : "time off");
  const booked = (o: TimeOff) => (o.bookings === 0 ? "No bookings affected" : `${plural(o.bookings, "booking")} in that time`);
  return (
    <>
      <Section title="Waiting for you" action={asks.length ? <Num tone="muted">{String(asks.length)}</Num> : undefined}>
        <ErrorNote error={act.error} />
        <Load q={q} rows={1}>{() => asks.length === 0 ? <Body tone="muted">Nobody has asked for time off.</Body> : (
          <View>{asks.map((o, i) => (
            <SheetRow key={o.id} first={i === 0} left={when(o, shop.zone)} title={`${o.staffName}, ${word(o)}`}
              sub={<View style={{ gap: 8 }}><Body size={14} tone={o.bookings ? "alert" : "muted"}>{booked(o)}</Body>
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                  <Button small testID={`time-off-approve-${o.id}`} label="Approve" busy={act.isPending && on === `${o.id}true`} disabled={act.isPending} onPress={() => answer(o, true)} />
                  <Button small kind="quiet" testID={`time-off-reject-${o.id}`} label="Say no" busy={act.isPending && on === `${o.id}false`} disabled={act.isPending} onPress={() => answer(o, false)} />
                </View></View>} />
          ))}</View>
        )}</Load>
      </Section>
      {coming.length > 0 && <Section title="Away soon"><View>{coming.slice(0, 6).map((o, i) => <SheetRow key={o.id} first={i === 0} left={when(o, shop.zone)} title={`${o.staffName}, ${word(o)}`} sub={booked(o)} />)}</View></Section>}
    </>
  );
}
