import type { TimeOff } from "@strop/domain";
import { useState } from "react";
import { View } from "react-native";
import { useSend } from "../api/chair";
import type { Appointment } from "../api/client";
import { useServices, useStaff } from "../api/hooks";
import { clock } from "../state/time";
import { Body, Button, Chip, Display, ErrorNote, Field, Load, Radio, Sheet, SheetRow } from "../ui/kit";
import { plural } from "./logic";

/** Somebody walked in and sits down now. */
export function WalkInSheet({ open, onClose, slug, staffId }: { open: boolean; onClose: () => void; slug: string; staffId: string }) {
  const all = useServices(slug);
  const me = useStaff(slug).data?.find((s) => s.id === staffId);
  const send = useSend<Appointment>(slug, ["screen"]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const close = () => { send.reset(); setName(""); setPhone(""); setPicked([]); onClose(); };
  return (
    <Sheet open={open} onClose={close} label="Add a walk-in">
      <Display size={28}>Add a walk-in</Display>
      <Body tone="muted">Goes in your chair now.</Body>
      <Field testID="walkin-name" label="Name" value={name} onChangeText={setName} autoCapitalize="words" maxLength={80} />
      <Field testID="walkin-phone" label="Phone, if they want to give it" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} />
      <Load q={all}>{(list) => (
        <View>{list.filter((s) => !me || me.serviceIds.includes(s.id)).map((s, i) => {
          const on = picked.includes(s.id);
          return <SheetRow key={s.id} testID={`walkin-service-${i}`} role="checkbox" first={i === 0} selected={on} left={String(s.durationMin)} title={s.name} sub={`${s.durationMin} minutes`} right={<Radio square on={on} />}
            onPress={() => setPicked((p) => (on ? p.filter((x) => x !== s.id) : [...p, s.id]))} />;
        })}</View>
      )}</Load>
      <ErrorNote error={send.error} />
      <Button testID="walkin-add" label="Add to my chair" busy={send.isPending} disabled={!name.trim() || picked.length === 0}
        onPress={() => send.mutate({ path: "walk-ins", body: { staffId, serviceIds: picked, name: name.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}) } }, { onSuccess: close })} />
    </Sheet>
  );
}

/** A break from now. In a salon the owner may have to say yes. */
export function BlockSheet({ open, onClose, slug, zone, nextStart }: { open: boolean; onClose: () => void; slug: string; zone: string; nextStart: string | null }) {
  const send = useSend<TimeOff>(slug, ["my-chair", "time-off"]);
  const [min, setMin] = useState(30);
  const until = new Date(Date.now() + min * 60_000).toISOString();
  const close = () => { send.reset(); onClose(); };
  const done = send.data;
  return (
    <Sheet open={open} onClose={close} label="Block time">
      <Display size={28}>{done ? (done.status === "approved" ? "Time blocked" : "Sent to the owner") : "Block time from now"}</Display>
      {done ? (
        <>
          <Body tone="muted">{done.status === "approved" ? `Nobody can book you until ${clock(done.to, zone)}.` : "Your time stays open for booking until the owner says yes."}</Body>
          <Button testID="block-done" label="Done" onPress={close} />
        </>
      ) : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{[15, 30, 45, 60, 90, 120].map((m) => <Chip key={m} testID={`block-${m}`} label={String(m)} on={min === m} onPress={() => setMin(m)} />)}</View>
          <Body tone="muted">{plural(min, "minute")}, until {clock(until, zone)}.</Body>
          {nextStart && Date.parse(nextStart) < Date.parse(until) && <Body tone="alert" weight="medium">You have a booking at {clock(nextStart, zone)}. It stays booked.</Body>}
          <ErrorNote error={send.error} />
          <Button testID="block-save" label={`Block until ${clock(until, zone)}`} busy={send.isPending}
            onPress={() => { const now = Date.now(); send.mutate({ path: "time-off", body: { from: new Date(now).toISOString(), to: new Date(now + min * 60_000).toISOString(), kind: "break" } }); }} />
        </>
      )}
    </Sheet>
  );
}
