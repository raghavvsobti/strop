import type { CustomerRow, GiftCard, MyPack, Pack, Product } from "@strop/domain";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useStaff } from "../../../../src/api/hooks";
import { lookUpGiftCard, MONEY, useCustomerSearch, usePacks, useProducts, useShopWrite } from "../../../../src/api/shop";
import { goBack, join, parseAmount, PayWith, Pick, plural, type Shop, ShopGate, Wrap } from "../../../../src/shop/common";
import { inZone } from "../../../../src/state/time";
import { Body, Button, Display, ErrorNote, Field, Load, Note, Num, Panel, Radio, Screen, Section, Segmented, SheetRow, Stepper, TopBar, TotalLine } from "../../../../src/ui/kit";

export default function Sell() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <ShopGate slug={slug} path="shop/sell">{(shop) => <SellPage shop={shop} />}</ShopGate>;
}

type Kind = "products" | "packs" | "gift";
interface Sold { title: string; text: string; code?: string; totalMinor: number }
interface Tab { shop: Shop; tabs: React.ReactNode; sold: (s: Sold) => void }

function SellPage({ shop }: { shop: Shop }) {
  const [kind, setKind] = useState<Kind>("products");
  const [sold, setSold] = useState<Sold | null>(null);
  if (sold) {
    return (
      <Screen header={<TopBar close onBack={() => goBack(shop.slug)} />} footer={<><Button testID="sell-done" label="Done" onPress={() => goBack(shop.slug)} /><Button testID="sell-more" kind="line" label="Sell something else" onPress={() => setSold(null)} /></>}>
        <Display>{sold.title}</Display>
        {sold.code && <Panel><Body size={14} tone="muted">Gift card code</Body><Num testID="sell-gift-code" size={40} selectable adjustsFontSizeToFit>{sold.code}</Num></Panel>}
        <TotalLine label="Taken" value={shop.money(sold.totalMinor)} testID="sell-total" />
        <Body tone="muted">{sold.text}</Body>
      </Screen>
    );
  }
  const tabs = <>
    <Display>Sell at the counter</Display>
    <Segmented label="What" items={[{ key: "products", label: "Products" }, { key: "packs", label: "Packs" }, { key: "gift", label: "Gift card" }]} value={kind} onChange={setKind} />
  </>;
  const p = { shop, tabs, sold: setSold };
  return kind === "products" ? <Products {...p} /> : kind === "packs" ? <Packs {...p} /> : <Gift {...p} />;
}

const CASHLIKE = ["cash", "card", "transfer", "other"] as const;
type Cashlike = (typeof CASHLIKE)[number];
const bar = (shop: Shop) => <TopBar close onBack={() => goBack(shop.slug)} />;

