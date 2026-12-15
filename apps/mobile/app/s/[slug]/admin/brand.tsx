import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { useManage, useSalon } from "../../../../src/api/hooks";
import { ThemeProvider, useTheme } from "../../../../src/theme/ThemeProvider";
import { contrast, RADIUS, SPACE, THEMES, type ThemeName, themeFor } from "../../../../src/theme/tokens";
import { AdminNav } from "../../../../src/ui/AdminNav";
import { Body, Button, Display, ErrorNote, Field, Mono, Note, Screen, Section } from "../../../../src/ui/kit";
import { LineField } from "../../../../src/ui/LineField";
import { LineAvatar } from "../../../../src/ui/marks";

const NAMES: Record<ThemeName, string> = { ink: "Ink", chalk: "Chalk", moss: "Moss", clay: "Clay" };
const ABOUT: Record<ThemeName, string> = { ink: "Dark, sharp", chalk: "Light, clean", moss: "Dark green, calm", clay: "Warm, light" };

/** The customer home screen, small, in whatever theme is being tried. */
function Preview({ name }: { name: string }) {
  const t = useTheme();
  return (
    <View style={{ width: 300, borderRadius: 28, borderWidth: 1, borderColor: t.line, backgroundColor: t.ground, padding: SPACE(2.5), gap: SPACE(2) }} accessibilityLabel="Preview of the customer app">
      <Display size={26}>{name}</Display>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE(1) }}>
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: t.accent }} />
        <Body size={13} tone="muted">Open until 7 PM</Body>
      </View>
      <LineField height={64} parting={{ x: 0.7, y: 0.5 }} />
      <View style={{ flexDirection: "row", gap: SPACE(2) }}>
        {["Idris", "Tomas", "Kenji"].map((n) => (
          <View key={n} style={{ gap: SPACE(0.5) }}>
            <LineAvatar id={`preview-${n}`} name={n} size={44} />
            <Body size={13} weight="semi">{n}</Body>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: SPACE(1) }}>
        {["4:00", "4:30", "5:00"].map((x, i) => (
          <View key={x} style={{ flex: 1, height: 40, borderRadius: RADIUS.control, borderWidth: 1, borderColor: i === 1 ? t.accent : t.line, backgroundColor: i === 1 ? t.accent : t.surface, alignItems: "center", justifyContent: "center" }}>
            <Mono tone={i === 1 ? "onAccent" : "ink"}>{x}</Mono>
          </View>
        ))}
      </View>
      <View style={{ height: 44, borderRadius: RADIUS.control, backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }}>
        <Body weight="semi" tone="onAccent">Book 4:30 with Idris</Body>
      </View>
    </View>
  );
}

export default function Brand() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const t = useTheme();
  const salon = useSalon(slug).data!;
  const save = useManage<{ theme: unknown }>(slug);
  const { width } = useWindowDimensions();
  const [base, setBase] = useState<ThemeName>((salon.theme.base as ThemeName) in THEMES ? (salon.theme.base as ThemeName) : "ink");
  const [accent, setAccent] = useState(salon.theme.accent ?? "");
  const validHex = /^#[0-9a-fA-F]{6}$/.test(accent);
  const ratio = validHex ? contrast(accent, THEMES[base].ground) : null;
  const usable = accent === "" || (validHex && ratio! >= 3);
  const preview = themeFor(base, usable && validHex ? accent : undefined);
  const dirty = base !== (salon.theme.base ?? "ink") || (accent || undefined) !== salon.theme.accent;

  const controls = (
    <View style={{ flex: 1, gap: SPACE(3), minWidth: 280 }}>
      <Section title="Base theme">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE(1.5) }} accessibilityRole="radiogroup">
          {(Object.keys(THEMES) as ThemeName[]).map((k) => {
            const th = THEMES[k];
            const on = base === k;
            return (
              <Pressable
                key={k}
                testID={`theme-${k}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${NAMES[k]}: ${ABOUT[k]}`}
                onPress={() => setBase(k)}
                style={{ width: 150, borderRadius: RADIUS.card, borderWidth: on ? 2 : 1, borderColor: on ? t.accent : t.line, overflow: "hidden" }}
              >
                <View style={{ height: 64, backgroundColor: th.ground, padding: SPACE(1.5), justifyContent: "space-between" }}>
                  <View style={{ height: 6, width: 56, backgroundColor: th.ink, borderRadius: 1 }} />
                  <View style={{ height: 14, width: 84, backgroundColor: th.accent, borderRadius: 2 }} />
                </View>
                <View style={{ padding: SPACE(1.5), backgroundColor: t.surface }}>
                  <Body weight="semi">{NAMES[k]}</Body>
                  <Body size={13} tone="muted">{ABOUT[k]}</Body>
                </View>
              </Pressable>
            );
          })}
        </View>
      </Section>
      <Section title="Your accent color">
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: SPACE(1.5), maxWidth: 360 }}>
          <View style={{ flex: 1 }}>
            <Field label="Hex color, or leave empty for the theme's own" value={accent} onChangeText={(v) => setAccent(v.trim())} placeholder={THEMES[base].accent} autoCapitalize="none" autoCorrect={false} testID="accent-hex" />
          </View>
          <View style={{ width: 52, height: 52, borderRadius: RADIUS.control, backgroundColor: preview.accent, borderWidth: 1, borderColor: t.line }} />
        </View>
        {accent !== "" && !validHex && <Body tone="accent">Write it like #1D3FFF.</Body>}
        {ratio !== null && (
          <Body tone={ratio >= 3 ? "muted" : "accent"} testID="accent-contrast">
            Contrast on {NAMES[base]}: {ratio.toFixed(1)} to 1. {ratio >= 4.5 ? "Easy to read." : ratio >= 3 ? "Fine for buttons." : "Too faint on this theme. Pick a stronger color."}
          </Body>
        )}
      </Section>
      <ErrorNote error={save.error} />
      <View style={{ maxWidth: 280, gap: SPACE(1) }}>
        <Button
          label={dirty ? "Save brand" : "Saved"}
          disabled={!dirty || !usable}
          busy={save.isPending}
          testID="save-brand"
          onPress={() => save.mutate({ path: "theme", method: "PUT", body: { base, ...(validHex ? { accent } : {}) } })}
        />
        <Note>Customers, barbers and this console all switch the moment you save.</Note>
      </View>
      <Note>Your logo, your own web address and your own app in the stores are set up with Strop for now.</Note>
    </View>
  );

  return (
    <Screen maxWidth={1100}>
      <AdminNav slug={slug} current="brand" name={salon.name} />
      <Display size={36}>Brand</Display>
      <View style={{ flexDirection: width >= 900 ? "row" : "column", gap: SPACE(4), alignItems: "flex-start" }}>
        {controls}
        <ThemeProvider theme={preview}>
          <Preview name={salon.name} />
        </ThemeProvider>
      </View>
    </Screen>
  );
}
