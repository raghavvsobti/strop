import type { LineShop } from "@strop/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, View } from "react-native";
import { useCalendar, useServices, useStaff } from "../../../../src/api/hooks";
import { FLOOR, useLineShop, useShopWrite } from "../../../../src/api/shop";
import { firstOpen } from "../../../../src/shop/chairs";
import { firstName, goBack, plural, type Shop, ShopGate, ShopNav, useNow } from "../../../../src/shop/common";
import { clock, todayIn } from "../../../../src/state/time";
import { Body, Button, Display, ErrorNote, Load, Note, Num, Radio, RowArrow, Screen, Section, Sheet, SheetRow, Tally, Toggle, TopBar } from "../../../../src/ui/kit";

type Person = LineShop["people"][number];

export default function Line() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <ShopGate slug={slug} path="shop/line">{(shop) => <LinePage shop={shop} />}</ShopGate>;
}

function LinePage({ shop }: { shop: Shop }) {
  const q = useLineShop(shop.slug);
  const door = useShopWrite<LineShop>(shop.slug, FLOOR);
  const [openId, setOpenId] = useState<string | null>(null);
  const people = q.data?.people ?? [];
  const next = people[0];
  const picked = people.find((p) => p.id === openId) ?? null;
  return (
    <Screen
      onRefresh={() => { void q.refetch(); }} refreshing={q.isRefetching}
      header={<TopBar onBack={() => goBack(shop.slug)} title={shop.salon.name} />}
      footer={<View style={{ flexDirection: "row", gap: 10 }}>
        <Button testID="line-add" label="Add someone" kind={next ? "line" : "primary"} flex={1} onPress={() => router.push(`/s/${shop.slug}/shop/walk-in` as never)} />
        {next && <Button testID="line-seat-next" label={`Seat ${firstName(next.name)}`} flex={1} onPress={() => setOpenId(next.id)} />}
      </View>}
      nav={<ShopNav shop={shop} current="line" />}
    >
      <Load q={q}>{(d) => (
        <>
          <Display>{d.people.length === 0 ? "Nobody in line" : `${d.people.length} in line`}</Display>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
            <View style={{ flex: 1 }}>
              <Body weight="semi">{d.open ? "The line is open" : "The line is shut"}</Body>
              <Body size={14} tone="muted">{d.open ? "Customers can join on their phone and at the door." : "Nobody new can join. People already in it keep their place."}</Body>
            </View>
            <Toggle testID="line-open" label="Line open" on={d.open} disabled={door.isPending} onChange={(open) => door.mutate({ path: "line/shop", method: "PUT", body: { open } })} />
          </View>
          <ErrorNote error={door.error} />
          {d.people.length === 0 ? <Tally count={0} of={5} height={64} /> : (
            <View>{d.people.map((p, i) => (
              <SheetRow key={p.id} first={i === 0} selected={i === 0} testID={`line-${p.id}`} left={String(i + 1)} title={p.name}
                sub={`${p.services}, ${p.staff ? `for ${p.staff.name}` : "first free chair"}${p.status === "arrived" ? ", here" : ""}`}
                right={<View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><View style={{ alignItems: "flex-end" }}><Num>{`${p.waitedMin} min`}</Num><Body size={14} tone="muted">waited</Body></View><RowArrow /></View>}
                onPress={() => setOpenId(p.id)} />
            ))}</View>
          )}
        </>
      )}</Load>
      <Sheet open={!!picked} onClose={() => setOpenId(null)} label="Person in line">{picked && <PersonSheet key={picked.id} p={picked} shop={shop} done={() => setOpenId(null)} />}</Sheet>
    </Screen>
  );
}

function PersonSheet({ p, shop, done }: { p: Person; shop: Shop; done: () => void }) {
  const cal = useCalendar(shop.slug, todayIn(shop.zone));
  const team = useStaff(shop.slug);
  const services = useServices(shop.slug);
  const now = useNow(15_000);
  const act = useShopWrite(shop.slug, FLOOR);
  const [staffId, setStaffId] = useState<string | null>(p.staff?.id ?? null);
  const [sure, setSure] = useState(false);
  const [doing, setDoing] = useState("");
  const run = (name: string, path: string, body: unknown = {}, close = true) => {
    setDoing(name);
    act.mutate({ path: `line/${p.id}/${path}`, body }, { onSuccess: () => { if (close) done(); } });
  };
  const minutes = (services.data ?? []).filter((x) => p.serviceIds.includes(x.id)).reduce((n, x) => n + x.durationMin, 0);
  const ready = !!cal.data && !!team.data && !!services.data;
  const list = ready ? firstOpen(cal.data!, team.data!, p.serviceIds, minutes, now) : [];
  const chosen = staffId ? list.find((c) => c.id === staffId) : list[0];
  const isNow = (c: { at: number }) => c.at - now < 60_000;
  const busy = (n: string) => act.isPending && doing === n;
  return (
    <>
      <Display size={28}>{p.name}</Display>
      <Body tone="muted">{`${p.services}, ${shop.money(p.priceMinor)}. Joined at ${clock(p.joinedAt, shop.zone)}, waited ${plural(p.waitedMin, "minute")}.`}</Body>
      <Section title="Which chair">
        <ErrorNote error={cal.error ?? team.error ?? services.error} />
        {ready && list.length === 0 && <Note>Nobody has room for this today.</Note>}
        <View>{list.map((c, i) => (
          <SheetRow key={c.id} first={i === 0} role="radio" testID={`line-chair-${c.id}`} selected={chosen?.id === c.id} left={isNow(c) ? "now" : clock(new Date(c.at).toISOString(), shop.zone)}
            title={c.name} sub={isNow(c) ? `Free until ${clock(new Date(c.until).toISOString(), shop.zone)}` : "Busy until then"} right={<Radio on={chosen?.id === c.id} />} onPress={() => setStaffId(c.id)} />
        ))}</View>
      </Section>
      <ErrorNote error={act.error} />
      <Button testID="line-seat" label={!chosen ? "Pick a chair" : isNow(chosen) ? `Seat with ${chosen.name}` : `${chosen.name} is busy now`} disabled={!chosen || !isNow(chosen) || act.isPending} busy={busy("seat")} onPress={() => chosen && run("seat", "seat", { staffId: chosen.id })} />
      {chosen && chosen.id !== p.staff?.id && <Button testID="line-assign" kind="line" label={`Keep waiting, for ${chosen.name}`} disabled={act.isPending} busy={busy("assign")} onPress={() => run("assign", "assign", { staffId: chosen.id })} />}
      {p.staff && <Button testID="line-any" kind="line" label="Give the first free chair" disabled={act.isPending} busy={busy("any")} onPress={() => run("any", "assign", { staffId: null })} />}
      {p.phone && <Button testID="line-call" kind="quiet" icon="phone" label={`Call ${firstName(p.name)}`} onPress={() => { void Linking.openURL(`tel:${p.phone}`); }} />}
      {sure ? (
        <View style={{ gap: 10 }}>
          <Body>{`Take ${firstName(p.name)} out of the line? The place is lost.`}</Body>
          <Button testID="line-remove-yes" kind="stop" label="Take out of the line" disabled={act.isPending} busy={busy("skip")} onPress={() => run("skip", "skip")} />
        </View>
      ) : <Button testID="line-remove" kind="stop" label="Remove" onPress={() => setSure(true)} />}
    </>
  );
}
