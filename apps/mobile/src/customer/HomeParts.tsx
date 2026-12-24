import { router } from "expo-router";
import { View } from "react-native";
import { closedSpans, openSpans } from "../api/customer";
import { hourFrom, inZone } from "../state/time";
import { Body, Button, Note, Num, SheetRow, Skeleton, Tally } from "../ui/kit";
import { AccentPanel, BigTime, cancelRules, ErrorLine, Mixed, OutlineChip, RowLink, TapComb } from "./bits";
import type { Home } from "./useHome";

/** What cannot wait: an opened spot, a place in line, a saved copy. */
export function Notices({ h }: { h: Home }) {
  const { w, f, slug } = h;
  const o = h.offer?.offer;
  const mine = h.line?.mine && ["waiting", "arrived", "seated"].includes(h.line.mine.status) ? h.line.mine : null;
  return (
    <>
      {h.savedAt && <Note>{w.noConnection(f.clockM(h.savedAt))}</Note>}
      {h.offer && o && <RowLink strong testID="home-spot" title={w.spotOpen(f.near(o.start))} sub={f.list(f.clockM(o.start), w.withWho(h.offer.services, o.staffName))} onPress={() => router.push(`/s/${slug}/waitlist`)} />}
      {mine && <RowLink strong testID="home-my-line" title={mine.status === "seated" ? w.seated(mine.staff?.name ?? "") : w.youAreInLine(mine.position)} sub={mine.status === "seated" ? w.seatedText : w.chairBy(f.clock(mine.expectedAt))} onPress={() => router.push(`/s/${slug}/line`)} />}
    </>
  );
}

/** The next visit takes the place of "same as last time": nobody books twice by accident. */
export function NextVisitPanel({ h }: { h: Home }) {
  const { w, f, slug } = h;
  const v = h.upcoming!;
  const see = () => router.push(`/s/${slug}/visit/${v.id}`);
  return (
    <AccentPanel>
      <View><Body weight="semi" size={17}>{v.status === "requested" ? w.waitingFor(v.staffName) : w.nextVisit}</Body><Body size={17}>{w.withWho(v.what, v.staffName)}</Body></View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", columnGap: 10 }}>
        <BigTime size={104}>{f.clock(v.start)}</BigTime>
        <View style={{ marginStart: "auto", alignItems: "flex-end", paddingBottom: 8 }}><Mixed size={26}>{f.near(v.start)}</Mixed><Mixed size={26}>{f.dayMonthShort(v.start)}</Mixed></View>
      </View>
      <Button label={w.seeVisit} onPress={see} testID="home-next-visit" />
    </AccentPanel>
  );
}

/** "Same as last time?" One tap holds and books it. */
export function UsualPanel({ h }: { h: Home }) {
  const { w, f, slug, salon } = h;
  const u = h.usual!;
  const [first, ...rest] = u.next;
  // One tap books it, so a fee for cancelling late has to be said here, before the tap.
  const rules = first ? cancelRules({ place: "salon", start: first, totalMinor: u.priceMinor, currency: salon.currency, status: "booked" }, salon, f) : null;
  const other = () => h.start("time", { serviceIds: u.serviceIds, staff: u.staffId });
  return (
    <View style={{ gap: 8 }}>
      <AccentPanel>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
          <View style={{ flex: 1 }}><Body weight="semi" size={17}>{w.same}</Body><Body size={17} testID="usual-label">{w.withWho(u.label, u.staffName)}</Body></View>
          <Num size={26} testID="usual-price">{f.money(u.priceMinor, salon.currency)}</Num>
        </View>
        {first ? (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-end", columnGap: 10 }}>
              <BigTime size={112} testID="usual-time">{f.clock(first)}</BigTime>
              <View style={{ marginStart: "auto", alignItems: "flex-end", paddingBottom: 8 }}><Mixed size={26}>{f.dayShort(first)}</Mixed><Mixed size={26}>{f.dayMonthShort(first)}</Mixed></View>
            </View>
            <Button label={w.bookIt} busy={h.busy} onPress={() => { void h.bookUsual(first); }} testID="book-usual" />
            {rest.length > 0 && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {rest.slice(0, 3).map((iso, i) => <OutlineChip key={iso} testID={`usual-other-${i}`} label={`${f.dayShort(iso)} ${f.clock(iso)}`} a11y={`${f.date(iso)}, ${f.clockM(iso)}`} onPress={() => h.start("time", { serviceIds: u.serviceIds, staff: u.staffId, start: iso, date: inZone(iso, h.zone).toISODate() })} />)}
              </View>
            )}
          </>
        ) : (
          <><Body>{w.noUsualTimes(u.staffName)}</Body><Button label={w.anotherTime} onPress={() => h.start("book", { serviceIds: u.serviceIds })} testID="usual-other-barber" /></>
        )}
      </AccentPanel>
      <ErrorLine error={h.error} />
      {first && <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 }}><Body size={14} tone="muted" style={{ flex: 1 }} testID="usual-terms">{rules && rules.fee > 0 ? `${w.paysAfter} ${rules.text}` : w.paysAfter}</Body><Body size={14} weight="semi" tone="accent" accessibilityRole="link" onPress={other} style={{ textDecorationLine: "underline", paddingVertical: 12 }} testID="usual-another">{w.anotherTime}</Body></View>}
    </View>
  );
}

