import { useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { View } from "react-native";
import { useIncome, useLedger, useSalon } from "../../../../src/api/hooks";
import { money, todayIn } from "../../../../src/state/time";
import { SPACE } from "../../../../src/theme/tokens";
import { Bars } from "../../../../src/ui/Bars";
import { AdminNav } from "../../../../src/ui/AdminNav";
import { Body, Choice, Display, ErrorNote, Hairline, Mono, Note, Screen, Section, Skeleton } from "../../../../src/ui/kit";

type Period = "week" | "month";

export default function Reports() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const [period, setPeriod] = useState<Period>("week");
  const today = DateTime.fromISO(todayIn(zone), { zone });
  const from = (period === "week" ? today.minus({ days: 6 }) : today.minus({ days: 29 })).toISODate()!;
  const to = today.toISODate()!;
  const income = useIncome(slug, from, to);
  const ledger = useLedger(slug);
  const c = salon.currency;
  const r = income.data;

  return (
    <Screen maxWidth={1100}>
      <AdminNav slug={slug} current="reports" name={salon.name} />
      <View style={{ flexDirection: "row", gap: SPACE(1) }}>
        {(["week", "month"] as const).map((p) => (
          <View key={p} style={{ width: 160 }}>
            <Choice selected={period === p} onPress={() => setPeriod(p)} label={p === "week" ? "Last 7 days" : "Last 30 days"}>
              <Body weight="medium">{p === "week" ? "Last 7 days" : "Last 30 days"}</Body>
            </Choice>
          </View>
        ))}
      </View>
      {income.isPending && <Skeleton rows={4} />}
      <ErrorNote error={income.error} />
      {r && (
        <>
          <View style={{ gap: SPACE(0.5) }}>
            <Body tone="muted">Income, {DateTime.fromISO(from).toFormat("d LLL")} to {DateTime.fromISO(to).toFormat("d LLL")}</Body>
            <Mono size={64} testID="income-total">{money(r.totals.incomeMinor, c)}</Mono>
            <Body tone="muted">
              {r.totals.visits} paid visits · tips {money(r.totals.tipsMinor, c)} · no-show rate {(r.noShowRate * 100).toFixed(1)}%
            </Body>
          </View>
          <View style={{ flexDirection: "row", gap: SPACE(4), flexWrap: "wrap" }}>
            <View style={{ gap: SPACE(0.5) }}>
              <Body size={13} tone="muted">Salon keeps</Body>
              <Mono size={24}>{money(r.totals.salonMinor, c)}</Mono>
            </View>
            <View style={{ gap: SPACE(0.5) }}>
              <Body size={13} tone="muted">Barbers earn</Body>
              <Mono size={24}>{money(r.totals.barberMinor, c)}</Mono>
            </View>
          </View>
          <Hairline />
          <Section title="By barber">
            <Bars id="b140" rows={r.byStaff.map((s) => ({ label: s.name, value: Number(s.incomeMinor) }))} format={(v) => money(v, c)} />
          </Section>
          <Section title="By service">
            <Bars id="b971" rows={r.byService.map((s) => ({ label: s.name, value: Number(s.incomeMinor) }))} format={(v) => money(v, c)} />
          </Section>
          <Section title="By payment method">
            <Bars id="b814" rows={r.byMethod.map((m) => ({ label: m.method[0]!.toUpperCase() + m.method.slice(1), value: Number(m.amountMinor) }))} format={(v) => money(v, c)} />
          </Section>
        </>
      )}
      <Hairline />
      <Section title="Open balances with barbers">
        {ledger.data?.balances.map((b) => (
          <View key={b.staffId} style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Body>{b.name}</Body>
            <Mono>
              {b.balanceMinor === 0 ? "Settled" : b.balanceMinor > 0 ? `Salon owes ${money(b.balanceMinor, c)}` : `Owes salon ${money(-b.balanceMinor, c)}`}
            </Mono>
          </View>
        ))}
        <Note>Balances come from home visits where the barber took the money, and from salon visits not yet paid out.</Note>
      </Section>
    </Screen>
  );
}
