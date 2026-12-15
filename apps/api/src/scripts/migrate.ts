import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { config } from "../config.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../migrations");

/** Apply pending SQL migrations in file name order, each in its own transaction. */
export async function migrate(url = config.databaseOwnerUrl, log = console.log): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("CREATE TABLE IF NOT EXISTS schema_migration (name text PRIMARY KEY, at timestamptz DEFAULT now())");
    const done = new Set((await client.query("SELECT name FROM schema_migration")).rows.map((r) => r.name as string));
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = await readFile(join(dir, f), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migration (name) VALUES ($1)", [f]);
        await client.query("COMMIT");
        log(`applied ${f}`);
      } catch (e) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
      }
    }
    // The API's login. Its password comes from the environment, never from a migration file.
    const appPassword = process.env.DATABASE_APP_PASSWORD;
    if (appPassword) {
      if (appPassword.length < 16) throw new Error("DATABASE_APP_PASSWORD must be at least 16 characters");
      await client.query(`ALTER ROLE strop_app WITH LOGIN PASSWORD ${client.escapeLiteral(appPassword)}`);
      log("strop_app can log in");
    } else {
      const r = await client.query("SELECT rolcanlogin FROM pg_roles WHERE rolname = 'strop_app'");
      if (!r.rows[0]?.rolcanlogin) log("warning: DATABASE_APP_PASSWORD is not set, so the API cannot log in yet");
    }
  } finally {
    await client.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  migrate().then(
    () => process.exit(0),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
