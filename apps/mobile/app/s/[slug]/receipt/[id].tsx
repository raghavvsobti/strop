import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { ApiError } from "../../../../src/api/client";
import { useReceipt, useVisit } from "../../../../src/api/customer";
import { goBack, Mixed, useShare, useShop, Wait } from "../../../../src/customer/bits";
import { useDraft } from "../../../../src/state/draft";
import { Body, Button, Display, MoneyLine, Panel, Screen, Tally, TopBar, TotalLine } from "../../../../src/ui/kit";

export default function ReceiptScreen() {
  const { slug, f, w } = useShop();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useReceipt(slug, id);
  const visit = useVisit(slug, id).data;
  const { reset, update } = useDraft();
  const { share, note } = useShare();
  const back = goBack(`/s/${slug}/visits`);
  if (q.error instanceof ApiError && q.error.status >= 400 && q.error.status < 500) return <Screen header={<TopBar title={w.receipt} onBack={back} />}><Body tone="muted">{w.noReceipt}</Body></Screen>;
  const r = q.data;
  if (!r) return <Screen header={<TopBar title={w.receipt} onBack={back} />}><Wait q={q} rows={6}>{() => null}</Wait></Screen>;

  const m = (n: number) => f.money(n, r.currency);
  // A paper that must be read by both: Arabic with the English under it.
  const both = f.language === "ar";
  const methods = [...new Set(r.tenders.map((x) => x.method))];
  const paid = w.paidBy(w.methods[methods.length === 1 ? methods[0]! : methods.length ? "mixed" : "other"]!);
  const label = (l: (typeof r.lines)[number]) => w.line[l.kind] ?? l.label;
  const count = r.visitNo > 0 ? ((r.visitNo - 1) % 5) + 1 : 0;
  const text = [r.salon.name, r.salon.address, f.list(f.date(r.at), f.clockM(r.at)), ...r.lines.map((l) => `${label(l)}  ${m(l.amountMinor)}`), `${paid}  ${m(r.totalMinor)}`, ...(r.tax && r.tax.amountMinor > 0 ? [`${w.taxIn(r.tax.label, r.tax.percent)}  ${m(r.tax.amountMinor)}`] : []), w.receiptNo(r.number)].filter(Boolean).join("\n");
  const again = () => {
    reset();
    if (visit) update({ serviceIds: visit.items.map((i) => i.serviceId), staff: visit.staff.id });
    router.push(visit ? `/s/${slug}/time` : `/s/${slug}/book`);
  };
  return (
    <Screen header={<TopBar title={w.receipt} onBack={back} />} footer={<><Button label={w.bookNext} onPress={again} testID="receipt-next" /><Button kind="line" label={w.shareReceipt} onPress={() => { void share(text); }} testID="receipt-share" />{note}</>}>
      <Panel style={{ padding: 22 }}>
        <View style={{ gap: 2 }}>
          <Display size={26} accessibilityRole="text">{f.iso(r.salon.name)}</Display>
          {both && r.tax && <View><Body size={14}>{w.simplified}</Body><Body size={14}>Simplified tax invoice</Body></View>}
          {!!r.salon.address && <Body size={15} tone="muted">{f.iso(r.salon.address)}</Body>}
          <Body size={15} tone="muted">{f.list(f.date(r.at), f.clockM(r.at))}</Body>
          {r.tax && !!r.tax.number && <Body size={14} tone="muted">{`${w.taxNo}: ${r.tax.number}`}</Body>}
        </View>
        {count > 0 && <Tally count={count} height={44} />}
        <View>
          {r.lines.map((l, i) => <MoneyLine key={i} label={label(l)} sub={l.kind === "service" ? r.staffName : both && w.line[l.kind] ? l.label : undefined} value={m(l.amountMinor)} />)}
          {r.refundedMinor > 0 && <MoneyLine tone="alert" label={w.refunded} value={m(-r.refundedMinor)} />}
        </View>
        <TotalLine label={both ? `${paid} Paid` : paid} value={m(r.totalMinor)} testID="receipt-total" />
        {r.tenders.length > 1 && <View>{r.tenders.map((x, i) => <MoneyLine key={i} label={w.methods[x.method]!} value={m(x.amountMinor)} />)}</View>}
        {r.tax && r.tax.amountMinor > 0 && <MoneyLine label={w.taxIn(r.tax.label, r.tax.percent)} sub={both ? `${r.tax.label} ${r.tax.percent}%` : undefined} value={m(r.tax.amountMinor)} />}
        <Mixed size={16} tone="muted">{w.receiptNo(r.number)}</Mixed>
      </Panel>
      {r.visitNo > 0 && <Body tone="muted">{`${w.visitNo(r.visitNo)} ${w.moreCloses(5 - count)}`}</Body>}
    </Screen>
  );
}
