import { useMemo, useState } from "react";
import { Platform, Pressable, TextInput, View } from "react-native";
import { useOpenSalon, useSlugCheck } from "../../api/account";
import { ApiError } from "../../api/client";
import { useTheme } from "../../theme/ThemeProvider";
import { Body, Button, Display, ErrorNote, Field, LinkText, Num, Radio, Screen, Segmented, Sheet, SheetRow, Stepper, Toggle, TopBar } from "../../ui/kit";
import { rememberPlace } from "../device";
import { backOr, go, PickField, PickSheet, PlainRow, startAt } from "../parts";
import { isSlug, slugify } from "../path";
import { allZones, CURRENCIES, currencyName, zoneName } from "../places";
import { clearDraft, clock12, type DraftDay, type DraftService, missing, type OpenDraft, type Step, STEPS, toMinor, toNewSalon, updateDraft } from "./draft";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function Bar({ step }: { step: Step }) {
  const n = STEPS.indexOf(step);
  return <TopBar onBack={() => backOr(n ? `/open?step=${STEPS[n - 1]}` : "/")} right={<Num size={18} tone="muted">{`Step ${n + 1} of 4`}</Num>} />;
}

export function Kind({ d }: { d: OpenDraft }) {
  const t = useTheme();
  const cards = [
    { key: "salon" as const, title: "A salon with a team", text: "Several chairs, one day sheet. You set prices, shares and rules." },
    { key: "solo" as const, title: "My own chair", text: "You are a master barber. Work from a chair, visit homes, or both." },
  ];
  return (
    <Screen header={<Bar step="kind" />} footer={<Button label="Continue" testID="open-continue" onPress={() => go("/open?step=basics")} />}>
      <Display>What are you opening?</Display>
      <View accessibilityRole="radiogroup" style={{ gap: 16 }}>
        {cards.map((c) => {
          const on = d.kind === c.key;
          return (
            <Pressable key={c.key} testID={`open-${c.key}`} accessibilityRole="radio" aria-checked={on}  accessibilityLabel={`${c.title}. ${c.text}`} onPress={() => updateDraft({ kind: c.key })}
              style={{ minHeight: 128, padding: 18, gap: 6, borderWidth: 2, borderRadius: t.radius, borderColor: on ? t.accent : t.line, backgroundColor: on ? t.surface : "transparent" }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}><Display size={24} accessibilityRole="none" style={{ flex: 1 }}>{c.title}</Display><Radio on={on} /></View>
              <Body size={15} tone="muted">{c.text}</Body>
            </Pressable>
          );
        })}
      </View>
      {d.kind === "salon" && <PlainRow first title="I cut hair here too" sub="You get a chair of your own" right={<Toggle on={d.alsoBarber} label="I cut hair here too" testID="open-also-barber" onChange={(v) => updateDraft({ alsoBarber: v })} />} />}
    </Screen>
  );
}

export function Basics({ d, taken }: { d: OpenDraft; taken?: boolean }) {
  const [tried, setTried] = useState(false);
  const [pick, setPick] = useState<"currency" | "zone" | null>(null);
  const check = useSlugCheck(d.slug);
  const zones = useMemo(() => allZones().map((z) => ({ key: z, label: zoneName(z), sub: z.split("/")[0], find: z })), []);
  const currencies = useMemo(() => CURRENCIES.map((c) => ({ key: c, label: currencyName(c), sub: c })), []);
  const free = check.settled && check.data?.free;
  const used = check.settled && check.data && !check.data.free;
  const suggestion = used ? check.data?.suggestion ?? null : null;
  const lack = missing(d, "basics");
  const next = () => {
    setTried(true);
    if (!lack && free) go("/open?step=hours");
  };
  const err = (step: string) => (tried && lack?.includes(step) ? lack : null);
  return (
    <Screen header={<Bar step="basics" />} footer={<Button label="Continue" testID="open-continue" busy={!lack && isSlug(d.slug) && !check.settled && !check.error} onPress={next} />}>
      <Display>Name it</Display>
      {taken && <Body weight="medium" tone="alert" accessibilityRole="alert">Someone took that code a moment ago. Pick another one.</Body>}
      <Field label={d.kind === "solo" ? "Business name" : "Salon name"} value={d.name} testID="open-name" maxLength={80} autoComplete="organization" error={err("name.")} onChangeText={(name) => updateDraft({ name, ...(d.slugOwn ? {} : { slug: slugify(name) }) })} />
      <View>
        <Field label="Salon code" value={d.slug} testID="open-code" maxLength={41} autoCapitalize="none" autoCorrect={false} spellCheck={false}
          onChangeText={(v) => updateDraft({ slug: v.toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/^-+/, ""), slugOwn: v.length > 0 })}
          error={err("code") ?? (used ? "Another salon has this code." : check.error ? (check.error as Error).message : null)}
          hint={`Customers type this to find you.${free ? " It is free." : isSlug(d.slug) ? " Checking." : ""}`} />
        {suggestion && <LinkText testID="open-suggestion" label={`Use ${suggestion}`} onPress={() => updateDraft({ slug: suggestion, slugOwn: true })} />}
        {!!check.error && <LinkText label="Check again" onPress={() => { void check.refetch(); }} />}
      </View>
      <Field label="Address" value={d.address} testID="open-address" maxLength={200} autoComplete="street-address" error={err("address")} hint={d.kind === "solo" ? "Only home visits? Your part of town is enough." : undefined} onChangeText={(address) => updateDraft({ address })} />
      <Field label="Salon phone, optional" value={d.phone} testID="open-phone" keyboardType="phone-pad" inputMode="tel" maxLength={24} error={err("phone")} onChangeText={(phone) => updateDraft({ phone })} />
      <View style={{ flexDirection: "row", gap: 20 }}>
        <View style={{ flex: 1 }}><PickField label="Currency" value={currencyName(d.currency).length > 14 ? d.currency : currencyName(d.currency)} testID="open-currency" onPress={() => setPick("currency")} /></View>
        <View style={{ flex: 1 }}><PickField label="Time zone" value={zoneName(d.timezone)} testID="open-zone" onPress={() => setPick("zone")} /></View>
      </View>
      <PickSheet open={pick === "currency"} onClose={() => setPick(null)} title="Currency" search="Name or code" items={currencies} value={d.currency} onPick={(currency) => updateDraft({ currency })} testID="currency" />
      <PickSheet open={pick === "zone"} onClose={() => setPick(null)} title="Time zone" search="City" items={zones} value={d.timezone} onPick={(timezone) => updateDraft({ timezone })} testID="zone" />
    </Screen>
  );
}

