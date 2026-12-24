import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { deleteMe, leave } from "../../src/api/account";
import { backOr, go, Margin, startAt } from "../../src/account/parts";
import { useSay } from "../../src/account/say";
import { AccountPage, type Place, withSlug } from "../../src/account/Skin";
import { Button, Display, ErrorNote, Field, LinkText, Screen, SheetRow, TopBar } from "../../src/ui/kit";

export default function Delete() {
  return <AccountPage>{(p) => <Confirm {...p} />}</AccountPage>;
}

const plain = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();

function Confirm({ me, slug }: Place) {
  const L = useSay();
  const [typed, setTyped] = useState("");
  const name = me.user.name.trim();
  const right = !!name && plain(typed) === plain(name);
  const back = () => backOr(withSlug("/account", slug));
  const remove = useMutation({
    mutationFn: async () => {
      const r = await deleteMe(name);
      await leave(() => startAt(`/signed-out?until=${encodeURIComponent(r.undoUntil)}`), false);
    },
  });
  return (
    <Screen header={<TopBar onBack={back} title={L("Delete account", "حذف الحساب")} />}
      footer={<>
        <Button label={L("Keep my account", "أبقِ حسابي")} testID="delete-keep" disabled={remove.isPending} onPress={back} />
        <Button kind="stop" label={L("Delete account", "حذف الحساب")} testID="delete-confirm" disabled={!right} busy={remove.isPending} onPress={() => remove.mutate()} />
      </>}>
      <Display size={34}>{L("Delete your account?", "حذف حسابك؟")}</Display>
      <View>
        <SheetRow first left={<Margin>{L("Now", "الآن")}</Margin>} title={L("Your visits are cancelled", "تُلغى زياراتك")} sub={L("And you are signed out everywhere", "ويُسجل خروجك من كل الأجهزة")} />
        <SheetRow left={<Margin>{L("30 d", "30 يومًا")}</Margin>} title={L("You can still undo it", "يمكنك التراجع")} sub={L("Sign in with the same number", "سجل الدخول بنفس الرقم")} />
        <SheetRow left={<Margin>{L("After", "بعدها")}</Margin>} title={L("Paid receipts lose your name", "تفقد الإيصالات اسمك")} sub={L("Salons keep the amounts for tax", "يحتفظ الصالون بالمبالغ للضرائب")} />
      </View>
      {name
        ? <Field label={L("Type your name to delete", "اكتب اسمك للحذف")} value={typed} onChangeText={setTyped} placeholder={name} autoCorrect={false} testID="delete-name" />
        : <LinkText label={L("Add your name first, then you can delete.", "أضف اسمك أولًا ثم يمكنك الحذف.")} onPress={() => go(withSlug("/account/edit", slug))} />}
      <ErrorNote error={remove.error} />
    </Screen>
  );
}
