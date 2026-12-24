import { ONLINE_PAYMENTS_ENABLED, type Policy, settle } from "@strop/domain";
import { useState } from "react";
import { View } from "react-native";
import type { Policies } from "../../../../src/api/client";
import { useSaveRules } from "../../../../src/api/console";
import { usePolicies } from "../../../../src/api/hooks";
import { Page, useConsole } from "../../../../src/console/frame";
import { Form, fromMinor, Input, plural, toInt, toMinor } from "../../../../src/console/parts";
import { money } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { Body, Button, ErrorNote, Load, Note, Section, Segmented } from "../../../../src/ui/kit";

type Draft = Partial<Record<keyof Policy, unknown>>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export default function RulesPage() {
  const { slug } = useConsole();
  const q = usePolicies(slug);
  const [who, setWho] = useState("salon");
  return (
    <Load q={q} rows={8}>{(p) => {
      const person = p.staff.find((s) => s.id === who);
      const pick = (
        <View accessibilityRole="radiogroup" accessibilityLabel="Whose rules" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {[{ id: "salon", name: "The whole salon" }, ...p.staff].map((s) => <Button key={s.id} small kind={who === s.id ? "line" : "quiet"} testID={`rules-who-${s.id === "salon" ? "salon" : s.name.toLowerCase()}`} label={s.name} onPress={() => setWho(s.id)} />)}
        </View>
      );
      return person ? <PersonRules key={person.id} p={p} person={person} pick={pick} /> : <SalonRules p={p} pick={pick} />;
    }}</Load>
  );
}

