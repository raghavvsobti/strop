import type { Role } from "@strop/domain";
import { useQueryClient } from "@tanstack/react-query";
import { type Href, Redirect, router, useLocalSearchParams, usePathname } from "expo-router";
import { type ReactNode, useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, type TextStyle, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path, Rect } from "react-native-svg";
import { isLeaving } from "../api/account";
import { SERVER_SETTING, server } from "../api/client";
import { useMe, useSignedIn } from "../api/hooks";
import { useLanguage } from "../i18n/language";
import { WIDE } from "../nav";
import { useTheme } from "../theme/ThemeProvider";
import { Mark, Wordmark } from "../ui/brand";
import { flow, Body, Button, Display, ErrorNote, Field, Hairline, Icon, LinkText, Num, Screen, Sheet, Skeleton } from "../ui/kit";
import { forgetDevice } from "./device";
import { signInPath } from "./path";
import { qrMatrix } from "./qr";
import type { Say } from "./say";

export const go = (path: string) => router.push(path as Href);
export const swap = (path: string) => router.replace(path as Href);
/** Back when there is somewhere to go back to, else a known place. */
export const backOr = (path: string) => (router.canGoBack() ? router.back() : swap(path));
/** Leave everything behind: no way back to screens of the last account. */
export function startAt(path: string) {
  if (router.canDismiss()) router.dismissAll();
  swap(path);
}
/** Names in Latin letters keep to the start side when the page reads right to left. */
export const useStart = (): TextStyle => (useLanguage().rtl ? { textAlign: "right" } : {});
export const useWide = () => useWindowDimensions().width >= WIDE;

export const roleName = (L: Say, role: Role, kind: "salon" | "solo") =>
  kind === "solo" && role === "owner" ? L("Master barber, your own business", "حلاق مستقل، عملك الخاص")
    : { owner: L("Owner", "المالك"), admin: L("Admin", "مدير"), desk: L("Front desk", "الاستقبال"), barber: L("Barber", "حلاق") }[role];

export function Logo({ size = 34 }: { size?: number }) {
  return <View accessible accessibilityRole="image" accessibilityLabel="Closeout" {...flow("ltr")} style={{ flexDirection: "row", alignItems: "center", gap: 6, direction: "ltr" }}><Mark size={size} /><Wordmark height={size * 0.78} /></View>;
}

/** The tally as a poster: four strokes and the cut. `bleed` lets the strokes run off the edge. */
export function TallyPoster({ bleed }: { bleed?: boolean }) {
  const t = useTheme();
  const strokes = "M14 8H25V47.7L14 53.2ZM14 76.8L25 71.3V88H14ZM33 8H44V38.2L33 43.7ZM33 67.3L44 61.8V88H33ZM52 8H63V28.7L52 34.2ZM52 57.8L63 52.3V88H52ZM71 8H82V19.2L71 24.7ZM71 48.3L82 42.8V88H71Z";
  return (
    <View style={{ flex: 1, backgroundColor: t.accent, overflow: "hidden" }} aria-hidden>
      <Svg width="100%" height="100%" viewBox={bleed ? "19 4 46 88" : "9.6 0 77 96"} preserveAspectRatio={bleed ? "xMidYMin slice" : "xMidYMid slice"}>
        <Rect x={-200} y={-200} width={500} height={500} fill={t.accent} />
        <Path d={strokes} fill={t.ground} />
        <Path d="M-94 112.8L190 -29.2V-16.8L-94 125.2Z" fill={t.ink} />
      </Svg>
    </View>
  );
}

/** Shown while the app decides where to go. */
export function Splash() {
  const t = useTheme();
  return (
    <View accessibilityLabel="Loading" testID="splash" style={{ flex: 1, backgroundColor: t.accent }}>
      <View style={{ flex: 1 }}><TallyPoster bleed /></View>
      <SafeAreaView edges={["bottom"]} style={{ padding: 24, paddingBottom: 40 }}><Wordmark height={42} color={t.ground} /></SafeAreaView>
    </View>
  );
}

/** On a wide screen the poster takes the left half and the form the right. On a phone it is one screen. */
export function Split({ children, header, footer }: { children: ReactNode; header?: ReactNode; footer?: ReactNode }) {
  const wide = useWide();
  const t = useTheme();
  if (!wide) return <Screen header={header} footer={footer}>{children}</Screen>;
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: t.ground }}>
      <View style={{ flex: 1 }}><TallyPoster /></View>
      <View style={{ flex: 1 }}>
        <Screen header={<View style={{ paddingTop: 32, gap: 16 }}><Logo />{header}</View>}>
          <View style={{ flex: 1, justifyContent: "center", gap: 24, paddingBottom: 80 }}>
            {children}
            {footer && <View style={{ gap: 10 }}>{footer}</View>}
          </View>
        </Screen>
      </View>
    </View>
  );
}

/** This screen's own address, to come back to. */
function useHere() {
  const path = usePathname();
  const params = useLocalSearchParams();
  const query = Object.entries(params).filter((p): p is [string, string] => typeof p[1] === "string").map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  return query ? `${path}?${query}` : path;
}

/** Screens of an account. Signed out: to sign-in and back here. */
export function NeedAccount({ children }: { children: (me: NonNullable<ReturnType<typeof useMe>["data"]>) => ReactNode }) {
  const signedIn = useSignedIn();
  const me = useMe();
  const here = useHere();
  if (!signedIn) return isLeaving() ? <Screen><Skeleton rows={5} /></Screen> : <Redirect href={signInPath(here) as Href} />;
  if (me.data) return <>{children(me.data)}</>;
  return (
    <Screen>
      {me.error ? (
        <View style={{ gap: 16, paddingTop: 40 }}>
          <Display size={32}>Can't open your account</Display>
          <ErrorNote error={me.error} />
          <Button kind="line" label="Try again" busy={me.isFetching} onPress={() => { void me.refetch(); }} />
        </View>
      ) : <Skeleton rows={6} />}
    </Screen>
  );
}

