// STUDENT NAME, STUDENT NUMBER
import { createApp } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { createDb, migrate } from "./db.ts";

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

Deno.serve({ port: config.PORT }, createApp(db, { config }).fetch);
