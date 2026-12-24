import type { PayDeal } from "@strop/domain";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useDeals, useWrite } from "../../../../src/api/console";
import { useLedger } from "../../../../src/api/hooks";
import { Page, useConsole } from "../../../../src/console/frame";
import { Confirm, Form, fromMinor, Input, plural, Row, Table, toMinor } from "../../../../src/console/parts";
import { money } from "../../../../src/state/time";
import { useTheme } from "../../../../src/theme/ThemeProvider";
import { Body, Button, Empty, ErrorNote, Initial, Load, Note, Num, Radio, Section, SheetRow } from "../../../../src/ui/kit";

const KIND = { share: ["Share", "The barber gets a part of each service."], rent: ["Chair rent", "The barber keeps every sale and pays you for the chair."], wage: ["Wage plus", "A fixed wage, plus a share above a target."] } as const;

export default function PayPage() {
  const { slug } = useConsole();
  const q = useDeals(slug);
  return (
    <Page title="How barbers are paid" intro="Each barber can have a different deal. Closeout works out every payout from it. A new deal counts for visits paid from then on.">
      <Load q={q} rows={6}>{(deals) => deals.length === 0 ? <Empty title="No barbers yet" text="Add a barber on the team page, then set his deal here." /> : <Deals deals={deals} />}</Load>
      <Owed />
    </Page>
  );
}

function Deals({ deals }: { deals: PayDeal[] }) {
  const { currency } = useConsole();
  const m = (v: number) => money(v, currency);
  const [id, setId] = useState(deals[0]!.staffId);
  const d = deals.find((x) => x.staffId === id) ?? deals[0]!;
  const label = (x: PayDeal) => x.deal === "share" ? `Share, ${x.commissionPercent}%` : x.deal === "rent" ? `Chair rent, ${m(x.rentWeekMinor)} a week` : `Wage plus, ${m(x.wageDayMinor)} a day`;
  return (
    <>
      <DealForm key={d.staffId} d={d} names={deals} onPick={setId} />
      <Section title="Last week, worked out">
        <Table label="Last week by barber" rows={deals} rowKey={(x) => x.staffId} cols={[
          { key: "name", label: "Barber", flex: 1.4, cell: (x) => <Pressable testID={`pay-row-${x.name.toLowerCase()}`} accessibilityRole="button" accessibilityLabel={`Change the deal of ${x.name}`} onPress={() => setId(x.staffId)} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 }}><Initial name={x.name} size={40} on={x.staffId === id} /><Body weight="semi" style={{ textDecorationLine: "underline" }}>{x.name}</Body></Pressable> },
          { key: "deal", label: "Deal", flex: 1.8, cell: (x) => <Body>{label(x)}</Body> },
          { key: "made", label: "Last week they made", flex: 1.3, end: true, cell: (x) => m(x.lastWeek.salesMinor) },
          { key: "tips", label: "Tips", end: true, cell: (x) => m(x.lastWeek.tipsMinor) },
          { key: "get", label: "They get", end: true, cell: (x) => m(x.lastWeek.getsMinor) },
          { key: "keep", label: "You keep", end: true, cell: (x) => m(x.lastWeek.keepsMinor) },
        ]} />
        <Body size={15} tone="muted">Last week worked out with the deals as they are now.</Body>
      </Section>
    </>
  );
}

