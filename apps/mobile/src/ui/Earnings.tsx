import { DateTime } from "luxon";
import { View } from "react-native";
import { useEarnings, useEvaluation } from "../api/hooks";
import { money } from "../state/time";
import { SPACE } from "../theme/tokens";
import { Bars } from "./Bars";
import { Body, ErrorNote, Hairline, Mono, Note, Section, Skeleton } from "./kit";
import { TickMeter } from "./marks";

/** A barber's own week: money earned per day, tips, and his ratings next to the salon median. */
export function Earnings({ slug, staffId, zone, currency }: { slug: string; staffId: string; zone: string; currency: string }) {
  const today = DateTime.now().setZone(zone).startOf("day");
  const from = today.minus({ days: 6 }).toISODate()!;
  const to = today.toISODate()!;
  const e = useEarnings(slug, staffId, from, to);
  const month = useEvaluation(slug, today.minus({ days: 29 }).toISODate()!, to);
  const card = month.data?.staff.find((c) => c.staffId === staffId);
  const med = month.data?.salonMedian;
  if (e.isPending) return <Skeleton rows={4} />;
  return (
    <View style={{ gap: SPACE(3) }}>
      <ErrorNote error={e.error ?? month.error} />
      {e.data && (
        <>
          <View style={{ gap: SPACE(0.5) }}>
            <Body tone="muted">You earned, last 7 days</Body>
            <Mono size={56} testID="earned-total">{money(e.data.earnedMinor, currency)}</Mono>
            <Body tone="muted">
              {e.data.visits} paid visits · {money(e.data.tipsMinor, currency)} of it in tips
            </Body>
          </View>
          <Section title="By day">
            <Bars id="earn" maxWidth={672} rows={e.data.byDay.map((d) => ({ label: DateTime.fromISO(d.date).toFormat("ccc d"), value: d.earnedMinor }))} format={(v) => (v ? money(v, currency) : "Off")} />
          </Section>
        </>
      )}
      <Hairline />
      <Section title="Your ratings, last 30 days">
        {card && card.reviews > 0 ? (
          ([["Cut", card.ratingCut, med?.ratingCut], ["Beard", card.ratingBeard, med?.ratingBeard], ["Service", card.ratingService, med?.ratingService]] as const).map(([label, v, m]) =>
            v === null ? null : (
              <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: SPACE(1.5), flexWrap: "wrap" }}>
                <Body style={{ width: 60 }}>{label}</Body>
                <TickMeter value={v} />
                <Mono>{v.toFixed(1)}</Mono>
                {m != null && <Body size={13} tone="muted">salon {m.toFixed(1)}</Body>}
              </View>
            ),
          )
        ) : (
          <Note>No reviews in the last 30 days yet.</Note>
        )}
        {card && (
          <Body tone="muted">
            {card.returningRate !== null ? `${Math.round(card.returningRate * 100)}% of your visits were returning customers. ` : ""}
            {card.utilization !== null ? `Your chair was booked ${Math.round(card.utilization * 100)}% of your hours.` : ""}
          </Body>
        )}
        <Note>Only you and the salon's managers see this.</Note>
      </Section>
    </View>
  );
}
