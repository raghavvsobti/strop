import pg from "pg";

/**
 * Runs before each test file: the file gets its own copy of the seeded database,
 * so files never see each other's bookings and the order they run in means nothing.
 */
const base = process.env.TEST_DB_BASE ?? process.env.TEST_DB_NAME!;
process.env.TEST_DB_BASE = base;
const name = `${base}_w${process.env.VITEST_POOL_ID ?? "1"}`;
const admin = new pg.Client({ connectionString: process.env.TEST_DB_ADMIN });
await admin.connect();
// Only one copy at a time: a template must have no other session.
await admin.query("SELECT pg_advisory_lock(hashtext($1))", [base]);
await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${name} TEMPLATE ${base} OWNER strop_owner`);
await admin.end();
const swap = (url: string) => {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
};
process.env.DATABASE_URL = swap(process.env.DATABASE_URL!);
process.env.DATABASE_OWNER_URL = swap(process.env.DATABASE_OWNER_URL!);
process.env.TEST_DB_NAME = name;
