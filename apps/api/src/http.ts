import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { userFromAuthHeader } from "./auth.js";
import { type Access, loadAccess, loadTenant, type Tenant } from "./context.js";
import { type Db, withTx } from "./db.js";
import { badRequest } from "./errors.js";

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const r = schema.safeParse(value);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw badRequest("invalid_request", `${issue?.path.join(".") || "request"}: ${issue?.message ?? "invalid"}`, r.error.issues);
  }
  return r.data;
}

export const Slug = z.object({ slug: z.string().min(2).max(41) });
export const SlugId = Slug.extend({ id: z.string().uuid() });

export type Scoped = <T>(req: FastifyRequest, fn: (db: Db, tenant: Tenant, access: Access) => Promise<T>) => Promise<T>;

/** Run a tenant-scoped handler: tenant from slug, user from token, access from membership. */
export function makeScoped(pool: pg.Pool): Scoped {
  return async (req, fn) => {
    const { slug } = parse(Slug, req.params);
    const tenant = await loadTenant(pool, slug);
    const userId = await userFromAuthHeader(req.headers.authorization);
    return withTx(pool, { tenantId: tenant.id, userId }, async (db) => fn(db, tenant, await loadAccess(db, userId)));
  };
}

export interface RouteContext {
  app: FastifyInstance;
  pool: pg.Pool;
  scoped: Scoped;
}
