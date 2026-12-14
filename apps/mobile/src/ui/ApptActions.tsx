import { useState } from "react";
import { View } from "react-native";
import type { Appointment } from "../api/client";
import { useAppointmentAction } from "../api/hooks";
import { clock, meridiem, money, STATUS_LABEL } from "../state/time";
import { useTheme } from "../theme/ThemeProvider";
import { RADIUS, SPACE } from "../theme/tokens";
import { Body, Button, Choice, ErrorNote, Field, Mono, Note } from "./kit";

/** One booking with the next steps a barber or manager can take. */
export function ApptActions({ slug, a, zone, collectHome }: { slug: string; a: Appointment; zone: string; collectHome?: string }) {
  const t = useTheme();
  const act = useAppointmentAction(slug);
  const [paying, setPaying] = useState(false);
  const [method, setMethod] = useState<"cash" | "card" | "transfer">("card");
  const [tip, setTip] = useState("");
  const [collectedBy, setCollectedBy] = useState<"salon" | "barber">("salon");
  const run = (action: string, body?: unknown) => act.mutate({ id: a.id, action, body });
  const tipMinor = Math.round((Number.parseFloat(tip || "0") || 0) * 100);

  return (
    <View testID={`appt-${a.id}`} style={{ borderWidth: 1, borderColor: t.line, borderRadius: RADIUS.card, padding: SPACE(2), gap: SPACE(1), backgroundColor: t.surface }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE(1) }}>
        <Mono size={24}>{clock(a.start, zone)}</Mono>
        <Mono tone="muted">{meridiem(a.start, zone)}</Mono>
        <View style={{ flex: 1 }} />
        <Body size={13} tone={a.status === "requested" ? "accent" : "muted"} weight="medium">
          {STATUS_LABEL[a.status]}
        </Body>
      </View>
      <Body weight="semi">
        {a.customer.name} · {a.items.map((i) => i.name).join(" + ")}
      </Body>
      <Body size={13} tone="muted">
        {a.staff.name} · {money(a.totalMinor, a.currency)}
        {a.source === "walk_in" ? " · Walk-in" : ""}
        {a.place === "home" ? ` · Home: ${a.address?.line1 ?? a.address?.area ?? "address after you accept"}` : ""}
      </Body>
      <ErrorNote error={act.error} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE(1) }}>
        {a.status === "requested" && (
          <>
            <Grow><Button label="Accept" onPress={() => run("accept")} busy={act.isPending} testID="accept" /></Grow>
            <Grow><Button kind="secondary" label="Decline" onPress={() => run("decline")} testID="decline" /></Grow>
          </>
        )}
        {a.status === "booked" && (
          <>
            <Grow><Button label="Check in" onPress={() => run("check-in")} busy={act.isPending} testID="check-in" /></Grow>
            <Grow><Button kind="secondary" label="No show" onPress={() => run("no-show")} testID="no-show" /></Grow>
          </>
        )}
        {a.status === "checked_in" && <Grow><Button label="Start" onPress={() => run("start")} busy={act.isPending} testID="start" /></Grow>}
        {a.status === "in_chair" && <Grow><Button label="Finish" onPress={() => run("complete")} busy={act.isPending} testID="finish" /></Grow>}
        {a.status === "completed" && !a.payment && !paying && <Grow><Button label="Take payment" onPress={() => setPaying(true)} testID="take-payment" /></Grow>}
      </View>
      {paying && !a.payment && (
        <View style={{ gap: SPACE(1) }}>
          <View style={{ flexDirection: "row", gap: SPACE(1) }}>
            {(["card", "cash", "transfer"] as const).map((m) => (
              <View key={m} style={{ flex: 1 }}>
                <Choice selected={method === m} onPress={() => setMethod(m)} label={m} testID={`method-${m}`}>
                  <Body weight="medium">{m[0]!.toUpperCase() + m.slice(1)}</Body>
                </Choice>
              </View>
            ))}
          </View>
          {a.place === "home" && collectHome === "customer_choice" && (
            <View style={{ flexDirection: "row", gap: SPACE(1) }}>
              {(["salon", "barber"] as const).map((c) => (
                <View key={c} style={{ flex: 1 }}>
                  <Choice selected={collectedBy === c} onPress={() => setCollectedBy(c)} label={`Paid to ${c}`}>
                    <Body weight="medium">Paid to {c}</Body>
                  </Choice>
                </View>
              ))}
            </View>
          )}
          <Field label="Tip" value={tip} onChangeText={(v) => setTip(v.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" placeholder="0" testID="tip" />
          <Button
            label={`Record ${money(a.totalMinor + tipMinor, a.currency)}`}
            busy={act.isPending}
            testID="record-payment"
            onPress={() => act.mutate({ id: a.id, action: "payments", body: { method, tipMinor, collectedBy } }, { onSuccess: () => setPaying(false) })}
          />
        </View>
      )}
      {a.payment && (
        <Note>
          Paid by {a.payment.method}
          {a.payment.tipMinor ? `, tip ${money(a.payment.tipMinor, a.currency)}` : ""}.
          {a.payment.barberMinor !== undefined ? ` Barber ${money(a.payment.barberMinor, a.currency)}, salon ${money(a.payment.salonMinor ?? 0, a.currency)}.` : ""}
        </Note>
      )}
    </View>
  );
}

const Grow = ({ children }: { children: React.ReactNode }) => <View style={{ flexGrow: 1, minWidth: 120 }}>{children}</View>;
