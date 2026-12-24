import type { DaySheet } from "@strop/domain";
import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useDaySheet, useWrite } from "../../../../src/api/console";
import { useCalendar } from "../../../../src/api/hooks";
import { Page, signOut, useConsole } from "../../../../src/console/frame";
import { Form, fromMinor, Input, plural, Row, Split, StepButton, Table, toInt, toMinor } from "../../../../src/console/parts";
import { clock, money, todayIn } from "../../../../src/state/time";
import { ThemeProvider, useTheme } from "../../../../src/theme/ThemeProvider";
import { THEMES } from "../../../../src/theme/tokens";
import { Mark, Wordmark } from "../../../../src/ui/brand";
import { Body, Button, Display, ErrorNote, Initial, LinkText, Load, MoneyLine, Num, Panel, Section, Sheet, SheetRow, Tally, TotalLine } from "../../../../src/ui/kit";

const METHOD: Record<string, string> = { cash: "Cash", card: "Card", transfer: "Transfer", other: "Other", gift_card: "Gift cards used" };
const WHY = { not_arrived: "Did not check in", in_chair: "Still in the chair", unpaid: "Not paid" };
/** Notes worth counting one by one. Other currencies get one field for the total. */
const BILLS: Record<string, number[]> = { USD: [100, 50, 20, 10, 5, 1], CAD: [100, 50, 20, 10, 5], AUD: [100, 50, 20, 10, 5], EUR: [100, 50, 20, 10, 5], GBP: [50, 20, 10, 5], AED: [500, 200, 100, 50, 20, 10, 5], SAR: [500, 100, 50, 20, 10, 5] };
const REFRESH = ["day", "days", "today", "calendar", "income"];

export default function ClosePage() {
  const { slug, zone } = useConsole();
  const p = useLocalSearchParams<{ date?: string; done?: string }>();
  const today = todayIn(zone);
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(p.date ?? "") ? p.date! : today;
  const date = asked > today ? today : asked;
  const q = useDaySheet(slug, date);
  const day = DateTime.fromISO(date);
  if (p.done === "1" && q.data?.close) return <Closed d={q.data} />;
  const go = (n: number) => router.setParams({ date: day.plus({ days: n }).toISODate()!, done: undefined });
  const name = date === today ? day.toFormat("cccc") : day.toFormat("cccc d LLLL");
  return (
    <Page title={q.data?.close ? `${name}, closed` : `Close ${name}`} actions={
      <>
        {q.data && <Num tone="muted">{`${plural(q.data.visits, "visit")} settled, ${q.data.unresolved.length} open`}</Num>}
        <View style={{ flexDirection: "row", gap: 6 }}>
          <StepButton to="back" testID="close-back" label="The day before" onPress={() => go(-1)} />
          <StepButton to="next" testID="close-next" label="The day after" disabled={date >= today} onPress={() => go(1)} />
        </View>
      </>
    }>
      <Load q={q} rows={8}>{(d) => <SheetView key={d.date + (d.close?.closedAt ?? "")} d={d} />}</Load>
    </Page>
  );
}

