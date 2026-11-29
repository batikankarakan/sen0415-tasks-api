// STUDENT NAME, STUDENT NUMBER
import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { eq } from "drizzle-orm";
import { checkPassword, type Env, hashPassword, signToken } from "../auth.ts";
import type { Services } from "../app.ts";
import { errors, fail } from "../http.ts";
import { users } from "../schema.ts";
import { Credentials, json, jsonBody, User } from "../schemas.ts";
import { isUniqueViolation, registerUser } from "../users.ts";

const register = createRoute({
  method: "post",
  path: "/auth/register",
  tags: ["auth"],
  summary: "Create an account (and its welcome task, in one transaction)",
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
    ...errors(400, 401, 429),
  },
});

export function authRoutes(app: OpenAPIHono<Env>, s: Services) {
  app.openapi(register, async (c) => {
    const { email, password } = c.req.valid("json");
    // Bonus 9: the one email named in ADMIN_EMAIL becomes an admin when it registers.
    const role = email === s.config.ADMIN_EMAIL ? "admin" : "user";
    const passwordHash = await hashPassword(password); // slow on purpose: outside the pool

    try {
      const user = await s.db.use(async ({ db }) => {
        const [taken] = await db.select({ id: users.id }).from(users)
          .where(eq(users.email, email));
        return taken ? null : await registerUser(db, { email, passwordHash, role });
      });
      if (user) return c.json(user, 201);
    } catch (err) {
      // Two registrations of the same email at the same moment: the UNIQUE index stops
      // the second one. That is a 409 too, not a 500.
      if (!isUniqueViolation(err)) throw err;
    }
    return fail(c, 409, "email already registered", [{
      path: ["email"],
      message: "taken",
    }]);
  });

  app.openapi(login, async (c) => {
    const { email, password } = c.req.valid("json");

    // Bonus 15: checked before the password, so a blocked email gets 429 even with
    // the right password, and the attacker learns nothing more.
    const wait = await s.limiter.retryAfter(email);
    if (wait !== null) {
      c.header("Retry-After", String(wait));
      return fail(c, 429, "too many failed logins, try again later", [{
        path: ["email"],
        message: `retry after ${wait} seconds`,
      }]);
    }

    const [user] = await s.db.use(({ db }) =>
      db.select().from(users).where(eq(users.email, email))
    );
    // Same answer for "no such user" and "wrong password": nobody learns which emails exist.
    if (!user || !(await checkPassword(password, user.passwordHash))) {
      await s.limiter.recordFailure(email);
      return fail(c, 401, "wrong email or password");
    }
    await s.limiter.reset(email);
    return c.json(
      { token: await signToken(s.config.JWT_SECRET, user.id, user.role) },
      200,
    );
  });
}
