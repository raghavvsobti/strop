import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { isNotFound } from "../src/api/account";
import { api, type Salon } from "../src/api/client";
import { salonPath } from "../src/api/hooks";
import { rememberSalon, useDevice } from "../src/account/device";
import { isSlug, salonCode } from "../src/account/path";
import { backOr, go, ServerSetting, Split, useStart } from "../src/account/parts";
import { useSay } from "../src/account/say";
import { Body, Button, Display, ErrorNote, Field, Initial, RowArrow, Section, SheetRow, TopBar } from "../src/ui/kit";

export default function Find() {
  const L = useSay();
  const start = useStart();
  const qc = useQueryClient();
  const device = useDevice();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const code = salonCode(text);

  const open = async (slug: string) => {
    if (busy) return;
    setWrong(null);
    setError(null);
    if (!isSlug(slug)) return setWrong(L("Type the code or paste the booking link.", "اكتب الرمز أو الصق رابط الحجز."));
    setBusy(true);
    try {
      const s = await qc.fetchQuery({ queryKey: ["salon", slug], queryFn: () => api<Salon>(salonPath(slug)), staleTime: 60_000 });
      await rememberSalon({ slug: s.slug, name: s.name, kind: s.kind, address: s.branch.address });
      go(`/s/${s.slug}`);
    } catch (e) {
      if (isNotFound(e)) setWrong(L(`No salon has the code "${slug}". Check the letters.`, `لا يوجد صالون بالرمز "${slug}". تحقق من الحروف.`));
      else setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Split header={<TopBar onBack={() => backOr("/")} />}
      footer={<Button label={L("Open salon", "افتح الصالون")} onPress={() => { void open(code); }} disabled={!text.trim()} busy={busy} testID="open-salon" />}>
      <Display>{L("Which salon?", "أي صالون؟")}</Display>
      <Field label={L("Salon code", "رمز الصالون")} value={text} onChangeText={(v) => { setText(v); setWrong(null); setError(null); }} size={30} autoCapitalize="none" autoCorrect={false} spellCheck={false} returnKeyType="go" onSubmitEditing={() => { if (text.trim()) void open(code); }} testID="salon-code"
        error={wrong} hint={text.includes("/") && code ? L(`Salon code: ${code}`, `رمز الصالون: ${code}`) : L("It is on the salon's door, card or website. You can paste the booking link too.", "تجده على باب الصالون أو بطاقته أو موقعه. يمكنك أيضًا لصق رابط الحجز.")} />
      <ErrorNote error={error} />
      {!!device?.salons.length && (
        <Section title={L("Been before", "زرتها من قبل")}>
          <View>
            {device.salons.map((s, i) => (
              <SheetRow key={s.slug} first={i === 0} testID={`recent-${s.slug}`} left={<Initial name={s.name} size={40} />} title={<Body weight="semi" style={start}>{s.name}</Body>} sub={s.kind === "solo" ? L("Master barber", "حلاق مستقل") : s.address} right={<RowArrow />} label={s.name} minHeight={72} onPress={() => { void open(s.slug); }} />
            ))}
          </View>
        </Section>
      )}
      <Body size={14} tone="muted">{L("A QR code on the door? Point your phone's camera at it.", "هناك رمز QR على الباب؟ وجّه كاميرا هاتفك إليه.")}</Body>
      <ServerSetting />
    </Split>
  );
}
