import type { DaySheet } from "@strop/domain";
import { View } from "react-native";
import { Body, Initial, MoneyLine, SheetRow, TotalLine } from "../ui/kit";
import { difference, METHOD, sheetDifference } from "./common";

type Fmt = (minor: number) => string;

/** What each barber gets, and what stays. */
export function WhoGets({ s, fmt }: { s: DaySheet; fmt: Fmt }) {
  const people = s.staff.filter((x) => x.visits > 0 || x.getsMinor !== 0);
  return (
    <>
      {people.length === 0 ? <Body tone="muted">Nobody worked a paid visit this day.</Body> : (
        <View>{people.map((x, i) => (
          <SheetRow key={x.staffId} first={i === 0} minHeight={70} testID={`gets-${x.staffId}`} left={<Initial name={x.name} size={40} />} title={x.name}
            sub={[x.deal === "share" ? `${x.dealLabel} of ${fmt(x.servicesMinor)}` : `${x.deal === "rent" ? "Rents the chair" : "Day wage"}, services ${fmt(x.servicesMinor)}`, x.tipsMinor > 0 && `plus ${fmt(x.tipsMinor)} tips`, x.productShareMinor > 0 && `${fmt(x.productShareMinor)} from products`].filter(Boolean).join(", ")} right={fmt(x.getsMinor)} />
        ))}</View>
      )}
      <View>
        <MoneyLine strong label="Team" value={fmt(s.teamGetsMinor)} testID="gets-team" />
        <MoneyLine strong label={s.salonKeepsMinor < 0 ? "Salon pays in" : "Salon keeps"} value={fmt(Math.abs(s.salonKeepsMinor))} testID="gets-salon" />
      </View>
    </>
  );
}

/** Where the money came from, the total, and how it came in. `diff` is the drawer against the sheet. */
export function Figures({ s, fmt, diff, size = 60 }: { s: DaySheet; fmt: Fmt; diff?: number; size?: number }) {
  const d = difference(diff ?? sheetDifference(s), fmt);
  const cash = s.byMethod.some((m) => m.method === "cash");
  const gift = s.byMethod.find((m) => m.method === "gift_card")?.amountMinor ?? 0;
  const drawer = d ? `Drawer ${d}` : "Drawer agrees";
  return (
    <>
      <View>
        <MoneyLine label="Services" value={fmt(s.servicesMinor)} />
        {s.discountsMinor > 0 && <MoneyLine label="Discounts" value={`-${fmt(s.discountsMinor)}`} />}
        <MoneyLine label="Tips" value={fmt(s.tipsMinor)} />
        {s.productsMinor > 0 && <MoneyLine label="Products" value={fmt(s.productsMinor)} />}
        {s.packsAndGiftsMinor > 0 && <MoneyLine label="Packs and gift cards" value={fmt(s.packsAndGiftsMinor)} />}
        {gift > 0 && <MoneyLine label="Paid by gift card" sub="Came in when the card was sold" value={`-${fmt(gift)}`} />}
        {s.refundsMinor > 0 && <MoneyLine label="Given back" value={`-${fmt(s.refundsMinor)}`} />}
      </View>
      <TotalLine label="Taken" value={fmt(s.takenMinor)} size={size} testID="sheet-taken" />
      <View>
        {s.byMethod.filter((m) => m.method !== "gift_card").map((m) => <MoneyLine key={m.method} label={METHOD[m.method]} sub={m.method === "cash" ? drawer : undefined} value={fmt(m.amountMinor)} />)}
        {!cash && <MoneyLine label="Cash" sub={drawer} value={fmt(0)} />}
        <MoneyLine label="No-shows" value={String(s.noShows)} />
      </View>
    </>
  );
}
