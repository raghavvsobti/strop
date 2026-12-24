import { router } from "expo-router";
import { View } from "react-native";
import { useVisits, useWaitlist, type VisitLite } from "../../../src/api/customer";
import { CustomerNav, ErrorLine, Nothing, signIn, useNow, useShop } from "../../../src/customer/bits";
import { inZone, noonOf } from "../../../src/state/time";
import { Body, Button, Display, LinkText, Note, Num, RowArrow, Screen, Section, SheetRow, Skeleton, Tally } from "../../../src/ui/kit";

export default function Visits() {
  const { slug, salon, zone, f, w } = useShop();
  const q = useVisits(slug);
  const waitlist = useWaitlist(slug).data?.filter((x) => x.status === "waiting" || x.status === "offered") ?? [];
  const now = useNow();
  const nav = <CustomerNav current="visits" />;
  const book = <Button label={w.bookChair} onPress={() => router.push(`/s/${slug}/book`)} testID="book-a-chair" />;

  if (!q.signedIn) return <Screen nav={nav}><Nothing title={w.signInVisits} text={w.signInText} /><Button label={w.signIn} onPress={() => signIn(`/s/${slug}/visits`)} testID="visits-sign-in" /></Screen>;
  const list = q.visits ?? [];
  const isNext = (v: VisitLite) => ["booked", "requested", "checked_in", "in_chair"].includes(v.status) && Date.parse(v.end) > now - 6 * 3_600_000;
  const next = list.filter(isNext).sort((a, b) => a.start.localeCompare(b.start));
  const before = list.filter((v) => !isNext(v));
  const done = list.filter((v) => v.status === "completed").length;
  const of5 = done === 0 ? 0 : ((done - 1) % 5) + 1;
  const open = (v: VisitLite) => router.push(`/s/${slug}/visit/${v.id}`);
  const state = (v: VisitLite) => ({ requested: w.requested(v.staffName), checked_in: w.checkedIn, in_chair: w.inChair, cancelled: w.cancelled, no_show: w.noShow, declined: w.declined, expired: w.expired }[v.status as string]);
  const line = (v: VisitLite) => [w.withWho(v.what, v.staffName), v.guest ? w.forGuest(v.guest) : "", state(v) ?? ""].filter(Boolean).join(". ");

  return (
    <Screen nav={nav} onRefresh={() => { void q.refetch(); }}>
      <Display>{w.yourVisits}</Display>
      {q.savedAt && <View style={{ gap: 8 }} testID="saved-copy"><Note>{`${w.noConnection(f.list(f.dayMonthShort(q.savedAt), f.clockM(q.savedAt)))} ${w.savedNote}`}</Note><LinkText label={w.tryAgain} onPress={() => { void q.refetch(); }} testID="try-again" /></View>}
      {q.isPending && <Skeleton rows={5} height={70} />}
      {q.error ? <View style={{ gap: 12, alignItems: "flex-start" }}><ErrorLine error={q.error} /><Button small kind="line" label={w.tryAgain} onPress={() => { void q.refetch(); }} testID="try-again" /></View> : null}
      {q.visits && list.length === 0 && waitlist.length === 0 && <><Nothing title={w.nothingYet} text={w.firstStroke} />{book}</>}
      {(next.length > 0 || waitlist.length > 0) && (
        <Section title={w.next}>
          <View>
            {next.map((v, i) => <SheetRow key={v.id} first={i === 0} selected minHeight={84} lead={80} testID={`visit-${v.id}`} left={f.clock(v.start)} title={f.date(v.start)} sub={line(v)} right={<RowArrow />} onPress={() => open(v)} />)}
            {waitlist.map((x, i) => <SheetRow key={x.id} first={next.length === 0 && i === 0} lead={80} testID={`wait-${x.id}`} left={<Num>{x.offer ? f.clock(x.offer.start) : "…"}</Num>} title={f.date(noonOf(x.date, zone))} sub={`${w.waitlisted}. ${x.services}`} right={<RowArrow />} onPress={() => router.push(`/s/${slug}/waitlist?date=${x.date}`)} />)}
          </View>
        </Section>
      )}
      {before.length > 0 && (
        <Section title={w.before}>
          <View>
            {before.map((v, i) => {
              const d = inZone(v.start, zone);
              const rate = v.status === "completed" && v.rated === null && !q.savedAt;
              return (
                <SheetRow key={v.id} first={i === 0} minHeight={70} lead={80} testID={`visit-${v.id}`} struck={false} onPress={() => open(v)}
                  left={<View style={{ alignItems: "flex-start" }}><Num>{String(d.day)}</Num><Num size={f.rtl ? 15 : 21}>{f.names.monthsShort[d.month - 1]}</Num></View>}
                  title={w.withWho(v.what, v.staffName)} tone={v.status === "completed" ? undefined : "muted"}
                  sub={[v.guest ? w.forGuest(v.guest) : "", state(v) ?? (v.rated !== null ? w.youRated(v.rated) : w.notRated)].filter(Boolean).join(". ")}
                  right={rate ? <LinkText label={w.rate} onPress={() => router.push(`/s/${slug}/rate/${v.id}`)} testID={`rate-${v.id}`} /> : v.status === "completed" ? f.money(v.totalMinor, v.currency) : null} />
              );
            })}
          </View>
        </Section>
      )}
      {!q.savedAt && done > 0 && list.length < 50 && (
        <Section title={w.countAt(salon.name)} action={<Num tone="muted">{w.ofFive(of5)}</Num>}>
          <Tally count={of5} of={5} height={56} />
          <Body size={15} tone="muted">{w.moreClose(5 - of5)}</Body>
        </Section>
      )}
      {list.length > 0 && next.length === 0 && !q.savedAt && book}
    </Screen>
  );
}
