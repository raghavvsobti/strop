import { router, useLocalSearchParams } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { Linking, Platform, Pressable, useWindowDimensions, View } from "react-native";
import { type Appointment, ApiError } from "../api/client";
import { useMe, useSalon, useSignedIn } from "../api/hooks";
import { useMyChair } from "../api/chair";
import { homeFor, WIDE } from "../nav";
import { clock, money, STATUS_LABEL } from "../state/time";
import { ThemeProvider, useTheme } from "../theme/ThemeProvider";
import { THEMES } from "../theme/tokens";
import { Body, Button, Display, ErrorNote, NavBar, Num, Screen, SheetRow, Skeleton, type Tone } from "../ui/kit";
import { isOver, isPaid, isUnpaid, services } from "./logic";

export const useSlug = () => useLocalSearchParams<{ slug: string }>().slug;

/** Now, moving. Every second for a countdown, slower elsewhere. */
export function useNow(every = 30_000) {
  const [now, set] = useState(Date.now);
  useEffect(() => { const i = setInterval(() => set(Date.now()), every); return () => clearInterval(i); }, [every]);
  return now;
}

/** Who is looking, in this salon. Shop side means owner, admin or desk. */
export function useViewer(slug: string) {
  const me = useMe();
  const { width } = useWindowDimensions();
  const role = me.data?.memberships.find((m) => m.slug === slug)?.role ?? null;
  const solo = useSalon(slug).data?.kind === "solo";
  const shopSide = role === "owner" || role === "admin" || role === "desk";
  const home = solo ? `/s/${slug}/chair` : homeFor(slug, role, width >= WIDE);
  return { me, role, solo, shopSide, home };
}
/** Back, or to this person's own first screen when the link was opened directly. */
export function useBack(slug: string) {
  const { home } = useViewer(slug);
  return () => (router.canGoBack() ? router.back() : router.replace(home as never));
}

/** Full-screen moments are dark: the ledger turns to After hours, other salons keep their own look. */
export function Night({ children }: { children: ReactNode }) {
  const t = useTheme();
  return t.name === "ledger" ? <ThemeProvider theme={THEMES.afterhours}>{children}</ThemeProvider> : <>{children}</>;
}

export type ChairTab = "today" | "earnings" | "hours" | "account";
export function ChairNav({ slug, current, badge }: { slug: string; current: ChairTab; badge?: number }) {
  const go = (p: string) => () => router.replace(p as never);
  return (
    <NavBar current={current} items={[
      { key: "today", label: "Today", onPress: go(`/s/${slug}/chair`), badge },
      { key: "earnings", label: "Earnings", onPress: go(`/s/${slug}/chair/earnings`) },
      { key: "hours", label: "Hours", onPress: go(`/s/${slug}/chair/hours`) },
      { key: "account", label: "Account", onPress: () => router.push(`/account?slug=${slug}` as never) },
    ]} />
  );
}

/** Sign-in gate for every staff screen. */
export function SignedIn({ children }: { children: ReactNode }) {
  const on = useSignedIn();
  const slug = useSlug();
  const path = usePathWithQuery();
  if (on) return <>{children}</>;
  return (
    <Screen>
      <Display>Sign in to see your chair</Display>
      <Body tone="muted">Use the phone number the shop has for you.</Body>
      <Button testID="chair-sign-in" label="Sign in" onPress={() => router.push(`/sign-in?next=${encodeURIComponent(path)}` as never)} />
      <Button kind="line" label="Back to the shop page" onPress={() => router.replace(`/s/${slug}` as never)} />
    </Screen>
  );
}
function usePathWithQuery() {
  const { slug, id } = useLocalSearchParams<{ slug: string; id?: string }>();
  if (Platform.OS === "web" && typeof location !== "undefined") return location.pathname + location.search;
  return id ? `/s/${slug}/chair/visit/${id}` : `/s/${slug}/chair`;
}

