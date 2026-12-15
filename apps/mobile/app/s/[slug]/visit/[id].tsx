import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useAppointment, useAppointmentAction, useSalon } from "../../../../src/api/hooks";
import { useDraft } from "../../../../src/state/draft";
import { clock, dayLabel, meridiem, money, STATUS_LABEL } from "../../../../src/state/time";
import { SPACE } from "../../../../src/theme/tokens";
import { BackLink, Body, Button, Display, ErrorNote, Hairline, Loading, Mono, Note, Screen } from "../../../../src/ui/kit";
import { LineField } from "../../../../src/ui/LineField";

export default function Visit() {
  const { slug, id, fresh } = useLocalSearchParams<{ slug: string; id: string; fresh?: string }>();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const appt = useAppointment(slug, id);
  const action = useAppointmentAction(slug);
  const [askCancel, setAskCancel] = useState(false);
  const { reset, update } = useDraft();

  if (!appt.data) return <Screen><Loading /><ErrorNote error={appt.error} /></Screen>;
  const a = appt.data;
  const upcoming = ["booked", "requested", "held"].includes(a.status);
  const cutoffH = a.place === "home" ? salon.cancellation.homeCutoffHours : salon.cancellation.salonCutoffHours;
  const late = a.status === "booked" && Date.parse(a.start) - Date.now() < cutoffH * 3_600_000;
  const headline =
    a.status === "requested"
      ? `Waiting for ${a.staff.name}`
      : a.status === "booked" && fresh
        ? `See you ${dayLabel(a.start, zone).split(" ")[0]}`
        : STATUS_LABEL[a.status];

  return (
    <Screen>
      <BackLink label={salon.name} onPress={() => router.replace(`/s/${slug}`)} />
      <LineField height={150} parting={{ x: 0.5, y: 0.5 }} part={fresh ? 0.35 : 0.2} />
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE(1) }}>
        <Mono size={72} testID="visit-time">{clock(a.start, zone)}</Mono>
        <Mono size={22} tone="muted">{meridiem(a.start, zone)}</Mono>
      </View>
      <Display size={30} testID="visit-status">{headline}</Display>
      <Body size={17}>
        {dayLabel(a.start, zone)} with {a.staff.name} · {a.items.map((i) => i.name).join(" + ")}
      </Body>
      {a.status === "requested" && a.respondBy && (
        <Note>{a.staff.name} answers by {clock(a.respondBy, zone)} {meridiem(a.respondBy, zone)}. If not, the time is released and we tell you.</Note>
      )}
      <Hairline />
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Body>{a.place === "home" ? `At ${a.address?.line1 ?? "your address"}` : salon.branch.address || salon.name}</Body>
        <Mono>{money(a.totalMinor, a.currency)}</Mono>
      </View>
      {a.feeMinor > 0 && <Note>A fee of {money(a.feeMinor, a.currency)} applies to this booking under the salon's policy.</Note>}
      <ErrorNote error={action.error} />

      {(a.status === "booked" || a.status === "requested") && !askCancel && (
        <Button kind="secondary" label="Move to another time" onPress={() => router.push(`/s/${slug}/time?move=${a.id}`)} testID="move-booking" />
      )}
      {upcoming && !askCancel && <Button kind="quiet" label="Cancel booking" onPress={() => setAskCancel(true)} testID="cancel-booking" />}
      {a.status === "completed" && (
        <Button
          kind="secondary"
          label={`Book ${a.staff.name} again`}
          testID="rebook"
          onPress={() => {
            reset();
            update({ staff: a.staff.id, serviceIds: a.items.map((i) => i.serviceId) });
            router.push(`/s/${slug}/book`);
          }}
        />
      )}
      {askCancel && (
        <View style={{ gap: SPACE(1) }}>
          <Body weight="medium">
            {late ? `This is inside the ${cutoffH} hour window, so the salon's late cancellation fee may apply.` : "Cancel this booking? It's free."}
          </Body>
          <Button label="Yes, cancel" busy={action.isPending} onPress={() => action.mutate({ id: a.id, action: "cancel" }, { onSuccess: () => setAskCancel(false) })} testID="cancel-yes" />
          <Button kind="quiet" label="Keep it" onPress={() => setAskCancel(false)} />
        </View>
      )}
      {a.status === "completed" && !a.review && <Button label="Review your visit" onPress={() => router.push(`/s/${slug}/review/${a.id}`)} testID="review-visit" />}
      {a.review && <Note>Thanks for your review.</Note>}
      <Button kind="quiet" label="All your visits" onPress={() => router.push(`/s/${slug}/visits`)} />
    </Screen>
  );
}
