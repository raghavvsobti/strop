/**
 * The Closeout component kit. Screens are built from these, so a theme change reaches everything.
 * The ideas: a day sheet row has a figure in the margin, then a double rule, then the entry.
 * A closed total sits over a double rule. Counts are tallies. A day is a comb.
 */
import * as Haptics from "expo-haptics";
import { type ReactNode, useEffect, useId } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, Text as RNText,
  type TextProps, TextInput, type TextInputProps, View, type ViewStyle,
} from "react-native";
import Animated, { Easing, FadeIn, ReduceMotion, SlideInDown, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSpring, withTiming } from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path, Polygon } from "react-native-svg";
import { useLanguage } from "../i18n/language";
import { useTheme } from "../theme/ThemeProvider";
import { SPACE } from "../theme/tokens";

/** The few words the kit says by itself. */
const WORDS_KIT = {
  en: { back: "Back", close: "Close", again: "Try again", loading: "Loading", wrong: "Something went wrong. Try again.", cut: ["Neck", "Sides", "Crown", "Top"], cutLabel: (n: number, a: number, b: number, t: number) => `Neck ${n}, sides ${a} to ${b}, top ${t} millimetres` },
  ar: { back: "رجوع", close: "إغلاق", again: "حاول مرة أخرى", loading: "جارٍ التحميل", wrong: "حدث خطأ. حاول مرة أخرى.", cut: ["الرقبة", "الجوانب", "القمة", "الأعلى"], cutLabel: (n: number, a: number, b: number, t: number) => `الرقبة ${n}، الجوانب ${a} إلى ${b}، الأعلى ${t} مليمتر` },
};
const useWords = () => WORDS_KIT[useLanguage().language];

/** Which way a block reads. On the web start and end follow this prop, not the style, so set both. Phones ignore it. */
export const flow = (dir: "ltr" | "rtl") => ({ dir }) as object;

export type Tone = "ink" | "muted" | "accent" | "onAccent" | "alert" | "ground";
export function useTone(tone: Tone = "ink") {
  const t = useTheme();
  return { ink: t.ink, muted: t.muted, accent: t.accent, onAccent: t.onAccent, alert: t.alert, ground: t.ground }[tone];
}
const tap = () => {
  if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
};
const spring = { damping: 22, stiffness: 420, reduceMotion: ReduceMotion.System };

// ------------------------------------------------------------------ type

