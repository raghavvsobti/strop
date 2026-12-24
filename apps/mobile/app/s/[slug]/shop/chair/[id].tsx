import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { View } from "react-native";
import { useCalendar } from "../../../../../src/api/hooks";
import { dayFrame, goBack, hourOf, isDate, longDay, Pick, plural, type Shop, ShopGate, spans, Wrap } from "../../../../../src/shop/common";
import { clock, STATUS_LABEL, todayIn } from "../../../../../src/state/time";
import { Body, Button, Comb, Display, Load, RowArrow, Screen, SheetRow, TopBar } from "../../../../../src/ui/kit";

/** One chair's day, or every chair when id is "all". */
export default function ChairDay() {
  const { slug, id, date } = useLocalSearchParams<{ slug: string; id: string; date?: string }>();
  return <ShopGate slug={slug} path={`shop/chair/${id}`}>{(shop) => <ChairPage shop={shop} id={id} date={isDate(date) ? date : todayIn(shop.zone)} />}</ShopGate>;
}

const GONE = ["cancelled", "declined", "expired"];

function ChairPage({ shop, id, date }: { shop: Shop; id: string; date: string }) {
  const q = useCalendar(shop.slug, date);
  const today = todayIn(shop.zone);
  const go = (p: { id?: string; date?: string }) => router.setParams({ id: p.id ?? id, date: p.date ?? date } as never);
  const move = (days: number) => go({ date: DateTime.fromISO(date).plus({ days }).toISODate()! });
  const label = date === today ? "Today" : date === DateTime.fromISO(today).plus({ days: 1 }).toISODate() ? "Tomorrow" : longDay(date);
  return (
    <Screen
      header={<TopBar onBack={() => goBack(shop.slug)} title={longDay(date)} />}
      footer={date === today ? <Button testID="chair-walk-in" label="Add a walk-in" onPress={() => router.push(`/s/${shop.slug}/shop/walk-in` as never)} /> : undefined}
    >
      <Load q={q} rows={6}>{(c) => {
        const mine = c.appointments.filter((a) => (id === "all" || a.staff.id === id) && !GONE.includes(a.status));
        const taken = spans(mine.filter((a) => a.status !== "no_show"), shop.zone, date);
        const chair = c.staff.find((s) => s.id === id);
        const { from, to } = dayFrame(shop.salon, date, taken);
        return (
          <>
            <Display size={34}>{id === "all" ? label : `${chair?.name ?? "Chair"}, ${label.toLowerCase() === label ? label : date === today ? "today" : label}`}</Display>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button small kind="quiet" icon="back" label="Day before" testID="chair-prev" flex={1} onPress={() => move(-1)} />
              <Button small kind="quiet" icon="next" label="Day after" testID="chair-next" flex={1} onPress={() => move(1)} />
            </View>
            <Wrap label="Chair">
              <Pick label="Every chair" on={id === "all"} testID="chair-all" onPress={() => go({ id: "all" })} />
              {c.staff.map((s) => <Pick key={s.id} label={s.name} on={s.id === id} testID={`chair-pick-${s.id}`} onPress={() => go({ id: s.id })} />)}
            </Wrap>
            {id !== "all" && <Comb from={from} to={to} busy={taken} tall="busy" now={date === today ? hourOf(new Date().toISOString(), shop.zone, date) : null} />}
            {mine.length === 0 ? <Body tone="muted">{chair && chair.working.length === 0 ? "Not working this day, and nothing is booked." : "Nothing booked."}</Body> : (
              <View style={{ gap: 10 }}>
                <Body tone="muted">{plural(mine.length, "visit")}</Body>
                <View>{mine.map((a, i) => (
                  <SheetRow key={a.id} first={i === 0} testID={`visit-${a.id}`} left={clock(a.start, shop.zone)} struck={a.status === "no_show"} title={a.customer.name}
                    leftTone={a.status === "completed" ? "muted" : undefined}
                    sub={[a.items.map((x) => x.name).join(" + "), id === "all" ? a.staff.name : null, a.status === "completed" && !a.payment ? "Not paid" : STATUS_LABEL[a.status]].filter(Boolean).join(", ")}
                    right={<RowArrow />} onPress={() => router.push(`/s/${shop.slug}/chair/visit/${a.id}` as never)} />
                ))}</View>
              </View>
            )}
          </>
        );
      }}</Load>
    </Screen>
  );
}
