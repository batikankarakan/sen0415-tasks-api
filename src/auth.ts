// STUDENT NAME, STUDENT NUMBER
import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import type { MiddlewareHandler } from "hono";
import { fail } from "./http.ts";
import { type Role, ROLES } from "./schema.ts";

export const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
export const checkPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

/** The variables the middlewares put on the Hono context. */
export type Env = {
  Variables: {
    userId: number;
    role: Role;
    requestId: string;
  };
};

const key = (secret: string) => new TextEncoder().encode(secret);

/**
 * Bonus 7: a signed token instead of a session row. The user id is the `sub` claim.
 * The server can check it with the secret alone, without a database lookup.
 */
export function signToken(
  secret: string,
  userId: number,
  role: Role = "user",
  expiresIn: string | number = "1h",
) {
  // Bonus 9: the role travels in the token, so checking it needs no lookup either.
  return new SignJWT({ role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key(secret));
}

export type Caller = { userId: number; role: Role };

/** Who a valid token belongs to, or null for a bad, tampered, expired or foreign token. */
export async function verifyToken(secret: string, token: string): Promise<Caller | null> {
  try {
    // Only HS256 is accepted, so a token cannot pick a weaker algorithm (or "none").
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ["HS256"] });
    const userId = Number(payload.sub);
    const role = ROLES.find((r) => r === payload.role);
    return Number.isInteger(userId) && userId > 0 && role ? { userId, role } : null;
  } catch {
    return null;
  }
}

/** Read "Authorization: Bearer <token>". Anything else is no token. */
export const bearer = (header: string | undefined) =>
  /^Bearer (\S+)$/.exec(header ?? "")?.[1] ?? null;

/**
 * Missing header, wrong scheme, bad or expired token -> 401, next() is not called.
 * Otherwise the user id and role are stored for the routes.
 */
export const requireAuth =
  (secret: string): MiddlewareHandler<Env> => async (c, next) => {
    const token = bearer(c.req.header("authorization"));
    const caller = token ? await verifyToken(secret, token) : null;
    if (caller === null) return fail(c, 401, "unauthorized");
    c.set("userId", caller.userId);
    c.set("role", caller.role);
    await next();
  };

/**
 * Bonus 9: only let the given roles through. 401 when nobody is logged in (we do not
 * know who you are), 403 when the role is not allowed (we know, and the answer is no).
 */
export const requireRole =
  (...roles: Role[]): MiddlewareHandler<Env> => async (c, next) => {
    const role = c.get("role");
    if (!role) return fail(c, 401, "unauthorized");
    if (!roles.includes(role)) return fail(c, 403, "forbidden");
    await next();
  };
