import { z } from "zod";
import { config } from "../config.js";
import { withTx } from "../db.js";
import { badRequest } from "../errors.js";
import { parse, type RouteContext, SlugId } from "../http.js";
import { customerCard, homeMark, markComing, myRequests, saveCard, setNote } from "../services/customer-card.js";
import { myCuts, saveCut } from "../services/cuts.js";
import { confirmGroup, groupAvailability, holdGroup } from "../services/groups.js";
import { addAgreement, changeAgreement, growth, heat } from "../services/growth.js";
import {
  assignInLine, joinLine, linePlaceAction, lineShop, lineShopAdd, lineStatus, screenCheckIn, seatFromLine, setLineOpen, shopScreen, skipInLine,
} from "../services/line.js";
import { dueList, outreach, sendQueuedTexts } from "../services/outreach.js";
import { hideReview, listReviews, replyToReview, showReview } from "../services/reviews.js";
import { gaps, shopToday } from "../services/today.js";
import { myUsual } from "../services/usual.js";
import { joinWaitlist, leaveWaitlist, myWaitlist, passOffer, passOnExpired, takeOffer, WINDOWS } from "../services/waitlist.js";
import { loadTenant } from "../context.js";

const Uuid = z.string().uuid();
const Day = z.string().refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s, "must be a date like 2026-04-20");
const ServiceIds = z.array(Uuid).min(1).max(6).refine((a) => new Set(a).size === a.length, "each service once");
const Staff = z.union([z.literal("any"), Uuid]);
const Person = z.object({ serviceIds: ServiceIds, staff: Staff.default("any") });
const Mm = z.number().min(0).max(300);
const Text = (max: number) => z.string().trim().min(1).max(max);
const Weeks = (d: number) => z.object({ weeks: z.coerce.number().int().min(1).max(26).default(d) });
/** For public or costly writes, per address. */
const limit = (max: number, timeWindow = "1 minute") => ({ config: { rateLimit: { max, timeWindow } } });

