import type { LineShop } from "@strop/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api, ApiError } from "../../../src/api/client";
import { salonPath, useSalon, useServices } from "../../../src/api/hooks";
import { useLineStatus, useScreen, useShopAccess } from "../../../src/api/shop";
import { type Language, useLanguage } from "../../../src/i18n/language";
import { Night, Pick, useNow, useStayLit, Wrap } from "../../../src/shop/common";
import { DIAL, type KioskWords, WORDS } from "../../../src/shop/kioskWords";
import { clock, money } from "../../../src/state/time";
import { useTheme } from "../../../src/theme/ThemeProvider";
import { flow, Body, Display, Field, Icon, LinkText, Load, Num } from "../../../src/ui/kit";

/** Seconds without a touch before the tablet forgets the person in front of it. */
const REST = 30;
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));

type Page =
  | { at: "start" }
  | { at: "booking" }
  | { at: "join" }
  | { at: "phone" }
  | { at: "here"; name: string; staffName: string; time: string }
  | { at: "placed"; name: string; position: number; waitMin: number };

/** The tablet at the door. Nobody's phone number is ever shown, and it clears itself. */
export default function Kiosk() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { language, setLanguage } = useLanguage();
  const [home] = useState<Language>(language);
  const [page, setPage] = useState<Page>({ at: "start" });
  const [big, setBig] = useState(false);
  const [left, setLeft] = useState(REST);
  const last = useRef(Date.now());
  useStayLit();
  const poke = useCallback(() => { last.current = Date.now(); setLeft(REST); }, []);
  const go = useCallback((p: Page) => { poke(); setPage(p); }, [poke]);
  const restart = useCallback(() => {
    go({ at: "start" });
    setBig(false);
    void setLanguage(home);
  }, [go, home, setLanguage]);
  const idle = page.at === "start" && !big && language === home;
  useEffect(() => {
    if (idle) return;
    last.current = Date.now();
    const id = setInterval(() => {
      const n = REST - Math.floor((Date.now() - last.current) / 1000);
      if (n <= 0) restart();
      else setLeft(n);
    }, 500);
    return () => clearInterval(id);
  }, [idle, restart]);

  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const wide = width > height && width >= 760;
  const w: KioskWords = WORDS[language];
  const p = { slug, w, go, poke, restart, big, wide };
  return (
    // Every touch counts as a sign of life. Capture and let it through.
    <SafeAreaView {...flow(language === "ar" ? "rtl" : "ltr")} style={{ flex: 1, backgroundColor: t.ground, direction: language === "ar" ? "rtl" : "ltr" }} onStartShouldSetResponderCapture={() => { poke(); return false; }}>
      <View style={{ flex: 1, flexDirection: wide ? "row" : "column" }}>
        <View style={{ flex: wide ? 1.55 : 1 }}>
          {page.at === "start" && <Start {...p} onBigger={() => { poke(); setBig(!big); }} onLanguage={() => { poke(); void setLanguage(language === "ar" ? "en" : "ar"); }} />}
          {page.at === "booking" && <Booking {...p} />}
          {page.at === "join" && <Join {...p} />}
          {page.at === "phone" && <OnPhone {...p} />}
          {page.at === "here" && <Told {...p} title={`${w.hello}, ${page.name}`} figure={page.time} under={fill(w.at, { time: page.time })} text={fill(w.helloText, { who: page.staffName })} />}
          {page.at === "placed" && <Told {...p} title={w.inLine} figure={String(page.position)} under={`${w.place}. ${page.waitMin > 1 ? fill(w.about, { n: page.waitMin }) : w.now}`} text={w.stay} />}
          {!idle && left <= 10 && (
            <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: "absolute", top: 40, end: 36, backgroundColor: t.ink, borderRadius: Math.min(t.radius, 24), paddingHorizontal: 18, paddingVertical: 10 }}>
              <Body size={18} tone="ground" weight="semi">{fill(w.asleep, { n: left })}</Body>
            </View>
          )}
        </View>
        {(wide || page.at === "start") && <Night><NextUp slug={slug} w={w} wide={wide} /></Night>}
      </View>
    </SafeAreaView>
  );
}

interface PageProps { slug: string; w: KioskWords; go: (p: Page) => void; poke: () => void; restart: () => void; big: boolean; wide: boolean }

