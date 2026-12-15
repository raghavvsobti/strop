import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { Pressable, ScrollView, View } from "react-native";
import { useMyAppointments, useSalon, useServices, useSignedIn, useStaff } from "../../../src/api/hooks";
import { useDraft } from "../../../src/state/draft";
import { clock, dayLabel, meridiem, money, openStatus, STATUS_LABEL } from "../../../src/state/time";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { RADIUS, SPACE } from "../../../src/theme/tokens";
import { Body, Button, Display, Hairline, Mono, Note, Rise, Screen, Section, Skeleton } from "../../../src/ui/kit";
import { LineField } from "../../../src/ui/LineField";
import { LineAvatar } from "../../../src/ui/marks";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hm = (v: string) => DateTime.fromFormat(v === "24:00" ? "00:00" : v, "HH:mm").toFormat("h:mm a").replace(":00", "");

export default function SalonHome() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const t = useTheme();
  const salon = useSalon(slug).data!;
  const staff = useStaff(slug);
  const services = useServices(slug);
  const signedIn = useSignedIn();
  const mine = useMyAppointments(slug);
  const { update, reset } = useDraft();
  const zone = salon.branch.timezone;
  const status = openStatus(salon.openingHours, zone);
  const upcoming = mine.data?.filter((a) => ["booked", "requested", "checked_in"].includes(a.status) && new Date(a.end) > new Date()) ?? [];
  const next = upcoming.at(-1);
  const last = mine.data?.find((a) => a.status === "completed");
  const toReview = mine.data?.find((a) => a.status === "completed" && !a.review);
  const today = DateTime.now().setZone(zone).weekday;

  const book = (staffId = "any", serviceIds: string[] = []) => {
    reset();
    update({ staff: staffId, serviceIds });
    router.push(`/s/${slug}/book`);
  };

  return (
    <Screen footer={<Button label="Book a chair" onPress={() => book()} testID="book-a-chair" />}>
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

      <LineField height={104} parting={{ x: 0.78, y: 0.5 }} drift />

      <Rise>
        {next && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Next visit ${dayLabel(next.start, zone)} at ${clock(next.start, zone)} with ${next.staff.name}`}
            onPress={() => router.push(`/s/${slug}/visit/${next.id}`)}
            style={{ borderWidth: 1, borderColor: t.accent, borderRadius: RADIUS.card, padding: SPACE(2), backgroundColor: t.surface, gap: SPACE(0.5) }}
          >
            <Body size={13} tone="muted">Next visit · {STATUS_LABEL[next.status]}</Body>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE(1) }}>
              <Mono size={40}>{clock(next.start, zone)}</Mono>
              <Mono tone="muted">{meridiem(next.start, zone)}</Mono>
            </View>
            <Body>
              {dayLabel(next.start, zone)} with {next.staff.name} · {next.items.map((i) => i.name).join(" + ")}
            </Body>
          </Pressable>
        )}

        {toReview && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/s/${slug}/review/${toReview.id}`)}
            style={{ borderWidth: 1, borderColor: t.line, borderRadius: RADIUS.card, padding: SPACE(2), flexDirection: "row", alignItems: "center", gap: SPACE(2) }}
          >
            <View style={{ flex: 1 }}>
              <Body weight="semi">How was {toReview.staff.name}?</Body>
              <Body size={13} tone="muted">{dayLabel(toReview.start, zone)} · {toReview.items.map((i) => i.name).join(" + ")}</Body>
            </View>
            <Body tone="accent" weight="medium">Review</Body>
          </Pressable>
        )}

        {last && !next && (
          <Pressable
            accessibilityRole="button"
            testID="book-again"
            onPress={() => book(last.staff.id, last.items.map((i) => i.serviceId))}
            style={{ borderWidth: 1, borderColor: t.line, borderRadius: RADIUS.card, padding: SPACE(2), flexDirection: "row", alignItems: "center", gap: SPACE(2), backgroundColor: t.surface }}
          >
            <View style={{ flex: 1 }}>
              <Body weight="semi">Same again?</Body>
              <Body size={13} tone="muted">{last.items.map((i) => i.name).join(" + ")} with {last.staff.name}</Body>
            </View>
            <Body tone="accent" weight="medium">Pick a time</Body>
          </Pressable>
        )}

        <Section title="Barbers">
          {staff.isPending ? (
            <Skeleton rows={1} height={110} />
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SPACE(2) }}>
              {staff.data?.map((s) => (
                <Pressable
                  key={s.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.name}, see profile`}
                  onPress={() => router.push(`/s/${slug}/barber/${s.id}`)}
                  style={{ width: 96, gap: SPACE(1), alignItems: "flex-start" }}
                  testID={`barber-${s.name}`}
                >
                  <LineAvatar id={s.id} name={s.name} size={64} />
                  <Body weight="semi">{s.name}</Body>
                  <Mono size={13} tone="muted">{s.rating ? `${s.rating.average.toFixed(1)} · ${s.rating.count}` : "New"}</Mono>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </Section>

        <Section title="Services">
          {services.isPending && <Skeleton rows={3} height={28} />}
          {services.data?.map((s) => (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={`Book ${s.name}`}
              onPress={() => book("any", s.kind === "main" || s.bookableAlone ? [s.id] : [])}
              style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE(1), minHeight: 32 }}
            >
              <Body weight="medium">{s.name}</Body>
              <View style={{ flex: 1, borderBottomWidth: 1, borderBottomColor: t.line, borderStyle: "dotted", marginBottom: 4 }} />
              <Mono size={13} tone="muted">{s.durationMin} min</Mono>
              <Mono>{money(s.priceMinor, salon.currency)}</Mono>
            </Pressable>
          ))}
        </Section>

        <Section title="Hours">
          {DAYS.map((d, i) => {
            const h = salon.openingHours.filter((x) => x.weekday === i + 1).sort((a, b) => a.opens.localeCompare(b.opens));
            const isToday = today === i + 1;
            return (
              <View key={d} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Body weight={isToday ? "semi" : "regular"} tone={isToday ? "ink" : "muted"}>{isToday ? `${d} · today` : d}</Body>
                <Mono size={13} tone={isToday ? "ink" : "muted"}>{h.length ? h.map((x) => `${hm(x.opens)} to ${hm(x.closes)}`).join(", ") : "Closed"}</Mono>
              </View>
            );
          })}
        </Section>

        <Hairline />
        {signedIn ? (
          <Button kind="secondary" label="Your visits" onPress={() => router.push(`/s/${slug}/visits`)} testID="your-visits" />
        ) : (
          <Note>Sign in when you book. We only need your phone number.</Note>
        )}
      </Rise>
    </Screen>
  );
}
