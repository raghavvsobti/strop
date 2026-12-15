import { useWindowDimensions } from "react-native";
import Svg, { Defs, G, Line, Path, Pattern, Rect, Text as SvgText } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS } from "../theme/tokens";

/** Hatched horizontal bars. Labels sit outside the bars so they stay readable in every theme. */
export function Bars({ rows, format, maxWidth = 900, id = "bars" }: { rows: { label: string; value: number }[]; format: (v: number) => string; maxWidth?: number; id?: string }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const w = Math.min(width - 48, maxWidth);
  const max = Math.max(1, ...rows.map((r) => r.value));
  const labelW = Math.min(110, w * 0.3);
  const valueW = 84;
  const barMax = Math.max(40, w - labelW - valueW);
  const rowH = 36;
  return (
    <Svg width={w} height={rows.length * rowH} accessibilityLabel={rows.map((r) => `${r.label} ${format(r.value)}`).join(", ")}>
      <Defs>
        <Pattern id={`${id}-hatch`} patternUnits="userSpaceOnUse" width={5} height={5}>
          <Path d="M0 5 L5 0 M-1.25 1.25 L1.25 -1.25 M3.75 6.25 L6.25 3.75" stroke={t.accent} strokeWidth={1.4} />
        </Pattern>
      </Defs>
      {rows.map((r, i) => {
        const bw = Math.max(2, (r.value / max) * barMax);
        const y = i * rowH;
        return (
          <G key={r.label}>
            <SvgText x={0} y={y + 22} fill={t.ink} fontSize={14} fontFamily={FONTS.text}>{r.label}</SvgText>
            {r.value > 0 ? (
              <Rect x={labelW} y={y + 8} width={bw} height={20} fill={`url(#${id}-hatch)`} stroke={t.accent} strokeWidth={1} />
            ) : (
              <Line x1={labelW} y1={y + 18} x2={labelW + 12} y2={y + 18} stroke={t.line} strokeWidth={1.5} />
            )}
            <SvgText x={labelW + (r.value > 0 ? bw : 12) + 8} y={y + 22} fill={r.value > 0 ? t.ink : t.muted} fontSize={13} fontFamily={FONTS.mono}>{format(r.value)}</SvgText>
          </G>
        );
      })}
    </Svg>
  );
}
