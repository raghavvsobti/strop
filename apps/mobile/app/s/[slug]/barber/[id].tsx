import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { useNextFree } from "../../../../src/api/customer";
import { useStaffProfile } from "../../../../src/api/hooks";
import { goBack, useShop, Wait } from "../../../../src/customer/bits";
import { useDraft } from "../../../../src/state/draft";
import { Body, Button, Display, Hairline, Initial, Note, Num, RateMark, Screen, Section, SheetRow, TopBar } from "../../../../src/ui/kit";

export default function BarberProfile() {
  const { slug, salon, zone, f, w, openWeekdays } = useShop();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useStaffProfile(slug, id);
  const { reset, update } = useDraft();
  const p = q.data;
  const first = p?.services.find((s) => s.kind === "main");
  const next = useNextFree(slug, zone, openWeekdays, { serviceIds: first ? [first.id] : [], staff: id, place: "salon" }).data?.chairs[0];
  const m = (n: number) => f.money(n, salon.currency);
  const book = (serviceIds: string[] = [], place: "salon" | "home" = "salon") => {
    reset();
    update({ staff: id, serviceIds, place });
    router.push(`/s/${slug}/book`);
  };
  return (
    <Screen header={<TopBar onBack={goBack(`/s/${slug}`)} />} footer={p ? <Button label={w.bookWho(p.name)} right={next ? `${f.clock(next.start)} ${f.dayShort(next.start)}` : undefined} onPress={() => book()} testID="book-barber" /> : undefined}>
      <Wait q={q} rows={6}>
        {(b) => (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
              <Initial name={b.name} size={104} on />
              <View style={{ flex: 1, gap: 4 }}><Display size={42} testID="profile-name">{b.name}</Display>{!!b.bio && <Body size={15} tone="muted">{f.iso(b.bio)}</Body>}</View>
            </View>
            {b.rating ? (
              <View style={{ gap: 12 }}>
                {([[w.cut, b.rating.cut], [w.beard, b.rating.beard], [w.service, b.rating.service]] as const).map(([label, v]) => v === null ? null : (
                  <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: 14 }}><Body weight="semi" style={{ flex: 1 }}>{label}</Body><RateMark value={v} /><Num size={24} style={{ minWidth: 40, textAlign: "right" }}>{v.toFixed(1)}</Num></View>
                ))}
                <Body size={15} tone="muted">{w.fromVisits(b.rating.count)}</Body>
              </View>
            ) : <Body size={15} tone="muted">{w.ratingsLater(b.reviewCount)}</Body>}
            <Section title={w.prices}>
              <View>{b.services.map((s, i) => <SheetRow key={s.id} first={i === 0} minHeight={52} left={String(s.durationMin)} title={s.name} sub={w.minutes(s.durationMin)} right={m(s.priceMinor)} onPress={() => book([s.id])} testID={`profile-service-${s.id}`} />)}</View>
            </Section>
            {b.homeVisits && (
              <View style={{ gap: 10 }}>
                <Note>{w.homeWithin(b.homeVisits.radiusKm, m(b.homeVisits.calloutFeeMinor))}</Note>
                <Button kind="line" label={w.atMyPlace} onPress={() => book([], "home")} testID="book-barber-home" />
              </View>
            )}
            {b.reviews.length > 0 && (
              <Section title={w.lastReviews} gap={14}>
                {b.reviews.map((r, i) => (
                  <View key={i} style={{ gap: 4 }}>
                    {i > 0 && <Hairline style={{ marginBottom: 10 }} />}
                    <Body>{f.iso(r.comment)}</Body><Body size={14} tone="muted">{f.list(r.by, f.dayMonth(r.at))}</Body>
                    {!!r.reply && <Body size={14} tone="muted">{`${w.replied(b.name)}: ${f.iso(r.reply)}`}</Body>}
                  </View>
                ))}
              </Section>
            )}
          </>
        )}
      </Wait>
    </Screen>
  );
}
