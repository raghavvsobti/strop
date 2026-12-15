import { useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { Scorecard, Team, TeamMember } from "../../../../src/api/client";
import { useEvaluation, useManage, useSalon, useTeam } from "../../../../src/api/hooks";
import { money, todayIn } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { RADIUS, SPACE } from "../../../../src/theme/tokens";
import { AdminNav } from "../../../../src/ui/AdminNav";
import { Body, Button, Display, ErrorNote, Field, Mono, Note, Screen, Section, Skeleton } from "../../../../src/ui/kit";
import { LineAvatar, TickMeter } from "../../../../src/ui/marks";

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pct = (v: number | null) => (v === null ? "No data" : `${Math.round(v * 100)}%`);

function shiftText(m: TeamMember) {
  if (!m.shifts.length) return "No shifts set";
  const days = [...new Set(m.shifts.map((s) => s.weekday))].sort().map((d) => DAY[d - 1]).join(" ");
  return `${days} · ${m.shifts[0]!.from} to ${m.shifts[0]!.to}`;
}

function Card({ c, median, currency }: { c: Scorecard; median: { ratingCut: number | null; ratingBeard: number | null; ratingService: number | null; returningRate: number | null; utilization: number | null }; currency: string }) {
  const t = useTheme();
  const ratings = [["Cut", c.ratingCut, median.ratingCut], ["Beard", c.ratingBeard, median.ratingBeard], ["Service", c.ratingService, median.ratingService]] as const;
  return (
    <View testID={`card-${c.name}`} style={{ flexGrow: 1, flexBasis: 300, minWidth: 0, maxWidth: 592, borderWidth: 1, borderColor: t.line, borderRadius: RADIUS.card, padding: SPACE(2.5), gap: SPACE(1.5), backgroundColor: t.surface }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE(1.5) }}>
        <LineAvatar id={c.staffId} name={c.name} size={44} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Body size={18} weight="semi">{c.name}</Body>
          <Body size={13} tone="muted">{c.visits} visits · {c.reviews} reviews</Body>
        </View>
        <Mono size={20} numberOfLines={1}>{money(c.incomeMinor, currency)}</Mono>
      </View>
      {ratings.map(([label, v, m]) => (
        <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: SPACE(1.5) }}>
          <Body style={{ width: 60 }}>{label}</Body>
          {v === null ? (
            <Body size={13} tone="muted">No ratings yet</Body>
          ) : (
            <>
              <TickMeter value={v} />
              <Mono>{v.toFixed(1)}</Mono>
              {m !== null && <Body size={13} tone="muted" numberOfLines={1}>salon {m.toFixed(1)}</Body>}
            </>
          )}
        </View>
      ))}
      <View style={{ flexDirection: "row", gap: SPACE(3), flexWrap: "wrap" }}>
        {(
          [
            ["Returning customers", pct(c.returningRate), median.returningRate],
            ["Chair booked", pct(c.utilization), median.utilization],
          ] as const
        ).map(([label, v, m]) => (
          <View key={label}>
            <Body size={13} tone="muted">{label}</Body>
            <Mono size={20}>{v}</Mono>
            {m !== null && <Body size={13} tone="muted">salon {pct(m)}</Body>}
          </View>
        ))}
        <View>
          <Body size={13} tone="muted">No-shows</Body>
          <Mono size={20}>{c.noShows}</Mono>
        </View>
      </View>
    </View>
  );
}

