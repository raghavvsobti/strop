import type { SalonSetup } from "@strop/domain";
import { DateTime } from "luxon";
import { useState } from "react";
import { View } from "react-native";
import { useSetup, useWrite } from "../../../../src/api/console";
import { Page, useConsole } from "../../../../src/console/frame";
import { Check, cleanPhone, Confirm, Form, fromMinor, HHMM, Input, LONG_DAYS, padTime, Row, sayTime, toMinor } from "../../../../src/console/parts";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { Body, Button, ErrorNote, Load, Section, SheetRow } from "../../../../src/ui/kit";

export default function SettingsPage() {
  const { slug } = useConsole();
  const q = useSetup(slug);
  return <Page title="Settings" gap={40}><Load q={q} rows={8}>{(s) => <><Basics s={s} /><Hours s={s} /><Closures s={s} /></>}</Load></Page>;
}

const Saved = ({ on }: { on: boolean }) => (on ? <Body tone="muted" accessibilityLiveRegion="polite">Saved.</Body> : null);

function Basics({ s }: { s: SalonSetup }) {
  const { slug, owner, currency } = useConsole();
  const save = useWrite<SalonSetup>(slug, ["setup", "salon", "day"]);
  const start = { name: s.name, address: s.address, phone: s.phone, float: fromMinor(s.cashFloatMinor, currency), taxLabel: s.tax.label, taxRate: s.tax.bps ? String(s.tax.bps / 100) : "", taxNumber: s.tax.number };
  const [f, setF] = useState(start);
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); save.reset(); };
  const float = toMinor(f.float, currency);
  const rate = !f.taxRate.trim() ? 0 : /^\d+(\.\d{1,2})?$/.test(f.taxRate.trim()) && Number(f.taxRate) <= 100 ? Math.round(Number(f.taxRate) * 100) : null;
  const moved = JSON.stringify(f) !== JSON.stringify(start);
  const off = !f.name.trim() || float === null || rate === null || !moved || save.isPending;
  const go = () => save.mutate({ path: "setup", method: "PATCH", body: { name: f.name.trim(), address: f.address.trim(), phone: cleanPhone(f.phone), cashFloatMinor: float, tax: { label: f.taxLabel.trim(), bps: rate, number: f.taxNumber.trim() } } });
  const lock = { editable: owner };
  return (
    <Form onSubmit={go} disabled={off} gap={24}>
      <Section title="The salon" gap={16}>
        {!owner && <Body tone="muted">Only the owner can change these.</Body>}
        <Row basis={280} gap={28}>
          <Input {...lock} testID="settings-name" label="Name" value={f.name} onChangeText={set("name")} maxLength={80} error={f.name.trim() ? null : "The salon needs a name"} />
          <Input {...lock} testID="settings-address" label="Address" value={f.address} onChangeText={set("address")} maxLength={200} />
          <Input {...lock} testID="settings-phone" label="Phone" inputMode="tel" value={f.phone} onChangeText={set("phone")} />
        </Row>
        <Body size={15} tone="muted">Your page is /s/{s.slug}. Times are in {s.timezone.replace("_", " ")}, money in {s.currency}.</Body>
      </Section>
      <Section title="The till" gap={16}>
        <Row basis={200} gap={28}>
          <Input {...lock} testID="settings-float" label={`Cash in the drawer each morning, ${currency}`} inputMode="decimal" value={f.float} onChangeText={set("float")} error={float === null ? "Write an amount" : null} />
          <Input {...lock} testID="settings-tax-label" label="Tax name" placeholder="VAT" value={f.taxLabel} onChangeText={set("taxLabel")} maxLength={20} />
          <Input {...lock} testID="settings-tax-rate" label="Tax in your prices, percent" inputMode="decimal" value={f.taxRate} onChangeText={set("taxRate")} error={rate === null ? "From 0 to 100" : null} />
          <Input {...lock} testID="settings-tax-number" label="Tax number" value={f.taxNumber} onChangeText={set("taxNumber")} maxLength={40} />
        </Row>
        <Body size={15} tone="muted">Tax shows on receipts. Your prices do not change.</Body>
      </Section>
      <ErrorNote error={save.error} />
      {owner && <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}><Button small testID="settings-save" label="Save" busy={save.isPending} disabled={off && !save.isPending} onPress={go} /><Saved on={save.isSuccess && !moved} /></View>}
    </Form>
  );
}

