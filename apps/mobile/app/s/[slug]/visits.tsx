import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { useMyAppointments, useSalon } from "../../../src/api/hooks";
import { clock, dayLabel, money, STATUS_LABEL } from "../../../src/state/time";
import { SPACE } from "../../../src/theme/tokens";
import { Body, Choice, Display, ErrorNote, Loading, Mono, Note, Screen } from "../../../src/ui/kit";

export default function Visits() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const mine = useMyAppointments(slug);
  return (
    <Screen>
      <Body tone="accent" accessibilityRole="link" onPress={() => router.replace(`/s/${slug}`)}>
        {salon.name}
      </Body>
      <Display size={34}>Your visits</Display>
      {mine.isPending && <Loading />}
      <ErrorNote error={mine.error} />
      {mine.data?.length === 0 && <Note>No visits yet.</Note>}
      {mine.data?.map((a) => (
        <Choice key={a.id} selected={false} label={`${dayLabel(a.start, zone)} ${clock(a.start, zone)}, ${STATUS_LABEL[a.status]}`} onPress={() => router.push(`/s/${slug}/visit/${a.id}`)}>
          <Mono size={20}>{clock(a.start, zone)}</Mono>
          <View style={{ flex: 1, gap: SPACE(0.25) }}>
            <Body weight="semi">{dayLabel(a.start, zone)} · {a.staff.name}</Body>
            <Body size={13} tone="muted">
              {STATUS_LABEL[a.status]} · {a.items.map((i) => i.name).join(" + ")}
            </Body>
          </View>
          <Mono tone="muted">{money(a.totalMinor, a.currency)}</Mono>
        </Choice>
      ))}
    </Screen>
  );
}
