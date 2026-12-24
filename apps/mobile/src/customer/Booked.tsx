import { router } from "expo-router";
import { View } from "react-native";
import type { Appointment } from "../api/client";
import { useVisits } from "../api/customer";
import { useTheme } from "../theme/ThemeProvider";
import { Body, Button, Display, Icon, Initial, Note, Num, RowArrow, Screen, SheetRow, Tally, TopBar } from "../ui/kit";
import { addToCalendar, BigTime, finish, Mixed, OnAccent, openMaps, useShare, useShop } from "./bits";

/** Right after booking or moving. Each layout says it its own way. */
export function Booked({ a, group }: { a: Appointment; group: Appointment[] }) {
  const s = useShop();
  const { salon, f, w, slug } = s;
  const what = a.items.map((i) => i.name).join(" + ");
  const close = () => finish0(slug);
  const p: Props = {
    a, s, what, close,
    price: f.money(group.reduce((n, x) => n + x.totalMinor, 0), a.currency),
    calendar: () => addToCalendar(a, salon, w.withWho(what, a.staff.name)),
    see: () => router.replace(`/s/${slug}/visit/${a.id}`),
    where: a.place === "home" ? f.iso(a.address?.line1 ?? "") : salon.branch.address,
  };
  if (a.status === "requested") return <Regular {...p} group={group} />;
  switch (salon.theme.layout) {
    case "chairs": return <Chairs {...p} />;
    case "board": return <Board {...p} />;
    case "poster": return <Poster {...p} />;
    case "menu": return <Menu {...p} />;
    default: return <Regular {...p} group={group} />;
  }
}
const finish0 = (slug: string) => (router.canGoBack() ? router.back() : finish(slug, `/s/${slug}/visits`));
interface Props { a: Appointment; s: ReturnType<typeof useShop>; what: string; price: string; where: string; close: () => void; calendar: () => void; see: () => void }

function Regular({ a, s, what, price, where, close, calendar, see, group }: Props & { group: Appointment[] }) {
  const { w, f, salon, slug } = s;
  const { visits } = useVisits(slug);
  const waiting = a.status === "requested";
  // Fifty is as far as the list goes, so past that the count would be a guess.
  const done = visits && visits.length < 50 ? visits.filter((v) => v.status === "completed").length : null;
  const n = done === null ? null : done + 1;
  return (
    <Screen header={<TopBar close onBack={close} />} footer={<><Button label={w.addCalendar} onPress={calendar} testID="add-calendar" /><Button kind="line" label={w.seeVisit} onPress={see} testID="see-visit" /></>}>
      {n !== null && !waiting && <Tally count={((n - 1) % 5) + 1} height={64} />}
      <View style={{ gap: 6 }}>
        <Display testID="booked-title">{waiting ? w.waitingFor(a.staff.name) : w.seeYou(f.near(a.start))}</Display>
        {waiting ? (a.respondBy && <Body tone="muted" size={17}>{w.answersBy(a.staff.name, f.clockM(a.respondBy))}</Body>)
          : n !== null && <Body tone="muted" size={17}>{`${w.visitCount(n, salon.name)}${n % 5 === 0 ? ` ${w.closesFive}` : n % 5 === 4 ? ` ${w.nextCloses}` : ""}`}</Body>}
      </View>
      <View style={{ gap: 6 }}>
        <BigTime size={124} testID="visit-time">{f.clock(a.start)}</BigTime>
        <Body>{w.detailDur(f.date(a.start), Math.round((Date.parse(a.end) - Date.parse(a.start)) / 60_000))}</Body>
      </View>
      <View>
        {group.length > 1 ? group.map((x, i) => <SheetRow key={x.id} first={i === 0} left={f.clock(x.start)} title={x.customer.name} sub={w.withWho(x.items.map((it) => it.name).join(" + "), x.staff.name)} right={f.money(x.totalMinor, x.currency)} />)
          : <SheetRow first left={<Initial name={a.staff.name} />} title={a.staff.name} sub={what} right={price} />}
        {!!where && <SheetRow left={<Icon name="pin" />} title={where} sub={a.place === "home" ? w.atMyPlace : w.openMaps} right={a.place === "salon" ? <RowArrow /> : undefined} onPress={a.place === "salon" ? () => openMaps(`${salon.name}, ${where}`) : undefined} />}
      </View>
    </Screen>
  );
}

