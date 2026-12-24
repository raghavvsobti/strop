import { View } from "react-native";
import { useUpdateMe } from "../../src/api/account";
import { backOr, useStart } from "../../src/account/parts";
import { useSay } from "../../src/account/say";
import { AccountPage, withSlug } from "../../src/account/Skin";
import { type Language, useLanguage } from "../../src/i18n/language";
import { Body, Display, ErrorNote, Radio, Screen, SheetRow, TopBar } from "../../src/ui/kit";

export default function LanguagePage() {
  const L = useSay();
  const { language, setLanguage } = useLanguage();
  const start = useStart();
  const save = useUpdateMe();
  const pick = (v: Language) => { void setLanguage(v); save.mutate({ language: v }); };
  return (
    <AccountPage>
      {({ slug }) => (
        <Screen header={<TopBar onBack={() => backOr(withSlug("/account", slug))} title={L("Language", "اللغة")} />}>
          <Display size={34}>{L("Which language?", "أي لغة؟")}</Display>
          <View accessibilityRole="radiogroup">
            {([["en", "English"], ["ar", "العربية"]] as const).map(([k, label], i) => (
              <SheetRow key={k} first={i === 0} role="radio" selected={language === k} testID={`language-${k}`} label={label} left={<Radio on={language === k} />} title={<Body weight="semi" style={start}>{label}</Body>} onPress={() => pick(k)} />
            ))}
          </View>
          <Body tone="muted">{L("For booking, your account and the texts we send you. Work screens are in English.", "للحجز وحسابك والرسائل التي نرسلها لك. شاشات العمل بالإنجليزية.")}</Body>
          <ErrorNote error={save.error} />
        </Screen>
      )}
    </AccountPage>
  );
}
