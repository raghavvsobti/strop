import * as Haptics from "expo-haptics";
import { type ReactNode, useEffect } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  type TextProps,
  type TextStyle,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from "react-native";
import Svg, { Defs, Line, Path, Pattern, Rect } from "react-native-svg";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSpring, withTiming } from "react-native-reanimated";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACE } from "../theme/tokens";

type Tone = "ink" | "muted" | "accent" | "onAccent";

function useTone(tone: Tone = "ink") {
  const t = useTheme();
  return { ink: t.ink, muted: t.muted, accent: t.accent, onAccent: t.onAccent }[tone];
}

export function Display({ size = 40, tone, style, ...p }: TextProps & { size?: number; tone?: Tone }) {
  const color = useTone(tone);
  return (
    <RNText
      accessibilityRole="header"
      {...p}
      style={[{ fontFamily: FONTS.display, fontSize: size, lineHeight: size * 1.05, letterSpacing: -size * 0.03, color }, style]}
    />
  );
}

export function Body({ size = 15, tone, weight, style, ...p }: TextProps & { size?: number; tone?: Tone; weight?: "regular" | "medium" | "semi" }) {
  const color = useTone(tone);
  const family = weight === "semi" ? FONTS.textSemi : weight === "medium" ? FONTS.textMedium : FONTS.text;
  return <RNText {...p} style={[{ fontFamily: family, fontSize: size, lineHeight: size * 1.45, color }, style]} />;
}

export function Mono({ size = 15, tone, style, ...p }: TextProps & { size?: number; tone?: Tone }) {
  const color = useTone(tone);
  return (
    <RNText
      {...p}
      style={[{ fontFamily: FONTS.mono, fontSize: size, lineHeight: size * 1.25, color, fontVariant: ["tabular-nums"] } as TextStyle, style]}
    />
  );
}

export function Screen({
  children,
  scroll = true,
  padded = true,
  maxWidth = 720,
  footer,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  maxWidth?: number;
  /** Stays at the bottom of the screen: the main action never scrolls away. */
  footer?: ReactNode;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const inner = <View style={{ padding: padded ? SPACE(3) : 0, gap: SPACE(3), maxWidth, width: "100%", alignSelf: "center" }}>{children}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.ground }} edges={["top", "left", "right"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {scroll ? (
        <ScrollView style={{ flex: 1 }} keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: SPACE(footer ? 3 : 6) }} keyboardShouldPersistTaps="handled">
          {inner}
        </ScrollView>
      ) : (
        inner
      )}
      {footer && (
        <View style={{ borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.ground, paddingHorizontal: SPACE(3), paddingTop: SPACE(1.5), paddingBottom: SPACE(1.5) + insets.bottom }}>
          <View style={{ maxWidth: maxWidth - SPACE(6), width: "100%", alignSelf: "center", gap: SPACE(1) }}>{footer}</View>
        </View>
      )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Content eases up into place on arrival. Holds still under reduced motion. */
export function Rise({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withDelay(delay, withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
  }, [delay, p]);
  const style = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 10 }] }));
  return <Animated.View style={[{ gap: SPACE(3) }, style]}>{children}</Animated.View>;
}

/** Placeholder rows while data loads, in the shape of what is coming. */
export function Skeleton({ rows = 3, height = 56 }: { rows?: number; height?: number }) {
  const t = useTheme();
  const o = useSharedValue(0.5);
  useEffect(() => {
    o.value = withRepeat(withTiming(1, { duration: 700, reduceMotion: ReduceMotion.System }), -1, true);
  }, [o]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View style={[{ gap: SPACE(1) }, style]} accessibilityLabel="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ height, borderRadius: RADIUS.card, backgroundColor: t.raised }} />
      ))}
    </Animated.View>
  );
}

export function BackLink({ label = "Back", onPress }: { label?: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress} hitSlop={12} style={{ flexDirection: "row", alignItems: "center", gap: SPACE(0.75), alignSelf: "flex-start", minHeight: 28 }}>
      <Svg width={10} height={16} aria-hidden>
        <Line x1={8} y1={2} x2={2} y2={8} stroke={t.accent} strokeWidth={1.75} strokeLinecap="square" />
        <Line x1={2} y1={8} x2={8} y2={14} stroke={t.accent} strokeWidth={1.75} strokeLinecap="square" />
      </Svg>
      <Body tone="accent" weight="medium">{label}</Body>
    </Pressable>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Hairline({ style }: { style?: ViewStyle }) {
  const t = useTheme();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: t.line }, style]} />;
}

