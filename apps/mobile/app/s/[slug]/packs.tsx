import { View } from "react-native";
import { useMyPacks, usePacks } from "../../../src/api/customer";
import { BigTime, goBack, Nothing, useShop, Wait } from "../../../src/customer/bits";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { Body, Display, Note, Screen, Section, SheetRow, Tally, TopBar } from "../../../src/ui/kit";

/** Prepaid visits. They are sold at the shop, so this page informs and counts, it does not take money. */
export default function Packs() {
  const { slug, salon, f, w } = useShop();
  const t = useTheme();
  const q = usePacks(slug);
  const mine = useMyPacks(slug).data ?? [];
  const m = (n: number) => f.money(n, salon.currency);
  return (
    <Screen header={<TopBar title={salon.name} onBack={goBack(`/s/${slug}`)} />}>
      <Display>{w.comeOften}</Display>
      {mine.length > 0 && (
        <Section title={w.yourPacks}>
          <View>{mine.map((p, i) => <SheetRow key={p.id} first={i === 0} testID={`my-pack-${p.id}`} minHeight={76} lead={8} title={p.name} sub={`${w.leftOf(p.left, p.visits)}. ${w.useBy(f.dayMonth(p.expiresAt))}`} right={<Tally count={p.left} of={Math.min(p.visits, 10)} height={28} gap={6} />} />)}</View>
        </Section>
      )}
      <Wait q={q} rows={2} height={150}>
        {(packs) => packs.length === 0 ? <Nothing title={w.noPacks} text={w.noPacksText} /> : (
          <>
            <View style={{ gap: 14 }}>
              {packs.map((p) => {
                const each = Math.round(p.priceMinor / p.visits), one = Math.round(p.insteadOfMinor / p.visits);
                return (
                  <View key={p.id} testID={`pack-${p.id}`} style={{ borderWidth: 1.5, borderColor: t.line, borderRadius: Math.min(t.radius, 24), backgroundColor: t.surface, padding: 20, gap: 8 }}>
                    <Display size={24} accessibilityRole="header">{p.name}</Display>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", columnGap: 14 }}><BigTime size={62}>{m(p.priceMinor)}</BigTime><Body size={15} tone="muted" style={{ flexShrink: 1, paddingBottom: 6 }}>{w.once(p.validDays)}</Body></View>
                    <Body size={15} weight="semi">{`${f.iso(`${p.visits} x ${p.serviceName}`)}. ${one > each ? w.each(m(each), m(one)) : w.eachOnly(m(each))}`}</Body>
                  </View>
                );
              })}
            </View>
            <Note>{w.buyAtShop}</Note>
          </>
        )}
      </Wait>
      <Body size={15} tone="muted">{w.giftAtShop}</Body>
    </Screen>
  );
}