/** Headline. Give the screen's one title `header`, the default. */
export function Display({ size = 38, tone, style, children, ...p }: TextProps & { size?: number; tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  const { rtl } = useLanguage();
  return (
    <RNText accessibilityRole="header" maxFontSizeMultiplier={1.4} {...p}
      style={[{ fontFamily: t.type.head, fontSize: size, lineHeight: size * (rtl ? 1.4 : 1.08), letterSpacing: rtl ? 0 : -size * 0.022, color, textTransform: t.type.headUpper ? "uppercase" : "none" }, rtl ? { writingDirection: "rtl" } : null, style]}>
      {children}
    </RNText>
  );
}

export function Body({ size = 16, tone, weight, style, ...p }: TextProps & { size?: number; tone?: Tone; weight?: "regular" | "medium" | "semi" }) {
  const t = useTheme();
  const color = useTone(tone);
  const { rtl } = useLanguage();
  const family = weight === "semi" ? t.type.semi : weight === "medium" ? t.type.medium : t.type.text;
  return <RNText {...p} style={[{ fontFamily: family, fontSize: size, lineHeight: size * 1.4, color }, rtl ? { writingDirection: "rtl" } : null, style]} />;
}

/** Figures: times, money, counts. Tabular, condensed, never wrapped. */
export function Num({ size = 21, tone, style, ...p }: TextProps & { size?: number; tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  const s = size >= 54 ? size * t.type.numScale : size;
  return (
    <RNText numberOfLines={1} maxFontSizeMultiplier={size >= 54 ? 1.1 : 1.5} {...p}
      style={[{ fontFamily: t.type.num, fontSize: s, lineHeight: s * 1.08, letterSpacing: size >= 54 ? -s * 0.02 : 0, color, fontVariant: ["tabular-nums"], writingDirection: "ltr" }, style]} />
  );
}

// ------------------------------------------------------------------ icons and marks

const ICONS = {
  back: "M15 4L7 12L15 20", next: "M9 4L17 12L9 20", close: "M5 5L19 19M19 5L5 19", check: "M4 12.5L9.5 18L20 6", plus: "M12 4V20M4 12H20", minus: "M4 12H20",
  pin: "M12 21C12 21 19 14.5 19 9.5A7 7 0 0 0 5 9.5C5 14.5 12 21 12 21ZM12 7.4A2.1 2.1 0 1 0 12 11.6A2.1 2.1 0 1 0 12 7.4",
  phone: "M5 3H9L11 9L8 11C9 13.5 10.5 15 13 16L15 13L21 15V19C21 20 20 21 19 21C11 21 3 13 3 5C3 4 4 3 5 3Z",
  search: "M10.5 4A6.5 6.5 0 1 0 10.5 17A6.5 6.5 0 1 0 10.5 4M15.5 15.5L21 21", scan: "M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15M7 12H17",
  menu: "M4 7H20M4 12H20M4 17H20",
} as const;
export type IconName = keyof typeof ICONS;
export function Icon({ name, size = 20, color, weight = 1.9 }: { name: IconName; size?: number; color?: string; weight?: number }) {
  const t = useTheme();
  const { rtl } = useLanguage();
  const flip = rtl && (name === "back" || name === "next");
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={flip ? { transform: [{ scaleX: -1 }] } : undefined} aria-hidden>
      <Path d={ICONS[name]} fill="none" stroke={color ?? t.ink} strokeWidth={weight} />
    </Svg>
  );
}

/** The cut: a slanted bar that marks where you are. */
export function CutMark({ width = 26, color }: { width?: number; color?: string }) {
  const t = useTheme();
  const h = (width * 12) / 26;
  return (
    <Svg width={width} height={h} viewBox="0 0 26 12" aria-hidden>
      <Polygon points="0,8 26,0 26,4 0,12" fill={color ?? t.accent} />
    </Svg>
  );
}

export function Radio({ on, square }: { on: boolean; square?: boolean }) {
  const t = useTheme();
  if (!square) return <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: on ? 7 : 2, borderColor: on ? t.accent : t.muted }} />;
  return (
    <View style={{ width: 24, height: 24, borderRadius: 2, borderWidth: 2, borderColor: on ? t.accent : t.muted, backgroundColor: on ? t.accent : "transparent", alignItems: "center", justifyContent: "center" }}>
      {on && <Icon name="check" size={16} weight={3} color={t.onAccent} />}
    </View>
  );
}

// ------------------------------------------------------------------ page

/**
 * One screen. `header` stays at the top, `footer` (the main action) and `nav` stay at the bottom.
 * maxWidth: 560 for phone flows, 1180 for owner pages on a desktop.
 */
