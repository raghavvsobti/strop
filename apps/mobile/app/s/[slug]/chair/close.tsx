import type { MyChair } from "@strop/domain";
import { router } from "expo-router";
import { View } from "react-native";
import { useCalendar, useEarnings, useSalon } from "../../../../src/api/hooks";
import { countWord, isOver, isPaid, ms } from "../../../../src/chair/logic";
import { Night, useBack, useSlug, VisitRow, WithChair } from "../../../../src/chair/parts";
import { inZone, money, todayIn } from "../../../../src/state/time";
import { Body, Button, Display, Load, MoneyLine, Screen, Section, Tally, TopBar, TotalLine } from "../../../../src/ui/kit";

export default function MyClose() {
  return <WithChair>{(chair) => <Night><Close chair={chair} /></Night>}</WithChair>;
}

/** His own day: how many, what is still open, and what is his. The drawer is counted by the shop. */
function Close({ chair }: { chair: MyChair }) {
  const slug = useSlug();
  const back = useBack(slug);
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const solo = salon.kind === "solo";
  const today = todayIn(zone);
  const cal = useCalendar(slug, today);
  const earned = useEarnings(slug, chair.staffId, today, today);
  return (
    <Screen header={<TopBar onBack={back} title={inZone(new Date().toISOString(), zone).toFormat("cccc d LLLL")} />}
      footer={solo
        ? <Button testID="myclose-shop" label="Count the cash and close" onPress={() => router.push(`/s/${slug}/shop/close` as never)} />
        : <Button testID="myclose-done" label="Done" onPress={() => router.replace(`/s/${slug}/chair` as never)} />}>
      <Load q={cal}>{(c) => {
        const mine = c.appointments.filter((a) => a.staff.id === chair.staffId && !["held", "requested", "expired", "declined"].includes(a.status));
        const paid = mine.filter(isPaid).length;
        const open = mine.filter((a) => !isPaid(a) && !isOver(a)).sort((a, b) => ms(a.start) - ms(b.start));
        const visits = `${countWord(paid)} ${paid === 1 ? "visit" : "visits"}.`;
        return (
          <>
            <View style={{ flexGrow: 1, justifyContent: "center", gap: 24, paddingVertical: 24 }}>
              {paid > 0 && <Tally count={paid} height={84} />}
              <Display size={46} testID="myclose-title">{paid === 0 && open.length === 0 ? "No visits today." : `${visits}\n${open.length ? `${countWord(open.length)} still open.` : "All settled."}`}</Display>
            </View>
            {open.length > 0 && <Section title="Settle these first"><View>{open.map((a, i) => <VisitRow key={a.id} slug={slug} a={a} zone={zone} first={i === 0} />)}</View></Section>}
          </>
        );
      }}</Load>
      <Load q={earned} rows={2}>{(e) => (
        <View style={{ gap: 6 }}>
          <MoneyLine label={solo ? "Visits" : "Your share of the visits"} value={money(e.earnedMinor - e.tipsMinor, salon.currency)} />
          <MoneyLine label="Tips" value={money(e.tipsMinor, salon.currency)} />
          <TotalLine testID="myclose-total" label="Yours today" value={money(e.earnedMinor, salon.currency)} size={54} />
          {!solo && <Body size={14} tone="muted">The shop counts the drawer and closes the day.</Body>}
        </View>
      )}</Load>
    </Screen>
  );
}
