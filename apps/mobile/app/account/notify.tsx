import type { NotifyPrefs } from "@strop/domain";
import { useState } from "react";
import { View } from "react-native";
import { useUpdateMe } from "../../src/api/account";
import { backOr, PlainRow } from "../../src/account/parts";
import { useSay } from "../../src/account/say";
import { AccountPage, type Place, withSlug } from "../../src/account/Skin";
import { Body, Display, ErrorNote, Screen, Toggle, TopBar } from "../../src/ui/kit";

export default function Notify() {
  return <AccountPage>{(p) => <Switches {...p} />}</AccountPage>;
}

function Switches({ me, slug }: Place) {
  const L = useSay();
  const save = useUpdateMe();
  /** Shown at once, put back when saving fails. */
  const [draft, setDraft] = useState<NotifyPrefs | null>(null);
  const now = draft ?? me.user.notify;
  const flip = (k: keyof NotifyPrefs, on: boolean) => {
    const next = { ...now, [k]: on };
    setDraft(next);
    save.mutate({ notify: next }, { onSettled: () => setDraft(null) });
  };
  const rows: [keyof NotifyPrefs, string, string][] = [
    ["dayBefore", L("1 day before", "قبل يوم"), L("While there is time to move it", "ما دام هناك وقت لتغييرها")],
    ["twoHours", L("2 hours before", "قبل ساعتين"), L("With the address", "مع العنوان")],
    ["late", L("Barber running late", "تأخر الحلاق"), L("So you leave later", "لتخرج لاحقًا")],
    ["rate", L("Rate your visit", "قيّم زيارتك"), L("Once, after the visit", "مرة واحدة بعد الزيارة")],
    ["news", L("News and offers", "الأخبار والعروض"), L("Open chairs and time for a cut. Two a month at most.", "الكراسي الشاغرة وموعد القصة. مرتان في الشهر على الأكثر.")],
  ];
  return (
    <Screen header={<TopBar onBack={() => backOr(withSlug("/account", slug))} title={L("Texts", "الرسائل")} />}>
      <Display size={34}>{L("What should we text you?", "ماذا نرسل لك؟")}</Display>
      <View>
        {rows.map(([k, title, sub], i) => <PlainRow key={k} first={i === 0} title={title} sub={sub} right={<Toggle on={now[k]} label={title} testID={`notify-${k}`} disabled={save.isPending} onChange={(v) => flip(k, v)} />} />)}
      </View>
      <ErrorNote error={save.error} />
      <Body tone="muted">{L("Texts about a change to your booking always come.", "تصلك دائمًا الرسائل عن أي تغيير في حجزك.")}</Body>
    </Screen>
  );
}
