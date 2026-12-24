import type { LayoutName, ThemeName } from "@strop/domain";

export type { LayoutName, ThemeName };

export interface TypeSet {
  /** Reading text. */
  text: string;
  medium: string;
  semi: string;
  /** Headlines. */
  head: string;
  /** Times, money, counts. */
  num: string;
  /** Wide figure faces are drawn smaller above 54 so layouts hold. */
  numScale: number;
  headUpper: boolean;
}

export interface Theme {
  name: ThemeName;
  label: string;
  dark: boolean;
  /** Page. */
  ground: string;
  /** Lifted paper. */
  surface: string;
  /** Tiles and quiet buttons. */
  raised: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  onAccent: string;
  /** Trouble: late, short, no-show. */
  alert: string;
  /** Corner radius of controls, panels and tiles. */
  radius: number;
  type: TypeSet;
}

const CLOSEOUT: TypeSet = { text: "CoText-Regular", medium: "CoText-Medium", semi: "CoText-Semi", head: "CoHead", num: "CoNum", numScale: 1, headUpper: false };
const t = (name: ThemeName, label: string, dark: boolean, c: string[], extra: Partial<Theme> = {}): Theme => ({
  name, label, dark,
  ground: c[0]!, surface: c[1]!, raised: c[2]!, ink: c[3]!, muted: c[4]!, line: c[5]!, accent: c[6]!, onAccent: c[7]!, alert: c[8]!,
  radius: 3, type: CLOSEOUT, ...extra,
});

/** The ten themes. Ink, muted, accent and alert pass 4.5:1 on ground and surface. */
export const THEMES: Record<ThemeName, Theme> = {
  ledger: t("ledger", "Ledger", false, ["#DBE7D3", "#EBF3E6", "#CBDBC2", "#14241B", "#46594C", "#AFC3AA", "#2438C9", "#F3F8EF", "#A3241B"]),
  afterhours: t("afterhours", "After hours", true, ["#0F1A15", "#17261F", "#20342A", "#E6F0DF", "#9DB3A3", "#2E4539", "#9AAAFF", "#0F1A15", "#FF9C8C"]),
  ink: t("ink", "Ink", true, ["#0E0E0C", "#171714", "#22221E", "#F2EFE6", "#A09C90", "#35342E", "#FF5A30", "#0E0E0C", "#FF9C8C"]),
  chalk: t("chalk", "Chalk", false, ["#F4F4F1", "#FFFFFF", "#E8E8E2", "#111111", "#5E5E58", "#CFCFC7", "#1D3FFF", "#FFFFFF", "#A3241B"]),
  moss: t("moss", "Moss", true, ["#10201A", "#162A22", "#1D352B", "#EDE8DA", "#9DAE9F", "#2F5042", "#D6A94A", "#10201A", "#FF9C8C"]),
  clay: t("clay", "Clay", false, ["#EFE4DA", "#F8F1EA", "#E2D2C4", "#2A1A14", "#6A5347", "#C9B3A2", "#A0381A", "#FFF7F0", "#8E1B12"]),
  signal: t("signal", "Signal", false, ["#F6C324", "#FFDB66", "#E3AE0C", "#17130A", "#4A3C0C", "#C4960A", "#17130A", "#F6C324", "#8E1B12"], {
    radius: 0, type: { ...CLOSEOUT, head: "SignalHead", num: "SignalNum", numScale: 0.9, headUpper: true },
  }),
  rosewater: t("rosewater", "Rosewater", false, ["#F6E1E3", "#FFF3F3", "#ECCDD1", "#3A0D1D", "#7A4553", "#DDB3BA", "#8A1238", "#FFF3F3", "#A3241B"], {
    radius: 22, type: { text: "RoseText-Regular", medium: "RoseText-Regular", semi: "RoseText-Semi", head: "RoseHead", num: "RoseHead", numScale: 0.92, headUpper: false },
  }),
  harbor: t("harbor", "Harbor", true, ["#143A8C", "#1C48A6", "#2A57B8", "#F1F5FF", "#C0CFF2", "#4469BD", "#FFD23F", "#0B2154", "#FFC2B8"], {
    radius: 12, type: { text: "HarborText-Regular", medium: "HarborText-Regular", semi: "HarborText-Semi", head: "HarborHead", num: "HarborText-Semi", numScale: 0.86, headUpper: false },
  }),
  receipt: t("receipt", "Receipt", false, ["#FFFFFF", "#F1F1F1", "#E4E4E4", "#111111", "#5A5A5A", "#BDBDBD", "#111111", "#FFFFFF", "#A3241B"], {
    radius: 0, type: { text: "ReceiptText-Regular", medium: "ReceiptText-Regular", semi: "ReceiptText-Semi", head: "ReceiptHead", num: "ReceiptText-Semi", numScale: 0.72, headUpper: false },
  }),
};
export const THEME_ORDER = Object.keys(THEMES) as ThemeName[];

