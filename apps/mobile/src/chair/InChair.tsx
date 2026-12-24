import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useCard } from "../api/chair";
import type { Appointment } from "../api/client";
import { useCalendar, useServices, useStaff } from "../api/hooks";
import { clock, inZone, money } from "../state/time";
import { useTheme } from "../theme/ThemeProvider";
import { Body, Button, Icon, Note, Num, Screen, Section, Sheet, SheetRow, TopBar } from "../ui/kit";
import { CustomerCardView } from "./CardParts";
import { countdown, countWord, endsAt, firstName, isAhead, lateFor, minutesOf, ms, plural, services } from "./logic";
import { SmallLink, useNow } from "./parts";

/** The timer, readable from arm's length, and what running over does to the next person. */
export function InChair({ slug, a, zone, onBack }: { slug: string; a: Appointment; zone: string; onBack: () => void }) {
  const t = useTheme();
  const now = useNow(1000);
  const [card, setCard] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const all = useServices(slug).data ?? [];
  const mine = useStaff(slug).data?.find((s) => s.id === a.staff.id)?.serviceIds;
  const known = useCard(slug, a.customer.id).data;
  const cal = useCalendar(slug, inZone(a.start, zone).toISODate()!);

  const total = minutesOf(a);
  const extraMin = added.reduce((n, id) => n + (all.find((s) => s.id === id)?.durationMin ?? 0), 0);
  const end = endsAt(a) + extraMin * 60_000;
  const left = end - now;
  const over = left < 0;
  const extras = all.filter((s) => s.kind === "addon" && (!mine || mine.includes(s.id)) && !a.items.some((i) => i.serviceId === s.id));
  const next = (cal.data?.appointments ?? []).filter((x) => x.staff.id === a.staff.id && x.id !== a.id && isAhead(x) && ms(x.start) >= ms(a.start)).sort((x, y) => ms(x.start) - ms(y.start))[0];
  const late = lateFor(Math.max(end, now), next);
  // One stroke per five minutes, up to an hour and a half.
  const strokes = Math.min(18, Math.max(1, Math.round((total + extraMin) / 5)));
  const done = Math.min(strokes, Math.max(0, Math.round((1 - left / ((total + extraMin) * 60_000)) * strokes)));
  const extraMinor = added.reduce((n, id) => n + (all.find((s) => s.id === id)?.priceMinor ?? 0), 0);

  return (
    <Screen header={<TopBar onBack={onBack} title={`${a.customer.name}, ${services(a)}`} right={<SmallLink testID="inchair-card" label="Card" onPress={() => setCard(true)} />} />}
      footer={<Button testID="inchair-finish" label="Finish and charge" right={added.length ? undefined : money(a.totalMinor, a.currency)} onPress={() => router.push(`/s/${slug}/checkout/${a.id}${added.length ? `?add=${added.join(",")}` : ""}` as never)} />}>
      <View style={{ flexGrow: 1, justifyContent: "center", gap: 14 }}>
        <Num size={132} tone={over ? "alert" : "ink"} testID="inchair-time" accessibilityLabel={over ? `${plural(Math.ceil(-left / 60_000), "minute")} over` : `${plural(Math.ceil(left / 60_000), "minute")} left`}>{countdown(left)}</Num>
        <Body tone="muted" size={17}>{over ? "Over time" : "Left"}. Booked for {plural(total + extraMin, "minute")}, until {clock(new Date(end).toISOString(), zone)}.</Body>
        <View aria-hidden style={{ flexDirection: "row", alignItems: "flex-end", gap: 10, height: 50 }}>
          {Array.from({ length: strokes }, (_, i) => <View key={i} style={{ flex: 1, maxWidth: 14, height: i < done ? 50 : 14, backgroundColor: i < done ? (over ? t.alert : t.ink) : t.muted }} />)}
        </View>
      </View>
      {!!known?.skinNote && <SheetRow first left="!" leftTone="alert" title="Skin" sub={<Body weight="medium">{known.skinNote}</Body>} />}
      {next && <Note tone={late ? "alert" : undefined}>{late ? `${firstName(next.customer.name)} at ${clock(next.start, zone)} starts ${plural(late, "minute")} late.` : `${firstName(next.customer.name)} is next at ${clock(next.start, zone)}. You are on time.`}</Note>}
      {extras.length > 0 && (
        <Section title="Add to the visit" action={added.length > 0 ? <Body size={15} tone="muted">{countWord(added.length)} added</Body> : undefined}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {extras.map((s) => {
              const on = added.includes(s.id);
              return (
                <Pressable key={s.id} testID={`inchair-add-${s.name.toLowerCase().replace(/\W+/g, "-")}`} accessibilityRole="checkbox" aria-checked={on} accessibilityLabel={`${s.name}, ${s.durationMin} minutes`} onPress={() => setAdded((p) => (on ? p.filter((x) => x !== s.id) : [...p, s.id]))}
                  style={{ flexGrow: 1, flexBasis: 150, minHeight: 56, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderRadius: Math.min(t.radius, 24), backgroundColor: on ? t.accent : t.raised }}>
                  <Body weight="semi" tone={on ? "onAccent" : "ink"} style={{ flexShrink: 1 }}>{s.name}</Body>
                  {on ? <Icon name="check" size={18} color={t.onAccent} weight={2.4} /> : <Num>{`+${money(s.priceMinor, a.currency)}`}</Num>}
                </Pressable>
              );
            })}
          </View>
          {extraMinor > 0 && <Body size={14} tone="muted">The exact price shows at checkout.</Body>}
        </Section>
      )}
      <Sheet open={card} onClose={() => setCard(false)} label="Customer card">
        <CustomerCardView slug={slug} a={a} zone={zone} />
        <Button kind="line" label="Close" onPress={() => setCard(false)} />
      </Sheet>
    </Screen>
  );
}
