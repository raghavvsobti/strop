import { useLanguage } from "../i18n/language";
import { router } from "expo-router";
import { Pressable, useWindowDimensions, View } from "react-native";
import { openSpans, useNextFree } from "../api/customer";
import { inZone } from "../state/time";
import { useTheme } from "../theme/ThemeProvider";
import { Body, Button, Comb, Display, LinkText, Loading, Num, Screen, Section, Segmented, Skeleton } from "../ui/kit";
import { AccentPanel, BigTime, call, CustomerNav, Dotted, ErrorLine, HomeTop, Mixed, Night, nextOpening, OnAccent, openLine, Pair, RowLink, Tile } from "./bits";
import { BarberRows, FreeComb, NextVisitPanel, Notices, UsualPanel, WalkInRow } from "./HomeParts";
import { type Home, useHome } from "./useHome";

export function SalonHome() {
  const h = useHome();
  switch (h.salon.theme.layout) {
    case "chairs": return <ChairsHome h={h} />;
    case "board": return <BoardHome h={h} />;
    case "poster": return <PosterHome h={h} />;
    case "menu": return <MenuHome h={h} />;
    default: return <RegularHome h={h} />;
  }
}

const nav = <CustomerNav current="home" />;

// ------------------------------------------------------------------ regular

function RegularHome({ h }: { h: Home }) {
  const { w } = h;
  const { fontScale } = useWindowDimensions();
  if (h.usualPending) return <Screen nav={nav}><HomeTop /><Skeleton rows={1} height={280} /><Skeleton rows={3} height={64} /></Screen>;
  if (!h.usual && !h.upcoming) return openLine(h.salon, h.f).dayOff ? <ClosedHome h={h} /> : <FirstHome h={h} />;
  return (
    <Screen nav={nav} gap={18}>
      <HomeTop />
      <Notices h={h} />
      {h.upcoming ? <NextVisitPanel h={h} /> : <UsualPanel h={h} />}
      {fontScale >= 1.5 ? <BigRows h={h} /> : (
        <>
          <WalkInRow h={h} />
          <Section title={w.somethingElse} action={<LinkText label={w.allServices} onPress={() => h.start("book")} testID="all-services" />}><Tiles h={h} /></Section>
          <Links h={h} />
        </>
      )}
    </Screen>
  );
}

function Tiles({ h }: { h: Home }) {
  const { w, f, salon, prices } = h;
  const usual = new Set(h.usual?.serviceIds);
  const alone = (prices.services.data ?? []).filter((s) => (s.kind === "main" || s.bookableAlone) && !(usual.size === 1 && usual.has(s.id))).slice(0, 2);
  const range = (p: { min: number; max: number } | null) => (p ? (p.min === p.max ? f.money(p.min, salon.currency) : undefined) : undefined);
  const mate = prices.staff.data?.find((s) => s.id === h.usual?.staffId);
  const anyHome = prices.staff.data?.some((s) => s.homeVisits);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {alone.map((s) => <Tile key={s.id} testID={`tile-${s.id}`} label={s.name} right={range(prices.price(s.id, mate?.serviceIds.includes(s.id) ? mate.id : "any"))} onPress={() => h.start("time", { serviceIds: [s.id], staff: mate?.serviceIds.includes(s.id) ? mate.id : "any" })} />)}
      {(prices.staff.data?.length ?? 0) > 0 && <Tile testID="tile-family" label={w.bringFamily} right="2+" onPress={() => h.start("group")} />}
      {anyHome && <Tile testID="tile-home" label={w.atMyPlace} right={mate?.homeVisits && h.usual ? range(prices.total(h.usual.serviceIds, mate.id, "home")) : undefined} onPress={() => h.start("book", { place: "home", serviceIds: h.usual?.serviceIds ?? [], staff: mate?.homeVisits ? mate.id : "any" })} />}
    </View>
  );
}

/** The quieter ways on: packs, the saved cut, the phone. */
function Links({ h }: { h: Home }) {
  const { w, slug, salon } = h;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 24 }}>
      {h.signedIn && <LinkText testID="home-cut" label={w.yourCut} onPress={() => router.push(`/s/${slug}/cut`)} />}
      <LinkText testID="home-packs" label={w.packs} onPress={() => router.push(`/s/${slug}/packs`)} />
      {!!salon.branch.phone && <LinkText testID="home-call" label={w.callSalon(salon.name)} onPress={() => call(salon.branch.phone!)} />}
    </View>
  );
}

