import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import type { ChairAction } from "@strop/domain";
import Fastify, { type FastifyReply } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { config } from "./config.js";
import { AppError, fromPg } from "./errors.js";
import { makeScoped, parse, type RouteContext, SlugId } from "./http.js";
import { accountRoutes } from "./routes/account.js";
import { moneyRoutes } from "./routes/money.js";
import { peopleRoutes } from "./routes/people.js";
import { calendar, getPolicies, incomeReport, ledger, setPolicy, setTheme } from "./services/admin.js";
import { availability } from "./services/availability.js";
import { addBarber, addService, earnings, evaluation, listAllServices, listTeam, staffProfile, updateBarber, updateService } from "./services/manage.js";
import {
  appointmentDto,
  cancel,
  chairAction,
  confirm,
  createHold,
  recordPayment,
  reschedule,
  review,
  walkIn,
} from "./services/booking.js";
import { loadServices, loadStaff, mainBranch, offeredByStaff, openingHours, effectivePolicy } from "./services/catalog.js";

const Address = z.object({
  line1: z.string().min(3).max(200),
  city: z.string().max(100).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  notes: z.string().max(500).optional(),
});

/** `limits`: enforce the per-address limits as in production. Development keeps them wide, tests switch them on to check them. */
export function buildServer(pool: pg.Pool, opts: { limits?: boolean } = {}) {
  const limits = opts.limits ?? config.isProd;
  const app = Fastify({
    logger: config.env === "test" ? false : { level: config.isProd ? "info" : "warn" },
    // Only behind the host's proxy. Elsewhere x-forwarded-for is whatever the caller writes.
    trustProxy: config.isProd,
  });
  app.register(cors, {
    origin: config.corsOrigins.includes("*") ? true : config.corsOrigins,
    credentials: false,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["content-type", "authorization"],
    maxAge: 600,
  });
  app.register(rateLimit, {
    max: 600,
    timeWindow: "1 minute",
    allowList: limits ? undefined : () => true,
    // On Render every request passes Cloudflare, which sets this header itself. The first x-forwarded-for entry can be forged.
    keyGenerator: (req) => (process.env.RENDER && typeof req.headers["cf-connecting-ip"] === "string" ? req.headers["cf-connecting-ip"] : req.ip),
  });

  app.setErrorHandler((err, req, reply) => {
    const mapped = err instanceof AppError ? err : fromPg(err);
    if (mapped) {
      return reply.status(mapped.status).send({ type: "about:blank", status: mapped.status, code: mapped.code, title: mapped.message, details: mapped.details });
    }
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ status: e.statusCode, code: "bad_request", title: e.message });
    }
    req.log.error(err);
    return reply.status(500).send({ status: 500, code: "server_error", title: "Something went wrong on our side" });
  });

  const scoped = makeScoped(pool);
  const ctx: RouteContext = { app, pool, scoped };

  // Inside after(): the limiter hooks into each route as it is added, so it must be loaded first.
  app.after(() => {
  app.get("/health", async (_req, reply) => {
    try {
      await pool.query("SELECT 1");
      return { ok: true, version: config.version };
    } catch {
      return reply.status(503).send({ ok: false, version: config.version, problem: "database" });
    }
  });

  // ------------------------------------------------------------ public salon

  app.get("/v1/salons/:slug", async (req) =>
    scoped(req, async (db, tenant) => {
      const branch = await mainBranch(db);
      const policy = await effectivePolicy(db);
      return {
        name: tenant.name,
        slug: tenant.slug,
        kind: tenant.kind,
        currency: tenant.currency,
        theme: tenant.theme,
        branch: { name: branch.name, address: branch.address, timezone: branch.timezone, phone: branch.phone },
        openingHours: await openingHours(db, branch.id),
        cancellation: {
          salonCutoffHours: policy["safety.salonCancelCutoffHours"],
          homeCutoffHours: policy["safety.homeCancelCutoffHours"],
          lateFee: policy["safety.lateCancelFee"],
        },
      };
    }),
  );

  app.get("/v1/salons/:slug/services", async (req) => scoped(req, async (db) => ({ services: await loadServices(db) })));

  app.get("/v1/salons/:slug/staff", async (req) =>
    scoped(req, async (db) => {
      const branch = await mainBranch(db);
      const staff = await loadStaff(db, branch.id);
      const offered = await offeredByStaff(db);
      const ratings = await db.query(
        `SELECT staff_id, count(*)::int AS n, avg(rating_service)::float AS avg FROM review WHERE status = 'visible' GROUP BY staff_id`,
      );
      const homes = await db.query("SELECT staff_id FROM home_profile WHERE enabled");
      const homeSet = new Set(homes.rows.map((r) => r.staff_id));
      return {
        staff: staff.map((s) => {
          const r = ratings.rows.find((x) => x.staff_id === s.id);
          return {
            id: s.id,
            name: s.display_name,
            bio: s.bio,
            serviceIds: [...(offered.get(s.id) ?? [])],
            homeVisits: homeSet.has(s.id),
            // Public average shows after five reviews.
            rating: r && r.n >= 5 ? { average: Math.round(r.avg * 10) / 10, count: r.n } : null,
          };
        }),
      };
    }),
  );

  app.get("/v1/salons/:slug/availability", async (req) =>
    scoped(req, async (db, tenant) => {
      const q = parse(
        z.object({
          date: z.string(),
          serviceIds: z.string().min(1),
          staff: z.string().default("any"),
          place: z.enum(["salon", "home"]).default("salon"),
          lat: z.coerce.number().optional(),
          lng: z.coerce.number().optional(),
        }),
        req.query,
      );
      const result = await availability(db, { ...q, serviceIds: q.serviceIds.split(",") }, tenant.slotRules);
      return {
        date: q.date,
        timezone: result.branch.timezone,
        currency: tenant.currency,
        options: result.options.map((o) => ({
          staffId: o.staff.id,
          staffName: o.staff.display_name,
          quote: o.quote,
          slots: o.slots.map((s) => new Date(s.start).toISOString()),
          taken: o.taken.map((t) => new Date(t).toISOString()),
        })),
        excluded: result.excluded,
      };
    }),
  );

  // ------------------------------------------------------------ customer booking

  app.post("/v1/salons/:slug/appointments", async (req, reply) => {
    const body = parse(
      z.object({
        serviceIds: z.array(z.string().uuid()).min(1).max(6),
        staff: z.union([z.literal("any"), z.string().uuid()]),
        start: z.string().datetime({ offset: true }),
        place: z.enum(["salon", "home"]).default("salon"),
        address: Address.optional(),
        idempotencyKey: z.string().min(8).max(100),
        source: z.enum(["app", "website"]).default("app"),
      }),
      req.body,
    );
    const out = await scoped(req, (db, t, a) => createHold(db, t, a, body));
    return reply.status(201).send(out);
  });

  app.get("/v1/salons/:slug/appointments/:id", async (req) =>
    scoped(req, (db, _t, a) => appointmentDto(db, parse(SlugId, req.params).id, a)),
  );
  app.post("/v1/salons/:slug/appointments/:id/confirm", async (req) =>
    scoped(req, (db, t, a) => confirm(db, t, a, parse(SlugId, req.params).id)),
  );
  app.post("/v1/salons/:slug/appointments/:id/cancel", async (req) =>
    scoped(req, (db, t, a) => cancel(db, t, a, parse(SlugId, req.params).id)),
  );
  app.post("/v1/salons/:slug/appointments/:id/review", async (req) => {
    const body = parse(
      z.object({
        ratingCut: z.number().int().min(1).max(5).optional(),
        ratingBeard: z.number().int().min(1).max(5).optional(),
        ratingService: z.number().int().min(1).max(5),
        comment: z.string().max(1000).optional(),
      }),
      req.body,
    );
    return scoped(req, (db, t, a) => review(db, t, a, parse(SlugId, req.params).id, body));
  });

  app.get("/v1/salons/:slug/me/appointments", async (req) =>
    scoped(req, async (db, _t, access) => {
      if (!access.userId) throw new AppError(401, "unauthorized", "Sign in first");
      const rows = await db.query(
        `SELECT a.id FROM appointment a JOIN customer c ON c.id = a.customer_id
          WHERE c.user_id = $1 AND a.status NOT IN ('expired') ORDER BY a.service_start DESC LIMIT 50`,
        [access.userId],
      );
      const out = [];
      for (const r of rows.rows) out.push(await appointmentDto(db, r.id, access));
      return { appointments: out };
    }),
  );

  // ------------------------------------------------------------ staff and admin

  const actions: Record<string, ChairAction> = {
    accept: "accept",
    decline: "decline",
    "check-in": "check_in",
    start: "start",
    complete: "complete",
    "no-show": "no_show",
  };
  app.post("/v1/salons/:slug/appointments/:id/:action", async (req, reply: FastifyReply) => {
    const { action } = req.params as { action: string };
    const mapped = actions[action];
    if (!mapped) return reply.status(404).send({ status: 404, code: "not_found", title: "Unknown action" });
    const body = mapped === "no_show" ? parse(z.object({ waiveFee: z.literal(true).optional() }).nullish(), req.body) : null;
    return scoped(req, (db, t, a) => chairAction(db, t, a, parse(SlugId, req.params).id, mapped, { waiveFee: body?.waiveFee }));
  });

  app.post("/v1/salons/:slug/appointments/:id/payments", async (req, reply) => {
    const body = parse(
      z.object({
        method: z.enum(["cash", "card", "transfer", "other"]),
        tipMinor: z.number().int().min(0).default(0),
        collectedBy: z.enum(["salon", "barber"]).optional(),
      }),
      req.body,
    );
    const out = await scoped(req, (db, t, a) => recordPayment(db, t, a, parse(SlugId, req.params).id, body));
    return reply.status(201).send(out);
  });

  app.post("/v1/salons/:slug/walk-ins", async (req, reply) => {
    const body = parse(
      z.object({
        staffId: z.string().uuid(),
        serviceIds: z.array(z.string().uuid()).min(1),
        name: z.string().min(1).max(80),
        phone: z.string().max(20).optional(),
      }),
      req.body,
    );
    const out = await scoped(req, (db, t, a) => walkIn(db, t, a, body));
    return reply.status(201).send(out);
  });

  app.get("/v1/salons/:slug/calendar", async (req) => {
    const q = parse(z.object({ date: z.string() }), req.query);
    return scoped(req, (db, _t, a) => calendar(db, a, q.date));
  });

  app.get("/v1/salons/:slug/policies", async (req) => scoped(req, (db, _t, a) => getPolicies(db, a)));
  app.put("/v1/salons/:slug/policies", async (req) => {
    const body = parse(z.object({ key: z.string(), value: z.unknown(), staffId: z.string().uuid().nullable().optional() }), req.body);
    return scoped(req, (db, t, a) => setPolicy(db, t, a, body));
  });

  app.get("/v1/salons/:slug/reports/income", async (req) => {
    const q = parse(z.object({ from: z.string(), to: z.string() }), req.query);
    return scoped(req, (db, _t, a) => incomeReport(db, a, q.from, q.to));
  });
  app.get("/v1/salons/:slug/ledger", async (req) => scoped(req, (db, _t, a) => ledger(db, a)));
  app.put("/v1/salons/:slug/theme", async (req) => {
    const body = parse(z.object({ base: z.string(), accent: z.string().optional(), layout: z.string().optional() }), req.body);
    return scoped(req, (db, t, a) => setTheme(db, t, a, body));
  });

  // ------------------------------------------------------------ profiles, evaluation, team, services

  app.get("/v1/salons/:slug/staff/:id", async (req) => scoped(req, (db) => staffProfile(db, (req.params as { id: string }).id)));

  app.post("/v1/salons/:slug/appointments/:id/reschedule", async (req) => {
    const body = parse(z.object({ start: z.string().datetime({ offset: true }) }), req.body);
    return scoped(req, (db, t, a) => reschedule(db, t, a, parse(SlugId, req.params).id, body));
  });

  const Range = z.object({ from: z.string(), to: z.string() });
  app.get("/v1/salons/:slug/reports/evaluation", async (req) => {
    const q = parse(Range, req.query);
    return scoped(req, (db, _t, a) => evaluation(db, a, q.from, q.to));
  });
  app.get("/v1/salons/:slug/staff/:id/earnings", async (req) => {
    const q = parse(Range, req.query);
    return scoped(req, (db, _t, a) => earnings(db, a, (req.params as { id: string }).id, q.from, q.to));
  });

  const Shift = { days: z.array(z.number().int().min(1).max(7)).min(1), from: z.string(), to: z.string() };
  app.get("/v1/salons/:slug/team", async (req) => scoped(req, (db, _t, a) => listTeam(db, a)));
  app.post("/v1/salons/:slug/team", async (req, reply) => {
    const body = parse(
      z.object({ name: z.string().min(1).max(60), phone: z.string(), commissionPercent: z.number().min(0).max(100), ...Shift, serviceIds: z.array(z.string().uuid()).optional() }),
      req.body,
    );
    return reply.status(201).send(await scoped(req, (db, t, a) => addBarber(db, t, a, body)));
  });
  app.patch("/v1/salons/:slug/team/:id", async (req) => {
    const body = parse(
      z.object({
        commissionPercent: z.number().min(0).max(100).optional(),
        active: z.boolean().optional(),
        days: Shift.days.optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        serviceIds: z.array(z.string().uuid()).optional(),
      }),
      req.body,
    );
    return scoped(req, (db, t, a) => updateBarber(db, t, a, (req.params as { id: string }).id, body));
  });

  const ServiceBody = z.object({
    name: z.string().min(1).max(60),
    kind: z.enum(["main", "addon"]),
    durationMin: z.number().int().min(5).max(480),
    priceMinor: z.number().int().min(0),
    bufferMin: z.number().int().min(0).max(120).optional(),
    bookableAlone: z.boolean().optional(),
  });
  app.get("/v1/salons/:slug/manage/services", async (req) => scoped(req, (db, _t, a) => listAllServices(db, a)));
  app.post("/v1/salons/:slug/manage/services", async (req, reply) => {
    const body = parse(ServiceBody, req.body);
    return reply.status(201).send(await scoped(req, (db, t, a) => addService(db, t, a, body)));
  });
  app.patch("/v1/salons/:slug/manage/services/:id", async (req) => {
    const body = parse(ServiceBody.partial().extend({ active: z.boolean().optional() }), req.body);
    return scoped(req, (db, _t, a) => updateService(db, a, (req.params as { id: string }).id, body));
  });

  accountRoutes(ctx);
  peopleRoutes(ctx);
  moneyRoutes(ctx);
  });

  return app;
}
