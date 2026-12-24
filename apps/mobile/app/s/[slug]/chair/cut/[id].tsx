import type { Cut, CustomerCard } from "@strop/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { type LayoutChangeEvent, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useCard, useSaveCut } from "../../../../../src/api/chair";
import type { Appointment } from "../../../../../src/api/client";
import { useAppointment } from "../../../../../src/api/hooks";
import { firstName } from "../../../../../src/chair/logic";
import { SignedIn, SmallLink, useBack, useSlug, useViewer } from "../../../../../src/chair/parts";
import { Body, Button, CutComb, Display, ErrorNote, Field, Hairline, Load, Screen, Stepper, Toggle, TopBar } from "../../../../../src/ui/kit";

export default function CutSave() {
  return <SignedIn><Gate /></SignedIn>;
}
function Gate() {
  const slug = useSlug();
  const { id } = useLocalSearchParams<{ id: string }>();
  const back = useBack(slug);
  const appt = useAppointment(slug, id);
  const card = useCard(slug, appt.data?.customer.id);
  const a = appt.data;
  if (!a || !card.data) return <Screen header={<TopBar onBack={back} title="Save the cut" />}><Load q={a ? card : appt}>{() => null}</Load></Screen>;
  return <Form slug={slug} a={a} card={card.data} onBack={back} />;
}

type Part = "neck" | "sides" | "top";
const HEIGHT = 170;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const half = (v: number) => Math.round(v * 2) / 2;
const mm = (v: number) => `${v} mm`;

/** Lengths start from the last cut. Drag the strokes up and down, or use the buttons. */
function Form({ slug, a, card, onBack }: { slug: string; a: Appointment; card: CustomerCard; onBack: () => void }) {
  const { home } = useViewer(slug);
  const own = card.cuts.find((c) => c.appointmentId === a.id);
  const last = own ?? card.cuts[0];
  const [c, set] = useState<Pick<Cut, "neckMm" | "sidesFromMm" | "sidesToMm" | "topMm" | "beardMm">>(last ?? { neckMm: 0, sidesFromMm: 3, sidesToMm: 9, topMm: 30, beardMm: null });
  const [title, setTitle] = useState(last?.title ?? "");
  const [note, setNote] = useState(last?.note ?? "");
  const [hot, setHot] = useState<Part | null>(null);
  const save = useSaveCut(slug, a.id);
  const width = useRef(1);
  const from = useRef({ part: "top" as Part, c });
  const name = firstName(a.customer.name);
  const patch = (p: Partial<typeof c>) => set((x) => ({ ...x, ...p }));

  const pan = Gesture.Pan().runOnJS(true).minDistance(4)
    .onStart((e) => {
      const p = clamp((e.x - e.translationX) / width.current, 0, 0.999);
      const part: Part = p < 0.08 ? "neck" : p < 0.55 ? "sides" : "top";
      from.current = { part, c };
      setHot(part);
    })
    .onUpdate((e) => {
      const { part, c: s } = from.current;
      const up = -e.translationY / (HEIGHT - 34);
      if (part === "top") patch({ topMm: clamp(Math.round(s.topMm + up * 80), 0, 300) });
      else if (part === "neck") patch({ neckMm: clamp(half(s.neckMm + up * 12), 0, 50) });
      else { const d = up * 25; patch({ sidesFromMm: clamp(half(s.sidesFromMm + d), 0, 100), sidesToMm: clamp(half(s.sidesToMm + d), 0, 100) }); }
    })
    .onFinalize(() => setHot(null));

  const row = (label: string, value: number, key: "neckMm" | "sidesFromMm" | "sidesToMm" | "topMm" | "beardMm", part: Part | null, max: number, step: number, limit: (v: number) => Partial<typeof c> = () => ({})) => (
    <View key={key}>
      <View style={{ minHeight: 58, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Body weight="semi" style={{ flexShrink: 1 }}>{label}</Body>
        <Stepper testID={`cut-${key}`} label={label} value={value} min={0} max={max} step={step} format={mm} onChange={(v) => { setHot(part); patch({ [key]: v, ...limit(v) }); }} />
      </View>
      <Hairline />
    </View>
  );

  return (
    <Screen header={<TopBar onBack={onBack} title={a.customer.name} right={<SmallLink testID="cut-skip" label="Skip" onPress={() => router.replace(home as never)} />} />}
      footer={<><ErrorNote error={save.error} /><Button testID="cut-save" label={`Save to ${name}'s card`} busy={save.isPending} disabled={!title.trim()} onPress={() => save.mutate({ ...c, title: title.trim(), note: note.trim() }, { onSuccess: () => router.replace(home as never) })} /></>}>
      <View style={{ gap: 8 }}>
        <Display>{own ? "Change this cut" : last ? "Same as last time?" : "Save this cut"}</Display>
        <Body tone="muted">{last ? "These are the last lengths. " : "Set the lengths once and the next visit starts from them. "}Slide the strokes up and down, or use the buttons.</Body>
      </View>
      <GestureDetector gesture={pan}>
        <View testID="cut-comb" onLayout={(e: LayoutChangeEvent) => { width.current = Math.max(1, e.nativeEvent.layout.width); }}><CutComb cut={c} height={HEIGHT} hot={hot} /></View>
      </GestureDetector>
      <View>
        <Hairline />
        {row("Neck", c.neckMm, "neckMm", "neck", 50, 0.5)}
        {row("Sides, lowest", c.sidesFromMm, "sidesFromMm", "sides", 100, 0.5, (v) => ({ sidesToMm: Math.max(v, c.sidesToMm) }))}
        {row("Sides, highest", c.sidesToMm, "sidesToMm", "sides", 100, 0.5, (v) => ({ sidesFromMm: Math.min(v, c.sidesFromMm) }))}
        {row("Top", c.topMm, "topMm", "top", 300, 1)}
        {c.beardMm !== null && row("Beard", c.beardMm, "beardMm", null, 100, 0.5)}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 58 }}><Body>Did the beard too</Body><Toggle testID="cut-beard" label="Did the beard too" on={c.beardMm !== null} onChange={(on) => patch({ beardMm: on ? last?.beardMm ?? 9 : null })} /></View>
      </View>
      <Field testID="cut-title" label="Name of the cut" value={title} onChangeText={setTitle} placeholder="Low fade, long top" maxLength={60} hint={title.trim() ? undefined : "Give it a name to save it"} />
      <Field testID="cut-note" label="Note for next time" value={note} onChangeText={setNote} maxLength={300} multiline />
    </Screen>
  );
}
