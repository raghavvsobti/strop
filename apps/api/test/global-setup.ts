import pg from "pg";

/** Fresh test database for every run: drop, create, migrate, seed. */
export default async function setup() {
  const ownerUrl = process.env.TEST_DB_BASE ?? "postgres://postgres@/strop_test?host=/tmp";
  const admin = new pg.Client({ connectionString: ownerUrl.replace("/strop_test", "/postgres") });
  await admin.connect();
  await admin.query("DROP DATABASE IF EXISTS strop_test WITH (FORCE)");
  await admin.query("CREATE DATABASE strop_test");
  await admin.end();
  process.env.DATABASE_OWNER_URL = ownerUrl;
  const { migrate } = await import("../src/scripts/migrate.js");
  const { seed } = await import("../src/scripts/seed.js");
  await migrate(ownerUrl, () => {});
  await seed(ownerUrl, { history: true });
}
