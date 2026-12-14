import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { api, type Appointment } from "../../../../src/api/client";
import { salonPath, useAppointment, useSalon } from "../../../../src/api/hooks";
import { useDraft } from "../../../../src/state/draft";
import { clock, dayLabel, meridiem, money } from "../../../../src/state/time";
import { SPACE } from "../../../../src/theme/tokens";
import { Body, Button, Display, ErrorNote, Hairline, Loading, Mono, Note, Screen } from "../../../../src/ui/kit";

function useCountdown(until: string | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  if (!until) return null;
  const left = Math.max(0, Math.floor((Date.parse(until) - now) / 1000));
  return { left, text: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` };
}

export default function ConfirmBooking() {
  const { slug, id } = useLocalSearchParams<{ slug: string; id: string }>();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const appt = useAppointment(slug, id);
  const qc = useQueryClient();
  const { reset } = useDraft();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const timer = useCountdown(appt.data?.holdExpiresAt ?? null);

  if (!appt.data) return <Screen><Loading /><ErrorNote error={appt.error} /></Screen>;
  const a = appt.data;
  const expired = timer !== null && timer.left === 0;
  const cutoff = a.place === "home" ? salon.cancellation.homeCutoffHours : salon.cancellation.salonCutoffHours;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = await api<Appointment>(`${salonPath(slug)}/appointments/${id}/confirm`, { method: "POST", body: {} });
      qc.setQueryData(["appt", slug, id], done);
      qc.invalidateQueries({ queryKey: ["mine", slug] });
      qc.invalidateQueries({ queryKey: ["availability", slug] });
      reset();
      router.dismissAll();
      router.push(`/s/${slug}/visit/${id}?fresh=1`);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Display size={34}>Check and confirm</Display>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE(1) }}>
        <Mono size={64}>{clock(a.start, zone)}</Mono>
        <Mono size={20} tone="muted">{meridiem(a.start, zone)}</Mono>
      </View>
      <Body size={17}>
        {dayLabel(a.start, zone)} with {a.staff.name}
        {a.place === "home" ? ", at your address" : `, at ${salon.name}`}
      </Body>
      <Hairline />
      {a.items.map((i) => (
        <View key={i.serviceId} style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Body>{i.name} · {i.durationMin} min</Body>
          <Mono>{money(i.priceMinor, a.currency)}</Mono>
        </View>
      ))}
      {a.calloutFeeMinor > 0 && (
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Body>Call-out fee</Body>
          <Mono>{money(a.calloutFeeMinor, a.currency)}</Mono>
        </View>
      )}
      <Hairline />
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Body weight="semi">Total, paid after the visit</Body>
        <Mono size={20} testID="confirm-total">{money(a.totalMinor, a.currency)}</Mono>
      </View>
      <Note>
        Free to cancel up to {cutoff} hours before.
        {a.place === "home" ? ` ${a.staff.name} accepts or declines the visit, and gets your address only after accepting.` : ""}
      </Note>
      {timer && !expired && <Note>Held for you for {timer.text}.</Note>}
      {expired && <Body tone="accent">The hold has run out. Go back and pick the time again.</Body>}
      <ErrorNote error={error} />
      <Button label={a.place === "home" ? "Send request" : "Confirm booking"} onPress={confirm} busy={busy} disabled={expired || a.status !== "held"} testID="confirm-booking" />
      <Button kind="quiet" label="Change time" onPress={() => router.back()} />
    </Screen>
  );
}
