// STUDENT NAME, STUDENT NUMBER
import { createApp } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { createDb, migrate } from "./db.ts";
import { purgeOldDone } from "./jobs.ts";

let config;
try {
  config = loadConfig(Deno.env.toObject());
} catch (err) {
  if (!(err instanceof ConfigError)) throw err;
  console.error(err.message); // stop at start-up with a clear message
  Deno.exit(1);
}

const db = await createDb(config.DATABASE_URL, {
  authToken: config.DATABASE_AUTH_TOKEN,
  poolSize: config.DB_POOL_SIZE,
});
await migrate(db);
const kv = await Deno.openKv(config.KV_PATH);

// Bonus 14: every night at 03:00 (PURGE_CRON), remove tasks done more than 30 days ago.
const { UPLOAD_DIR, PURGE_CRON } = config;
Deno.cron("purge old done tasks", PURGE_CRON, async () => {
  const removed = await purgeOldDone(db, 30, UPLOAD_DIR);
  console.log(JSON.stringify({ time: new Date().toISOString(), job: "purge", removed }));
});

console.log(
  JSON.stringify({ env: config.APP_ENV, port: config.PORT, pool: config.DB_POOL_SIZE }),
);
Deno.serve({ port: config.PORT }, createApp(db, { config, kv }).fetch);
