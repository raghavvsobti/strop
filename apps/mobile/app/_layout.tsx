import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ApiError, tokens } from "../src/api/client";
import { language } from "../src/i18n/language";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import { FONT_FILES, THEMES } from "../src/theme/tokens";

const queryClient = new QueryClient({
  defaultOptions: {
    // Ask even when the phone says it is offline, so a screen shows a clear error instead of waiting for ever.
    mutations: { networkMode: "always" },
    queries: { networkMode: "always", retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2 },
  },
});
// One person's bookings must never show to the next person on the same phone.
tokens.subscribe(() => {
  if (!tokens.signedIn()) queryClient.clear();
});

/** Screens outside a salon wear Closeout's own theme. */
export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Promise.all([tokens.load(), language.load()]).finally(() => setReady(true));
  }, []);
  const t = THEMES.ledger;
  if (!(fontsLoaded || fontError) || !ready) return <View style={{ flex: 1, backgroundColor: t.accent }} />;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.ground }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider theme={t}>
            <Stack screenOptions={{ headerShown: false, statusBarStyle: "dark", contentStyle: { backgroundColor: t.ground } }} />
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
