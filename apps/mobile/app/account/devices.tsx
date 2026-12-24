import type { Session } from "@strop/domain";
import { useMutation } from "@tanstack/react-query";
import { DateTime } from "luxon";
import { useState } from "react";
import { Platform, View } from "react-native";
import { leave, signOutEverywhere, useEndSession, useSessions } from "../../src/api/account";
import { backOr, PlainRow, startAt } from "../../src/account/parts";
import { useSay } from "../../src/account/say";
import { AccountPage, type Place, withSlug } from "../../src/account/Skin";
import { useLanguage } from "../../src/i18n/language";
import { Body, Button, Display, ErrorNote, LinkText, Load, Screen, Sheet, TopBar } from "../../src/ui/kit";

export default function Devices() {
  return <AccountPage>{(p) => <List {...p} />}</AccountPage>;
}

function List({ slug }: Place) {
  const L = useSay();
  const { language } = useLanguage();
  const sessions = useSessions();
  const end = useEndSession();
  const [sure, setSure] = useState(false);
  const everywhere = useMutation({ mutationFn: async () => { await signOutEverywhere(); await leave(() => startAt(slug ? `/signed-out?slug=${slug}` : "/signed-out"), false); } });
  const when = (s: Session) => {
    const d = DateTime.fromISO(s.lastSeenAt);
    return Date.now() - d.toMillis() < 120_000 ? L("active now", "نشط الآن") : L(`last used ${d.setLocale("en").toRelative()}`, `آخر استخدام ${d.setLocale(language).toRelative()}`);
  };
  return (
    <Screen header={<TopBar onBack={() => backOr(withSlug("/account", slug))} title={L("Signed-in devices", "الأجهزة المسجلة")} />}
      footer={<Button kind="stop" label={L("Sign out everywhere", "تسجيل الخروج من كل الأجهزة")} testID="sign-out-everywhere" onPress={() => setSure(true)} />}>
      <Display size={34}>{L("Where you are signed in", "أين أنت مسجل الدخول")}</Display>
      <Load q={sessions}>
        {(all) => (
          <View>
            {[...all].sort((a, b) => Number(b.current) - Number(a.current)).map((s, i) => {
              const name = s.device || L("Unknown device", "جهاز غير معروف");
              return (
                <PlainRow key={s.id} first={i === 0} testID={`device-${i}`} title={s.current ? (Platform.OS === "web" ? L("This browser", "هذا المتصفح") : L("This phone", "هذا الهاتف")) : name} sub={s.current ? `${name}, ${L("active now", "نشط الآن")}` : when(s)}
                  right={s.current ? <View /> : <LinkText tone="alert" label={end.isPending && end.variables === s.id ? L("Signing out", "جارٍ الخروج") : L("Sign out", "تسجيل الخروج")} testID={`device-out-${i}`} onPress={() => { if (!end.isPending) end.mutate(s.id); }} />} />
              );
            })}
          </View>
        )}
      </Load>
      <ErrorNote error={end.error} />
      <Body tone="muted">{L("See a device you do not know? Sign out everywhere, then sign in again with a new code.", "ترى جهازًا لا تعرفه؟ سجل الخروج من كل الأجهزة ثم ادخل برمز جديد.")}</Body>
      <Sheet open={sure} onClose={() => setSure(false)} label={L("Sign out everywhere", "تسجيل الخروج من كل الأجهزة")}>
        <Display size={32}>{L("Sign out everywhere?", "تسجيل الخروج من كل الأجهزة؟")}</Display>
        <Body tone="muted">{L("This device too. Your visits stay booked.", "هذا الجهاز أيضًا. تبقى زياراتك محجوزة.")}</Body>
        <ErrorNote error={everywhere.error} />
        <Button kind="stop" label={L("Sign out everywhere", "تسجيل الخروج من كل الأجهزة")} testID="everywhere-confirm" busy={everywhere.isPending} onPress={() => everywhere.mutate()} />
        <Button kind="line" label={L("Stay signed in", "البقاء مسجلًا")} disabled={everywhere.isPending} onPress={() => setSure(false)} />
      </Sheet>
    </Screen>
  );
}
