import type { MyChair } from "@strop/domain";
import * as Location from "expo-location";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useSend } from "../../../../src/api/chair";
import { useSalon, useStaffProfile } from "../../../../src/api/hooks";
import { fromMin, hm, moneyText, parseMoney, toMin, WEEK_LONG } from "../../../../src/chair/logic";
import { SmallLink, useBack, useSlug, WithChair } from "../../../../src/chair/parts";
import { money } from "../../../../src/state/time";
import { Body, Button, Display, ErrorNote, Field, Load, Note, Screen, Section, Segmented, Sheet, SheetRow, Stepper, Toggle, TopBar } from "../../../../src/ui/kit";

export default function Rates() {
  return <WithChair>{(chair) => <Page chair={chair} />}</WithChair>;
}
type Home = NonNullable<MyChair["home"]>;
type Service = { id: string; name: string; kind: "main" | "addon"; durationMin: number; priceMinor: number; homePriceMinor: number | null };

function Page({ chair }: { chair: MyChair }) {
  const slug = useSlug();
  const back = useBack(slug);
  const salon = useSalon(slug).data!;
  const solo = salon.kind === "solo";
  const [tab, setTab] = useState<"chair" | "home">(solo ? "chair" : "home");
  const profile = useStaffProfile(slug, chair.staffId);
  const [price, setPrice] = useState<Service | null>(null);
  const cur = salon.currency;
  return (
    <Screen header={<TopBar onBack={back} title={salon.name} />}>
      <Display>{solo ? "Your rates" : "Home visits"}</Display>
      <Segmented label="Where" value={tab} onChange={setTab} items={[{ key: "chair", label: "My chair" }, { key: "home", label: "Home visits" }]} />
      <Load q={profile}>{(p) => (
        <Section title="Prices" action={solo ? <SmallLink testID="rates-services" label="All services" onPress={() => router.push(`/s/${slug}/admin/services` as never)} /> : undefined}>
          <View>{p.services.map((s, i) => (
            <SheetRow key={s.id} testID={`rate-${i}`} first={i === 0} left={String(s.durationMin)} title={s.kind === "addon" ? `${s.name}, add-on` : s.name} sub={tab === "home" && s.homePriceMinor === null ? "Same as in the chair" : ""}
              right={money(tab === "home" ? s.homePriceMinor ?? s.priceMinor : s.priceMinor, cur)} onPress={solo ? () => setPrice(s) : undefined} />
          ))}</View>
          <Body size={14} tone="muted">{solo ? "Tap a price to change it." : "The owner sets the prices."}</Body>
        </Section>
      )}</Load>
      {tab === "home" && <HomeForm chair={chair} solo={solo} cur={cur} slug={slug} openingHours={salon.openingHours} />}
      {solo && <Note>You keep all of it. {salon.name.replace(/\.$/, "")} takes no share.</Note>}
      <Sheet open={!!price} onClose={() => setPrice(null)} label="Change a price">{price && <PriceForm key={price.id + tab} slug={slug} staffId={chair.staffId} s={price} place={tab === "home" ? "home" : null} cur={cur} onClose={() => setPrice(null)} />}</Sheet>
    </Screen>
  );
}

function PriceForm({ slug, staffId, s, place, cur, onClose }: { slug: string; staffId: string; s: Service; place: "home" | null; cur: string; onClose: () => void }) {
  const send = useSend(slug, ["profile", "services", "staff", "manage-services"]);
  const [text, setText] = useState(moneyText(place === "home" ? s.homePriceMinor ?? s.priceMinor : s.priceMinor, cur));
  const v = parseMoney(text, cur);
  const save = (priceMinor: number | null) => send.mutate({ path: "manage/rates", method: "PUT", body: { staffId, serviceId: s.id, place, priceMinor } }, { onSuccess: onClose });
  return (
    <>
      <Display size={28}>{s.name}{place === "home" ? " at home" : ""}</Display>
      <Field testID="rate-price" label={`Price in ${cur}`} value={text} onChangeText={setText} keyboardType="decimal-pad" size={30} autoFocus error={v === null ? "Type an amount, like 60" : null} hint="Visits already booked keep their price." />
      <ErrorNote error={send.error} />
      <Button testID="rate-save" label="Save the price" busy={send.isPending} disabled={v === null} onPress={() => save(v!)} />
      {place === "home" && s.homePriceMinor !== null && <Button kind="line" testID="rate-same" label="Same as in the chair" disabled={send.isPending} onPress={() => save(null)} />}
    </>
  );
}