/** Contract: packages/domain/src/contract.ts, section "people". */
export function peopleRoutes({ app, pool, scoped }: RouteContext): void {
  const S = "/v1/salons/:slug";
  const id = (req: { params: unknown }) => parse(SlugId, req.params).id;

  // ------------------------------------------------------------ texts and offers in the background

  let running: Promise<void> | null = null;
  /** Pass on unanswered offers and send the texts that cannot wait, for every salon that has any. */
  const work = (): Promise<void> => {
    running ??= (async () => {
      const due = await pool.query("SELECT tenant_id FROM tenants_with_people_work()");
      for (const { tenant_id } of due.rows as { tenant_id: string }[]) {
        const t = await pool.query("SELECT slug::text AS slug FROM tenant WHERE id = $1 AND status = 'active'", [tenant_id]);
        if (!t.rows[0]) continue;
        const tenant = await loadTenant(pool, t.rows[0].slug);
        await withTx(pool, { tenantId: tenant.id, userId: null }, (db) => passOnExpired(db, tenant));
        await sendQueuedTexts(pool, tenant.id);
      }
    })()
      .catch((e) => app.log.error(e))
      .finally(() => {
        running = null;
      });
    return running;
  };
  let timer: NodeJS.Timeout | undefined;
  if (config.env !== "test") {
    app.addHook("onReady", async () => {
      timer = setInterval(() => void work(), 15_000);
      timer.unref();
    });
    // A text about a freed place should not wait for the timer.
    app.addHook("onResponse", async (req, reply) => {
      if (req.method !== "GET" && reply.statusCode < 300 && req.url.startsWith("/v1/salons/")) void work();
    });
  }
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await running;
  });

  // ------------------------------------------------------------ your usual, cuts, marks

  app.get(`${S}/me/usual`, async (req) => scoped(req, (db, t, a) => myUsual(db, t, a)));
  app.get(`${S}/me/cuts`, async (req) => scoped(req, (db, _t, a) => myCuts(db, a)));
  app.put(`${S}/appointments/:id/cut`, async (req) => {
    const body = parse(
      z.object({
        title: z.string().max(80).default(""), neckMm: Mm, sidesFromMm: Mm, sidesToMm: Mm, topMm: Mm, beardMm: Mm.nullable().default(null), note: z.string().max(500).default(""),
      }),
      req.body,
    );
    return scoped(req, (db, t, a) => saveCut(db, t, a, id(req), body));
  });
  app.put(`${S}/appointments/:id/note`, async (req) => {
    const body = parse(z.object({ note: z.string().max(300) }), req.body);
    return scoped(req, (db, _t, a) => setNote(db, a, id(req), body.note));
  });
  app.post(`${S}/appointments/:id/coming`, async (req) => scoped(req, (db, t, a) => markComing(db, t, a, id(req))));
  app.post(`${S}/appointments/:id/inside`, async (req) => scoped(req, (db, _t, a) => homeMark(db, a, id(req), "inside")));
  app.post(`${S}/appointments/:id/outside`, async (req) => scoped(req, (db, _t, a) => homeMark(db, a, id(req), "outside")));
  app.get(`${S}/my-chair/requests`, async (req) => scoped(req, (db, _t, a) => myRequests(db, a)));

  app.get(`${S}/customers/:id/card`, async (req) => scoped(req, (db, _t, a) => customerCard(db, a, id(req))));
  app.put(`${S}/customers/:id/card`, async (req) => {
    const body = parse(z.object({ skinNote: z.string().max(500).optional(), preferences: z.string().max(500).optional() }), req.body);
    return scoped(req, (db, _t, a) => saveCard(db, a, id(req), body));
  });

  // ------------------------------------------------------------ walk-in line

  app.get(`${S}/line`, async (req) => scoped(req, (db, t, a) => lineStatus(db, t, a)));
  app.post(`${S}/line`, limit(20), async (req, reply) => {
    const body = parse(Person, req.body);
    return reply.status(201).send(await scoped(req, (db, t, a) => joinLine(db, t, a, body)));
  });
  app.get(`${S}/line/shop`, async (req) => scoped(req, (db, t, a) => lineShop(db, t, a)));
  app.put(`${S}/line/shop`, async (req) => {
    const body = parse(z.object({ open: z.boolean() }), req.body);
    return scoped(req, (db, t, a) => setLineOpen(db, t, a, body.open));
  });
  app.post(`${S}/line/shop`, async (req, reply) => {
    const body = parse(Person.extend({ name: Text(80), phone: z.string().max(30).optional() }), req.body);
    return reply.status(201).send(await scoped(req, (db, t, a) => lineShopAdd(db, t, a, body)));
  });
  for (const action of ["arrive", "leave", "let-one-go"] as const) {
    app.post(`${S}/line/:id/${action}`, async (req) => scoped(req, (db, t, a) => linePlaceAction(db, t, a, id(req), action)));
  }
  app.post(`${S}/line/:id/seat`, async (req) => {
    const body = parse(z.object({ staffId: Uuid }), req.body);
    return scoped(req, (db, t, a) => seatFromLine(db, t, a, id(req), body.staffId));
  });
  app.post(`${S}/line/:id/skip`, async (req) => scoped(req, (db, t, a) => skipInLine(db, t, a, id(req))));
  app.post(`${S}/line/:id/assign`, async (req) => {
    const body = parse(z.object({ staffId: Uuid.nullable() }), req.body);
    return scoped(req, (db, t, a) => assignInLine(db, t, a, id(req), body.staffId));
  });

  app.get(`${S}/screen`, async (req) => scoped(req, (db, t) => shopScreen(db, t)));
  app.post(`${S}/screen/check-in`, limit(10), async (req) => {
    const body = parse(z.object({ phone: z.string().max(30) }), req.body);
    return scoped(req, (db, t) => screenCheckIn(db, t, body.phone));
  });

  // ------------------------------------------------------------ waitlist and offers

  app.post(`${S}/waitlist`, limit(20), async (req, reply) => {
    const body = parse(
      z.object({ date: Day, serviceIds: ServiceIds, staff: Staff, anyStaff: z.boolean().default(false), windows: z.array(z.enum(WINDOWS)).min(1).max(4) }),
      req.body,
    );
    return reply.status(201).send(await scoped(req, (db, t, a) => joinWaitlist(db, t, a, body)));
  });
  app.get(`${S}/me/waitlist`, async (req) =>
    scoped(req, async (db, t, a) => {
      await passOnExpired(db, t);
      return myWaitlist(db, a);
    }),
  );
  app.delete(`${S}/waitlist/:id`, async (req) => scoped(req, (db, t, a) => leaveWaitlist(db, t, a, id(req))));
  app.post(`${S}/offers/:id/take`, async (req) => {
    // In its own transaction: a late answer is refused, and that must not undo passing the place on.
    await scoped(req, (db, t) => passOnExpired(db, t));
    return scoped(req, (db, t, a) => takeOffer(db, t, a, id(req)));
  });
  app.post(`${S}/offers/:id/pass`, async (req) => scoped(req, (db, t, a) => passOffer(db, t, a, id(req))));

  // ------------------------------------------------------------ groups

  app.get(`${S}/availability/group`, async (req) => {
    const q = parse(z.object({ date: Day, together: z.enum(["0", "1", "true", "false"]).default("1"), people: z.string().max(4000) }), req.query);
    let raw: unknown;
    try {
      raw = JSON.parse(q.people);
    } catch {
      throw badRequest("invalid_request", "people: must be a list");
    }
    const people = parse(z.array(Person).min(2).max(4), raw);
    return scoped(req, (db, t) => groupAvailability(db, t, { date: q.date, together: q.together === "1" || q.together === "true", people }));
  });
  app.post(`${S}/appointments/group`, async (req, reply) => {
    const body = parse(
      z.object({
        start: z.string().datetime({ offset: true }), together: z.boolean(), people: z.array(Person.extend({ name: Text(80) })).min(2).max(4),
        idempotencyKey: z.string().min(8).max(90),
      }),
      req.body,
    );
    return reply.status(201).send(await scoped(req, (db, t, a) => holdGroup(db, t, a, body)));
  });
  app.post(`${S}/groups/:id/confirm`, async (req) => scoped(req, (db, t, a) => confirmGroup(db, t, a, id(req))));

  // ------------------------------------------------------------ running the day, filling it

  app.get(`${S}/today`, async (req) => scoped(req, async (db, t, a) => shopToday(db, t, a)));
  app.get(`${S}/gaps`, async (req) => {
    const q = parse(z.object({ date: Day.optional() }), req.query);
    return scoped(req, (db, t, a) => gaps(db, t, a, q.date));
  });
  app.get(`${S}/due`, async (req) => {
    const q = parse(z.object({ staffId: Uuid.optional() }), req.query);
    return scoped(req, (db, _t, a) => dueList(db, a, q.staffId));
  });
  app.post(`${S}/outreach`, limit(20), async (req) => {
    const body = parse(
      z.object({
        date: Day.optional(), audiences: z.array(z.enum(["due", "waitlist", "lapsed"])).min(1).max(3), staffId: Uuid.optional(),
        customerIds: z.array(Uuid).min(1).max(500).optional(), text: z.string().max(300), preview: z.boolean(),
      }),
      req.body,
    );
    return scoped(req, (db, t, a) => outreach(db, t, a, body));
  });
  app.get(`${S}/reports/heat`, async (req) => {
    const q = parse(Weeks(4), req.query);
    return scoped(req, (db, _t, a) => heat(db, a, q.weeks));
  });

  // ------------------------------------------------------------ growth, reviews

  app.get(`${S}/staff/:id/growth`, async (req) => {
    const q = parse(Weeks(12), req.query);
    return scoped(req, (db, _t, a) => growth(db, a, id(req), q.weeks));
  });
  app.post(`${S}/staff/:id/agreements`, async (req, reply) => {
    const body = parse(z.object({ text: Text(300), due: Day.nullable().optional() }), req.body);
    return reply.status(201).send(await scoped(req, (db, t, a) => addAgreement(db, t, a, id(req), body)));
  });
  app.patch(`${S}/agreements/:id`, async (req) => {
    const body = parse(z.object({ done: z.boolean().optional(), text: Text(300).optional(), due: Day.nullable().optional() }), req.body);
    return scoped(req, (db, _t, a) => changeAgreement(db, a, id(req), body));
  });
  app.get(`${S}/reviews`, async (req) => {
    const q = parse(z.object({ filter: z.enum(["all", "unanswered", "low"]).default("all") }), req.query);
    return scoped(req, (db, _t, a) => listReviews(db, a, q.filter));
  });
  app.post(`${S}/reviews/:id/reply`, async (req) => {
    const body = parse(z.object({ text: Text(1000) }), req.body);
    return scoped(req, (db, _t, a) => replyToReview(db, a, id(req), body.text));
  });
  app.post(`${S}/reviews/:id/hide`, async (req) => {
    const body = parse(z.object({ reason: Text(300) }), req.body);
    return scoped(req, (db, _t, a) => hideReview(db, a, id(req), body.reason));
  });
  app.post(`${S}/reviews/:id/show`, async (req) => scoped(req, (db, _t, a) => showReview(db, a, id(req))));
}
