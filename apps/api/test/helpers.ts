import { DateTime } from "luxon";
import pg from "pg";
import { createPool } from "../src/db.js";
import { DEMO } from "../src/scripts/seed.js";
import { buildServer } from "../src/server.js";

export const pool = createPool(process.env.DATABASE_URL);
/** Superuser connection, for test checks that look past row level security. */
export const admin = new pg.Pool({ connectionString: process.env.TEST_DB_ADMIN!.replace(/\/postgres(\?|$)/, `/${process.env.TEST_DB_NAME}$1`) });
export const app = buildServer(pool);
export { DEMO };

export type Res = { status: number; body: any };

export async function call(method: string, url: string, token?: string, payload?: unknown): Promise<Res> {
  const r = await app.inject({
    method: method as "GET",
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    payload: payload as object,
  });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
}

const tokens = new Map<string, string>();
export async function login(phone: string): Promise<string> {
  if (tokens.has(phone)) return tokens.get(phone)!;
  const start = await call("POST", "/v1/auth/otp/start", undefined, { phone });
  const verify = await call("POST", "/v1/auth/otp/verify", undefined, { phone, code: start.body.devCode });
  if (verify.status !== 200) throw new Error(`login failed: ${JSON.stringify(verify.body)}`);
  tokens.set(phone, verify.body.accessToken);
  return verify.body.accessToken;
}

/** The next given weekday (1 = Monday) at least `minDays` ahead, in the shop's zone. */
export function nextWeekday(weekday: number, minDays = 2): string {
  let d = DateTime.now().setZone(DEMO.zone).startOf("day").plus({ days: minDays });
  while (d.weekday !== weekday) d = d.plus({ days: 1 });
  return d.toISODate()!;
}

export async function ids() {
  const r = await admin.query(`
    SELECT s.display_name, s.id, t.slug::text AS slug FROM staff s JOIN tenant t ON t.id = s.tenant_id`);
  const staff: Record<string, string> = {};
  for (const row of r.rows) staff[`${row.slug}:${row.display_name}`] = row.id;
  const sv = await admin.query(`SELECT s.name, s.id, t.slug::text AS slug FROM service s JOIN tenant t ON t.id = s.tenant_id`);
  const services: Record<string, string> = {};
  for (const row of sv.rows) services[`${row.slug}:${row.name}`] = row.id;
  return { staff, services };
}

let n = 0;
export const key = () => `test-key-${Date.now()}-${n++}`;
