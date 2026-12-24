import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, type Appointment } from "../api/client";
import { closedSpans, openSpans, useRefreshBookings, useVisit, useWaitlist } from "../api/customer";
import { salonPath, useAvailability, useServices, useSignedIn, useStaff } from "../api/hooks";
import { useDraft } from "../state/draft";
import { dateIn, hourFrom, hourOf, inZone, nextDays, noonOf } from "../state/time";
import { type DayCell, finish, signIn, useShop } from "./bits";
import { useTake } from "./useHome";

const none: string[] = [];
export type Times = ReturnType<typeof useTimes>;

/** One day's open times for the visit being booked or moved. Each layout draws it its own way. */
export function useTimes() {
  const shop = useShop();
  const { slug, zone, openWeekdays, f, w, salon } = shop;
  const params = useLocalSearchParams<{ move?: string; go?: string; taken?: string; date?: string }>();
  const { move } = params;
  const qc = useQueryClient();
  const signedIn = useSignedIn();
  const { draft, update } = useDraft();
  const moving = useVisit(slug, move ?? "");
  const m = move ? moving.data : undefined;
  const services = useServices(slug).data;
  const staff = useStaff(slug).data;
  const refresh = useRefreshBookings(slug);
  const taking = useTake();

  const what = useMemo(() => (move
    ? { serviceIds: m?.items.map((i) => i.serviceId) ?? none, staff: m?.staff.id ?? "any", place: m?.place ?? ("salon" as const), lat: m?.address?.lat, lng: m?.address?.lng }
    : { serviceIds: draft.serviceIds, staff: draft.staff, place: draft.place, lat: draft.address?.lat, lng: draft.address?.lng }),
  [move, m, draft.serviceIds, draft.staff, draft.place, draft.address?.lat, draft.address?.lng]);

  const days: DayCell[] = useMemo(() => nextDays(zone, 28).map((d) => ({ date: d.date, weekday: d.weekday, day: d.day, off: what.place === "salon" && !openWeekdays.includes(d.weekday) })), [zone, what.place, openWeekdays]);
  const [picked, setPicked] = useState<string | null>(params.date ?? null);
  const wanted = picked ?? (params.taken ? dateIn(params.taken, zone) : null) ?? (move ? (m ? dateIn(m.start, zone) : null) : draft.date);
  const date = days.find((d) => d.date === wanted && !d.off)?.date ?? days.find((d) => !d.off)?.date ?? days[0]!.date;
  const [sel, setSel] = useState<{ iso: string; staffId: string | null } | null>(() => (!move && draft.start && !params.taken ? { iso: draft.start, staffId: null } : null));
  const [takenAt, setTakenAt] = useState<string | null>(params.taken ?? null);
  const [moveBusy, setMoveBusy] = useState(false);
  const [moveError, setMoveError] = useState<unknown>(null);

  const avail = useAvailability(slug, { date, ...what });
  const options = avail.data?.options ?? [];
  const chips = useMemo(() => {
    const open = new Map<string, { staffId: string; name: string; total: number; min: number }[]>();
    const gone = new Set<string>();
    for (const o of avail.data?.options ?? []) {
      for (const s of o.slots) open.set(s, [...(open.get(s) ?? []), { staffId: o.staffId, name: o.staffName, total: o.quote.totalMinor, min: o.quote.durationMin }]);
      for (const s of o.taken) gone.add(s);
    }
    return [...new Set([...open.keys(), ...gone])].sort().map((iso) => ({ iso, who: open.get(iso) ?? null }));
  }, [avail.data]);
  const open = chips.filter((c) => c.who);
  // A chosen time that has gone meanwhile is no longer chosen.
  const live = sel && dateIn(sel.iso, zone) === date ? open.find((c) => c.iso === sel.iso && (!sel.staffId || c.who!.some((x) => x.staffId === sel.staffId))) : undefined;
  const selected = live ? sel!.iso : null;
  const who = live ? (sel!.staffId ? live.who!.filter((x) => x.staffId === sel!.staffId) : live.who!) : [];
  const durationMin = m ? m.items.reduce((n, i) => n + i.durationMin, 0) : (who[0]?.min ?? options[0]?.quote.durationMin ?? 30);

  const hours = salon.openingHours.filter((h) => h.weekday === inZone(noonOf(date, zone), zone).weekday);
  const spans = openSpans(options, zone);
  const edges = what.place === "salon" && hours.length ? [Math.min(...hours.map((h) => hourFrom(h.opens))), Math.max(...hours.map((h) => hourFrom(h.closes)))] : chips.length ? [hourOf(chips[0]!.iso, zone), hourOf(chips[chips.length - 1]!.iso, zone) + durationMin / 60] : [10, 19];
  const from = Math.floor(edges[0]!), to = Math.max(Math.ceil(edges[1]!), from + 1);
  const today = dateIn(new Date().toISOString(), zone);

  const range = who.length ? who.map((x) => x.total) : options.filter((o) => o.slots.length).map((o) => o.quote.totalMinor);
  const cur = salon.currency;
  const price = m ? f.money(m.totalMinor, m.currency) : range.length ? (Math.min(...range) === Math.max(...range) ? f.money(range[0]!, cur) : w.from(f.money(Math.min(...range), cur))) : undefined;
  const label = m ? m.items.map((i) => i.name).join(" + ") : what.serviceIds.map((id) => services?.find((s) => s.id === id)?.name).filter(Boolean).join(" + ");
  const staffName = m?.staff.name ?? staff?.find((s) => s.id === what.staff)?.name;
  const title = !label ? salon.name : what.place === "home" ? f.list(label, w.atMyPlace.toLowerCase()) : staffName ? w.withWho(label, staffName) : label;

  const select = (iso: string | null, staffId: string | null = null) => {
    setSel(iso ? { iso, staffId } : null);
    if (!move) update({ start: iso });
  };
  const setDate = (d: string) => {
    setPicked(d);
    setTakenAt(null);
    setSel(null);
    if (!move) update({ date: d, start: null });
  };
  /** The open time nearest to a point on the comb. */
  const selectHour = (h: number) => {
    if (!open.length) return;
    const near = open.reduce((a, b) => (Math.abs(hourOf(b.iso, zone) - h) < Math.abs(hourOf(a.iso, zone) - h) ? b : a));
    if (near.iso !== selected) select(near.iso, sel?.staffId && near.who!.some((x) => x.staffId === sel.staffId) ? sel.staffId : null);
  };

  const doMove = async (start: string) => {
    if (moveBusy) return;
    if (!signedIn) return signIn(`/s/${slug}/time?move=${move}`);
    setMoveBusy(true);
    setMoveError(null);
    try {
      const done = await api<Appointment>(`${salonPath(slug)}/appointments/${move}/reschedule`, { method: "POST", body: { start } });
      refresh(done);
      finish(slug, `/s/${slug}/visit/${move}?fresh=1`);
    } catch (e) {
      setMoveError(e);
      if (e instanceof ApiError && ["slot_unavailable", "slot_taken"].includes(e.code)) { setSel(null); setTakenAt(start); }
      void qc.invalidateQueries({ queryKey: ["availability", slug] });
    } finally {
      setMoveBusy(false);
    }
  };
  const submit = (iso = selected, staffId = sel?.staffId ?? null, replace = false) => {
    if (!iso) return;
    if (move) void doMove(iso);
    else void taking.take({ start: iso, ...(staffId ? { staff: staffId } : {}) }, { replace });
  };

  // Back from signing in: hold the time that was chosen before, once.
  const went = useRef(false);
  useEffect(() => {
    if (params.go !== "1" || !signedIn || move || went.current || !draft.start || !draft.serviceIds.length) return;
    went.current = true;
    submit(draft.start, null, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.go, signedIn]);

  const list = useWaitlist(slug).data;
  return {
    ...shop, move, moving, m, what, days, date, setDate, avail, options, chips, open, selected, selectedStaff: live ? sel!.staffId : null, who, select, selectHour, submit, durationMin, price, title, label, staffName,
    comb: { from, to, busy: closedSpans(spans, from, to), mark: selected ? { start: hourOf(selected, zone), end: hourOf(selected, zone) + durationMin / 60 } : null, now: date === today ? hourOf(new Date().toISOString(), zone) : null },
    spans, noon: noonOf(date, zone),
    takenAt, clearTaken: () => setTakenAt(null),
    onWaitlist: list?.some((x) => x.date === date && (x.status === "waiting" || x.status === "offered")) ?? false,
    busy: taking.busy || moveBusy, error: taking.error ?? moveError,
    going: params.go === "1" && taking.busy,
  };
}
