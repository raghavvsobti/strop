import type { MyAccount } from "@strop/domain";
import { type Href, Redirect, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { rememberPlace, useDevice } from "../src/account/device";
import { backOr, go, NeedAccount, roleName, startAt, useStart, useWide } from "../src/account/parts";
import { prettyPhone } from "../src/account/places";
import { useSay } from "../src/account/say";
import { useMe } from "../src/api/hooks";
import { homeFor } from "../src/nav";
import { Body, Button, Display, Initial, LinkText, RowArrow, Screen, SheetRow, TopBar } from "../src/ui/kit";

/** Every salon a person works at, and his own customer side. `?go=1` skips the question when there is one workplace. */
export default function Choose() {
  return <NeedAccount>{(me) => <Places me={me} />}</NeedAccount>;
}

function Places({ me }: { me: MyAccount }) {
  const L = useSay();
  const wide = useWide();
  const start = useStart();
  const device = useDevice();
  const fresh = useMe();
  const direct = useLocalSearchParams<{ go?: string }>().go === "1" && me.memberships.length === 1 ? me.memberships[0]! : null;
  useEffect(() => { if (direct) void rememberPlace(direct.slug); }, [direct]);
  if (direct) return <Redirect href={homeFor(direct.slug, direct.role, wide) as Href} />;

  const open = async (place: string, path: string) => { await rememberPlace(place); startAt(path); };
  const personal = async () => {
    const last = device?.salons[0]?.slug;
    if (last) return open("personal", `/s/${last}`);
    await rememberPlace("personal");
    go("/find");
  };
  const first = me.user.name.split(" ")[0];
  const none = me.memberships.length === 0;
  return (
    <Screen header={<TopBar onBack={() => backOr("/account")} />} onRefresh={() => { void fresh.refetch(); }} refreshing={fresh.isRefetching}
      footer={none ? <Button label={L("Look again", "ابحث مجددًا")} testID="choose-again" busy={fresh.isFetching} onPress={() => { void fresh.refetch(); }} /> : undefined}>
      <Display>{none ? L("No salon has added you yet", "لم يضفك أي صالون بعد") : first ? L(`Where today, ${first}?`, `أين اليوم يا ${first}؟`) : L("Where today?", "أين اليوم؟")}</Display>
      <Body tone="muted">{none
        ? L(`Ask the owner to add you to the team with this number: ${prettyPhone(me.user.phone)}. Then look again.`, `اطلب من المالك إضافتك إلى الفريق بهذا الرقم: \u2066${prettyPhone(me.user.phone)}\u2069. ثم ابحث مجددًا.`)
        : L("One number, all your chairs. Switch any time from Account.", "رقم واحد لكل كراسيك. يمكنك التبديل في أي وقت من الحساب.")}</Body>
      <View>
        {me.memberships.map((m, i) => (
          <SheetRow key={m.slug} first={i === 0} minHeight={84} testID={`account-${m.slug}`} left={<Initial name={m.name} />} title={<Body weight="semi" style={start}>{m.name}</Body>} sub={roleName(L, m.role, m.kind)} right={<RowArrow />} label={`${m.name}, ${roleName(L, m.role, m.kind)}`} onPress={() => { void open(m.slug, homeFor(m.slug, m.role, wide)); }} />
        ))}
        <SheetRow first={none} minHeight={84} testID="account-personal" left={<Initial name={me.user.name || L("You", "أنت")} />} title={L("Personal", "شخصي")} sub={L("Book visits as a customer", "احجز الزيارات كزبون")} right={<RowArrow />} label={L("Personal, book visits as a customer", "شخصي، احجز الزيارات كزبون")} onPress={() => { void personal(); }} />
      </View>
      <View>
        {me.user.platformOwner && <LinkText label={L("All salons on Closeout", "كل الصالونات على Closeout")} testID="choose-platform" onPress={() => go("/platform")} />}
        <LinkText label={L("Open a salon", "افتح صالونًا")} testID="choose-open" onPress={() => go("/open")} />
      </View>
    </Screen>
  );
}
