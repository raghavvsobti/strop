import { feeAmount } from "@strop/domain";
import { router, useLocalSearchParams } from "expo-router";
import { type ComponentProps, type ComponentRef, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, Share, useWindowDimensions, View } from "react-native";
import { api, ApiError, type Appointment, type Salon, tokens } from "../api/client";
import { useSalon } from "../api/hooks";
import { ERRORS_AR, type Fmt, plain, useWords } from "../i18n/customer";
import { language, useLanguage } from "../i18n/language";
import { hourFrom, inZone } from "../state/time";
import { ThemeProvider, useTheme } from "../theme/ThemeProvider";
import { contrast, type Theme, THEMES } from "../theme/tokens";
import { Body, Button, Comb, type CombSpan, Display, ErrorNote, Hairline, Icon, LinkText, NavBar, Num, Skeleton, Tally, type Tone } from "../ui/kit";

// ------------------------------------------------------------------ the salon and its words

export function useShop() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  // The layout only shows its screens once the salon is known.
  const raw = useSalon(slug).data!;
  const f = useWords(raw.branch.timezone);
  const salon = useMemo(() => ({ ...raw, name: f.iso(raw.name), branch: { ...raw.branch, address: f.iso(raw.branch.address) } }), [raw, f]);
  return { slug, salon, zone: salon.branch.timezone, f, w: f.w, openWeekdays: useMemo(() => [...new Set(salon.openingHours.map((h) => h.weekday))], [salon.openingHours]) };
}

export const goBack = (fallback: string) => () => (router.canGoBack() ? router.back() : router.replace(fallback));
/** Leave the whole flow behind and open `path` with home under it. */
export function finish(slug: string, path: string) {
  if (router.canDismiss()) router.dismissAll();
  router.replace(`/s/${slug}`);
  router.push(path);
}
export const signIn = (next: string) => router.push(`/sign-in?next=${encodeURIComponent(next)}`);

/** "Open until 7:00", "Opens at 10", "Closed for today" */
export function openLine(salon: Salon, f: Fmt) {
  const now = inZone(new Date().toISOString(), salon.branch.timezone);
  const at = now.hour + now.minute / 60;
  const today = salon.openingHours.filter((h) => h.weekday === now.weekday).sort((a, b) => a.opens.localeCompare(b.opens));
  const cur = today.find((h) => at >= hourFrom(h.opens) && at < hourFrom(h.closes));
  const later = today.find((h) => hourFrom(h.opens) > at);
  const full = (v: string) => (v.includes(":") && !f.hm(v).includes(":") ? `${f.hm(v)}:00` : f.hm(v));
  if (cur) return { open: true, dayOff: false, text: f.w.openUntil(full(cur.closes)) };
  if (later) return { open: false, dayOff: false, text: f.w.opensAt(full(later.opens)) };
  return { open: false, dayOff: today.length === 0, text: f.w.closedToday };
}

/** The next day the salon opens after today. */
export function nextOpening(salon: Salon, f: Fmt) {
  const now = inZone(new Date().toISOString(), salon.branch.timezone);
  for (let i = 1; i <= 7; i++) {
    const wd = ((now.weekday - 1 + i) % 7) + 1;
    const h = salon.openingHours.filter((x) => x.weekday === wd).sort((a, b) => a.opens.localeCompare(b.opens))[0];
    if (h) return { day: f.names.days[wd - 1]!, at: f.hm(h.opens) };
  }
  return null;
}

/** What cancelling and moving costs for this visit, in the salon's own rules. */
export function cancelRules(a: Pick<Appointment, "place" | "start" | "totalMinor" | "currency" | "status">, salon: Salon, f: Fmt, now = Date.now()) {
  const hours = a.place === "home" ? salon.cancellation.homeCutoffHours : salon.cancellation.salonCutoffHours;
  const fee = salon.cancellation.lateFee ? feeAmount(salon.cancellation.lateFee, a.totalMinor) : 0;
  const until = new Date(Date.parse(a.start) - hours * 3_600_000).toISOString();
  const inside = hours > 0 && Date.parse(until) <= now;
  const feeText = f.money(fee, a.currency);
  const text = inside
    ? fee > 0 ? f.w.insideFee(hours, salon.name, feeText) : f.w.insideFree(hours)
    : hours === 0 ? f.w.freeAlways : `${f.w.freeUntil(f.clockM(until), f.day(until))} ${fee > 0 ? f.w.thenFee(salon.name, feeText) : f.w.thenNoMove}`;
  return { fee, inside, until, text, feeNow: inside && a.status === "booked" ? fee : 0, canMove: !inside || a.status === "requested" };
}

