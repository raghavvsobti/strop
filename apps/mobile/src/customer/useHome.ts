import { router } from "expo-router";
import { useState } from "react";
import { ApiError } from "../api/client";
import { type HoldInput, useConfirm, useHold, useLine, useNextFree, usePriceList, useUsual, useVisits, useWaitlist } from "../api/customer";
import { useMyAppointments, useSignedIn } from "../api/hooks";
import { type Draft, useDraft } from "../state/draft";
import { dateIn } from "../state/time";
import { finish, signIn, useNow, useShop } from "./bits";

/** Holding a time, from any screen: signs in first when needed and keeps what was chosen. */
export function useTake() {
  const { slug, zone } = useShop();
  const signedIn = useSignedIn();
  const { draft, update } = useDraft();
  const hold = useHold(slug);
  const confirm = useConfirm(slug);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const take = async (pick: Partial<Draft> & { start: string }, opts: { andConfirm?: boolean; replace?: boolean } = {}) => {
    if (busy) return;
    const d: Draft = { ...draft, group: null, ...pick, date: dateIn(pick.start, zone) };
    update(d);
    if (!signedIn) return signIn(`/s/${slug}/time?go=1`);
    setBusy(true);
    setError(null);
    const body: HoldInput = { serviceIds: d.serviceIds, staff: d.staff, start: pick.start, place: d.place, address: d.place === "home" && d.address ? d.address : undefined };
    try {
      const held = await hold.mutateAsync(body);
      const page = `/s/${slug}/confirm/${held.id}`;
      if (opts.andConfirm) {
        try {
          await confirm.mutateAsync({ id: held.id, groupId: null });
          update({ start: null });
          return finish(slug, `/s/${slug}/visit/${held.id}?fresh=1`);
        } catch {
          // The time is held. The confirm page shows it and says what is wrong.
          return router.push(page);
        }
      }
      if (opts.replace) router.replace(page);
      else router.push(page);
    } catch (e) {
      const gone = e instanceof ApiError && ["slot_unavailable", "slot_taken"].includes(e.code);
      if (gone) {
        update({ start: null });
        const to = `/s/${slug}/time?taken=${encodeURIComponent(pick.start)}`;
        if (opts.replace) router.replace(to);
        else router.push(to);
      } else setError(e);
    } finally {
      setBusy(false);
    }
  };
  return { take, busy, error };
}

export type Home = ReturnType<typeof useHome>;
/** Everything the five home layouts show, so each one is only layout. */
export function useHome() {
  const shop = useShop();
  const { slug, zone, openWeekdays } = shop;
  const signedIn = useSignedIn();
  const now = useNow();
  const usualQ = useUsual(slug);
  const visits = useVisits(slug);
  const full = useMyAppointments(slug).data;
  const waitlist = useWaitlist(slug);
  const line = useLine(slug).data;
  const prices = usePriceList(slug);
  const { update, reset } = useDraft();
  const taking = useTake();

  const usual = usualQ.data ?? null;
  const upcoming = visits.visits?.filter((v) => ["booked", "requested", "checked_in", "in_chair"].includes(v.status) && Date.parse(v.end) > now).sort((a, b) => a.start.localeCompare(b.start))[0] ?? null;
  const offer = waitlist.data?.find((x) => x.offer && Date.parse(x.offer.expiresAt) > now) ?? null;
  const mains = prices.services.data?.filter((s) => s.kind === "main") ?? [];
  const wanted = usual?.serviceIds ?? (mains[0] ? [mains[0].id] : []);
  const wantedName = usual?.label ?? mains[0]?.name ?? "";
  const next = useNextFree(slug, zone, openWeekdays, { serviceIds: mains[0] ? [mains[0].id] : [], staff: "any", place: "salon" });
  /** The address of the last home visit, for "I can be at yours at 7:00". */
  const lastHome = full?.find((a) => a.place === "home" && a.address?.lat !== undefined && a.address.lng !== undefined)?.address ?? null;

  const start = (path: string, p: Partial<Draft> = {}) => {
    reset();
    update(p);
    router.push(`/s/${slug}/${path}`);
  };
  return {
    ...shop, signedIn, now, usual, usualPending: signedIn && usualQ.isPending, upcoming, offer, line, prices, mains, wanted, wantedName, next, lastHome, savedAt: visits.savedAt, start,
    take: taking.take, busy: taking.busy, error: taking.error,
    bookUsual: (at: string) => usual && taking.take({ serviceIds: usual.serviceIds, staff: usual.staffId, start: at, place: "salon" }, { andConfirm: true }),
  };
}