export const LAYOUTS: { key: LayoutName; label: string; hint: string }[] = [
  { key: "regular", label: "Regular", hint: "The usual, in one tap" },
  { key: "chairs", label: "Chairs", hint: "Pick the person first" },
  { key: "board", label: "Board", hint: "Next free chairs, live" },
  { key: "poster", label: "Poster", hint: "One barber, one offer" },
  { key: "menu", label: "Menu", hint: "Services first" },
];

/** Arabic text faces. Figures keep the theme's own face. */
export const ARABIC: Partial<TypeSet> = { text: "ArText-Regular", medium: "ArText-Regular", semi: "ArText-Semi", head: "ArHead", headUpper: false };

/** Every font file in the app, for useFonts. */
export const FONT_FILES = {
  "CoText-Regular": require("../../assets/fonts/CoText-Regular.ttf"),
  "CoText-Medium": require("../../assets/fonts/CoText-Medium.ttf"),
  "CoText-Semi": require("../../assets/fonts/CoText-Semi.ttf"),
  CoHead: require("../../assets/fonts/CoHead.ttf"),
  CoNum: require("../../assets/fonts/CoNum.ttf"),
  SignalHead: require("../../assets/fonts/SignalHead.ttf"),
  SignalNum: require("../../assets/fonts/SignalNum.ttf"),
  RoseHead: require("../../assets/fonts/RoseHead.ttf"),
  "RoseText-Regular": require("../../assets/fonts/RoseText-Regular.ttf"),
  "RoseText-Semi": require("../../assets/fonts/RoseText-Semi.ttf"),
  "HarborText-Regular": require("../../assets/fonts/HarborText-Regular.ttf"),
  "HarborText-Semi": require("../../assets/fonts/HarborText-Semi.ttf"),
  HarborHead: require("../../assets/fonts/HarborHead.ttf"),
  "ReceiptText-Regular": require("../../assets/fonts/ReceiptText-Regular.ttf"),
  "ReceiptText-Semi": require("../../assets/fonts/ReceiptText-Semi.ttf"),
  ReceiptHead: require("../../assets/fonts/ReceiptHead.ttf"),
  "ArText-Regular": require("../../assets/fonts/ArText-Regular.ttf"),
  "ArText-Semi": require("../../assets/fonts/ArText-Semi.ttf"),
  ArHead: require("../../assets/fonts/ArHead.ttf"),
};

export const SPACE = (n: number) => n * 8;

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

/** Apply a salon's accent. Falls back to the theme's own when the color would be hard to read. */
export function themeFor(base: string | undefined, accent?: string): Theme {
  const th = THEMES[(base as ThemeName) in THEMES ? (base as ThemeName) : "ledger"];
  if (!accent || !/^#[0-9a-fA-F]{6}$/.test(accent)) return th;
  if (contrast(accent, th.ground) < 3) return th;
  const onAccent = contrast("#FFFFFF", accent) >= contrast("#0E0E0C", accent) ? "#FFFFFF" : "#0E0E0C";
  return { ...th, accent, onAccent };
}
