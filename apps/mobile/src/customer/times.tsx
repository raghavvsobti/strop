import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { useDaysOpen } from "../api/customer";
import { useAvailability } from "../api/hooks";
import { useDraft } from "../state/draft";
import { hourOf, noonOf } from "../state/time";
import { useTheme } from "../theme/ThemeProvider";
import { Body, Button, Chip, Display, Icon, Loading, Note, Num, Screen, Section, SheetRow, Skeleton, TopBar } from "../ui/kit";
import { BigTime, DayStrip, ErrorLine, goBack, Mixed, OnAccent, TapComb } from "./bits";
import { type Times, useTimes } from "./useTimes";

export function PickTime() {
  const x = useTimes();
  const { w, slug, salon } = x;
  const back = goBack(`/s/${slug}`);
  if (x.going) return <Screen header={<TopBar title={x.title} onBack={back} />}><View style={{ flex: 1, justifyContent: "center" }}><Loading /></View></Screen>;
  if (x.move && !x.m) return <Screen header={<TopBar onBack={back} />}>{x.moving.error ? <ErrorLine error={x.moving.error} /> : <Skeleton rows={5} />}</Screen>;
  if (!x.move && x.what.serviceIds.length === 0) return <Screen header={<TopBar title={salon.name} onBack={back} />}><Body tone="muted">{w.noServicePicked}</Body><Button label={w.pickService} onPress={() => router.replace(`/s/${slug}/book`)} testID="time-pick-service" /></Screen>;
  if (x.takenAt) return <SlotTaken x={x} at={x.takenAt} back={back} />;
  // Moving keeps the barber, so there is one chair to look at: the plain comb says it best.
  if (!x.move) {
    switch (salon.theme.layout) {
      case "chairs": return x.what.staff === "any" ? <ChairsTime x={x} back={back} /> : <CombTime x={x} back={back} />;
      case "board": return <BoardTime x={x} back={back} />;
      case "poster": return <PosterTime x={x} back={back} />;
      case "menu": return <MenuTime x={x} back={back} />;
    }
  }
  return <CombTime x={x} back={back} />;
}

function Foot({ x, label, pick }: { x: Times; label: string; pick?: string }) {
  return <Button label={x.selected ? label : (pick ?? x.w.tapTime)} right={x.price} disabled={!x.selected} busy={x.busy} onPress={() => x.submit()} testID="time-hold" />;
}

/** Nothing open that day: why, and what to do about it. */
function DayFull({ x }: { x: Times }) {
  const { w, f, slug } = x;
  const { update } = useDraft();
  const day = f.day(x.noon);
  if (x.avail.isPending) return <Skeleton rows={4} height={52} />;
  if (x.avail.error) return <View style={{ gap: 12, alignItems: "flex-start" }}><ErrorLine error={x.avail.error} /><Button small kind="line" label={w.tryAgain} onPress={() => { void x.avail.refetch(); }} /></View>;
  if (x.open.length) return null;
  if (x.what.place === "home" && x.options.length === 0) return <View style={{ gap: 12 }}><Note>{w.noBarberThere}</Note><Button kind="line" label={w.atSalon} onPress={() => update({ place: "salon", start: null })} testID="time-salon-instead" /></View>;
  const full = x.chips.length > 0;
  return (
    <View style={{ gap: 12 }}>
      <Body weight="semi" size={18} testID="day-full">{full ? w.dayFull(day) : w.nothingLeft(day)}</Body>
      {x.onWaitlist ? <Note>{w.onList(day)}</Note> : full && !x.move && x.what.place === "salon" ? <Button kind="line" label={w.joinWaitlist} onPress={() => { update({ date: x.date }); router.push(`/s/${slug}/waitlist?date=${x.date}`); }} testID="join-waitlist" /> : null}
    </View>
  );
}

// ------------------------------------------------------------------ the comb

const parts = ["morning", "afternoon", "evening"] as const;
const partOf = (h: number) => (h < 12 ? "morning" : h < 17 ? "afternoon" : "evening");

