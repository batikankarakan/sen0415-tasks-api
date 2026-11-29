// STUDENT NAME, STUDENT NUMBER
import { createRoute, type OpenAPIHono } from "@hono/zod-openapi";
import { eq } from "drizzle-orm";
import { checkPassword, type Env, hashPassword, signToken } from "../auth.ts";
import type { AppDeps } from "../app.ts";
import type { Db } from "../db.ts";
import { errors, fail } from "../http.ts";
import { users } from "../schema.ts";
import { Credentials, json, jsonBody, User } from "../schemas.ts";
import { z } from "@hono/zod-openapi";

const register = createRoute({
  method: "post",
  path: "/auth/register",
  tags: ["auth"],
  summary: "Create an account",
  request: { body: jsonBody(Credentials) },
  responses: {
    201: json(User, "the new user, without the password hash"),
    ...errors(400, 409),
  },
});

const login = createRoute({
  method: "post",
  path: "/auth/login",
  tags: ["auth"],
  summary: "Log in and get a token (valid for one hour)",
  request: { body: jsonBody(Credentials) },
  responses: {
    200: json(z.object({ token: z.string() }).openapi("Token"), "a signed JWT"),
    ...errors(400, 401),
  },
});

export function authRoutes(app: OpenAPIHono<Env>, database: Db, deps: AppDeps) {
  app.openapi(register, async (c) => {
    const { email, password } = c.req.valid("json");
    const passwordHash = await hashPassword(password); // slow on purpose: outside the pool

    return await database.use(async ({ db }) => {
      const [taken] = await db.select({ id: users.id }).from(users).where(
        eq(users.email, email),
      );
      if (taken) {
        return fail(c, 409, "email already registered", [{
          path: ["email"],
          message: "taken",
        }]);
      }
      const [user] = await db.insert(users).values({ email, passwordHash })
        .returning({ id: users.id, email: users.email, createdAt: users.createdAt });
      return c.json(user, 201);
    });
  });

  app.openapi(login, async (c) => {
    const { email, password } = c.req.valid("json");
    const [user] = await database.use(({ db }) =>
      db.select().from(users).where(eq(users.email, email))
    );
    // Same answer for "no such user" and "wrong password": nobody learns which emails exist.
    if (!user || !(await checkPassword(password, user.passwordHash))) {
      return fail(c, 401, "wrong email or password");
    }
    return c.json({ token: await signToken(deps.config.JWT_SECRET, user.id) }, 200);
  });
}
