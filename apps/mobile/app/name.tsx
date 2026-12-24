import type { MyAccount } from "@strop/domain";
import { type Href, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useUpdateMe } from "../src/api/account";
import { isEmail, safeNext } from "../src/account/path";
import { Margin, NeedAccount, Split } from "../src/account/parts";
import { useSay } from "../src/account/say";
import { useLanguage } from "../src/i18n/language";
import { Body, Button, Display, ErrorNote, Field, SheetRow } from "../src/ui/kit";

/** A new person: his name, then whether he wants reminder texts. */
export default function Name() {
  return <NeedAccount>{(me) => <Steps me={me} />}</NeedAccount>;
}

function Steps({ me }: { me: MyAccount }) {
  const next = safeNext(useLocalSearchParams<{ next?: string }>().next);
  const L = useSay();
  const { language } = useLanguage();
  const save = useUpdateMe();
  const [step, setStep] = useState<"name" | "texts">("name");
  const [name, setName] = useState(me.user.name);
  const [email, setEmail] = useState(me.user.email ?? "");
  const [touched, setTouched] = useState(false);
  const badEmail = !!email.trim() && !isEmail(email.trim());

  const done = () => {
    if (next) return router.dismissTo(next as Href);
    if (router.canDismiss()) router.dismissAll();
    router.replace("/");
  };
  const saveName = () => {
    if (badEmail) return setTouched(true);
    save.mutate({ name: name.trim(), email: email.trim() || null, language }, { onSuccess: () => setStep("texts") });
  };
  const texts = (on: boolean) => save.mutate({ notify: { ...me.user.notify, dayBefore: on, twoHours: on, late: on } }, { onSuccess: done });

  if (step === "texts") {
    return (
      <Split footer={<>
        <Button label={L("Text me", "أرسل لي رسائل")} testID="texts-on" busy={save.isPending} onPress={() => texts(true)} />
        <Button kind="line" label={L("No texts", "بدون رسائل")} testID="texts-off" disabled={save.isPending} onPress={() => texts(false)} />
      </>}>
        <Display style={{ paddingTop: 32 }}>{L("Know when your chair is ready", "اعرف متى يكون كرسيك جاهزًا")}</Display>
        <Body tone="muted">{L("We can text you three things.", "يمكننا إرسال ثلاث رسائل لك.")}</Body>
        <View>
          <SheetRow first left={<Margin>{L("1 day", "يوم")}</Margin>} title={L("Before your visit", "قبل زيارتك")} sub={L("While there is time to move it", "ما دام هناك وقت لتغييرها")} />
          <SheetRow left={<Margin>{L("2 h", "ساعتان")}</Margin>} title={L("Before your visit", "قبل زيارتك")} sub={L("With the address", "مع العنوان")} />
          <SheetRow left={<Margin>{L("Now", "الآن")}</Margin>} title={L("If your barber runs late", "إذا تأخر حلاقك")} sub={L("So you leave home later", "لتخرج من البيت لاحقًا")} />
        </View>
        <Body tone="muted">{L("No offers unless you turn them on. Change this any time in Account.", "لا عروض إلا إذا طلبتها. يمكنك تغيير ذلك في أي وقت من الحساب.")}</Body>
        <ErrorNote error={save.error} />
      </Split>
    );
  }
  return (
    <Split footer={<Button label={L("Save and continue", "حفظ ومتابعة")} testID="name-save" busy={save.isPending} disabled={!name.trim()} onPress={saveName} />}>
      <Display style={{ paddingTop: 32 }}>{L("Who is in the chair?", "من سيجلس على الكرسي؟")}</Display>
      <Body tone="muted">{L("Your barber sees this name on the day sheet.", "يرى حلاقك هذا الاسم في كشف اليوم.")}</Body>
      <Field label={L("Name", "الاسم")} value={name} onChangeText={setName} size={24} autoFocus autoComplete="name" textContentType="name" maxLength={80} testID="name" returnKeyType="next" />
      <Field label={L("Email, optional", "البريد الإلكتروني، اختياري")} value={email} onChangeText={(v) => { setEmail(v); setTouched(false); }} onBlur={() => setTouched(true)} keyboardType="email-address" inputMode="email" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" maxLength={200} testID="email"
        error={touched && badEmail ? L("This is not a whole email address.", "هذا ليس بريدًا إلكترونيًا كاملًا.") : null} hint={L("Your receipts stay in the app either way.", "تبقى إيصالاتك في التطبيق في كل الأحوال.")} onSubmitEditing={() => { if (name.trim()) saveName(); }} />
      <ErrorNote error={save.error} />
    </Split>
  );
}