export function Screen({ children, header, footer, nav, scroll = true, maxWidth = 560, gap = 24, onRefresh, refreshing }: {
  children: ReactNode; header?: ReactNode; footer?: ReactNode; nav?: ReactNode; scroll?: boolean; maxWidth?: number; gap?: number; onRefresh?: () => void; refreshing?: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { rtl } = useLanguage();
  const pad = { width: "100%" as const, maxWidth, alignSelf: "center" as const, paddingHorizontal: SPACE(3) };
  const inner = <View style={{ ...pad, gap, paddingTop: header ? SPACE(1) : SPACE(3), paddingBottom: SPACE(3), flexGrow: 1 }}>{children}</View>;
  return (
    <SafeAreaView {...flow(rtl ? "rtl" : "ltr")} style={{ flex: 1, backgroundColor: t.ground, direction: rtl ? "rtl" : "ltr" }} edges={["top", "left", "right"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {header && <View style={{ ...pad, paddingTop: SPACE(1) }}>{header}</View>}
        {scroll ? (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
            refreshControl={onRefresh && Platform.OS !== "web" ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.accent} /> : undefined}>
            {inner}
          </ScrollView>
        ) : <View style={{ flex: 1 }}>{inner}</View>}
        {footer && (
          <View style={{ borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.ground, paddingTop: 14, paddingBottom: nav ? 14 : 14 + insets.bottom }}>
            <View style={{ ...pad, gap: 10 }}>{footer}</View>
          </View>
        )}
        {nav && <View style={{ borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.ground, paddingBottom: insets.bottom }}>{nav}</View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Back or close, a quiet title, and room for one thing on the right. */
export function TopBar({ onBack, title, right, close }: { onBack?: () => void; title?: string; right?: ReactNode; close?: boolean }) {
  const w = useWords();
  return (
    <View style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4 }}>
      {onBack && (
        <Pressable testID="go-back" accessibilityRole="button" accessibilityLabel={close ? w.close : w.back} onPress={onBack} style={{ width: 44, height: 44, marginStart: -12, alignItems: "center", justifyContent: "center" }}>
          <Icon name={close ? "close" : "back"} size={22} />
        </Pressable>
      )}
      <Body weight="semi" numberOfLines={1} style={{ flex: 1 }}>{title ?? ""}</Body>
      {right}
    </View>
  );
}

/** Bottom tabs. The cut marks the open one. */
export function NavBar({ items, current }: { items: { key: string; label: string; onPress: () => void; badge?: number }[]; current: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", maxWidth: 560, width: "100%", alignSelf: "center", paddingHorizontal: 8 }}>
      {items.map((i) => {
        const on = i.key === current;
        return (
          <Pressable key={i.key} testID={`tab-${i.key}`} accessibilityRole="tab" aria-selected={on} onPress={() => { tap(); i.onPress(); }} style={{ flex: 1, minHeight: 58, alignItems: "center", justifyContent: "center", gap: 6 }}>
            <View style={{ height: 12 }}>{on && <CutMark />}</View>
            <Body size={14} weight={on ? "semi" : "regular"} tone={on ? "ink" : "muted"}>{i.label}{i.badge ? ` ${i.badge}` : ""}</Body>
            {!on && !!i.badge && <View style={{ position: "absolute", top: 8, width: 8, height: 8, borderRadius: 4, backgroundColor: t.accent }} />}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Content rises into place on arrival. Holds still under Reduce Motion. */
export function Rise({ children, delay = 0, gap = 24 }: { children: ReactNode; delay?: number; gap?: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withDelay(delay, withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
  }, [delay, p]);
  const style = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 10 }] }));
  return <Animated.View style={[{ gap }, style]}>{children}</Animated.View>;
}

/** A sheet from the bottom, for one decision. */
export function Sheet({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: ReactNode; label: string }) {
  const w = useWords();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { rtl } = useLanguage();
  if (!open) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: "flex-end" }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Animated.View entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)} style={{ position: "absolute", inset: 0, backgroundColor: "#000", opacity: 0.5 }}>
          <Pressable accessibilityLabel={w.close} onPress={onClose} style={{ flex: 1 }} />
        </Animated.View>
        <Animated.View entering={SlideInDown.duration(240).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System)} accessibilityViewIsModal accessibilityLabel={label}
          {...flow(rtl ? "rtl" : "ltr")} style={{ backgroundColor: t.surface, borderTopWidth: 1.5, borderTopColor: t.ink, width: "100%", maxWidth: 560, alignSelf: "center", maxHeight: "90%", direction: rtl ? "rtl" : "ltr" }}>
          <View style={{ height: 3 }} /><View style={{ height: 1.5, backgroundColor: t.ink }} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: SPACE(3), paddingBottom: SPACE(3) + insets.bottom, gap: 18 }}>{children}</ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ------------------------------------------------------------------ actions

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
export type ButtonKind = "primary" | "line" | "quiet" | "stop";

/** primary: one per screen. line: the other way. quiet: small and repeated. stop: ends or removes something. */
export function Button({ label, onPress, kind = "primary", right, disabled, busy, testID, small, icon, flex }: {
  label: string; onPress: () => void; kind?: ButtonKind; right?: string; disabled?: boolean; busy?: boolean; testID?: string; small?: boolean; icon?: IconName; flex?: number;
}) {
  const t = useTheme();
  const scale = useSharedValue(1);
  const press = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const look = { primary: { bg: t.accent, fg: t.onAccent, line: t.accent }, line: { bg: "transparent", fg: t.ink, line: t.ink }, quiet: { bg: t.raised, fg: t.ink, line: t.raised }, stop: { bg: "transparent", fg: t.alert, line: t.alert } }[kind];
  return (
    <AnimatedPressable testID={testID} accessibilityRole="button" accessibilityLabel={right ? `${label}, ${right}` : label} aria-disabled={!!disabled} aria-busy={!!busy} disabled={disabled || busy}
      onPressIn={() => { scale.value = withSpring(0.975, spring); }} onPressOut={() => { scale.value = withSpring(1, spring); }} onPress={() => { tap(); onPress(); }}
      style={[{ flex, minHeight: small ? 44 : 56, paddingHorizontal: small ? 14 : 20, paddingVertical: 8, borderRadius: Math.min(t.radius, 28), borderWidth: 1.5, borderColor: look.line, backgroundColor: look.bg, flexDirection: "row", alignItems: "center", justifyContent: right ? "space-between" : "center", gap: 10, opacity: disabled ? 0.45 : 1 }, press]}>
      {busy ? <ActivityIndicator color={look.fg} style={{ flex: right ? 0 : undefined }} /> : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 }}>
            {icon && <Icon name={icon} size={18} color={look.fg} weight={2.2} />}
            <Body size={small ? 15 : 17} weight="semi" style={{ color: look.fg, flexShrink: 1, textAlign: right ? "auto" : "center" }}>{label}</Body>
          </View>
          {right && <Num size={22} style={{ color: look.fg }}>{right}</Num>}
        </>
      )}
    </AnimatedPressable>
  );
}

