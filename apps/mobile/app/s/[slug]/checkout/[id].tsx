import type { Receipt, TenderMethod } from "@strop/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { findGiftCard, type QuoteInput, useCheckout, useCheckoutQuote, useReceipt, useShelf } from "../../../../src/api/chair";
import { ApiError, type Appointment } from "../../../../src/api/client";
import { useAppointment, useCalendar, useSalon, useServices, useStaff } from "../../../../src/api/hooks";
import { buildTenders, cashGuesses, firstName, isOver, isPaid, METHOD, moneyText, type Part, parseMoney, services } from "../../../../src/chair/logic";
import { SignedIn, SmallLink, useBack, useSlug, useViewer } from "../../../../src/chair/parts";
import { inZone, money } from "../../../../src/state/time";
import { Body, Button, Chip, Display, Empty, ErrorNote, Field, Hairline, Icon, type IconName, Load, MoneyLine, Num, Radio, Screen, Section, Segmented, Sheet, SheetRow, Stepper, Tally, TopBar, TotalLine } from "../../../../src/ui/kit";

export default function Checkout() {
  return <SignedIn><Gate /></SignedIn>;
}

function Gate() {
  const slug = useSlug();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useAppointment(slug, id);
  const back = useBack(slug);
  const [paid, setPaid] = useState<Receipt | null>(null);
  const a = q.data;
  if (!a) return <Screen header={<TopBar onBack={back} title="Checkout" />}><Load q={q}>{() => null}</Load></Screen>;
  if (paid || isPaid(a)) return <Done slug={slug} a={a} fresh={paid} />;
  if (a.status !== "in_chair" && a.status !== "completed") {
    return (
      <Screen header={<TopBar onBack={back} title={a.customer.name} />}>
        <Empty title={isOver(a) ? "Nothing to charge" : "Not started yet"} text={isOver(a) ? "This visit did not happen." : "Start the visit first, then take the money."}
          action={isOver(a) ? undefined : <Button testID="checkout-open-visit" label="Open the visit" onPress={() => router.replace(`/s/${slug}/chair/visit/${a.id}` as never)} />} />
      </Screen>
    );
  }
  return <Till slug={slug} a={a} onBack={back} onPaid={setPaid} />;
}

type Tip = { kind: "percent"; value: number } | { kind: "amount"; minor: number };
type SheetName = "tip" | "discount" | "products" | "services" | "gift" | "split" | null;
const MAINS: { key: Exclude<TenderMethod, "gift_card">; icon: IconName | null; sub: string }[] = [
  { key: "card", icon: "scan", sub: "On the shop's card reader" },
  { key: "cash", icon: null, sub: "Goes in the drawer count" },
  { key: "transfer", icon: "phone", sub: "Check that it arrived" },
];

