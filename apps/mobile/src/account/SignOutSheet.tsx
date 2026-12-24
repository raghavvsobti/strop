import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Platform, View } from "react-native";
import { leave, openVisits } from "../api/account";
import { clock } from "../state/time";
import { Body, Button, Display, ErrorNote, LinkText, Sheet, SheetRow } from "../ui/kit";
import { go, startAt } from "./parts";
import { useSay } from "./say";
import type { Place } from "./Skin";

export function SignOutSheet({ open, onClose, place }: { open: boolean; onClose: () => void; place: Place }) {
  const L = useSay();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const { job, slug, salon } = place;
  const zone = salon?.branch.timezone;
  const visits = useQuery({
    queryKey: ["open-visits", slug], enabled: open && !!job && !!slug && !!zone, staleTime: 0, retry: false,
    queryFn: () => openVisits(slug!, zone!),
  });
  const out = async () => {
    setBusy(true);
    setError(null);
    try { await leave(() => startAt(slug ? `/signed-out?slug=${slug}` : "/signed-out")); } catch (e) { setError(e); setBusy(false); }
  };
  const settle = (id: string) => { onClose(); go(`/s/${slug}/chair/visit/${id}`); };
  const left = job ? visits.data ?? [] : [];
  const why = (s: string) => (s === "in_chair" ? L("still in the chair", "ما زال على الكرسي") : s === "checked_in" ? L("waiting", "ينتظر") : s === "completed" ? L("not paid", "لم يدفع") : L("never checked in", "لم يسجل حضوره"));
  const checking = open && visits.isFetching && !visits.data;

  if (left.length) {
    return (
      <Sheet open={open} onClose={onClose} label={L("Visits still open", "زيارات ما زالت مفتوحة")}>
        <Display size={32} testID="open-visits">{left.length === 1 ? L("One visit is still open", "زيارة واحدة ما زالت مفتوحة") : L(`${left.length} visits are still open`, `${left.length} زيارات ما زالت مفتوحة`)}</Display>
        <View>
          {left.slice(0, 5).map((a, i) => (
            <SheetRow key={a.id} first={i === 0} left={clock(a.start, zone!)} title={a.customer.name} sub={`${a.items.map((x) => x.name).join(", ")}, ${why(a.status)}`} right={<LinkText label={L("Settle", "تسوية")} testID={`settle-${i}`} onPress={() => settle(a.id)} />} />
          ))}
        </View>
        <Body tone="muted">{left.length > 5 ? L(`And ${left.length - 5} more. `, `و${left.length - 5} أخرى. `) : ""}{L("Leave it and it waits on the day sheet until the day is closed.", "إذا تركتها تبقى في كشف اليوم حتى يُغلق اليوم.")}</Body>
        <ErrorNote error={error} />
        <Button label={L("Settle it first", "سوّها أولًا")} testID="settle-first" onPress={() => settle(left[0]!.id)} />
        <Button kind="line" label={L("Sign out anyway", "تسجيل الخروج على أي حال")} testID="sign-out-confirm" busy={busy} onPress={() => { void out(); }} />
      </Sheet>
    );
  }
  return (
    <Sheet open={open} onClose={onClose} label={L("Sign out", "تسجيل الخروج")}>
      <Display size={32}>{Platform.OS === "web" ? L("Sign out of this browser?", "تسجيل الخروج من هذا المتصفح؟") : L("Sign out of this phone?", "تسجيل الخروج من هذا الهاتف؟")}</Display>
      <Body tone="muted">{job ? L("The day sheet stays as it is.", "يبقى كشف اليوم كما هو.") : L("Your visits stay booked. We still text you about them.", "تبقى زياراتك محجوزة. وسنظل نرسل لك رسائل عنها.")}</Body>
      {!!job && !!visits.error && <Body size={14} tone="muted">{L("We could not check for open visits just now.", "تعذر التحقق من الزيارات المفتوحة الآن.")}</Body>}
      <ErrorNote error={error} />
      <Button label={L("Sign out", "تسجيل الخروج")} testID="sign-out-confirm" busy={busy || checking} onPress={() => { void out(); }} />
      <Button kind="line" label={L("Stay signed in", "البقاء مسجلًا")} testID="sign-out-cancel" disabled={busy} onPress={onClose} />
    </Sheet>
  );
}
