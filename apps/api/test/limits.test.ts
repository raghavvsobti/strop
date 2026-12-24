import { afterAll, beforeAll, expect, test } from "vitest";
import pg from "pg";
import { buildServer } from "../src/server.js";

/** Rate limits are off in the other tests. Here they run as in production. */
const pool = new pg.Pool({ connectionString: "postgresql://nobody@localhost:1/none" });
let app: ReturnType<typeof buildServer>;
beforeAll(async () => {
  app = buildServer(pool, { limits: true });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

test("sign-in codes stop after ten asks from one address", async () => {
  const codes: number[] = [];
  for (let i = 0; i < 12; i++) codes.push((await app.inject({ method: "POST", url: "/v1/auth/otp/start", payload: { phone: "bad" } })).statusCode);
  expect(codes.slice(0, 10).every((c) => c === 400)).toBe(true);
  expect(codes.slice(10)).toEqual([429, 429]);
});

test("a forged x-forwarded-for does not buy a fresh allowance", async () => {
  const r = await app.inject({ method: "POST", url: "/v1/auth/otp/start", payload: { phone: "bad" }, headers: { "x-forwarded-for": "9.9.9.9", "cf-connecting-ip": "8.8.8.8" } });
  expect(r.statusCode).toBe(429);
});

test("other routes are limited too, further out", async () => {
  const r = await app.inject({ url: "/v1/nothing" });
  expect(r.statusCode).toBe(404);
  const s = await app.inject({ url: "/v1/slugs/x" });
  expect(s.headers["x-ratelimit-limit"]).toBeDefined();
});
