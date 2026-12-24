import { useState } from "react";
import { View } from "react-native";
import { useUpdateMe } from "../../src/api/account";
import { backOr, useStart } from "../../src/account/parts";
import { isEmail } from "../../src/account/path";
import { prettyPhone } from "../../src/account/places";
import { useSay } from "../../src/account/say";
import { AccountPage, type Place, withSlug } from "../../src/account/Skin";
import { Body, Button, ErrorNote, Field, Initial, Screen, TopBar } from "../../src/ui/kit";

export default function Edit() {
  return <AccountPage>{(p) => <Form {...p} />}</AccountPage>;
}

function Form({ me, slug }: Place) {
  const L = useSay();
  const start = useStart();
  const save = useUpdateMe();
  const [name, setName] = useState(me.user.name);
  const [email, setEmail] = useState(me.user.email ?? "");
  const [touched, setTouched] = useState(false);
  const mail = email.trim();
  const bad = !!mail && !isEmail(mail);
  const same = name.trim() === me.user.name && mail === (me.user.email ?? "");
  const back = () => backOr(withSlug("/account", slug));
  const submit = () => {
    if (bad) return setTouched(true);
    if (!name.trim() || same) return;
    save.mutate({ name: name.trim(), email: mail || null }, { onSuccess: back });
  };
  return (
    <Screen header={<TopBar onBack={back} title={L("Your details", "بياناتك")} />} footer={<Button label={L("Save", "حفظ")} testID="edit-save" busy={save.isPending} disabled={!name.trim() || same} onPress={submit} />}>
      <Initial name={name || "?"} size={92} />
      <Field label={L("Name", "الاسم")} value={name} onChangeText={setName} maxLength={80} autoComplete="name" textContentType="name" testID="edit-name" hint={L("Your barber sees this name on the day sheet.", "يرى حلاقك هذا الاسم في كشف اليوم.")} />
      <Field label={L("Email, optional", "البريد الإلكتروني، اختياري")} value={email} onChangeText={(v) => { setEmail(v); setTouched(false); }} onBlur={() => setTouched(true)} onSubmitEditing={submit} maxLength={200} keyboardType="email-address" inputMode="email" autoCapitalize="none" autoCorrect={false} autoComplete="email" testID="edit-email"
        error={touched && bad ? L("This is not a whole email address.", "هذا ليس بريدًا إلكترونيًا كاملًا.") : null} />
      <View style={{ gap: 4 }}>
        <Body size={14} weight="semi" tone="muted">{L("Phone number", "رقم الهاتف")}</Body>
        <Body size={20} weight="medium" style={start}>{`\u2066${prettyPhone(me.user.phone)}\u2069`}</Body>
        <Body size={14} tone="muted">{L("You sign in with this number. It can't be changed here yet.", "تسجل الدخول بهذا الرقم. لا يمكن تغييره هنا بعد.")}</Body>
      </View>
      <ErrorNote error={save.error} />
    </Screen>
  );
}
