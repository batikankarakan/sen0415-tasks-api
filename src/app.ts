// STUDENT NAME, STUDENT NUMBER
import { OpenAPIHono, type z } from "@hono/zod-openapi";
import type { Task } from "./schemas.ts";
import { swaggerUI } from "@hono/swagger-ui";
import { HTTPException } from "hono/http-exception";
import { type Env, requireAuth } from "./auth.ts";
import type { Config } from "./config.ts";
import type { Db } from "./db.ts";
import { fail } from "./http.ts";
import { authRoutes } from "./routes/auth.ts";
import { taskRoutes } from "./routes/tasks.ts";
import { adminRoutes } from "./routes/admin.ts";
import { attachmentRoutes } from "./routes/attachments.ts";
import { wsRoutes } from "./routes/ws.ts";
import { TaskCache } from "./cache.ts";
import { LoginLimiter } from "./ratelimit.ts";
import { Hub } from "./live.ts";

export type AppDeps = {
  config: Config;
  /** Deno KV for the login counters (Bonus 15) and the task cache (Bonus 16). */
  kv: Deno.Kv;
  /** The open WebSockets (Bonus 13). main.ts and the tests may share one. */
  hub?: Hub;
  /** Where one JSON line per request goes (Bonus 10). Tests pass a collector. */
  log?: (line: string) => void;
};

/** Everything a route needs, built once per app. */
export type Services = {
  db: Db;
  config: Config;
  cache: TaskCache<z.infer<typeof Task>>;
  limiter: LoginLimiter;
  hub: Hub;
};

/** Build the whole application around a database, so tests can give it their own. */
export function createApp(database: Db, deps: AppDeps) {
  const log = deps.log ?? console.log;
  const services: Services = {
    db: database,
    config: deps.config,
    cache: new TaskCache(deps.kv),
    limiter: new LoginLimiter(deps.kv),
    hub: deps.hub ?? new Hub(),
  };
  const app = new OpenAPIHono<Env>({
    // A failed Zod check becomes the one error shape. A malformed path id is answered
    // like an unknown id (404): no task can have the id "abc".
    defaultHook: (result, c) => {
      if (result.success) return;
      if (result.target === "param") return fail(c, 404, "task not found");
      return fail(c, 400, "validation failed", result.error.issues);
    },
  });

  // Bonus 10: a request id on every response and one JSON log line per request.
  app.use("*", async (c, next) => {
    const requestId = crypto.randomUUID();
    const start = performance.now();
    c.set("requestId", requestId);
    await next();
    c.header("x-request-id", requestId);
    // Only the path: a query string could carry a token (the WebSocket one does).
    log(JSON.stringify({
      time: new Date().toISOString(),
      requestId,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms: Math.round(performance.now() - start),
      userId: c.get("userId") ?? null,
    }));
  });

  app.get("/health", (c) => c.json({ ok: true }));

  // Bonus 11: liveness (is the process up?) and readiness (can it serve requests?).
  app.get("/healthz", (c) => c.json({ ok: true }));
  app.get("/readyz", async (c) => {
    try {
      await database.use(({ client }) => client.execute("SELECT 1"));
      return c.json({ ready: true, pool: database.pool.stats() });
    } catch {
      return c.json({ ready: false }, 503);
    }
  });

  authRoutes(app, services);
  wsRoutes(app, services);

  app.use("/api/*", requireAuth(deps.config.JWT_SECRET));
  taskRoutes(app, services);
  attachmentRoutes(app, services);
  adminRoutes(app, services);

  // Bonus 8: the OpenAPI document is generated from the same Zod schemas.
  app.openAPIRegistry.registerComponent("securitySchemes", "Bearer", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
  });
  app.doc("/openapi.json", {
    openapi: "3.0.0",
    info: { title: "Tasks API", version: "1.0.0" },
  });
  app.get("/docs", swaggerUI({ url: "/openapi.json", persistAuthorization: true }));

  app.notFound((c) => fail(c, 404, "not found"));

  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      // Thrown by Hono itself, e.g. malformed JSON (400) or a wrong content-type (415).
      const error = err.status === 400 ? "validation failed" : err.message.toLowerCase();
      return fail(c, err.status, error, [{ path: [], message: err.message }]);
    }
    // The details stay in the server log, the client gets the request id to quote.
    log(JSON.stringify({
      level: "error",
      requestId: c.get("requestId"),
      message: String(err),
      stack: err instanceof Error ? err.stack : undefined,
    }));
    return fail(c, 500, "internal error");
  });

  return app;
}
