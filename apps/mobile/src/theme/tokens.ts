export type ThemeName = "ink" | "chalk" | "moss" | "clay";

export interface Theme {
  name: ThemeName;
  dark: boolean;
  ground: string;
  surface: string;
  raised: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  onAccent: string;
}

/** The four base themes. Every pair used for text passes 4.5:1 contrast. */
export const THEMES: Record<ThemeName, Theme> = {
  ink: { name: "ink", dark: true, ground: "#0E0E0C", surface: "#171714", raised: "#1F1F1B", ink: "#F2EFE6", muted: "#A09C90", line: "#2B2A25", accent: "#FF4B1F", onAccent: "#0E0E0C" },
  chalk: { name: "chalk", dark: false, ground: "#F4F4F1", surface: "#FFFFFF", raised: "#EBEBE6", ink: "#111111", muted: "#5E5E58", line: "#D9D9D2", accent: "#1D3FFF", onAccent: "#FFFFFF" },
  moss: { name: "moss", dark: true, ground: "#10201A", surface: "#162A22", raised: "#1D352B", ink: "#EDE8DA", muted: "#9DAE9F", line: "#274236", accent: "#D6A94A", onAccent: "#10201A" },
  clay: { name: "clay", dark: false, ground: "#EFE4DA", surface: "#F8F1EA", raised: "#E4D5C8", ink: "#2A1A14", muted: "#6E574B", line: "#D3C0B1", accent: "#A93D1B", onAccent: "#FFF7F0" },
};

export const FONTS = {
  display: "BricolageGrotesque_700Bold",
  displaySemi: "BricolageGrotesque_600SemiBold",
  text: "InstrumentSans_400Regular",
  textMedium: "InstrumentSans_500Medium",
  textSemi: "InstrumentSans_600SemiBold",
  mono: "GeistMono_400Regular",
  monoMedium: "GeistMono_500Medium",
};

export const SPACE = (n: number) => n * 8;
export const RADIUS = { control: 4, card: 14 };

function luminance(hex: string): number {
  const c = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** Apply a salon's accent. Falls back to the base accent when the color fails contrast. */
export function themeFor(base: string | undefined, accent?: string): Theme {
  const t = THEMES[(base as ThemeName) in THEMES ? (base as ThemeName) : "ink"];
  if (!accent || !/^#[0-9a-fA-F]{6}$/.test(accent)) return t;
  if (contrast(accent, t.ground) < 3) return t;
  const onAccent = contrast("#FFFFFF", accent) >= contrast("#0E0E0C", accent) ? "#FFFFFF" : "#0E0E0C";
  return { ...t, accent, onAccent };
}