export function LinkText({ label, onPress, tone = "accent", testID, size = 16 }: { label: string; onPress: () => void; tone?: Tone; testID?: string; size?: number }) {
  return (
    <Pressable testID={testID} accessibilityRole="link" onPress={onPress} style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}>
      <Body size={size} weight="semi" tone={tone} style={{ textDecorationLine: "underline" }}>{label}</Body>
    </Pressable>
  );
}

/** A few exclusive choices in one strip. */
export function Segmented<T extends string>({ items, value, onChange, label }: { items: { key: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", gap: 2, padding: 3, backgroundColor: t.raised, borderRadius: Math.min(t.radius + 1, 24) }}>
      {items.map((i) => {
        const on = i.key === value;
        return (
          <Pressable key={i.key} testID={`seg-${i.key}`} accessibilityRole="radio" aria-checked={on} onPress={() => { tap(); onChange(i.key); }}
            style={{ flex: 1, minHeight: 44, paddingHorizontal: 6, alignItems: "center", justifyContent: "center", borderRadius: Math.min(t.radius, 21), backgroundColor: on ? t.ink : "transparent" }}>
            <Body size={15} weight={on ? "semi" : "regular"} tone={on ? "ground" : "ink"} style={{ textAlign: "center" }}>{i.label}</Body>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Toggle({ on, onChange, label, testID, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; testID?: string; disabled?: boolean }) {
  const t = useTheme();
  const x = useSharedValue(on ? 1 : 0);
  useEffect(() => { x.value = withSpring(on ? 1 : 0, spring); }, [on, x]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * 26 }] }));
  return (
    <Pressable testID={testID} accessibilityRole="switch" accessibilityLabel={label} aria-checked={on} aria-disabled={!!disabled} disabled={disabled} onPress={() => { tap(); onChange(!on); }} {...flow("ltr")} style={{ minHeight: 44, justifyContent: "center", opacity: disabled ? 0.45 : 1, direction: "ltr" }}>
      <View style={{ width: 52, height: 30, padding: 3, borderRadius: Math.min(t.radius, 15), backgroundColor: on ? t.accent : t.line }}>
        <Animated.View style={[{ width: 20, height: 24, borderRadius: Math.min(t.radius, 12), backgroundColor: on ? t.onAccent : t.surface }, knob]} />
      </View>
    </Pressable>
  );
}

/** A pickable time or amount. */
export function Chip({ label, on, onPress, testID, disabled, size = 22 }: { label: string; on: boolean; onPress: () => void; testID?: string; disabled?: boolean; size?: number }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" aria-selected={on} aria-disabled={!!disabled} disabled={disabled} onPress={() => { tap(); onPress(); }}
      style={({ pressed }) => ({ flexGrow: 1, flexBasis: 74, minHeight: 48, paddingHorizontal: 6, alignItems: "center", justifyContent: "center", borderRadius: Math.min(t.radius, 24), backgroundColor: on ? t.accent : disabled ? "transparent" : t.surface, opacity: pressed ? 0.75 : 1 })}>
      <Num size={size} tone={on ? "onAccent" : disabled ? "muted" : "ink"} style={disabled ? { textDecorationLine: "line-through" } : undefined}>{label}</Num>
    </Pressable>
  );
}

// ------------------------------------------------------------------ the day sheet

export function Hairline({ style }: { style?: ViewStyle }) {
  const t = useTheme();
  return <View style={[{ height: 1, backgroundColor: t.line }, style]} />;
}

/**
 * One line of the day sheet: figure in the margin, double rule, entry, amount.
 * Stack rows with no gap between them. Pass `first` on the top one.
 */
export function SheetRow({ left, title, sub, right, onPress, first, selected, testID, struck, lead = 64, leftTone, tone, minHeight = 64, label, role }: {
  left?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; onPress?: () => void; first?: boolean; selected?: boolean; testID?: string; struck?: boolean; lead?: number; leftTone?: Tone; tone?: Tone; minHeight?: number; label?: string; role?: "button" | "radio" | "checkbox" | "link";
}) {
  const t = useTheme();
  const text = struck ? ({ textDecorationLine: "line-through" } as const) : undefined;
  const body = (
    <>
      <View style={{ width: lead, justifyContent: "center", paddingStart: selected ? 10 : 0 }}>
        {typeof left === "string" || typeof left === "number" ? <Num tone={leftTone} numberOfLines={2} style={[{ alignSelf: "flex-start" }, text]}>{left}</Num> : left}
      </View>
      <View style={{ width: 3, borderStartWidth: 1, borderEndWidth: 1, borderColor: t.line }} />
      <View style={{ flex: 1, minWidth: 0, justifyContent: "center", paddingVertical: 10, paddingStart: 14, paddingEnd: 12, gap: 1 }}>
        {typeof title === "string" ? <Body weight="semi" tone={tone} style={[{ lineHeight: 21 }, text]}>{title}</Body> : title}
        {typeof sub === "string" ? (sub ? <Body size={14} tone="muted" style={{ lineHeight: 19 }}>{sub}</Body> : null) : sub}
      </View>
      {right !== undefined && right !== null && (
        <View style={{ justifyContent: "center", alignItems: "flex-end", paddingEnd: selected ? 10 : 0, flexShrink: 0 }}>{typeof right === "string" ? <Num style={text}>{right}</Num> : right}</View>
      )}
    </>
  );
  const style = { flexDirection: "row" as const, minHeight, borderBottomWidth: 1, borderTopWidth: first ? 1 : 0, borderColor: t.line, backgroundColor: selected ? t.surface : "transparent" };
  if (!onPress) return <View testID={testID} style={style}>{body}</View>;
  return (
    <Pressable testID={testID} accessibilityRole={role ?? "button"} accessibilityLabel={label} aria-checked={role === "radio" || role === "checkbox" ? !!selected : undefined} onPress={() => { tap(); onPress(); }} style={({ pressed }) => [style, pressed && { backgroundColor: t.surface }]}>
      {body}
    </Pressable>
  );
}
/** The arrow for a row that opens something. */
export const RowArrow = () => { const t = useTheme(); return <Icon name="next" size={20} color={t.muted} />; };

export function MoneyLine({ label, value, sub, strong, tone, testID }: { label: string; value: string; sub?: string; strong?: boolean; tone?: Tone; testID?: string }) {
  return (
    <View style={{ minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
      <View style={{ flexShrink: 1 }}><Body weight={strong ? "semi" : "regular"} tone={tone}>{label}</Body>{sub && <Body size={14} tone="muted">{sub}</Body>}</View>
      <Num testID={testID} size={strong ? 30 : 21} tone={tone}>{value}</Num>
    </View>
  );
}

/** A final figure: single rule above, double rule below. */
export function TotalLine({ label, value, size = 44, testID }: { label: string; value: string; size?: number; testID?: string }) {
  const t = useTheme();
  return (
    <View style={{ borderTopWidth: 1.5, borderColor: t.ink }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16, paddingVertical: 10 }}>
        <Body size={17} weight="semi" style={{ flexShrink: 1 }}>{label}</Body>
        <Num testID={testID} size={size}>{value}</Num>
      </View>
      <View style={{ height: 1.5, backgroundColor: t.ink }} /><View style={{ height: 2 }} /><View style={{ height: 1.5, backgroundColor: t.ink }} />
    </View>
  );
}

export function Panel({ children, style, accent }: { children: ReactNode; style?: ViewStyle; accent?: boolean }) {
  const t = useTheme();
  return <View style={[{ backgroundColor: accent ? t.accent : t.surface, borderRadius: Math.min(t.radius, 24), padding: 18, gap: 14 }, style]}>{children}</View>;
}

/** The first letter of a name, as a tile. */
export function Initial({ name, size = 44, on }: { name: string; size?: number; on?: boolean }) {
  const t = useTheme();
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: Math.min(t.radius, size / 2), backgroundColor: on ? t.accent : t.raised, alignItems: "center", justifyContent: "center" }}>
      <Num size={Math.min(size * 0.6, 53)} tone={on ? "onAccent" : "ink"}>{name.trim().charAt(0).toUpperCase() || "?"}</Num>
    </View>
  );
}