export function WalkInRow({ h }: { h: Home }) {
  const { line, w, f, slug } = h;
  if (!line?.open || line.waitMin === null || (line.mine && ["waiting", "arrived", "seated"].includes(line.mine.status))) return null;
  return <RowLink strong testID="home-walk-in" lead={line.ahead > 0 ? <Tally count={line.ahead} height={30} /> : undefined} title={w.walkIn(line.ahead)} sub={w.chairBy(f.clock(new Date(h.now + line.waitMin * 60_000).toISOString()))} onPress={() => router.push(`/s/${slug}/line`)} />;
}

/** The first open day as a comb. */
export function FreeComb({ h }: { h: Home }) {
  const { w, f, zone } = h;
  const n = h.next.data;
  if (!n) return null;
  const today = inZone(new Date(h.now).toISOString(), zone);
  const hours = h.salon.openingHours.filter((x) => x.weekday === inZone(`${n.chairs[0]!.start}`, zone).weekday);
  const spans = openSpans(n.day.options, zone);
  const from = Math.floor(Math.min(...hours.map((x) => hourFrom(x.opens)), spans[0]!.start));
  const to = Math.ceil(Math.max(...hours.map((x) => hourFrom(x.closes)), spans[spans.length - 1]!.end));
  const at = today.hour + today.minute / 60;
  const isToday = n.date === today.toISODate() && at > from && at < to;
  const count = new Set(n.day.options.flatMap((o) => o.slots)).size;
  return (
    <View style={{ gap: 8 }}>
      <TapComb from={from} to={to} busy={closedSpans(spans, from, to)} now={isToday ? at : null} label={w.combLabel(f.near(n.chairs[0]!.start), count)} />
      <Body size={14} tone="muted">{isToday ? `${w.tallToday} ${w.redLine}` : w.tallToday}</Body>
    </View>
  );
}

export function BarberRows({ h }: { h: Home }) {
  const { w, f, slug } = h;
  const staff = h.prices.staff;
  if (!staff.data) return staff.error ? <ErrorLine error={staff.error} /> : <Skeleton rows={3} height={64} />;
  const first = new Map(h.next.data?.chairs.map((c) => [c.staffId, c.start]));
  const rows = [...staff.data].sort((a, b) => (Date.parse(first.get(a.id) ?? "") || Infinity) - (Date.parse(first.get(b.id) ?? "") || Infinity) || 0);
  return (
    <View>
      {rows.map((s, i) => (
        <SheetRow key={s.id} first={i === 0} testID={`home-barber-${s.id}`} left={<Num size={26} style={{ alignSelf: "flex-start" }}>{s.name.charAt(0)}</Num>} title={s.name}
          sub={f.list(s.bio, s.rating?.average.toFixed(1))} right={first.has(s.id) ? f.clock(first.get(s.id)!) : undefined} onPress={() => router.push(`/s/${slug}/barber/${s.id}`)} />
      ))}
      {h.next.data && <Body size={14} tone="muted" style={{ paddingTop: 8 }}>{w.nextFreeShort(f.near(h.next.data.chairs[0]!.start))}</Body>}
    </View>
  );
}
