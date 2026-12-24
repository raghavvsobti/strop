import { checkProductionConfig, config } from "./config.js";

const problems = checkProductionConfig();
if (problems.length) {
  console.error("Strop API cannot start:\n- " + problems.join("\n- "));
  process.exit(1);
}
import { createPool } from "./db.js";
import { buildServer } from "./server.js";
import { startTexts } from "./services/reminders.js";

const pool = createPool();
const app = buildServer(pool);

// Housekeeping: release stale holds and unanswered home requests every minute.
const timer = setInterval(() => {
  pool.query("SELECT expire_stale(NULL)").catch((e) => app.log.error(e));
}, 60_000);
const stopTexts = startTexts(pool, (e) => app.log.error(e));

app.listen({ port: config.port, host: "0.0.0.0" }).then((addr) => {
  console.log(`Strop API listening on ${addr}`);
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    clearInterval(timer);
    await app.close();
    await stopTexts();
    await pool.end();
    process.exit(0);
  });
}