function Products({ shop, tabs, sold }: Tab) {
  const q = useProducts(shop.slug);
  const staff = useStaff(shop.slug);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [by, setBy] = useState<string | null>(null);
  const [method, setMethod] = useState<Cashlike | "gift_card">("card");
  const [code, setCode] = useState("");
  const sell = useShopWrite<{ saleId: string; totalMinor: number }>(shop.slug, MONEY);
  const list = (q.data ?? []).filter((p): p is Product & { priceMinor: number } => p.active && p.priceMinor !== null);
  const items = list.filter((p) => (cart[p.id] ?? 0) > 0);
  const total = items.reduce((n, p) => n + p.priceMinor * cart[p.id]!, 0);
  const take = () => sell.mutate(
    { path: "sales", body: { items: items.map((p) => ({ productId: p.id, qty: cart[p.id]! })), ...(by ? { staffId: by } : {}), tenders: [{ method, amountMinor: total, ...(method === "gift_card" ? { giftCode: code.trim() } : {}) }] } },
    { onSuccess: (r) => { setCart({}); sold({ title: "Sold", text: `${join(items.map((p) => (cart[p.id]! > 1 ? `${cart[p.id]} x ${p.name}` : p.name)))}. Stock is updated.`, totalMinor: r.totalMinor }); } },
  );
  return (
    <Screen header={bar(shop)} footer={<><ErrorNote error={sell.error} /><Button testID="sell-take" label={total ? "Take" : "Add something first"} right={total ? shop.money(total) : undefined} busy={sell.isPending} disabled={total === 0 || (method === "gift_card" && code.trim().length < 4)} onPress={take} /></>}>
      {tabs}
      <Load q={q}>{() => list.length === 0 ? <Body tone="muted">Nothing to sell yet. Add products with a price in Stock.</Body> : (
        <View>{list.map((p, i) => (
          <SheetRow key={p.id} first={i === 0} minHeight={72} left={shop.money(p.priceMinor)} title={p.name} sub={p.stock === 0 ? "None left" : `${p.stock} left`} leftTone={p.stock === 0 ? "muted" : undefined}
            right={p.stock > 0 ? <Stepper label={p.name} testID={`sell-${p.id}`} value={cart[p.id] ?? 0} max={p.stock} onChange={(n) => setCart({ ...cart, [p.id]: n })} /> : undefined} />
        ))}</View>
      )}</Load>
      {total > 0 && <>
        {(staff.data?.length ?? 0) > 0 && <Section title="Who sold it"><Wrap label="Who sold it"><Pick label="The shop" on={by === null} testID="sell-by-shop" onPress={() => setBy(null)} />{staff.data!.map((s) => <Pick key={s.id} label={s.name} on={by === s.id} testID={`sell-by-${s.id}`} onPress={() => setBy(s.id)} />)}</Wrap></Section>}
        <Section title="How it is paid"><PayWith methods={["cash", "card", "transfer", "gift_card"] as const} value={method === "other" ? "card" : method} onChange={setMethod} /></Section>
        {method === "gift_card" && <GiftCode shop={shop} code={code} setCode={setCode} />}
      </>}
    </Screen>
  );
}

