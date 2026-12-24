import { useLocalSearchParams } from "expo-router";
import { DateTime } from "luxon";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { isSlug, signInPath } from "../src/account/path";
import { go, Logo, startAt } from "../src/account/parts";
import { useSay } from "../src/account/say";
import { useLanguage } from "../src/i18n/language";
import { ThemeProvider, useTheme } from "../src/theme/ThemeProvider";
import { THEMES } from "../src/theme/tokens";
import { flow, Body, Button, Display, Rise } from "../src/ui/kit";

export default function SignedOut() {
  return <ThemeProvider theme={THEMES.afterhours}><Closed /></ThemeProvider>;
}

function Closed() {
  const t = useTheme();
  const L = useSay();
  const { language, rtl } = useLanguage();
  const { slug, until } = useLocalSearchParams<{ slug?: string; until?: string }>();
  const day = typeof until === "string" ? DateTime.fromISO(until).setLocale(language) : null;
  const undo = day?.isValid ? day.toFormat("d LLLL") : null;
  return (
    <SafeAreaView {...flow(rtl ? "rtl" : "ltr")} style={{ flex: 1, backgroundColor: t.ground, direction: rtl ? "rtl" : "ltr" }}>
      <View style={{ flex: 1, width: "100%", maxWidth: 560, alignSelf: "center", padding: 24, gap: 24 }}>
        <View style={{ paddingTop: 16 }}><Logo /></View>
        <View style={{ flex: 1, justifyContent: "center" }}>
          <Rise gap={16}>
            <Display size={46} testID="signed-out">{undo ? L("Your account is deleted.", "تم حذف حسابك.") : L("Signed out.\nSee you soon.", "تم تسجيل الخروج.\nنراك قريبًا.")}</Display>
            <Body size={17} tone="muted">{undo
              ? L(`Changed your mind? Sign in with the same number before ${undo} and your account comes back. Cancelled visits stay cancelled.`, `غيرت رأيك؟ سجل الدخول بنفس الرقم قبل ${undo} ويعود حسابك. تبقى الزيارات الملغاة ملغاة.`)
              : L("Nothing from your account is left on this device.", "لم يبق شيء من حسابك على هذا الجهاز.")}</Body>
          </Rise>
        </View>
        <View style={{ gap: 10 }}>
          <Button label={L("Sign in again", "تسجيل الدخول مجددًا")} testID="sign-in-again" onPress={() => go(signInPath())} />
          <Button kind="line" label={L("Book without signing in", "احجز بدون تسجيل الدخول")} testID="book-signed-out" onPress={() => startAt(isSlug(slug) ? `/s/${slug}` : "/find")} />
        </View>
      </View>
    </SafeAreaView>
  );
}