function AddBarber({ slug, onDone }: { slug: string; onDone: () => void }) {
  const t = useTheme();
  const save = useManage<Team>(slug);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+");
  const [commission, setCommission] = useState("60");
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [from, setFrom] = useState("10:00");
  const [to, setTo] = useState("18:00");
  return (
    <View style={{ gap: SPACE(2), borderWidth: 1, borderColor: t.accent, borderRadius: RADIUS.card, padding: SPACE(2.5), maxWidth: 520 }}>
      <Body size={18} weight="semi">Add a barber</Body>
      <Field label="Name" value={name} onChangeText={setName} testID="barber-name" />
      <Field label="Mobile number, with country code" value={phone} onChangeText={setPhone} keyboardType="phone-pad" testID="barber-phone" />
      <Field label="His share of each visit, in percent" value={commission} onChangeText={(v) => setCommission(v.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" testID="barber-commission" />
      <View style={{ gap: SPACE(0.75) }}>
        <Body size={13} tone="muted" weight="medium">Working days</Body>
        <View style={{ flexDirection: "row", gap: SPACE(0.75), flexWrap: "wrap" }}>
          {DAY.map((d, i) => {
            const on = days.includes(i + 1);
            return (
              <Pressable
                key={d}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={d}
                onPress={() => setDays(on ? days.filter((x) => x !== i + 1) : [...days, i + 1])}
                style={{ width: 52, height: 44, borderRadius: RADIUS.control, borderWidth: on ? 1.5 : 1, borderColor: on ? t.accent : t.line, backgroundColor: on ? t.raised : t.surface, alignItems: "center", justifyContent: "center" }}
              >
                <Body size={13} weight={on ? "semi" : "regular"}>{d}</Body>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: SPACE(1.5) }}>
        <View style={{ flex: 1 }}><Field label="Starts" value={from} onChangeText={setFrom} placeholder="10:00" testID="barber-from" /></View>
        <View style={{ flex: 1 }}><Field label="Ends" value={to} onChangeText={setTo} placeholder="18:00" testID="barber-to" /></View>
      </View>
      <Note>He signs in with this number and sees his own chair. He offers every service until you change it.</Note>
      <ErrorNote error={save.error} />
      <Button
        label="Add to the team"
        busy={save.isPending}
        disabled={!name.trim() || phone.length < 8 || days.length === 0}
        testID="barber-save"
        onPress={() => save.mutate({ path: "team", method: "POST", body: { name: name.trim(), phone: phone.replace(/[\s()-]/g, ""), commissionPercent: Number(commission) || 0, days, from, to } }, { onSuccess: onDone })}
      />
      <Button kind="quiet" label="Cancel" onPress={onDone} />
    </View>
  );
}

export default function Barbers() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const t = useTheme();
  const salon = useSalon(slug).data!;
  const zone = salon.branch.timezone;
  const today = DateTime.fromISO(todayIn(zone), { zone });
  const [days, setDays] = useState(30);
  const ev = useEvaluation(slug, today.minus({ days: days - 1 }).toISODate()!, today.toISODate()!);
  const team = useTeam(slug);
  const save = useManage<Team>(slug);
  const [adding, setAdding] = useState(false);

  return (
    <Screen maxWidth={1200}>
      <AdminNav slug={slug} current="barbers" name={salon.name} />
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE(2), flexWrap: "wrap" }}>
        <Display size={36}>Barbers</Display>
        {[7, 30, 90].map((d) => (
          <Body key={d} tone={days === d ? "ink" : "accent"} weight={days === d ? "semi" : "regular"} accessibilityRole="button" onPress={() => setDays(d)}>
            Last {d} days
          </Body>
        ))}
      </View>
      <Note>Each measure sits next to the salon's middle value. There is no single rank: a busy chair and a well-rated chair are different strengths.</Note>
      {ev.isPending && <Skeleton rows={2} height={220} />}
      <ErrorNote error={ev.error} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE(2) }}>
        {ev.data?.staff.map((c) => <Card key={c.staffId} c={c} median={ev.data.salonMedian} currency={salon.currency} />)}
      </View>

      <Section title="Team">
        <ErrorNote error={team.error ?? save.error} />
        {team.data?.staff.map((m) => (
          <View key={m.id} testID={`member-${m.name}`} style={{ flexDirection: "row", alignItems: "center", gap: SPACE(2), flexWrap: "wrap", paddingVertical: SPACE(1.5), borderBottomWidth: 1, borderBottomColor: t.line, opacity: m.active ? 1 : 0.55 }}>
            <View style={{ flexGrow: 1, flexBasis: 220 }}>
              <Body weight="semi">{m.name}{m.active ? "" : " · removed"}</Body>
              <Mono size={13} tone="muted">{m.phone}</Mono>
            </View>
            <Body size={13} tone="muted" style={{ flexGrow: 1, flexBasis: 220 }}>
              {shiftText(m)}
              {m.homeVisits ? " · home visits" : ""}
            </Body>
            <Mono>{m.commissionPercent}%</Mono>
            {salon.kind === "salon" && (
              <Body tone="accent" accessibilityRole="button" testID={`toggle-${m.name}`} onPress={() => save.mutate({ path: `team/${m.id}`, method: "PATCH", body: { active: !m.active } })}>
                {m.active ? "Remove" : "Restore"}
              </Body>
            )}
          </View>
        ))}
        {salon.kind === "salon" ? (
          adding ? (
            <AddBarber slug={slug} onDone={() => setAdding(false)} />
          ) : (
            <View style={{ maxWidth: 240 }}>
              <Button label="Add a barber" onPress={() => setAdding(true)} testID="add-barber" />
            </View>
          )
        ) : (
          <Note>This is a master barber account with one chair. Adding barbers turns it into a salon.</Note>
        )}
      </Section>
    </Screen>
  );
}
