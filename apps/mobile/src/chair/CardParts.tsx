import type { Cut, CustomerCard } from "@strop/domain";
import { useState } from "react";
import { View } from "react-native";
import { useCard, useSaveCard } from "../api/chair";
import type { Appointment } from "../api/client";
import { inZone } from "../state/time";
import { Body, Button, CutComb, Display, ErrorNote, Field, Hairline, Load, Num, Section, Sheet, SheetRow } from "../ui/kit";
import { cutLines, plural } from "./logic";
import { SmallLink } from "./parts";

/** A saved cut: the comb and the lengths under it. */
export function CutView({ cut }: { cut: Cut }) {
  return (
    <View style={{ gap: 12 }}>
      <CutComb cut={cut} />
      <View>{cutLines(cut).map(([k, v]) => (
        <View key={k}>
          <View style={{ minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}><Body tone="muted">{k}</Body><Num>{v}</Num></View>
          <Hairline />
        </View>
      ))}</View>
      {!!cut.note && <Body>{cut.note}</Body>}
    </View>
  );
}

/** Everything known about the person in the chair: last cut, skin, habits, packs. */
export function CustomerCardView({ slug, a, zone }: { slug: string; a: Appointment; zone: string }) {
  const card = useCard(slug, a.customer.id);
  const [edit, setEdit] = useState(false);
  if (!a.customer.id) return null;
  return (
    <Load q={card} rows={5}>{(c) => {
      const last = c.cuts[0];
      return (
        <>
          {!!c.skinNote && <SheetRow testID="card-skin" first left="!" leftTone="alert" title="Skin" sub={<Body size={16} weight="medium">{c.skinNote}</Body>} />}
          {last ? (
            <Section title={`Last cut, ${inZone(last.at, zone).toFormat("d LLLL")}`}>
              <Body tone="muted">{[last.title, `by ${last.staff.name}`].filter(Boolean).join(", ")}</Body>
              <CutView cut={last} />
            </Section>
          ) : <Section title="Last cut"><Body tone="muted">No cut saved yet. You can save this one when you are done.</Body></Section>}
          <Section title="About the customer" action={<SmallLink testID="card-edit" label="Edit notes" onPress={() => setEdit(true)} />}>
            <View>
              <SheetRow first left={String(c.visits)} title={c.visits === 1 ? "Visit" : "Visits"} sub={habits(c)} />
              {!!c.preferences && <SheetRow title="Likes" sub={c.preferences} />}
              {c.packs.filter((p) => p.left > 0).map((p) => <SheetRow key={p.id} left={String(p.left)} title={p.name} sub={`${p.left} of ${p.visits} left, until ${inZone(p.expiresAt, zone).toFormat("d LLL yyyy")}`} />)}
            </View>
          </Section>
          <NotesSheet open={edit} onClose={() => setEdit(false)} slug={slug} card={c} />
        </>
      );
    }}</Load>
  );
}

function habits(c: CustomerCard) {
  const out = [
    c.noShows ? `Did not show ${plural(c.noShows, "time")}` : "",
    c.lateCancels ? `Cancelled late ${plural(c.lateCancels, "time")}` : "",
    c.usualTipPercent != null ? `Usually tips ${Math.round(c.usualTipPercent)}%` : "",
  ].filter(Boolean);
  return out.join(". ") || (c.visits ? "Always came" : "First time here");
}

function NotesSheet({ open, onClose, slug, card }: { open: boolean; onClose: () => void; slug: string; card: CustomerCard }) {
  const save = useSaveCard(slug, card.id);
  const [skin, setSkin] = useState(card.skinNote);
  const [likes, setLikes] = useState(card.preferences);
  return (
    <Sheet open={open} onClose={onClose} label="Edit notes">
      <Display size={28}>Notes</Display>
      <Body tone="muted">Only the shop sees these.</Body>
      <Field testID="card-skin-field" label="Skin and allergies" value={skin} onChangeText={setSkin} maxLength={300} multiline />
      <Field testID="card-likes-field" label="Likes" value={likes} onChangeText={setLikes} maxLength={300} multiline />
      <ErrorNote error={save.error} />
      <Button testID="card-save" label="Save" busy={save.isPending} onPress={() => save.mutate({ skinNote: skin.trim(), preferences: likes.trim() }, { onSuccess: onClose })} />
    </Sheet>
  );
}
