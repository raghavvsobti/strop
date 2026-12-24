import { GRANTS } from "@strop/domain";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { callerFromAuthHeader, refresh, startOtp, verifyOtp } from "../auth.js";
import { type Db, one, withTx } from "../db.js";
import { unauthorized } from "../errors.js";
import { parse, type RouteContext, SlugId } from "../http.js";
import { addAccess, listAccess, removeAccess, updateAccess } from "../services/access.js";
import { deleteAccount, myAccount, updateAccount } from "../services/account.js";
import { addTimeOff, answerTimeOff, listTimeOff, myChair, removeTimeOff, setMyHome, setMyHours } from "../services/chair.js";
import { importCustomers, listCustomers } from "../services/customers.js";
import { platformSalons, setSalonStatus } from "../services/platform.js";
import { type Caller, endSession, listSessions, logout, signOutEverywhere } from "../services/sessions.js";
import { addClosure, checkSlug, getSetup, openSalon, removeClosure, setHours, updateSetup } from "../services/setup.js";

const Name = z.string().trim().min(1).max(80);
const Money = z.number().int().min(0).max(1_000_000_000);
const Weekday = z.number().int().min(1).max(7);
const Hours = z.array(z.object({ weekday: Weekday, opens: z.string(), closes: z.string() })).max(28);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");
const Email = z.string().trim().max(200).pipe(z.email("this is not an email address"));
const Grants = z.array(z.enum(GRANTS)).max(GRANTS.length);
const Phone = z.string().transform((s) => s.replace(/[\s().-]/g, ""));

