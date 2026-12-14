import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { api, type Appointment } from "../api/client";
import { salonPath, useServices } from "../api/hooks";
import { money } from "../state/time";
import { SPACE } from "../theme/tokens";
import { Body, Button, Choice, ErrorNote, Field, Mono, Section } from "./kit";

/** Add a walk-in who sits down now. */
export function WalkIn({ slug, staff, currency, onDone }: { slug: string; staff: { id: string; name: string }[]; currency: string; onDone: () => void }) {
  const services = useServices(slug);
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [staffId, setStaffId] = useState(staff[0]?.id ?? "");
  const add = useMutation({
    mutationFn: () => api<Appointment>(`${salonPath(slug)}/walk-ins`, { method: "POST", body: { staffId, serviceIds: [serviceId], name: name.trim() } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["calendar", slug] });
      onDone();
    },
  });
  return (
    <View style={{ gap: SPACE(2) }}>
      <Field label="Customer name" value={name} onChangeText={setName} testID="walkin-name" />
      {staff.length > 1 && (
        <Section title="Barber">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE(1) }}>
            {staff.map((s) => (
              <View key={s.id} style={{ minWidth: 120, flexGrow: 1 }}>
                <Choice selected={staffId === s.id} onPress={() => setStaffId(s.id)} label={s.name}>
                  <Body weight="medium">{s.name}</Body>
                </Choice>
              </View>
            ))}
          </View>
        </Section>
      )}
      <Section title="Service">
        {services.data
          ?.filter((s) => s.kind === "main" || s.bookableAlone)
          .map((s) => (
            <Choice key={s.id} selected={serviceId === s.id} onPress={() => setServiceId(s.id)} label={s.name} testID={`walkin-${s.name}`}>
              <Body weight="medium" style={{ flex: 1 }}>{s.name}</Body>
              <Mono tone="muted">{money(s.priceMinor, currency)}</Mono>
            </Choice>
          ))}
      </Section>
      <ErrorNote error={add.error} />
      <Button label="Seat now" onPress={() => add.mutate()} disabled={!name.trim() || !serviceId || !staffId} busy={add.isPending} testID="walkin-add" />
      <Button kind="quiet" label="Cancel" onPress={onDone} />
    </View>
  );
}
