// STUDENT NAME, STUDENT NUMBER
// Bonus 11: health, readiness and configuration.
import { assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { ConfigError, loadConfig } from "../src/config.ts";
import { freshApp } from "./helpers.ts";

Deno.test("GET /healthz is 200 and /readyz is 200 while the database answers", async () => {
  const app = await freshApp();
  assertEquals((await app.request("/healthz")).status, 200);
  const ready = await app.request("/readyz");
  assertEquals(ready.status, 200);
  assertEquals((await ready.json()).ready, true);
});

Deno.test("GET /readyz is 503 when the database is gone", async () => {
  const app = await freshApp();
  app.db.close();
  const res = await app.request("/readyz");
  assertEquals(res.status, 503);
  assertEquals(await res.json(), { ready: false });
});

Deno.test("defaults apply when nothing is set, and an empty value counts as unset", () => {
  const cfg = loadConfig({ PORT: "" });
  assertEquals(cfg.PORT, 8000);
  assertEquals(cfg.APP_ENV, "development");
  assertEquals(cfg.DATABASE_URL, "file:./tasks.db");
});

Deno.test("a bad value is refused with a message that names the variable", () => {
  const err = assertThrows(
    () => loadConfig({ PORT: "eighty", DATABASE_URL: "postgres://x" }),
    ConfigError,
  );
  assertStringIncludes(err.message, "PORT");
  assertStringIncludes(err.message, "DATABASE_URL");
});

Deno.test("production refuses the default dev secret and a short one", () => {
  assertThrows(() => loadConfig({ APP_ENV: "production" }), ConfigError, "JWT_SECRET");
  assertThrows(
    () => loadConfig({ APP_ENV: "production", JWT_SECRET: "short-secret" }),
    ConfigError,
    "JWT_SECRET",
  );
  const ok = loadConfig({ APP_ENV: "production", JWT_SECRET: "x".repeat(32) });
  assertEquals(ok.APP_ENV, "production");
});
