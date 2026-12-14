import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { SPACE } from "../theme/tokens";
import { Body } from "./kit";

const ITEMS = [
  { key: "calendar", label: "Calendar", path: "admin" },
  { key: "reports", label: "Income", path: "admin/reports" },
  { key: "policies", label: "Policies", path: "admin/policies" },
] as const;

export function AdminNav({ slug, current, name }: { slug: string; current: (typeof ITEMS)[number]["key"]; name: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: SPACE(1.5) }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Body weight="semi">{name}</Body>
        <Body tone="accent" accessibilityRole="link" onPress={() => router.replace("/")}>Accounts</Body>
      </View>
      <View style={{ flexDirection: "row", gap: SPACE(3), borderBottomWidth: 1, borderBottomColor: t.line }} accessibilityRole="tablist">
        {ITEMS.map((i) => {
          const on = i.key === current;
          return (
            <Pressable
              key={i.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => router.replace(`/s/${slug}/${i.path}`)}
              style={{ paddingVertical: SPACE(1.5), borderBottomWidth: 2, borderBottomColor: on ? t.accent : "transparent", marginBottom: -1 }}
              testID={`nav-${i.key}`}
            >
              <Body weight={on ? "semi" : "regular"} tone={on ? "ink" : "muted"}>{i.label}</Body>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