function CombTime({ x, back }: { x: Times; back: () => void }) {
  const { w, f, zone } = x;
  const dayName = x.selected ? f.day(x.selected) : "";
  return (
    <Screen header={<TopBar title={x.title} onBack={back} />} footer={<Foot x={x} label={x.move ? w.moveTo(dayName, f.clock(x.selected ?? x.noon)) : w.hold(f.clock(x.selected ?? x.noon))} />}>
      <Display>{x.move ? w.moveWhen : w.when}</Display>
      {x.m && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 14, marginTop: -10 }}>
          <Mixed size={30} tone="muted" style={{ textDecorationLine: "line-through" }}>{`${f.dayShort(x.m.start)} ${f.clock(x.m.start)}`}</Mixed>
          {x.selected && <><Icon name="next" size={18} /><Mixed size={30} tone="accent">{`${f.dayShort(x.selected)} ${f.clock(x.selected)}`}</Mixed></>}
        </View>
      )}
      <DayStrip days={x.days} value={x.date} onChange={x.setDate} />
      {x.chips.length > 0 && (
        <View style={{ gap: 8 }}>
          <TapComb {...x.comb} label={w.combLabel(f.date(x.noon), x.open.length)} onHour={x.selectHour} />
          <Body size={14} tone="muted">{w.hint}</Body>
        </View>
      )}
      <DayFull x={x} />
      {x.open.length > 0 && parts.map((p) => {
        const items = x.chips.filter((c) => partOf(hourOf(c.iso, zone)) === p);
        if (!items.some((c) => c.who)) return null;
        return (
          <Section key={p} title={w[p]}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {items.map((c) => <Slot key={c.iso} x={x} iso={c.iso} open={!!c.who} />)}
            </View>
          </Section>
        );
      })}
      {x.move && <Body size={15} tone="muted">{w.sameSame}</Body>}
      <ErrorLine error={x.error} />
    </Screen>
  );
}

function Slot({ x, iso, open }: { x: Times; iso: string; open: boolean }) {
  const { f, w } = x;
  // Four in a row, the last row keeps its width.
  return (
    <View style={{ width: "23.3%", minWidth: 74, flexDirection: "row" }} accessible={!open} accessibilityLabel={open ? undefined : `${f.clockM(iso)}, ${w.taken}`}>
      <Chip label={f.clock(iso)} on={x.selected === iso} disabled={!open} onPress={() => x.select(iso)} testID={`${open ? "slot" : "taken"}-${f.clock(iso)}`} />
    </View>
  );
}

// ------------------------------------------------------------------ somebody was quicker

function SlotTaken({ x, at, back }: { x: Times; at: string; back: () => void }) {
  const { w, f, slug } = x;
  const others = useAvailability(slug, { date: x.date, ...x.what, staff: "any" });
  const mins = (iso: string) => Math.round((Date.parse(iso) - Date.parse(at)) / 60_000);
  const own = x.open.filter((c) => c.iso !== at).sort((a, b) => Math.abs(mins(a.iso)) - Math.abs(mins(b.iso))).slice(0, 2)
    .map((c) => ({ iso: c.iso, who: c.who![0]!, sub: mins(c.iso) < 0 ? w.minEarlier(-mins(c.iso)) : w.minLater(mins(c.iso)) }));
  const same = x.move || x.what.staff === "any" ? [] : (others.data?.options ?? []).filter((o) => o.staffId !== x.what.staff && o.slots.includes(at)).slice(0, 2)
    .map((o) => ({ iso: at, who: { staffId: o.staffId, name: o.staffName, total: o.quote.totalMinor }, sub: w.sameOther }));
  const rows = [...own, ...same];
  return (
    <Screen header={<TopBar title={x.title} onBack={back} />} footer={<Button label={w.seeAll} onPress={x.clearTaken} testID="taken-see-all" />}>
      <BigTime struck size={104}>{f.clock(at)}</BigTime>
      <Display testID="slot-taken">{w.someoneQuicker}</Display>
      <Body size={17} tone="muted">{rows.length ? w.wentWhile(f.clock(at)) : w.wentNone(f.clock(at))}</Body>
      {x.avail.isFetching && !rows.length ? <Skeleton rows={3} height={64} /> : (
        <View>{rows.map((r, i) => <SheetRow key={`${r.iso}${r.who.staffId}`} first={i === 0} testID={`instead-${i}`} left={f.clock(r.iso)} title={r.who.name} sub={r.sub} right={f.money(x.m?.totalMinor ?? r.who.total, x.salon.currency)} onPress={() => !x.busy && x.submit(r.iso, x.move ? null : r.who.staffId)} />)}</View>
      )}
      {x.busy && <Loading />}
      {!x.move && <ErrorLine error={x.error} />}
    </Screen>
  );
}

