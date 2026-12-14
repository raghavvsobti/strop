import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useAppointment, useAppointmentAction } from "../../../../src/api/hooks";
import { Body, Button, Display, ErrorNote, Field, Loading, Screen } from "../../../../src/ui/kit";
import { CombRating } from "../../../../src/ui/marks";

export default function Review() {
  const { slug, id } = useLocalSearchParams<{ slug: string; id: string }>();
  const appt = useAppointment(slug, id);
  const action = useAppointmentAction(slug);
  const [cut, setCut] = useState(0);
  const [beard, setBeard] = useState(0);
  const [service, setService] = useState(0);
  const [comment, setComment] = useState("");
  if (!appt.data) return <Screen><Loading /></Screen>;
  const a = appt.data;
  const hadBeard = a.items.some((i) => /beard/i.test(i.name));
  const hadCut = a.items.some((i) => /cut/i.test(i.name));

  return (
    <Screen>
      <Body tone="accent" accessibilityRole="link" onPress={() => router.back()}>
        Back
      </Body>
      <Display size={34}>How was {a.staff.name}?</Display>
      {hadCut && <CombRating label="Cut" value={cut} onChange={setCut} />}
      {hadBeard && <CombRating label="Beard" value={beard} onChange={setBeard} />}
      <CombRating label="Service" value={service} onChange={setService} />
      <Field label="A note for the salon (optional)" value={comment} onChangeText={setComment} multiline maxLength={1000} style={{ minHeight: 96, textAlignVertical: "top" }} testID="review-note" />
      <ErrorNote error={action.error} />
      <Button
        label="Send review"
        disabled={service === 0}
        busy={action.isPending}
        testID="send-review"
        onPress={() =>
          action.mutate(
            {
              id: a.id,
              action: "review",
              body: { ratingCut: hadCut && cut ? cut : undefined, ratingBeard: hadBeard && beard ? beard : undefined, ratingService: service, comment: comment.trim() || undefined },
            },
            { onSuccess: () => router.replace(`/s/${slug}/visit/${a.id}`) },
          )
        }
      />
    </Screen>
  );
}
