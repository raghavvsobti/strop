import { useQueryClient } from "@tanstack/react-query";
import { type Href, Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { finishCode, startCode } from "../src/api/account";
import { ApiError } from "../src/api/client";
import { useSignedIn } from "../src/api/hooks";
import { CodeInput } from "../src/account/CodeInput";
import { rememberPerson, useDevice } from "../src/account/device";
import { safeNext } from "../src/account/path";
import { backOr, PickField, PickSheet, ServerSetting, Split, useWide } from "../src/account/parts";
import { COUNTRIES, deviceCountry, prettyPhone, splitPhone, toE164 } from "../src/account/places";
import { useSay } from "../src/account/say";
import { flow, Body, Button, Display, ErrorNote, Field, LinkText, Note, TopBar } from "../src/ui/kit";

const WAIT = 30;

export default function SignIn() {
  const params = useLocalSearchParams<{ next?: string }>();
  const next = safeNext(params.next);
  const L = useSay();
  const wide = useWide();
  const qc = useQueryClient();
  const signedIn = useSignedIn();
  const device = useDevice();
  const [iso, setIso] = useState(() => deviceCountry().iso);
  const [phone, setPhone] = useState("");
  const [picking, setPicking] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [readyAt, setReadyAt] = useState(0);
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState(false);
  /** The server takes no more tries for this code. */
  const [spent, setSpent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const working = useRef(false);
  const tries = useRef(0);

  const country = COUNTRIES.find((c) => c.iso === iso)!;
  const countries = useMemo(() => COUNTRIES.map((c) => ({ key: c.iso, label: c.name, sub: `+${c.dial}`, find: c.iso })), []);
  // Someone was signed in here and never signed out: ask for the code only.
  const known = device?.person ?? null;
  const e164 = known ? known.phone : toE164(phone, country.dial);

  const run = async (job: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try { await job(); } catch (e) { setError(e); } finally { working.current = false; setBusy(false); }
  };
  const send = (to: string) => run(async () => {
    const r = await startCode(to);
    setDevCode(r.devCode ?? null);
    setSentTo(to);
    setReadyAt(Date.now() + WAIT * 1000);
    setCode("");
    setWrong(false);
    setSpent(false);
    tries.current = 0;
  });
  const verify = (value: string) => run(async () => {
    try {
      const me = await finishCode(sentTo!, value);
      await qc.invalidateQueries();
      if (me) qc.setQueryData(["me"], me);
      if (me && !me.user.name.trim()) return router.replace((next ? `/name?next=${encodeURIComponent(next)}` : "/name") as Href);
      finish(next);
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
        setWrong(true);
        tries.current += 1;
        // The server stops a code after five tries or ten minutes, and says the same for both.
        if (e.status === 401 && /expired|new one/i.test(e.message)) {
          setSpent(true);
          throw new Error(tries.current > 5 ? L("Too many wrong tries. Ask for a new code.", "محاولات خاطئة كثيرة. اطلب رمزًا جديدًا.") : L("This code has run out. Ask for a new one.", "انتهت صلاحية هذا الرمز. اطلب رمزًا جديدًا."));
        }
        if (e.status === 401) throw new Error(L("That code does not match. Check the text and type it again.", "هذا الرمز غير صحيح. راجع الرسالة واكتبه مجددًا."));
      }
      throw e;
    }
  });

  if (signedIn && !busy && !sentTo) return <Redirect href={(next ?? "/") as Href} />;

  if (sentTo) {
    return (
      <Split header={<TopBar onBack={() => { setSentTo(null); setError(null); }} />}
        footer={spent || wrong ? (
          <>
            <Resend readyAt={readyAt} busy={busy} onPress={() => { void send(sentTo); }} />
            <Button kind="line" label={L("Change number", "تغيير الرقم")} testID="change-number" onPress={() => { setSentTo(null); setError(null); void rememberPerson(null); }} />
          </>
        ) : (
          <>
            <Button label={L("Continue", "متابعة")} onPress={() => { void verify(code); }} busy={busy} disabled={code.length !== 6} testID="verify-code" />
            <Body size={14} tone="muted">{L("You go straight in after the last digit.", "ستدخل مباشرة بعد آخر رقم.")}</Body>
          </>
        )}>
        <Display>{L("Type the 6 digits", "اكتب الأرقام الستة")}</Display>
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 6, alignItems: "center" }}>
          <Body tone="muted">{L("Sent to", "أُرسل إلى")} <Body tone="muted" style={{ writingDirection: "ltr" }}>{`\u2066${prettyPhone(sentTo)}\u2069`}</Body>.</Body>
          {!wrong && !spent && <LinkText label={L("Change number", "تغيير الرقم")} testID="change-number" onPress={() => { setSentTo(null); setError(null); if (known) void rememberPerson(null); }} />}
        </View>
        <CodeInput label={L("Code", "الرمز")} value={code} wrong={wrong} disabled={spent} onChange={(v) => {
          setCode(v);
          if (wrong) { setWrong(false); setError(null); }
          // Six digits is a whole code: sign in at once, so the keypad never hides a button.
          if (v.length === 6 && v !== code) void verify(v);
        }} />
        <ErrorNote error={error} />
        {!wrong && !spent && <Resend readyAt={readyAt} busy={busy} quiet onPress={() => { void send(sentTo); }} />}
        {devCode && !spent && <Note>{`Development build: your code is ${devCode}. Production sends it by SMS.`}</Note>}
      </Split>
    );
  }

  if (known) {
    const first = known.name.split(" ")[0];
    return (
      <Split header={<TopBar onBack={() => backOr("/")} title={device?.salons[0]?.name} />}
        footer={<>
          <Button label={L("Text me a code", "أرسل لي رمزًا")} onPress={() => { void send(known.phone); }} busy={busy} testID="send-code" />
          <Button kind="line" label={first ? L(`Not ${first}`, `لست ${first}`) : L("Another number", "رقم آخر")} testID="not-you" onPress={() => { setError(null); void rememberPerson(null); }} />
        </>}>
        <View style={{ flexGrow: 1, justifyContent: "center", gap: 20 }}>
          <Display size={44} testID="still-you">{first ? L(`Still you, ${first}?`, `هل أنت ${first}؟`) : L("Still you?", "هل هذا أنت؟")}</Display>
          <Body tone="muted">{L("You were signed out here. Sign in with a new code and carry on where you were. Your visits are safe.", "انتهت جلستك هنا. سجل الدخول برمز جديد وتابع من حيث كنت. زياراتك محفوظة.")}</Body>
          <View style={{ gap: 4 }}>
            <Body size={14} weight="semi" tone="muted">{L("Phone number", "رقم الهاتف")}</Body>
            <Body size={24} weight="medium" style={{ writingDirection: "ltr" }}>{prettyPhone(known.phone)}</Body>
          </View>
          <ErrorNote error={error} />
        </View>
      </Split>
    );
  }

  return (
    <Split header={<TopBar onBack={() => backOr("/")} />}
      footer={<>
        <Button label={L("Text me a code", "أرسل لي رمزًا")} onPress={() => { if (e164) void send(e164); }} busy={busy} disabled={!e164} testID="send-code" />
        {wide && <Body size={14} tone="muted">{L("On a shared computer? Sign out when you finish.", "على جهاز مشترك؟ سجل الخروج عند الانتهاء.")}</Body>}
      </>}>
      <Display size={wide ? 46 : 38}>{wide && next && /\/(admin|shop|chair|choose|platform)/.test(next) ? L("Open the day sheet", "افتح كشف اليوم") : L("What is your number?", "ما رقم هاتفك؟")}</Display>
      <Body tone="muted">{L("We text you a code. No password to remember.", "نرسل لك رمزًا. لا كلمة مرور لتتذكرها.")}</Body>
      <View {...flow("ltr")} style={{ flexDirection: "row", gap: 16, direction: "ltr" }}>
        <View style={{ width: 84 }}><PickField label={L("Country", "الدولة")} value={`+${country.dial}`} size={24} onPress={() => setPicking(true)} testID="country" /></View>
        <View style={{ flex: 1 }}>
          <Field label={L("Phone number", "رقم الهاتف")} value={phone} size={24} testID="phone" autoFocus keyboardType="phone-pad" inputMode="tel" autoComplete="tel" textContentType="telephoneNumber" returnKeyType="go"
            onChangeText={(v) => { setPhone(v.replace(/[^\d+\s().\-٠-٩۰-۹]/g, "").slice(0, 24)); setError(null); }}
            // A whole number with "+" moves its country code to the country field.
            onBlur={() => { const s = /^\s*(\+|00)/.test(phone) && e164 ? splitPhone(e164) : null; if (s) { setIso(s.country.iso); setPhone(s.rest); } }}
            onSubmitEditing={() => { if (e164) void send(e164); }} />
        </View>
      </View>
      <ErrorNote error={error} />
      <ServerSetting />
      <PickSheet open={picking} onClose={() => setPicking(false)} title={L("Country", "الدولة")} search={L("Name or code", "الاسم أو الرمز")} items={countries} value={iso} onPick={setIso} testID="country-pick" />
    </Split>
  );
}

/** Go on after sign-in: back to the page that asked, or to the first screen. */
function finish(next: string | null) {
  if (next) router.dismissTo(next as Href);
  else { if (router.canDismiss()) router.dismissAll(); router.replace("/"); }
}

/** "New code in 0:24", then a button. */
function Resend({ readyAt, onPress, busy, quiet }: { readyAt: number; onPress: () => void; busy: boolean; quiet?: boolean }) {
  const L = useSay();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { setNow(Date.now()); const id = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(id); }, [readyAt]);
  const left = Math.max(0, Math.ceil((readyAt - now) / 1000));
  const clock = `0:${String(left).padStart(2, "0")}`;
  if (quiet) return left ? <Body tone="muted" testID="code-wait">{L(`New code in ${clock}`, `رمز جديد خلال ${clock}`)}</Body> : <LinkText label={L("Text a new code", "أرسل رمزًا جديدًا")} testID="resend-code" onPress={() => { if (!busy) onPress(); }} />;
  return <Button label={left ? L(`New code in ${clock}`, `رمز جديد خلال ${clock}`) : L("Text a new code", "أرسل رمزًا جديدًا")} disabled={left > 0} busy={busy} onPress={onPress} testID="resend-code" />;
}