// ------------------------------------------------------------------ chairs: today, side by side

function ChairsTime({ x, back }: { x: Times; back: () => void }) {
  const { w, f } = x;
  const t = useTheme();
  const cols = x.options;
  // Half hours keep the table short. Every time is still on the comb of one barber.
  const rows = x.open.filter((c, i, all) => all.length <= 16 || Number(f.clock(c.iso).split(":")[1]) % 30 === 0 || i === 0 || c.iso === x.selected);
  const name = x.who[0]?.name ?? "";
  return (
    <Screen header={<TopBar title={x.title} onBack={back} />} footer={<Foot x={x} label={w.whoAt(name, f.clock(x.selected ?? x.noon))} />}>
      <Display>{w.sideBySide(f.near(x.noon))}</Display>
      <DayStrip days={x.days} value={x.date} onChange={x.setDate} />
      <DayFull x={x} />
      {rows.length > 0 && (
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", gap: 6 }}>{cols.map((c) => <Display key={c.staffId} size={20} numberOfLines={1} accessibilityRole="text" style={{ flex: 1, textAlign: "center" }}>{c.staffName}</Display>)}</View>
          {rows.map((r) => (
            <View key={r.iso} style={{ flexDirection: "row", gap: 6 }}>
              {cols.map((c) => {
                const open = r.who!.some((y) => y.staffId === c.staffId);
                const on = x.selected === r.iso && x.selectedStaff === c.staffId;
                return open ? (
                  <Pressable key={c.staffId} testID={`slot-${c.staffName}-${f.clock(r.iso)}`} accessibilityRole="button" aria-selected={on} accessibilityLabel={`${w.whoAt(c.staffName, f.clockM(r.iso))}, ${f.money(c.quote.totalMinor, x.salon.currency)}`} onPress={() => x.select(r.iso, c.staffId)}
                    style={{ flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: Math.min(t.radius, 24), backgroundColor: on ? t.accent : t.surface }}>
                    <Num size={22} tone={on ? "onAccent" : "ink"}>{f.clock(r.iso)}</Num>
                  </Pressable>
                ) : <View key={c.staffId} style={{ flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center" }}><Num size={22} tone="muted" aria-hidden>–</Num></View>;
              })}
            </View>
          ))}
        </View>
      )}
      <ErrorLine error={x.error} />
    </Screen>
  );
}

// ------------------------------------------------------------------ board: the day as blocks

const HOUR = 72;
function BoardTime({ x, back }: { x: Times; back: () => void }) {
  const { w, f, zone } = x;
  const t = useTheme();
  const { from, to, busy, mark } = x.comb;
  const at = (h: number) => (h - from) * HOUR;
  const text = (h: number) => f.hm(`${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`);
  const hours = Array.from({ length: to - from }, (_, i) => from + i);
  return (
    <Screen header={<TopBar title={x.title} onBack={back} />} footer={<Foot x={x} label={w.hold(f.clock(x.selected ?? x.noon))} />}>
      <Display>{w.tapDrag}</Display>
      <DayStrip days={x.days} value={x.date} onChange={x.setDate} />
      <DayFull x={x} />
      {x.open.length > 0 && (
        <>
          <View style={{ height: (to - from) * HOUR, flexDirection: "row", gap: 12 }}>
            <View style={{ width: 58 }}>{hours.map((h) => <Num key={h} size={18} tone="muted" style={{ position: "absolute", top: at(h) }}>{`${text(h)}:00`}</Num>)}</View>
            <View style={{ flex: 1 }}>
              {busy.map((b) => <View key={`b${b.start}`} style={{ position: "absolute", start: 0, end: 0, top: at(b.start) + 2, height: (b.end - b.start) * HOUR - 4, borderWidth: 1, borderStyle: "dashed", borderColor: t.line, borderRadius: Math.min(t.radius, 14), paddingHorizontal: 14, justifyContent: "center" }}>{b.end - b.start >= 0.4 && <Body size={14} tone="muted">{w.takenBlock}</Body>}</View>)}
              {x.spans.map((s) => (
                <Pressable key={s.start} testID={`open-${text(s.start)}`} accessibilityRole="button" accessibilityLabel={w.openBlock(text(s.start), text(s.end))} onPress={(e) => x.selectHour(s.start + (e.nativeEvent.locationY || 0) / HOUR - 0.125)}
                  style={{ position: "absolute", start: 0, end: 0, top: at(s.start) + 2, height: (s.end - s.start) * HOUR - 4, backgroundColor: t.surface, borderRadius: Math.min(t.radius, 14), paddingHorizontal: 14, paddingVertical: 8 }}>
                  <Body size={14} weight="semi" style={{ pointerEvents: "none" }}>{w.openBlock(text(s.start), text(s.end))}</Body>
                </Pressable>
              ))}
              {mark && (
                <View style={{ pointerEvents: "none", position: "absolute", start: 0, end: 0, top: at(mark.start), minHeight: Math.max(44, (mark.end - mark.start) * HOUR), backgroundColor: t.accent, borderRadius: Math.min(t.radius, 14), paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <OnAccent><Body size={15} weight="semi">{w.you(x.durationMin)}</Body><Num size={24}>{f.clock(x.selected!)}</Num></OnAccent>
                </View>
              )}
            </View>
          </View>
          {/* The same times as buttons: for a screen reader, and for an exact quarter hour. */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{x.open.filter((c) => !x.selected || Math.abs(hourOf(c.iso, zone) - hourOf(x.selected, zone)) <= 1).slice(0, 8).map((c) => <Slot key={c.iso} x={x} iso={c.iso} open />)}</View>
        </>
      )}
      <ErrorLine error={x.error} />
    </Screen>
  );
}

// ------------------------------------------------------------------ poster: days as counts

function PosterTime({ x, back }: { x: Times; back: () => void }) {
  const { w, f, zone, slug } = x;
  const t = useTheme();
  const week = x.days.filter((d) => !d.off).slice(0, 6);
  // A day picked elsewhere may lie further out. It still needs its line.
  const list = week.some((d) => d.date === x.date) ? week : [...week.slice(0, 5), x.days.find((d) => d.date === x.date)!];
  const counts = useDaysOpen(slug, list.map((d) => d.date), x.what, true);
  const { update } = useDraft();
  return (
    <Screen gap={18} header={<TopBar title={x.title} onBack={back} />} footer={<Foot x={x} label={w.dayAt(x.selected ? f.near(x.selected) : "", f.clock(x.selected ?? x.noon))} />}>
      <Display>{w.whichDay}</Display>
      <View style={{ borderTopWidth: 1, borderColor: t.line }}>
        {list.map((d) => {
          const n = counts.get(d.date);
          const on = d.date === x.date;
          const wait = n === 0 && x.what.place === "salon";
          return (
            <Pressable key={d.date} testID={`day-${d.date}`} accessibilityRole="button" aria-selected={on} accessibilityLabel={`${f.date(noonOf(d.date, zone))}. ${n === 0 ? w.fullWaitlist : ""}`}
              onPress={() => { if (wait) { update({ date: d.date }); router.push(`/s/${slug}/waitlist?date=${d.date}`); } else x.setDate(d.date); }}
              style={{ minHeight: 72, flexDirection: "row", alignItems: "center", gap: 18, borderBottomWidth: 1, borderColor: t.line }}>
              <Num size={50} tone={on ? "accent" : n === 0 ? "muted" : "ink"} style={{ minWidth: 58 }}>{d.day}</Num>
              <Body weight="semi" size={18} tone={on ? "accent" : n === 0 ? "muted" : "ink"}>{f.names.daysShort[d.weekday - 1]}</Body>
              <View style={{ flex: 1, flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 4 }}>
                {n === 0 ? <Body size={15} tone="muted" style={{ textAlign: "right", flexShrink: 1 }}>{wait ? w.fullWaitlist : w.nothingLeft(f.names.days[d.weekday - 1]!)}</Body>
                  : n ? Array.from({ length: Math.min(10, Math.ceil(n / 3)) }, (_, i) => <View key={i} style={{ width: 6, height: 30, backgroundColor: on ? t.accent : t.ink }} />) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <DayFull x={x} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{x.open.map((c) => <Slot key={c.iso} x={x} iso={c.iso} open />)}</View>
      <ErrorLine error={x.error} />
    </Screen>
  );
}

// ------------------------------------------------------------------ menu: the month

function MenuTime({ x, back }: { x: Times; back: () => void }) {
  const { w, f, zone, slug } = x;
  const t = useTheme();
  // Weeks from Monday, as far as the next four weeks reach.
  const lead = x.days[0]!.weekday - 1;
  const cells: (typeof x.days[number] | null)[] = [...Array.from({ length: lead }, () => null), ...x.days];
  while (cells.length % 7) cells.push(null);
  const near = x.days.filter((d) => !d.off).slice(0, 12).map((d) => d.date);
  const counts = useDaysOpen(slug, near, x.what, true);
  const months = [...new Set([f.month(noonOf(x.days[0]!.date, zone)), f.month(noonOf(x.date, zone))])];
  return (
    <Screen header={<TopBar title={x.title} onBack={back} />} footer={<Foot x={x} label={w.bookDay(x.selected ? f.day(x.selected) : "", f.clock(x.selected ?? x.noon))} />}>
      <Display size={44} style={{ textAlign: "center" }}>{months.join(", ")}</Display>
      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: "row" }}>{f.names.daysShort.map((d) => <Body key={d} size={13} tone="muted" numberOfLines={1} style={{ flex: 1, textAlign: "center" }}>{d}</Body>)}</View>
        {Array.from({ length: cells.length / 7 }, (_, r) => (
          <View key={r} style={{ flexDirection: "row" }}>
            {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
              if (!d) return <View key={i} style={{ flex: 1 }} />;
              const on = d.date === x.date;
              const full = counts.get(d.date) === 0;
              return (
                <Pressable key={d.date} testID={`day-${d.date}`} disabled={d.off} accessibilityRole="button" aria-selected={on} aria-disabled={d.off} accessibilityLabel={`${f.date(noonOf(d.date, zone))}${d.off ? `, ${w.closed}` : full ? `, ${w.dayFull(f.names.days[d.weekday - 1]!)}` : ""}`} onPress={() => x.setDate(d.date)}
                  style={{ flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center" }}>
                  <View style={{ minWidth: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.accent : "transparent" }}>
                    <Num size={21} tone={on ? "onAccent" : d.off || full ? "muted" : "ink"} style={full && !on ? { textDecorationLine: "line-through" } : undefined}>{d.day}</Num>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      <Display size={28} style={{ textAlign: "center" }}>{f.date(x.noon)}</Display>
      <DayFull x={x} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{x.open.map((c) => <Slot key={c.iso} x={x} iso={c.iso} open />)}</View>
      <ErrorLine error={x.error} />
    </Screen>
  );
}