function Frame({ children, onBack, w, footer, gap = 26 }: { children: ReactNode; gap?: number; onBack?: () => void; w: KioskWords; footer?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, width: "100%", maxWidth: 820, alignSelf: "center" }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, padding: 36, gap }}>
        {onBack && (
          <Pressable testID="kiosk-back" accessibilityRole="button" onPress={onBack} style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, alignSelf: "flex-start", paddingEnd: 24 }}>
            <Icon name="back" size={28} /><Body size={20} weight="semi">{w.back}</Body>
          </Pressable>
        )}
        {children}
      </ScrollView>
      {footer && <View style={{ paddingHorizontal: 36, paddingTop: 18, paddingBottom: 28, gap: 14, borderTopWidth: 1, borderColor: t.line }}>{footer}</View>}
    </View>
  );
}

/** A door-sized button. The kit's own buttons are made for a phone in the hand. */
function Door({ label, right, onPress, line, testID, disabled, big, arrow, busy }: { label: string; right?: string; onPress: () => void; line?: boolean; testID: string; disabled?: boolean; big?: boolean; arrow?: boolean; busy?: boolean }) {
  const t = useTheme();
  const fg = line ? t.ink : t.onAccent;
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={right ? `${label}, ${right}` : label} accessibilityState={{ disabled: !!disabled, busy: !!busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => ({ minHeight: big ? 128 : 104, paddingHorizontal: 28, paddingVertical: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16, borderRadius: Math.min(t.radius, 28), borderWidth: 2, borderColor: line ? t.ink : t.accent, backgroundColor: line ? "transparent" : t.accent, opacity: disabled || busy ? 0.45 : pressed ? 0.8 : 1 })}>
      <Body size={big ? 34 : 26} weight="semi" style={{ color: fg, flexShrink: 1 }}>{label}</Body>
      {right ? <Num size={big ? 46 : 36} style={{ color: fg }}>{right}</Num> : arrow ? <Icon name="next" size={30} color={fg} weight={2.2} /> : null}
    </Pressable>
  );
}

function Start({ slug, w, go, big, onBigger, onLanguage }: PageProps & { onBigger: () => void; onLanguage: () => void }) {
  const salon = useSalon(slug);
  const line = useLineStatus(slug);
  const { shopSide } = useShopAccess(slug);
  const shut = line.data ? !line.data.open : false;
  const wait = line.data?.waitMin;
  return (
    <Frame w={w}>
      <Body size={26} weight="semi">{salon.data?.name}</Body>
      <View style={{ flex: 1, justifyContent: "center", minHeight: 170 }}><Display size={big ? 78 : 62}>{w.title}</Display></View>
      <View style={{ gap: 14 }}>
        <Door testID="kiosk-booked" big={big} label={w.booked} arrow onPress={() => go({ at: "booking" })} />
        <Door testID="kiosk-join" big={big} line label={shut ? w.closed : w.join} disabled={shut || !line.data} right={!shut && wait != null ? (wait > 1 ? `${wait} ${w.min}` : w.noWait) : undefined} onPress={() => go({ at: shopSide ? "join" : "phone" })} />
        {shut && line.data?.closedReason ? <Body size={18} tone="muted">{line.data.closedReason}</Body> : null}
        {line.isError && !line.data ? <Body size={18} tone="alert">{w.offline}</Body> : null}
      </View>
      <View style={{ flexDirection: "row", gap: 32 }}>
        <LinkText testID="kiosk-language" size={20} label={w.other} onPress={onLanguage} />
        <LinkText testID="kiosk-bigger" size={20} label={big ? w.smaller : w.bigger} onPress={onBigger} />
      </View>
    </Frame>
  );
}

const why = (e: unknown, w: KioskWords) => (e instanceof ApiError && e.code === "offline" ? w.offline : e instanceof ApiError && e.code === "no_booking" ? w.none : e instanceof Error ? e.message : w.offline);