function SheetView({ d }: { d: DaySheet }) {
  const { slug, currency, zone, can, owner } = useConsole();
  const m = (v: number) => money(v, currency);
  const save = useWrite<DaySheet>(slug, REFRESH);
  const weekday = DateTime.fromISO(d.date).toFormat("cccc");
  const bills = BILLS[currency];
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [rest, setRest] = useState("");
  const [float, setFloat] = useState(fromMinor(d.floatMinor, currency));
  const [note, setNote] = useState("");
  const [reopen, setReopen] = useState(false);

  const unit = toMinor("1", currency)!;
  const touched = rest.trim() !== "" || Object.values(counts).some((v) => v.trim() !== "");
  const billSum = (bills ?? []).reduce((n, b) => n + (toInt(counts[b] ?? "") ?? 0) * b * unit, 0);
  const restMinor = rest.trim() ? toMinor(rest, currency) : 0;
  const floatMinor = toMinor(float, currency);
  const counted = restMinor === null ? null : billSum + restMinor;
  const expected = d.expectedCashMinor + ((floatMinor ?? d.floatMinor) - d.floatMinor);
  const diff = d.close ? d.close.countedMinor - d.expectedCashMinor : touched && counted !== null ? counted - expected : null;
  const says = (v: number) => (v === 0 ? "Right" : `${m(Math.abs(v))} ${v < 0 ? "short" : "over"}`);
  const needsNote = !!diff && !note.trim();
  const blocked = d.unresolved.length > 0 || !touched || counted === null || floatMinor === null || needsNote || save.isPending;
  const sign = () => {
    if (blocked) return;
    save.mutate({ path: "day/close", method: "POST", body: { date: d.date, floatMinor, countedMinor: counted, note: note.trim() || undefined } }, { onSuccess: () => router.setParams({ date: d.date, done: "1" }) });
  };
  const why = d.unresolved.length ? `${plural(d.unresolved.length, "visit")} must be settled first.` : !touched ? "Count the drawer to close." : counted === null || floatMinor === null ? "Check the amounts, they must be numbers." : needsNote ? "Say in the note why the count differs." : "Locks the sheet. The owner can reopen it for 24 hours.";

  return (
    <Split
      main={
        <>
          {d.visits > 0 && <Tally count={d.visits} height={56} gap={24} />}
          {d.unresolved.length > 0 && !d.close && (
            <Section title="Settle these first" gap={8}>
              <View>{d.unresolved.map((u, i) => <SheetRow key={u.id} first={i === 0} testID={`close-open-${i}`} left={clock(u.at, zone)} title={u.customer} sub={`${u.services} with ${u.staffName}. ${WHY[u.reason]}`}
                right={<LinkText label={u.reason === "not_arrived" ? "Open" : "Take payment"} onPress={() => router.push(u.reason === "not_arrived" ? `/s/${slug}/chair/visit/${u.id}` : `/s/${slug}/checkout/${u.id}`)} />} />)}</View>
            </Section>
          )}
          <Table label="What each barber gets" rows={d.staff} rowKey={(s) => s.staffId}
            cols={[
              { key: "name", label: "Barber", flex: 1.8, cell: (s) => <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}><Initial name={s.name} size={40} /><Body weight="semi">{s.name}</Body></View> },
              { key: "visits", label: "Visits", end: true, flex: 0.7, cell: (s) => String(s.visits) },
              { key: "services", label: "Services", end: true, cell: (s) => m(s.servicesMinor) },
              { key: "tips", label: "Tips", end: true, cell: (s) => m(s.tipsMinor) },
              { key: "deal", label: "Deal", end: true, flex: 1.2, cell: (s) => <Body size={15} style={{ textAlign: "right" }}>{s.dealLabel}</Body> },
              { key: "gets", label: "They get", end: true, cell: (s) => m(s.getsMinor) },
            ]}
            foot={[<Body key="a" weight="semi">All chairs</Body>, String(d.visits), m(d.servicesMinor), m(d.tipsMinor), null, m(d.teamGetsMinor)]} />
          {!d.close && can("closing") && (
            <Section title="Drawer" gap={14}>
              <Form onSubmit={sign} disabled={blocked}>
                {bills && <Row basis={96} max={150}>{bills.map((b) => <Input key={b} testID={`close-bill-${b}`} label={`${m(b * unit)} ${currency === "USD" ? "bills" : "notes"}`} inputMode="numeric" value={counts[b] ?? ""} onChangeText={(v) => setCounts({ ...counts, [b]: v.replace(/\D/g, "") })} />)}</Row>}
                <Row basis={200}>
                  <Input testID="close-rest" label={bills ? "Coins and anything else" : "Cash counted, float included"} inputMode="decimal" value={rest} onChangeText={setRest} error={restMinor === null ? "Write an amount, like 4.50" : null} />
                  <Input testID="close-float" label="In the drawer this morning" inputMode="decimal" value={float} onChangeText={setFloat} error={floatMinor === null ? "Write an amount" : null} />
                </Row>
                <Input testID="close-note" label="Note" value={note} onChangeText={setNote} maxLength={300} hint={diff ? "Needed, because the count differs." : "Only needed when the count differs."} />
              </Form>
            </Section>
          )}
          {d.close && (
            <Section title="Signed">
              <Body>{d.close.closedBy}, {DateTime.fromISO(d.close.closedAt, { zone }).toFormat("cccc d LLLL, h:mm a")}</Body>
              {!!d.close.note && <Body tone="muted">{d.close.note}</Body>}
              {owner && d.close.canReopen && <LinkText testID="close-reopen" label="Reopen the day" onPress={() => setReopen(true)} />}
              <ReopenSheet open={reopen} date={d.date} name={weekday} onClose={() => setReopen(false)} />
            </Section>
          )}
        </>
      }
      side={
        <Panel style={{ padding: 28, gap: 0 }}>
          <Body size={22} weight="semi" style={{ marginBottom: 10 }}>Taken {d.date === todayIn(zone) ? "today" : `on ${weekday}`}</Body>
          <MoneyLine label="Services" value={m(d.servicesMinor)} />
          {d.discountsMinor > 0 && <MoneyLine label="Discounts" value={`-${m(d.discountsMinor)}`} />}
          <MoneyLine label="Tips" value={m(d.tipsMinor)} />
          {d.productsMinor > 0 && <MoneyLine label="Products" value={m(d.productsMinor)} />}
          {d.packsAndGiftsMinor > 0 && <MoneyLine label="Packs and gift cards" value={m(d.packsAndGiftsMinor)} />}
          {d.refundsMinor > 0 && <MoneyLine label="Money given back" value={`-${m(d.refundsMinor)}`} tone="alert" />}
          <TotalLine label="Total" value={m(d.takenMinor)} size={72} testID="close-total" />
          <View style={{ height: 14 }} />
          {d.byMethod.map((x) => <MoneyLine key={x.method} label={METHOD[x.method] ?? x.method} value={m(x.amountMinor)} />)}
          <MoneyLine label="Cash that should be there" value={m(d.close ? d.expectedCashMinor : expected)} />
          {(d.close || touched) && <MoneyLine label="Cash counted" value={d.close ? m(d.close.countedMinor) : counted === null ? "Not a number" : m(counted)} />}
          {diff !== null && <MoneyLine testID="close-difference" label="Drawer" value={says(diff)} tone={diff ? "alert" : undefined} />}
          <View style={{ height: 14 }} />
          <MoneyLine label="Team" value={m(d.teamGetsMinor)} />
          <MoneyLine label="Salon keeps" value={m(d.salonKeepsMinor)} strong />
          {!d.close && can("closing") && (
            <View style={{ gap: 12, marginTop: 24 }}>
              <ErrorNote error={save.error} />
              <Button testID="close-sign" label={`Close ${weekday}`} busy={save.isPending} disabled={blocked && !save.isPending} onPress={sign} />
              <Body size={14} tone="muted">{why}</Body>
            </View>
          )}
        </Panel>
      }
    />
  );
}

