// STUDENT NAME, STUDENT NUMBER
import { type Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { and, count, desc, eq, type SQL } from "drizzle-orm";
import type { Db } from "./db.ts";
import { TASK_PRIORITIES, TASK_STATUSES, tasks, users } from "./schema.ts";
import {
  checkPassword,
  createSession,
  type Env,
  hashPassword,
  requireAuth,
} from "./auth.ts";

// ---------- Zod schemas: every body, query string and path id goes through one ----------

const Credentials = z.object({
  // Emails are compared case-insensitively: "A@x.com" and "a@x.com" are one account.
  email: z.email().trim().toLowerCase(),
  password: z.string().min(8, "password must have at least 8 characters").max(72),
});

// POST and PUT share this shape. PUT replaces the task, so missing optional fields
// fall back to their defaults, exactly as on create.
const TaskBody = z.object({
  title: z.string().trim().min(1, "title is required").max(100),
  status: z.enum(TASK_STATUSES).default("todo"),
  priority: z.enum(TASK_PRIORITIES).default("medium"),
  notes: z.string().max(500).nullable().default(null),
  dueDate: z.iso.date().nullable().default(null),
});

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(TASK_STATUSES).optional(),
});

const IdParam = z.coerce.number().int().positive();

// ---------- the one error shape: { error, issues } ----------

type Issue = { path: PropertyKey[]; message: string };

function fail(
  c: Context,
  status: ContentfulStatusCode,
  error: string,
  issues: Issue[] = [],
) {
  return c.json(
    { error, issues: issues.map(({ path, message }) => ({ path, message })) },
    status,
  );
}

const invalid = (c: Context, error: z.ZodError) =>
  fail(c, 400, "validation failed", error.issues);

/** Read a JSON body. Broken JSON becomes a validation issue instead of a 500. */
async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined; // Zod then reports "expected object, received undefined"
  }
}

/** Build the whole application around a database, so tests can give it their own. */
export function createApp(database: Db) {
  const { db } = database;
  const app = new Hono<Env>();

  app.get("/health", (c) => c.json({ ok: true }));

  // ---------- auth ----------

  app.post("/auth/register", async (c) => {
    const parsed = Credentials.safeParse(await readJson(c));
    if (!parsed.success) return invalid(c, parsed.error);
    const { email, password } = parsed.data;

    const [taken] = await db.select({ id: users.id }).from(users).where(
      eq(users.email, email),
    );
    if (taken) {
      return fail(c, 409, "email already registered", [{
        path: ["email"],
        message: "taken",
      }]);
    }

    const [user] = await db.insert(users)
      .values({ email, passwordHash: await hashPassword(password) })
      .returning({ id: users.id, email: users.email, createdAt: users.createdAt });
    return c.json(user, 201);
  });

  app.post("/auth/login", async (c) => {
    const parsed = Credentials.safeParse(await readJson(c));
    if (!parsed.success) return invalid(c, parsed.error);
    const { email, password } = parsed.data;

    const [user] = await db.select().from(users).where(eq(users.email, email));
    // Same answer for "no such user" and "wrong password": nobody learns which emails exist.
    if (!user || !(await checkPassword(password, user.passwordHash))) {
      return fail(c, 401, "wrong email or password");
    }
    return c.json({ token: await createSession(database, user.id) });
  });

  // ---------- tasks (all behind the login) ----------

  app.use("/api/*", requireAuth(database));

  /** The owner filter. Every task query goes through this, so no query can forget it. */
  const own = (userId: number, ...more: (SQL | undefined)[]) =>
    and(eq(tasks.userId, userId), ...more);

  /** The :id from the path, or null. A malformed id is treated like an unknown one. */
  const taskId = (c: Context<Env>) => {
    const parsed = IdParam.safeParse(c.req.param("id"));
    return parsed.success ? parsed.data : null;
  };

  app.get("/api/tasks", async (c) => {
    const parsed = ListQuery.safeParse(c.req.query());
    if (!parsed.success) return invalid(c, parsed.error);
    const { page, limit, status } = parsed.data;

    const where = own(c.get("userId"), status ? eq(tasks.status, status) : undefined);
    const [items, [{ total }]] = await Promise.all([
      db.select().from(tasks).where(where)
        .orderBy(desc(tasks.createdAt), desc(tasks.id))
        .limit(limit).offset((page - 1) * limit),
      db.select({ total: count() }).from(tasks).where(where),
    ]);
    return c.json({ items, page, limit, total });
  });

  app.post("/api/tasks", async (c) => {
    const parsed = TaskBody.safeParse(await readJson(c));
    if (!parsed.success) return invalid(c, parsed.error);

    const [task] = await db.insert(tasks)
      .values({ ...parsed.data, userId: c.get("userId") })
      .returning();
    return c.json(task, 201);
  });

  app.get("/api/tasks/:id", async (c) => {
    const id = taskId(c);
    if (id === null) return fail(c, 404, "task not found");

    const [task] = await db.select().from(tasks).where(
      own(c.get("userId"), eq(tasks.id, id)),
    );
    return task ? c.json(task) : fail(c, 404, "task not found");
  });

  app.put("/api/tasks/:id", async (c) => {
    const id = taskId(c);
    if (id === null) return fail(c, 404, "task not found");
    const parsed = TaskBody.safeParse(await readJson(c));
    if (!parsed.success) return invalid(c, parsed.error);

    const [task] = await db.update(tasks).set(parsed.data)
      .where(own(c.get("userId"), eq(tasks.id, id)))
      .returning();
    return task ? c.json(task) : fail(c, 404, "task not found");
  });

  app.delete("/api/tasks/:id", async (c) => {
    const id = taskId(c);
    if (id === null) return fail(c, 404, "task not found");

    const deleted = await db.delete(tasks)
      .where(own(c.get("userId"), eq(tasks.id, id)))
      .returning({ id: tasks.id });
    return deleted.length ? c.json({ ok: true }) : fail(c, 404, "task not found");
  });

  // ---------- failures that no route handled ----------

  app.notFound((c) => fail(c, 404, "not found"));

  app.onError((err, c) => {
    console.error(err); // the details stay in the server log
    return fail(c, 500, "internal error");
  });

  return app;
}
