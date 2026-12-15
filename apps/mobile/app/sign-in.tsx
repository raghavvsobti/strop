import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { api, tokens } from "../src/api/client";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import { THEMES } from "../src/theme/tokens";
import { Body, Button, Display, ErrorNote, Field, Note, Screen } from "../src/ui/kit";

export default function SignIn() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const qc = useQueryClient();
  const [phone, setPhone] = useState("+1");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ devCode?: string }>("/v1/auth/otp/start", { method: "POST", body: { phone: phone.replace(/[\s()-]/g, "") } });
      setDevCode(r.devCode ?? null);
      setSent(true);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ accessToken: string; refreshToken: string }>("/v1/auth/otp/verify", {
        method: "POST",
        body: { phone: phone.replace(/[\s()-]/g, ""), code: value, name: name.trim() || undefined },
      });
      await tokens.set(r.accessToken, r.refreshToken);
      await qc.invalidateQueries();
      const target = typeof next === "string" && next.startsWith("/") ? next : "/";
      if (router.canGoBack()) router.back();
      else router.replace(target as never);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ThemeProvider theme={THEMES.ink}>
      <Screen>
        <Display size={36}>Sign in</Display>
        {!sent ? (
          <>
            <Body tone="muted">We text you a six digit code. No password.</Body>
            <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" testID="phone" />
            <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" testID="name" />
            <ErrorNote error={error} />
            <Button label="Text me a code" onPress={send} busy={busy} disabled={phone.length < 8} testID="send-code" />
          </>
        ) : (
          <>
            <Body tone="muted">Enter the code sent to {phone}.</Body>
            <Field
              label="Code"
              value={code}
              onChangeText={(v) => {
                const digits = v.replace(/\D/g, "").slice(0, 6);
                setCode(digits);
                // Six digits is a whole code: sign in at once, so the keypad never hides a button.
                if (digits.length === 6) verify(digits);
              }}
              autoFocus keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" testID="code" />
            {devCode && <Note>Development build: your code is {devCode}. Production sends it by SMS.</Note>}
            <ErrorNote error={error} />
            <Button label="Sign in" onPress={() => verify()} busy={busy} disabled={code.length !== 6} testID="verify-code" />
            <Button kind="quiet" label="Use another number" onPress={() => { setSent(false); setCode(""); }} />
          </>
        )}
      </Screen>
    </ThemeProvider>
  );
}
