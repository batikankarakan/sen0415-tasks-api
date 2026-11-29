// STUDENT NAME, STUDENT NUMBER
// Bonus 9: an admin-only route.
import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { type Env, requireRole } from "../auth.ts";
import type { Services } from "../app.ts";
import { errors } from "../http.ts";
import { usersWithCounts } from "../reports.ts";
import { json, UserWithCount } from "../schemas.ts";

const listUsers = createRoute({
  method: "get",
  path: "/api/admin/users",
  tags: ["admin"],
  security: [{ Bearer: [] }],
  summary: "Every user with their number of tasks (admins only, one JOIN query)",
  middleware: [requireRole("admin")] as const,
  responses: {
    200: json(z.array(UserWithCount), "all users"),
    ...errors(401, 403),
  },
});

export function adminRoutes(app: OpenAPIHono<Env>, s: Services) {
  app.openapi(listUsers, async (c) => {
    const rows = await s.db.use(({ db }) => usersWithCounts(db));
    return c.json(rows, 200);
  });
}