function Booking({ slug, w, go, poke, big }: PageProps) {
  const t = useTheme();
  const qc = useQueryClient();
  const salon = useSalon(slug);
  const [digits, setDigits] = useState(DIAL[salon.data?.currency ?? ""] ?? "+");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const press = (k: string) => { poke(); setError(null); setDigits((d) => (k === "del" ? (d.length > 1 ? d.slice(0, -1) : d) : d.length < 16 ? d + k : d)); };
  const find = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api<{ name: string; staffName: string; at: string }>(`${salonPath(slug)}/screen/check-in`, { method: "POST", body: { phone: digits } });
      void qc.invalidateQueries({ queryKey: ["screen", slug] });
      // If the tablet cleared itself meanwhile, the next person must not see this name.
      if (alive.current) go({ at: "here", name: r.name.trim().split(/\s+/)[0] ?? "", staffName: r.staffName, time: clock(r.at, salon.data?.branch.timezone ?? "UTC") });
    } catch (e) {
      if (alive.current) { poke(); setError(why(e, w)); }
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  // All ten keys stay on the screen of a tablet lying on its side.
  const { height } = useWindowDimensions();
  const key = Math.round(Math.max(54, Math.min(big ? 88 : 72, (height - (big ? 640 : 560)) / 4)));
  return (
    <Frame w={w} gap={16} onBack={() => go({ at: "start" })} footer={<Door testID="kiosk-find" big={big} label={w.find} arrow busy={busy} disabled={digits.length < 8} onPress={() => { void find(); }} />}>
      <Display size={big ? 52 : 42}>{w.phone}</Display>
      <Body size={big ? 24 : 18} tone="muted">{w.phoneHint}</Body>
      <View style={{ borderBottomWidth: 2, borderColor: error ? t.alert : t.ink, minHeight: 68, justifyContent: "center" }}><Num testID="kiosk-digits" size={48}>{digits}</Num></View>
      {error && <Body testID="kiosk-error" size={20} tone="alert" weight="medium" accessibilityRole="alert">{error}</Body>}
      <View {...flow("ltr")} style={{ gap: 8, direction: "ltr" }}>
        {[["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["", "0", "del"]].map((row, i) => (
          <View key={i} style={{ flexDirection: "row", gap: 8 }}>{row.map((k, j) => k === "" ? <View key={j} style={{ flex: 1 }} /> : (
            <Pressable key={k} testID={`kiosk-key-${k}`} accessibilityRole="button" accessibilityLabel={k === "del" ? w.erase : k} onPress={() => press(k)}
              style={({ pressed }) => ({ flex: 1, height: key, alignItems: "center", justifyContent: "center", borderRadius: Math.min(t.radius, 24), backgroundColor: k === "del" ? "transparent" : pressed ? t.raised : t.surface })}>
              {k === "del" ? <Body size={20} weight="semi">{w.erase}</Body> : <Num size={36}>{k}</Num>}
            </Pressable>
          ))}</View>
        ))}
      </View>
    </Frame>
  );
}

function Join({ slug, w, go, poke, big }: PageProps) {
  const qc = useQueryClient();
  const salon = useSalon(slug);
  const services = useServices(slug);
  const line = useLineStatus(slug);
  const dial = DIAL[salon.data?.currency ?? ""] ?? "+";
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [staff, setStaff] = useState("any");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // One tap picks one thing here. Extras are agreed in the chair.
  const list = (services.data ?? []).filter((s) => s.kind === "main" || s.bookableAlone);
  const serviceId = picked ?? list[0]?.id;
  const typed = phone.replace(/[\s()-]/g, "");
  const full = typed === "" ? "" : typed.startsWith("+") ? typed : dial + typed.replace(/^0+/, "");
  const ok = name.trim().length > 0 && !!serviceId && (full === "" || /^\+[1-9]\d{6,14}$/.test(full));
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api<LineShop>(`${salonPath(slug)}/line/shop`, { method: "POST", body: { name: name.trim(), ...(full ? { phone: full } : {}), serviceIds: [serviceId], staff } });
      void qc.invalidateQueries({ queryKey: ["line", slug] });
      void qc.invalidateQueries({ queryKey: ["screen", slug] });
      const mine = [...r.people].sort((a, b) => b.joinedAt.localeCompare(a.joinedAt))[0];
      if (alive.current) go(mine ? { at: "placed", name: name.trim(), position: mine.position, waitMin: mine.waitMin } : { at: "start" });
    } catch (e) {
      if (alive.current) { poke(); setError(why(e, w)); }
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const price = list.find((s) => s.id === serviceId)?.priceMinor;
  const h = big ? 28 : 22;
  return (
    <Frame w={w} onBack={() => go({ at: "start" })} footer={<>
      {error && <Body testID="kiosk-error" size={20} tone="alert" weight="medium" accessibilityRole="alert">{error}</Body>}
      <Door testID="kiosk-join-save" big={big} label={w.join} busy={busy} disabled={!ok} right={price !== undefined ? money(price, salon.data?.currency) : undefined} onPress={() => { void save(); }} />
    </>}>
      <Display size={big ? 52 : 42}>{w.join}</Display>
      <Field testID="kiosk-name" label={w.name} hint={w.nameHint} value={name} onChangeText={(v) => { poke(); setName(v); }} size={big ? 34 : 28} autoComplete="off" autoCorrect={false} maxLength={40} />
      <Load q={services} rows={2}>{() => <View style={{ gap: 12 }}><Body size={h} weight="semi">{w.what}</Body><Wrap>{list.map((s) => <Pick key={s.id} big testID={`kiosk-service-${s.id}`} label={s.name} on={s.id === serviceId} onPress={() => { poke(); setPicked(s.id); }} />)}</Wrap></View>}</Load>
      <View style={{ gap: 12 }}>
        <Body size={h} weight="semi">{w.who}</Body>
        <Wrap><Pick big testID="kiosk-any" label={w.any} on={staff === "any"} onPress={() => { poke(); setStaff("any"); }} />{(line.data?.byStaff ?? []).map((s) => <Pick key={s.staffId} big testID={`kiosk-staff-${s.staffId}`} label={s.name} on={staff === s.staffId} onPress={() => { poke(); setStaff(s.staffId); }} />)}</Wrap>
      </View>
      <Field testID="kiosk-phone" label={w.phoneOpt} hint={w.phoneOptHint} value={phone} onChangeText={(v) => { poke(); setPhone(v); }} keyboardType="phone-pad" autoComplete="off" size={big ? 34 : 28} maxLength={20} right={typed.startsWith("+") ? undefined : <Num size={24} tone="muted">{dial}</Num>} />
    </Frame>
  );
}