function Chairs({ a, s, what, price, where, close, calendar, see }: Props) {
  const { w, f } = s;
  const t = useTheme();
  return (
    <Screen header={<TopBar close onBack={close} />} footer={<><Button label={w.addCalendar} onPress={calendar} testID="add-calendar" /><Button kind="line" label={w.moveOrCancel} onPress={see} testID="see-visit" /></>}>
      <View style={{ flex: 1, backgroundColor: t.accent, borderRadius: Math.min(t.radius, 24), padding: 24, justifyContent: "space-between", gap: 60 }}>
        <OnAccent>
          <Display size={68} testID="booked-title">{w.hasYou(a.staff.name)}</Display>
          <View style={{ gap: 8 }}>
            <BigTime size={168} testID="visit-time">{f.clock(a.start)}</BigTime>
            <Body size={18} weight="semi">{`${f.date(a.start)}. ${f.list(what, price)}`}</Body>
            {!!where && <Body size={18}>{where}</Body>}
          </View>
        </OnAccent>
      </View>
    </Screen>
  );
}

function Board({ a, s, price, where, close, calendar, see }: Props) {
  const { w, f } = s;
  const t = useTheme();
  return (
    <Screen header={<TopBar close onBack={close} />} footer={<><Button label={w.addCalendar} onPress={calendar} testID="add-calendar" /><Button kind="line" label={w.moveOrCancel} onPress={see} testID="see-visit" /></>}>
      <Display testID="booked-title">{w.onBoard}</Display>
      <View style={{ backgroundColor: t.surface, borderRadius: Math.min(t.radius, 24) }}>
        <View style={{ padding: 22, gap: 14 }}>
          <View><Body size={14} tone="muted">{w.sitAt}</Body><BigTime size={104} testID="visit-time">{f.clock(a.start)}</BigTime></View>
          <View style={{ flexDirection: "row", gap: 36 }}>
            <View><Body size={14} tone="muted">{w.barber}</Body><Display size={34} accessibilityRole="text">{a.staff.name}</Display></View>
            <View><Body size={14} tone="muted">{w.upAt}</Body><Num size={38}>{f.clock(a.end)}</Num></View>
          </View>
        </View>
        <View style={{ borderTopWidth: 1.5, borderStyle: "dashed", borderColor: t.ground }} />
        <View style={{ padding: 22, flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}><Body weight="semi">{f.date(a.start)}</Body><Body tone="muted" size={15}>{where}</Body></View><Num size={34}>{price}</Num>
        </View>
      </View>
      <Note>{a.place === "home" ? w.atDoor : w.atShop}</Note>
    </Screen>
  );
}

function Poster({ a, s, what, price, where, close, see, calendar }: Props) {
  const { w, f } = s;
  return (
    <OnAccent>
      <Screen header={<TopBar close onBack={close} />} footer={<><Button kind="line" label={w.addCalendar} onPress={calendar} testID="add-calendar" /><Button kind="line" label={w.moveOrCancel} onPress={see} testID="see-visit" /></>}>
        <View style={{ flex: 1, justifyContent: "center", gap: 12 }}>
          <Display size={54} testID="booked-title">{w.seeYouName(f.near(a.start), a.customer.name.split(" ")[0]!)}</Display>
          <BigTime size={176} testID="visit-time">{f.clock(a.start)}</BigTime>
          <Body size={20} weight="semi">{f.date(a.start)}</Body>
          <Body size={18}>{f.list(what, price)}</Body>
          {!!where && <Body size={18}>{where}</Body>}
        </View>
      </Screen>
    </OnAccent>
  );
}

function Menu({ a, s, what, price, where, close, calendar, see }: Props) {
  const { w, f, salon } = s;
  const t = useTheme();
  const { share, note } = useShare();
  const c = { textAlign: "center" } as const;
  return (
    <Screen header={<TopBar close onBack={close} />} footer={<><Button label={w.addCalendar} onPress={calendar} testID="add-calendar" /><Button kind="line" label={w.sendFriend} onPress={() => { void share(`${salon.name}\n${f.list(f.date(a.start), f.clockM(a.start))}\n${where}`); }} testID="send-friend" /><Button kind="line" label={w.moveOrCancel} onPress={see} testID="see-visit" />{note}</>}>
      <View style={{ borderWidth: 1, borderColor: t.accent, backgroundColor: t.surface, borderRadius: Math.min(t.radius, 28), paddingHorizontal: 22, paddingVertical: 36, gap: 28 }}>
        <Display size={44} style={c} accessibilityRole="text">{salon.name}</Display>
        <Body size={18} style={c}>{w.lookingForward(a.staff.name)}</Body>
        <Display size={42} style={c} testID="booked-title">{f.date(a.start)}</Display>
        <Mixed size={92} tone="accent" style={c} testID="visit-time">{f.clock(a.start)}</Mixed>
        <View><Body style={c}>{f.list(w.detailDur(what, a.items.reduce((n, i) => n + i.durationMin, 0)), price)}</Body><Body style={c}>{where}</Body></View>
      </View>
    </Screen>
  );
}