type Span = { opens: string; closes: string };
function Hours({ s }: { s: SalonSetup }) {
  const t = useTheme();
  const { slug, wide } = useConsole();
  const save = useWrite(slug, ["setup", "salon", "calendar", "availability", "heat"]);
  const start = LONG_DAYS.map((_, i) => s.hours.filter((h) => h.weekday === i + 1).map(({ opens, closes }) => ({ opens, closes })).sort((a, b) => a.opens.localeCompare(b.opens)));
  const [week, setWeek] = useState<Span[][]>(start);
  const put = (d: number, spans: Span[]) => { setWeek(week.map((x, i) => (i === d ? spans : x))); save.reset(); };
  const valid = (v: string) => HHMM.test(padTime(v)) || v.trim() === "24:00";
  const problem = (spans: Span[]) => {
    for (const [i, x] of spans.entries()) {
      if (!valid(x.opens) || !valid(x.closes)) return "Write times like 09:00 and 18:30";
      if (padTime(x.closes) <= padTime(x.opens)) return "Closing must come after opening";
      if (i > 0 && padTime(x.opens) < padTime(spans[i - 1]!.closes)) return "These hours overlap";
    }
    return null;
  };
  const moved = JSON.stringify(week) !== JSON.stringify(start);
  const off = !moved || week.some((d) => problem(d)) || save.isPending;
  const go = () => save.mutate({ path: "setup/hours", method: "PUT", body: { hours: week.flatMap((d, i) => d.map((x) => ({ weekday: i + 1, opens: padTime(x.opens), closes: padTime(x.closes) }))) } });
  return (
    <Section title="Opening hours" gap={4}>
      <Form onSubmit={go} disabled={off} gap={0}>
        {week.map((spans, d) => (
          <View key={d} style={{ flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "stretch", gap: wide ? 28 : 4, paddingVertical: 8, borderBottomWidth: 1, borderColor: t.line }}>
            <View style={{ width: wide ? 170 : undefined }}><Check testID={`hours-${d + 1}`} label={LONG_DAYS[d]!} on={spans.length > 0} onChange={(on) => put(d, on ? [{ opens: "10:00", closes: "19:00" }] : [])} /></View>
            {spans.length === 0 ? <Body tone="muted">Closed</Body> : (
              <View style={{ flex: wide ? 1 : undefined, gap: 8 }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 20, alignItems: "center" }}>
                  {spans.map((x, i) => (
                    <View key={i} style={{ flexDirection: "row", gap: 14, alignItems: "flex-end" }}>
                      <View style={{ width: 84 }}><Input testID={`hours-${d + 1}-${i}-from`} accessibilityLabel={`${LONG_DAYS[d]} opens`} aria-labelledby={undefined} label="Opens" value={x.opens} onChangeText={(opens) => put(d, spans.map((y, j) => (j === i ? { ...y, opens } : y)))} /></View>
                      <View style={{ width: 84 }}><Input testID={`hours-${d + 1}-${i}-to`} accessibilityLabel={`${LONG_DAYS[d]} closes`} aria-labelledby={undefined} label="Closes" value={x.closes} onChangeText={(closes) => put(d, spans.map((y, j) => (j === i ? { ...y, closes } : y)))} /></View>
                    </View>
                  ))}
                  {spans.length === 1 ? <Button small kind="quiet" label="Add a midday break" onPress={() => put(d, [{ opens: spans[0]!.opens, closes: "13:00" }, { opens: "14:00", closes: spans[0]!.closes }])} />
                    : <Button small kind="quiet" label="No break" onPress={() => put(d, [{ opens: spans[0]!.opens, closes: spans[spans.length - 1]!.closes }])} />}
                </View>
                {problem(spans) ? <Body size={14} tone="alert" accessibilityRole="alert">{problem(spans)}</Body> : <Body size={14} tone="muted">{spans.map((x) => `${sayTime(x.opens)} to ${sayTime(x.closes)}`).join(", ")}</Body>}
              </View>
            )}
          </View>
        ))}
      </Form>
      <View style={{ gap: 12, paddingTop: 16 }}>
        <ErrorNote error={save.error} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}><Button small testID="hours-save" label="Save the hours" busy={save.isPending} disabled={off && !save.isPending} onPress={go} /><Saved on={save.isSuccess && !moved} /></View>
      </View>
    </Section>
  );
}

function Closures({ s }: { s: SalonSetup }) {
  const { slug } = useConsole();
  const save = useWrite(slug, ["setup", "calendar", "availability"]);
  const drop = useWrite(slug, ["setup", "calendar", "availability"]);
  const [f, setF] = useState({ from: "", to: "", reason: "" });
  const good = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && DateTime.fromISO(v).isValid;
  const to = f.to || f.from;
  const bad = f.from && (!good(f.from) || !good(to)) ? "Write dates like 2026-12-25" : f.from && to < f.from ? "The last day must come after the first" : null;
  const off = !f.from || !!bad || save.isPending;
  const go = () => save.mutate({ path: "closures", method: "POST", body: { from: f.from, to, reason: f.reason.trim() } }, { onSuccess: () => setF({ from: "", to: "", reason: "" }) });
  const say = (v: string) => DateTime.fromISO(v.slice(0, 10)).toFormat("ccc d LLL yyyy");
  return (
    <Section title="Days closed" gap={16}>
      {s.closures.length === 0 ? <Body tone="muted">No holidays set.</Body> : <View>{s.closures.map((c, i) => <SheetRow key={c.id} first={i === 0} lead={0} title={c.from === c.to ? say(c.from) : `${say(c.from)} to ${say(c.to)}`} sub={<View style={{ gap: 6 }}>{!!c.reason && <Body size={14} tone="muted">{c.reason}</Body>}<Confirm label="Remove" ask="Open these days again?" busy={drop.isPending} onYes={() => { if (!drop.isPending) drop.mutate({ path: `closures/${c.id}`, method: "DELETE" }); }} /></View>} />)}</View>}
      <ErrorNote error={drop.error} />
      <Form onSubmit={go} disabled={off}>
        <Row basis={180}>
          <Input testID="closure-from" label="First day" placeholder="2026-12-25" value={f.from} onChangeText={(from) => setF({ ...f, from })} error={bad} />
          <Input testID="closure-to" label="Last day" placeholder={f.from || "The same day"} value={f.to} onChangeText={(v) => setF({ ...f, to: v })} />
          <Input testID="closure-reason" label="Why" placeholder="Holiday" value={f.reason} onChangeText={(reason) => setF({ ...f, reason })} maxLength={100} />
        </Row>
      </Form>
      <ErrorNote error={save.error} />
      <View style={{ alignSelf: "flex-start" }}><Button small kind="line" testID="closure-add" label="Close these days" busy={save.isPending} disabled={off && !save.isPending} onPress={go} /></View>
      <Body size={15} tone="muted">Visits already booked on those days stay. Move or cancel them from the day sheet.</Body>
    </Section>
  );
}