// ------------------------------------------------------------------ words on screen

/** What went wrong, in the reader's language. */
export function ErrorLine({ error }: { error: unknown }) {
  const { language: lang } = useLanguage();
  const { w } = useWords();
  if (!error) return null;
  if (lang === "ar") return <ErrorNote error={new Error(ERRORS_AR[error instanceof ApiError ? error.code : ""] ?? w.wentWrong)} />;
  return <ErrorNote error={error} />;
}

/** Loading, the error with a way to try again, or the content. */
export function Wait<T>({ q, children, rows = 4, height }: { q: { data: T | undefined; isPending: boolean; error: unknown; refetch: () => unknown }; children: (d: T) => ReactNode; rows?: number; height?: number }) {
  const { w } = useWords();
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.error) return <View style={{ gap: 12, alignItems: "flex-start" }}><ErrorLine error={q.error} /><Button small kind="line" label={w.tryAgain} onPress={() => { void q.refetch(); }} testID="try-again" /></View>;
  return <Skeleton rows={rows} height={height} />;
}

/** A figure that carries a word too ("Thu 5:15"): the word order follows the language. */
export function Mixed(p: ComponentProps<typeof Num>) {
  const { rtl } = useLanguage();
  return <Num {...p} style={[rtl ? { writingDirection: "rtl" } : null, p.style]} />;
}

/** The change of language, at the top of every home, written in the other language. */
export function LanguageLink() {
  const { language: lang } = useLanguage();
  const { w } = useWords();
  return (
    <LinkText testID="language-switch" size={15} label={w.otherLanguage} onPress={() => {
      const to = lang === "ar" ? "en" : "ar";
      void language.set(to);
      // The account copy decides the language of the texts we send. Not worth stopping for.
      if (tokens.signedIn()) void api("/v1/me", { method: "PATCH", body: { language: to } }).catch(() => {});
    }} />
  );
}

export function HomeTop({ center }: { center?: boolean }) {
  const { salon, f } = useShop();
  const line = openLine(salon, f);
  if (center) {
    return (
      <View style={{ gap: 4 }}>
        <View style={{ alignItems: "flex-end" }}><LanguageLink /></View>
        <Display size={54} style={{ textAlign: "center" }} testID="salon-name">{salon.name}</Display>
        <Body size={15} tone="muted" testID="open-status" style={{ textAlign: "center" }}>{line.text}</Body>
      </View>
    );
  }
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Display size={22} testID="salon-name">{salon.name}</Display>
        <Body size={15} tone="muted" testID="open-status">{line.text}</Body>
      </View>
      <LanguageLink />
    </View>
  );
}

export function CustomerNav({ current }: { current: "home" | "visits" }) {
  const { slug, w } = useShop();
  return (
    <NavBar current={current} items={[
      { key: "home", label: w.home, onPress: () => current !== "home" && router.replace(`/s/${slug}`) },
      { key: "visits", label: w.visits, onPress: () => current !== "visits" && router.replace(`/s/${slug}/visits`) },
      { key: "account", label: w.account, onPress: () => router.push(tokens.signedIn() ? `/account?slug=${slug}` : `/sign-in?next=${encodeURIComponent(`/account?slug=${slug}`)}`) },
    ]} />
  );
}

// ------------------------------------------------------------------ surfaces

/** The same kit with the accent as paper: for the one thing on the page that matters most. */
function invert(t: Theme): Theme {
  const c = t.accent, p = t.onAccent;
  return { ...t, dark: contrast(c, "#FFFFFF") > contrast(c, "#000000"), ground: c, surface: c, raised: c, ink: p, muted: p, line: p, accent: p, onAccent: c, alert: p };
}
export function OnAccent({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <ThemeProvider theme={useMemo(() => invert(t), [t])}>{children}</ThemeProvider>;
}
/** An accent panel whose text and buttons are already right for it. */
export function AccentPanel({ children, gap = 14 }: { children: ReactNode; gap?: number }) {
  const t = useTheme();
  return <View style={{ backgroundColor: t.accent, borderRadius: Math.min(t.radius, 24), padding: 20, gap }}><OnAccent>{children}</OnAccent></View>;
}
/** Waiting in line and days off are shown after hours. Other themes keep their own paper. */
export function Night({ children }: { children: ReactNode }) {
  const t = useTheme();
  return t.name === "ledger" && t.accent === THEMES.ledger.accent ? <ThemeProvider theme={THEMES.afterhours}>{children}</ThemeProvider> : <>{children}</>;
}

/** A time that can be tapped on an accent panel or in a grid. */
export function OutlineChip({ label, onPress, testID, on, a11y }: { label: string; onPress: () => void; testID?: string; on?: boolean; a11y?: string }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={a11y ?? label} aria-selected={!!on} onPress={onPress}
      style={({ pressed }) => ({ flexGrow: 1, flexBasis: 78, minHeight: 46, paddingHorizontal: 2, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: t.ink, borderRadius: Math.min(t.radius, 23), backgroundColor: on ? t.accent : "transparent", opacity: pressed ? 0.7 : 1 })}>
      {/* The typewriter face is wider: a day and a time must still fit three in a row. */}
      <Mixed size={t.type.numScale < 0.8 ? 14 : 18} tone={on ? "onAccent" : "ink"}>{label}</Mixed>
    </Pressable>
  );
}

