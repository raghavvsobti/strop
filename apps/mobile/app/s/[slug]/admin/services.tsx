import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import type { ManagedService } from "../../../../src/api/client";
import { useManage, useManageServices, useSalon } from "../../../../src/api/hooks";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { RADIUS, SPACE } from "../../../../src/theme/tokens";
import { AdminNav } from "../../../../src/ui/AdminNav";
import { Body, Button, Choice, Display, ErrorNote, Field, Note, Screen, Section, Skeleton } from "../../../../src/ui/kit";

type Saved = { services: ManagedService[] };
const digitsOf = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

function Row({ slug, s, currency }: { slug: string; s: ManagedService; currency: string }) {
  const t = useTheme();
  const save = useManage<Saved>(slug);
  const unit = 10 ** digitsOf(currency);
  const [price, setPrice] = useState(String(s.priceMinor / unit));
  const [mins, setMins] = useState(String(s.durationMin));
  useEffect(() => {
    setPrice(String(s.priceMinor / unit));
    setMins(String(s.durationMin));
  }, [s.priceMinor, s.durationMin, unit]);
  const changed = Math.round(Number(price) * unit) !== s.priceMinor || Number(mins) !== s.durationMin;
  return (
    <View testID={`service-row-${s.name}`} style={{ flexDirection: "row", alignItems: "flex-end", gap: SPACE(1.5), flexWrap: "wrap", paddingVertical: SPACE(1.5), borderBottomWidth: 1, borderBottomColor: t.line, opacity: s.active ? 1 : 0.55 }}>
      <View style={{ flexGrow: 1, flexBasis: 180, paddingBottom: SPACE(1.5) }}>
        <Body weight="semi">{s.name}{s.active ? "" : " · off"}</Body>
        <Body size={13} tone="muted">{s.kind === "main" ? "Main service" : s.bookableAlone ? "Add-on, also on its own" : "Add-on, with a main service"}</Body>
      </View>
      <View style={{ width: 120 }}><Field label={`Price, ${currency}`} value={price} onChangeText={(v) => setPrice(v.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" testID={`price-${s.name}`} /></View>
      <View style={{ width: 100 }}><Field label="Minutes" value={mins} onChangeText={(v) => setMins(v.replace(/\D/g, ""))} keyboardType="number-pad" testID={`mins-${s.name}`} /></View>
      <View style={{ width: 96 }}>
        <Button
          kind={changed ? "primary" : "secondary"}
          label={changed ? "Save" : "Saved"}
          disabled={!changed || !(Number(mins) >= 5)}
          busy={save.isPending}
          testID={`save-${s.name}`}
          onPress={() => save.mutate({ path: `manage/services/${s.id}`, method: "PATCH", body: { priceMinor: Math.round(Number(price) * unit), durationMin: Number(mins) } })}
        />
      </View>
      <Body tone="accent" accessibilityRole="button" style={{ paddingBottom: SPACE(1.5) }} onPress={() => save.mutate({ path: `manage/services/${s.id}`, method: "PATCH", body: { active: !s.active } })}>
        {s.active ? "Turn off" : "Turn on"}
      </Body>
      <ErrorNote error={save.error} />
    </View>
  );
}

export default function Services() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const t = useTheme();
  const salon = useSalon(slug).data!;
  const q = useManageServices(slug);
  const add = useManage<Saved>(slug);
  const unit = 10 ** digitsOf(salon.currency);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"main" | "addon">("main");
  const [price, setPrice] = useState("");
  const [mins, setMins] = useState("30");
  return (
    <Screen maxWidth={1000}>
      <AdminNav slug={slug} current="services" name={salon.name} />
      <Display size={36}>Services and prices</Display>
      <Note>A new price applies to new bookings. Visits already booked keep the price they were booked at. A barber's own prices and home prices sit on top of these.</Note>
      {q.isPending && <Skeleton rows={4} height={72} />}
      <ErrorNote error={q.error} />
      <View>{q.data?.services.map((s) => <Row key={s.id} slug={slug} s={s} currency={salon.currency} />)}</View>

      <Section title="Add a service">
        <View style={{ gap: SPACE(2), maxWidth: 520, borderWidth: 1, borderColor: t.line, borderRadius: RADIUS.card, padding: SPACE(2.5) }}>
          <Field label="Name" value={name} onChangeText={setName} placeholder="Hot towel shave" testID="new-service-name" />
          <View style={{ flexDirection: "row", gap: SPACE(1) }}>
            {(["main", "addon"] as const).map((k) => (
              <View key={k} style={{ flex: 1 }}>
                <Choice selected={kind === k} onPress={() => setKind(k)} label={k === "main" ? "Main service" : "Add-on"}>
                  <Body weight="medium">{k === "main" ? "Main service" : "Add-on"}</Body>
                </Choice>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: "row", gap: SPACE(1.5) }}>
            <View style={{ flex: 1 }}><Field label={`Price, ${salon.currency}`} value={price} onChangeText={(v) => setPrice(v.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" testID="new-service-price" /></View>
            <View style={{ flex: 1 }}><Field label="Minutes" value={mins} onChangeText={(v) => setMins(v.replace(/\D/g, ""))} keyboardType="number-pad" testID="new-service-mins" /></View>
          </View>
          <ErrorNote error={add.error} />
          <Button
            label="Add service"
            busy={add.isPending}
            disabled={!name.trim() || price === "" || !(Number(mins) >= 5)}
            testID="new-service-save"
            onPress={() =>
              add.mutate(
                { path: "manage/services", method: "POST", body: { name: name.trim(), kind, durationMin: Number(mins), priceMinor: Math.round(Number(price) * unit) } },
                { onSuccess: () => { setName(""); setPrice(""); } },
              )
            }
          />
        </View>
      </Section>
    </Screen>
  );
}
