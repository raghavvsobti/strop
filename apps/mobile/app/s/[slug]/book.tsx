import * as Location from "expo-location";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { usePriceList } from "../../../src/api/customer";
import { ErrorLine, goBack, Mixed, useShop, Wait } from "../../../src/customer/bits";
import { useDraft } from "../../../src/state/draft";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { Body, Button, Display, Field, MoneyLine, Note, Num, Radio, Screen, Section, Segmented, TopBar } from "../../../src/ui/kit";

/** What, who and where. The time comes next. */
export default function PickService() {
  const { slug, salon, f, w } = useShop();
  const { services, staff, price, total, profile } = usePriceList(slug);
  const { draft, update } = useDraft();
  const { place, serviceIds, address } = draft;
  const list = services.data ?? [];
  const team = staff.data ?? [];
  const anyHome = team.some((s) => s.homeVisits);
  const picked = new Set(serviceIds);
  const chosen = list.filter((s) => picked.has(s.id));
  const needsMain = chosen.find((s) => s.kind === "addon" && !s.bookableAlone && !chosen.some((c) => c.kind === "main"));

  const offers = (id: string) => {
    const s = team.find((x) => x.id === id);
    return !!s && serviceIds.every((x) => s.serviceIds.includes(x)) && (place === "salon" || s.homeVisits);
  };
  // A barber who cannot do this visit must not stay chosen out of sight.
  useEffect(() => {
    if (staff.data && draft.staff !== "any" && !offers(draft.staff)) update({ staff: "any" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff.data, draft.staff, place, serviceIds.join()]);
  // A service taken off the list since last time cannot be booked again.
  useEffect(() => {
    if (services.data && serviceIds.some((id) => !services.data.some((s) => s.id === id))) update({ serviceIds: serviceIds.filter((id) => services.data.some((s) => s.id === id)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services.data]);

  const toggle = (id: string, kind: "main" | "addon") => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else {
      // One main service per visit. Extras stack.
      if (kind === "main") for (const s of list) if (s.kind === "main") next.delete(s.id);
      next.add(id);
    }
    update({ serviceIds: list.filter((s) => next.has(s.id)).map((s) => s.id), start: null });
  };
  const priceText = (id: string) => {
    const p = price(id, draft.staff, place);
    return p ? (p.min === p.max ? f.money(p.min, salon.currency) : w.from(f.money(p.min, salon.currency))) : "";
  };
  const sum = total(serviceIds, draft.staff, place);
  const sumText = sum ? (sum.min === sum.max ? f.money(sum.min, salon.currency) : w.from(f.money(sum.min, salon.currency))) : undefined;
  const homeReady = place === "salon" || (!!address && address.line1.trim().length >= 3 && (address.lat !== 0 || address.lng !== 0));
  const ready = chosen.length > 0 && !needsMain && homeReady;
  const fee = place === "home" && draft.staff !== "any" ? profile(draft.staff)?.homeVisits : null;

  return (
    <Screen
      header={<TopBar title={salon.name} onBack={goBack(`/s/${slug}`)} />}
      footer={<Button label={chosen.length ? w.pickTime : w.pickService} right={sumText} disabled={!ready} onPress={() => router.push(`/s/${slug}/time`)} testID="book-continue" />}
    >
      <Display testID="book-title">{place === "home" ? w.whereCome : w.whatDoing}</Display>
      {anyHome && <Segmented label={w.whereCome} items={[{ key: "salon", label: w.atSalon }, { key: "home", label: w.atMyPlace }]} value={place} onChange={(p) => update({ place: p, start: null })} />}
      {place === "home" && <HomeAddress />}
      <Wait q={services} rows={5}>
        {(all) => (all.length === 0 ? <Body tone="muted">{w.noService}</Body> : (
          <>
            <View accessibilityRole="radiogroup" accessibilityLabel={w.services}>
              {place === "home" && <Body size={18} weight="semi" accessibilityRole="header" style={{ marginBottom: 8 }}>{w.whatDoing}</Body>}
              {all.filter((s) => s.kind === "main").map((s, i) => <Pick key={s.id} first={i === 0} id={s.id} name={s.name} sub={w.min(price(s.id, draft.staff, place)?.durationMin ?? s.durationMin)} right={priceText(s.id)} on={picked.has(s.id)} onPress={() => toggle(s.id, "main")} />)}
            </View>
            {all.some((s) => s.kind === "addon") && (
              <Section title={w.add}>
                <View>{all.filter((s) => s.kind === "addon").map((s, i) => <Pick key={s.id} square first={i === 0} id={s.id} name={s.name} sub={w.min(price(s.id, draft.staff, place)?.durationMin ?? s.durationMin)} right={chosen.some((c) => c.kind === "main") ? `+${priceText(s.id)}` : priceText(s.id)} on={picked.has(s.id)} onPress={() => toggle(s.id, "addon")} />)}</View>
                {needsMain && <Body size={15} tone="alert" accessibilityRole="alert">{w.needsMain(needsMain.name)}</Body>}
              </Section>
            )}
          </>
        ))}
      </Wait>
      <Section title={w.who}>
        <Wait q={staff} rows={1} height={76}>
          {(people) => (
            <View accessibilityRole="radiogroup" accessibilityLabel={w.who} style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Person mark="?" name={w.any} on={draft.staff === "any"} onPress={() => update({ staff: "any", start: null })} testID="who-any" />
              {people.filter((s) => place === "salon" || s.homeVisits).map((s) => <Person key={s.id} mark={s.name.charAt(0).toUpperCase()} name={s.name} off={!offers(s.id)} offWord={w.doesNotOffer} on={draft.staff === s.id} onPress={() => update({ staff: s.id, start: null })} testID={`who-${s.id}`} />)}
            </View>
          )}
        </Wait>
      </Section>
      {place === "home" && chosen.length > 0 && (
        <View>
          {fee && <><MoneyLine label={chosen.map((c) => c.name).join(" + ")} value={f.money((sum?.min ?? 0) - fee.calloutFeeMinor, salon.currency)} /><MoneyLine label={w.callout} value={f.money(fee.calloutFeeMinor, salon.currency)} /></>}
          {sum && <MoneyLine strong label={w.total} value={sumText!} />}
          <View style={{ height: 10 }} />
          <Note>{w.answersIn}</Note>
        </View>
      )}
    </Screen>
  );
}

function Pick({ id, name, sub, right, on, onPress, square, first }: { id: string; name: string; sub: string; right: string; on: boolean; onPress: () => void; square?: boolean; first?: boolean }) {
  const t = useTheme();
  return (
    <Pressable testID={`service-${id}`} accessibilityRole={square ? "checkbox" : "radio"} aria-checked={on} accessibilityLabel={`${name}, ${sub}, ${right}`} onPress={onPress}
      style={{ minHeight: 60, paddingHorizontal: 10, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: 1, borderTopWidth: first ? 1 : 0, borderColor: t.line, backgroundColor: on ? t.surface : "transparent" }}>
      <Radio on={on} square={square} />
      <View style={{ flex: 1, minWidth: 0 }}><Body weight="semi">{name}</Body><Body size={14} tone="muted">{sub}</Body></View>
      <Mixed>{right}</Mixed>
    </Pressable>
  );
}

function Person({ mark, name, on, off, offWord, onPress, testID }: { mark: string; name: string; on: boolean; off?: boolean; offWord?: string; onPress: () => void; testID: string }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="radio" aria-checked={on} aria-disabled={!!off} accessibilityLabel={off ? `${name}. ${offWord}` : name} disabled={off} onPress={onPress}
      style={{ flexGrow: 1, flexBasis: 62, maxWidth: 110, minHeight: 76, paddingHorizontal: 4, paddingVertical: 8, alignItems: "center", justifyContent: "center", gap: 2, borderRadius: Math.min(t.radius, 20), backgroundColor: on ? t.accent : t.raised, opacity: off ? 0.4 : 1 }}>
      <Num size={28} tone={on ? "onAccent" : "ink"}>{mark}</Num>
      <Body size={14} weight="semi" tone={on ? "onAccent" : "ink"} numberOfLines={1}>{name}</Body>
    </Pressable>
  );
}

/** The address, and the place on the map: the map place decides who can come, the words get him to the door. */
function HomeAddress() {
  const { w } = useShop();
  const { draft, update } = useDraft();
  const a = draft.address;
  const placed = !!a && (a.lat !== 0 || a.lng !== 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const set = (p: Partial<NonNullable<typeof a>>) => update({ address: { line1: "", lat: 0, lng: 0, ...a, ...p }, start: null });
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const here = () => run(async () => {
    const ok = await Location.requestForegroundPermissionsAsync();
    if (ok.status !== "granted") throw new Error(w.locationDenied);
    let pos;
    try {
      pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    } catch {
      throw new Error(w.locationDenied);
    }
    set({ lat: pos.coords.latitude, lng: pos.coords.longitude });
  });
  // Phones can look an address up. Browsers cannot, so there the button is not shown.
  const find = () => run(async () => {
    const hit = (await Location.geocodeAsync(a?.line1 ?? ""))[0];
    if (!hit) throw new Error(w.notFound);
    set({ lat: hit.latitude, lng: hit.longitude });
  });
  return (
    <View style={{ gap: 18 }}>
      <Field testID="home-address" label={w.address} value={a?.line1 ?? ""} onChangeText={(line1) => set(Platform.OS === "web" ? { line1 } : { line1, lat: 0, lng: 0 })} placeholder={w.addressHint} autoComplete="street-address" maxLength={200} />
      <Field testID="home-door" label={w.forDoor} hint={w.doorHint} value={a?.notes ?? ""} onChangeText={(notes) => set({ notes })} maxLength={500} />
      <View style={{ gap: 8 }}>
        {Platform.OS !== "web" && <Button kind="line" label={w.findPlace} icon="search" disabled={(a?.line1.trim().length ?? 0) < 5} busy={busy} onPress={() => { void find(); }} testID="home-find" />}
        <Button kind="line" icon={placed ? "check" : "pin"} label={placed ? w.locationSet : w.useLocation} busy={busy} onPress={() => { void here(); }} testID="home-locate" />
        {!placed && <Body size={14} tone="muted">{w.locationWhy}</Body>}
        {error instanceof Error ? <Body size={15} weight="medium" tone="alert" accessibilityRole="alert">{error.message}</Body> : <ErrorLine error={error} />}
      </View>
    </View>
  );
}
