import { Redirect, router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { SERVER_SETTING, server, tokens } from "../src/api/client";
import { useMe, useSignedIn } from "../src/api/hooks";
import { ThemeProvider } from "../src/theme/ThemeProvider";
import { SPACE, THEMES } from "../src/theme/tokens";
import { Body, Button, Choice, Display, ErrorNote, Field, Hairline, Note, Screen, Section } from "../src/ui/kit";
import { LineField } from "../src/ui/LineField";

/** Dedicated white label builds set EXPO_PUBLIC_TENANT and open straight into that salon. */
const FIXED_TENANT = process.env.EXPO_PUBLIC_TENANT;

const ROLE_HOME = { owner: "admin", admin: "admin", barber: "staff" } as const;

export default function Entry() {
  if (FIXED_TENANT) return <Redirect href={`/s/${FIXED_TENANT}`} />;
  return (
    <ThemeProvider theme={THEMES.ink}>
      <Start />
    </ThemeProvider>
  );
}

function Start() {
  const [code, setCode] = useState("");
  const signedIn = useSignedIn();
  const me = useMe();
  const go = () => {
    const slug = code.trim().toLowerCase();
    if (slug) router.push(`/s/${slug}`);
  };
  return (
    <Screen>
      <LineField height={160} parting={{ x: 0.7, y: 0.55 }} drift />
      <Display size={48}>Strop</Display>
      <Body tone="muted">Book your barber, or run your chair.</Body>
      <Field label="Salon code" value={code} onChangeText={setCode} placeholder="halden" autoCapitalize="none" autoCorrect={false} onSubmitEditing={go} testID="salon-code" />
      <Button label="Open salon" onPress={go} disabled={!code.trim()} testID="open-salon" />
      <Note>Your salon's code is on its booking link, for example strop.app/halden.</Note>
      <Hairline />
      {signedIn ? (
        <Section title="Your accounts" action={<Body tone="accent" onPress={() => tokens.set(null, null)} accessibilityRole="button">Sign out</Body>}>
          {me.data?.memberships.length === 0 && <Note>You have no staff accounts. Open a salon to book.</Note>}
          {me.data?.memberships.map((m) => (
            <Choice key={m.slug} selected={false} label={`${m.name}, ${m.role}`} onPress={() => router.push(`/s/${m.slug}/${ROLE_HOME[m.role]}`)} testID={`account-${m.slug}`}>
              <View style={{ flex: 1 }}>
                <Body weight="semi">{m.name}</Body>
                <Body size={13} tone="muted">
                  {m.kind === "solo" ? "Master barber" : m.role === "barber" ? "Barber" : m.role === "owner" ? "Owner" : "Admin"}
                </Body>
              </View>
              <Body tone="accent">Open</Body>
            </Choice>
          ))}
        </Section>
      ) : (
        <View style={{ gap: SPACE(1) }}>
          <Body weight="medium">Work at a salon?</Body>
          <Button kind="secondary" label="Staff sign in" onPress={() => router.push("/sign-in?next=/")} testID="staff-sign-in" />
        </View>
      )}
      {SERVER_SETTING && <ServerSetting />}
    </Screen>
  );
}

/** Test builds only: which backend this app talks to. */
function ServerSetting() {
  const current = useSyncExternalStore(server.subscribe, server.get, server.get);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(current);
  const [error, setError] = useState<unknown>(null);
  return (
    <View style={{ gap: SPACE(1) }}>
      <Hairline />
      <Body size={13} tone="muted">Test build · server {current}</Body>
      {open ? (
        <>
          <Field label="Server address" value={value} onChangeText={setValue} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://strop-api.onrender.com" testID="server-url" />
          <ErrorNote error={error} />
          <Button
            kind="secondary"
            label="Use this server"
            testID="server-save"
            onPress={async () => {
              try {
                await server.set(value);
                qc.clear();
                setOpen(false);
                setError(null);
              } catch (e) {
                setError(e);
              }
            }}
          />
        </>
      ) : (
        <Body tone="accent" accessibilityRole="button" onPress={() => setOpen(true)} testID="server-change">Change server</Body>
      )}
    </View>
  );
}