export function Section({ title, action, children, gap = 10 }: { title: string; action?: ReactNode; children: ReactNode; gap?: number }) {
  return (
    <View style={{ gap }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, minHeight: 28 }}>
        <Body size={18} weight="semi" accessibilityRole="header" style={{ flexShrink: 1 }}>{title}</Body>{action}
      </View>
      {children}
    </View>
  );
}

// ------------------------------------------------------------------ tally, comb, rating

/** A count as tally marks: every fifth stroke cuts the four before it. `of` shows the empty places too. */
export function Tally({ count, of, height = 44, color, gap = 12 }: { count: number; of?: number; height?: number; color?: string; gap?: number }) {
  const t = useTheme();
  const ink = color ?? t.ink;
  const total = Math.max(of ?? count, count);
  const groups = Array.from({ length: Math.ceil(total / 5) }, (_, g) => ({ n: Math.max(0, Math.min(5, count - g * 5)), slots: Math.min(5, total - g * 5) }));
  return (
    <View accessible accessibilityLabel={of ? `${count} of ${of}` : String(count)} {...flow("ltr")} style={{ flexDirection: "row", flexWrap: "wrap", gap, direction: "ltr" }}>
      {groups.map(({ n, slots }, g) => {
        const full = n === 5;
        const cols = full ? 4 : Math.min(4, Math.max(n, of ? slots : n));
        const w = full ? 96 : cols * 19 - 8;
        return (
          <Svg key={g} width={(w * height) / 96} height={height} viewBox={`${full ? 0 : 14} 0 ${w} 96`} aria-hidden>
            {full ? (
              <>
                {[0, 1, 2, 3].map((i) => { const x = 14 + i * 19, c = (q: number) => 71 - (46 * (q - 2)) / 92; return <Path key={i} fill={ink} d={`M${x} 8H${x + 11}V${c(x + 11) - 11.8}L${x} ${c(x) - 11.8}ZM${x} ${c(x) + 11.8}L${x + 11} ${c(x + 11) + 11.8}V88H${x}Z`} />; })}
                <Path fill={t.accent} d="M2 64.8L94 18.8V31.2L2 77.2Z" />
              </>
            ) : Array.from({ length: cols }, (_, i) => <Path key={i} fill={i < n ? ink : t.line} d={i < n ? `M${14 + i * 19} 8H${25 + i * 19}V88H${14 + i * 19}Z` : `M${14 + i * 19} 66H${25 + i * 19}V88H${14 + i * 19}Z`} />)}
          </Svg>
        );
      })}
    </View>
  );
}