function HomeForm({ chair, solo, cur, slug, openingHours }: { chair: MyChair; solo: boolean; cur: string; slug: string; openingHours: { weekday: number; opens: string; closes: string }[] }) {
  const send = useSend<MyChair>(slug, ["my-chair", "staff", "profile"]);
  const h = chair.home;
  const [on, setOn] = useState(h?.enabled ?? false);
  const [km, setKm] = useState(h?.radiusKm ?? 5);
  const [travel, setTravel] = useState(h?.travelMin ?? 30);
  const [auto, setAuto] = useState(h?.autoAccept ?? false);
  const [fee, setFee] = useState(h ? moneyText(h.calloutFeeMinor, cur) : "");
  const [least, setLeast] = useState(h ? moneyText(h.minOrderMinor, cur) : "");
  const [spot, setSpot] = useState<{ lat: number; lng: number } | null>(h ? { lat: h.lat, lng: h.lng } : null);
  const [hours, setHours] = useState<Home["hours"]>(h?.hours.length ? h.hours : openingHours.map(({ weekday, opens, closes }) => ({ weekday, opens, closes })));
  const [finding, setFinding] = useState(false);
  const [where, setWhere] = useState<string | null>(null);
  const feeV = fee.trim() ? parseMoney(fee, cur) : 0;
  const leastV = least.trim() ? parseMoney(least, cur) : 0;
  const touch = <T,>(set: (v: T) => void) => (v: T) => { send.reset(); set(v); };

  const locate = async () => {
    setFinding(true); setWhere(null);
    try {
      const p = await Location.requestForegroundPermissionsAsync();
      if (!p.granted) { setWhere("Location is off for this app. Turn it on in the phone's settings."); return; }
      const at = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      send.reset();
      setSpot({ lat: at.coords.latitude, lng: at.coords.longitude });
      setWhere("Your starting place is set to where you are now.");
    } catch { setWhere("We could not find where you are. Try again outside or near a window."); } finally { setFinding(false); }
  };
  const setDay = (w: number, v: { opens: string; closes: string } | null) => touch(setHours)([...hours.filter((x) => x.weekday !== w), ...(v ? [{ weekday: w, ...v }] : [])].sort((a, b) => a.weekday - b.weekday));

  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <View style={{ flex: 1 }}><Body size={18} weight="semi">Take home visits</Body><Body size={15} tone="muted">{on ? "People can ask you to come to them" : "Nobody can ask you now"}</Body></View>
        <Toggle testID="home-on" label="Take home visits" on={on} onChange={touch(setOn)} />
      </View>
      {on && (
        <>
          <Section title="Coming to them">
            <Field testID="home-fee" label={`Visit fee in ${cur}`} value={fee} onChangeText={touch(setFee)} keyboardType="decimal-pad" error={feeV === null ? "Type an amount, like 15" : null} />
            <Field testID="home-least" label={`Smallest booking in ${cur}`} value={least} onChangeText={touch(setLeast)} keyboardType="decimal-pad" error={leastV === null ? "Type an amount, like 30" : null} />
            <Row label="How far you go"><Stepper testID="home-km" label="How far you go" value={km} min={1} max={50} format={(v) => `${v} km`} onChange={touch(setKm)} /></Row>
            <Row label="Time to get there"><Stepper testID="home-travel" label="Time to get there" value={travel} min={0} max={120} step={5} format={(v) => `${v} min`} onChange={touch(setTravel)} /></Row>
            <Row label="Say yes by itself" sub={auto ? "Requests are booked at once" : "You answer each request"}><Toggle testID="home-auto" label="Say yes by itself" on={auto} onChange={touch(setAuto)} /></Row>
          </Section>
          <Section title="Where you start from">
            <Body tone="muted">{where ?? (spot ? "Set. Distance is counted from there." : "Not set yet. We need it to count the distance.")}</Body>
            <Button small kind="line" testID="home-locate" icon="pin" label="Use where I am now" busy={finding} onPress={() => { void locate(); }} />
          </Section>
          <Section title="When">
            <View>{WEEK_LONG.map((name, i) => {
              const w = i + 1;
              const d = hours.find((x) => x.weekday === w);
              return (
                <View key={w} style={{ paddingVertical: 6, gap: 4 }}>
                  <Row label={name} sub={d ? `${hm(d.opens)} to ${hm(d.closes)}` : "Off"}><Toggle testID={`home-day-${w}`} label={`Home visits on ${name}`} on={!!d} onChange={(v) => setDay(w, v ? { opens: "09:00", closes: "21:00" } : null)} /></Row>
                  {d && <View style={{ flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                    <Stepper label={`${name} from`} value={toMin(d.opens)} min={0} max={toMin(d.closes) - 30} step={30} format={(n) => hm(fromMin(n))} onChange={(v) => setDay(w, { ...d, opens: fromMin(v) })} />
                    <Stepper label={`${name} to`} value={toMin(d.closes)} min={toMin(d.opens) + 30} max={1410} step={30} format={(n) => hm(fromMin(n))} onChange={(v) => setDay(w, { ...d, closes: fromMin(v) })} />
                  </View>}
                </View>
              );
            })}</View>
          </Section>
        </>
      )}
      {!solo && on && <SheetRow first left="%" title="The shop's share" sub="Shown on every request before you say yes" />}
      <ErrorNote error={send.error} />
      {send.isSuccess && <Body weight="semi" accessibilityLiveRegion="polite">Saved.</Body>}
      <Button testID="home-save" label="Save" busy={send.isPending} disabled={feeV === null || leastV === null || (on && (!spot || hours.length === 0))}
        onPress={() => send.mutate({ path: "my-chair/home", method: "PUT", body: { enabled: on, radiusKm: km, calloutFeeMinor: feeV!, minOrderMinor: leastV!, travelMin: travel, autoAccept: auto, lat: spot?.lat ?? 0, lng: spot?.lng ?? 0, hours } })} />
    </>
  );
}

function Row({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) {
  return <View style={{ minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}><View style={{ flex: 1 }}><Body weight="semi">{label}</Body>{!!sub && <Body size={14} tone="muted">{sub}</Body>}</View>{children}</View>;
}