/** Screens about one's own chair. Gives the chair, or says plainly why there is none. */
export function WithChair({ children, tab }: { children: (c: NonNullable<ReturnType<typeof useMyChair>["data"]>) => ReactNode; tab?: ChairTab }) {
  return <SignedIn><ChairGate tab={tab}>{children}</ChairGate></SignedIn>;
}
function ChairGate({ children, tab }: { children: (c: NonNullable<ReturnType<typeof useMyChair>["data"]>) => ReactNode; tab?: ChairTab }) {
  const slug = useSlug();
  const q = useMyChair(slug);
  const { home, shopSide } = useViewer(slug);
  if (q.data) return <>{children(q.data)}</>;
  const none = q.error instanceof ApiError && (q.error.status === 403 || q.error.status === 404);
  return (
    <Screen nav={tab && !none ? <ChairNav slug={slug} current={tab} /> : undefined}>
      {none ? (
        <>
          <Display>You have no chair here</Display>
          <Body tone="muted">This page is for barbers at this shop. The owner can add you to the team.</Body>
          <Button testID="chair-none-home" label={shopSide ? "Go to the shop" : "Go to the shop page"} onPress={() => router.replace((shopSide ? home : `/s/${slug}`) as never)} />
        </>
      ) : q.error ? (
        <><ErrorNote error={q.error} /><Button kind="line" label="Try again" onPress={() => { void q.refetch(); }} /></>
      ) : <Skeleton rows={6} />}
    </Screen>
  );
}

export function openMaps(a: Appointment["address"]) {
  if (!a) return;
  const place = a.lat != null && a.lng != null ? `${a.lat},${a.lng}` : [a.line1, a.city].filter(Boolean).join(", ");
  return openUrl(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}`);
}
/** Opens a link or says it could not. */
export async function openUrl(url: string): Promise<boolean> {
  try { await Linking.openURL(url); return true; } catch { return false; }
}
export const callUrl = (phone: string) => `tel:${phone}`;
export const smsUrl = (phone: string) => `sms:${phone}`;

/** What the row says under the name: the services and anything that needs an eye. */
export function visitStatus(a: Appointment): { text: string; tone: Tone } {
  if (a.status === "in_chair") return { text: a.place === "home" ? "At the home" : "In the chair", tone: "accent" };
  if (a.status === "checked_in") return { text: "Here", tone: "accent" };
  if (isUnpaid(a)) return { text: "Not paid yet", tone: "alert" };
  if (a.status === "requested") return { text: "Wants an answer", tone: "accent" };
  if (a.status === "booked") return { text: a.place === "home" ? "Home visit" : a.confirmedAt ? "Said yes" : "", tone: "muted" };
  if (a.status === "completed") return { text: "Paid", tone: "muted" };
  return { text: STATUS_LABEL[a.status] ?? a.status, tone: "muted" };
}

/**
 * One visit on the day sheet: time, name, services, amount. Used on the barber's and the shop's day.
 * `barber` adds who does it. Opens the visit card unless `onPress` says otherwise.
 */
export function VisitRow({ slug, a, zone, first, selected, barber, onPress, hint }: {
  slug: string; a: Appointment; zone: string; first?: boolean; selected?: boolean; barber?: boolean; onPress?: () => void; hint?: string;
}) {
  const s = visitStatus(a);
  const over = isOver(a);
  const quiet = over || isPaid(a);
  const sub = [services(a), a.source === "walk_in" ? "walk-in" : "", barber ? `with ${a.staff.name}` : "", hint ?? ""].filter(Boolean).join(", ");
  return (
    <SheetRow testID={`visit-row-${a.id}`} first={first} selected={selected} left={clock(a.start, zone)} leftTone={quiet ? "muted" : "ink"} struck={over}
      title={a.customer.name}
      sub={<View><Body size={14} tone="muted" style={{ lineHeight: 19 }}>{sub}</Body>{!!s.text && !over && !isPaid(a) && <Body size={14} weight="semi" tone={s.tone} style={{ lineHeight: 19 }}>{s.text}</Body>}{over && <Body size={14} tone="muted" style={{ lineHeight: 19 }}>{s.text}</Body>}</View>}
      right={over ? undefined : <Num tone={quiet ? "muted" : "ink"}>{money(a.totalMinor, a.currency)}</Num>}
      label={`${clock(a.start, zone)}, ${a.customer.name}, ${sub}${s.text ? `, ${s.text}` : ""}`}
      onPress={onPress ?? (() => router.push(`/s/${slug}/chair/visit/${a.id}` as never))} />
  );
}

/** Text that opens a sheet or page, right of a heading, at a full touch height. */
export function SmallLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} hitSlop={6} style={{ minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "flex-end" }}>
      <Body weight="semi" tone="accent" style={{ textDecorationLine: "underline" }}>{label}</Body>
    </Pressable>
  );
}