function Stroke({ h, color, width }: { h: number; color: string; width: number }) {
  const v = useSharedValue(h);
  useEffect(() => { v.value = withTiming(h, { duration: 220, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }); }, [h, v]);
  const st = useAnimatedStyle(() => ({ height: v.value }));
  return <Animated.View style={[{ width, backgroundColor: color }, st]} />;
}

export interface CombSpan { start: number; end: number }
/**
 * A day as a comb, one stroke per quarter hour. Times are hours as decimals (16.5 = 4:30 pm).
 * busy: taken time. By default open time is tall (a customer looks for room);
 * `tall="busy"` flips it (a barber looks at bookings). `mark` is the chosen span, `now` a red line.
 */
export function Comb({ from, to, busy, mark, now, tall = "open", height = 92, labels = true, label }: {
  from: number; to: number; busy: CombSpan[]; mark?: CombSpan | null; now?: number | null; tall?: "open" | "busy"; height?: number; labels?: boolean; label?: string;
}) {
  const t = useTheme();
  const { rtl } = useLanguage();
  const n = Math.max(1, Math.round((to - from) * 4));
  const base = height - (labels ? 22 : 0);
  const hours = Array.from({ length: Math.ceil(to - from) }, (_, i) => Math.ceil(from) + i).filter((h) => h < to);
  const step = hours.length > 10 ? 2 : 1;
  return (
    <View accessible accessibilityLabel={label ?? "The day by quarter hour"} style={{ height, width: "100%" }}>
      <View style={{ height: base, flexDirection: "row", alignItems: "flex-end" }}>
        {Array.from({ length: n }, (_, i) => {
          const at = from + i / 4;
          const taken = busy.some((b) => at >= b.start - 1e-6 && at < b.end - 1e-6);
          const chosen = !!mark && at >= mark.start - 1e-6 && at < mark.end - 1e-6;
          const up = tall === "busy" ? taken : !taken;
          const past = now != null && at < now;
          const color = chosen ? t.accent : past ? (up ? t.muted : t.line) : up ? t.ink : t.muted;
          return <View key={i} style={{ flex: 1, height: base, justifyContent: "flex-end" }}><Stroke h={chosen ? base : up ? base * 0.72 : base * 0.2} color={color} width={height < 40 ? (n > 48 ? 2 : 3) : n > 48 ? 3 : 4} /></View>;
        })}
        {now != null && now > from && now < to && <View style={{ position: "absolute", top: 0, bottom: -5, width: 1.5, backgroundColor: t.alert, start: `${((now - from) / (to - from)) * 100}%` }} />}
      </View>
      {labels && (
        <View style={{ height: 22, justifyContent: "flex-end" }}>
          {hours.map((h, i) => i % step === 0 && <View key={h} style={{ position: "absolute", bottom: 0, start: `${((h - from) / (to - from)) * 100}%` }}><Num size={14} tone="muted">{((h + 11) % 12) + 1}</Num></View>)}
        </View>
      )}
    </View>
  );
}

