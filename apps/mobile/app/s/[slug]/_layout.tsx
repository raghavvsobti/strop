import { router, Stack, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { useSalon } from "../../../src/api/hooks";
import { DraftProvider } from "../../../src/state/draft";
import { ThemeProvider } from "../../../src/theme/ThemeProvider";
import { THEMES, themeFor } from "../../../src/theme/tokens";
import { Body, Button, Display, Loading, Screen } from "../../../src/ui/kit";

/** Everything under a salon uses that salon's theme and accent. */
export default function SalonLayout() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const salon = useSalon(slug);
  if (salon.isPending) {
    return (
      <ThemeProvider theme={THEMES.ink}>
        <View style={{ flex: 1, backgroundColor: THEMES.ink.ground, justifyContent: "center" }}>
          <Loading />
        </View>
      </ThemeProvider>
    );
  }
  if (salon.isError) {
    return (
      <ThemeProvider theme={THEMES.ink}>
        <Screen>
          <Display size={32}>No salon here</Display>
          <Body tone="muted">{salon.error.message}</Body>
          <Button label="Back" onPress={() => router.replace("/")} />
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
