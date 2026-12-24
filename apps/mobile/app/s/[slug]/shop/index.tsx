import type { Need, ShopToday } from "@strop/domain";
import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { Pressable, View } from "react-native";
import { useLineShop, useToday } from "../../../../src/api/shop";
import { dayFrame, hourOf, plural, RowWord, type Shop, ShopGate, ShopNav, spans } from "../../../../src/shop/common";
import { clock } from "../../../../src/state/time";
import { Body, Button, Comb, Display, Load, Num, RowArrow, Screen, Section, SheetRow, Tally } from "../../../../src/ui/kit";

export default function Today() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <ShopGate slug={slug} path="shop">{(shop) => <TodayPage shop={shop} />}</ShopGate>;
}

/** Where each thing that needs you is settled. Null: nothing this person can do about it here. */
function wayOut(n: Need, shop: Shop): { word: string; path: string } | null {
  const s = `/s/${shop.slug}`;
  const id = n.refId ? encodeURIComponent(n.refId) : null;
  switch (n.kind) {
    case "gap": return shop.can("outreach") ? { word: "Fill", path: `${s}/shop/gaps${id ? `?date=${id}` : ""}` } : null;
    case "review": return shop.manager ? { word: "Reply", path: `${s}/shop/reviews${id && n.figure === "1" ? `?id=${id}` : ""}` } : null;
    case "time_off": return shop.can("team") ? { word: "Answer", path: `${s}/shop/team` } : null;
    case "unpaid": return id ? { word: "Take", path: `${s}/checkout/${id}` } : null;
    case "unconfirmed": case "late": case "home_check": return id ? { word: "Open", path: `${s}/chair/visit/${id}` } : null;
    case "low_stock": return shop.manager ? { word: "Stock", path: `${s}/admin/stock` } : null;
    case "not_closed": return shop.can("closing") ? { word: "Close", path: `${s}/shop/close${id ? `?date=${id}` : ""}` } : null;
  }
}

function TodayPage({ shop }: { shop: Shop }) {
  const q = useToday(shop.slug);
  const line = useLineShop(shop.slug);
  const s = `/s/${shop.slug}`;
  const closed = !!q.data?.closed;
  const now = q.data ? DateTime.fromISO(q.data.now, { zone: shop.zone }) : DateTime.now().setZone(shop.zone);
  const waiting = line.data?.people.length ?? 0;
  return (
    <Screen
      onRefresh={() => { void q.refetch(); void line.refetch(); }} refreshing={q.isRefetching}
      header={<View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 16, paddingTop: 12 }}>
        <Display size={38} style={{ flexShrink: 1 }}>{shop.salon.branch.name || shop.salon.name}</Display>
        <Num size={24} tone="muted">{now.toFormat("ccc h:mm")}</Num>
      </View>}
      footer={<View style={{ flexDirection: "row", gap: 10 }}>
        <Button testID="shop-walk-in" label="Walk-in" kind={closed || !shop.can("closing") ? "primary" : "line"} flex={1} onPress={() => router.push(`${s}/shop/walk-in` as never)} />
        {shop.can("closing") && !closed && <Button testID="shop-close" label="Close the day" flex={1.3} onPress={() => router.push(`${s}/shop/close` as never)} />}
        {closed && (shop.can("closing") || shop.can("reports")) && <Button testID="shop-sheet" label="Day sheet" kind="line" flex={1} onPress={() => router.push(`${s}/shop/day/${q.data!.date}` as never)} />}
      </View>}
      nav={<ShopNav shop={shop} current="today" />}
    >
      <Load q={q} rows={7}>{(d) => (
        <>
          <Takings d={d} shop={shop} />
          {d.needs.length > 0 ? (
            <Section title="Needs you" action={<Num tone="muted">{String(d.needs.length)}</Num>}>
              <View>{d.needs.map((n, i) => {
                const way = wayOut(n, shop);
                return <SheetRow key={`${n.kind}${n.refId ?? i}`} first={i === 0} selected={i === 0 && !!way} left={n.figure} title={n.title} sub={n.detail} testID={`need-${n.kind}`}
                  label={way ? `${way.word}: ${n.title}. ${n.detail}` : undefined} right={way ? <RowWord>{way.word}</RowWord> : undefined} onPress={way ? () => router.push(way.path as never) : undefined} />;
              })}</View>
            </Section>
          ) : <Section title="Needs you"><Body tone="muted">Nothing right now.</Body></Section>}
          <Chairs d={d} shop={shop} />
          <Section title="On the floor">
            <View>
              <SheetRow first testID="shop-line" left={line.data ? String(waiting) : ""} title="The line" sub={line.data && !line.data.open ? "Shut for now" : waiting === 0 ? "Nobody waiting" : `${plural(waiting, "person", "people")} waiting`} right={<RowArrow />} onPress={() => router.push(`${s}/shop/line` as never)} />
              <SheetRow testID="shop-book" title="Every visit today" sub="All chairs, in order" right={<RowArrow />} onPress={() => router.push(`${s}/shop/chair/all` as never)} />
              <SheetRow testID="shop-sell" title="Sell at the counter" sub="Products, packs and gift cards" right={<RowArrow />} onPress={() => router.push(`${s}/shop/sell` as never)} />
              {shop.can("outreach") && <SheetRow testID="shop-gaps" title="Fill empty chairs" sub="Text people who said yes to offers" right={<RowArrow />} onPress={() => router.push(`${s}/shop/gaps` as never)} />}
              {shop.manager && <SheetRow testID="shop-reviews" title="Reviews" sub="Read and reply" right={<RowArrow />} onPress={() => router.push(`${s}/shop/reviews` as never)} />}
              {shop.salon.kind === "solo" && shop.role === "owner" && <SheetRow testID="shop-chair" title="Your chair" sub="Your own visits and hours" right={<RowArrow />} onPress={() => router.push(`${s}/chair` as never)} />}
            </View>
          </Section>
        </>
      )}</Load>
    </Screen>
  );
}

