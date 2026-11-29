// STUDENT NAME, STUDENT NUMBER
import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { count, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Env } from "../auth.ts";
import type { Services } from "../app.ts";
import { errors, fail } from "../http.ts";
import { live, own, publicTask } from "../queries.ts";
import { summary } from "../reports.ts";
import { tasks } from "../schema.ts";
import {
  IdParams,
  json,
  jsonBody,
  ListQuery,
  Ok,
  Summary,
  Task,
  TaskBody,
  TaskPage,
} from "../schemas.ts";

const security = [{ Bearer: [] }];
const tags = ["tasks"];

const list = createRoute({
  method: "get",
  path: "/api/tasks",
  tags,
  security,
  summary: "One page of my tasks, newest first",
  request: { query: ListQuery },
  responses: { 200: json(TaskPage, "one page"), ...errors(400, 401) },
});

const create = createRoute({
  method: "post",
  path: "/api/tasks",
  tags,
  security,
  summary: "Create a task",
  request: { body: jsonBody(TaskBody) },
  responses: { 201: json(Task, "the new task"), ...errors(400, 401) },
});

const read = createRoute({
  method: "get",
  path: "/api/tasks/{id}",
  tags,
  security,
  summary: "One of my tasks (cached for 60 seconds)",
  request: { params: IdParams },
  responses: { 200: json(Task, "the task"), ...errors(401, 404) },
});

const update = createRoute({
  method: "put",
  path: "/api/tasks/{id}",
  tags,
  security,
  summary: "Replace one of my tasks",
  request: { params: IdParams, body: jsonBody(TaskBody) },
  responses: { 200: json(Task, "the updated task"), ...errors(400, 401, 404) },
});

const remove = createRoute({
  method: "delete",
  path: "/api/tasks/{id}",
  tags,
  security,
  summary: "Delete one of my tasks (soft delete: it can be restored)",
  request: { params: IdParams },
  responses: { 200: json(Ok, "deleted"), ...errors(401, 404) },
});

const restore = createRoute({
  method: "post",
  path: "/api/tasks/{id}/restore",
  tags,
  security,
  summary: "Bring back one of my deleted tasks",
  request: { params: IdParams },
  responses: { 200: json(Task, "the restored task"), ...errors(401, 404) },
});

const mySummary = createRoute({
  method: "get",
  path: "/api/me/summary",
  tags,
  security,
  summary: "How many of my tasks are in each status (one GROUP BY query)",
  responses: { 200: json(Summary, "counts per status"), ...errors(401) },
});

/** Unix seconds now, in SQL, so the database clock is the only clock. */
const now = sql<number>`(strftime('%s','now'))`;

/**
 * Bonus 14: completedAt follows the status. On update an already done task keeps its
 * first completion time; a task moved away from done loses it.
 */
const completedAtFor = (status: string) =>
  status === "done" ? sql<number>`coalesce(${tasks.completedAt}, ${now})` : null;

export function taskRoutes(app: OpenAPIHono<Env>, s: Services) {
  app.openapi(list, async (c) => {
    const { page, limit, status } = c.req.valid("query");
    const where = live(c.get("userId"), status ? eq(tasks.status, status) : undefined);

    const [items, [{ total }]] = await s.db.use(({ db }) =>
      Promise.all([
        db.select(publicTask).from(tasks).where(where)
          // id breaks ties: tasks made in the same second have the same createdAt.
          .orderBy(desc(tasks.createdAt), desc(tasks.id))
          .limit(limit).offset((page - 1) * limit),
        db.select({ total: count() }).from(tasks).where(where),
      ])
    );
    return c.json({ items, page, limit, total }, 200);
  });

  app.openapi(create, async (c) => {
    const body = c.req.valid("json");
    const userId = c.get("userId");
    const [task] = await s.db.use(({ db }) =>
      db.insert(tasks)
        .values({ ...body, userId, completedAt: body.status === "done" ? now : null })
        .returning(publicTask)
    );
    s.hub.publish(userId, { type: "task.created", task });
    return c.json(task, 201);
  });

  app.openapi(read, async (c) => {
    const { id } = c.req.valid("param");
    const userId = c.get("userId");

    // Bonus 16: a hit never touches the database.
    const cached = await s.cache.get(userId, id);
    if (cached) return c.json(cached, 200);

    const [task] = await s.db.use(({ db }) =>
      db.select(publicTask).from(tasks).where(live(userId, eq(tasks.id, id)))
    );
    if (!task) return fail(c, 404, "task not found");
    await s.cache.set(userId, id, task);
    return c.json(task, 200);
  });

  app.openapi(update, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const userId = c.get("userId");
    const [task] = await s.db.use(({ db }) =>
      db.update(tasks)
        .set({ ...body, completedAt: completedAtFor(body.status) })
        .where(live(userId, eq(tasks.id, id)))
        .returning(publicTask)
    );
    if (!task) return fail(c, 404, "task not found");
    await s.cache.drop(userId, id);
    s.hub.publish(userId, { type: "task.updated", task });
    return c.json(task, 200);
  });

  app.openapi(remove, async (c) => {
    const { id } = c.req.valid("param");
    const userId = c.get("userId");
    // Bonus 2: mark it instead of removing the row. A second delete finds nothing: 404.
    const [task] = await s.db.use(({ db }) =>
      db.update(tasks).set({ deletedAt: now })
        .where(live(userId, eq(tasks.id, id)))
        .returning(publicTask)
    );
    if (!task) return fail(c, 404, "task not found");
    await s.cache.drop(userId, id);
    s.hub.publish(userId, { type: "task.deleted", task });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(restore, async (c) => {
    const { id } = c.req.valid("param");
    const userId = c.get("userId");
    const [task] = await s.db.use(({ db }) =>
      db.update(tasks).set({ deletedAt: null })
        .where(own(userId, eq(tasks.id, id), isNotNull(tasks.deletedAt)))
        .returning(publicTask)
    );
    // Not mine, not existing, or not deleted: all the same 404.
    if (!task) return fail(c, 404, "task not found");
    s.hub.publish(userId, { type: "task.restored", task });
    return c.json(task, 200);
  });

  app.openapi(mySummary, async (c) => {
    const result = await s.db.use(({ db }) => summary(db, c.get("userId")));
    return c.json(result, 200);
  });
}
