import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useCalendar, useLedger, usePolicies, useSalon, useSignedIn } from "../../../src/api/hooks";
import { money, todayIn } from "../../../src/state/time";
import { DateTime } from "luxon";
import { SPACE } from "../../../src/theme/tokens";
import { ApptActions } from "../../../src/ui/ApptActions";
import { Body, Button, Choice, Display, ErrorNote, Hairline, Loading, Mono, Note, Screen } from "../../../src/ui/kit";
import { WalkIn } from "../../../src/ui/WalkIn";

/** The barber's day: requests to answer, the chair schedule, walk-ins and what he is owed. */
export default function StaffToday() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const signedIn = useSignedIn();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const [offset, setOffset] = useState(0);
  const date = DateTime.fromISO(todayIn(zone), { zone }).plus({ days: offset }).toISODate()!;
  const cal = useCalendar(slug, date);
  const ledger = useLedger(slug);
  const policies = usePolicies(slug);
  const [walkIn, setWalkIn] = useState(false);

  if (!signedIn) {
    return (
      <Screen>
        <Display size={32}>Staff sign in</Display>
        <Button label="Sign in" onPress={() => router.push(`/sign-in?next=/s/${slug}/staff`)} />
      </Screen>
    );
  }
  const me = cal.data?.staff;
  const balance = ledger.data?.balances[0];
  const requests = cal.data?.appointments.filter((a) => a.status === "requested") ?? [];
  const rest = cal.data?.appointments.filter((a) => a.status !== "requested" && a.status !== "held") ?? [];
  const collectHome = policies.data?.staff[0]?.effective["collect.home"] ?? policies.data?.effective["collect.home"];

  return (
    <Screen>
      <Body tone="accent" accessibilityRole="link" onPress={() => router.replace("/")}>
        Accounts
      </Body>
      <Display size={36}>{me?.length === 1 ? `${me[0]!.name}'s chair` : "Today"}</Display>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SPACE(1) }}>
        {[0, 1, 2, 3, 4, 5, 6].map((o) => {
          const d = DateTime.fromISO(todayIn(zone), { zone }).plus({ days: o });
          const label = o === 0 ? "Today" : o === 1 ? "Tomorrow" : d.toFormat("ccc d");
          return (
            <View key={o} style={{ minWidth: 96 }}>
              <Choice selected={offset === o} onPress={() => setOffset(o)} label={label} testID={`staff-day-${d.toISODate()}`}>
                <Body weight="medium">{label}</Body>
              </Choice>
            </View>
          );
        })}
      </ScrollView>
      {balance && ledger.data?.balances.length === 1 && (
        <View style={{ gap: SPACE(0.5) }}>
          <Body size={13} tone="muted">Open balance with the salon</Body>
          <Mono size={28} testID="balance">
            {balance.balanceMinor === 0
              ? "Settled"
              : balance.balanceMinor > 0
                ? `Salon owes you ${money(balance.balanceMinor, salon.currency)}`
                : `You owe ${money(-balance.balanceMinor, salon.currency)}`}
          </Mono>
        </View>
      )}
      <Hairline />
      {cal.isPending && <Loading />}
      <ErrorNote error={cal.error} />
      {requests.length > 0 && <Body weight="semi">Home visit requests</Body>}
      {requests.map((a) => (
        <ApptActions key={a.id} slug={slug} a={a} zone={zone} collectHome={collectHome} />
      ))}
      {walkIn && me ? (
        <WalkIn slug={slug} staff={me} currency={salon.currency} onDone={() => setWalkIn(false)} />
      ) : (
        offset === 0 && <Button kind="secondary" label="Add walk-in" onPress={() => setWalkIn(true)} testID="add-walk-in" />
      )}
      {cal.data && rest.length === 0 && <Note>Nothing booked this day yet.</Note>}
      {rest.map((a) => (
        <ApptActions key={a.id} slug={slug} a={a} zone={zone} collectHome={collectHome} />
      ))}
    </Screen>
  );
}
