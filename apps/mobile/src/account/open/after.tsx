import type { Role } from "@strop/domain";
import { useMemo, useState } from "react";
import { Platform, Share, View } from "react-native";
import { type ImportResult, useImport } from "../../api/account";
import type { Salon } from "../../api/client";
import { homeFor } from "../../nav";
import { useTheme } from "../../theme/ThemeProvider";
import { Body, Button, Display, ErrorNote, Field, Icon, LinkText, Num, Panel, RowArrow, Screen, Section, Sheet, SheetRow, Tally, TopBar } from "../../ui/kit";
import { type BadRow, type GoodRow, type ImportReview, reviewImport, reviewRow } from "../csv";
import { bookingLink } from "../device";
import { backOr, go, PickField, PickSheet, PlainRow, QrCode, startAt, swap, useWide } from "../parts";
import { COUNTRIES, deviceCountry, prettyPhone } from "../places";

/** Read a text file in the browser. Phones paste instead: there is no file picker in the app yet. */
function pickCsv(): Promise<{ name: string; text: string } | null> {
  return new Promise((done, fail) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".csv,.tsv,.txt,text/csv,text/plain";
    input.style.display = "none";
    input.setAttribute("data-testid", "import-file-input");
    document.body.appendChild(input);
    const end = () => input.remove();
    input.oncancel = () => { end(); done(null); };
    input.onchange = () => {
      const f = input.files?.[0];
      end();
      if (!f) return done(null);
      if (f.size > 5_000_000) return fail(new Error("This file is over 5 MB. Split it in two."));
      if (/\.(xlsx?|numbers|ods)$/i.test(f.name)) return fail(new Error("This is a spreadsheet file. Save it as CSV first, then pick that."));
      f.text().then((text) => done({ name: f.name, text }), () => fail(new Error("The file could not be read. Try again.")));
    };
    input.click();
  });
}

