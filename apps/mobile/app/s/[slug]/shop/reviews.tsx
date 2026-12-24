import type { ReviewRow } from "@strop/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { type ReviewFilter, useReviews, useShopWrite } from "../../../../src/api/shop";
import { firstName, goBack, type Shop, ShopGate } from "../../../../src/shop/common";
import { clock, inZone } from "../../../../src/state/time";
import { Body, Button, Display, ErrorNote, Field, Load, Loading, Note, Num, RowArrow, Screen, Segmented, Section, SheetRow, TopBar } from "../../../../src/ui/kit";

export default function Reviews() {
  const { slug, id } = useLocalSearchParams<{ slug: string; id?: string }>();
  return <ShopGate slug={slug} path="shop/reviews" manager>{(shop) => (id ? <OnePage key={id} shop={shop} id={id} /> : <ListPage shop={shop} />)}</ShopGate>;
}

const nice = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function ListPage({ shop }: { shop: Shop }) {
  const [filter, setFilter] = useState<ReviewFilter>("unanswered");
  const q = useReviews(shop.slug, filter);
  return (
    <Screen header={<TopBar onBack={() => goBack(shop.slug)} title={shop.salon.name} />} onRefresh={() => { void q.refetch(); }} refreshing={q.isRefetching}>
      <Display>Reviews</Display>
      <Segmented label="Show" items={[{ key: "unanswered", label: "No reply yet" }, { key: "low", label: "Low" }, { key: "all", label: "All" }]} value={filter} onChange={setFilter} />
      <Load q={q}>{(list) => list.length === 0 ? <Body tone="muted">{filter === "low" ? "No low reviews." : filter === "unanswered" ? "Every review has a reply." : "No reviews yet. Customers are asked after a visit."}</Body> : (
        <View>{list.map((r, i) => (
          <SheetRow key={r.id} first={i === 0} testID={`review-${r.id}`} left={nice(r.service)} leftTone={r.service <= 3 ? "alert" : undefined} title={r.by}
            sub={<View style={{ gap: 2 }}><Body size={14} tone="muted">{`${r.services} with ${r.staff.name}, ${inZone(r.at, shop.zone).toFormat("d LLLL")}${r.hidden ? ", hidden" : r.reply ? ", replied" : ""}`}</Body>{r.comment ? <Body size={15} numberOfLines={2}>{r.comment}</Body> : null}</View>}
            right={<RowArrow />} onPress={() => router.push(`/s/${shop.slug}/shop/reviews?id=${r.id}` as never)} />
        ))}</View>
      )}</Load>
    </Screen>
  );
}

function OnePage({ shop, id }: { shop: Shop; id: string }) {
  // Lists hold the newest 200. A low one is looked for among the low ones first, so an old one is still found.
  const low = useReviews(shop.slug, "low");
  const all = useReviews(shop.slug, "all");
  const r = [...(low.data ?? []), ...(all.data ?? [])].find((x) => x.id === id);
  if (r) return <Answer key={r.id} r={r} shop={shop} />;
  const q = low.isPending || low.error ? low : all;
  return (
    <Load q={q}>{() => {
      return low.isPending || all.isPending ? <Screen><Loading /></Screen> : <Screen header={<TopBar onBack={() => goBack(shop.slug)} />}><Display size={30}>This review is gone</Display></Screen>;
    }}</Load>
  );
}

function Answer({ r, shop }: { r: ReviewRow; shop: Shop }) {
  const [text, setText] = useState(r.reply ?? "");
  const [reason, setReason] = useState("");
  const [hiding, setHiding] = useState(false);
  const reply = useShopWrite(shop.slug, ["reviews", "today"]);
  const hide = useShopWrite(shop.slug, ["reviews", "today"]);
  const late = r.startedAt ? Math.round((Date.parse(r.startedAt) - Date.parse(r.bookedAt)) / 60_000) : 0;
  const changed = text.trim().length > 0 && text.trim() !== (r.reply ?? "");
  return (
    <Screen
      header={<TopBar onBack={() => goBack(shop.slug)} title={`${nice(r.service)}-star review`} />}
      footer={<>
        <ErrorNote error={reply.error} />
        <Button testID="review-send" label={r.reply ? "Change the reply" : "Send reply"} busy={reply.isPending} disabled={!changed}
          onPress={() => reply.mutate({ path: `reviews/${r.id}/reply`, body: { text: text.trim() } }, { onSuccess: () => goBack(shop.slug) })} />
      </>}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 18 }}>
        <Num size={96} tone={r.service <= 3 ? "alert" : "ink"}>{nice(r.service)}</Num>
        <View style={{ flex: 1, paddingBottom: 14 }}>
          <Body weight="semi">{r.by}</Body>
          <Body size={15} tone="muted">{`${r.services} with ${r.staff.name}, ${inZone(r.at, shop.zone).toFormat("d LLLL")}`}</Body>
          {(r.cut !== null || r.beard !== null) && <Body size={15} tone="muted">{[r.cut !== null && `Cut ${nice(r.cut)}`, r.beard !== null && `Beard ${nice(r.beard)}`].filter(Boolean).join(", ")}</Body>}
        </View>
      </View>
      {r.comment ? <Body size={21} weight="medium" style={{ lineHeight: 29 }}>{r.comment}</Body> : <Body tone="muted">No words, only the rating.</Body>}
      <View>
        <SheetRow first minHeight={48} left={clock(r.bookedAt, shop.zone)} title="Booked for" />
        {r.startedAt && <SheetRow minHeight={48} left={clock(r.startedAt, shop.zone)} leftTone={late >= 10 ? "alert" : undefined} title="In the chair" sub={late >= 10 ? `${late} minutes late` : undefined} />}
      </View>
      {r.hidden && <Note>Hidden. Customers do not see this review.</Note>}
      <Field testID="review-text" label="Your reply" value={text} onChangeText={setText} multiline maxLength={500} size={17} placeholder={`To ${firstName(r.by)}`} hint="Everyone who reads the review sees it." />
      <Section title="Make it right">
        <View>
          {shop.can("refunds") && <SheetRow first testID="review-refund" title="Give money back" sub="All of it or a part" right={<RowArrow />} onPress={() => router.push(`/s/${shop.slug}/shop/refund/${r.appointmentId}` as never)} />}
          <SheetRow first={!shop.can("refunds")} testID="review-visit" title="Look at the visit" sub="Who, what and when" right={<RowArrow />} onPress={() => router.push(`/s/${shop.slug}/chair/visit/${r.appointmentId}` as never)} />
        </View>
      </Section>
      <ErrorNote error={hide.error} />
      {r.hidden ? <Button testID="review-show" kind="line" label="Show it again" busy={hide.isPending} onPress={() => hide.mutate({ path: `reviews/${r.id}/show` })} />
        : hiding ? (
          <View style={{ gap: 14 }}>
            <Field testID="review-hide-why" label="Why hide it" value={reason} onChangeText={setReason} maxLength={200} hint="Hide abuse or private details, not a bad score. Your reason is kept." />
            <Button testID="review-hide-yes" kind="stop" label="Hide this review" busy={hide.isPending} disabled={reason.trim().length < 3} onPress={() => hide.mutate({ path: `reviews/${r.id}/hide`, body: { reason: reason.trim() } }, { onSuccess: () => setHiding(false) })} />
          </View>
        ) : <Button testID="review-hide" kind="quiet" label="Hide this review" onPress={() => setHiding(true)} />}
    </Screen>
  );
}