/** At very large text: the usual, and three plain ways on. */
function BigRows({ h }: { h: Home }) {
  const { w, slug, salon } = h;
  return (
    <View>
      <RowLink title={w.anotherTime} onPress={() => h.start("book", { serviceIds: h.usual?.serviceIds ?? [], staff: h.usual?.staffId ?? "any" })} />
      {h.line?.open && <RowLink title={w.walkInShort} onPress={() => router.push(`/s/${slug}/line`)} />}
      {!!salon.branch.phone && <RowLink title={w.callSalon(salon.name)} onPress={() => call(salon.branch.phone!)} />}
    </View>
  );
}

function FirstHome({ h }: { h: Home }) {
  const { w, f, slug, salon } = h;
  const c = h.next.data?.chairs[0];
  return (
    <Screen nav={nav} footer={
      <Pair>
        {h.line?.open && <Button flex={1} kind="line" label={w.walkInShort} onPress={() => router.push(`/s/${slug}/line`)} testID="walk-in" />}
        <Button flex={1.4} label={w.bookChair} onPress={() => h.start("book")} testID="book-a-chair" />
      </Pair>
    }>
      <HomeTop />
      {!!salon.branch.address && <Body tone="muted" size={15} style={{ marginTop: -18 }}>{salon.branch.address}</Body>}
      <Notices h={h} />
      {c ? (
        <Pressable testID="home-next-free" accessibilityRole="button" accessibilityLabel={`${w.nextFree}. ${c.name}, ${f.near(c.start)} ${f.clockM(c.start)}`} onPress={() => h.take({ serviceIds: h.wanted, staff: c.staffId, start: c.start, place: "salon" })}>
          <AccentPanel>
            <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
              <View style={{ flex: 1, paddingBottom: 6 }}><Body weight="semi" size={17}>{w.nextFree}</Body><Body size={17}>{w.freeWho(c.name, f.near(c.start))}</Body><Body size={15}>{h.wantedName}</Body></View>
              {h.busy ? <Loading /> : <BigTime size={86}>{f.clock(c.start)}</BigTime>}
            </View>
          </AccentPanel>
        </Pressable>
      ) : h.next.isPending && h.mains.length > 0 ? <Skeleton rows={1} height={110} /> : h.next.error ? <ErrorLine error={h.next.error} /> : h.next.data === null ? <Body tone="muted">{w.noTimesSoon}</Body> : null}
      <ErrorLine error={h.error} />
      <FreeComb h={h} />
      <Section title={w.barbers}><BarberRows h={h} /></Section>
      <Links h={h} />
    </Screen>
  );
}

function ClosedHome({ h }: { h: Home }) {
  return <Night><ClosedInner h={h} /></Night>;
}
function ClosedInner({ h }: { h: Home }) {
  const { w, f, zone, salon } = h;
  const next = nextOpening(salon, f);
  const c = h.next.data?.chairs[0];
  const today = f.names.days[inZone(new Date(h.now).toISOString(), zone).weekday - 1]!;
  const count = h.next.data ? new Set(h.next.data.day.options.flatMap((o) => o.slots)).size : 0;
  return (
    <Screen nav={nav}>
      <HomeTop />
      <Notices h={h} />
      <View style={{ flex: 1, justifyContent: "center", gap: 28, paddingVertical: 32 }}>
        <Display size={36} testID="closed-today">{`${w.closedOn(today)}${next ? `\n${w.openNext(next.day, next.at)}` : ""}`}</Display>
        <Comb from={10} to={19} busy={[{ start: 10, end: 19 }]} height={60} label={w.closedOn(today)} />
        {c && <Body tone="muted" size={17}>{w.stillOpen(f.day(c.start), count)}</Body>}
      </View>
      <Button label={c ? w.bookFor(f.day(c.start)) : w.bookChair} onPress={() => h.start("book", c ? { date: h.next.data!.date } : {})} testID="book-a-chair" />
    </Screen>
  );
}

// ------------------------------------------------------------------ chairs: pick the person first

