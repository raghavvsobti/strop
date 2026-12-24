import { type Href, Redirect, router } from "expo-router";
import { useEffect } from "react";
import { Pressable, View } from "react-native";
import { isNotFound, leave, useSalonMaybe } from "../src/api/account";
import { useMe, useSignedIn } from "../src/api/hooks";
import { forgetSalon, useDevice } from "../src/account/device";
import { signInPath } from "../src/account/path";
import { go, LanguageSwitch, Logo, ServerSetting, Splash, Split, startAt, useWide } from "../src/account/parts";
import { useSay } from "../src/account/say";
import { homeFor } from "../src/nav";
import { useTheme } from "../src/theme/ThemeProvider";
import { Body, Button, Display, ErrorNote, Icon, LinkText, Screen } from "../src/ui/kit";

/** Dedicated white label builds set EXPO_PUBLIC_TENANT and open straight into that salon. */
const FIXED_TENANT = process.env.EXPO_PUBLIC_TENANT || null;

/** The first screen decides: a workplace, the last salon, or Welcome. */
export default function Entry() {
  const device = useDevice();
  const signedIn = useSignedIn();
  const me = useMe();
  const wide = useWide();
  const L = useSay();

  const jobs = me.data?.memberships ?? [];
  const wantsWork = signedIn && device?.place !== "personal";
  const job = !me.data || !wantsWork ? null
    : FIXED_TENANT ? jobs.find((m) => m.slug === FIXED_TENANT) ?? null
      : jobs.find((m) => m.slug === device?.place) ?? (jobs.length === 1 ? jobs[0]! : null);
  const slug = FIXED_TENANT ?? device?.salons[0]?.slug ?? null;
  const customer = !!device && (!signedIn || (!!me.data && !job && (jobs.length === 0 || device.place === "personal" || !!FIXED_TENANT)));
  // Make sure the salon is still there, or its Back button would lead to itself for ever.
  const salon = useSalonMaybe(customer ? slug : null);
  const gone = !FIXED_TENANT && isNotFound(salon.error);
  useEffect(() => { if (gone && slug) void forgetSalon(slug); }, [gone, slug]);

  if (!device) return <Splash />;
  if (signedIn && !me.data) {
    if (!me.error) return <Splash />;
    return <Trouble error={me.error} busy={me.isFetching} onRetry={() => { void me.refetch(); }} other={{ label: L("Sign out", "تسجيل الخروج"), onPress: () => { void leave(() => startAt("/signed-out")); } }} />;
  }
  if (job) return <Redirect href={homeFor(job.slug, job.role, wide) as Href} />;
  if (!customer) return <Redirect href="/choose" />;
  if (signedIn && !jobs.length && me.data?.user.platformOwner && !slug) return <Redirect href={"/platform" as Href} />;
  if (slug && !gone) {
    if (salon.data) return <Redirect href={`/s/${slug}` as Href} />;
    if (salon.error) return <Trouble error={salon.error} busy={salon.isFetching} onRetry={() => { void salon.refetch(); }} other={FIXED_TENANT ? undefined : { label: L("Find another salon", "ابحث عن صالون آخر"), onPress: () => go("/find") }} />;
    return <Splash />;
  }
  return <Welcome name={me.data?.user.name} signedIn={signedIn} />;
}

function Trouble({ error, busy, onRetry, other }: { error: unknown; busy: boolean; onRetry: () => void; other?: { label: string; onPress: () => void } }) {
  const L = useSay();
  return (
    <Screen header={<View style={{ paddingTop: 16 }}><Logo /></View>} footer={<><Button label={L("Try again", "حاول مرة أخرى")} busy={busy} onPress={onRetry} testID="start-retry" />{other && <Button kind="line" {...other} />}</>}>
      <View style={{ flex: 1, justifyContent: "center", gap: 16 }}>
        <Display size={36}>{L("Can't open it now", "تعذر الفتح الآن")}</Display>
        <ErrorNote error={error} />
        <ServerSetting />
      </View>
    </Screen>
  );
}

function Welcome({ name, signedIn }: { name?: string; signedIn: boolean }) {
  const t = useTheme();
  const L = useSay();
  const rows = [
    { testID: "welcome-book", title: L("Book a visit", "احجز زيارة"), sub: L("Find your salon by its code or link", "ابحث عن صالونك بالرمز أو الرابط"), to: "/find" },
    { testID: "staff-sign-in", title: L("I work at a salon", "أعمل في صالون"), sub: L("See your chair and your earnings", "اطلع على كرسيك وأرباحك"), to: signedIn ? "/choose?go=1" : signInPath("/choose?go=1") },
    { testID: "welcome-open", title: L("Open a salon", "افتح صالونًا"), sub: L("Set up a team or a solo chair", "جهز فريقًا أو كرسيًا واحدًا"), to: "/open" },
  ];
  return (
    <Split header={<WelcomeTop />}>
      <View style={{ flexGrow: 1, justifyContent: "flex-end" }}>
        <Display size={52} testID="welcome" style={{ paddingBottom: 24 }}>{L("Book a chair.\nOr run one.", "احجز كرسيًا.\nأو أدر واحدًا.")}</Display>
        <View style={{ borderTopWidth: 2, borderColor: t.ink }}>
          {rows.map((r, i) => (
            <Pressable key={r.testID} testID={r.testID} accessibilityRole="button" accessibilityLabel={`${r.title}, ${r.sub}`} onPress={() => go(r.to)}
              style={({ pressed }) => ({ minHeight: 85, paddingVertical: 14, flexDirection: "row", alignItems: "center", gap: 16, borderTopWidth: i ? 1 : 0, borderColor: t.line, backgroundColor: pressed ? t.surface : "transparent" })}>
              <View style={{ flex: 1 }}><Body size={20} weight="semi" style={{ lineHeight: 26 }}>{r.title}</Body><Body size={15} tone="muted">{r.sub}</Body></View>
              <Icon name="next" size={20} color={t.accent} weight={2.2} />
            </Pressable>
          ))}
        </View>
        {signedIn && <LinkText testID="welcome-account" label={name ? L(`Signed in as ${name}`, `مسجل الدخول باسم ${name}`) : L("Your account", "حسابك")} onPress={() => router.push("/account" as Href)} />}
        <ServerSetting />
      </View>
    </Split>
  );
}

function WelcomeTop() {
  const wide = useWide();
  return <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: wide ? 0 : 16 }}>{wide ? <View /> : <Logo />}<LanguageSwitch /></View>;
}