function Till({ slug, a, onBack, onPaid }: { slug: string; a: Appointment; onBack: () => void; onPaid: (r: Receipt) => void }) {
  const cur = a.currency;
  const { add } = useLocalSearchParams<{ add?: string }>();
  const { solo, shopSide } = useViewer(slug);
  const shelf = useShelf(slug);
  const catalog = useServices(slug).data ?? [];
  const mine = useStaff(slug).data?.find((s) => s.id === a.staff.id)?.serviceIds;
  const [extra, setExtra] = useState<string[]>(() => (add ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)));
  const [tip, setTip] = useState<Tip>({ kind: "percent", value: 0 });
  const [discount, setDiscount] = useState(0);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [pack, setPack] = useState<string | null>(null);
  const [parts, setParts] = useState<Part[]>([]);
  const [main, setMain] = useState<Exclude<TenderMethod, "gift_card">>("card");
  const [given, setGiven] = useState("");
  const [who, setWho] = useState<"salon" | "barber" | null>(null);
  const [sheet, setSheet] = useState<SheetName>(null);
  const take = useCheckout(slug, a.id);

  const products = Object.entries(cart).filter(([, n]) => n > 0).map(([productId, qty]) => ({ productId, qty }));
  const base: QuoteInput = {
    tipMinor: 0,
    ...(discount ? { discountMinor: discount } : {}),
    ...(extra.length ? { addServiceIds: extra } : {}),
    ...(products.length ? { products } : {}),
    ...(pack ? { customerPackId: pack } : {}),
  };
  // The server prices everything but the tip. The tip is a share of the services, so it can be worked out here.
  const asked = useCheckoutQuote(slug, a.id, base, true);
  // A refused change keeps the last good bill on screen, so it can be undone.
  const [good, setGood] = useState(asked.data);
  if (asked.data && asked.data !== good) setGood(asked.data);
  const q = { data: asked.data ?? good, isPending: asked.isPending, isFetching: asked.isFetching, error: asked.error, refetch: asked.refetch };
  const lines = q.data?.lines ?? [];
  const work = lines.filter((l) => l.kind === "service" || l.kind === "callout").reduce((n, l) => n + l.amountMinor, 0);
  const tipMinor = tip.kind === "amount" ? tip.minor : Math.round((work * tip.value) / 100);
  const due = (q.data?.dueMinor ?? 0) + tipMinor;
  const { tenders, restMinor } = buildTenders(due, parts, main);
  const cashPart = tenders.filter((p) => p.method === "cash").reduce((n, p) => n + p.amountMinor, 0);
  const cash = given.trim() ? parseMoney(given, cur) : null;
  const short = cashPart > 0 && cash !== null && cash < cashPart;
  const badCash = cashPart > 0 && given.trim() !== "" && cash === null;
  const ready = !!q.data && !q.isFetching && !q.error && !short && !badCash;
  const needsWho = take.error instanceof ApiError && take.error.code === "collected_by_required";
  const name = firstName(a.customer.name);
  const change = (fn: () => void) => { take.reset(); fn(); };
  const pay = () => take.mutate({ ...base, tipMinor, tenders, ...(who ? { collectedBy: who } : {}) }, { onSuccess: (r) => onPaid(r.receipt) });
  const extras = catalog.filter((s) => (!mine || mine.includes(s.id)) && !a.items.some((i) => i.serviceId === s.id));
  const packs = q.data?.packs ?? [];
  const goods = shelf.data ?? [];
  const minutes = (label: string) => String(a.items.find((i) => i.name === label)?.durationMin ?? catalog.find((s) => s.name === label)?.durationMin ?? "");
  const symbol = new Intl.NumberFormat("en-US", { style: "currency", currency: cur, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((x) => x.type === "currency")?.value ?? "";

  return (
    <Screen header={<TopBar onBack={onBack} title={a.customer.name} />}
      footer={
        <>
          <ErrorNote error={take.error} />
          <Button testID="checkout-take" label={due === 0 && q.data ? "Nothing to pay, finish" : `Take ${q.data ? money(due, cur) : ""}`.trim()} busy={take.isPending || (q.isFetching && !!q.data)} disabled={!ready || (needsWho && !who)} onPress={pay} />
        </>
      }>
      <Display>Checkout</Display>
      <Load q={q}>{(quote) => (
        <>
          <View style={{ gap: 12 }}>
            <View>{quote.lines.filter((l) => l.kind !== "tip").map((l, i) => (
              <SheetRow key={`${l.kind}-${l.label}-${i}`} first={i === 0} minHeight={54} lead={44} left={l.kind === "discount" || l.kind === "pack" ? "-" : l.kind === "product" ? "+" : minutes(l.label)} title={l.label}
                sub={l.kind === "service" && !solo ? shopSide ? `With ${a.staff.name}` : "With you" : l.kind === "pack" ? "Covers the service in the pack" : undefined} right={money(l.amountMinor, cur)} />
            ))}</View>
            {q.error ? <ErrorNote error={q.error} /> : null}
            {packs.length > 0 && packs.map((p) => {
              const on = pack === p.id;
              return <SheetRow key={p.id} first testID="checkout-pack" role="checkbox" selected={on} lead={44} left={String(p.left)} title={p.name} sub={`${p.left} of ${p.visits} visits left`} right={<Radio square on={on} />} onPress={() => change(() => setPack(on ? null : p.id))} />;
            })}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {goods.length > 0 && <Button small flex={1} kind="line" testID="checkout-products" label="Product" onPress={() => setSheet("products")} />}
              {extras.length > 0 && <Button small flex={1} kind="line" testID="checkout-services" label="Service" onPress={() => setSheet("services")} />}
              <Button small flex={1} kind="line" testID="checkout-discount" label="Discount" onPress={() => setSheet("discount")} />
            </View>
          </View>

          <Section title="Tip" action={<SmallLink testID="checkout-tip-other" label="Other amount" onPress={() => setSheet("tip")} />}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {[0, 10, 15, 20].map((v) => <Chip key={v} testID={`checkout-tip-${v}`} label={v ? `${v}%` : "None"} on={tip.kind === "percent" && tip.value === v} onPress={() => change(() => setTip({ kind: "percent", value: v }))} />)}
            </View>
            {tipMinor > 0 && <MoneyLine testID="checkout-tip" label="Tip" value={money(tipMinor, cur)} />}
          </Section>

          <TotalLine testID="checkout-due" label="To pay" value={money(due, cur)} size={54} />

          {due > 0 && (
            <Section title={`How is ${name} paying?`}>
              {parts.length > 0 && <View>{tenders.filter((x) => x.giftCode || parts.some((p) => p.method === x.method)).map((x, i) => (
                <View key={`${x.method}-${x.giftCode ?? i}`}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 }}>
                    <Body weight="semi" style={{ flex: 1 }}>{METHOD[x.method]}</Body><Num>{money(x.amountMinor, cur)}</Num>
                    <SmallLink testID={`checkout-remove-${x.method}`} label="Remove" onPress={() => change(() => setParts((p) => p.filter((y) => (x.giftCode ? y.giftCode !== x.giftCode : y.method !== x.method))))} />
                  </View>
                  <Hairline />
                </View>
              ))}</View>}
              {restMinor > 0 && (
                <>
                  {parts.length > 0 && <Body tone="muted">The other {money(restMinor, cur)} with</Body>}
                  <View accessibilityRole="radiogroup">{MAINS.map((m, i) => (
                    <SheetRow key={m.key} testID={`checkout-pay-${m.key}`} role="radio" first={i === 0} selected={main === m.key} left={m.icon ? <Icon name={m.icon} size={22} /> : <Num>{symbol}</Num>} title={m.key === "transfer" ? "Bank transfer" : METHOD[m.key]} sub={solo && m.key === "card" ? "On your card reader" : m.sub} right={<Radio on={main === m.key} />} onPress={() => change(() => setMain(m.key))} />
                  ))}</View>
                </>
              )}
              <View style={{ flexDirection: "row", gap: 24, flexWrap: "wrap" }}>
                <SmallLink testID="checkout-gift" label="Use a gift card" onPress={() => setSheet("gift")} />
                {restMinor > 0 && <SmallLink testID="checkout-split" label="Split it" onPress={() => setSheet("split")} />}
              </View>
            </Section>
          )}

          {cashPart > 0 && (
            <Section title="Cash">
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Chip testID="checkout-cash-exact" label="Exact" on={given === ""} onPress={() => setGiven("")} />
                {cashGuesses(cashPart, cur).map((v) => <Chip key={v} testID={`checkout-cash-${moneyText(v, cur)}`} label={money(v, cur)} on={cash === v} onPress={() => setGiven(moneyText(v, cur))} />)}
              </View>
              <Field testID="checkout-given" label="Or type what you were given" value={given} onChangeText={setGiven} keyboardType="decimal-pad" error={badCash ? "Type an amount, like 50" : short ? `${money(cashPart - cash!, cur)} short` : null} />
              {cash !== null && cash >= cashPart && <MoneyLine strong testID="checkout-change" label="Change to give back" value={money(cash - cashPart, cur)} />}
            </Section>
          )}

          {needsWho && <Section title="Who took the money?"><Segmented label="Who took the money" value={who ?? ("none" as "salon")} onChange={(v) => setWho(v)} items={[{ key: "salon", label: "The shop" }, { key: "barber", label: a.staff.name }]} /></Section>}
        </>
      )}</Load>

      <AmountSheet open={sheet === "tip"} onClose={() => setSheet(null)} title="Tip" label="Tip" cur={cur} start={tip.kind === "amount" ? tip.minor : 0} testID="tip" onSave={(v) => change(() => setTip({ kind: "amount", minor: v }))} />
      <AmountSheet open={sheet === "discount"} onClose={() => setSheet(null)} title="Discount" label="Take off" cur={cur} start={discount} testID="discount" percentOf={work} max={work} onSave={(v) => change(() => setDiscount(v))} />
      <SplitSheet open={sheet === "split"} onClose={() => setSheet(null)} cur={cur} rest={restMinor} main={main} onAdd={(p) => change(() => setParts((x) => { const same = x.find((y) => y.method === p.method && !y.giftCode); return same ? x.map((y) => (y === same ? { ...y, amountMinor: y.amountMinor + p.amountMinor } : y)) : [...x, p]; }))} />
      <GiftSheet open={sheet === "gift"} onClose={() => setSheet(null)} slug={slug} cur={cur} used={parts.flatMap((p) => p.giftCode ?? [])} onAdd={(p) => change(() => setParts((x) => [p, ...x]))} />
      <Sheet open={sheet === "products"} onClose={() => setSheet(null)} label="Products">
        <Display size={28}>Products</Display>
        <View>{goods.map((p, i) => {
          const n = cart[p.id] ?? 0;
          return (
            <View key={p.id} style={{ paddingVertical: 10, gap: 6 }}>
              {i > 0 && <Hairline />}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={{ flex: 1 }}><Body weight="semi">{p.name}</Body><Body size={14} tone="muted">{money(p.priceMinor!, cur)}, {p.stock} on the shelf</Body></View>
                <Stepper testID={`checkout-product-${i}`} label={p.name} value={n} max={p.stock} onChange={(v) => change(() => setCart((c) => ({ ...c, [p.id]: v })))} />
              </View>
            </View>
          );
        })}</View>
        <Button testID="checkout-products-done" label="Done" onPress={() => setSheet(null)} />
      </Sheet>
      <Sheet open={sheet === "services"} onClose={() => setSheet(null)} label="Add a service">
        <Display size={28}>Add a service</Display>
        <View>{extras.map((s, i) => {
          const on = extra.includes(s.id);
          return <SheetRow key={s.id} testID={`checkout-service-${i}`} role="checkbox" first={i === 0} selected={on} left={String(s.durationMin)} title={s.name} right={<Radio square on={on} />} onPress={() => change(() => setExtra((x) => (on ? x.filter((y) => y !== s.id) : [...x, s.id])))} />;
        })}</View>
        <Button testID="checkout-services-done" label="Done" onPress={() => setSheet(null)} />
      </Sheet>
    </Screen>
  );
}

