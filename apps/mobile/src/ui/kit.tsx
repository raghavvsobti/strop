import * as Haptics from "expo-haptics";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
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
import Svg, { Defs, Line, Pattern, Rect } from "react-native-svg";
import { SafeAreaView } from "react-native-safe-area-context";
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

export function Screen({ children, scroll = true, padded = true, maxWidth = 720 }: { children: ReactNode; scroll?: boolean; padded?: boolean; maxWidth?: number }) {
  const t = useTheme();
  const inner = <View style={{ padding: padded ? SPACE(3) : 0, gap: SPACE(3), maxWidth, width: "100%", alignSelf: "center" }}>{children}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.ground }} edges={["top", "left", "right"]}>
      {scroll ? <ScrollView contentContainerStyle={{ paddingBottom: SPACE(6) }} keyboardShouldPersistTaps="handled">{inner}</ScrollView> : inner}
    </SafeAreaView>
  );
}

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
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled || busy}
      onPress={() => {
        if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={({ pressed }) => ({
        minHeight: 52,
        paddingHorizontal: SPACE(2.5),
        borderRadius: RADIUS.control,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? t.accent : "transparent",
        borderWidth: kind === "secondary" ? 1 : 0,
        borderColor: t.line,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        transform: [{ scale: pressed ? 0.985 : 1 }],
      })}
    >
      {busy ? (
        <ActivityIndicator color={primary ? t.onAccent : t.ink} />
      ) : (
        <Body size={16} weight="semi" tone={primary ? "onAccent" : kind === "quiet" ? "accent" : "ink"}>
          {label}
        </Body>
      )}
    </Pressable>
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
        <Pattern id={id} patternUnits="userSpaceOnUse" width={6} height={6} patternTransform="rotate(45)">
          <Line x1={0} y1={0} x2={0} y2={6} stroke={color ?? t.line} strokeWidth={1.5} />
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