export function Hours({ d }: { d: OpenDraft }) {
  const [day, setDay] = useState<number | null>(null);
  const lack = missing(d, "hours");
  const change = (weekday: number, p: Partial<DraftDay>) => updateDraft({ days: d.days.map((x) => (x.weekday === weekday ? { ...x, ...p } : x)) });
  const cur = d.days.find((x) => x.weekday === day) ?? null;
  return (
    <Screen header={<Bar step="hours" />} footer={<Button label="Continue" testID="open-continue" disabled={!!lack} onPress={() => go("/open?step=prices")} />}>
      <Display>When are you open?</Display>
      <View>
        {d.days.map((x, i) => (
          <SheetRow key={x.weekday} first={i === 0} minHeight={60} left={DAYS[i]} tone={x.open ? "ink" : "muted"} title={
            <Pressable testID={`open-day-${x.weekday}`} accessibilityRole="button" accessibilityLabel={`${LONG[i]}, ${x.open ? `${clock12(x.from)} to ${clock12(x.to)}` : "closed"}. Change`} onPress={() => { if (!x.open) change(x.weekday, { open: true }); setDay(x.weekday); }} style={{ minHeight: 44, justifyContent: "center" }}>
              <Body weight={x.open ? "semi" : "regular"} tone={x.open ? "ink" : "muted"}>{x.open ? `${clock12(x.from)} to ${clock12(x.to)}` : "Closed"}</Body>
            </Pressable>
          } right={<Toggle on={x.open} label={LONG[i]!} testID={`open-toggle-${x.weekday}`} onChange={(open) => change(x.weekday, { open })} />} />
        ))}
      </View>
      {lack ? <Body tone="alert" accessibilityRole="alert">{lack}</Body> : <Body tone="muted">Tap a day to change its hours. Add holidays later.</Body>}
      <Sheet open={!!cur} onClose={() => setDay(null)} label="Hours">
        {cur && (
          <>
            <Display size={30}>{LONG[cur.weekday - 1]}</Display>
            <HourLine label="Opens" value={cur.from} min={0} max={cur.to - 0.5} testID="open-from" onChange={(from) => change(cur.weekday, { from })} />
            <HourLine label="Closes" value={cur.to} min={cur.from + 0.5} max={24} testID="open-to" onChange={(to) => change(cur.weekday, { to })} />
            <Button label="Done" testID="open-day-done" onPress={() => setDay(null)} />
            <Button kind="line" label="Same hours on every open day" testID="open-day-all" onPress={() => { updateDraft({ days: d.days.map((x) => (x.open ? { ...x, from: cur.from, to: cur.to } : x)) }); setDay(null); }} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}
function HourLine({ label, value, min, max, onChange, testID }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; testID: string }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}><Body weight="semi">{label}</Body><Stepper label={label} value={value} min={min} max={max} step={0.5} format={clock12} testID={testID} onChange={onChange} /></View>;
}

const BLANK: DraftService = { name: "", kind: "main", durationMin: 30, price: "" };
export function Prices({ d }: { d: OpenDraft }) {
  const t = useTheme();
  const [edit, setEdit] = useState<{ at: number | null; s: DraftService } | null>(null);
  const open = useOpenSalon();
  const lack = missing(d, "prices");
  const without = d.services.filter((s) => !s.price.trim()).length;
  const put = (services: DraftService[]) => updateDraft({ services });
  const submit = () => {
    const early = STEPS.find((s) => missing(d, s));
    if (early && early !== "prices") return go(`/open?step=${early}`);
    open.mutate(toNewSalon(d), {
      onSuccess: async ({ slug }) => {
        await rememberPlace(slug);
        startAt(`/open?step=import&new=1&slug=${slug}`);
        await clearDraft();
      },
      onError: (e) => { if (e instanceof ApiError && /slug|code_taken/.test(e.code)) go("/open?step=basics&taken=1"); },
    });
  };
  const e = edit?.s;
  const badPrice = !!e?.price.trim() && !toMinor(e.price, d.currency);
  const save = () => {
    if (!edit || !e) return;
    const s = { ...e, name: e.name.trim() };
    put(edit.at === null ? [...d.services, s] : d.services.map((x, i) => (i === edit.at ? s : x)));
    setEdit(null);
  };
  return (
    <Screen header={<Bar step="prices" />} footer={<>
      {lack && <Body size={14} tone="muted">{lack}</Body>}
      <Button label={d.kind === "solo" ? "Open for business" : "Open the salon"} testID="open-create" disabled={!!lack} busy={open.isPending} onPress={submit} />
    </>}>
      <Display>Set your prices</Display>
      <Body tone="muted">{`Minutes on the left, price in ${d.currency} on the right. ${d.kind === "salon" ? "Barbers can have their own rates." : "Change them any time."}`}</Body>
      <View>
        {d.services.map((s, i) => {
          const bad = !!s.price.trim() && !toMinor(s.price, d.currency);
          return (
            <SheetRow key={i} first={i === 0} left={String(s.durationMin)} title={
              <Pressable testID={`open-service-${i}`} accessibilityRole="button" accessibilityLabel={`${s.name}, ${s.durationMin} minutes. Change`} onPress={() => setEdit({ at: i, s })} style={{ minHeight: 44, justifyContent: "center" }}>
                <Body weight="semi" style={{ lineHeight: 21 }}>{s.name}</Body>
                {s.kind === "addon" && <Body size={14} tone="muted">Add-on</Body>}
              </Pressable>
            } right={<View style={{ width: 92 }}><PriceInput value={s.price} bad={bad} label={`Price of ${s.name}`} testID={`open-price-${i}`} line={bad ? t.alert : t.line} onChange={(price) => put(d.services.map((x, j) => (j === i ? { ...x, price } : x)))} /></View>} />
          );
        })}
      </View>
      <LinkText label="Add a service" testID="open-add-service" onPress={() => setEdit({ at: null, s: BLANK })} />
      {!lack && without > 0 && <Body tone="muted">{without === 1 ? "The one without a price is left out." : `The ${without} without a price are left out.`} You can add more later.</Body>}
      <ErrorNote error={open.error} />
      <Sheet open={!!edit} onClose={() => setEdit(null)} label="Service">
        {edit && e && (
          <>
            <Display size={30}>{edit.at === null ? "New service" : "Change service"}</Display>
            <Field label="Name" value={e.name} maxLength={60} testID="service-name" autoFocus={edit.at === null} onChangeText={(name) => setEdit({ ...edit, s: { ...e, name } })} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}><Body weight="semi">Minutes</Body><Stepper label="Minutes" value={e.durationMin} min={5} max={240} step={5} testID="service-min" onChange={(durationMin) => setEdit({ ...edit, s: { ...e, durationMin } })} /></View>
            <Field label={`Price in ${d.currency}`} value={e.price} keyboardType="decimal-pad" inputMode="decimal" testID="service-price" error={badPrice ? "Write a number, like 38" : null} onChangeText={(price) => setEdit({ ...edit, s: { ...e, price } })} />
            <Segmented label="Kind" items={[{ key: "main", label: "On its own" }, { key: "addon", label: "Add-on" }]} value={e.kind} onChange={(kind) => setEdit({ ...edit, s: { ...e, kind } })} />
            <Button label="Save" testID="service-save" disabled={!e.name.trim() || badPrice} onPress={save} />
            {edit.at !== null && <Button kind="stop" label="Remove it" testID="service-remove" onPress={() => { put(d.services.filter((_, i) => i !== edit.at)); setEdit(null); }} />}
          </>
        )}
      </Sheet>
    </Screen>
  );
}
function PriceInput({ value, onChange, label, testID, bad, line }: { value: string; onChange: (v: string) => void; label: string; testID: string; bad: boolean; line: string }) {
  const t = useTheme();
  return (
    <TextInput testID={testID} accessibilityLabel={label} aria-invalid={bad} value={value} onChangeText={onChange} placeholder="Price" placeholderTextColor={t.muted} keyboardType="decimal-pad" inputMode="decimal" maxLength={10} maxFontSizeMultiplier={1.4}
      style={[{ minHeight: 44, borderBottomWidth: 2, borderColor: line, fontFamily: t.type.num, fontSize: 21, color: bad ? t.alert : t.ink, textAlign: "right", paddingHorizontal: 0 }, Platform.OS === "web" ? ({ outlineStyle: "none", width: "100%" } as object) : null]} />
  );
}
