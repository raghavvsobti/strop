import type { Grant } from "@strop/domain";
import { useState } from "react";
import { View } from "react-native";
import { useSessions } from "../../src/api/account";
import { rememberPlace } from "../../src/account/device";
import { backOr, go, PlainRow, roleName, ServerSetting, startAt, swap, useStart, useWide } from "../../src/account/parts";
import { prettyPhone } from "../../src/account/places";
import { SignOutSheet } from "../../src/account/SignOutSheet";
import { useSay } from "../../src/account/say";
import { AccountPage, type Place, withSlug } from "../../src/account/Skin";
import { useLanguage } from "../../src/i18n/language";
import { homeFor } from "../../src/nav";
import { Body, Button, Display, NavBar, Screen, TopBar } from "../../src/ui/kit";

/** Your account, as a customer, a barber or the shop side. */
export default function Account() {
  return <AccountPage>{(p) => <Rows {...p} />}</AccountPage>;
}

interface Row { key: string; title: string; sub?: string; to: string }

function Rows(place: Place) {
  const { me, slug, salon, job, device } = place;
  const L = useSay();
  const wide = useWide();
  const start = useStart();
  const { language } = useLanguage();
  const sessions = useSessions();
  const [leaving, setLeaving] = useState(false);
  const base = slug ? `/s/${slug}` : null;
  const u = me.user;
  const n = u.notify;

  const reminders = [n.dayBefore && L("1 day before", "قبل يوم"), n.twoHours && L("2 hours before", "قبل ساعتين"), n.late && L("when late", "عند التأخير")].filter(Boolean).join(", ");
  const details: Row = { key: "details", title: L("Your details", "بياناتك"), sub: job ? undefined : L("Name and email", "الاسم والبريد"), to: "/account/edit" };
  const texts: Row = { key: "notify", title: job ? L("Texts about my own visits", "رسائل عن زياراتي") : L("Texts", "الرسائل"), sub: reminders || L("Off", "متوقفة"), to: "/account/notify" };
  const devices: Row = { key: "devices", title: L("Signed-in devices", "الأجهزة المسجلة"), sub: sessions.data ? (sessions.data.length === 1 ? L("This one only", "هذا الجهاز فقط") : L(`${sessions.data.length} devices`, `${sessions.data.length} أجهزة`)) : undefined, to: "/account/devices" };
  const lang: Row = { key: "language", title: L("Language", "اللغة"), sub: language === "ar" ? "العربية" : "English", to: "/account/language" };
  const remove: Row = { key: "delete", title: L("Delete account", "حذف الحساب"), to: "/account/delete" };
  const others = me.memberships.filter((m) => m.slug !== job?.slug).map((m) => m.name);
  const change: Row = { key: "switch", title: job ? L("Switch workplace", "تبديل مكان العمل") : L("Go to work", "إلى العمل"), sub: [...others, ...(job ? [L("Personal", "شخصي")] : [])].join(", "), to: "/choose" };
  const platform: Row[] = u.platformOwner ? [{ key: "platform", title: L("All salons", "كل الصالونات"), sub: L("Closeout platform", "منصة Closeout"), to: "/platform" }] : [];

  const can = (g: Grant) => !!job && (job.role === "owner" || job.grants?.includes(g));
  const admin = `${base}/admin`;
  const shop: Row[] = !job || !base || (job.role !== "owner" && job.role !== "admin" && job.role !== "desk") ? [] : [
    ...(can("prices") ? [{ key: "services", title: L("Services and prices", "الخدمات والأسعار"), to: `${admin}/services` }] : []),
    ...(job.role === "owner" ? [{ key: "access", title: L("Who can do what", "الصلاحيات"), sub: L("Admin, front desk, barbers", "المدير والاستقبال والحلاقون"), to: `${admin}/access` }] : []),
    ...(can("policies") ? [{ key: "rules", title: L("Rules", "القواعد"), sub: L("Home visits, cancelling, tips", "الزيارات المنزلية والإلغاء والإكراميات"), to: `${admin}/rules` }] : []),
    ...(can("look") ? [{ key: "look", title: L("Look and layout", "المظهر والتخطيط"), to: `${admin}/look` }] : []),
    ...(job.role === "owner" ? [{ key: "settings", title: L("Opening hours and salon details", "أوقات العمل وبيانات الصالون"), to: `${admin}/settings` }, { key: "import", title: L("Bring customers from another app", "انقل الزبائن من تطبيق آخر"), to: `/open?step=import&slug=${slug}` }] : []),
  ];
  const customer: Row[] = job || !base ? [] : [
    { key: "cuts", title: L("Your cut card", "بطاقة قصتك"), to: `${base}/cut` },
    { key: "packs", title: L("Visit packs", "باقات الزيارات"), to: `${base}/packs` },
  ];
  const salons: Row = { key: "salons", title: L("Salons", "الصالونات"), sub: device.salons.map((s) => s.name).join(", ") || undefined, to: "/find" };
  const rows = job
    ? [...shop, details, change, texts, devices, lang, ...platform, remove]
    : [details, texts, ...customer, salons, ...(me.memberships.length ? [change] : []), devices, lang, ...platform, remove];

  const home = job && base ? homeFor(job.slug, job.role, wide) : base ?? "/";
  const tab = (key: string, label: string, to: string) => ({ key, label, onPress: () => swap(to) });
  const me_ = { key: "account", label: L("Account", "الحساب"), onPress: () => {} };
  const tabs = !base || wide ? null
    : !job ? [tab("home", L("Home", "الرئيسية"), base), tab("visits", L("Visits", "الزيارات"), `${base}/visits`), me_]
      : job.role === "barber" ? [tab("today", L("Today", "اليوم"), `${base}/chair`), tab("earnings", L("Earnings", "الأرباح"), `${base}/chair/earnings`), tab("hours", L("Hours", "الدوام"), `${base}/chair/hours`), me_]
        : [tab("today", L("Today", "اليوم"), `${base}/shop`), ...(can("reports") ? [tab("money", L("Money", "المال"), `${base}/shop/month`)] : []), tab("team", L("Team", "الفريق"), `${base}/shop/team`), me_];

  const open = async (r: Row) => {
    // The customer side and the workplace share this screen. Remember which one we are on.
    if (!job && r.key === "salons" && me.memberships.length) await rememberPlace("personal");
    go(r.to.startsWith("/account") ? withSlug(r.to, slug) : r.to);
  };
  return (
    <Screen header={tabs ? undefined : <TopBar onBack={() => (wide ? startAt(home) : backOr(home))} title={salon?.name} />} nav={tabs ? <NavBar current="account" items={tabs} /> : undefined}>
      <View style={{ paddingTop: tabs ? 24 : 0, gap: 4 }}>
        <Display testID="account-name" style={start}>{u.name || L("Your account", "حسابك")}</Display>
        <Body tone="muted" style={start}>{job ? `${roleName(L, job.role, job.kind)}${job.kind === "solo" && job.role === "owner" ? "" : `, ${job.name}`}` : `\u2066${prettyPhone(u.phone)}\u2069`}</Body>
      </View>
      <View>{rows.map((r, i) => <PlainRow key={r.key} first={i === 0} testID={`account-row-${r.key}`} title={r.title} sub={r.sub} onPress={() => { void open(r); }} />)}</View>
      <View style={{ marginTop: "auto", gap: 16 }}>
        <Button kind="line" label={L("Sign out", "تسجيل الخروج")} testID="sign-out" onPress={() => setLeaving(true)} />
        <ServerSetting />
      </View>
      <SignOutSheet open={leaving} onClose={() => setLeaving(false)} place={place} />
    </Screen>
  );
}