function AmountSheet({ open, onClose, ...p }: { open: boolean; onClose: () => void } & Omit<AmountProps, "onClose">) {
  return <Sheet open={open} onClose={onClose} label={p.title}><AmountForm {...p} onClose={onClose} /></Sheet>;
}
interface AmountProps { onClose: () => void; title: string; label: string; cur: string; start: number; percentOf?: number; max?: number; testID: string; onSave: (minor: number) => void }
function AmountForm({ onClose, title, label, cur, start, percentOf, max, testID, onSave }: AmountProps) {
  const [text, setText] = useState(start ? moneyText(start, cur) : "");
  const v = text.trim() ? parseMoney(text, cur) : 0;
  const tooMuch = v !== null && max !== undefined && v > max;
  return (
    <>
      <Display size={28}>{title}</Display>
      {!!percentOf && <View style={{ flexDirection: "row", gap: 8 }}>{[10, 20, 50].map((n) => { const m = Math.round((percentOf * n) / 100); return <Chip key={n} testID={`${testID}-percent-${n}`} label={`${n}%`} on={v === m} onPress={() => setText(moneyText(m, cur))} />; })}</View>}
      <Field testID={`${testID}-amount`} label={label} value={text} onChangeText={setText} keyboardType="decimal-pad" size={30} autoFocus error={v === null ? "Type an amount, like 5" : tooMuch ? `No more than ${money(max!, cur)}` : null} />
      <Button testID={`${testID}-save`} label="Save" disabled={v === null || tooMuch} onPress={() => { onSave(v ?? 0); onClose(); }} />
    </>
  );
}

