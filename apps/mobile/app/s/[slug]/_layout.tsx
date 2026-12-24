import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { rememberSalon } from "../../../src/account/device";
import { useSavedSalon } from "../../../src/api/customer";
import { useSalon } from "../../../src/api/hooks";
import { useWords } from "../../../src/i18n/customer";
import { DraftProvider } from "../../../src/state/draft";
import { ThemeProvider } from "../../../src/theme/ThemeProvider";
import { THEMES, themeFor } from "../../../src/theme/tokens";
import { Body, Button, Display, Loading, Screen } from "../../../src/ui/kit";

/** Everything under a salon uses that salon's theme and accent. */
export default function SalonLayout() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const salon = useSavedSalon(slug, useSalon(slug));
  const { w } = useWords();
  const d = salon.data;
  useEffect(() => {
    if (d) void rememberSalon({ slug: d.slug, name: d.name, kind: d.kind, address: d.branch.address });
  }, [d]);
  if (salon.isPending) {
    return (
      <ThemeProvider theme={THEMES.ledger}>
        <View style={{ flex: 1, backgroundColor: THEMES.ledger.ground, justifyContent: "center" }}>
          <Loading />
        </View>
      </ThemeProvider>
    );
  }
  if (salon.isError) {
    return (
      <ThemeProvider theme={THEMES.ledger}>
        <Screen>
          <Display size={32}>{w.noSalon}</Display>
          <Body tone="muted">{salon.error.message}</Body>
          <Button label={w.home} onPress={() => router.replace("/find")} />
        </Screen>
      </ThemeProvider>
    );
  }
  const theme = themeFor(salon.data.theme.base, salon.data.theme.accent);
  return (
    <ThemeProvider theme={theme}>
      <DraftProvider>
        <Stack screenOptions={{ headerShown: false, statusBarStyle: theme.dark ? "light" : "dark", contentStyle: { backgroundColor: theme.ground }, animation: "slide_from_right" }} />
      </DraftProvider>
    </ThemeProvider>
  );
}
