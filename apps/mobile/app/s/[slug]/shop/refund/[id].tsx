import type { Receipt } from "@strop/domain";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { MONEY, useReceipt, useShopWrite } from "../../../../../src/api/shop";
import { goBack, METHOD, parseAmount, PayWith, type Shop, ShopGate } from "../../../../../src/shop/common";
import { inZone } from "../../../../../src/state/time";
import { Body, Button, Display, ErrorNote, Field, Load, Note, Num, Radio, Screen, Section, Segmented, SheetRow, TopBar, TotalLine } from "../../../../../src/ui/kit";

export default function Refund() {
  const { slug, id } = useLocalSearchParams<{ slug: string; id: string }>();
  return <ShopGate slug={slug} path={`shop/refund/${id}`} need="refunds">{(shop) => <RefundPage shop={shop} id={id} />}</ShopGate>;
}

type Back = "cash" | "card" | "transfer" | "other" | "gift_card";
const BACK: Back[] = ["cash", "card", "transfer", "other"];

function RefundPage({ shop, id }: { shop: Shop; id: string }) {
  const q = useReceipt(shop.slug, id);
  if (q.data) return <Form shop={shop} id={id} r={q.data} />;
  return <Screen header={<TopBar onBack={() => goBack(shop.slug)} />}><Display>Give money back</Display><Load q={q}>{() => null}</Load></Screen>;
}

function Form({ shop, id, r }: { shop: Shop; id: string; r: Receipt }) {
  const left = Math.max(0, r.totalMinor - r.refundedMinor);
  const paidWith = r.tenders[0]?.method;
  // Money from a gift card goes back onto the card. The server holds the limits.
  const ways = r.tenders.some((t) => t.method === "gift_card") ? [...BACK, "gift_card" as const] : BACK;
  const [part, setPart] = useState<"all" | "part">("all");
  const [typed, setTyped] = useState("");
  const [bearer, setBearer] = useState<"both" | "salon">("both");
  const [method, setMethod] = useState<Back>(paidWith ?? "cash");
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<{ gave: number; r: Receipt } | null>(null);
  const send = useShopWrite<Receipt>(shop.slug, MONEY);
  const amount = part === "all" ? left : (parseAmount(typed, shop.currency) ?? 0);
  const tooMuch = amount > left;
  const fmt = shop.money;
  if (done) {
    return (
      <Screen header={<TopBar close onBack={() => goBack(shop.slug)} title={`Receipt ${r.number}`} />} footer={<Button testID="refund-done" label="Done" onPress={() => goBack(shop.slug)} />}>
        <Display>{`${fmt(done.gave)} given back`}</Display>
        <TotalLine label="Still paid" value={fmt(Math.max(0, done.r.totalMinor - done.r.refundedMinor))} />
        {method === "gift_card" && <Body tone="muted">It is back on their gift card.</Body>}
        {method !== "cash" && method !== "gift_card" && <Note>{`Closeout wrote it down. Send the money itself ${method === "card" ? "from your card machine" : "the way it was paid"}.`}</Note>}
        {method === "cash" && <Body tone="muted">Take it from the drawer now. The count at the end of the day expects it.</Body>}
      </Screen>
    );
  }
  return (
    <Screen
      header={<TopBar onBack={() => goBack(shop.slug)} title={`Receipt ${r.number}`} />}
      footer={left > 0 ? <>
        <ErrorNote error={send.error} />
        <Button testID="refund-send" label={amount > 0 && !tooMuch ? `Refund ${fmt(amount)}` : "Refund"} busy={send.isPending} disabled={amount <= 0 || tooMuch || reason.trim().length < 3}
          onPress={() => send.mutate({ path: "refunds", body: { appointmentId: id, amountMinor: amount, bearer, method, reason: reason.trim() } }, { onSuccess: (x) => setDone({ gave: amount, r: x }) })} />
      </> : undefined}
    >
      <Display>Give money back</Display>
      <SheetRow first left={inZone(r.at, shop.zone).toFormat("d LLL")} title={r.customerName} sub={`${r.lines.filter((l) => l.kind === "service").map((l) => l.label).join(" + ") || "Visit"} with ${r.staffName}, ${r.tenders.map((t) => METHOD[t.method].toLowerCase()).join(" and ")}`} right={fmt(r.totalMinor)} />
      {left === 0 ? <Note>{r.totalMinor === 0 ? "Nothing was paid for this visit." : "All of it was given back already."}</Note> : (
        <>
          <Segmented label="How much" items={[{ key: "all", label: "All of it" }, { key: "part", label: "Part" }]} value={part} onChange={setPart} />
          <View style={{ gap: 6 }}>
            {part === "part" && <Field testID="refund-amount" label="Amount" value={typed} onChangeText={setTyped} keyboardType="decimal-pad" autoFocus size={28} maxLength={10} error={tooMuch ? `At most ${fmt(left)}` : typed && parseAmount(typed, shop.currency) === null ? "Write an amount, like 20" : null} />}
            <Num size={88} adjustsFontSizeToFit>{fmt(amount)}</Num>
            <Body size={15} tone="muted">{`${tooMuch ? `Only ${fmt(left)} is left to give back` : `Leaves ${fmt(left - amount)} paid`}${r.refundedMinor > 0 ? `. ${fmt(r.refundedMinor)} went back before` : ""}`}</Body>
          </View>
          <Section title="Whose share pays?">
            <View>
              <SheetRow first role="radio" testID="refund-both" selected={bearer === "both"} left="Both" title={`Salon and ${r.staffName}`} sub={`Each gives back the share they got. ${r.staffName}'s next payout drops.`} right={<Radio on={bearer === "both"} />} onPress={() => setBearer("both")} />
              <SheetRow role="radio" testID="refund-salon" selected={bearer === "salon"} left="Salon" title="The salon only" sub={`${r.staffName} keeps the full share`} right={<Radio on={bearer === "salon"} />} onPress={() => setBearer("salon")} />
            </View>
          </Section>
          <Section title="How it goes back"><PayWith methods={ways} value={method} onChange={setMethod} /></Section>
          <Field testID="refund-reason" label="Reason, for your books" value={reason} onChangeText={setReason} maxLength={200} placeholder="Say what happened" />
        </>
      )}
    </Screen>
  );
}