function ChairsHome({ h }: { h: Home }) {
  const { w, f, slug } = h;
  const { rtl } = useLanguage();
  const t = useTheme();
  const first = new Map(h.next.data?.chairs.map((c) => [c.staffId, c.start]));
  const staff = [...(h.prices.staff.data ?? [])].sort((a, b) => {
    const [x, y] = [first.get(a.id), first.get(b.id)];
    return x && y ? Date.parse(x) - Date.parse(y) : x ? -1 : y ? 1 : 0;
  });
  // Times are known for the first day with a free chair. Whoever has none that day is full that day, no more is known.
  const none = h.next.data ? w.nothingLeft(f.day(h.next.data.chairs[0]!.start)) : h.next.data === null ? w.noTimesSoon : "";
  return (
    <Screen nav={nav} gap={18}>
      <HomeTop />
      <Notices h={h} />
      {h.upcoming ? <NextVisitPanel h={h} /> : h.usual?.next[0] ? <UsualStrip h={h} /> : null}
      <ErrorLine error={h.error ?? h.prices.staff.error} />
      {!h.prices.staff.data && !h.prices.staff.error && <Skeleton rows={4} height={110} />}
      <View style={{ marginHorizontal: -24 }}>
        {staff.map((s, i) => {
          const at = first.get(s.id);
          const row = (
            <View style={{ minHeight: 122, paddingHorizontal: 24, paddingVertical: 16, flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0 }}><Display size={48} numberOfLines={1} adjustsFontSizeToFit accessibilityRole="text">{s.name}</Display>{!!s.bio && <Body size={15}>{s.bio}</Body>}</View>
              <View style={{ alignItems: "flex-end", maxWidth: at ? undefined : 130 }}>{at && <Num size={54}>{f.clock(at)}</Num>}<Body size={15} style={at ? undefined : { textAlign: rtl ? "left" : "right" }}>{at ? i === 0 ? w.freeFirst(f.near(at)) : w.nextFreeShort(f.near(at)) : none}</Body></View>
            </View>
          );
          return (
            <Pressable key={s.id} testID={`chair-${s.id}`} accessibilityRole="button" accessibilityLabel={`${s.name}. ${at ? `${w.nextFreeShort(f.near(at))} ${f.clockM(at)}` : none}`} onPress={() => h.start("book", { staff: s.id })}
              style={{ borderBottomWidth: 1.5, borderColor: t.ink, backgroundColor: i === 0 && at ? t.accent : "transparent" }}>
              {i === 0 && at ? <OnAccent>{row}</OnAccent> : row}
            </Pressable>
          );
        })}
      </View>
      {h.line?.open && h.line.waitMin !== null && !h.line.mine && <Button kind="line" label={w.anyoneNow} right={w.span(h.line.waitMin)} onPress={() => router.push(`/s/${slug}/line`)} testID="walk-in" />}
      <Links h={h} />
    </Screen>
  );
}

/** The usual on one line, for layouts that lead with something else. */
function UsualStrip({ h }: { h: Home }) {
  const { w, f } = h;
  const u = h.usual!;
  const at = u.next[0]!;
  const t = useTheme();
  return (
    <Pressable testID="book-usual" accessibilityRole="button" accessibilityLabel={`${w.yourUsual(u.staffName)}. ${u.label}, ${f.date(at)} ${f.clockM(at)}. ${w.bookIt}`} disabled={h.busy} onPress={() => { void h.bookUsual(at); }}
      style={({ pressed }) => ({ minHeight: 72, paddingHorizontal: 22, paddingVertical: 12, borderRadius: Math.min(t.radius, 24), backgroundColor: t.accent, opacity: pressed ? 0.85 : 1 })}>
      <OnAccent>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <View style={{ flex: 1 }}><Body weight="semi" size={15}>{w.yourUsual(u.staffName)}</Body><Body size={15}>{f.list(u.label, f.money(u.priceMinor, h.salon.currency))}</Body></View>
          {h.busy ? <Loading /> : <View style={{ alignItems: "flex-end" }}><Mixed size={28}>{`${f.dayShort(at)} ${f.clock(at)}`}</Mixed><Body size={14} weight="semi">{w.bookIt}</Body></View>}
        </View>
      </OnAccent>
    </Pressable>
  );
}

// ------------------------------------------------------------------ board: the next chairs, live

