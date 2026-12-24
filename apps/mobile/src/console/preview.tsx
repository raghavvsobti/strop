import type { LayoutName } from "@strop/domain";
import type { ReactNode } from "react";
import { View } from "react-native";
import { useServices, useStaff } from "../api/hooks";
import { useProfiles } from "../api/console";
import { money, openStatus } from "../state/time";
import { ThemeProvider, useTheme } from "../theme/ThemeProvider";
import { type Theme } from "../theme/tokens";
import { Body, CutMark, Display, Hairline, Initial, Num, SheetRow } from "../ui/kit";
import { useConsole } from "./frame";

/** The booking app in a phone, drawn with the draft theme and the salon's own services and barbers. Nothing in it can be pressed. */
export function PhonePreview({ theme, layout }: { theme: Theme; layout: LayoutName }) {
  const t = useTheme();
  return (
    <View testID="look-preview" pointerEvents="none" accessible accessibilityLabel={`Preview: ${theme.label}, ${layout} layout`} style={{ width: "100%", maxWidth: 390, alignSelf: "center", borderWidth: 8, borderColor: t.ink, borderRadius: 40, overflow: "hidden" }}>
      <ThemeProvider theme={theme}><Home layout={layout} /></ThemeProvider>
    </View>
  );
}

const Block = ({ label, right }: { label: string; right?: string }) => {
  const t = useTheme();
  return <View style={{ minHeight: 56, borderRadius: Math.min(t.radius, 28), backgroundColor: t.accent, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: right ? "space-between" : "center", gap: 12 }}><Body size={17} weight="semi" tone="onAccent" style={{ flexShrink: 1 }}>{label}</Body>{right && <Num size={22} tone="onAccent">{right}</Num>}</View>;
};

function Home({ layout }: { layout: LayoutName }) {
  const t = useTheme();
  const { slug, salon, currency, zone } = useConsole();
  const services = useServices(slug).data ?? [];
  const staff = useStaff(slug).data ?? [];
  const main = services.filter((s) => s.kind === "main");
  const first = main[0] ?? services[0];
  // The offer names a barber, so it carries his own price.
  const his = useProfiles(slug, staff[0] ? [staff[0].id] : [])[0]?.data;
  const offer = first && (his?.services.find((s) => s.id === first.id)?.priceMinor ?? first.priceMinor);
  const price = (v: number) => money(v, currency);
  const status = openStatus(salon.openingHours, zone).label;
  const head = <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 }}><Display size={22} accessibilityRole="text" style={{ flexShrink: 1 }}>{salon.name}</Display><Body size={14} tone="muted">{status}</Body></View>;
  const none = !services.length && <Body tone="muted">Your services show here once you add them.</Body>;
  const list = (n: number) => <View>{services.slice(0, n).map((s, i) => <SheetRow key={s.id} first={i === 0} left={String(s.durationMin)} title={s.name} sub="minutes" right={price(s.priceMinor)} />)}</View>;
  const chairs = (n: number) => <View>{staff.slice(0, n).map((s, i) => <SheetRow key={s.id} first={i === 0} left={<Initial name={s.name} size={44} />} title={s.name} sub={s.bio || undefined} right={s.rating ? s.rating.average.toFixed(1) : undefined} />)}</View>;
  const body: Record<LayoutName, ReactNode> = {
    regular: <>{head}
      <View style={{ backgroundColor: t.accent, borderRadius: Math.min(t.radius, 24), padding: 20, gap: 18 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}><View style={{ flexShrink: 1 }}><Body weight="semi" tone="onAccent">Same as last time?</Body><Body tone="onAccent">{first?.name ?? "The usual"}{staff[0] ? ` with ${staff[0].name}` : ""}</Body></View>{offer !== undefined && <Num size={26} tone="onAccent">{price(offer)}</Num>}</View>
        <View style={{ minHeight: 52, borderRadius: Math.min(t.radius, 26), backgroundColor: t.onAccent, alignItems: "center", justifyContent: "center" }}><Body size={17} weight="semi" tone="accent">Book it</Body></View>
      </View>
      <Body size={18} weight="semi">Something else</Body>{none || list(4)}</>,
    chairs: <>{head}<Display size={36} accessibilityRole="text">Who cuts it?</Display>{staff.length ? chairs(5) : <Body tone="muted">Your barbers show here once you add them.</Body>}</>,
    board: <>{head}<Display size={30} accessibilityRole="text">Free chairs</Display>
      {staff.slice(0, 5).map((s) => <View key={s.id} style={{ backgroundColor: t.surface, borderRadius: Math.min(t.radius, 20), padding: 14, flexDirection: "row", alignItems: "center", gap: 12 }}><Initial name={s.name} on /><Body size={18} weight="semi" style={{ flex: 1 }}>{s.name}</Body><Body tone="muted">Next free time</Body></View>)}</>,
    poster: <>{head}<View style={{ flex: 1 }} />{staff[0] && <Body size={18} tone="muted">With {staff[0].name}</Body>}<Display size={60} accessibilityRole="text">{first?.name ?? salon.name}</Display>{offer !== undefined && <Num size={96}>{price(offer)}</Num>}<Block label="Pick a time" /></>,
    menu: <><View style={{ alignItems: "center", gap: 6 }}><Display size={44} accessibilityRole="text" style={{ textAlign: "center" }}>{salon.name}</Display><Body tone="muted">{status}</Body></View><Block label={first ? `Book ${first.name}` : "Book"} right={first && price(first.priceMinor)} />{none || list(6)}</>,
  };
  return (
    <View style={{ height: 740, backgroundColor: t.ground }}>
      <View style={{ flex: 1, padding: 22, paddingTop: 44, gap: 20, overflow: "hidden" }}>{body[layout]}</View>
      <Hairline />
      <View style={{ flexDirection: "row", paddingBottom: 14, backgroundColor: t.ground }}>{["Home", "Visits", "Account"].map((l, i) => <View key={l} style={{ flex: 1, minHeight: 54, alignItems: "center", justifyContent: "center", gap: 5 }}><View style={{ height: 12 }}>{i === 0 && <CutMark />}</View><Body size={14} weight={i ? "regular" : "semi"} tone={i ? "muted" : "ink"}>{l}</Body></View>)}</View>
    </View>
  );
}