/** A row without a margin figure: a title, a line under it, and what is on the right. */
export function PlainRow({ title, sub, onPress, right, testID, first }: { title: string; sub?: string; onPress?: () => void; right?: ReactNode; testID?: string; first?: boolean }) {
  const t = useTheme();
  const start = useStart();
  const style = { flexDirection: "row" as const, alignItems: "center" as const, gap: 16, minHeight: 60, paddingVertical: 8, borderBottomWidth: 1, borderTopWidth: first ? 1 : 0, borderColor: t.line };
  const inner = (
    <>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Body weight="semi" style={[start, { lineHeight: 22 }]}>{title}</Body>
        {!!sub && <Body size={14} tone="muted" style={[start, { lineHeight: 20 }]}>{sub}</Body>}
      </View>
      {right ?? (onPress && <Icon name="next" size={18} color={t.muted} />)}
    </>
  );
  if (!onPress) return <View testID={testID} style={style}>{inner}</View>;
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={sub ? `${title}, ${sub}` : title} onPress={onPress} style={({ pressed }) => [style, pressed && { backgroundColor: t.surface }]}>{inner}</Pressable>;
}

/** A word in the margin of a sheet row. Arabic words need the text face, the figure face has none. */
export function Margin({ children }: { children: string }) {
  return useLanguage().rtl ? <Body weight="semi" numberOfLines={2}>{children}</Body> : <Num numberOfLines={2}>{children}</Num>;
}

/** Looks like a field, opens a list. */
export function PickField({ label, value, onPress, testID, size = 20 }: { label: string; value: string; onPress: () => void; testID?: string; size?: number }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} onPress={onPress} style={{ gap: 4 }}>
      <Body size={14} weight="semi" tone="muted">{label}</Body>
      <View style={{ minHeight: 50, justifyContent: "center", borderBottomWidth: 2, borderColor: t.ink }}><Body size={size} weight="medium" numberOfLines={1} maxFontSizeMultiplier={1.4}>{value}</Body></View>
    </Pressable>
  );
}

/** Pick one from a long list by typing a few letters. */
export function PickSheet({ open, onClose, title, search, items, value, onPick, testID }: {
  open: boolean; onClose: () => void; title: string; search: string; items: { key: string; label: string; sub?: string; find?: string }[]; value: string; onPick: (key: string) => void; testID: string;
}) {
  const [q, setQ] = useState("");
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    const all = s ? items.filter((i) => `${i.label} ${i.sub ?? ""} ${i.find ?? ""}`.toLowerCase().includes(s)) : [...items].sort((a, b) => Number(b.key === value) - Number(a.key === value));
    return all.slice(0, 40);
  }, [q, items, value]);
  const done = () => { setQ(""); onClose(); };
  return (
    <Sheet open={open} onClose={done} label={title}>
      <Display size={28}>{title}</Display>
      <Field label={search} value={q} onChangeText={setQ} autoCorrect={false} autoCapitalize="none" testID={`${testID}-search`} />
      <View>
        {hits.map((i, n) => <PlainRow key={i.key} first={n === 0} title={i.label} sub={i.sub} testID={`${testID}-${i.key}`} right={i.key === value ? <Icon name="check" /> : <View />} onPress={() => { onPick(i.key); done(); }} />)}
        {!hits.length && <Body tone="muted">Nothing matches "{q.trim()}".</Body>}
      </View>
      {hits.length === 40 && <Body size={14} tone="muted">Type a few letters to see more.</Body>}
    </Sheet>
  );
}

/** Drawn from our own code. Always dark on light, so every camera reads it. */
export function QrCode({ text, size = 200, label }: { text: string; size?: number; label: string }) {
  const m = useMemo(() => qrMatrix(text), [text]);
  const t = useTheme();
  if (!m) return null;
  const n = m.length + 8;
  const d = m.map((row, r) => row.map((on, c) => (on ? `M${c + 4} ${r + 4}h1v1h-1z` : "")).join("")).join("");
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} {...flow("ltr")} style={{ alignSelf: "flex-start", direction: "ltr" }}>
      <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}><Rect width={n} height={n} fill={t.dark ? t.ink : t.surface} /><Path d={d} fill={t.dark ? t.ground : t.ink} /></Svg>
    </View>
  );
}

/** Test builds only: which backend this app talks to. */
export function ServerSetting() {
  const current = useSyncExternalStore(server.subscribe, server.get, server.get);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (!SERVER_SETTING) return null;
  const save = async () => {
    setBusy(true);
    try {
      await server.set(value);
      // Salons and people belong to one server.
      await forgetDevice();
      qc.clear();
      setOpen(false);
      setError(null);
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <View style={{ gap: 8 }}>
      <Hairline />
      <Body size={14} tone="muted">Test build. Server {current}</Body>
      {open ? (
        <>
          <Field label="Server address" value={value} onChangeText={setValue} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://strop-api.onrender.com" testID="server-url" />
          <ErrorNote error={error} />
          <Button kind="line" label="Use this server" testID="server-save" busy={busy} onPress={save} />
        </>
      ) : <LinkText label="Change server" onPress={() => { setValue(current); setOpen(true); }} testID="server-change" />}
    </View>
  );
}

export function LanguageSwitch({ onChange }: { onChange?: (l: "en" | "ar") => void }) {
  const { language, setLanguage } = useLanguage();
  const next = language === "ar" ? "en" : "ar";
  return <LinkText testID="language-switch" label={next === "ar" ? "العربية" : "English"} onPress={() => { void setLanguage(next); onChange?.(next); }} />;
}