/** The tablet is not signed in by the shop, so it cannot add people itself. */
function OnPhone({ slug, w, go, big }: PageProps) {
  return (
    <Frame w={w} onBack={() => go({ at: "start" })}>
      <Display size={big ? 60 : 48}>{w.onPhone}</Display>
      <Body size={big ? 28 : 22}>{w.onPhoneText}</Body>
      <Num size={96} tone="accent" adjustsFontSizeToFit>{slug}</Num>
    </Frame>
  );
}

function Told({ w, restart, big, title, figure, under, text }: PageProps & { title: string; figure: string; under: string; text: string }) {
  return (
    <Frame w={w} footer={<Door testID="kiosk-done" big={big} label={w.done} onPress={restart} />}>
      <View style={{ flex: 1, justifyContent: "center", gap: 18 }}>
        <Display size={big ? 60 : 48}>{title}</Display>
        <Num testID="kiosk-figure" size={150} tone="accent">{figure}</Num>
        <Body size={big ? 32 : 26} weight="semi">{under}</Body>
        <Body size={big ? 28 : 22} tone="muted">{text}</Body>
      </View>
    </Frame>
  );
}

/** First names only, from the public screen. */
function NextUp({ slug, w, wide }: { slug: string; w: KioskWords; wide: boolean }) {
  const t = useTheme();
  const { rtl } = useLanguage();
  const side = { textAlign: rtl ? "right" : "left" } as const;
  const q = useScreen(slug);
  const now = useNow(15_000);
  const zone = q.data?.timezone ?? "UTC";
  const list = (q.data?.chairs ?? []).flatMap((c) => [c.next, c.then].filter((x) => x !== null).map((x) => ({ ...x, chair: c.name }))).sort((a, b) => a.at.localeCompare(b.at)).slice(0, wide ? 6 : 3);
  return (
    <View style={{ flex: wide ? 1 : undefined, backgroundColor: t.ground, padding: 32, gap: 14 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
        <Body size={20} weight="semi">{w.next}</Body><Num size={26} tone="muted">{DateTime.fromMillis(now, { zone }).toFormat("h:mm")}</Num>
      </View>
      {q.data && list.length === 0 && <Body size={18} tone="muted">{w.nobody}</Body>}
      <View>{list.map((x, i) => (
        <View key={`${x.at}${i}`} style={{ flexDirection: "row", alignItems: "center", gap: 24, minHeight: wide ? 88 : 72, borderTopWidth: 1, borderColor: t.line }}>
          <Num size={wide ? 50 : 40} style={{ width: wide ? 122 : 96 }}>{clock(x.at, zone)}</Num>
          <View style={{ flex: 1 }}><Body size={20} weight="semi" numberOfLines={1} style={side}>{x.name}</Body><Body size={17} tone="muted" numberOfLines={1} style={side}>{`${w.with} ${x.chair}`}</Body></View>
        </View>
      ))}</View>
    </View>
  );
}
