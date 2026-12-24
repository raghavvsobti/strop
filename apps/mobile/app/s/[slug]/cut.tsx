import type { Cut } from "@strop/domain";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useCuts, usePriceList, useVisit } from "../../../src/api/customer";
import { useSignedIn } from "../../../src/api/hooks";
import { goBack, Nothing, signIn, useShare, useShop, Wait } from "../../../src/customer/bits";
import { useDraft } from "../../../src/state/draft";
import { inZone } from "../../../src/state/time";
import { Body, Button, CutComb, Display, LinkText, MoneyLine, Num, RowArrow, Screen, Section, SheetRow, TopBar } from "../../../src/ui/kit";

/** The saved cut: lengths any barber can repeat. */
export default function CutCard() {
  const { slug, w } = useShop();
  const signedIn = useSignedIn();
  const q = useCuts(slug);
  const [open, setOpen] = useState<string | null>(null);
  const back = goBack(`/s/${slug}`);
  if (!signedIn) return <Screen header={<TopBar title={w.yourCut} onBack={back} />}><Display>{w.yourCut}</Display><Body tone="muted">{w.signInText}</Body><Button label={w.signIn} onPress={() => signIn(`/s/${slug}/cut`)} testID="cut-sign-in" /></Screen>;
  const cut = q.data?.find((c) => c.id === open) ?? q.data?.[0];
  if (!cut) return <Screen header={<TopBar title={w.yourCut} onBack={back} />}><Wait q={q}>{() => <Nothing title={w.noCut} text={w.noCutText} />}</Wait></Screen>;
  return <Card key={cut.id} cut={cut} all={q.data!} pick={setOpen} back={back} />;
}

function Card({ cut, all, pick, back }: { cut: Cut; all: Cut[]; pick: (id: string) => void; back: () => void }) {
  const { slug, salon, zone, f, w } = useShop();
  const { share, note } = useShare();
  const { reset, update } = useDraft();
  const visit = useVisit(slug, cut.appointmentId ?? "").data;
  const { total } = usePriceList(slug);
  const ids = visit?.items.map((i) => i.serviceId) ?? [];
  const price = total(ids, cut.staff.id);
  const sides = cut.sidesFromMm === cut.sidesToMm ? String(cut.sidesToMm) : w.range(String(cut.sidesFromMm), String(cut.sidesToMm));
  const rows = [[w.neck, w.mm(String(cut.neckMm))], [w.sides, w.mm(sides)], [w.top, w.mm(String(cut.topMm))], ...(cut.beardMm !== null ? [[w.beard, w.mm(String(cut.beardMm))]] : [])] as [string, string][];
  const text = [cut.title || w.yourCut, ...rows.map(([a, b]) => `${a}: ${b}`), cut.note, w.savedBy(cut.staff.name, f.dayMonth(cut.at)), salon.name].filter(Boolean).join("\n");
  return (
    <Screen header={<TopBar title={w.yourCut} onBack={back} right={<LinkText label={w.share} onPress={() => { void share(text); }} testID="cut-share" />} />}
      footer={<Button label={w.bookCut} right={price ? f.money(price.min, salon.currency) : undefined} testID="cut-book" onPress={() => { reset(); update({ serviceIds: ids, staff: cut.staff.id }); router.push(ids.length ? `/s/${slug}/time` : `/s/${slug}/book`); }} />}>
      <View style={{ gap: 6 }}><Display testID="cut-title">{f.iso(cut.title) || w.yourCut}</Display><Body tone="muted">{w.savedBy(cut.staff.name, f.dayMonth(cut.at))}</Body></View>
      {note}
      <CutComb cut={cut} />
      <View>{rows.map(([a, b]) => <MoneyLine key={a} label={a} value={b} />)}</View>
      {!!cut.note && <Body size={17}>{f.iso(cut.note)}</Body>}
      {all.length > 1 && (
        <Section title={w.olderCuts}>
          <View>{all.filter((c) => c.id !== cut.id).map((c, i) => <SheetRow key={c.id} first={i === 0} lead={80} testID={`cut-${c.id}`} left={<View style={{ alignItems: "flex-start" }}><Num>{String(inZone(c.at, zone).day)}</Num><Num size={f.rtl ? 15 : 21}>{f.names.monthsShort[inZone(c.at, zone).month - 1]}</Num></View>} title={c.title || w.yourCut} sub={c.staff.name} right={<RowArrow />} onPress={() => pick(c.id)} />)}</View>
        </Section>
      )}
    </Screen>
  );
}
