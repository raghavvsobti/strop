import pg from "pg";

/**
 * Fresh test database for every run, owned by a non-superuser with CREATEROLE,
 * which is what managed PostgreSQL gives you. Migrations and seed run as that owner.
 */
export default async function setup() {
  const adminUrl = process.env.TEST_DB_ADMIN!;
  const name = process.env.TEST_DB_NAME!;
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error("TEST_DB_NAME: letters, numbers and _ only");
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  const owner = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = 'strop_owner'");
  if (owner.rowCount === 0) {
    await admin.query("CREATE ROLE strop_owner LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS PASSWORD 'test-owner-password'");
  }
  // Roles live across the whole server. If an earlier local setup created them as a
  // superuser, let the owner manage them, as it would after creating them itself.
  for (const role of ["strop_app", "strop_definer"]) {
    const r = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
    if (r.rowCount) await admin.query(`GRANT ${role} TO strop_owner WITH ADMIN OPTION, INHERIT FALSE, SET TRUE`);
  }
  await admin.query(`CREATE DATABASE ${name} OWNER strop_owner`);
  await admin.end();

  const ownerUrl = process.env.DATABASE_OWNER_URL!;
  const { migrate } = await import("../src/scripts/migrate.js");
  const { seed } = await import("../src/scripts/seed.js");
  await migrate(ownerUrl, () => {});
  await seed(ownerUrl, { history: true });

  return async () => {
    const end = new pg.Client({ connectionString: adminUrl });
    await end.connect();
    const left = await end.query("SELECT datname FROM pg_database WHERE datname ~ $1", [`^${name}_w[0-9]+$`]);
    for (const r of left.rows) await end.query(`DROP DATABASE IF EXISTS ${r.datname} WITH (FORCE)`);
    await end.end();
  };
}