function BoardHome({ h }: { h: Home }) {
  const { w, f, zone } = h;
  const t = useTheme();
  // Every stretch of open time, per chair, by when it starts.
  const rows = (h.next.data?.day.options ?? [])
    .flatMap((o) => {
      const spans = openSpans([o], zone);
      return spans.map((s) => ({ staffId: o.staffId, name: o.staffName, price: o.quote.totalMinor, start: o.slots.find((x) => inZone(x, zone).hour + inZone(x, zone).minute / 60 >= s.start - 1e-6)! }));
    })
    .sort((a, b) => a.start.localeCompare(b.start)).slice(0, 7);
  const away = (iso: string) => { const m = Math.round((Date.parse(iso) - h.now) / 60_000); return m < 600 ? w.inMin(w.span(m)) : f.near(iso); };
  return (
    <Screen nav={nav} gap={16}>
      <HomeTop />
      <Notices h={h} />
      {h.upcoming ? <NextVisitPanel h={h} /> : h.usual?.next[0] ? <UsualStrip h={h} /> : null}
      <Segmented label={w.nextChairs} items={[{ key: "next", label: w.nextChairs }, { key: "day", label: w.pickDay }]} value="next" onChange={(k) => k === "day" && h.start("book")} />
      <ErrorLine error={h.error ?? h.next.error} />
      {h.next.isPending && h.mains.length > 0 && !h.next.error && <Skeleton rows={6} height={70} />}
      {h.next.data === null && <Body tone="muted">{w.noTimesSoon}</Body>}
      <View style={{ gap: 6 }}>
        {rows.map((r, i) => {
          const row = (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: i === 0 ? 84 : 62 }}>
              <Num size={i === 0 ? 44 : 30} style={{ minWidth: i === 0 ? 96 : 78 }}>{f.clock(r.start)}</Num>
              <View style={{ flex: 1, minWidth: 0 }}><Body weight="semi" size={15}>{r.name}</Body><Body size={14}>{f.list(h.mains[0]?.name, f.money(r.price, h.salon.currency))}</Body></View>
              <Body size={14}>{away(r.start)}</Body>
            </View>
          );
          return (
            <Pressable key={`${r.staffId}${r.start}`} testID={`board-${i}`} disabled={h.busy} accessibilityRole="button" accessibilityLabel={`${f.clockM(r.start)}, ${r.name}, ${away(r.start)}`} onPress={() => h.take({ serviceIds: [h.mains[0]!.id], staff: r.staffId, start: r.start, place: "salon" })}
              style={({ pressed }) => ({ paddingHorizontal: 16, borderRadius: Math.min(t.radius, 24), backgroundColor: i === 0 ? t.accent : t.surface, opacity: pressed || h.busy ? 0.75 : 1 })}>
              {i === 0 ? <OnAccent>{row}</OnAccent> : row}
            </Pressable>
          );
        })}
      </View>
      <WalkInRow h={h} />
      <Links h={h} />
    </Screen>
  );
}

// ------------------------------------------------------------------ poster: one barber, one offer

