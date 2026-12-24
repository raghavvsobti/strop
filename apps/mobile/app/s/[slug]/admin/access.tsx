import type { AccessList, Grant } from "@strop/domain";
import { useState } from "react";
import { View } from "react-native";
import { useAccess, useWrite } from "../../../../src/api/console";
import { Page, ROLE_LABEL, useConsole } from "../../../../src/console/frame";
import { Check, cleanPhone, Confirm, Form, Input, Row, Table } from "../../../../src/console/parts";
import { Body, Button, Display, ErrorNote, Initial, Load, Section, Segmented, Sheet, SheetRow } from "../../../../src/ui/kit";

type Person = AccessList["people"][number];
const REFRESH = ["access"];
const START: Record<"admin" | "desk", Grant[]> = { admin: ["reports", "team", "refunds", "prices", "closing"], desk: ["closing"] };

export default function AccessPage() {
  const { slug, width } = useConsole();
  const q = useAccess(slug);
  const save = useWrite(slug, REFRESH);
  const [invite, setInvite] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const busy = save.isPending ? save.variables?.path : null;
  const flip = (p: Person, g: Grant, on: boolean) => save.mutate({ path: `access/${p.membershipId}`, method: "PATCH", body: { grants: on ? [...p.grants, g] : p.grants.filter((x) => x !== g) } });
  return (
    <Page title="Who can do what" actions={<Button small testID="access-invite" label="Add someone" onPress={() => setInvite(true)} />}>
      <ErrorNote error={save.error} />
      <Load q={q} rows={8}>{(d) => {
        const helpers = d.people.filter((p) => p.role === "admin" || p.role === "desk");
        const person = d.people.find((p) => p.membershipId === open);
        return (
          <>
            <Body tone="muted" style={{ maxWidth: 760 }}>An admin and the front desk always see the day, the line, check-in, checkout and customers. A barber sees only his own chair and his own money. The rest you switch on for each person.</Body>
            {helpers.length === 0 ? <Body>Only you run the shop now. Add an admin or a front desk person to share the work.</Body> : width >= 900 && helpers.length <= 6 ? (
              <Table label="Who can do what" rows={d.grants} rowKey={(g) => g.key} cols={[
                { key: "what", label: "They can", flex: 2, cell: (g) => <Body weight="semi">{g.label}</Body> },
                { key: "owner", label: "Owner", cell: () => <Check bare label="Owner, always on" on disabled onChange={() => {}} /> },
                ...helpers.map((p) => ({ key: p.membershipId, label: `${p.name}, ${ROLE_LABEL[p.role].toLowerCase()}`, cell: (g: AccessList["grants"][number]) => <Check bare testID={`access-${p.name.toLowerCase().replace(/\W+/g, "-")}-${g.key}`} label={`${p.name}: ${g.label}`} on={p.grants.includes(g.key)} disabled={busy === `access/${p.membershipId}`} onChange={(v) => flip(p, g.key, v)} /> })),
              ]} />
            ) : null}
            <Section title="People">
              <Row basis={250} gap={16} max={340}>{d.people.map((p) => {
                const can = p.role === "admin" || p.role === "desk";
                return <SheetRow key={p.membershipId} first lead={56} testID={`access-person-${p.name.toLowerCase().replace(/\W+/g, "-")}`} left={<Initial name={p.name} size={40} />} title={p.you ? `${p.name}, you` : p.name} sub={ROLE_LABEL[p.role]} onPress={can ? () => setOpen(p.membershipId) : undefined} />;
              })}</Row>
              <Body size={15} tone="muted">Barbers are added on the team page. Refunds, price changes and reopened days are signed with a name and a time.</Body>
            </Section>
            {person && (
              <Sheet open onClose={() => setOpen(null)} label={person.name}>
                <Display size={28}>{person.name}</Display>
                <Body tone="muted">{person.phone}</Body>
                <Segmented label="Role" items={[{ key: "admin", label: "Admin" }, { key: "desk", label: "Front desk" }]} value={person.role as "admin" | "desk"} onChange={(role) => { if (!save.isPending) save.mutate({ path: `access/${person.membershipId}`, method: "PATCH", body: { role } }); }} />
                <View>{d.grants.map((g) => <Check key={g.key} testID={`access-sheet-${g.key}`} label={g.label} on={person.grants.includes(g.key)} disabled={save.isPending} onChange={(v) => flip(person, g.key, v)} />)}</View>
                <ErrorNote error={save.error} />
                <Confirm testID="access-remove" label="Take away access" ask={`${person.name} can no longer open this salon. Go on?`} busy={save.isPending} onYes={() => save.mutate({ path: `access/${person.membershipId}`, method: "DELETE" }, { onSuccess: () => setOpen(null) })} />
              </Sheet>
            )}
            {invite && <Invite grants={d.grants} onClose={() => setInvite(false)} />}
          </>
        );
      }}</Load>
    </Page>
  );
}

function Invite({ grants, onClose }: { grants: AccessList["grants"]; onClose: () => void }) {
  const { slug } = useConsole();
  const save = useWrite(slug, REFRESH);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+");
  const [role, setRole] = useState<"admin" | "desk">("desk");
  const [on, setOn] = useState<Grant[]>(START.desk);
  const off = !name.trim() || cleanPhone(phone).length < 8 || save.isPending;
  const go = () => save.mutate({ path: "access", method: "POST", body: { name: name.trim(), phone: cleanPhone(phone), role, grants: on } }, { onSuccess: onClose });
  return (
    <Sheet open onClose={onClose} label="Add someone">
      <Display size={28}>Add someone</Display>
      <Form onSubmit={go} disabled={off}>
        <Input testID="access-name" autoFocus label="Name" value={name} onChangeText={setName} maxLength={80} />
        <Input testID="access-phone" label="Mobile number, with country code" inputMode="tel" value={phone} onChangeText={setPhone} hint="They sign in with this number." />
        <Segmented label="Role" items={[{ key: "admin", label: "Admin" }, { key: "desk", label: "Front desk" }]} value={role} onChange={(r) => { setRole(r); setOn(START[r]); }} />
        <View>{grants.map((g) => <Check key={g.key} testID={`access-new-${g.key}`} label={g.label} on={on.includes(g.key)} onChange={(v) => setOn(v ? [...on, g.key] : on.filter((x) => x !== g.key))} />)}</View>
      </Form>
      <ErrorNote error={save.error} />
      <Button testID="access-save" label="Give access" busy={save.isPending} disabled={off && !save.isPending} onPress={go} />
    </Sheet>
  );
}