function DealForm({ d, names, onPick }: { d: PayDeal; names: PayDeal[]; onPick: (id: string) => void }) {
  const t = useTheme();
  const { slug, currency } = useConsole();
  const m = (v: number) => money(v, currency);
  const save = useWrite(slug, ["deals", "team", "day"]);
  const [deal, setDeal] = useState(d.deal);
  const [f, setF] = useState({ share: String(d.commissionPercent), product: String(d.productPercent), rent: fromMinor(d.rentWeekMinor, currency), day: fromMinor(d.wageDayMinor, currency), target: fromMinor(d.wageTargetMinor, currency), above: String(d.wageAbovePercent) });
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); save.reset(); };
  const pct = (v: string) => { const n = Number(v); return v.trim() && n >= 0 && n <= 100 ? n : null; };
  const share = pct(f.share), product = pct(f.product), rent = toMinor(f.rent, currency), day = toMinor(f.day, currency), target = toMinor(f.target, currency), above = pct(f.above);
  const body = deal === "share" ? { deal, commissionPercent: share, productPercent: product } : deal === "rent" ? { deal, rentWeekMinor: rent } : { deal, wageDayMinor: day, wageTargetMinor: target, wageAbovePercent: above, productPercent: product };
  const bad = Object.values(body).some((v) => v === null);
  const same = deal === d.deal && (deal === "share" ? share === d.commissionPercent && product === d.productPercent : deal === "rent" ? rent === d.rentWeekMinor : day === d.wageDayMinor && target === d.wageTargetMinor && above === d.wageAbovePercent && product === d.productPercent);
  const off = bad || same || save.isPending;
  const go = () => save.mutate({ path: `pay-deals/${d.staffId}`, method: "PUT", body });
  const { salesMinor: sales, tipsMinor: tips, getsMinor: gets } = d.lastWeek;
  const example = sales === 0 && tips === 0 ? `${d.name} had no paid visits last week, so there is nothing to work through.`
    : deal === "share" && share !== null ? `Last week: ${m(sales)} at ${share}% is ${m(Math.round(sales * share / 100))}. With ${m(tips)} in tips that makes ${m(Math.round(sales * share / 100) + tips)}, before products.`
    : deal === "rent" && rent !== null ? `Last week: ${m(sales)} and ${m(tips)} in tips, less ${m(rent)} rent, leaves ${d.name} ${m(sales + tips - rent)}.`
    : deal === "wage" && day !== null && target !== null && above !== null ? `Each day he works: ${m(day)}, and ${above}% of what he makes over ${m(target)}. Tips are his. A ${m(target * 2)} day pays ${m(day + Math.round(target * above / 100))}. ${same ? `Last week made ${m(gets)} with tips.` : "Save to see last week."}` : null;
  const p = (label: string, k: keyof typeof f, valid: boolean, right?: string) => <Input testID={`pay-${k}`} label={label} inputMode="decimal" value={f[k]} onChangeText={set(k)} error={valid ? null : "Check this figure"} right={right ? <Num tone="muted">{right}</Num> : undefined} />;
  return (
    <View style={{ gap: 20 }}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Barber" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{names.map((x) => <Button key={x.staffId} small kind={x.staffId === d.staffId ? "line" : "quiet"} testID={`pay-who-${x.name.toLowerCase()}`} label={x.name} onPress={() => onPick(x.staffId)} />)}</View>
      <View accessibilityRole="radiogroup" accessibilityLabel={`Deal for ${d.name}`}>
        <Row basis={280} gap={16}>{(["share", "rent", "wage"] as const).map((k) => {
          const on = k === deal;
          return (
            <Pressable key={k} testID={`pay-deal-${k}`} accessibilityRole="radio" aria-checked={on} accessibilityLabel={`${KIND[k][0]}. ${KIND[k][1]}`} onPress={() => { setDeal(k); save.reset(); }} style={{ minHeight: 120, borderWidth: 2, borderColor: on ? t.accent : t.line, backgroundColor: on ? t.surface : "transparent", borderRadius: Math.min(t.radius, 24), padding: 20, gap: 8 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><Body size={22} weight="semi">{KIND[k][0]}</Body><Radio on={on} /></View>
              <Body size={15} tone="muted">{KIND[k][1]}</Body>
            </Pressable>
          );
        })}</Row>
      </View>
      <Form onSubmit={go} disabled={off}>
        <View style={{ maxWidth: 900 }}>
          {deal === "share" && <Row>{p("Barber's part", "share", share !== null, "%")}{p("Of products he sells", "product", product !== null, "%")}</Row>}
          {deal === "rent" && <Row>{p("Rent a week", "rent", rent !== null, currency)}{null}</Row>}
          {deal === "wage" && <Row>{p("A day", "day", day !== null, currency)}{p("Target for a day", "target", target !== null, currency)}{p("Above the target", "above", above !== null, "%")}{p("Of products he sells", "product", product !== null, "%")}</Row>}
        </View>
      </Form>
      {example && <Note>{example}</Note>}
      <ErrorNote error={save.error} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}><Button small testID="pay-save" label={`Save for ${d.name}`} busy={save.isPending} disabled={off && !save.isPending} onPress={go} />{save.isSuccess && <Body tone="muted" accessibilityLiveRegion="polite">Saved.</Body>}</View>
    </View>
  );
}

function Owed() {
  const { slug, currency } = useConsole();
  const q = useLedger(slug);
  const pay = useWrite(slug, ["ledger", "earnings"]);
  return (
    <Section title="Not paid out yet">
      <ErrorNote error={pay.error} />
      <Load q={q}>{(l) => {
        const open = l.balances.filter((b) => b.entries > 0);
        if (!open.length) return <Body tone="muted">Everybody is paid up.</Body>;
        return <View>{open.map((b, i) => <SheetRow key={b.staffId} first={i === 0} left={<Initial name={b.name} size={40} />} title={b.name}
          sub={<View style={{ gap: 8 }}><Body size={14} tone="muted">{b.balanceMinor >= 0 ? "You owe him" : "He owes you"}, {plural(b.entries, "entry", "entries")}</Body><Confirm testID={`pay-settle-${b.name.toLowerCase()}`} label="Mark as paid out" ask={`Did ${money(Math.abs(b.balanceMinor), currency)} change hands? This clears his list.`} busy={pay.isPending} onYes={() => { if (!pay.isPending) pay.mutate({ path: "ledger/settle", method: "POST", body: { staffId: b.staffId } }); }} /></View>}
          right={money(Math.abs(b.balanceMinor), currency)} />)}</View>;
      }}</Load>
    </Section>
  );
}
