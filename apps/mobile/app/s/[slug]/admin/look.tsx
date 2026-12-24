import type { LayoutName, ThemeName } from "@strop/domain";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useWrite } from "../../../../src/api/console";
import { Page, useConsole } from "../../../../src/console/frame";
import { Form, Input, Row, Split } from "../../../../src/console/parts";
import { PhonePreview } from "../../../../src/console/preview";
import { ThemeProvider, useTheme } from "../../../../src/theme/ThemeProvider";
import { contrast, LAYOUTS, THEME_ORDER, type Theme, themeFor, THEMES } from "../../../../src/theme/tokens";
import { Body, Button, Display, ErrorNote, Num, Radio, Section, SheetRow } from "../../../../src/ui/kit";

/** Links and marks use the accent as text, so it has to read on both papers. */
const READS = 4.5;
const reads = (hex: string, t: Theme) => Math.min(contrast(hex, t.ground), contrast(hex, t.surface));

export default function LookPage() {
  const { slug, salon } = useConsole();
  const t = useTheme();
  const save = useWrite(slug, ["salon"]);
  const live = { base: salon.theme.base ?? ("ledger" as ThemeName), layout: salon.theme.layout ?? ("regular" as LayoutName), accent: (salon.theme.accent ?? "").toUpperCase() };
  const [base, setBase] = useState<ThemeName>(live.base);
  const [layout, setLayout] = useState<LayoutName>(live.layout);
  const [text, setText] = useState(live.accent);
  const raw = text.trim().toUpperCase();
  const hex = raw && !raw.startsWith("#") ? `#${raw}` : raw;
  const theme = THEMES[base];
  const shape = !hex || /^#[0-9A-F]{6}$/.test(hex);
  const ratio = hex && shape ? reads(hex, theme) : null;
  const weak = ratio !== null && ratio < READS;
  const problem = !shape ? "Write it like #2438C9" : weak ? `Too hard to read on ${theme.label}. It scores ${ratio.toFixed(1)}, and ${READS} is needed.` : null;
  const accent = !problem && hex ? hex : undefined;
  const moved = base !== live.base || layout !== live.layout || hex !== live.accent;
  const off = !!problem || !moved || save.isPending;
  const publish = () => save.mutate({ path: "theme", method: "PUT", body: { base, layout, ...(accent ? { accent } : {}) } });
  const ideas = [...new Set(THEME_ORDER.map((n) => THEMES[n].accent))].filter((a) => a !== theme.accent && reads(a, theme) >= READS);
  return (
    <Page title="Look and layout" actions={
      <>
        {save.isSuccess && !moved && <Body tone="muted" accessibilityLiveRegion="polite">Everyone sees it now.</Body>}
        {moved && <Button small kind="quiet" testID="look-undo" label="Undo" onPress={() => { setBase(live.base); setLayout(live.layout); setText(live.accent); }} />}
        <Button small testID="look-publish" label="Publish" busy={save.isPending} disabled={off && !save.isPending} onPress={publish} />
      </>
    }>
      <ErrorNote error={save.error} />
      <Split sideWidth={406}
        main={
          <>
            <Section title="Theme">
              <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                {THEME_ORDER.map((n) => {
                  const x = THEMES[n], on = n === base;
                  return (
                    <Pressable key={n} testID={`look-theme-${n}`} accessibilityRole="radio" aria-checked={on} accessibilityLabel={x.label} onPress={() => { setBase(n); save.reset(); }} style={{ flexGrow: 1, flexBasis: 128, maxWidth: 220, borderWidth: 3, borderColor: on ? t.accent : "transparent", borderRadius: Math.min(t.radius + 3, 16) }}>
                      <ThemeProvider theme={x}><View style={{ backgroundColor: x.ground, borderWidth: 1, borderColor: x.line, borderRadius: Math.min(x.radius, 12), padding: 12, gap: 12, minHeight: 92, justifyContent: "space-between" }}>
                        <Display size={18} accessibilityRole="text">{x.label}</Display>
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><View style={{ width: 34, height: 18, borderRadius: Math.min(x.radius, 9), backgroundColor: x.accent }} /><Num size={20}>4:30</Num></View>
                      </View></ThemeProvider>
                    </Pressable>
                  );
                })}
              </View>
            </Section>
            <Section title="Layout of your booking app">
              <View accessibilityRole="radiogroup" accessibilityLabel="Layout">{LAYOUTS.map((l, i) => <SheetRow key={l.key} first={i === 0} lead={36} minHeight={56} role="radio" selected={l.key === layout} testID={`look-layout-${l.key}`} left={<Radio on={l.key === layout} />} title={l.label} sub={l.hint} onPress={() => { setLayout(l.key); save.reset(); }} />)}</View>
            </Section>
            <Section title="Your color">
              <Form onSubmit={publish} disabled={off}>
                <Row basis={240} gap={24}>
                  <Input testID="look-accent" label="Color code" value={text} onChangeText={(v) => { setText(v); save.reset(); }} placeholder="From the theme" autoCapitalize="characters" autoCorrect={false} maxLength={7} error={problem} hint={hex ? `Easy to read on ${theme.label}. It scores ${ratio!.toFixed(1)}.` : `Empty takes the color of ${theme.label}.`} right={hex && shape ? <View style={{ width: 32, height: 32, borderRadius: Math.min(t.radius, 16), borderWidth: 1, borderColor: t.line, backgroundColor: hex }} /> : undefined} />
                  <View style={{ gap: 8 }}>
                    <Body size={14} weight="semi" tone="muted">Ones that read well here</Body>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {ideas.map((a) => <Pressable key={a} testID={`look-idea-${a.slice(1)}`} accessibilityRole="button" accessibilityLabel={`Use ${a}`} onPress={() => { setText(a); save.reset(); }} style={{ width: 44, height: 44, borderRadius: Math.min(t.radius, 22), backgroundColor: a, borderWidth: 1, borderColor: t.line }} />)}
                      {!!hex && <Button small kind="quiet" testID="look-accent-clear" label="From the theme" onPress={() => { setText(""); save.reset(); }} />}
                    </View>
                  </View>
                </Row>
              </Form>
            </Section>
          </>
        }
        side={<><PhonePreview theme={themeFor(base, accent)} layout={layout} /><Body size={15} tone="muted">{moved ? "This is how it will look. Customers see the old look until you publish." : "This is how customers see it now."}</Body></>}
      />
    </Page>
  );
}
