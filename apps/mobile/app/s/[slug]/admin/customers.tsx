import type { CustomerRow } from "@strop/domain";
import { DateTime } from "luxon";
import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { type ImportResult, useCustomerCard, useCustomers, useWrite } from "../../../../src/api/console";
import { peopleFrom } from "../../../../src/console/csv";
import { Page, useConsole } from "../../../../src/console/frame";
import { Form, Input, plural, Table } from "../../../../src/console/parts";
import { inZone } from "../../../../src/state/time";
import { Body, Button, CutComb, Display, Empty, ErrorNote, Icon, LinkText, Load, MoneyLine, Note, Num, Section, Sheet, SheetRow } from "../../../../src/ui/kit";

const MAX = 2000;

export default function CustomersPage() {
  const { slug, zone, manager } = useConsole();
  const [text, setText] = useState("");
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<CustomerRow | null>(null);
  const [bring, setBring] = useState(false);
  useEffect(() => { const id = setTimeout(() => setFind(text.trim()), 250); return () => clearTimeout(id); }, [text]);
  const q = useCustomers(slug, find);
  return (
    <Page title="Customers" actions={manager ? <Button small kind="line" testID="customers-import" label="Bring in a list" onPress={() => setBring(true)} /> : undefined}>
      <View style={{ maxWidth: 520 }}><Input testID="customers-search" label="Search by name or number" value={text} onChangeText={setText} onSubmitEditing={() => { const only = q.data?.length === 1 ? q.data[0] : undefined; if (only && find === text.trim()) setOpen(only); }} autoCorrect={false} right={<Icon name="search" />} /></View>
      <Load q={q} rows={6}>{(rows) => rows.length === 0
        ? <Empty title={find ? "Nobody by that name" : "No customers yet"} text={find ? "Try part of the name, or the last digits of the number." : "Everyone who books or walks in is kept here. You can also bring in a list."} />
        : <>
            <Table label="Customers" rows={rows} rowKey={(c) => c.id} cols={[
              { key: "name", label: "Name", flex: 2, cell: (c) => <LinkText tone="ink" testID={`customer-${c.id}`} label={c.name} onPress={() => setOpen(c)} /> },
              { key: "phone", label: "Number", flex: 1.6, cell: (c) => c.phone ?? <Body tone="muted">No number</Body> },
              { key: "visits", label: "Visits", end: true, cell: (c) => String(c.visits) },
              { key: "last", label: "Last visit", end: true, flex: 1.3, cell: (c) => (c.lastVisit ? inZone(c.lastVisit, zone).toFormat("d LLL yyyy") : <Body tone="muted">Not yet</Body>) },
            ]} />
            {rows.length >= 100 && <Body tone="muted">The first 100. Search to find the others.</Body>}
          </>}</Load>
      {open && <Card id={open.id} name={open.name} onClose={() => setOpen(null)} />}
      {bring && <Import onClose={() => setBring(false)} />}
    </Page>
  );
}