/** Small paper tile: a word and its price. */
export function Tile({ label, right, onPress, testID }: { label: string; right?: string; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => ({ flexGrow: 1, flexBasis: "47%", minHeight: 64, paddingHorizontal: 14, paddingVertical: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, backgroundColor: t.raised, borderRadius: Math.min(t.radius, 24), opacity: pressed ? 0.75 : 1 })}>
      <Body size={15} weight="semi" style={{ flexShrink: 1 }}>{label}</Body>
      {right && <Num size={20}>{right}</Num>}
    </Pressable>
  );
}

/** The time a page is about. */
export function BigTime({ children, size = 104, tone, struck, testID }: { children: string; size?: number; tone?: Tone; struck?: boolean; testID?: string }) {
  const { rtl } = useLanguage();
  const { width } = useWindowDimensions();
  // A zoomed page is a narrow one: the time gets smaller before it loses a digit.
  const fit = Math.min(1, Math.max(0.5, (width - 30) / 310));
  return <Num testID={testID} size={Math.round(size * fit)} tone={struck ? "muted" : tone} style={[{ alignSelf: "flex-start", flexShrink: 0, textAlign: rtl ? "right" : "left" }, struck ? { textDecorationLine: "line-through" } : null]}>{children}</Num>;
}

/** Nothing here yet, and the way to start. */
export function Nothing({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <View style={{ flex: 1, justifyContent: "center", gap: 14, paddingVertical: 24 }}>
      <Tally count={0} of={5} height={96} /><Display size={34}>{title}</Display>{text && <Body tone="muted">{text}</Body>}{action}
    </View>
  );
}

/** Two buttons side by side that stack when the text is large or long. */
export const Pair = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>{children}</View>;

export function Dotted() {
  const t = useTheme();
  return <View style={{ flex: 1, minWidth: 12, borderBottomWidth: 1, borderStyle: "dotted", borderColor: t.muted, marginBottom: 5 }} />;
}
export function RowLink({ title, sub, onPress, lead, testID, strong }: { title: string; sub?: string; onPress: () => void; lead?: ReactNode; testID?: string; strong?: boolean }) {
  const t = useTheme();
  return (
    <View>
      {strong ? <View style={{ height: 1.5, backgroundColor: t.ink }} /> : <Hairline />}
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={sub ? `${title}. ${sub}` : title} onPress={onPress} style={({ pressed }) => ({ minHeight: 70, flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: pressed ? t.surface : "transparent" })}>
        {lead}
        <View style={{ flex: 1, minWidth: 0 }}><Body weight="semi">{title}</Body>{sub && <Body size={15} tone="muted">{sub}</Body>}</View>
        <Icon name="next" size={20} color={t.accent} weight={2.4} />
      </Pressable>
      <Hairline />
    </View>
  );
}

// ------------------------------------------------------------------ comb and days

/** The day comb. Tap or drag along it to land on the nearest open time. Chips below do the same for a screen reader. */
export function TapComb({ from, to, busy, mark, now, label, onHour, height = 100 }: { from: number; to: number; busy: CombSpan[]; mark?: CombSpan | null; now?: number | null; label: string; onHour?: (h: number) => void; height?: number }) {
  const { rtl } = useLanguage();
  const width = useRef(1);
  const at = (x: number) => {
    const p = Math.max(0, Math.min(1, x / width.current));
    onHour?.(from + (rtl ? 1 - p : p) * (to - from));
  };
  return (
    <View testID="day-comb" onLayout={(e) => { width.current = e.nativeEvent.layout.width || 1; }}>
      <Comb from={from} to={to} busy={busy} mark={mark} now={now} label={label} height={height} />
      {onHour && (
        <View aria-hidden style={{ position: "absolute", inset: 0 }} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
          onResponderGrant={(e) => at(e.nativeEvent.locationX)} onResponderMove={(e) => at(e.nativeEvent.locationX)} />
      )}
    </View>
  );
}

