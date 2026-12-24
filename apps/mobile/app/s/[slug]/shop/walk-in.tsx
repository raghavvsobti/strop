import { router, useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { View } from "react-native";
import { useCalendar, useServices, useStaff } from "../../../../src/api/hooks";
import { FLOOR, useBarberPrices, useShopWrite } from "../../../../src/api/shop";
import { firstOpen } from "../../../../src/shop/chairs";
import { goBack, join, Pick, plural, type Shop, ShopGate, useNow, Wrap } from "../../../../src/shop/common";
import { clock, todayIn } from "../../../../src/state/time";
import { Body, Button, Display, ErrorNote, Field, Load, Note, Radio, Screen, Section, SheetRow, TopBar } from "../../../../src/ui/kit";

export default function WalkIn() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <ShopGate slug={slug} path="shop/walk-in">{(shop) => <WalkInPage shop={shop} />}</ShopGate>;
}

function WalkInPage({ shop }: { shop: Shop }) {
  const services = useServices(shop.slug);
  const staff = useStaff(shop.slug);
  const cal = useCalendar(shop.slug, todayIn(shop.zone));
  const now = useNow(30_000);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [picked, setPicked] = useState<string[] | null>(null);
  const [chair, setChair] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const add = useShopWrite(shop.slug, FLOOR);

  const main = services.data?.find((s) => s.kind === "main") ?? services.data?.[0];
  const ids = picked ?? (main ? [main.id] : []);
  const chosen = (services.data ?? []).filter((s) => ids.includes(s.id));
  const minutes = chosen.reduce((n, s) => n + s.durationMin, 0);
  const open = cal.data && staff.data && ids.length ? firstOpen(cal.data, staff.data, ids, minutes, now) : [];
  const seat = open.find((o) => o.id === chair) ?? open[0];
  const seatNow = !!seat && seat.at - now < 60_000;
  const profile = useBarberPrices(shop.slug, seat?.id);
  const list = seat && profile.data?.id === seat.id ? profile.data.services : null;
  const price = list ? ids.reduce((n, id) => n + (list.find((s) => s.id === id)?.priceMinor ?? 0), 0) : null;
  const nameOk = name.trim().length > 0;
  const cleanPhone = phone.replace(/[\s()-]/g, "");
  const phoneOk = cleanPhone === "" || /^\+[1-9]\d{6,14}$/.test(cleanPhone);

  const toggle = (id: string, kind: "main" | "addon") => {
    const kindOf = (x: string) => services.data?.find((s) => s.id === x)?.kind;
    setPicked(ids.includes(id) ? ids.filter((x) => x !== id) : kind === "main" ? [id, ...ids.filter((x) => kindOf(x) !== "main")] : [...ids, id]);
  };
  const who = name.trim().split(/\s+/)[0] || "them";
  const save = () => {
    setTried(true);
    if (!nameOk || !phoneOk || !seat || ids.length === 0) return;
    const person = { name: name.trim(), ...(cleanPhone ? { phone: cleanPhone } : {}), serviceIds: ids };
    if (seatNow) add.mutate({ path: "walk-ins", body: { ...person, staffId: seat.id } }, { onSuccess: () => router.replace(`/s/${shop.slug}/shop` as never) });
    else add.mutate({ path: "line/shop", body: { ...person, staff: seat.id } }, { onSuccess: () => router.replace(`/s/${shop.slug}/shop/line` as never) });
  };
  return (
    <Screen
      header={<TopBar close onBack={() => goBack(shop.slug)} />}
      footer={<>
        <ErrorNote error={add.error} />
        <Button testID="walk-in-save" busy={add.isPending} disabled={!seat || ids.length === 0} right={price !== null ? shop.money(price) : undefined}
          label={!seat ? "No chair has room today" : seatNow ? `Seat ${who} with ${seat.name}` : `Put ${who} in line for ${seat.name}`} onPress={save} />
      </>}
    >
      <Display>Add a walk-in</Display>
      <Field testID="walk-in-name" label="Name" value={name} onChangeText={setName} autoComplete="off" autoCapitalize="words" maxLength={80} error={tried && !nameOk ? "Add a name" : null} />
      <Field testID="walk-in-phone" label="Phone, optional" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="To send a receipt" autoComplete="off" maxLength={24} error={tried && !phoneOk ? "Start with + and the country code" : null} />
      <Section title="What">
        <Load q={services} rows={2}>{(list) => list.length === 0 ? <Body tone="muted">No services yet. Add them in Services.</Body> : (
          <Wrap label="Services">{list.map((s) => <Pick key={s.id} testID={`walk-in-service-${s.id}`} label={s.name} on={ids.includes(s.id)} onPress={() => toggle(s.id, s.kind)} />)}</Wrap>
        )}</Load>
        {chosen.length > 0 && <Body size={14} tone="muted">{`${join(chosen.map((s) => s.name))}, ${minutes} minutes`}</Body>}
      </Section>
      <Section title="First free chair">
        <ErrorNote error={staff.error} />
        <Load q={cal}>{() => open.length === 0 ? <Note>{ids.length === 0 ? "Pick what to do first." : "Nobody has room for this today."}</Note> : (
          <View>{open.map((o, i) => {
            const wait = Math.max(0, Math.round((o.at - now) / 60_000));
            const until = clock(new Date(o.until).toISOString(), shop.zone);
            return <SheetRow key={o.id} first={i === 0} role="radio" testID={`walk-in-chair-${o.id}`} selected={seat?.id === o.id} left={DateTime.fromMillis(o.at, { zone: shop.zone }).toFormat("h:mm")} title={o.name}
              sub={wait < 1 ? `Now, free until ${until}` : `In ${wait >= 60 ? `${Math.floor(wait / 60)} h ${wait % 60} min` : plural(wait, "minute")}`} right={<Radio on={seat?.id === o.id} />} onPress={() => setChair(o.id)} />;
          })}</View>
        )}</Load>
      </Section>
    </Screen>
  );
}
