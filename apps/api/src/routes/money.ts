import { z } from "zod";
import { userFromAuthHeader } from "../auth.js";
import { parse, type RouteContext, Slug, SlugId } from "../http.js";
import { checkout, quoteCheckout, receipt } from "../services/checkout.js";
import { closeDay, daySheet, monthDays, reopenDay } from "../services/day.js";
import { payDeals, setPayDeal, settleUp } from "../services/deals.js";
import { exportCsv } from "../services/export.js";
import { findGift, giftText, sellGift } from "../services/gifts.js";
import { setRate } from "../services/manage.js";
import { addPack, listPacks, myPacks, sellPack, updatePack } from "../services/packs.js";
import { refund } from "../services/refunds.js";
import { addProduct, counterSale, listProducts, moveStock, updateProduct } from "../services/stock.js";
import { sendSms } from "../sms.js";

/** Contract: packages/domain/src/contract.ts, section "money". */
export function moneyRoutes({ app, scoped }: RouteContext): void {
  const S = "/v1/salons/:slug";
  // Far above any real amount, far below where sums stop being exact.
  const Amount = z.number().int().min(0).max(1_000_000_000);
  const Qty = z.number().int().min(1).max(999);
  const Id = z.string().uuid();
  const Name = z.string().trim().min(1).max(80);
  const Percent = z.number().min(0).max(100);
  const Method = z.enum(["cash", "card", "transfer", "other", "gift_card"]);
  const Tenders = z.array(z.object({ method: Method, amountMinor: Amount, giftCode: z.string().max(20).optional() })).max(10);
  const Items = z.array(z.object({ productId: Id, qty: Qty })).max(50);
  const id = (req: { params: unknown }) => parse(SlugId, req.params).id;

  // ------------------------------------------------------------ checkout

  const Bill = z.object({
    tipMinor: Amount.default(0),
    discountMinor: Amount.optional(),
    addServiceIds: z.array(Id).max(10).optional(),
    products: Items.optional(),
    customerPackId: Id.optional(),
  });
  app.post(`${S}/appointments/:id/quote`, async (req) => {
    const body = parse(Bill, req.body ?? {});
    return scoped(req, (db, t, a) => quoteCheckout(db, t, a, id(req), body));
  });
  app.post(`${S}/appointments/:id/checkout`, async (req) => {
    const body = parse(Bill.extend({ tenders: Tenders, collectedBy: z.enum(["salon", "barber"]).optional() }), req.body);
    return scoped(req, (db, t, a) => checkout(db, t, a, id(req), body));
  });
  app.get(`${S}/appointments/:id/receipt`, async (req) => scoped(req, (db, t, a) => receipt(db, t, a, id(req))));

  app.post(`${S}/refunds`, async (req) => {
    const body = parse(
      z.object({ appointmentId: Id, amountMinor: Amount.min(1), bearer: z.enum(["both", "salon"]), method: Method, reason: z.string().max(300) }),
      req.body,
    );
    return scoped(req, (db, t, a) => refund(db, t, a, body));
  });

  // ------------------------------------------------------------ the day

  app.get(`${S}/day`, async (req) => {
    const q = parse(z.object({ date: z.string() }), req.query);
    return scoped(req, (db, t, a) => daySheet(db, t, a, q.date));
  });
  app.post(`${S}/day/close`, async (req) => {
    const body = parse(z.object({ date: z.string(), floatMinor: Amount, countedMinor: Amount, note: z.string().max(500).optional() }), req.body);
    return scoped(req, (db, t, a) => closeDay(db, t, a, body));
  });
  app.post(`${S}/day/reopen`, async (req) => {
    const body = parse(z.object({ date: z.string(), reason: z.string().max(500) }), req.body);
    return scoped(req, (db, t, a) => reopenDay(db, t, a, body));
  });
  app.get(`${S}/days`, async (req) => {
    const q = parse(z.object({ month: z.string() }), req.query);
    return scoped(req, (db, _t, a) => monthDays(db, a, q.month));
  });

  // ------------------------------------------------------------ products

  const ProductBody = z.object({
    name: Name,
    barcode: z.string().trim().max(64).nullable().optional(),
    priceMinor: Amount.nullable().optional(),
    reorderAt: z.number().int().min(0).max(100_000).optional(),
  });
  app.get(`${S}/products`, async (req) => scoped(req, (db, _t, a) => listProducts(db, a)));
  app.post(`${S}/products`, async (req, reply) => {
    const body = parse(ProductBody.extend({ stock: z.number().int().min(0).max(100_000).optional() }), req.body);
    return reply.status(201).send(await scoped(req, (db, t, a) => addProduct(db, t, a, body)));
  });
  app.patch(`${S}/products/:id`, async (req) => {
    const body = parse(ProductBody.partial().extend({ active: z.boolean().optional() }), req.body);
    return scoped(req, (db, t, a) => updateProduct(db, t, a, id(req), body));
  });
  app.post(`${S}/products/:id/stock`, async (req) => {
    const body = parse(z.object({ delta: z.number().int().min(-100_000).max(100_000), reason: z.enum(["delivery", "shop_use", "count"]) }), req.body);
    return scoped(req, (db, t, a) => moveStock(db, t, a, id(req), body));
  });
  app.post(`${S}/sales`, async (req, reply) => {
    const body = parse(z.object({ items: Items.min(1), staffId: Id.optional(), tenders: Tenders }), req.body);
    return reply.status(201).send(await scoped(req, (db, t, a) => counterSale(db, t, a, body)));
  });

  // ------------------------------------------------------------ packs and gift cards

  const PackBody = z.object({
    name: Name,
    serviceId: Id,
    visits: z.number().int().min(1).max(100),
    priceMinor: Amount,
    validDays: z.number().int().min(1).max(3650).optional(),
  });
  app.get(`${S}/packs`, async (req) => scoped(req, (db, _t, a) => listPacks(db, a)));
  app.post(`${S}/packs`, async (req, reply) => {
    const body = parse(PackBody, req.body);
    return reply.status(201).send(await scoped(req, (db, t, a) => addPack(db, t, a, body)));
  });
  app.patch(`${S}/packs/:id`, async (req) => {
    const body = parse(PackBody.partial().extend({ active: z.boolean().optional() }), req.body);
    return scoped(req, (db, _t, a) => updatePack(db, a, id(req), body));
  });
  app.post(`${S}/packs/:id/sell`, async (req, reply) => {
    const body = parse(z.object({ customerId: Id, tenders: Tenders }), req.body);
    return reply.status(201).send(await scoped(req, (db, t, a) => sellPack(db, t, a, id(req), body)));
  });
  app.get(`${S}/me/packs`, async (req) => scoped(req, (db, _t, a) => myPacks(db, a)));

  app.post(`${S}/gift-cards`, async (req, reply) => {
    const body = parse(
      z.object({ amountMinor: Amount.min(1), toName: Name, toPhone: z.string().max(20).optional(), message: z.string().max(200).optional(), tenders: Tenders }),
      req.body,
    );
    const { card, text } = await scoped(req, async (db, t, a) => {
      const card = await sellGift(db, t, a, body);
      return { card, text: giftText(t, card, body.message) };
    });
    // After the sale is safely stored: a failed text must not undo it. The code is on the screen either way.
    if (body.toPhone) await sendSms(body.toPhone, text).catch((e) => req.log.error(e));
    return reply.status(201).send(card);
  });
  // Codes must not be guessable: few tries, counted per person rather than per address.
  const lookups = {
    max: 20,
    timeWindow: "1 minute",
    keyGenerator: async (req: { headers: { authorization?: string }; ip: string }) =>
      `gift:${(await userFromAuthHeader(req.headers.authorization).catch(() => null)) ?? req.ip}`,
  };
  app.get(`${S}/gift-cards/:code`, { config: { rateLimit: lookups } }, async (req) => {
    const { code } = parse(Slug.extend({ code: z.string().min(1).max(20) }), req.params);
    return scoped(req, (db, _t, a) => findGift(db, a, code));
  });

  // ------------------------------------------------------------ pay deals, balances, export, prices

  app.get(`${S}/pay-deals`, async (req) => scoped(req, (db, t, a) => payDeals(db, t, a)));
  app.put(`${S}/pay-deals/:staffId`, async (req) => {
    const { staffId } = parse(Slug.extend({ staffId: Id }), req.params);
    const body = parse(
      z.object({
        deal: z.enum(["share", "rent", "wage"]),
        commissionPercent: Percent.optional(),
        productPercent: Percent.optional(),
        rentWeekMinor: Amount.optional(),
        wageDayMinor: Amount.optional(),
        wageTargetMinor: Amount.optional(),
        wageAbovePercent: Percent.optional(),
      }),
      req.body,
    );
    return scoped(req, (db, t, a) => setPayDeal(db, t, a, staffId, body));
  });
  app.post(`${S}/ledger/settle`, async (req) => {
    const body = parse(z.object({ staffId: Id }), req.body);
    return scoped(req, (db, t, a) => settleUp(db, t, a, body.staffId));
  });
  app.get(`${S}/reports/export`, async (req, reply) => {
    const q = parse(z.object({ from: z.string(), to: z.string() }), req.query);
    const csv = await scoped(req, (db, t, a) => exportCsv(db, t, a, q.from, q.to));
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="closeout-${q.from}-to-${q.to}.csv"`)
      .header("cache-control", "no-store")
      .send(csv);
  });
  app.put(`${S}/manage/rates`, async (req) => {
    const body = parse(
      z.object({ staffId: Id, serviceId: Id, place: z.enum(["salon", "home"]).nullable(), priceMinor: Amount.nullable() }),
      req.body,
    );
    return scoped(req, (db, t, a) => setRate(db, t, a, body));
  });
}