export function Import({ salon, isNew }: { salon: Salon; isNew: boolean }) {
  const [iso, setIso] = useState(() => COUNTRIES.find((c) => c.zones.includes(salon.branch.timezone))?.iso ?? deviceCountry().iso);
  const country = COUNTRIES.find((c) => c.iso === iso)!;
  const [source, setSource] = useState<{ name: string; text: string } | null>(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [fileError, setFileError] = useState<unknown>(null);
  const [fixed, setFixed] = useState<Record<number, GoodRow | null>>({});
  const [fix, setFix] = useState<BadRow | null>(null);
  const [all, setAll] = useState(false);
  const [picking, setPicking] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const send = useImport(salon.slug);

  const review: ImportReview | null = useMemo(() => (source ? reviewImport(source.text, country.dial) : null), [source, country.dial]);
  const ready = useMemo(() => {
    if (!review) return [];
    const seen = new Set(review.good.map((g) => g.phone));
    const extra = Object.values(fixed).filter((g): g is GoodRow => !!g && !seen.has(g.phone) && !!seen.add(g.phone));
    return [...review.good, ...extra];
  }, [review, fixed]);
  const bad = review?.bad.filter((b) => !(b.line in fixed)) ?? [];
  const load = (s: { name: string; text: string }) => { setSource(s); setFixed({}); setAll(false); setResult(null); send.reset(); };
  const done = () => (isNew ? swap(`/open?step=ready&slug=${salon.slug}`) : backOr("/account"));
  const pick = async () => {
    setFileError(null);
    try { const f = await pickCsv(); if (f) load(f); } catch (e) { setFileError(e); }
  };
  const submit = () => send.mutate(ready.map(({ name, phone }) => ({ name, phone })), { onSuccess: setResult });
  const items = useMemo(() => COUNTRIES.map((c) => ({ key: c.iso, label: c.name, sub: `+${c.dial}`, find: c.iso })), []);
  const people = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "customer" : "customers"}`;
  const bar = <TopBar onBack={isNew && !source ? undefined : () => (source && !result ? setSource(null) : done())} title={salon.name} />;

  if (result) {
    return (
      <Screen header={bar} footer={<Button label="Continue" testID="import-done" onPress={done} />}>
        <Tally count={Math.min(result.added, 50)} height={64} />
        <Display testID="import-result">{result.added ? `${people(result.added)} added` : "Nobody new to add"}</Display>
        <Body tone="muted">{result.doubles ? `${people(result.doubles)} ${result.doubles === 1 ? "was" : "were"} on your list already. ` : ""}They hear nothing until you say so.</Body>
        {!!result.invalid.length && (
          <Section title={`${result.invalid.length} left out`}>
            <View>{result.invalid.slice(0, 50).map((x, i) => <SheetRow key={i} first={i === 0} left={String(ready[x.row]?.line ?? x.row + 1)} title={ready[x.row]?.name ?? "Unknown"} sub={x.reason} />)}</View>
          </Section>
        )}
      </Screen>
    );
  }

  if (source && review) {
    const nothing = !ready.length;
    return (
      <Screen header={bar} footer={<>
        <ErrorNote error={send.error} />
        <Button label={nothing ? "Nobody to add" : `Add ${people(ready.length)}`} testID="import-add" disabled={nothing} busy={send.isPending} onPress={submit} />
        <Button kind="line" label="Use another list" testID="import-again" disabled={send.isPending} onPress={() => setSource(null)} />
      </>}>
        <Display>Check the list</Display>
        <Panel>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
            <View style={{ flex: 1 }}>
              <Body weight="semi" numberOfLines={2}>{source.name}</Body>
              <Body size={15} tone="muted">{[bad.length ? `${bad.length} to check` : "", review.doubles ? `${review.doubles} ${review.doubles === 1 ? "double" : "doubles"} joined` : ""].filter(Boolean).join(", ") || "Every row is good"}</Body>
              {review.columns && <Body size={14} tone="muted">{`Name from "${review.columns.name || "nothing"}", phone from "${review.columns.phone}"`}</Body>}
            </View>
            <Num size={54} testID="import-count">{ready.length.toLocaleString("en-US")}</Num>
          </View>
        </Panel>
        <PickField label="Numbers without a country code are from" value={`${country.name}, +${country.dial}`} testID="import-country" onPress={() => setPicking(true)} />
        {!!bad.length && (
          <Section title="Rows to check">
            <Body size={15} tone="muted">Tap a row to fix it. Rows you leave are not added.</Body>
            <View>
              {bad.slice(0, all ? 300 : 6).map((b, i) => <SheetRow key={b.line} first={i === 0} testID={`import-bad-${b.line}`} left={String(b.line)} title={b.name || "No name"} sub={`${b.reason}${b.phone ? `: ${b.phone}` : ""}`} right={<RowArrow />} label={`Row ${b.line}, ${b.name || "no name"}, ${b.reason}. Fix`} onPress={() => setFix(b)} />)}
            </View>
            {bad.length > 6 && !all && <LinkText label={`Show all ${bad.length}`} onPress={() => setAll(true)} />}
          </Section>
        )}
        {!nothing && (
          <Section title="How they will look">
            <View>{ready.slice(0, 3).map((g, i) => <PlainRow key={g.line} first={i === 0} title={g.name} sub={prettyPhone(g.phone)} />)}</View>
          </Section>
        )}
        <PickSheet open={picking} onClose={() => setPicking(false)} title="Country" search="Name or code" items={items} value={iso} onPick={(v) => { setIso(v); setFixed({}); }} testID="import-country-pick" />
        <Sheet open={!!fix} onClose={() => setFix(null)} label="Fix a row">{fix && <Fix key={fix.line} row={fix} dial={country.dial} onSkip={() => { setFixed({ ...fixed, [fix.line]: null }); setFix(null); }} onSave={(g) => { setFixed({ ...fixed, [fix.line]: g }); setFix(null); }} />}</Sheet>
      </Screen>
    );
  }

  return (
    <Screen header={bar} footer={isNew ? <Button kind="line" label="Start with an empty book" testID="import-skip" onPress={done} /> : undefined}>
      <Display size={34}>Bring your customers</Display>
      <Body tone="muted">Moving from another app or a paper book? Nobody has to sign up again.</Body>
      <View>
        {Platform.OS === "web" && <SheetRow first left="1" title="A file from your old app" sub="CSV, up to 5 MB" right={<RowArrow />} testID="import-file" label="A file from your old app" onPress={() => { void pick(); }} />}
        <SheetRow first={Platform.OS !== "web"} left={Platform.OS === "web" ? "2" : "1"} title="Paste a list" sub="Names and numbers, one person on a line" right={pasting ? <Icon name="check" /> : <RowArrow />} testID="import-paste" label="Paste a list" onPress={() => setPasting(true)} />
      </View>
      <ErrorNote error={fileError} />
      {Platform.OS !== "web" && <Body size={15} tone="muted">Have a file? Open Closeout in a browser and pick it there, or copy its text and paste it here.</Body>}
      {pasting && (
        <View style={{ gap: 16 }}>
          <Field label="Your list" value={text} onChangeText={setText} multiline numberOfLines={6} size={16} autoFocus autoCorrect={false} autoCapitalize="none" placeholder={"Sam Reyes, 555 010 0021\nLena Park, 555 010 0022"} testID="import-text" style={{ minHeight: 140, textAlignVertical: "top" }} />
          <Button label="Check the list" testID="import-check" disabled={!text.trim()} onPress={() => load({ name: "Your list", text })} />
        </View>
      )}
      <Body size={15} tone="muted">They hear nothing until you say so.</Body>
    </Screen>
  );
}

function Fix({ row, dial, onSave, onSkip }: { row: BadRow; dial: string; onSave: (g: GoodRow) => void; onSkip: () => void }) {
  const [name, setName] = useState(row.name);
  const [phone, setPhone] = useState(row.phone);
  const [tried, setTried] = useState(false);
  const r = reviewRow(row.line, name, phone, dial);
  const reason = "reason" in r ? r.reason : null;
  return (
    <>
      <Display size={30}>{`Row ${row.line}`}</Display>
      <Field label="Name" value={name} onChangeText={setName} maxLength={80} testID="fix-name" error={tried && reason?.includes("name") ? reason : null} />
      <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" inputMode="tel" testID="fix-phone" error={tried && reason && !reason.includes("name") ? reason : null} />
      <Button label="Save row" testID="fix-save" onPress={() => { if ("reason" in r) setTried(true); else onSave(r); }} />
      <Button kind="line" label="Leave this person out" testID="fix-skip" onPress={onSkip} />
    </>
  );
}

export function Ready({ salon, role }: { salon: Salon; role: Role }) {
  const wide = useWide();
  const t = useTheme();
  const [note, setNote] = useState<string | null>(null);
  const link = bookingLink(salon.slug);
  const words = link ? `Book at ${salon.name}: ${link}` : `Book at ${salon.name} in the Closeout app. Salon code: ${salon.slug}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(link ?? salon.slug); setNote(link ? "Link copied." : "Code copied."); } catch { setNote("Copying did not work. Select the link and copy it by hand."); }
  };
  const share = async () => {
    setNote(null);
    if (Platform.OS === "web" && typeof navigator.share !== "function") return copy();
    try { await Share.share({ message: words }); } catch { /* closed without sharing */ }
  };
  const team = wide ? `/s/${salon.slug}/admin/team` : `/s/${salon.slug}/shop/team`;
  return (
    <Screen header={<TopBar title={salon.name} />} footer={<>
      <Button label={Platform.OS === "web" && typeof navigator !== "undefined" && typeof navigator.share !== "function" ? "Copy the booking link" : "Share the code"} testID="ready-share" onPress={() => { void share(); }} />
      {salon.kind === "salon" && <Button kind="line" label="Add a barber" testID="ready-team" onPress={() => startAt(team)} />}
      <View style={{ flexDirection: "row", justifyContent: "center" }}><LinkText label="Go to today" testID="ready-today" onPress={() => startAt(homeFor(salon.slug, role, wide))} /></View>
    </>}>
      <Tally count={1} height={88} />
      <Display size={46} testID="ready">{`${salon.name} is open`}</Display>
      <Body size={17} tone="muted">One stroke on the sheet. Share the code and take your first booking.</Body>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 24, alignItems: "flex-end", justifyContent: "space-between" }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 4 }}>
          <Body size={14} weight="semi" tone="muted">Salon code</Body>
          <Num size={salon.slug.length > 12 ? 30 : 52} numberOfLines={2} selectable testID="ready-code">{salon.slug}</Num>
          {link && <Body size={15} selectable testID="ready-link" style={{ color: t.ink }}>{link.replace(/^https?:\/\//, "")}</Body>}
        </View>
        {link && <QrCode text={link} size={148} label={`QR code that opens ${link}`} />}
      </View>
      {link && <Body size={15} tone="muted">Print the square and put it on the door. A phone camera opens your booking page.</Body>}
      {note && <Body size={15} weight="medium" accessibilityRole="alert" testID="ready-note">{note}</Body>}
    </Screen>
  );
}