/** A gift card code, with what is still on it. */
function GiftCode({ shop, code, setCode }: { shop: Shop; code: string; setCode: (v: string) => void }) {
  const [card, setCard] = useState<GiftCard | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const look = async () => {
    setBusy(true); setError(null); setCard(null);
    try { setCard(await lookUpGiftCard(shop.slug, code)); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <View style={{ gap: 12 }}>
      <Field testID="gift-code" label="Gift card code" value={code} onChangeText={(v) => { setCode(v); setCard(null); }} autoCapitalize="characters" autoCorrect={false} maxLength={24} />
      <ErrorNote error={error} />
      {card && <Note>{`${shop.money(card.balanceMinor)} left of ${shop.money(card.amountMinor)}${card.toName ? `, for ${card.toName}` : ""}.`}</Note>}
      <Button small kind="quiet" testID="gift-look" label="What is left on it" busy={busy} disabled={code.trim().length < 4} onPress={() => { void look(); }} />
    </View>
  );
}

function Packs({ shop, tabs, sold }: Tab) {
  const q = usePacks(shop.slug);
  const [packId, setPackId] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [find, setFind] = useState("");
  const [who, setWho] = useState<CustomerRow | null>(null);
  const [method, setMethod] = useState<Cashlike>("card");
  const sell = useShopWrite<MyPack>(shop.slug, MONEY);
  useEffect(() => { const id = setTimeout(() => setFind(typed.trim()), 300); return () => clearTimeout(id); }, [typed]);
  const people = useCustomerSearch(shop.slug, find);
  const list = (q.data ?? []).filter((p) => p.active);
  const pack: Pack | undefined = list.find((p) => p.id === packId) ?? list[0];
  const take = () => pack && who && sell.mutate(
    { path: `packs/${pack.id}/sell`, body: { customerId: who.id, tenders: [{ method, amountMinor: pack.priceMinor }] } },
    { onSuccess: (m) => { sold({ title: `${who.name} has ${plural(m.left, "visit")}`, text: `${m.name}. Use them before ${inZone(m.expiresAt, shop.zone).toFormat("d LLLL yyyy")}.`, totalMinor: pack.priceMinor }); } },
  );
  return (
    <Screen header={bar(shop)} footer={<><ErrorNote error={sell.error} /><Button testID="sell-pack-take" label={who ? "Take" : "Pick who it is for"} right={who && pack ? shop.money(pack.priceMinor) : undefined} busy={sell.isPending} disabled={!who || !pack} onPress={take} /></>}>
      {tabs}
      <Load q={q}>{() => list.length === 0 ? <Body tone="muted">No packs yet. Add one in Services.</Body> : (
        <View>{list.map((p, i) => (
          <SheetRow key={p.id} first={i === 0} role="radio" testID={`sell-pack-${p.id}`} selected={pack?.id === p.id} left={shop.money(p.priceMinor)} lead={78} title={p.name}
            sub={`${p.visits} x ${p.serviceName}${p.insteadOfMinor > p.priceMinor ? `, instead of ${shop.money(p.insteadOfMinor)}` : ""}`} right={<Radio on={pack?.id === p.id} />} onPress={() => setPackId(p.id)} />
        ))}</View>
      )}</Load>
      {list.length > 0 && <>
        <Section title="Who is it for">
          {who ? <SheetRow first selected title={who.name} sub={who.phone ?? plural(who.visits, "visit")} right={<Button small kind="quiet" label="Change" testID="sell-who-change" onPress={() => setWho(null)} />} /> : <>
            <Field testID="sell-who" label="Name or phone" value={typed} onChangeText={setTyped} autoCorrect={false} autoComplete="off" maxLength={60} hint="A pack belongs to a customer who has been here." />
            {find.length >= 2 && <Load q={people} rows={2}>{(c) => c.length === 0 ? <Body tone="muted">Nobody found. Check the spelling, or finish their first visit and sell the pack after.</Body> : (
              <View>{c.map((x, i) => <SheetRow key={x.id} first={i === 0} testID={`sell-who-${x.id}`} left={String(x.visits)} title={x.name} sub={x.phone ?? "No phone"} onPress={() => setWho(x)} />)}</View>
            )}</Load>}
          </>}
        </Section>
        <Section title="How it is paid"><PayWith methods={CASHLIKE} value={method} onChange={setMethod} /></Section>
      </>}
    </Screen>
  );
}

function Gift({ shop, tabs, sold }: Tab) {
  const [amount, setAmount] = useState("");
  const [toName, setToName] = useState("");
  const [toPhone, setToPhone] = useState("");
  const [message, setMessage] = useState("");
  const [method, setMethod] = useState<Cashlike>("card");
  const [code, setCode] = useState("");
  const sell = useShopWrite<GiftCard>(shop.slug, MONEY);
  const minor = parseAmount(amount, shop.currency) ?? 0;
  const phone = toPhone.replace(/[\s()-]/g, "");
  const phoneOk = phone === "" || /^\+[1-9]\d{6,14}$/.test(phone);
  const take = () => sell.mutate(
    { path: "gift-cards", body: { amountMinor: minor, toName: toName.trim(), ...(phone ? { toPhone: phone } : {}), ...(message.trim() ? { message: message.trim() } : {}), tenders: [{ method, amountMinor: minor }] } },
    { onSuccess: (g) => sold({ title: `Gift card for ${g.toName}`, code: g.code, text: phone ? "The code went out by text. Write it down too if they want it on paper." : "Write the code on the card. It works like cash here.", totalMinor: g.amountMinor }) },
  );
  return (
    <Screen header={bar(shop)} footer={<><ErrorNote error={sell.error} /><Button testID="sell-gift-take" label={minor ? "Take" : "Set an amount"} right={minor ? shop.money(minor) : undefined} busy={sell.isPending} disabled={!minor || !toName.trim() || !phoneOk} onPress={take} /></>}>
      {tabs}
      <Field testID="gift-amount" label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" size={32} maxLength={10} error={amount && parseAmount(amount, shop.currency) === null ? "Write an amount, like 50" : null} />
      <Field testID="gift-name" label="Who is it for" value={toName} onChangeText={setToName} autoComplete="off" maxLength={80} />
      <Field testID="gift-phone" label="Their phone, optional" value={toPhone} onChangeText={setToPhone} keyboardType="phone-pad" autoComplete="off" maxLength={24} hint="We text them the code." error={phoneOk || phone.length < 6 ? null : "Start with + and the country code"} />
      <Field testID="gift-message" label="A line from the giver, optional" value={message} onChangeText={setMessage} multiline maxLength={200} size={17} />
      <Section title="How it is paid"><PayWith methods={CASHLIKE} value={method} onChange={setMethod} /></Section>
      <Section title="Already have a card?"><GiftCode shop={shop} code={code} setCode={setCode} /></Section>
    </Screen>
  );
}