/** Lengths in millimetres into a head of hair, from neckline (left) to front (right). */
export function cutProfile(c: { neckMm: number; sidesFromMm: number; sidesToMm: number; topMm: number }, n = 32): number[] {
  const ease = (x: number) => x * x * (3 - 2 * x);
  return Array.from({ length: n }, (_, i) => {
    const p = i / (n - 1);
    if (p < 0.08) return c.neckMm;
    if (p < 0.5) return c.sidesFromMm + (c.sidesToMm - c.sidesFromMm) * ((p - 0.08) / 0.42);
    if (p < 0.8) return c.sidesToMm + (c.topMm - c.sidesToMm) * ease((p - 0.5) / 0.3);
    return c.topMm * (p > 0.96 ? 0.97 : 1);
  });
}
/** A haircut drawn as a comb: stroke height is hair length. */
export function CutComb({ cut, height = 140, hot }: { cut: { neckMm: number; sidesFromMm: number; sidesToMm: number; topMm: number }; height?: number; hot?: "neck" | "sides" | "top" | null }) {
  const w = useWords();
  const t = useTheme();
  const v = cutProfile(cut);
  const max = Math.max(10, ...v);
  const base = height - 26;
  const part = (i: number) => (i < 3 ? "neck" : i < 17 ? "sides" : "top");
  return (
    <View accessible accessibilityLabel={w.cutLabel(cut.neckMm, cut.sidesFromMm, cut.sidesToMm, cut.topMm)} {...flow("ltr")} style={{ height, direction: "ltr" }}>
      <View style={{ height: base, flexDirection: "row", alignItems: "flex-end", borderBottomWidth: 2, borderColor: t.ink }}>
        {v.map((x, i) => <View key={i} style={{ flex: 1 }}><Stroke width={5} h={Math.max(3, (x / max) * (base - 8))} color={hot === part(i) ? t.accent : t.ink} /></View>)}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 4 }}>{w.cut.map((l) => <Body key={l} size={14} tone="muted">{l}</Body>)}</View>
    </View>
  );
}

