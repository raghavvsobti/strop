import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type Policy, settle } from "@strop/domain";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { api, type Policies } from "../../../../src/api/client";
import { salonPath, usePolicies, useSalon } from "../../../../src/api/hooks";
import { money } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { RADIUS, SPACE } from "../../../../src/theme/tokens";
import { AdminNav } from "../../../../src/ui/AdminNav";
import { Body, Display, ErrorNote, Field, Hatch, Loading, Mono, Note, Screen, Section } from "../../../../src/ui/kit";

interface Opt {
  label: string;
  value: unknown;
  disabled?: boolean;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ONLINE = "Needs online payments, coming in phase 2";

function Options({ title, help, options, current, onPick, testID }: { title: string; help?: string; options: Opt[]; current: unknown; onPick: (v: unknown) => void; testID: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: SPACE(1) }} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Body weight="semi">{title}</Body>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE(1) }}>
        {options.map((o) => {
          const on = same(o.value, current) || (typeof o.value === "object" && o.value !== null && typeof current === "object" && current !== null && (o.value as { kind?: string }).kind === (current as { kind?: string }).kind);
          return (
            <Pressable
              key={o.label}
              testID={`${testID}-${o.label.toLowerCase().replace(/[^a-z]+/g, "-")}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, disabled: !!o.disabled }}
              accessibilityLabel={o.disabled ? `${o.label}. ${ONLINE}` : o.label}
              disabled={o.disabled}
              onPress={() => onPick(o.value)}
              style={{ minHeight: 44, paddingHorizontal: SPACE(1.5), justifyContent: "center", borderRadius: RADIUS.control, borderWidth: on ? 1.5 : 1, borderColor: on ? t.accent : t.line, backgroundColor: on ? t.raised : t.surface, opacity: o.disabled ? 0.5 : 1 }}
            >
              <Body size={14} weight={on ? "semi" : "regular"}>{o.label}</Body>
            </Pressable>
          );
        })}
      </View>
      {help && <Note>{help}</Note>}
    </View>
  );
}

function NumberSetting({ label, value, suffix, onSave, testID }: { label: string; value: number; suffix: string; onSave: (n: number) => void; testID: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: SPACE(1) }}>
      <View style={{ width: 200 }}>
        <Field label={label} value={text} onChangeText={(v) => setText(v.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" onBlur={() => text !== String(value) && onSave(Number(text))} onSubmitEditing={() => onSave(Number(text))} testID={testID} />
      </View>
      <Body tone="muted" style={{ paddingBottom: SPACE(1.5) }}>{suffix}</Body>
    </View>
  );
}

function feeOptions(c: string): Opt[] {
  return [
    { label: "None", value: { kind: "none" } },
    { label: `Fixed ${money(1000, c)}`, value: { kind: "fixed", amountMinor: 1000 } },
    { label: "50% of the booking", value: { kind: "percent", bps: 5000 } },
  ];
}

export default function PoliciesScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const t = useTheme();
  const salon = useSalon(slug).data!;
  const c = salon.currency;
  const q = usePolicies(slug);
  const qc = useQueryClient();
  const { width } = useWindowDimensions();
  const save = useMutation({
    mutationFn: (body: { key: string; value: unknown; staffId?: string | null }) => api<Policies>(`${salonPath(slug)}/policies`, { method: "PUT", body }),
    onSuccess: (data) => qc.setQueryData(["policies", slug], data),
  });
  if (!q.data) return <Screen maxWidth={1200}><AdminNav slug={slug} current="policies" name={salon.name} /><Loading /><ErrorNote error={q.error} /></Screen>;

  const p = q.data.effective;
  const set = (key: keyof Policy) => (value: unknown) => save.mutate({ key, value });
  const example = q.data.staff[0];
  const share = p["home.salonShare"];
  const sharePct = share.kind === "percent" ? share.bps / 100 : 20;
  const shareFixed = share.kind === "fixed" ? share.amountMinor / 100 : 10;
  const split = settle({
    place: "home",
    servicesMinor: 6000,
    calloutFeeMinor: 0,
    tipMinor: 0,
    commissionBps: example?.commissionBps ?? 6000,
    collectedBy: p["collect.home"] === "salon" ? "salon" : "barber",
    policy: p,
  });
  const who = example?.name ?? "the barber";
  const wide = width >= 1000;

  const settings = (
    <View style={{ flex: 1, gap: SPACE(4) }}>
      <Note>Order of rules: a barber's own setting, when the salon allows it, then the salon's policy, then Strop's default. Changes apply to new bookings only.</Note>
      <ErrorNote error={save.error} />

      <Section title="01  Home visit income">
        <Options
          testID="share"
          title="Salon share of home visits"
          current={share}
          onPick={set("home.salonShare")}
          options={[
            { label: "None", value: { kind: "none" } },
            { label: "Same as salon commission", value: { kind: "commission" } },
            { label: `Percentage, ${sharePct}%`, value: { kind: "percent", bps: Math.round(sharePct * 100) } },
            { label: `Fixed, ${money(shareFixed * 100, c)} a visit`, value: { kind: "fixed", amountMinor: Math.round(shareFixed * 100) } },
          ]}
        />
        {share.kind === "percent" && <NumberSetting label="Percentage" value={share.bps / 100} suffix="%" onSave={(n) => set("home.salonShare")({ kind: "percent", bps: Math.round(n * 100) })} testID="share-percent" />}
        {share.kind === "fixed" && <NumberSetting label="Amount per visit" value={share.amountMinor / 100} suffix={c} onSave={(n) => set("home.salonShare")({ kind: "fixed", amountMinor: Math.round(n * 100) })} testID="share-fixed" />}
        <Options testID="base" title="Share applies to" current={p["home.shareBase"]} onPick={set("home.shareBase")} options={[{ label: "Service price only", value: "service" }, { label: "Service and call-out fee", value: "service_and_callout" }]} />
        <Options testID="tips" title="Tips" current={p["home.tips"]} onPick={set("home.tips")} options={[{ label: "Barber keeps all", value: "barber" }, { label: "Split like the share", value: "split" }]} />
        <Options testID="override" title="Barbers set their own share" current={p["home.barberOverride"]} onPick={set("home.barberOverride")} options={[{ label: "Locked", value: "locked" }, { label: "Allowed", value: "allowed" }]} />
        {q.data.staff.map((s) => (
          <View key={s.id} style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Body>{s.name}</Body>
            <Body tone="muted">{Object.keys(s.overrides).length && p["home.barberOverride"] === "allowed" ? "Own setting" : "Uses salon policy"}</Body>
          </View>
        ))}
      </Section>

      <Section title="02  Who collects on home visits">
        <Options testID="collect" title="The customer pays" current={p["collect.home"]} onPick={set("collect.home")} options={[{ label: "The salon", value: "salon" }, { label: "The barber", value: "barber" }, { label: "Customer chooses", value: "customer_choice" }]} help="Whoever takes the money owes the other side its share. Balances show in Income." />
      </Section>

      <Section title="03  When the customer pays">
        {(["pay.salon", "pay.home"] as const).map((k) => (
          <Options
            key={k}
            testID={k.replace(".", "-")}
            title={k === "pay.salon" ? "In the salon" : "Home visits"}
            current={p[k]}
            onPick={set(k)}
            options={[
              { label: "After the visit", value: { kind: "after" } },
              { label: "Deposit", value: { kind: "deposit" }, disabled: true },
              { label: "Full prepayment", value: { kind: "prepay" }, disabled: true },
            ]}
          />
        ))}
        <Note>Deposit and prepayment need online payments, coming in phase 2.</Note>
      </Section>

      <Section title="04  Safety and reliability">
        <Options testID="verified" title="Verified phone for home visits" current={p["safety.verifiedPhoneHome"]} onPick={set("safety.verifiedPhoneHome")} options={[{ label: "Required", value: true }, { label: "Optional", value: false }]} />
        <Options testID="newcust" title="New customers booking home visits" current={p["safety.newCustomersHome"]} onPick={set("safety.newCustomersHome")} options={[{ label: "Allowed", value: "allowed" }, { label: "After one salon visit", value: "blocked" }, { label: "With a deposit", value: "deposit", disabled: true }]} />
        <NumberSetting label="Free cancellation, salon" value={p["safety.salonCancelCutoffHours"]} suffix="hours before" onSave={(n) => set("safety.salonCancelCutoffHours")(Math.round(n))} testID="cutoff-salon" />
        <NumberSetting label="Free cancellation, home" value={p["safety.homeCancelCutoffHours"]} suffix="hours before" onSave={(n) => set("safety.homeCancelCutoffHours")(Math.round(n))} testID="cutoff-home" />
        <Options testID="latefee" title="Late cancellation fee" current={p["safety.lateCancelFee"]} onPick={set("safety.lateCancelFee")} options={feeOptions(c)} />
        <Options testID="noshowfee" title="No-show fee" current={p["safety.noShowFee"]} onPick={set("safety.noShowFee")} options={feeOptions(c)} />
        <NumberSetting label="Pause online booking after" value={p["safety.noShowLimit"]} suffix="no-shows" onSave={(n) => set("safety.noShowLimit")(Math.round(n))} testID="noshow-limit" />
        <Options testID="arrival" title="Barber shares live arrival" current={p["safety.liveArrival"]} onPick={set("safety.liveArrival")} options={[{ label: "On", value: true }, { label: "Off", value: false }]} />
        <View style={{ borderWidth: 1, borderColor: t.line, borderRadius: RADIUS.card, padding: SPACE(2), overflow: "hidden" }}>
          <Hatch width="100%" height={200} id="locked-row" />
          <Body weight="semi">The address reaches the barber only after he accepts.</Body>
          <Body size={13} tone="muted">Set by Strop for every salon. Not a setting.</Body>
        </View>
      </Section>
    </View>
  );

  const preview = (
    <View style={{ width: wide ? 340 : "100%", gap: SPACE(1.5), borderWidth: 1, borderColor: t.line, borderRadius: RADIUS.card, padding: SPACE(2.5), backgroundColor: t.surface, alignSelf: "flex-start" }}>
      <Body size={13} tone="muted">In plain words</Body>
      <Body size={18} weight="semi" testID="policy-preview">
        A {money(6000, c)} home cut with {who} pays {who} {money(split.barberMinor, c)} and the salon {money(split.salonMinor, c)}.
        {p["collect.home"] === "barber" ? ` ${who} collects the money.` : p["collect.home"] === "salon" ? " The salon collects the money." : " The customer picks who to pay."}
      </Body>
      <View style={{ height: 14, flexDirection: "row", borderRadius: 2, overflow: "hidden", borderWidth: 1, borderColor: t.line }}>
        <View style={{ flex: split.barberMinor, backgroundColor: t.accent }} />
        <View style={{ flex: Math.max(split.salonMinor, 0.0001), overflow: "hidden" }}>
          <Hatch width="100%" height={14} id="split" />
        </View>
      </View>
      {split.owed && <Mono size={13} tone="muted">{split.owed.direction === "barber_owes_salon" ? `${who} owes the salon ${money(split.owed.amountMinor, c)}` : `The salon owes ${who} ${money(split.owed.amountMinor, c)}`}</Mono>}
      <Note>
        Cancel free up to {p["safety.salonCancelCutoffHours"]} hours before in the salon, {p["safety.homeCancelCutoffHours"]} for home visits. Online booking pauses after {p["safety.noShowLimit"]} no-shows.
      </Note>
      {save.isPending && <Note>Saving</Note>}
    </View>
  );

  return (
    <Screen maxWidth={1200}>
      <AdminNav slug={slug} current="policies" name={salon.name} />
      <Display size={36}>Policies</Display>
      {wide ? (
        <View style={{ flexDirection: "row", gap: SPACE(4), alignItems: "flex-start" }}>
          {settings}
          {preview}
        </View>
      ) : (
        <>
          {preview}
          {settings}
        </>
      )}
    </Screen>
  );
}