/** Contract: packages/domain/src/contract.ts, section "account". */
export function accountRoutes({ app, pool, scoped }: RouteContext): void {
  /** For routes outside a salon. Checks that the session is still signed in, so a signed-out device stops at once. */
  const signedIn = async <T>(req: FastifyRequest, fn: (db: Db, caller: Caller) => Promise<T>): Promise<T> => {
    const caller = await callerFromAuthHeader(req.headers.authorization);
    if (!caller) throw unauthorized();
    return withTx(pool, { tenantId: null, userId: caller.userId }, async (db) => {
      const live = await one(
        db,
        `SELECT 1 FROM app_user u WHERE u.id = $1 AND u.deleted_at IS NULL AND ($2::uuid IS NULL OR EXISTS (
           SELECT 1 FROM refresh_token r WHERE r.user_id = u.id AND r.session_id = $2 AND r.revoked_at IS NULL))`,
        [caller.userId, caller.sessionId],
      );
      if (!live) throw unauthorized("Sign in again");
      return fn(db, caller);
    });
  };
  const id = (req: FastifyRequest) => parse(SlugId, req.params).id;

  // ------------------------------------------------------------ sign in and out

  app.post("/v1/auth/otp/start", { config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } }, async (req) => {
    const body = parse(z.object({ phone: z.string() }), req.body);
    return startOtp(pool, body.phone);
  });
  app.post("/v1/auth/otp/verify", async (req) => {
    const body = parse(
      z.object({ phone: z.string(), code: z.string().regex(/^\d{6}$/), name: z.string().max(80).optional(), device: z.string().max(80).optional() }),
      req.body,
    );
    return verifyOtp(pool, body.phone, body.code, body.name, body.device);
  });
  app.post("/v1/auth/refresh", async (req) => {
    const body = parse(z.object({ refreshToken: z.string().min(20) }), req.body);
    return refresh(pool, body.refreshToken);
  });
  app.post("/v1/auth/logout", async (req) => {
    const token = (req.body as { refreshToken?: unknown } | null)?.refreshToken;
    return typeof token === "string" ? logout(pool, token) : { ok: true };
  });

  // ------------------------------------------------------------ my account

  app.get("/v1/me", async (req) => signedIn(req, (db, c) => myAccount(db, c.userId)));
  app.patch("/v1/me", async (req) => {
    const body = parse(
      z.object({
        name: Name.optional(),
        email: z.union([Email, z.literal(""), z.null()]).optional(),
        language: z.enum(["en", "ar"]).optional(),
        notify: z.object({ dayBefore: z.boolean(), twoHours: z.boolean(), late: z.boolean(), rate: z.boolean(), news: z.boolean() }).partial().optional(),
      }),
      req.body,
    );
    return signedIn(req, (db, c) => updateAccount(db, c.userId, body));
  });
  app.delete("/v1/me", async (req) => {
    const body = parse(z.object({ confirmName: z.string().max(200) }), req.body);
    return signedIn(req, (db, c) => deleteAccount(db, c.userId, body.confirmName));
  });
  app.get("/v1/me/sessions", async (req) => signedIn(req, listSessions));
  app.delete("/v1/me/sessions/:id", async (req) => {
    const p = parse(z.object({ id: z.string().uuid() }), req.params);
    return signedIn(req, (db, c) => endSession(db, c, p.id));
  });
  app.post("/v1/me/sign-out-everywhere", async (req) => signedIn(req, signOutEverywhere));

  // ------------------------------------------------------------ open a salon

  app.get("/v1/slugs/:slug", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (req) => {
    const p = parse(z.object({ slug: z.string().max(100) }), req.params);
    return withTx(pool, { tenantId: null, userId: null }, (db) => checkSlug(db, p.slug));
  });
  app.post("/v1/salons", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } } }, async (req, reply) => {
    const body = parse(
      z.object({
        kind: z.enum(["salon", "solo"]),
        name: z.string().trim().min(2).max(80),
        slug: z.string().max(41),
        address: z.string().trim().max(200),
        phone: z.string().trim().max(20).optional(),
        timezone: z.string().max(60),
        currency: z.string().length(3),
        alsoBarber: z.boolean(),
        hours: Hours.min(1, "pick at least one open day"),
        services: z
          .array(z.object({ name: z.string().trim().min(1).max(60), kind: z.enum(["main", "addon"]), durationMin: z.number().int().min(5).max(480), priceMinor: Money }))
          .max(100),
      }),
      req.body,
    );
    return reply.status(201).send(await signedIn(req, (db, c) => openSalon(db, c.userId, body)));
  });

  // ------------------------------------------------------------ setup

  app.get("/v1/salons/:slug/setup", async (req) => scoped(req, getSetup));
  app.patch("/v1/salons/:slug/setup", async (req) => {
    const body = parse(
      z.object({
        name: z.string().trim().min(2).max(80).optional(),
        address: z.string().trim().max(200).optional(),
        phone: z.string().trim().max(20).optional(),
        cashFloatMinor: Money.optional(),
        tax: z.object({ label: z.string().trim().max(20), bps: z.number().int().min(0).max(5_000), number: z.string().trim().max(40) }).partial().optional(),
      }),
      req.body,
    );
    return scoped(req, (db, t, a) => updateSetup(db, t, a, body));
  });
  app.put("/v1/salons/:slug/setup/hours", async (req) => {
    const body = parse(z.object({ hours: Hours }), req.body);
    return scoped(req, (db, t, a) => setHours(db, t, a, body.hours));
  });
  app.post("/v1/salons/:slug/closures", async (req, reply) => {
    const body = parse(z.object({ from: Day, to: Day, reason: z.string().trim().max(200).default("") }), req.body);
    return reply.status(201).send(await scoped(req, (db, t, a) => addClosure(db, t, a, body)));
  });
  app.delete("/v1/salons/:slug/closures/:id", async (req) => scoped(req, (db, t, a) => removeClosure(db, t, a, id(req))));

  // ------------------------------------------------------------ my chair and time off

  app.get("/v1/salons/:slug/my-chair", async (req) => scoped(req, (db, _t, a) => myChair(db, a)));
  app.put("/v1/salons/:slug/my-chair/hours", async (req) => {
    const body = parse(z.object({ hours: z.array(z.object({ weekday: Weekday, from: z.string(), to: z.string() })).max(28) }), req.body);
    return scoped(req, (db, t, a) => setMyHours(db, t, a, body.hours));
  });
  app.put("/v1/salons/:slug/my-chair/home", async (req) => {
    const body = parse(
      z.object({
        enabled: z.boolean(),
        radiusKm: z.number().min(0.1).max(200),
        calloutFeeMinor: Money,
        minOrderMinor: Money,
        travelMin: z.number().int().min(0).max(240),
        autoAccept: z.boolean(),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        hours: Hours,
      }),
      req.body,
    );
    return scoped(req, (db, t, a) => setMyHome(db, t, a, body));
  });

  const When = z.union([Day, z.string().datetime({ offset: true })]);
  app.get("/v1/salons/:slug/time-off", async (req) => scoped(req, (db, _t, a) => listTimeOff(db, a)));
  app.post("/v1/salons/:slug/time-off", async (req, reply) => {
    const body = parse(
      z.object({ from: When, to: When, kind: z.enum(["break", "leave", "other"]), reason: z.string().trim().max(200).default(""), staffId: z.string().uuid().optional() }),
      req.body,
    );
    return reply.status(201).send(await scoped(req, (db, t, a) => addTimeOff(db, t, a, body)));
  });
  app.post("/v1/salons/:slug/time-off/:id/approve", async (req) => scoped(req, (db, _t, a) => answerTimeOff(db, a, id(req), "approved")));
  app.post("/v1/salons/:slug/time-off/:id/reject", async (req) => scoped(req, (db, _t, a) => answerTimeOff(db, a, id(req), "rejected")));
  app.delete("/v1/salons/:slug/time-off/:id", async (req) => scoped(req, (db, _t, a) => removeTimeOff(db, a, id(req))));

  // ------------------------------------------------------------ who can do what

  app.get("/v1/salons/:slug/access", async (req) => scoped(req, (db, _t, a) => listAccess(db, a)));
  app.post("/v1/salons/:slug/access", async (req, reply) => {
    const body = parse(z.object({ name: Name, phone: Phone, role: z.enum(["admin", "desk"]), grants: Grants.default([]) }), req.body);
    return reply.status(201).send(await scoped(req, (db, t, a) => addAccess(db, t, a, body)));
  });
  app.patch("/v1/salons/:slug/access/:id", async (req) => {
    const body = parse(z.object({ role: z.enum(["admin", "desk"]).optional(), grants: Grants.optional() }), req.body);
    return scoped(req, (db, _t, a) => updateAccess(db, a, id(req), body));
  });
  app.delete("/v1/salons/:slug/access/:id", async (req) => scoped(req, (db, _t, a) => removeAccess(db, a, id(req))));

  // ------------------------------------------------------------ customers

  app.get("/v1/salons/:slug/customers", async (req) => {
    const q = parse(z.object({ q: z.string().max(80).default(""), limit: z.coerce.number().int().min(1).max(200).default(50) }), req.query);
    return scoped(req, (db, _t, a) => listCustomers(db, a, q.q, q.limit));
  });
  app.post("/v1/salons/:slug/customers/import", async (req) => {
    // Loose on purpose: a bad row comes back with a reason instead of stopping the whole file.
    const Row = z.object({ name: z.unknown(), phone: z.unknown() }).partial().catch({});
    const body = parse(z.object({ rows: z.array(Row).min(1).max(2000, "send up to 2000 rows at a time") }), req.body);
    return scoped(req, (db, t, a) => importCustomers(db, t, a, body.rows));
  });

  // ------------------------------------------------------------ platform

  app.get("/v1/platform/salons", async (req) => signedIn(req, (db, c) => platformSalons(db, c.userId)));
  app.post("/v1/platform/salons/:slug/status", async (req) => {
    const p = parse(z.object({ slug: z.string().max(41) }), req.params);
    const body = parse(z.object({ status: z.enum(["active", "suspended"]) }), req.body);
    return signedIn(req, (db, c) => setSalonStatus(db, c.userId, p.slug, body.status));
  });
}
