import { router, useLocalSearchParams } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";
import { useMyAppointments, useSalon, useSignedIn, useStaff } from "../../../src/api/hooks";
import { useDraft } from "../../../src/state/draft";
import { clock, dayLabel, meridiem, openStatus, STATUS_LABEL } from "../../../src/state/time";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { RADIUS, SPACE } from "../../../src/theme/tokens";
import { Body, Button, Display, Hairline, Mono, Note, Screen, Section } from "../../../src/ui/kit";
import { LineField } from "../../../src/ui/LineField";
import { LineAvatar } from "../../../src/ui/marks";

export default function SalonHome() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const t = useTheme();
  const salon = useSalon(slug).data!;
  const staff = useStaff(slug);
  const signedIn = useSignedIn();
  const mine = useMyAppointments(slug);
  const { update, reset } = useDraft();
  const zone = salon.branch.timezone;
  const status = openStatus(salon.openingHours, zone);
  const next = mine.data?.find((a) => ["booked", "requested", "checked_in"].includes(a.status) && new Date(a.end) > new Date());

  const book = (staffId = "any") => {
    reset();
    update({ staff: staffId });
    router.push(`/s/${slug}/book`);
  };

  return (
    <Screen>
      <View style={{ gap: SPACE(1) }}>
        <Display size={40}>{salon.name}</Display>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE(1) }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: status.open ? t.accent : t.muted }} />
          <Body tone="muted" testID="open-status">
            {status.label}
            {salon.branch.address ? `  ·  ${salon.branch.address}` : ""}
          </Body>
        </View>
      </View>

      <LineField height={120} parting={{ x: 0.78, y: 0.5 }} drift />

      {next && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Next visit ${dayLabel(next.start, zone)} at ${clock(next.start, zone)} with ${next.staff.name}`}
          onPress={() => router.push(`/s/${slug}/visit/${next.id}`)}
          style={{ borderWidth: 1, borderColor: t.line, borderRadius: RADIUS.card, padding: SPACE(2), backgroundColor: t.surface, gap: SPACE(0.5) }}
        >
          <Body size={13} tone="muted">
            Next visit · {STATUS_LABEL[next.status]}
          </Body>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE(1) }}>
            <Mono size={40}>{clock(next.start, zone)}</Mono>
            <Mono tone="muted">{meridiem(next.start, zone)}</Mono>
          </View>
          <Body>
            {dayLabel(next.start, zone)} with {next.staff.name} · {next.items.map((i) => i.name).join(" + ")}
          </Body>
        </Pressable>
      )}

      <Button label="Book a chair" onPress={() => book()} testID="book-a-chair" />

      <Section title="Barbers">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SPACE(2) }}>
          {staff.data?.map((s) => (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={`Book ${s.name}`}
              onPress={() => book(s.id)}
              style={{ width: 96, gap: SPACE(1), alignItems: "flex-start" }}
              testID={`barber-${s.name}`}
            >
              <LineAvatar id={s.id} name={s.name} size={64} />
              <Body weight="semi">{s.name}</Body>
              <Mono size={13} tone="muted">
                {s.rating ? `${s.rating.average.toFixed(1)} · ${s.rating.count}` : "New"}
              </Mono>
            </Pressable>
          ))}
        </ScrollView>
      </Section>

      <Hairline />
      {signedIn ? (
        <Button kind="secondary" label="Your visits" onPress={() => router.push(`/s/${slug}/visits`)} testID="your-visits" />
      ) : (
        <Note>Sign in when you book. We only need your phone number.</Note>
      )}
    </Screen>
  );
}