function Card({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const { slug, zone } = useConsole();
  const q = useCustomerCard(slug, id);
  const save = useWrite(slug, ["card"]);
  const [f, setF] = useState<{ skinNote?: string; preferences?: string }>({});
  const moved = !!q.data && ((f.skinNote ?? q.data.skinNote) !== q.data.skinNote || (f.preferences ?? q.data.preferences) !== q.data.preferences);
  const go = () => save.mutate({ path: `customers/${id}/card`, method: "PUT", body: f }, { onSuccess: () => setF({}) });
  return (
    <Sheet open onClose={onClose} label={name}>
      <Display size={30}>{name}</Display>
      <Load q={q}>{(c) => (
        <View style={{ gap: 20 }}>
          <View>
            <MoneyLine label="Number" value={c.phone ?? "None"} />
            <MoneyLine label="Visits" value={String(c.visits)} />
            <MoneyLine label="Last visit" value={c.lastVisit ? inZone(c.lastVisit, zone).toFormat("d LLL yyyy") : "Not yet"} />
            <MoneyLine label="No-shows" value={String(c.noShows)} tone={c.noShows ? "alert" : undefined} />
            <MoneyLine label="Late cancels" value={String(c.lateCancels)} />
            {c.usualTipPercent !== null && <MoneyLine label="Usual tip" value={`${c.usualTipPercent}%`} />}
          </View>
          <Form onSubmit={go} disabled={!moved || save.isPending}>
            <Input testID="card-skin" label="Skin and health" value={f.skinNote ?? c.skinNote} onChangeText={(skinNote) => setF({ ...f, skinNote })} maxLength={300} size={17} />
            <Input testID="card-likes" label="What he likes" value={f.preferences ?? c.preferences} onChangeText={(preferences) => setF({ ...f, preferences })} maxLength={300} size={17} />
          </Form>
          <ErrorNote error={save.error} />
          <Button testID="card-save" label="Save the notes" busy={save.isPending} disabled={!moved} onPress={go} />
          {c.packs.length > 0 && <Section title="Packs"><View>{c.packs.map((p, i) => <SheetRow key={p.id} first={i === 0} left={`${p.left}/${p.visits}`} title={p.name} sub={`Until ${DateTime.fromISO(p.expiresAt, { zone }).toFormat("d LLL yyyy")}`} />)}</View></Section>}
          {c.cuts[0] && <Section title={c.cuts[0].title || "Last cut"}><CutComb cut={c.cuts[0]} height={120} /><Body tone="muted">With {c.cuts[0].staff.name}, {inZone(c.cuts[0].at, zone).toFormat("d LLLL")}. {c.cuts[0].note}</Body></Section>}
        </View>
      )}</Load>
    </Sheet>
  );
}

function pickFile(onText: (t: string, name: string) => void) {
  const el = document.createElement("input");
  el.type = "file";
  el.accept = ".csv,.txt,.tsv,text/csv,text/plain";
  el.onchange = () => { const f = el.files?.[0]; if (f) void f.text().then((t) => onText(t, f.name)); };
  el.click();
}

function Import({ onClose }: { onClose: () => void }) {
  const { slug } = useConsole();
  const save = useWrite<ImportResult>(slug, ["customers", "setup"]);
  const [text, setText] = useState("");
  const [file, setFile] = useState<string | null>(null);
  const rows = peopleFrom(text);
  const named = rows.filter((r) => r.name || r.phone);
  const many = named.length > MAX;
  const done = save.data;
  if (done) return (
    <Sheet open onClose={onClose} label="List is in">
      <Display size={30} testID="import-done">{plural(done.added, "customer")} added</Display>
      <Body tone="muted">{done.doubles ? `${done.doubles} ${done.doubles === 1 ? "was" : "were"} here already. ` : ""}{done.invalid.length ? `${plural(done.invalid.length, "row")} could not be used:` : "Every row was used."}</Body>
      {done.invalid.length > 0 && <View>{done.invalid.slice(0, 20).map((x, i) => <SheetRow key={i} first={i === 0} minHeight={48} left={String(x.row)} title={named[x.row - 1]?.name || "No name"} sub={x.reason} />)}</View>}
      <Button label="Done" onPress={onClose} />
    </Sheet>
  );
  return (
    <Sheet open onClose={onClose} label="Bring in a list">
      <Display size={28}>Bring in a list</Display>
      <Body tone="muted">A CSV file with a name and a phone number in each row. Numbers need the country code, like +15550100123. Nobody gets a text from this.</Body>
      {Platform.OS === "web" && <Button kind="line" testID="import-file" label={file ? `${file}. Pick another` : "Pick a file"} onPress={() => pickFile((t, n) => { setText(t); setFile(n); save.reset(); })} />}
      {!file && <Input testID="import-text" label={Platform.OS === "web" ? "Or paste it here" : "Paste it here"} multiline numberOfLines={5} size={16} value={text} onChangeText={(v) => { setText(v); save.reset(); }} placeholder={"Name, Phone\nSam Reyes, +15550100021"} />}
      {named.length > 0 && <Section title={`${plural(named.length, "row")} read`}><View>{named.slice(0, 5).map((r, i) => <SheetRow key={i} first={i === 0} minHeight={48} lead={36} left={<Num tone="muted">{i + 1}</Num>} title={r.name || "No name"} sub={r.phone || "No number"} />)}</View>{named.length > 5 && <Body tone="muted">And {named.length - 5} more.</Body>}</Section>}
      {!!text.trim() && !named.length && <Note tone="alert">No names or numbers found in that.</Note>}
      {many && <Note tone="alert">That is over {MAX} rows. Split the file and bring in one part at a time.</Note>}
      <ErrorNote error={save.error} />
      <Button testID="import-go" label={named.length ? `Bring in ${named.length}` : "Bring in"} busy={save.isPending} disabled={!named.length || many} onPress={() => save.mutate({ path: "customers/import", method: "POST", body: { rows: named } })} />
    </Sheet>
  );
}
