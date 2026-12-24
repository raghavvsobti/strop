import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useRefreshBookings, useVisit } from "../../../../src/api/customer";
import { useAppointmentAction, useServices } from "../../../../src/api/hooks";
import { ErrorLine, goBack, useShop, Wait } from "../../../../src/customer/bits";
import { Body, Button, Display, Field, RateInput, Screen, TopBar } from "../../../../src/ui/kit";

/** One mark per part of the visit. Only the parts that happened are asked about. */
export default function Rate() {
  const { slug, f, w } = useShop();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useVisit(slug, id);
  const services = useServices(slug).data;
  const act = useAppointmentAction(slug);
  const refresh = useRefreshBookings(slug);
  const [cut, setCut] = useState(0);
  const [beard, setBeard] = useState(0);
  const [service, setService] = useState(0);
  const [comment, setComment] = useState("");
  const back = goBack(`/s/${slug}/visits`);
  const a = q.data;
  if (!a) return <Screen header={<TopBar close onBack={back} />}><Wait q={q}>{() => null}</Wait></Screen>;
  if (a.review || a.status !== "completed") return <Screen header={<TopBar close onBack={back} />}><Display testID="rate-done">{a.review ? w.thanks : w.doneTitle}</Display><Body tone="muted">{a.review ? w.ratedAlready : w.notRated}</Body><Button label={w.seeVisit} onPress={() => router.replace(`/s/${slug}/visit/${id}`)} testID="rate-visit" /></Screen>;
  const hadBeard = a.items.some((i) => /beard|shave|لحية/i.test(i.name));
  const hadCut = a.items.some((i) => services?.find((s) => s.id === i.serviceId)?.kind === "main" || /cut|fade|قص/i.test(i.name));
  const given = [hadCut ? cut : 5, hadBeard ? beard : 5, service];
  const low = given.some((x) => x > 0 && x < 4);
  return (
    <Screen header={<TopBar close onBack={back} />} footer={
      <Button label={w.send} disabled={given.some((x) => x === 0)} busy={act.isPending} testID="rate-send" onPress={() =>
        act.mutate({ id: a.id, action: "review", body: { ratingCut: hadCut ? cut : undefined, ratingBeard: hadBeard ? beard : undefined, ratingService: service, comment: comment.trim() || undefined } }, { onSuccess: (x) => refresh(x) })} />
    }>
      <View><Display>{w.rateVisit(a.staff.name)}</Display><Body tone="muted">{`${f.date(a.start)}. ${a.items.map((i) => i.name).join(" + ")}`}</Body></View>
      {hadCut && <RateInput testID="rate-cut" label={w.cut} words={w.rateWords} value={cut} onChange={setCut} />}
      {hadBeard && <RateInput testID="rate-beard" label={w.beard} words={w.rateWords} value={beard} onChange={setBeard} />}
      <RateInput testID="rate-service" label={w.service} words={w.rateWords} value={service} onChange={setService} />
      <Field testID="rate-note" label={low ? w.whatChange(a.staff.name) : w.anythingToSay} hint={w.bothRead(a.staff.name)} value={comment} onChangeText={setComment} multiline maxLength={1000} />
      <ErrorLine error={act.error} />
    </Screen>
  );
}
