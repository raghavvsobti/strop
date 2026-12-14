import pg from "pg";
import { config } from "./config.js";

// Return bigint money columns as numbers. Amounts stay far below 2^53 minor units.
pg.types.setTypeParser(20, (v) => Number(v));
// Keep DATE columns as "YYYY-MM-DD" strings rather than local Date objects.
pg.types.setTypeParser(1082, (v) => v);

export type Db = pg.PoolClient;

export function createPool(url = config.databaseUrl): pg.Pool {
  return new pg.Pool({ connectionString: url, max: 10 });
}

export interface TxContext {
  tenantId: string | null;
  userId: string | null;
}

/**
 * Run `fn` in one transaction with the tenant and user set for row level security.
 * Settings are transaction-local, so a pooled connection never leaks a tenant.
 */
export async function withTx<T>(pool: pg.Pool, ctx: TxContext, fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [
      ctx.tenantId ?? "",
      ctx.userId ?? "",
    ]);
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function one<T = Record<string, unknown>>(db: Db, sql: string, params: unknown[] = []): Promise<T | null> {
  const r = await db.query(sql, params);
  return (r.rows[0] as T) ?? null;
}

export async function many<T = Record<string, unknown>>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const r = await db.query(sql, params);
  return r.rows as T[];
}
