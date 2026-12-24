import type { PlatformSalon } from "@strop/domain";
import { DateTime } from "luxon";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { usePlatformSalons, useSalonStatus } from "../src/api/account";
import { backOr, go, Logo, NeedAccount, useWide } from "../src/account/parts";
import { useTheme } from "../src/theme/ThemeProvider";
import { Body, Button, CutMark, Display, Empty, ErrorNote, Field, Initial, LinkText, Load, Num, Screen, Sheet, SheetRow, TopBar } from "../src/ui/kit";

/** Every salon on Closeout, for the platform owner. Whether a day closed, never the amounts. */
export default function Platform() {
  return (
    <NeedAccount>
      {(me) => me.user.platformOwner ? <Salons name={me.user.name} /> : (
        <Screen header={<TopBar onBack={() => backOr("/")} />}><Display>Not for this account</Display><Body tone="muted">Only the platform owner sees all salons.</Body></Screen>
      )}
    </NeedAccount>
  );
}

function lastClose(s: PlatformSalon): { text: string; late: boolean } {
  if (!s.lastClosed) return { text: "No day closed yet", late: false };
  const day = DateTime.fromISO(s.lastClosed);
  const days = Math.floor(DateTime.now().startOf("day").diff(day, "days").days);
  // One closed day a week is normal, so three days is the first sign of trouble.
  return days >= 3 ? { text: `Not closed since ${days < 7 ? day.toFormat("cccc") : day.toFormat("d LLL")}`, late: s.status === "active" } : { text: `Closed ${day.toFormat("cccc")}`, late: false };
}
const kindName = (s: PlatformSalon) => (s.kind === "solo" ? "Master barber" : "Salon");

function Salons({ name }: { name: string }) {
  const t = useTheme();
  const wide = useWide();
  const list = usePlatformSalons(true);
  const set = useSalonStatus();
  const [q, setQ] = useState("");
  const [slug, setSlug] = useState<string | null>(null);
  const picked = list.data?.find((s) => s.slug === slug) ?? null;
  const s = q.trim().toLowerCase();
  const rows = useMemo(() => (list.data ?? []).filter((x) => !s || x.name.toLowerCase().includes(s) || x.slug.includes(s)), [list.data, s]);
  const close = () => { setSlug(null); set.reset(); };
  const COL = { kind: 180, chairs: 90, last: 260 };

  const find = <View style={wide ? { width: 300 } : undefined}><Field label="Find a salon" value={q} onChangeText={setQ} placeholder="Name or code" autoCapitalize="none" autoCorrect={false} testID="platform-search" size={18} /></View>;
  const body = (
    <>
      <View style={{ flexDirection: wide ? "row" : "column", justifyContent: "space-between", alignItems: wide ? "flex-end" : "stretch", gap: 16, paddingTop: wide ? 16 : 0 }}><Display>Salons</Display>{find}</View>
      <Load q={list} rows={6}>
        {(all) => !all.length ? <Empty title="No salons yet" text="They show here when somebody opens one." /> : !rows.length ? <Body tone="muted">No salon matches "{q.trim()}".</Body> : wide ? (
          <View>
            <View style={{ flexDirection: "row", borderBottomWidth: 1.5, borderColor: t.ink, paddingBottom: 8 }}>
              {([["Salon", undefined], ["Kind", COL.kind], ["Chairs", COL.chairs], ["Last close", COL.last], ["", 90]] as const).map(([h, w], i) => <Body key={i} size={14} weight="semi" tone="muted" style={w ? { width: w } : { flex: 1 }}>{h}</Body>)}
            </View>
            {rows.map((x) => {
              const c = lastClose(x);
              return (
                <View key={x.slug} testID={`platform-${x.slug}`} style={{ flexDirection: "row", alignItems: "center", minHeight: 76, borderBottomWidth: 1, borderColor: t.line }}>
                  <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 14 }}><Initial name={x.name} /><View style={{ flexShrink: 1 }}><Body weight="semi">{x.name}</Body><Body size={14} tone={x.status === "suspended" ? "alert" : "muted"}>{x.status === "suspended" ? `${x.slug}, paused` : x.slug}</Body></View></View>
                  <Body style={{ width: COL.kind }}>{kindName(x)}</Body>
                  <Num size={18} style={{ width: COL.chairs }}>{x.chairs}</Num>
                  <Body style={{ width: COL.last }} weight={c.late ? "semi" : "regular"} tone={c.late ? "alert" : "ink"}>{c.text}</Body>
                  <View style={{ width: 90, alignItems: "flex-end" }}><LinkText label="Manage" testID={`platform-open-${x.slug}`} onPress={() => setSlug(x.slug)} /></View>
                </View>
              );
            })}
          </View>
        ) : (
          <View>
            {rows.map((x, i) => {
              const c = lastClose(x);
              return <SheetRow key={x.slug} first={i === 0} testID={`platform-open-${x.slug}`} left={<Initial name={x.name} />} title={x.name} minHeight={80} onPress={() => setSlug(x.slug)} label={`${x.name}, ${c.text}`}
                sub={<><Body size={14} tone="muted">{kindName(x)}, {x.chairs} {x.chairs === 1 ? "chair" : "chairs"}{x.status === "suspended" ? ", paused" : ""}</Body><Body size={14} weight={c.late ? "semi" : "regular"} tone={c.late ? "alert" : "muted"}>{c.text}</Body></>} />;
            })}
          </View>
        )}
      </Load>
      <Body size={15} tone="muted" style={{ maxWidth: 620 }}>Money and customer names stay inside each salon. The platform sees whether a day closed, never the amounts.</Body>
      <Sheet open={!!picked} onClose={close} label={picked?.name ?? "Salon"}>
        {picked && (
          <>
            <Display size={32}>{picked.name}</Display>
            <Body tone="muted">{picked.status === "active" ? "Pausing hides the salon from everyone. Customers can't book and the team can't open the day sheet. Nothing is deleted." : "Paused. Customers and the team can't open it. Nothing was deleted."} On Closeout since {DateTime.fromISO(picked.createdAt).toFormat("d LLLL yyyy")}.</Body>
            <ErrorNote error={set.error} />
            {picked.status === "active"
              ? <><Button kind="line" label="See its booking page" onPress={() => { close(); go(`/s/${picked.slug}`); }} /><Button kind="stop" label="Pause this salon" testID="platform-pause" busy={set.isPending} onPress={() => set.mutate({ slug: picked.slug, status: "suspended" }, { onSuccess: close })} /></>
              : <Button label="Open it again" testID="platform-resume" busy={set.isPending} onPress={() => set.mutate({ slug: picked.slug, status: "active" }, { onSuccess: close })} />}
          </>
        )}
      </Sheet>
    </>
  );
  if (!wide) return <Screen header={<TopBar onBack={() => backOr("/account")} title="Closeout platform" />} onRefresh={() => { void list.refetch(); }} refreshing={list.isRefetching}>{body}</Screen>;
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: t.ground }}>
      <View style={{ width: 208, padding: 28, gap: 28 }}>
        <Logo size={28} />
        <Body weight="semi">Closeout platform</Body>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><CutMark width={22} /><Body weight="semi">Salons</Body></View>
        <View style={{ marginTop: "auto" }}><Body weight="semi">{name || "Platform owner"}</Body><LinkText label="Account" testID="platform-account" onPress={() => go("/account")} /></View>
      </View>
      <View style={{ width: 4, borderStartWidth: 1.5, borderEndWidth: 1.5, borderColor: t.line }} />
      <View style={{ flex: 1 }}><Screen maxWidth={1240}>{body}</Screen></View>
    </View>
  );
}
