import { Canvas, Path, Skia } from "@shopify/react-native-skia";
import { useEffect, useState } from "react";
import { type LayoutChangeEvent, View } from "react-native";
import { ReduceMotion, useDerivedValue, useReducedMotion, useSharedValue, withSpring, withRepeat, withTiming, Easing } from "react-native-reanimated";
import { useTheme } from "../theme/ThemeProvider";
import { lineCount, lineOffset, type Parting } from "./lines";

export interface LineFieldProps {
  height: number;
  parting?: Parting;
  /** 0 = combed flat, 1 = fully parted. Animates with a spring. */
  part?: number;
  /** Slow drift of the comb. Off for static backgrounds. */
  drift?: boolean;
  accentLine?: boolean;
}

/** Native line field drawn with Skia. Path geometry is built on the UI thread. */
export function LineField({ height, parting = { x: 0.5, y: 0.5 }, part = 1, drift = false, accentLine = true }: LineFieldProps) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const strength = useSharedValue(reduced ? part : 0);
  const phase = useSharedValue(0);

  useEffect(() => {
    strength.value = reduced ? part : withSpring(part, { damping: 18, stiffness: 120, reduceMotion: ReduceMotion.System });
  }, [part, reduced, strength]);

  useEffect(() => {
    if (!drift || reduced) return;
    phase.value = withRepeat(withTiming(Math.PI * 2, { duration: 14_000, easing: Easing.linear }), -1, false);
  }, [drift, reduced, phase]);

  const lines = useDerivedValue(() => {
    const path = Skia.PathBuilder.Make();
    const accent = Skia.PathBuilder.Make();
    if (width === 0) return { path: path.build(), accent: accent.build() };
    const n = lineCount(height);
    const steps = 48;
    for (let i = 0; i < n; i++) {
      const y0 = ((i + 0.5) * height) / n;
      const target = accentLine && i === Math.floor(n * 0.42) ? accent : path;
      for (let s = 0; s <= steps; s++) {
        const x = (s / steps) * width;
        const y = y0 + lineOffset(x, y0, width, height, parting, strength.value, phase.value);
        if (s === 0) target.moveTo(x, y);
        else target.lineTo(x, y);
      }
    }
    return { path: path.build(), accent: accent.build() };
  });
  const main = useDerivedValue(() => lines.value.path);
  const accent = useDerivedValue(() => lines.value.accent);

  return (
    <View style={{ height }} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} accessible={false} importantForAccessibility="no-hide-descendants">
      {width > 0 && (
        <Canvas style={{ width, height }}>
          <Path path={main} color={t.muted} style="stroke" strokeWidth={0.75} opacity={0.55} />
          <Path path={accent} color={t.accent} style="stroke" strokeWidth={1.25} />
        </Canvas>
      )}
    </View>
  );
}