export function Button({
  label,
  onPress,
  kind = "primary",
  disabled,
  busy,
  testID,
}: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "secondary" | "quiet";
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
}) {
  const t = useTheme();
  const primary = kind === "primary";
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const spring = { damping: 22, stiffness: 420, reduceMotion: ReduceMotion.System };
  return (
    <AnimatedPressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled || busy}
      onPressIn={() => {
        scale.value = withSpring(0.97, spring);
      }}
      onPressOut={() => {
        scale.value = withSpring(1, spring);
      }}
      onPress={() => {
        if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={[
        {
          minHeight: 52,
          paddingHorizontal: SPACE(2.5),
          borderRadius: RADIUS.control,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: primary ? t.accent : "transparent",
          borderWidth: kind === "secondary" ? 1 : 0,
          borderColor: t.line,
          opacity: disabled ? 0.45 : 1,
        },
        pressStyle,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={primary ? t.onAccent : t.ink} />
      ) : (
        <Body size={16} weight="semi" tone={primary ? "onAccent" : kind === "quiet" ? "accent" : "ink"}>
          {label}
        </Body>
      )}
    </AnimatedPressable>
  );
}

/** A selectable row: services, barbers, settings. */
export function Choice({
  selected,
  onPress,
  children,
  testID,
  label,
  disabled,
}: {
  selected: boolean;
  onPress: () => void;
  children: ReactNode;
  testID?: string;
  label: string;
  disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 56,
        paddingHorizontal: SPACE(2),
        paddingVertical: SPACE(1.5),
        borderRadius: RADIUS.card,
        borderWidth: selected ? 1.5 : 1,
        borderColor: selected ? t.accent : t.line,
        backgroundColor: selected ? t.raised : t.surface,
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE(2),
        opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
      })}
    >
      {children}
    </Pressable>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  const t = useTheme();
  return (
    <View style={{ padding: SPACE(4), alignItems: "center", gap: SPACE(1) }} accessibilityLabel={label}>
      <ActivityIndicator color={t.accent} />
    </View>
  );
}

export function Note({ children, tone = "muted" }: { children: ReactNode; tone?: Tone }) {
  return (
    <Body size={13} tone={tone}>
      {children}
    </Body>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : "Something went wrong";
  return (
    <Body size={14} tone="accent" accessibilityRole="alert">
      {msg}
    </Body>
  );
}

/** Diagonal hatching: taken time, closed hours, chart fills. */
export function Hatch({ width, height, color, id = "h" }: { width: number | `${number}%`; height: number; color?: string; id?: string }) {
  const t = useTheme();
  return (
    <Svg width={width} height={height} style={{ position: "absolute" }} pointerEvents="none">
      <Defs>
        {/* Diagonal drawn into the tile: rotated patterns render as dots on iOS. */}
        <Pattern id={id} patternUnits="userSpaceOnUse" width={6} height={6}>
          <Path d="M0 6 L6 0 M-1.5 1.5 L1.5 -1.5 M4.5 7.5 L7.5 4.5" stroke={color ?? t.line} strokeWidth={1.4} />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <View style={{ gap: SPACE(1.5) }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
        <Body size={13} tone="muted" weight="medium">
          {title}
        </Body>
        {action}
      </View>
      {children}
    </View>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  ...rest
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
} & Omit<TextInputProps, "value" | "onChangeText">) {
  const t = useTheme();
  return (
    <View style={{ gap: SPACE(0.75) }}>
      <Body size={13} tone="muted" weight="medium" nativeID={`${label}-label`}>
        {label}
      </Body>
      <TextInput
        accessibilityLabel={label}
        aria-labelledby={`${label}-label`}
        value={value}
        onChangeText={onChangeText}
        placeholderTextColor={t.muted}
        style={{
          minHeight: 52,
          borderWidth: 1,
          borderColor: t.line,
          borderRadius: RADIUS.control,
          paddingHorizontal: SPACE(1.5),
          paddingVertical: rest.multiline ? SPACE(1.5) : 0,
          color: t.ink,
          backgroundColor: t.surface,
          fontFamily: FONTS.text,
          fontSize: 16,
        }}
        {...rest}
      />
    </View>
  );
}