/** A rating shown as five strokes that fill from the bottom. */
export function RateMark({ value, height = 26 }: { value: number; height?: number }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${value} out of 5`} {...flow("ltr")} style={{ flexDirection: "row", gap: 5, direction: "ltr" }}>
      {[0, 1, 2, 3, 4].map((i) => { const f = Math.max(0, Math.min(1, value - i)); return <View key={i} style={{ width: 6, height, backgroundColor: t.line, justifyContent: "flex-end" }}><View style={{ height: height * f, backgroundColor: t.accent }} /></View>; })}
    </View>
  );
}
const WORDS = ["", "Not right", "Some of it", "Fine", "Nearly there", "Exactly right"];
/** Rate by tapping a stroke. */
export function RateInput({ label, value, onChange, testID, words = WORDS }: { label: string; value: number; onChange: (v: number) => void; testID?: string; words?: string[] }) {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}><Body size={18} weight="semi">{label}</Body><Body size={15} tone="muted">{words[value] ?? ""}</Body></View>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {[1, 2, 3, 4, 5].map((i) => (
          <Pressable key={i} testID={testID ? `${testID}-${i}` : undefined} accessibilityRole="radio" accessibilityLabel={`${i} of 5`} aria-checked={i === value} onPress={() => { tap(); onChange(i); }} style={{ flex: 1, height: 64, justifyContent: "flex-end" }}>
            <View style={{ height: 24 + i * 8, borderRadius: Math.min(t.radius, 8), backgroundColor: i <= value ? t.accent : t.line }} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ forms and messages

/** A ledger line to write on. Shows `error` in place of `hint`. */
export function Field({ label, value, onChangeText, hint, error, size = 20, right, ...rest }: {
  label: string; value: string; onChangeText: (v: string) => void; hint?: string; error?: string | null; size?: number; right?: ReactNode;
} & Omit<TextInputProps, "value" | "onChangeText">) {
  const t = useTheme();
  const id = useId();
  return (
    <View style={{ gap: 4 }}>
      <Body size={14} weight="semi" tone="muted" nativeID={id}>{label}</Body>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 2, borderColor: error ? t.alert : t.ink }}>
        <TextInput accessibilityLabel={label} aria-labelledby={id} value={value} onChangeText={onChangeText} placeholderTextColor={t.muted} selectionColor={t.accent} maxFontSizeMultiplier={1.4} {...rest}
          style={[{ flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: 0, paddingVertical: rest.multiline ? 10 : 0, color: t.ink, fontFamily: t.type.medium, fontSize: size }, Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null, rest.style]} />
        {right}
      </View>
      {(error || hint) && <Body size={14} tone={error ? "alert" : "muted"} accessibilityRole={error ? "alert" : undefined}>{error || hint}</Body>}
    </View>
  );
}

/** One less, a count, one more. */
export function Stepper({ value, onChange, min = 0, max = 999, step = 1, label, format, testID }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label: string; format?: (v: number) => string; testID?: string }) {
  const t = useTheme();
  const b = (d: number, name: "minus" | "plus", word: string, off: boolean) => (
    <Pressable testID={testID ? `${testID}-${name}` : undefined} accessibilityRole="button" accessibilityLabel={`${label}: ${word}`} disabled={off} onPress={() => { tap(); onChange(Math.min(max, Math.max(min, Math.round((value + d) * 100) / 100))); }} style={{ width: 44, height: 44, borderRadius: Math.min(t.radius, 22), backgroundColor: t.raised, alignItems: "center", justifyContent: "center", opacity: off ? 0.4 : 1 }}>
      <Icon name={name} size={18} weight={2.2} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      {b(-step, "minus", "less", value <= min)}
      <Num size={26} style={{ minWidth: 48, textAlign: "center" }}>{format ? format(value) : String(value)}</Num>
      {b(step, "plus", "more", value >= max)}
    </View>
  );
}

export function Note({ children, tone }: { children: ReactNode; tone?: Tone }) {
  const t = useTheme();
  return <View style={{ backgroundColor: t.surface, borderRadius: Math.min(t.radius, 16), paddingHorizontal: 14, paddingVertical: 12 }}><Body size={15} tone={tone}>{children}</Body></View>;
}

/** What went wrong, in the server's words. */
export function ErrorNote({ error }: { error: unknown }) {
  const w = useWords();
  if (!error) return null;
  return <Body size={15} weight="medium" tone="alert" accessibilityRole="alert">{error instanceof Error ? error.message : w.wrong}</Body>;
}

export function Loading({ label }: { label?: string }) {
  const t = useTheme();
  const w = useWords();
  return <View accessibilityLabel={label ?? w.loading} style={{ padding: SPACE(4), alignItems: "center" }}><ActivityIndicator color={t.accent} /></View>;
}

/** Placeholder rows in the shape of what is coming. */
export function Skeleton({ rows = 3, height = 56 }: { rows?: number; height?: number }) {
  const t = useTheme();
  const w = useWords();
  const o = useSharedValue(0.5);
  useEffect(() => { o.value = withRepeat(withTiming(1, { duration: 700, reduceMotion: ReduceMotion.System }), -1, true); }, [o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View accessibilityLabel={w.loading} style={style}>
      {Array.from({ length: rows }, (_, i) => <View key={i} style={{ height, borderBottomWidth: 1, borderColor: t.line, flexDirection: "row", alignItems: "center", gap: 16 }}><View style={{ width: 32, height: 16, backgroundColor: t.raised }} /><View style={{ width: `${34 + ((i * 17) % 30)}%`, height: 16, backgroundColor: t.raised }} /></View>)}
    </Animated.View>
  );
}

/** Nothing here yet, what will be, and the way to start. */
export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return <View style={{ gap: 12, paddingVertical: SPACE(3) }}><Tally count={0} of={5} height={64} /><Display size={26}>{title}</Display>{text && <Body tone="muted">{text}</Body>}{action}</View>;
}

/** Loading, error with retry, or the content. Use for every query. */
export function Load<T>({ q, children, rows = 4 }: { q: { data: T | undefined; isPending: boolean; error: unknown; refetch: () => unknown }; children: (data: T) => ReactNode; rows?: number }) {
  const w = useWords();
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.error) return <View style={{ gap: 12, alignItems: "flex-start" }}><ErrorNote error={q.error} /><Button small kind="line" label={w.again} onPress={() => { void q.refetch(); }} /></View>;
  return <Skeleton rows={rows} />;
}
