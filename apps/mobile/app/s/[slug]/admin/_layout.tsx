import { useGlobalSearchParams, useLocalSearchParams, usePathname } from "expo-router";
import { ConsoleFrame } from "../../../../src/console/frame";

/** The console frame. The "day is closed" moment is shown without the menu. */
export default function ConsoleLayout() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { done } = useGlobalSearchParams<{ done?: string }>();
  const path = usePathname();
  return <ConsoleFrame slug={slug} bare={done === "1" && path.endsWith("/admin/close")} />;
}
