import { Pressable, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Text as SvgText } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, SPACE } from "../theme/tokens";
import { Body } from "./kit";

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A barber's avatar without a photo: a line pattern seeded by his id, with his initial. */
export function LineAvatar({ id, name, size = 48 }: { id: string; name: string; size?: number }) {
  const t = useTheme();
  const h = hash(id);
  const angle = (h % 180) - 90;
  const gap = 3 + (h % 3);
  const bend = ((h >> 8) % 7) - 3;
  const lines = [];
  for (let x = -size; x < size * 2; x += gap) {
    lines.push(<Path key={x} d={`M${x} ${-size} Q ${x + bend * 4} ${size / 2} ${x} ${size * 2}`} stroke={t.muted} strokeWidth={0.75} fill="none" opacity={0.6} />);
  }
  const cid = `clip-${id.slice(0, 8)}`;
  return (
    <View accessibilityLabel={`${name}`} style={{ width: size, height: size }}>
      <Svg width={size} height={size} aria-hidden>
        <Defs>
          <ClipPath id={cid}>
            <Circle cx={size / 2} cy={size / 2} r={size / 2} />
          </ClipPath>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={t.raised} />
        <G clipPath={`url(#${cid})`} rotation={angle} origin={`${size / 2}, ${size / 2}`}>
          {lines}
        </G>
        <SvgText x={size / 2} y={size / 2 + size * 0.14} fontSize={size * 0.4} fill={t.ink} textAnchor="middle" fontFamily={FONTS.display} fontWeight="700">
          {name.slice(0, 1).toUpperCase()}
        </SvgText>
      </Svg>
    </View>
  );
}

/** Rating control: five combs; comb n has n teeth. Not stars. */
export function CombRating({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: SPACE(1) }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Body weight="medium">{label}</Body>
        <Body tone="muted">{value ? `${value} of 5` : "Not rated"}</Body>
      </View>
      <View style={{ flexDirection: "row", gap: SPACE(1) }} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {[1, 2, 3, 4, 5].map((n) => {
          const on = n <= value;
          return (
            <Pressable
              key={n}
              testID={`rate-${label.toLowerCase()}-${n}`}
              accessibilityRole="radio"
              accessibilityLabel={`${label}: ${n} of 5`}
              accessibilityState={{ selected: n === value }}
              onPress={() => onChange(n)}
              style={{ flex: 1, height: 52, borderRadius: 4, borderWidth: 1, borderColor: on ? t.accent : t.line, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.raised : t.surface }}
            >
              <Svg width={36} height={28} aria-hidden>
                <Line x1={2} y1={6} x2={34} y2={6} stroke={on ? t.accent : t.muted} strokeWidth={2} />
                {Array.from({ length: n }, (_, i) => {
                  const x = n === 1 ? 18 : 6 + (i * 24) / (n - 1);
                  return <Line key={i} x1={x} y1={6} x2={x} y2={24} stroke={on ? t.accent : t.muted} strokeWidth={1.5} strokeLinecap="square" />;
                })}
              </Svg>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Short horizontal tick meter for a 1 to 5 average. */
export function TickMeter({ value, max = 5 }: { value: number; max?: number }) {
  const t = useTheme();
  const ticks = 41;
  const on = Math.round((value / max) * ticks);
  return (
    <Svg width={164} height={14} aria-hidden>
      {Array.from({ length: ticks }, (_, i) => (
        <Line key={i} x1={i * 4 + 1} y1={i < on ? 0 : 5} x2={i * 4 + 1} y2={14} stroke={i < on ? t.accent : t.line} strokeWidth={1.2} />
      ))}
    </Svg>
  );
}
