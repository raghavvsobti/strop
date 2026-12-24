import type { Product } from "@strop/domain";
import { DateTime } from "luxon";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useProducts, useWrite } from "../../../../src/api/console";
import { Page, useConsole } from "../../../../src/console/frame";
import { Check, Form, fromMinor, Input, plural, Row, Shelf, Table, toInt, toMinor } from "../../../../src/console/parts";
import { money, todayIn } from "../../../../src/state/time";
import { Body, Button, Display, Empty, ErrorNote, Load, Note, Num, Section, Segmented, Sheet, SheetRow } from "../../../../src/ui/kit";

const slugOf = (s: string) => s.toLowerCase().replace(/\W+/g, "-");

export default function StockPage() {
  const { slug, currency, can, zone } = useConsole();
  const q = useProducts(slug);
  const [edit, setEdit] = useState<Product | "new" | null>(null);
  const [move, setMove] = useState<Product | null>(null);
  const [delivery, setDelivery] = useState(false);
  const active = q.data?.filter((p) => p.active) ?? [], hidden = q.data?.filter((p) => !p.active) ?? [];
  const low = active.filter((p) => p.stock < p.reorderAt);
  return (
    <Page title="Products" intro="Each stroke is one on the shelf. Red is under your reorder line." actions={
      <>
        {active.length > 0 && <Button small kind="line" testID="stock-delivery" label="Add a delivery" onPress={() => setDelivery(true)} />}
        {can("prices") && <Button small testID="stock-add" label="Add a product" onPress={() => setEdit("new")} />}
      </>
    }>
      <Load q={q} rows={5}>{() => active.length === 0 ? <Empty title="Nothing on the shelf yet" text="Add what you sell and what you use. Closeout counts it down." /> : (
        <Table label="Products" rows={active} rowKey={(p) => p.id} cols={[
          { key: "name", label: "Product", flex: 2, cell: (p) => <Pressable testID={`stock-${slugOf(p.name)}`} accessibilityRole="button" accessibilityLabel={`${p.name}: ${can("prices") ? "change" : "count"}`} onPress={() => (can("prices") ? setEdit(p) : setMove(p))} style={{ minHeight: 44, justifyContent: "center" }}><Body weight="semi" style={{ textDecorationLine: "underline" }}>{p.name}</Body></Pressable> },
          { key: "shelf", label: "On the shelf", flex: 2, cell: (p) => <Shelf stock={p.stock} reorderAt={p.reorderAt} /> },
          { key: "left", label: "Left", end: true, cell: (p) => <Num tone={p.stock < p.reorderAt ? "alert" : "ink"}>{p.stock}</Num> },
          { key: "at", label: "Reorder at", end: true, cell: (p) => String(p.reorderAt) },
          { key: "price", label: "Price", end: true, cell: (p) => (p.priceMinor === null ? <Body>Shop use</Body> : money(p.priceMinor, currency)) },
          { key: "sold", label: `Sold in ${DateTime.fromISO(todayIn(zone)).toFormat("LLLL")}`, end: true, flex: 1.2, cell: (p) => (p.priceMinor === null ? null : String(p.soldThisMonth)) },
          { key: "count", label: "Count", end: true, cell: (p) => <Button small kind="quiet" testID={`stock-count-${slugOf(p.name)}`} label="Count" onPress={() => setMove(p)} /> },
        ]} />
      )}</Load>
      {low.length > 0 && <Note>{low.length === 1 ? "One thing is" : `${low.length} things are`} under the reorder line: {low.map((p) => `${p.name} (${p.stock} left)`).join(", ")}.</Note>}
      {hidden.length > 0 && can("prices") && <Section title="Not used now"><View>{hidden.map((p, i) => <SheetRow key={p.id} first={i === 0} left={String(p.stock)} title={p.name} tone="muted" onPress={() => setEdit(p)} />)}</View></Section>}
      {edit && <ProductSheet p={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
      {move && <CountSheet p={move} onClose={() => setMove(null)} />}
      {delivery && <DeliverySheet list={active} onClose={() => setDelivery(false)} />}
    </Page>
  );
}

function ProductSheet({ p, onClose }: { p: Product | null; onClose: () => void }) {
  const { slug, currency } = useConsole();
  const save = useWrite(slug, ["products", "today"]);
  const [f, setF] = useState({ name: p?.name ?? "", barcode: p?.barcode ?? "", sell: !p || p.priceMinor !== null, price: p?.priceMinor != null ? fromMinor(p.priceMinor, currency) : "", stock: "0", at: String(p?.reorderAt ?? 0), active: p?.active ?? true });
  const price = toMinor(f.price, currency), stock = toInt(f.stock), at = toInt(f.at);
  const off = !f.name.trim() || (f.sell && price === null) || at === null || (!p && stock === null) || save.isPending;
  const go = () => save.mutate({ path: p ? `products/${p.id}` : "products", method: p ? "PATCH" : "POST", body: { name: f.name.trim(), barcode: f.barcode.trim() || null, priceMinor: f.sell ? price : null, reorderAt: at, ...(p ? { active: f.active } : { stock }) } }, { onSuccess: onClose });
  return (
    <Sheet open onClose={onClose} label="Product">
      <Display size={28}>{p ? p.name : "New product"}</Display>
      <Form onSubmit={go} disabled={off}>
        <Input testID="product-name" autoFocus={!p} label="Name" value={f.name} onChangeText={(name) => setF({ ...f, name })} maxLength={80} />
        <Input testID="product-barcode" label="Barcode, if it has one" value={f.barcode} onChangeText={(barcode) => setF({ ...f, barcode })} onSubmitEditing={() => { /* a scanner ends with Enter; do not save half a form */ }} />
        <Segmented label="Use" items={[{ key: "sell", label: "For sale" }, { key: "use", label: "Shop use" }]} value={f.sell ? "sell" : "use"} onChange={(v) => setF({ ...f, sell: v === "sell" })} />
        <Row basis={110}>
          {f.sell && <Input testID="product-price" label={`Price, ${currency}`} inputMode="decimal" value={f.price} onChangeText={(v) => setF({ ...f, price: v })} />}
          {!p && <Input testID="product-stock" label="On the shelf now" inputMode="numeric" value={f.stock} onChangeText={(v) => setF({ ...f, stock: v })} />}
          <Input testID="product-reorder" label="Reorder at" inputMode="numeric" value={f.at} onChangeText={(v) => setF({ ...f, at: v })} />
        </Row>
        {p && <Check testID="product-active" label="In use" on={f.active} onChange={(active) => setF({ ...f, active })} />}
      </Form>
      <ErrorNote error={save.error} />
      <Button testID="product-save" label="Save" busy={save.isPending} disabled={off && !save.isPending} onPress={go} />
    </Sheet>
  );
}

function CountSheet({ p, onClose }: { p: Product; onClose: () => void }) {
  const { slug } = useConsole();
  const save = useWrite(slug, ["products", "today"]);
  const [mode, setMode] = useState<"count" | "shop_use">("count");
  const [text, setText] = useState("");
  const n = toInt(text);
  const delta = n === null ? null : mode === "count" ? n - p.stock : -n;
  const tooMany = delta !== null && p.stock + delta < 0;
  const off = delta === null || delta === 0 || tooMany || save.isPending;
  const go = () => save.mutate({ path: `products/${p.id}/stock`, method: "POST", body: { delta, reason: mode } }, { onSuccess: onClose });
  return (
    <Sheet open onClose={onClose} label={`Count ${p.name}`}>
      <Display size={28}>{p.name}</Display>
      <Body tone="muted">{p.stock} on the list now.</Body>
      <Segmented label="What happened" items={[{ key: "count", label: "I counted" }, { key: "shop_use", label: "We used some" }]} value={mode} onChange={(v) => { setMode(v); setText(""); }} />
      <Form onSubmit={go} disabled={off}><Input testID="stock-number" autoFocus label={mode === "count" ? "On the shelf" : "Used"} inputMode="numeric" value={text} onChangeText={setText} error={tooMany ? `There are only ${p.stock}` : null} hint={delta ? `${p.stock} becomes ${p.stock + delta}` : undefined} /></Form>
      <ErrorNote error={save.error} />
      <Button testID="stock-save" label="Save" busy={save.isPending} disabled={off && !save.isPending} onPress={go} />
    </Sheet>
  );
}

/** Type a name, or scan: a barcode scanner types the code and presses Enter, which adds one. */
function DeliverySheet({ list, onClose }: { list: Product[]; onClose: () => void }) {
  const { slug } = useConsole();
  const save = useWrite(slug, ["products", "today"]);
  const [find, setFind] = useState("");
  const [got, setGot] = useState<Record<string, string>>({});
  const [miss, setMiss] = useState<string | null>(null);
  const key = find.trim().toLowerCase();
  const shown = list.filter((p) => !key || p.name.toLowerCase().includes(key) || p.barcode?.toLowerCase() === key);
  const enter = () => {
    const hit = list.find((p) => p.barcode?.toLowerCase() === key) ?? (shown.length === 1 ? shown[0] : undefined);
    if (!key) return;
    if (!hit) return setMiss(`Nothing here is called ${find.trim()}.`);
    setGot({ ...got, [hit.id]: String((toInt(got[hit.id] ?? "") ?? 0) + 1) });
    setFind(""); setMiss(null);
  };
  const lines = list.map((p) => ({ p, n: toInt(got[p.id] ?? "") ?? 0 })).filter((x) => x.n > 0);
  const total = lines.reduce((n, x) => n + x.n, 0);
  const go = async () => {
    if (save.isPending || !lines.length) return;
    try {
      // Each line is taken off the form as it lands, so trying again never adds it twice.
      for (const { p, n } of lines) {
        await save.mutateAsync({ path: `products/${p.id}/stock`, method: "POST", body: { delta: n, reason: "delivery" } });
        setGot((g) => ({ ...g, [p.id]: "" }));
      }
      onClose();
    } catch { /* shown below */ }
  };
  return (
    <Sheet open onClose={onClose} label="Add a delivery">
      <Display size={28}>What came in</Display>
      <Input testID="delivery-find" autoFocus label="Scan a barcode or type a name" value={find} onChangeText={(v) => { setFind(v); setMiss(null); }} onSubmitEditing={enter} error={miss} hint="Enter adds one." />
      <View>{shown.map((p, i) => <SheetRow key={p.id} first={i === 0} left={String(p.stock)} title={p.name} right={<View style={{ width: 90, paddingVertical: 6 }}><Input testID={`delivery-${slugOf(p.name)}`} label="Came in" accessibilityLabel={`${p.name}, came in`} aria-labelledby={undefined} inputMode="numeric" value={got[p.id] ?? ""} onChangeText={(v) => setGot({ ...got, [p.id]: v.replace(/\D/g, "") })} /></View>} />)}</View>
      <ErrorNote error={save.error} />
      <Button testID="delivery-save" label={total ? `Add ${plural(total, "thing")} to the shelf` : "Add to the shelf"} busy={save.isPending} disabled={!total} onPress={() => { void go(); }} />
    </Sheet>
  );
}
