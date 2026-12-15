import * as Location from "expo-location";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useSalon, useServices, useStaff } from "../../../src/api/hooks";
import { useDraft } from "../../../src/state/draft";
import { money } from "../../../src/state/time";
import { SPACE } from "../../../src/theme/tokens";
import { BackLink, Body, Button, Choice, Display, ErrorNote, Field, Mono, Note, Screen, Section, Skeleton } from "../../../src/ui/kit";
import { LineAvatar } from "../../../src/ui/marks";

export default function PickBarberAndService() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const salon = useSalon(slug).data!;
  const services = useServices(slug);
  const staff = useStaff(slug);
  const { draft, update } = useDraft();
  const [line1, setLine1] = useState(draft.address?.line1 ?? "");
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<unknown>(null);

  const anyHome = staff.data?.some((s) => s.homeVisits) ?? false;
  const picked = new Set(draft.serviceIds);
  const toggle = (id: string, kind: "main" | "addon") => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else {
      // One main service per visit; add-ons stack.
      if (kind === "main") services.data?.filter((s) => s.kind === "main").forEach((s) => next.delete(s.id));
      next.add(id);
    }
    update({ serviceIds: [...next] });
  };
  const chosen = services.data?.filter((s) => picked.has(s.id)) ?? [];
  const needsMain = chosen.length > 0 && !chosen.some((s) => s.kind === "main") && chosen.some((s) => !s.bookableAlone);
  const barbers = staff.data?.filter((s) => (draft.place === "home" ? s.homeVisits : true)) ?? [];
  const offers = (staffId: string) => draft.serviceIds.every((id) => staff.data?.find((s) => s.id === staffId)?.serviceIds.includes(id));

  const locate = async () => {
    setLocating(true);
    setLocError(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== "granted") throw new Error("Allow location so we can find barbers who visit you");
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      update({ address: { line1: line1.trim(), lat: pos.coords.latitude, lng: pos.coords.longitude } });
    } catch (e) {
      setLocError(e);
    } finally {
      setLocating(false);
    }
  };

  const homeReady = draft.place === "salon" || (draft.address && line1.trim().length >= 3);
  const ready = draft.serviceIds.length > 0 && !needsMain && homeReady && (draft.staff === "any" || offers(draft.staff));

  return (
    <Screen
      footer={
        <>
          {chosen.length > 0 && (
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
              <Body size={13} tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                {chosen.map((c) => c.name).join(" + ")} · {chosen.reduce((n, c) => n + c.durationMin, 0)} min
              </Body>
              <Mono testID="running-total">from {money(chosen.reduce((n, c) => n + c.priceMinor, 0), salon.currency)}</Mono>
            </View>
          )}
          <Button label={ready ? "See open times" : draft.serviceIds.length === 0 ? "Pick a service" : "See open times"} onPress={() => router.push(`/s/${slug}/time`)} disabled={!ready} testID="see-times" />
        </>
      }
    >
      <BackLink onPress={() => (router.canGoBack() ? router.back() : router.replace(`/s/${slug}`))} />
      <Display size={34}>What are we doing?</Display>

      {anyHome && (
        <View style={{ flexDirection: "row", gap: SPACE(1) }} accessibilityRole="radiogroup">
          {(["salon", "home"] as const).map((p) => (
            <View key={p} style={{ flex: 1 }}>
              <Choice selected={draft.place === p} onPress={() => update({ place: p, staff: "any" })} label={p === "salon" ? "In the salon" : "At home"} testID={`place-${p}`}>
                <Body weight="semi">{p === "salon" ? "In the salon" : "At home"}</Body>
              </Choice>
            </View>
          ))}
        </View>
      )}

      {draft.place === "home" && (
        <Section title="Where">
          <Field label="Address" value={line1} onChangeText={(v) => { setLine1(v); if (draft.address) update({ address: { ...draft.address, line1: v } }); }} placeholder="Street and number, flat" autoComplete="street-address" testID="address-line" />
          <Button kind="secondary" label={draft.address ? "Location set. Update it" : "Use my location"} onPress={locate} busy={locating} testID="use-location" />
          <ErrorNote error={locError} />
          <Note>Your address goes to the barber only after he accepts the visit.</Note>
        </Section>
      )}

      <Section title="Service">
        {services.isPending && <Skeleton rows={3} />}
        {services.data
          ?.filter((s) => s.kind === "main")
          .map((s) => (
            <Choice key={s.id} selected={picked.has(s.id)} onPress={() => toggle(s.id, "main")} label={`${s.name}, ${s.durationMin} minutes`} testID={`service-${s.name}`}>
              <Body weight="semi" style={{ flex: 1 }}>{s.name}</Body>
              <Mono tone="muted">{s.durationMin} min</Mono>
              <Mono>{money(s.priceMinor, salon.currency)}</Mono>
            </Choice>
          ))}
      </Section>
      <Section title="Add">
        {services.data
          ?.filter((s) => s.kind === "addon")
          .map((s) => (
            <Choice key={s.id} selected={picked.has(s.id)} onPress={() => toggle(s.id, "addon")} label={`Add ${s.name}`} testID={`service-${s.name}`}>
              <View style={{ flex: 1 }}>
                <Body weight="semi">{s.name}</Body>
                {!s.bookableAlone && <Body size={13} tone="muted">With a cut</Body>}
              </View>
              <Mono tone="muted">+{s.durationMin} min</Mono>
              <Mono>{money(s.priceMinor, salon.currency)}</Mono>
            </Choice>
          ))}
        {needsMain && <Body tone="accent">Pick a cut to go with this.</Body>}
        <Note>Prices are the salon's base price. Your barber's price shows with the times.</Note>
      </Section>

      <Section title="Barber">
        <Choice selected={draft.staff === "any"} onPress={() => update({ staff: "any" })} label="Any barber" testID="barber-any">
          <Body weight="semi" style={{ flex: 1 }}>Any barber</Body>
          <Body size={13} tone="muted">Most open times</Body>
        </Choice>
        {barbers.map((s) => {
          const ok = offers(s.id);
          return (
            <Choice key={s.id} selected={draft.staff === s.id} disabled={!ok} onPress={() => update({ staff: s.id })} label={s.name} testID={`pick-${s.name}`}>
              <LineAvatar id={s.id} name={s.name} size={40} />
              <Body weight="semi" style={{ flex: 1 }}>{s.name}</Body>
              <Body size={13} tone="muted">{ok ? (s.rating ? `${s.rating.average.toFixed(1)} rating` : "") : "Does not offer this"}</Body>
            </Choice>
          );
        })}
      </Section>
    </Screen>
  );
}