function SplitSheet({ open, onClose, ...p }: { open: boolean; onClose: () => void; cur: string; rest: number; main: TenderMethod; onAdd: (p: Part) => void }) {
  return <Sheet open={open} onClose={onClose} label="Split the payment"><SplitForm {...p} onClose={onClose} /></Sheet>;
}
function SplitForm({ onClose, cur, rest, main, onAdd }: { onClose: () => void; cur: string; rest: number; main: TenderMethod; onAdd: (p: Part) => void }) {
  const [method, setMethod] = useState<"cash" | "card" | "transfer">(main === "cash" ? "card" : "cash");
  const [text, setText] = useState("");
  const v = text.trim() ? parseMoney(text, cur) : 0;
  const bad = v === null || v > rest;
  return (
    <>
      <Display size={28}>Split it</Display>
      <Body tone="muted">Choose how one part is paid. The rest stays on the other method.</Body>
      <Segmented label="Pay this part with" value={method} onChange={setMethod} items={[{ key: "cash", label: "Cash" }, { key: "card", label: "Card" }, { key: "transfer", label: "Transfer" }]} />
      <Chip testID="split-half" label={`Half, ${money(Math.round(rest / 2), cur)}`} on={v === Math.round(rest / 2)} onPress={() => setText(moneyText(Math.round(rest / 2), cur))} />
      <Field testID="split-amount" label="Amount" value={text} onChangeText={setText} keyboardType="decimal-pad" size={30} error={bad ? `Up to ${money(rest, cur)}` : null} />
      <Button testID="split-add" label={v && !bad ? `${METHOD[method]} ${money(v, cur)}` : "Add"} disabled={!v || bad} onPress={() => { onAdd({ method, amountMinor: v! }); onClose(); }} />
    </>
  );
}

