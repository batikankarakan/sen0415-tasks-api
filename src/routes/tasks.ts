// STUDENT NAME, STUDENT NUMBER
import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { and, count, desc, eq, type SQL } from "drizzle-orm";
import type { Env } from "../auth.ts";
import type { Db } from "../db.ts";
import { errors, fail } from "../http.ts";
import { tasks } from "../schema.ts";
import {
  IdParams,
  json,
  jsonBody,
  ListQuery,
  Ok,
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
  summary: "One of my tasks",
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
  summary: "Delete one of my tasks",
  request: { params: IdParams },
  responses: { 200: json(Ok, "deleted"), ...errors(401, 404) },
});

/** The owner filter. Every task query goes through this, so no query can forget it. */
export const own = (userId: number, ...more: (SQL | undefined)[]) =>
  and(eq(tasks.userId, userId), ...more);

export function taskRoutes(app: OpenAPIHono<Env>, database: Db) {
  app.openapi(list, async (c) => {
    const { page, limit, status } = c.req.valid("query");
    const where = own(c.get("userId"), status ? eq(tasks.status, status) : undefined);

    const [items, [{ total }]] = await database.use(({ db }) =>
      Promise.all([
        db.select().from(tasks).where(where)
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
    const [task] = await database.use(({ db }) =>
      db.insert(tasks).values({ ...body, userId: c.get("userId") }).returning()
    );
    return c.json(task, 201);
  });

  app.openapi(read, async (c) => {
    const { id } = c.req.valid("param");
    const [task] = await database.use(({ db }) =>
      db.select().from(tasks).where(own(c.get("userId"), eq(tasks.id, id)))
    );
    return task ? c.json(task, 200) : fail(c, 404, "task not found");
  });

  app.openapi(update, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const [task] = await database.use(({ db }) =>
      db.update(tasks).set(body).where(own(c.get("userId"), eq(tasks.id, id))).returning()
    );
    return task ? c.json(task, 200) : fail(c, 404, "task not found");
  });

  app.openapi(remove, async (c) => {
    const { id } = c.req.valid("param");
    const deleted = await database.use(({ db }) =>
      db.delete(tasks).where(own(c.get("userId"), eq(tasks.id, id))).returning({
        id: tasks.id,
      })
    );
    return deleted.length
      ? c.json({ ok: true as const }, 200)
      : fail(c, 404, "task not found");
  });
}