function ReopenSheet({ open, date, name, onClose }: { open: boolean; date: string; name: string; onClose: () => void }) {
  const { slug } = useConsole();
  const save = useWrite(slug, REFRESH);
  const [reason, setReason] = useState("");
  const off = !reason.trim() || save.isPending;
  const go = () => save.mutate({ path: "day/reopen", method: "POST", body: { date, reason: reason.trim() } }, { onSuccess: onClose });
  return (
    <Sheet open={open} onClose={onClose} label="Reopen the day">
      <Display size={28}>Reopen {name}</Display>
      <Body tone="muted">Your name, the time and the reason stay on the sheet. Close it again when it is right.</Body>
      <Form onSubmit={go} disabled={off}><Input testID="close-reason" autoFocus label="Why" value={reason} onChangeText={setReason} maxLength={300} /></Form>
      <ErrorNote error={save.error} />
      <Button testID="close-reopen-yes" label={`Reopen ${name}`} busy={save.isPending} disabled={off && !save.isPending} onPress={go} />
    </Sheet>
  );
}

/** The end of the day. Ledger goes dark for it, other themes keep their own colors. */
function Closed({ d }: { d: DaySheet }) {
  const t = useTheme();
  return <ThemeProvider theme={t.name === "ledger" ? THEMES.afterhours : t}><ClosedView d={d} /></ThemeProvider>;
}
function ClosedView({ d }: { d: DaySheet }) {
  const t = useTheme();
  const { slug, currency, width } = useConsole();
  const wide = width >= 700;
  const next = DateTime.fromISO(d.date).plus({ days: 1 });
  const cal = useCalendar(slug, next.toISODate()!);
  const booked = cal.data?.appointments.filter((a) => a.status === "booked" || a.status === "requested").length;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.ground }} contentContainerStyle={{ flexGrow: 1, padding: wide ? 86 : 24, paddingTop: 48, gap: 40, justifyContent: "space-between" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><Mark size={30} /><Wordmark height={20} /></View>
      <View style={{ gap: 28 }}>
        <Tally count={d.visits} height={wide && d.visits <= 25 ? 144 : 64} gap={wide ? 40 : 14} />
        <Display testID="close-done" size={wide ? 92 : 44}>{next.minus({ days: 1 }).toFormat("cccc")} is closed.</Display>
        <View style={{ maxWidth: 640 }}><TotalLine label={plural(d.visits, "visit")} value={money(d.takenMinor, currency)} size={wide ? 84 : 54} /></View>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <Button testID="close-tomorrow" label={booked === undefined ? "See the next day" : `See ${next.toFormat("cccc")}, ${booked} booked`} onPress={() => router.replace(`/s/${slug}/admin?date=${next.toISODate()}`)} />
        <Button kind="line" label="See the sheet" onPress={() => router.setParams({ done: undefined })} />
        <Button kind="line" label="Sign out" onPress={() => { void signOut(); }} />
      </View>
    </ScrollView>
  );
}
