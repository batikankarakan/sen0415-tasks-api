// STUDENT NAME, STUDENT NUMBER
import { createApp } from "../src/app.ts";
import { testConfig } from "../src/config.ts";
import { createDb, type Db, type DbOptions, migrate } from "../src/db.ts";
import { Hub } from "../src/live.ts";

export type FreshOptions = DbOptions & { config?: Record<string, string> };

/**
 * Every test gets a fresh, empty database in its own temporary file.
 * (An in-memory database loses its tables after a transaction with libSQL,
 * so a temporary file is the safe choice.)
 * The returned app carries what the test may want to look at: the database and the
 * log lines it wrote.
 */
export async function freshApp(options: FreshOptions = {}) {
  const file = await Deno.makeTempFile({ suffix: ".db" });
  const db = await createDb(`file:${file}`, { poolSize: 2, ...options });
  await migrate(db);
  const uploadDir = await Deno.makeTempDir();
  const config = testConfig({ UPLOAD_DIR: uploadDir, ...options.config });
  const kv = await Deno.openKv(":memory:"); // a new, empty KV per test
  const hub = new Hub();
  const logs: string[] = [];
  const app = createApp(db, { config, kv, hub, log: (line) => logs.push(line) });
  return Object.assign(app, { db, kv, hub, logs, config, file });
}

export type App = Awaited<ReturnType<typeof freshApp>>;
export type { Db };

/** Send a JSON request, optionally with a bearer token. */
export function send(
  app: App,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  return app.request(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Register a user, log in and return the token. */
export async function login(app: App, email: string, password = "secret123") {
  await send(app, "POST", "/auth/register", { email, password });
  const res = await send(app, "POST", "/auth/login", { email, password });
  const { token } = await res.json();
  return token as string;
}

/** Create a task for the given token and return it. */
export async function makeTask(app: App, token: string, body: Record<string, unknown>) {
  const res = await send(app, "POST", "/api/tasks", body, token);
  return (await res.json()) as { id: number; title: string; status: string };
}

/** The error body without the request id, which is different on every response. */
export async function errorOf(res: Response) {
  const { requestId: _, ...rest } = await res.json();
  return rest;
}
