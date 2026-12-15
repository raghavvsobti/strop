import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { View } from "react-native";
import { useSalon, useStaffProfile } from "../../../../src/api/hooks";
import { useDraft } from "../../../../src/state/draft";
import { money } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { SPACE } from "../../../../src/theme/tokens";
import { BackLink, Body, Button, Display, ErrorNote, Hairline, Mono, Note, Rise, Screen, Section, Skeleton } from "../../../../src/ui/kit";
import { LineAvatar, TickMeter } from "../../../../src/ui/marks";

export default function BarberProfile() {
  const { slug, id } = useLocalSearchParams<{ slug: string; id: string }>();
  const t = useTheme();
  const salon = useSalon(slug).data!;
  const q = useStaffProfile(slug, id);
  const { update, reset } = useDraft();
  const p = q.data;
  const book = () => {
    reset();
    update({ staff: id });
    router.push(`/s/${slug}/book`);
  };
  return (
    <Screen footer={p ? <Button label={`Book ${p.name}`} onPress={book} testID="book-barber" /> : undefined}>
      <BackLink onPress={() => (router.canGoBack() ? router.back() : router.replace(`/s/${slug}`))} />
      {q.isPending && <Skeleton rows={4} />}
      <ErrorNote error={q.error} />
      {p && (
        <Rise>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE(2) }}>
            <LineAvatar id={p.id} name={p.name} size={88} />
            <View style={{ flex: 1, gap: SPACE(0.5) }}>
              <Display size={40} testID="profile-name">{p.name}</Display>
              <Body tone="muted">
                {salon.name}
                {p.homeVisits ? " · visits homes" : ""}
              </Body>
            </View>
          </View>
          {p.bio ? <Body>{p.bio}</Body> : null}

          <Section title={p.rating ? `Ratings from ${p.rating.count} visits` : "Ratings"}>
            {p.rating ? (
              ([["Cut", p.rating.cut], ["Beard", p.rating.beard], ["Service", p.rating.service]] as const).map(([label, v]) =>
                v === null ? null : (
                  <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: SPACE(2) }}>
                    <Body style={{ width: 64 }}>{label}</Body>
                    <TickMeter value={v} />
                    <Mono>{v.toFixed(1)}</Mono>
                  </View>
                ),
              )
            ) : (
              <Note>Ratings show after five reviews. {p.reviewCount ? `${p.reviewCount} so far.` : ""}</Note>
            )}
          </Section>

          <Section title="Prices">
            {p.services.map((s) => (
              <View key={s.id} style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE(1) }}>
                <Body weight="medium">{s.name}</Body>
                <View style={{ flex: 1, borderBottomWidth: 1, borderBottomColor: t.line, borderStyle: "dotted", marginBottom: 4 }} />
                <Mono size={13} tone="muted">{s.durationMin} min</Mono>
                <Mono>{money(s.priceMinor, salon.currency)}</Mono>
              </View>
            ))}
            {p.homeVisits && (
              <Note>
                At home: {p.services.filter((s) => s.homePriceMinor !== null && s.kind === "main").slice(0, 2).map((s) => `${s.name} ${money(s.homePriceMinor!, salon.currency)}`).join(", ")}
                {p.homeVisits.calloutFeeMinor ? `, plus a ${money(p.homeVisits.calloutFeeMinor, salon.currency)} call-out fee` : ""}. Within {p.homeVisits.radiusKm} km.
              </Note>
            )}
          </Section>

          {p.reviews.length > 0 && (
            <Section title="What customers said">
              {p.reviews.map((r, i) => (
                <View key={i} style={{ gap: SPACE(0.5) }}>
                  {i > 0 && <Hairline style={{ marginBottom: SPACE(1) }} />}
                  <Body>{r.comment}</Body>
                  <Body size={13} tone="muted">
                    {r.by} · {DateTime.fromISO(r.at).toFormat("d LLL")} · service {r.ratingService} of 5
                  </Body>
                  {r.reply && <Body size={13} tone="muted">{p.name} replied: {r.reply}</Body>}
                </View>
              ))}
            </Section>
          )}
        </Rise>
      )}
    </Screen>
  );
}
