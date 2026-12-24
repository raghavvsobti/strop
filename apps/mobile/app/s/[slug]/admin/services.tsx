import { useState } from "react";
import { Pressable, View } from "react-native";
import type { ManagedService, StaffProfile, Team } from "../../../../src/api/client";
import { useProfiles, useWrite } from "../../../../src/api/console";
import { useManageServices, useStaff } from "../../../../src/api/hooks";
import { Page, useConsole } from "../../../../src/console/frame";
import { Check, Form, fromMinor, Input, Row, Table, toInt, toMinor } from "../../../../src/console/parts";
import { money } from "../../../../src/state/time";
import { Body, Button, Display, Empty, ErrorNote, Load, Num, Section, Segmented, Sheet, SheetRow } from "../../../../src/ui/kit";

const REFRESH = ["manage-services", "services", "profile", "staff", "team", "availability", "packs"];
interface PriceEdit { service: ManagedService; staffId: string; name: string; now: number | null; offered: string[] }

export default function ServicesPage() {
  const { slug, currency, can } = useConsole();
  const q = useManageServices(slug);
  const staff = useStaff(slug);
  const people = staff.data ?? [];
  const profiles = useProfiles(slug, people.map((s) => s.id));
  const [edit, setEdit] = useState<ManagedService | "new" | null>(null);
  const [price, setPrice] = useState<PriceEdit | null>(null);
  const problem = staff.error ?? profiles.find((p) => p.error)?.error;
  const priceOf = (p: StaffProfile | undefined, id: string) => p?.services.find((s) => s.id === id)?.priceMinor ?? null;
  return (
    <Page title="Services and prices" intro="One salon price, plus each barber's own. A dash means the barber does not offer it." actions={<Button small testID="service-add" label="Add a service" onPress={() => setEdit("new")} />}>
      <ErrorNote error={problem} />
      <Load q={q} rows={6}>{({ services }) => {
        const on = services.filter((s) => s.active), off = services.filter((s) => !s.active);
        return (
          <>
            {on.length === 0 ? <Empty title="No services yet" text="Add the first one with its price and minutes. Customers can book it at once." /> : (
              <Table label="Services and prices" rows={on} rowKey={(s) => s.id} minWidth={600 + people.length * 90} cols={[
                { key: "name", label: "Service", flex: 2.4, cell: (s) => <Pressable testID={`service-${s.name.toLowerCase().replace(/\W+/g, "-")}`} accessibilityRole="button" accessibilityLabel={`Change ${s.name}`} onPress={() => setEdit(s)} style={{ minHeight: 44, justifyContent: "center" }}><Body weight="semi" style={{ textDecorationLine: "underline" }}>{s.name}{s.kind === "addon" ? ", add-on" : ""}</Body></Pressable> },
                { key: "min", label: "Minutes", end: true, cell: (s) => String(s.durationMin) },
                { key: "salon", label: "Salon", end: true, cell: (s) => money(s.priceMinor, currency) },
                ...people.map((p, i) => ({
                  key: p.id, label: p.name, end: true, cell: (s: ManagedService) => {
                    const profile = profiles[i]?.data;
                    if (!profile) return <Num tone="muted">...</Num>;
                    const v = priceOf(profile, s.id);
                    return (
                      <Pressable testID={`price-${p.name.toLowerCase()}-${s.name.toLowerCase().replace(/\W+/g, "-")}`} accessibilityRole="button" accessibilityLabel={`${p.name}, ${s.name}: ${v === null ? "not offered" : money(v, currency)}. Change`} onPress={() => setPrice({ service: s, staffId: p.id, name: p.name, now: v, offered: p.serviceIds })} style={{ minHeight: 44, minWidth: 44, alignItems: "flex-end", justifyContent: "center" }}>
                        <Num tone={v === null ? "muted" : v !== s.priceMinor ? "accent" : "ink"} style={{ textDecorationLine: v !== null && v !== s.priceMinor ? "underline" : "none" }}>{v === null ? "-" : money(v, currency)}</Num>
                      </Pressable>
                    );
                  },
                })),
              ]} />
            )}
            {on.length > 0 && people.length > 0 && <Body size={15} tone="muted">Underlined prices differ from the salon price. Press a price to change it.</Body>}
            {off.length > 0 && <Section title="Not offered now"><View>{off.map((s, i) => <SheetRow key={s.id} first={i === 0} left={String(s.durationMin)} title={s.name} tone="muted" right={money(s.priceMinor, currency)} onPress={() => setEdit(s)} />)}</View></Section>}
          </>
        );
      }}</Load>
      {edit && <ServiceSheet s={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
      {price && <PriceSheet p={price} canOffer={can("team")} onClose={() => setPrice(null)} />}
    </Page>
  );
}

function ServiceSheet({ s, onClose }: { s: ManagedService | null; onClose: () => void }) {
  const { slug, currency } = useConsole();
  const save = useWrite(slug, REFRESH);
  const [f, setF] = useState({ name: s?.name ?? "", kind: s?.kind ?? ("main" as const), min: String(s?.durationMin ?? 30), buffer: String(s?.bufferMin ?? 5), price: s ? fromMinor(s.priceMinor, currency) : "", alone: s?.bookableAlone ?? true, active: s?.active ?? true });
  const min = toInt(f.min), buffer = toInt(f.buffer), price = toMinor(f.price, currency);
  const badMin = min === null || min < 5 || min > 480 ? "From 5 to 480" : null, badBuffer = buffer === null || buffer > 120 ? "From 0 to 120" : null;
  const off = !f.name.trim() || !!badMin || !!badBuffer || price === null || save.isPending;
  const go = () => save.mutate({ path: s ? `manage/services/${s.id}` : "manage/services", method: s ? "PATCH" : "POST", body: { name: f.name.trim(), kind: f.kind, durationMin: min, bufferMin: buffer, priceMinor: price, bookableAlone: f.kind === "main" || f.alone, ...(s ? { active: f.active } : {}) } }, { onSuccess: onClose });
  return (
    <Sheet open onClose={onClose} label="Service">
      <Display size={28}>{s ? s.name : "New service"}</Display>
      <Form onSubmit={go} disabled={off}>
        <Input testID="service-name" autoFocus={!s} label="Name" value={f.name} onChangeText={(name) => setF({ ...f, name })} maxLength={60} />
        <Segmented label="Kind" items={[{ key: "main", label: "Main service" }, { key: "addon", label: "Add-on" }]} value={f.kind} onChange={(kind) => setF({ ...f, kind })} />
        <Row basis={110}>
          <Input testID="service-price" label={`Price, ${currency}`} inputMode="decimal" value={f.price} onChangeText={(v) => setF({ ...f, price: v })} error={f.price && price === null ? "Write an amount" : null} />
          <Input testID="service-minutes" label="Minutes" inputMode="numeric" value={f.min} onChangeText={(v) => setF({ ...f, min: v })} error={badMin} />
          <Input testID="service-buffer" label="Clean up, minutes" inputMode="numeric" value={f.buffer} onChangeText={(v) => setF({ ...f, buffer: v })} error={badBuffer} />
        </Row>
        {f.kind === "addon" && <Check testID="service-alone" label="Can be booked on its own" on={f.alone} onChange={(alone) => setF({ ...f, alone })} />}
        {s && <Check testID="service-active" label="Offered" sub="Off hides it from booking. Booked visits stay." on={f.active} onChange={(active) => setF({ ...f, active })} />}
      </Form>
      <Body size={14} tone="muted">A new price counts for bookings made from now on.</Body>
      <ErrorNote error={save.error} />
      <Button testID="service-save" label="Save" busy={save.isPending} disabled={off && !save.isPending} onPress={go} />
    </Sheet>
  );
}

function PriceSheet({ p, canOffer, onClose }: { p: PriceEdit; canOffer: boolean; onClose: () => void }) {
  const { slug, currency } = useConsole();
  const salon = p.service.priceMinor;
  const rate = useWrite(slug, REFRESH);
  const offer = useWrite<Team>(slug, REFRESH);
  const [on, setOn] = useState(p.now !== null);
  const [text, setText] = useState(p.now !== null && p.now !== salon ? fromMinor(p.now, currency) : "");
  const minor = text.trim() ? toMinor(text, currency) : null;
  const bad = !!text.trim() && minor === null;
  const busy = rate.isPending || offer.isPending;
  const own = minor === salon ? null : minor;
  const rateMoved = on && (own ?? salon) !== (p.now ?? salon);
  const offerMoved = on !== (p.now !== null);
  const off = bad || busy || (!rateMoved && !offerMoved);
  const go = async () => {
    if (off) return;
    try {
      if (offerMoved) await offer.mutateAsync({ path: `team/${p.staffId}`, method: "PATCH", body: { serviceIds: on ? [...new Set([...p.offered, p.service.id])] : p.offered.filter((x) => x !== p.service.id) } });
      if (rateMoved) await rate.mutateAsync({ path: "manage/rates", method: "PUT", body: { staffId: p.staffId, serviceId: p.service.id, place: null, priceMinor: own } });
      onClose();
    } catch { /* shown below */ }
  };
  return (
    <Sheet open onClose={onClose} label={`${p.name}, ${p.service.name}`}>
      <Display size={28}>{p.service.name} with {p.name}</Display>
      {canOffer && <Check testID="price-offered" label={`${p.name} offers it`} on={on} onChange={setOn} />}
      {on ? (
        <Form onSubmit={() => { void go(); }} disabled={off}><Input testID="price-own" autoFocus label={`His own price, ${currency}`} inputMode="decimal" value={text} onChangeText={setText} placeholder={fromMinor(salon, currency)} error={bad ? "Write an amount" : null} hint={`Leave it empty for the salon price, ${money(salon, currency)}.`} /></Form>
      ) : !canOffer && <Body tone="muted">{p.name} does not offer this. Someone who manages the team can switch it on.</Body>}
      <ErrorNote error={offer.error ?? rate.error} />
      <Button testID="price-save" label="Save" busy={busy} disabled={off && !busy} onPress={() => { void go(); }} />
    </Sheet>
  );
}
