import type { Grant, Role } from "@strop/domain";
import { Link, Redirect, router, Slot, usePathname } from "expo-router";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { type Salon, tokens } from "../api/client";
import { useMe, useSalon, useSignedIn } from "../api/hooks";
import { useTheme } from "../theme/ThemeProvider";
import { Mark, Wordmark } from "../ui/brand";
import { Body, Button, CutMark, Display, ErrorNote, Icon, LinkText, Loading, Screen } from "../ui/kit";

interface Console { slug: string; salon: Salon; zone: string; currency: string; role: Role; name: string; can: (g: Grant) => boolean; manager: boolean; owner: boolean; wide: boolean; width: number }
const Ctx = createContext<Console | null>(null);
export const useConsole = () => useContext(Ctx)!;

export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", admin: "Admin", desk: "Front desk", barber: "Barber" };

const SECTIONS: { key: string; label: string; show: (c: Console) => boolean }[] = [
  { key: "", label: "Day sheet", show: () => true },
  { key: "grow", label: "Grow", show: (c) => c.can("outreach") || c.can("reports") || c.can("prices") },
  { key: "close", label: "Close the day", show: (c) => c.can("closing") || c.can("reports") },
  { key: "income", label: "Income", show: (c) => c.can("reports") },
  { key: "team", label: "Team", show: (c) => c.can("evaluation") || c.can("team") },
  { key: "pay", label: "Pay", show: (c) => c.owner },
  { key: "services", label: "Services", show: (c) => c.can("prices") },
  { key: "stock", label: "Products", show: () => true },
  { key: "customers", label: "Customers", show: () => true },
  { key: "reviews", label: "Reviews", show: (c) => c.manager },
  { key: "rules", label: "Rules", show: (c) => c.can("policies") },
  { key: "access", label: "Access", show: (c) => c.owner },
  { key: "look", label: "Look", show: (c) => c.can("look") },
  { key: "settings", label: "Settings", show: (c) => c.manager },
];

/** The console lives on a keyboard: every focused control gets a ring, also the ones that switch theirs off. */
function useFocusRing() {
  const t = useTheme();
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const el = document.createElement("style");
    el.textContent = `:focus-visible{outline:2px solid ${t.accent}!important;outline-offset:2px!important}#console-main:focus{outline:none!important}
[data-testid="console-skip"]{position:absolute!important;top:8px;inset-inline-start:-9999px;z-index:10}[data-testid="console-skip"]:focus{inset-inline-start:8px}
@media print{#console-side,[data-testid="console-actions"]{display:none!important}}`;
    document.head.appendChild(el);
    return () => el.remove();
  }, [t.accent]);
}

export async function signOut() {
  await tokens.signOut();
  router.replace("/signed-out");
}

function Nav({ c, current, onGo }: { c: Console; current: string; onGo?: () => void }) {
  return (
    <View role="navigation" accessibilityLabel="Console">
      {SECTIONS.filter((s) => s.show(c)).map((s) => {
        const on = s.key === current;
        return (
          <Link key={s.key} href={`/s/${c.slug}/admin${s.key ? `/${s.key}` : ""}`} asChild>
            <Pressable testID={`console-nav-${s.key || "day"}`} onPress={onGo} {...(on ? { "aria-current": "page" } : {})} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ width: 22 }}>{on && <CutMark width={22} />}</View>
              <Body weight={on ? "semi" : "regular"} tone={on ? "ink" : "muted"}>{s.label}</Body>
            </Pressable>
          </Link>
        );
      })}
    </View>
  );
}

function Person({ c }: { c: Console }) {
  return (
    <View>
      <Body weight="semi">{c.name}</Body>
      <Body size={14} tone="muted">{ROLE_LABEL[c.role]}</Body>
      <View style={{ flexDirection: "row", gap: 16 }}>
        <LinkText size={15} testID="console-account" label="Account" onPress={() => router.push(`/account?slug=${c.slug}`)} />
        <LinkText size={15} testID="console-sign-out" label="Sign out" onPress={() => { void signOut(); }} />
      </View>
    </View>
  );
}