function PosterHome({ h }: { h: Home }) {
  const { w, f, slug, salon, openWeekdays, zone } = h;
  const team = h.prices.staff.data ?? [];
  const home = h.lastHome && team.some((s) => s.homeVisits) ? h.lastHome : null;
  const staff = h.usual?.staffId ?? "any";
  const atHome = useNextFree(slug, zone, openWeekdays, { serviceIds: home ? h.wanted : [], staff: home && team.find((s) => s.id === staff)?.homeVisits ? staff : "any", place: "home", lat: home?.lat, lng: home?.lng });
  const inShop = useNextFree(slug, zone, openWeekdays, { serviceIds: h.wanted, staff, place: "salon" });
  const visiting = atHome.data?.chairs[0];
  const c = visiting ?? inShop.data?.chairs[0];
  const q = c?.option.quote;
  const m = (n: number) => f.money(n, salon.currency);
  const pick = { serviceIds: h.wanted, staff: c?.staffId ?? "any", place: visiting ? ("home" as const) : ("salon" as const), address: visiting && home ? { line1: home.line1 ?? "", city: home.city, lat: home.lat!, lng: home.lng! } : null };
  if (h.upcoming) return <Screen nav={nav}><HomeTop /><Notices h={h} /><NextVisitPanel h={h} /><Links h={h} /></Screen>;
  return (
    <Screen nav={nav}>
      <HomeTop />
      <Notices h={h} />
      {c && q ? (
        <>
          <View style={{ flex: 1, justifyContent: "center", gap: 10, paddingVertical: 20 }}>
            <Body size={22} weight="semi">{visiting ? w.iCanCome : team.length > 1 ? w.posterWith(c.name) : w.iAmFree}</Body>
            <BigTime size={168} tone="accent" testID="poster-time">{f.clock(c.start)}</BigTime>
            <Body size={22} weight="semi">{visiting ? w.posterHomeLine(f.near(c.start), h.wantedName, m(q.servicesMinor), m(q.calloutFeeMinor)) : w.posterLine(f.near(c.start), h.wantedName, m(q.totalMinor))}</Body>
          </View>
          <ErrorLine error={h.error} />
          <Pair>
            <Button flex={1} kind="line" label={w.otherTimes} onPress={() => h.start("time", { ...pick, date: (visiting ? atHome : inShop).data!.date })} testID="poster-other" />
            <Button flex={1} kind="line" label={w.anotherDay} onPress={() => h.start("time", pick)} testID="poster-day" />
          </Pair>
          <Button label={visiting ? w.yesCome(f.clock(c.start)) : w.yesBook(f.clock(c.start))} right={m(q.totalMinor)} busy={h.busy} onPress={() => h.take({ ...pick, start: c.start })} testID="poster-yes" />
        </>
      ) : inShop.isPending && h.wanted.length > 0 ? <Skeleton rows={3} height={110} /> : inShop.error ? <ErrorLine error={inShop.error} /> : <><Body tone="muted">{h.prices.services.data?.length === 0 ? w.noService : w.noTimesSoon}</Body><Button label={w.bookChair} onPress={() => h.start("book")} testID="book-a-chair" /></>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 20 }}>
        <LinkText tone="ink" label={w.prices} onPress={() => (team.length === 1 ? router.push(`/s/${slug}/barber/${team[0]!.id}`) : h.start("book"))} testID="poster-prices" />
        {h.signedIn && <LinkText tone="ink" label={w.myCuts} onPress={() => router.push(`/s/${slug}/cut`)} testID="home-cut" />}
        {!!salon.branch.phone && <LinkText tone="ink" label={w.callMe} onPress={() => call(salon.branch.phone!)} testID="home-call" />}
      </View>
    </Screen>
  );
}

// ------------------------------------------------------------------ menu: services first

function MenuHome({ h }: { h: Home }) {
  const { w, f, salon, prices } = h;
  const all = prices.services.data;
  const group = (title: string, kind: "main" | "addon") => {
    const items = all?.filter((s) => s.kind === kind) ?? [];
    if (!items.length) return null;
    return (
      <View key={kind} style={{ gap: 4 }}>
        <Display size={32} style={{ textAlign: "center", marginBottom: 6 }}>{title}</Display>
        {items.map((s) => {
          const p = prices.price(s.id);
          const alone = s.kind === "main" || s.bookableAlone;
          const text = p ? (p.min === p.max ? f.money(p.min, salon.currency) : w.from(f.money(p.min, salon.currency))) : "";
          return (
            <Pressable key={s.id} testID={`menu-${s.id}`} accessibilityRole="button" accessibilityLabel={`${s.name}, ${w.minutes(s.durationMin)}, ${text}`} onPress={() => h.start("book", { serviceIds: alone ? [s.id] : [] })} style={{ minHeight: 52, flexDirection: "row", alignItems: "flex-end", gap: 8, paddingBottom: 10 }}>
              <Body size={17} weight="semi" style={{ flexShrink: 1 }}>{s.name}</Body><Body size={14} tone="muted">{w.min(s.durationMin)}</Body><Dotted /><Mixed size={24}>{text}</Mixed>
            </Pressable>
          );
        })}
      </View>
    );
  };
  return (
    <Screen nav={nav}>
      <HomeTop center />
      <Notices h={h} />
      {h.upcoming ? <NextVisitPanel h={h} /> : h.usual?.next[0] ? <UsualStrip h={h} /> : null}
      <ErrorLine error={h.error ?? prices.services.error} />
      {!all && !prices.services.error && <Skeleton rows={5} height={52} />}
      {all?.length === 0 && <Body tone="muted">{w.noService}</Body>}
      {group(w.services, "main")}
      {group(w.extras, "addon")}
      <Button kind="line" label={w.bookMore} onPress={() => h.start("group")} testID="book-more" />
      <WalkInRow h={h} />
      <Links h={h} />
    </Screen>
  );
}
