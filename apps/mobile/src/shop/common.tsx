import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import type { DaySheet, Grant, Role, TenderMethod } from "@strop/domain";
import { Redirect, router } from "expo-router";
import { DateTime } from "luxon";
import { type ReactNode, useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { type Salon } from "../api/client";
import { useSalon, useSignedIn } from "../api/hooks";
import { useShopAccess } from "../api/shop";
import { homeFor } from "../nav";
import { money } from "../state/time";
import { ThemeProvider, useTheme } from "../theme/ThemeProvider";
import { THEMES } from "../theme/tokens";
import { Body, Button, type CombSpan, Display, ErrorNote, Loading, NavBar, Num, Screen, Segmented, TopBar } from "../ui/kit";

/** Go back, or to the shop's first screen when this page was opened directly. */
export const goBack = (slug: string) => (router.canGoBack() ? router.back() : router.replace(`/s/${slug}/shop`));

export interface Shop {
  slug: string;
  salon: Salon;
  zone: string;
  currency: string;
  role: Role;
  manager: boolean;
  can: (g: Grant) => boolean;
  money: (minor: number) => string;
}

/** Signed in, and one of the people who run this shop. With `need`, holds that grant too. The server checks again. */
export function ShopGate({ slug, path, need, manager, children }: { slug: string; path: string; need?: Grant | Grant[]; manager?: boolean; children: (shop: Shop) => ReactNode }) {
  const signedIn = useSignedIn();
  const salon = useSalon(slug);
  const a = useShopAccess(slug);
  if (!signedIn) return <Redirect href={`/sign-in?next=${encodeURIComponent(`/s/${slug}/${path}`)}` as never} />;
  if (a.me.error && !a.me.data) return <Screen><ErrorNote error={a.me.error} /><Button label="Try again" kind="line" onPress={() => { void a.me.refetch(); }} /></Screen>;
  if (!a.me.data || !salon.data) return <Screen><Loading /></Screen>;
  if (!a.shopSide || !a.role) {
    return (
      <Screen footer={<Button testID="shop-elsewhere" label={a.role === "barber" ? "Go to your chair" : `Go to ${salon.data.name}`} onPress={() => router.replace(homeFor(slug, a.role, false) as never)} />}>
        <Display size={32}>This part is for the front desk</Display>
        <Body tone="muted">You are signed in as {a.me.data.user.name || a.me.data.user.phone}. Ask the owner if you should be able to open it.</Body>
      </Screen>
    );
  }
  const needs = need ? (Array.isArray(need) ? need : [need]) : [];
  if ((needs.length && !needs.some(a.can)) || (manager && !a.manager)) {
    return (
      <Screen header={<TopBar onBack={() => goBack(slug)} />}>
        <Display size={32}>Not switched on for you</Display>
        <Body tone="muted">The owner decides who can open this page.</Body>
      </Screen>
    );
  }
  const currency = salon.data.currency;
  return <>{children({ slug, salon: salon.data, zone: salon.data.branch.timezone, currency, role: a.role, manager: a.manager, can: a.can, money: (m) => money(m, currency) })}</>;
}

export function ShopNav({ shop, current }: { shop: Shop; current: "today" | "line" | "money" | "team" | "account" }) {
  const go = (p: string) => () => router.replace(p as never);
  const base = `/s/${shop.slug}/shop`;
  const seesMoney = shop.can("reports");
  const seesTeam = shop.can("evaluation") || shop.can("team");
  const items = [
    { key: "today", label: "Today", onPress: go(base) },
    ...(seesMoney && seesTeam ? [] : [{ key: "line", label: "Line", onPress: go(`${base}/line`) }]),
    ...(seesMoney ? [{ key: "money", label: "Money", onPress: go(`${base}/month`) }] : []),
    ...(seesTeam ? [{ key: "team", label: "Team", onPress: go(`${base}/team`) }] : []),
    { key: "account", label: "Account", onPress: () => router.push(`/account?slug=${shop.slug}` as never) },
  ];
  return <NavBar items={items} current={current} />;
}

/** The night version of the salon's look: for the wall, and for a closed day. */
export function Night({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <ThemeProvider theme={t.dark ? t : { ...THEMES.afterhours, type: t.type, radius: t.radius }}>{children}</ThemeProvider>;
}

// ------------------------------------------------------------------ words and figures

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
export const inWords = (n: number) => NUMBERS[n] ?? String(n);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
export const join = (words: string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

export const day = (date: string) => DateTime.fromISO(date);
export const weekdayOf = (date: string) => day(date).toFormat("cccc");
export const longDay = (date: string) => day(date).toFormat("cccc d LLLL");
export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && day(v).isValid;

/** An instant as a decimal hour of the salon's day, for combs. */
export const hourOf = (iso: string, zone: string, date: string) => DateTime.fromISO(iso, { zone }).diff(DateTime.fromISO(date, { zone }).startOf("day"), "hours").hours;
export const spans = (list: { start: string; end: string }[], zone: string, date: string): CombSpan[] => list.map((x) => ({ start: hourOf(x.start, zone, date), end: hourOf(x.end, zone, date) }));

/** Shop hours of one weekday, wide enough for everything on it. */
export function dayFrame(salon: Salon, date: string, extra: CombSpan[] = []) {
  const wd = day(date).weekday;
  const toHour = (v: string) => Number(v.slice(0, 2)) + Number(v.slice(3, 5)) / 60;
  const hours = salon.openingHours.filter((h) => h.weekday === wd);
  const from = Math.floor(Math.min(...hours.map((h) => toHour(h.opens)), ...extra.map((x) => x.start)));
  const to = Math.ceil(Math.max(...hours.map((h) => toHour(h.closes)), ...extra.map((x) => x.end)));
  return Number.isFinite(from) && Number.isFinite(to) && to > from ? { from: Math.max(0, from), to: Math.min(28, to) } : { from: 9, to: 18 };
}

export const METHOD: Record<TenderMethod, string> = { cash: "Cash", card: "Card", transfer: "Transfer", other: "Other", gift_card: "Gift card" };

/** "$2 short", "$5 over", or null when the count agrees. */
export function difference(minor: number, fmt: (m: number) => string): string | null {
  return minor === 0 ? null : `${fmt(Math.abs(minor))} ${minor < 0 ? "short" : "over"}`;
}
export const sheetDifference = (s: DaySheet) => (s.close ? s.close.countedMinor - s.expectedCashMinor : 0);

/** Minor units in one unit of money: 100 for dollars, 1000 for Kuwaiti dinars, 1 for yen. */
export const unitOf = (currency: string) => 10 ** (new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2);
/** What somebody typed, as minor units. Null when it is not an amount. */
export function parseAmount(text: string, currency: string): number | null {
  const clean = text.trim().replace(",", ".");
  if (!/^\d+(\.\d*)?$/.test(clean)) return null;
  const minor = Math.round(Number(clean) * unitOf(currency));
  return Number.isSafeInteger(minor) ? minor : null;
}

// ------------------------------------------------------------------ small parts

/** The word at the end of a row that opens something. */
export const RowWord = ({ children }: { children: string }) => <Body weight="semi" tone="accent" style={{ textDecorationLine: "underline" }}>{children}</Body>;

/** How the customer pays at the counter. */
export function PayWith<T extends TenderMethod>({ value, onChange, methods }: { value: T; onChange: (m: T) => void; methods: readonly T[] }) {
  return <Segmented label="How it is paid" items={methods.map((m) => ({ key: m, label: METHOD[m] }))} value={value} onChange={onChange} />;
}

/** A word to pick. Wraps, so it holds any number of services or barbers. */
export function Pick({ label, on, onPress, testID, big }: { label: string; on: boolean; onPress: () => void; testID?: string; big?: boolean }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={({ pressed }) => ({ minHeight: big ? 64 : 48, paddingHorizontal: big ? 24 : 16, paddingVertical: 8, justifyContent: "center", borderRadius: Math.min(t.radius, 24), backgroundColor: on ? t.ink : t.raised, opacity: pressed ? 0.75 : 1 })}>
      <Body size={big ? 20 : 16} weight={on ? "semi" : "regular"} tone={on ? "ground" : "ink"}>{label}</Body>
    </Pressable>
  );
}
export const Wrap = ({ children, label }: { children: ReactNode; label?: string }) => <View accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{children}</View>;

export function StepBar({ onBack, title, step, close }: { onBack: () => void; title: string; step: number; close?: boolean }) {
  return <TopBar onBack={onBack} close={close} title={title} right={<Num size={18} tone="muted" accessibilityLabel={`Step ${step} of 4`}>{`${step} of 4`}</Num>} />;
}

/** Keeps a wall or door screen lit: the tablet app always, a browser where it allows it. */
export function useStayLit() {
  useEffect(() => {
    if (Platform.OS === "web") return;
    void activateKeepAwakeAsync("shop-screen").catch(() => {});
    return () => { void deactivateKeepAwake("shop-screen").catch(() => {}); };
  }, []);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    let lock: { release: () => Promise<void> } | null = null;
    const nav = globalThis.navigator as unknown as { wakeLock?: { request: (k: "screen") => Promise<{ release: () => Promise<void> }> } };
    const ask = () => {
      if (document.visibilityState === "visible") nav.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {});
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      document.removeEventListener("visibilitychange", ask);
      lock?.release().catch(() => {});
    };
  }, []);
}

/** The time now, moving once every `everyMs`. */
export function useNow(everyMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