/** Sign-in, role and grants, then the side menu (wide) or a menu button (phone) around the page. */
export function ConsoleFrame({ slug, bare }: { slug: string; bare: boolean }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const signedIn = useSignedIn();
  const me = useMe();
  const salon = useSalon(slug).data;
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  useFocusRing();
  useEffect(() => setMenu(false), [path]);
  const wide = width >= 1000;
  const mine = me.data?.memberships.find((m) => m.slug === slug);
  const name = me.data?.user.name ?? "";
  const c = useMemo<Console | null>(() => {
    if (!mine || !salon || mine.role === "barber") return null;
    const owner = mine.role === "owner";
    const grants = new Set<Grant>(mine.grants ?? []);
    return { slug, salon, zone: salon.branch.timezone, currency: salon.currency, role: mine.role, name, owner, manager: owner || mine.role === "admin", can: (g) => owner || grants.has(g), wide, width };
  }, [mine, salon, slug, wide, width, name]);

  if (!signedIn) return <Redirect href={`/sign-in?next=${encodeURIComponent(path)}`} />;
  if (me.isPending) return <Screen><Loading /></Screen>;
  if (!me.data) return <Screen><ErrorNote error={me.error} /><Button label="Try again" onPress={() => { void me.refetch(); }} /><Button kind="line" label="Sign out" onPress={() => { void signOut(); }} /></Screen>;
  if (!c) {
    const barber = mine?.role === "barber";
    return (
      <Screen>
        <Display size={32}>This part is for the people who run the shop</Display>
        <Body tone="muted">{barber ? "Your own chair, line and earnings are on your page." : "You are signed in with a number that does not work here."}</Body>
        <Button testID="console-leave" label={barber ? "Go to my chair" : `Go to ${salon?.name ?? "the salon"}`} onPress={() => router.replace(barber ? `/s/${slug}/chair` : `/s/${slug}`)} />
        <Button kind="line" label="Sign out" onPress={() => { void signOut(); }} />
      </Screen>
    );
  }
  const current = path.split("/admin")[1]?.split("/")[1] ?? "";
  const section = SECTIONS.find((s) => s.key === current);
  const page = !section || section.show(c) ? <Slot /> : (
    <Page title="Not switched on for you"><Body tone="muted">The owner decides who can use {section.label}. Ask for it.</Body></Page>
  );
  const main = <View nativeID="console-main" tabIndex={-1} role="main" style={{ flex: 1, minWidth: 0 }}>{page}</View>;
  if (bare) return <Ctx.Provider value={c}>{main}</Ctx.Provider>;
  return (
    <Ctx.Provider value={c}>
      <SafeAreaView style={{ flex: 1, backgroundColor: t.ground, flexDirection: wide ? "row" : "column" }} edges={["top", "left", "right"]}>
        {wide ? (
          <View nativeID="console-side" style={{ width: 202, borderEndWidth: 1, borderColor: t.line }}>
            {Platform.OS === "web" && <Pressable testID="console-skip" accessibilityRole="link" onPress={() => document.getElementById("console-main")?.focus()} style={{ backgroundColor: t.ground, padding: 12 }}><Body weight="semi">Skip to the page</Body></Pressable>}
            <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: 32, paddingBottom: 12, paddingStart: 28, paddingEnd: 12, gap: 18 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><Mark size={28} /><Wordmark height={19} /></View>
              <Body weight="semi">{c.salon.name}</Body>
              <Nav c={c} current={current} />
              <View style={{ flex: 1 }} />
              <Person c={c} />
            </ScrollView>
          </View>
        ) : (
          <View nativeID="console-side" style={{ borderBottomWidth: 1, borderColor: t.line, paddingHorizontal: 20 }}>
            <Pressable testID="console-menu" accessibilityRole="button" accessibilityLabel={menu ? "Close the menu" : "Open the menu"} aria-expanded={menu} onPress={() => setMenu(!menu)} style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Mark size={24} />
              <Body weight="semi" numberOfLines={1} style={{ flex: 1 }}>{c.salon.name}</Body>
              <Icon name={menu ? "close" : "menu"} size={22} />
            </Pressable>
          </View>
        )}
        {wide && <View style={{ width: 4, borderEndWidth: 1, borderColor: t.line }} />}
        {!wide && menu ? (
          <ScrollView contentContainerStyle={{ padding: 20, gap: 20 }}>
            <Nav c={c} current={current} onGo={() => setMenu(false)} />
            <LinkText label="Phone view" onPress={() => router.push(`/s/${slug}/shop`)} />
            <Person c={c} />
          </ScrollView>
        ) : main}
      </SafeAreaView>
    </Ctx.Provider>
  );
}

/** One console page: title, its actions on the same line, then the content. */
export function Page({ title, intro, actions, children, gap = 24 }: { title: string; intro?: string; actions?: ReactNode; children?: ReactNode; gap?: number }) {
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  return (
    <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: wide ? 40 : 20, paddingTop: wide ? 28 : 20, paddingBottom: 48 }}>
      <View style={{ width: "100%", maxWidth: 1320, gap }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
          <Display size={wide ? 40 : 32} style={{ flexShrink: 1 }}>{title}</Display>
          {actions && <View testID="console-actions" style={{ flexShrink: 1, maxWidth: "100%", flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 14 }}>{actions}</View>}
        </View>
        {intro && <Body tone="muted" style={{ maxWidth: 760, marginTop: -8 }}>{intro}</Body>}
        {children}
      </View>
    </ScrollView>
  );
}