function GiftSheet({ open, onClose, ...p }: { open: boolean; onClose: () => void; slug: string; cur: string; used: string[]; onAdd: (p: Part) => void }) {
  return <Sheet open={open} onClose={onClose} label="Gift card"><GiftForm {...p} onClose={onClose} /></Sheet>;
}
function GiftForm({ onClose, slug, cur, used, onAdd }: { onClose: () => void; slug: string; cur: string; used: string[]; onAdd: (p: Part) => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const find = async () => {
    setBusy(true); setError(null);
    try {
      const g = await findGiftCard(slug, code.trim().toUpperCase());
      if (used.includes(g.code)) throw new Error("This card is already on the bill.");
      if (g.balanceMinor <= 0) throw new Error("This card is empty.");
      onAdd({ method: "gift_card", amountMinor: g.balanceMinor, balanceMinor: g.balanceMinor, giftCode: g.code });
      onClose();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <>
      <Display size={28}>Gift card</Display>
      <Body tone="muted">It pays as much of the bill as it can. What is left stays on the card. Amounts are in {cur}.</Body>
      <Field testID="gift-code" label="Code" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} size={26} autoFocus />
      <ErrorNote error={error} />
      <Button testID="gift-use" label="Use this card" busy={busy} disabled={code.trim().length < 4} onPress={() => { void find(); }} />
    </>
  );
}

/** Paid: what came in, whose tip it is, and what to do next. */
function Done({ slug, a, fresh }: { slug: string; a: Appointment; fresh: Receipt | null }) {
  const zone = useSalon(slug).data!.branch.timezone;
  const { shopSide, solo, home } = useViewer(slug);
  const q = useReceipt(slug, a.id, !fresh);
  const day = useCalendar(slug, inZone(a.start, zone).toISODate()!).data;
  const r = fresh ?? q.data;
  const name = firstName(a.customer.name);
  const own = !shopSide || solo;
  const mine = (day?.appointments ?? []).filter((x) => x.staff.id === a.staff.id);
  const done = mine.filter((x) => isPaid(x) || x.id === a.id).length;
  const finish = () => router.replace(home as never);
  const tip = r?.lines.filter((l) => l.kind === "tip").reduce((n, l) => n + l.amountMinor, 0) ?? a.payment?.tipMinor ?? 0;
  return (
    <Screen header={<TopBar close onBack={finish} />}
      footer={
        <>
          {!!a.customer.id && <Button testID="done-save-cut" label="Save the cut" onPress={() => router.replace(`/s/${slug}/chair/cut/${a.id}` as never)} />}
          <Button testID="done-day" kind="line" label={own ? "See my day" : "Back to the shop"} onPress={finish} />
        </>
      }>
      <View style={{ flexGrow: 1, justifyContent: "center", gap: 18 }}>
        {done > 0 && done <= 25 && <Tally count={done} height={92} />}
        {r ? (
          <>
            <Display size={46} testID="done-title">{r.totalMinor > 0 ? `${name} paid ${money(r.totalMinor, r.currency)}` : `${name} is all set`}</Display>
            <Body size={17} tone="muted">
              {tip > 0 ? `${money(tip, r.currency)} of it is ${own ? "your" : `${a.staff.name}'s`} tip. ` : ""}{done > 0 ? `That is ${done === 1 ? "one visit" : `${done} visits`} ${own ? "today" : `for ${a.staff.name} today`}.` : ""}
            </Body>
            <View>
              {r.lines.map((l, i) => <MoneyLine key={i} label={l.label} value={money(l.amountMinor, r.currency)} />)}
              <Hairline />
              {r.tenders.map((x, i) => <MoneyLine key={i} label={`Paid with ${METHOD[x.method].toLowerCase()}`} value={money(x.amountMinor, r.currency)} />)}
              {r.refundedMinor > 0 && <MoneyLine tone="alert" label="Given back" value={money(r.refundedMinor, r.currency)} />}
              <Body size={14} tone="muted">Receipt {r.number}. {services(a)}, {inZone(r.at, zone).toFormat("d LLL, h:mm a")}.</Body>
            </View>
          </>
        ) : <Load q={q}>{() => null}</Load>}
      </View>
    </Screen>
  );
}