function Takings({ d, shop }: { d: ShopToday; shop: Shop }) {
  if (d.takenMinor === null) {
    return (
      <View style={{ gap: 10 }}>
        <Tally count={d.visitsDone} of={d.visitsDone === 0 ? 5 : undefined} height={64} />
        <Body tone="muted">{d.visitsDone === 0 ? "No visits finished yet today" : `${plural(d.visitsDone, "visit")} finished today`}</Body>
      </View>
    );
  }
  const weekday = DateTime.fromISO(d.date).toFormat("cccc");
  const taken = shop.money(d.takenMinor);
  return (
    <View style={{ gap: 6 }}>
      <Num testID="today-taken" size={taken.length > 7 ? 72 : 96} adjustsFontSizeToFit>{taken}</Num>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", gap: 16 }}>
        <Body size={15} tone="muted" style={{ flex: 1 }}>{d.expectedMinor !== null && d.expectedMinor > d.takenMinor && !d.closed ? `taken, on the way to about ${shop.money(d.expectedMinor)}` : `taken, ${plural(d.visitsDone, "visit")} finished`}</Body>
        {d.lastWeekByNowMinor !== null && (
          <View style={{ alignItems: "flex-end" }}>
            <Body size={14} tone="muted">Same time last {weekday}</Body>
            <Num size={24}>{shop.money(d.lastWeekByNowMinor)}</Num>
          </View>
        )}
      </View>
    </View>
  );
}

function Chairs({ d, shop }: { d: ShopToday; shop: Shop }) {
  const all = d.chairs.map((c) => ({ ...c, busyS: spans(c.busy, shop.zone, d.date), workS: spans(c.working, shop.zone, d.date) }));
  const { from, to } = dayFrame(shop.salon, d.date, all.flatMap((c) => c.busyS));
  const now = hourOf(d.now, shop.zone, d.date);
  if (all.length === 0) return <Section title="Chairs now"><Body tone="muted">No barbers yet. Add one in Team.</Body></Section>;
  return (
    <Section title="Chairs now">
      <View>{all.map((c) => {
        const word = c.state === "off" ? "off" : c.state === "free" ? "free" : c.until ? `till ${clock(c.until, shop.zone)}` : "busy";
        return (
          <Pressable key={c.staffId} testID={`chair-${c.staffId}`} accessibilityRole="button" accessibilityLabel={`${c.name}, ${word}, ${plural(c.done, "visit")} done`} onPress={() => router.push(`/s/${shop.slug}/shop/chair/${c.staffId}` as never)}
            style={{ minHeight: 46, flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Body weight="medium" numberOfLines={1} style={{ width: 66 }}>{c.name}</Body>
            <View style={{ flex: 1, opacity: c.state === "off" && c.busy.length === 0 ? 0.45 : 1 }}><Comb from={from} to={to} busy={c.busyS} now={now} tall="busy" height={28} labels={false} label={`${plural(c.busy.length, "booking")} today`} /></View>
            <Num size={18} tone="muted" style={{ width: 62, textAlign: "right" }}>{word}</Num>
          </Pressable>
        );
      })}</View>
    </Section>
  );
}
