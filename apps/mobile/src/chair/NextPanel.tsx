import { router } from "expo-router";
import { View } from "react-native";
import type { Appointment } from "../api/client";
import { useAppointmentAction } from "../api/hooks";
import { useRefresh } from "../api/chair";
import { clock, money } from "../state/time";
import { Body, Button, ErrorNote, Num, Panel } from "../ui/kit";
import { countdown, endsAt, firstName, nextStep, plural, services, untilWords } from "./logic";
import { useNow } from "./parts";

/** The next customer and the one thing to do. */
export function NextPanel({ slug, a, zone }: { slug: string; a: Appointment; zone: string }) {
  const step = nextStep(a);
  const now = useNow(step === "finish" ? 1000 : 15_000);
  const act = useAppointmentAction(slug);
  const refresh = useRefresh(slug);
  const name = firstName(a.customer.name);
  const left = endsAt(a) - now;
  const over = step === "finish" && left < 0;
  const open = () => router.push(`/s/${slug}/chair/visit/${a.id}` as never);
  const pay = () => router.push(`/s/${slug}/checkout/${a.id}` as never);
  const send = (action: string) => act.mutate({ id: a.id, action }, { onSuccess: () => { refresh(); if (action === "start") open(); } });

  const words = step === "finish"
    ? over ? `In your chair, ${plural(Math.ceil(-left / 60_000), "minute")} over` : `In your chair, ${plural(Math.ceil(left / 60_000), "minute")} left`
    : step === "outside" ? "You are inside"
    : step === "take" ? "Done, not paid yet"
    : step === "start" ? `Here. ${services(a)}`
    : `${a.place === "home" ? "Home visit. " : ""}${services(a)}, ${untilWords(a.start, now, zone)}`;
  const figure = step === "finish" ? countdown(left) : step === "take" ? money(a.totalMinor, a.currency) : clock(a.start, zone);
  const button = {
    check_in: { label: `${name} is here`, go: () => send("check-in") },
    start: { label: `Start ${name}`, go: () => send("start") },
    finish: { label: "Finish and charge", go: pay },
    take: { label: `Take ${money(a.totalMinor, a.currency)}`, go: pay },
    arrive: { label: "Go to the visit", go: open },
    outside: { label: "Open the visit", go: open },
    answer: { label: "Answer", go: open },
  }[step ?? "answer"];
  const card = step === "check_in" || step === "start" || step === "finish" || step === "take";

  return (
    <Panel>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Body size={18} weight="semi" testID="chair-next-name">{a.customer.name}</Body>
          <Body size={15} tone={over ? "alert" : "muted"}>{words}</Body>
        </View>
        <Num size={44} tone={over ? "alert" : "ink"} testID="chair-next-figure">{figure}</Num>
      </View>
      <ErrorNote error={act.error} />
      <Button testID={`chair-act-${step ?? "open"}`} label={button.label} busy={act.isPending} onPress={button.go} />
      {card && <Button small kind="quiet" testID="chair-next-card" label={step === "finish" ? "Open the visit" : `See ${name}'s card`} onPress={open} />}
    </Panel>
  );
}