/** Label on one side, choices on the other. */
function Rule({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  const t = useTheme();
  const { width } = useConsole();
  const wide = width >= 1000;
  return (
    <View style={{ flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "stretch", gap: wide ? 40 : 10, paddingVertical: 14, borderBottomWidth: 1, borderColor: t.line }}>
      <View style={{ flex: wide ? 1 : undefined }}><Body weight="semi">{title}</Body>{sub && <Body size={15} tone="muted">{sub}</Body>}</View>
      <View style={{ width: wide ? "48%" : "100%", gap: 10 }}>{children}</View>
    </View>
  );
}
function Pick({ title, sub, items, value, onChange }: { title: string; sub?: string; items: [unknown, string][]; value: unknown; onChange: (v: unknown) => void }) {
  return <Rule title={title} sub={sub}><Segmented label={title} items={items.map(([, label], i) => ({ key: String(i), label }))} value={String(items.findIndex(([v]) => same(v, value)))} onChange={(i) => onChange(items[Number(i)]![0])} /></Rule>;
}
/** Kinds that carry a figure: the field sits under the choices. An unreadable figure is held here and blocks Save. */
function Amount({ title, sub, kinds, value, onChange, onBad, testID, max }: { title: string; sub?: string; kinds: { kind: string; label: string }[]; value: { kind: string; bps?: number; amountMinor?: number }; onChange: (v: unknown) => void; onBad: (bad: boolean) => void; testID: string; max: number }) {
  const { currency } = useConsole();
  const show = (v: typeof value) => (v.kind === "percent" ? String((v.bps ?? 0) / 100) : v.kind === "fixed" ? fromMinor(v.amountMinor ?? 0, currency) : "");
  const [text, setText] = useState(show(value));
  const [bad, setBad] = useState<string | null>(null);
  const type = (v: string) => {
    setText(v);
    const n = value.kind === "percent" ? (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= max ? Math.round(Number(v) * 100) : null) : toMinor(v, currency);
    const problem = n !== null ? null : value.kind === "percent" ? `From 0 to ${max}` : "Write an amount";
    setBad(problem); onBad(!!problem);
    if (n !== null) onChange(value.kind === "percent" ? { kind: "percent", bps: n } : { kind: "fixed", amountMinor: n });
  };
  const pick = (kind: string) => {
    const next = kind === "percent" ? { kind, bps: 2000 } : kind === "fixed" ? { kind, amountMinor: toMinor("10", currency)! } : { kind };
    setText(show(next)); setBad(null); onBad(false); onChange(next);
  };
  return (
    <Rule title={title} sub={sub}>
      <Segmented label={title} items={kinds.map((k) => ({ key: k.kind, label: k.label }))} value={value.kind} onChange={pick} />
      {(value.kind === "percent" || value.kind === "fixed") && <View style={{ maxWidth: 200 }}><Input testID={testID} label={value.kind === "percent" ? "Percent" : `Amount, ${currency}`} inputMode="decimal" value={text} onChangeText={type} error={bad} /></View>}
    </Rule>
  );
}
function Count({ title, sub, value, max, unit, onChange, onBad, testID }: { title: string; sub?: string; value: number; max: number; unit: string; onChange: (v: number) => void; onBad: (bad: boolean) => void; testID: string }) {
  const [text, setText] = useState(String(value));
  const n = toInt(text);
  const bad = n === null || n > max;
  return <Rule title={title} sub={sub}><View style={{ maxWidth: 200 }}><Input testID={testID} label={unit} inputMode="numeric" value={text} error={bad ? `From 0 to ${max}` : null} onChangeText={(v) => { setText(v); const x = toInt(v); const wrong = x === null || x > max; onBad(wrong); if (!wrong) onChange(x!); }} /></View></Rule>;
}

function useDraft(base: Draft) {
  const [draft, setDraft] = useState<Draft>({});
  const [bad, setBadMap] = useState<Record<string, boolean>>({});
  const changes = Object.entries(draft).filter(([k, v]) => !same(v, base[k as keyof Policy])) as [string, unknown][];
  return {
    draft, changes, bad: Object.values(bad).some(Boolean),
    set: (k: keyof Policy) => (v: unknown) => setDraft((d) => ({ ...d, [k]: v })),
    setBad: (k: string) => (b: boolean) => setBadMap((m) => ({ ...m, [k]: b })),
    clear: () => { setDraft({}); setBadMap({}); },
  };
}

const COLLECT: [unknown, string][] = [["salon", "Salon"], ["barber", "Barber"], ["customer_choice", "Either"]];
const BASE: [unknown, string][] = [["service", "Services only"], ["service_and_callout", "Services and fee"]];
const TIPS: [unknown, string][] = [["barber", "All to the barber"], ["split", "Split like the share"]];
const SHARE = [{ kind: "none", label: "None" }, { kind: "commission", label: "Like the salon" }, { kind: "percent", label: "Percent" }, { kind: "fixed", label: "A set amount" }];
const FEES = [{ kind: "none", label: "Nothing" }, { kind: "fixed", label: "A set amount" }, { kind: "percent", label: "Percent" }];

function SaveBar({ s, onSave, count, bad }: { s: ReturnType<typeof useSaveRules>; onSave: () => void; count: number; bad: boolean }) {
  return <>{s.isSuccess && !count && <Body tone="muted" accessibilityLiveRegion="polite">Saved.</Body>}<Button small testID="rules-save" label={count ? `Save ${plural(count, "change")}` : "Save"} busy={s.isPending} disabled={!count || bad} onPress={onSave} /></>;
}

function SalonRules({ p, pick }: { p: Policies; pick: React.ReactNode }) {
  const { slug, currency, salon } = useConsole();
  const save = useSaveRules(slug);
  const d = useDraft(p.effective);
  const v = { ...p.effective, ...d.draft } as Policy;
  const off = !d.changes.length || d.bad || save.isPending;
  const go = () => save.mutate({ staffId: null, changes: d.changes }, { onSuccess: d.clear });
  return (
    <Page title="House rules" intro="Changes count for new bookings. Visits already booked keep the rules they were booked with." actions={<SaveBar s={save} onSave={go} count={d.changes.length} bad={d.bad} />}>
      {pick}
      <ErrorNote error={save.error} />
      <Form onSubmit={go} disabled={off} gap={36}>
        <Section title="Home visits" gap={0}>
          <Amount testID="rule-share" title="Salon share" sub={`What ${salon.name} takes from a home visit`} kinds={SHARE} max={100} value={v["home.salonShare"]} onChange={d.set("home.salonShare")} onBad={d.setBad("share")} />
          <Pick title="Share applies to" sub="The part of the bill it counts" items={BASE} value={v["home.shareBase"]} onChange={d.set("home.shareBase")} />
          <Pick title="Tips at home" items={TIPS} value={v["home.tips"]} onChange={d.set("home.tips")} />
          <Pick title="Who collects" sub="Where the customer's money lands first" items={COLLECT} value={v["collect.home"]} onChange={d.set("collect.home")} />
          <Pick title="Barbers set their own" sub="Share, tips and who collects, for home visits" items={[["locked", "No"], ["allowed", "Yes"]]} value={v["home.barberOverride"]} onChange={d.set("home.barberOverride")} />
          <Pick title="Checked phone number" sub="Before anyone books a home visit" items={[[true, "Needed"], [false, "Not needed"]]} value={v["safety.verifiedPhoneHome"]} onChange={d.set("safety.verifiedPhoneHome")} />
          <Pick title="New customers at home" items={[["allowed", "Welcome"], ["blocked", "After one salon visit"]]} value={v["safety.newCustomersHome"]} onChange={d.set("safety.newCustomersHome")} />
          <Pick title="On the way" sub="The customer sees when the barber arrives" items={[[true, "Shown"], [false, "Not shown"]]} value={v["safety.liveArrival"]} onChange={d.set("safety.liveArrival")} />
        </Section>
        <Example p={p} v={v} />
        <Section title="Moving and cancelling" gap={0}>
          <Count testID="rule-cutoff-salon" title="Free until, in the salon" sub="Before the start time" unit="Hours before" value={v["safety.salonCancelCutoffHours"]} max={168} onChange={d.set("safety.salonCancelCutoffHours")} onBad={d.setBad("cs")} />
          <Count testID="rule-cutoff-home" title="Free until, at home" sub="Before the start time" unit="Hours before" value={v["safety.homeCancelCutoffHours"]} max={168} onChange={d.set("safety.homeCancelCutoffHours")} onBad={d.setBad("ch")} />
          <Amount testID="rule-late-fee" title="After that" sub="Noted on the visit. You collect it yourself" kinds={FEES} max={100} value={v["safety.lateCancelFee"]} onChange={d.set("safety.lateCancelFee")} onBad={d.setBad("lf")} />
          <Amount testID="rule-no-show-fee" title="When he does not show" sub="Noted on the visit. You collect it yourself" kinds={FEES} max={100} value={v["safety.noShowFee"]} onChange={d.set("safety.noShowFee")} onBad={d.setBad("nf")} />
          <Count testID="rule-no-shows" title="No-shows" sub="Online booking pauses after this many" unit="No-shows" value={v["safety.noShowLimit"]} max={50} onChange={d.set("safety.noShowLimit")} onBad={d.setBad("nl")} />
        </Section>
      </Form>
      {!ONLINE_PAYMENTS_ENABLED && <Body size={15} tone="muted">Customers pay after the visit. Paying ahead needs online payments, which are not switched on yet.</Body>}
      <Body size={15} tone="muted">A barber sees the address only after he accepts. That is the same in every salon. Prices here are in {currency}.</Body>
    </Page>
  );
}

function PersonRules({ p, person, pick }: { p: Policies; person: Policies["staff"][number]; pick: React.ReactNode }) {
  const { slug } = useConsole();
  const save = useSaveRules(slug);
  const own = person.overrides;
  const d = useDraft({ "home.salonShare": own["home.salonShare"] ?? null, "home.shareBase": own["home.shareBase"] ?? null, "home.tips": own["home.tips"] ?? null, "collect.home": own["collect.home"] ?? null });
  const get = (k: keyof Policy) => (k in d.draft ? d.draft[k] : (own[k] ?? null));
  const locked = p.effective["home.barberOverride"] !== "allowed";
  const share = get("home.salonShare") as Policy["home.salonShare"] | null;
  const v = { ...p.effective } as Record<string, unknown>;
  for (const k of ["home.salonShare", "home.shareBase", "home.tips", "collect.home"] as const) if (get(k) !== null) v[k] = get(k);
  const off = !d.changes.length || d.bad || save.isPending;
  const go = () => save.mutate({ staffId: person.id, changes: d.changes }, { onSuccess: d.clear });
  const house = (items: [unknown, string][]): [unknown, string][] => [[null, "House rule"], ...items];
  return (
    <Page title={`Rules for ${person.name}`} intro={`What is set here goes before the house rule, on ${person.name}'s home visits only.`} actions={<SaveBar s={save} onSave={go} count={d.changes.length} bad={d.bad} />}>
      {pick}
      {locked && <Note>Own rules are switched off for barbers, so nothing here counts yet. Switch on "Barbers set their own" under the whole salon.</Note>}
      <ErrorNote error={save.error} />
      <Form onSubmit={go} disabled={off} gap={0}>
        <Amount testID="own-share" title="Salon share" kinds={[{ kind: "house", label: "House rule" }, ...SHARE]} max={100} value={share ?? { kind: "house" }} onChange={(x) => d.set("home.salonShare")((x as { kind: string }).kind === "house" ? null : x)} onBad={d.setBad("share")} />
        <Pick title="Share applies to" items={house(BASE)} value={get("home.shareBase")} onChange={d.set("home.shareBase")} />
        <Pick title="Tips at home" items={house(TIPS)} value={get("home.tips")} onChange={d.set("home.tips")} />
        <Pick title="Who collects" items={house(COLLECT)} value={get("collect.home")} onChange={d.set("collect.home")} />
      </Form>
      {!locked && <Example p={{ ...p, staff: [person] }} v={v as Policy} />}
    </Page>
  );
}

/** The rule worked through on one bill, before it is saved. */
function Example({ p, v }: { p: Policies; v: Policy }) {
  const { currency } = useConsole();
  const who = p.staff[0];
  if (!who) return null;
  const bill = toMinor("60", currency)!, tip = toMinor("10", currency)!;
  const by = v["collect.home"];
  const s = settle({ place: "home", servicesMinor: bill, calloutFeeMinor: 0, tipMinor: tip, commissionBps: who.commissionBps, collectedBy: by === "salon" ? "salon" : "barber", policy: v });
  return (
    <Note>
      A {money(bill, currency)} home visit with {who.name} and a {money(tip, currency)} tip: {who.name} gets {money(s.barberMinor, currency)}, the salon {money(s.salonMinor, currency)}.
      {by === "customer_choice" ? " The customer picks who to pay." : ` The ${by} takes the money${s.owed ? ` and owes ${s.owed.direction === "barber_owes_salon" ? "the salon" : who.name} ${money(s.owed.amountMinor, currency)}` : ""}.`}
    </Note>
  );
}