export interface DayCell { date: string; weekday: number; day: string; off: boolean; full?: boolean }
export function DayStrip({ days, value, onChange }: { days: DayCell[]; value: string; onChange: (date: string) => void }) {
  const t = useTheme();
  const { f, w } = useShop();
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const i = days.findIndex((d) => d.date === value);
  useEffect(() => {
    // A chosen day far along the strip should not sit off the edge.
    if (i > 4 && !f.rtl) ref.current?.scrollTo({ x: (i - 2) * 62, animated: false });
  }, [f.rtl, i]);
  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} style={{ marginHorizontal: -24 }} contentInset={{ left: 24, right: 24 }}>
      <View style={{ width: 18 }} />
      {days.map((d) => {
        const on = d.date === value;
        return (
          <Pressable key={d.date} testID={`day-${d.date}`} disabled={d.off} accessibilityRole="button" accessibilityLabel={`${f.names.days[d.weekday - 1]} ${d.day}${d.off ? `, ${w.closed}` : ""}`} aria-selected={on} aria-disabled={d.off} onPress={() => onChange(d.date)}
            style={{ width: 56, minHeight: 70, paddingVertical: 8, alignItems: "center", justifyContent: "center", gap: 2, borderRadius: Math.min(t.radius, 18), backgroundColor: on ? t.ink : d.off ? "transparent" : t.raised }}>
            <Body size={14} tone={on ? "ground" : d.off ? "muted" : "ink"}>{f.names.daysShort[d.weekday - 1]}</Body>
            <Num size={24} tone={on ? "ground" : d.off || d.full ? "muted" : "ink"} style={d.full && !on ? { textDecorationLine: "line-through" } : undefined}>{d.day}</Num>
          </Pressable>
        );
      })}
      <View style={{ width: 18 }} />
    </ScrollView>
  );
}

// ------------------------------------------------------------------ clocks and the outside world

/** Seconds left until an instant, ticking. Null without one. */
export function useSecondsLeft(until: string | null | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  return until ? Math.max(0, Math.ceil((Date.parse(until) - now) / 1000)) : null;
}
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
/** Now, refreshed every half minute. */
export function useNow(every = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}

export const call = (phone: string) => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, "")}`).catch(() => {});
export const openMaps = (address: string) => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(plain(address))}`).catch(() => {});

/** The phone's share sheet. A browser without one gets the text copied. Says which happened. */
export async function shareText(text: string): Promise<"shared" | "copied" | "no"> {
  const message = plain(text);
  try {
    if (Platform.OS === "web" && !globalThis.navigator?.share) {
      await globalThis.navigator.clipboard.writeText(message);
      return "copied";
    }
    await Share.share({ message });
    return "shared";
  } catch {
    return "no";
  }
}
export function useShare() {
  const { w } = useWords();
  const [done, setDone] = useState(false);
  return { share: async (text: string) => { if ((await shareText(text)) === "copied") setDone(true); }, note: done ? <Body size={15} tone="muted" accessibilityRole="alert">{w.copied}</Body> : null };
}

/** A calendar file in a browser. On a phone, the calendar page that opens in its calendar app. */
export function addToCalendar(a: Appointment, salon: Salon, what: string) {
  const title = plain(what);
  const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d+/, "");
  const where = a.place === "home" ? (a.address?.line1 ?? "") : plain(salon.branch.address);
  if (Platform.OS === "web") {
    const esc = (v: string) => v.replace(/([\\;,])/g, "\\$1").replace(/\n/g, "\\n");
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Closeout//EN", "BEGIN:VEVENT", `UID:${a.id}@closeout`, `DTSTAMP:${stamp(new Date().toISOString())}`, `DTSTART:${stamp(a.start)}`, `DTEND:${stamp(a.end)}`, `SUMMARY:${esc(title)}`, `LOCATION:${esc(where)}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: "visit.ics" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  const p = new URLSearchParams({ action: "TEMPLATE", text: title, dates: `${stamp(a.start)}/${stamp(a.end)}`, location: where });
  void Linking.openURL(`https://calendar.google.com/calendar/render?${p}`).catch(() => {});
}
