// STUDENT NAME, STUDENT NUMBER
import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import type { MiddlewareHandler } from "hono";
import { fail } from "./http.ts";

export const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
export const checkPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

/** The variables the middlewares put on the Hono context. */
export type Env = {
  Variables: {
    userId: number;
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
  expiresIn: string | number = "1h",
) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key(secret));
}

/** The user id in a valid token, or null for a bad, tampered, expired or foreign token. */
export async function verifyToken(secret: string, token: string): Promise<number | null> {
  try {
    // Only HS256 is accepted, so a token cannot pick a weaker algorithm (or "none").
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ["HS256"] });
    const id = Number(payload.sub);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/** Read "Authorization: Bearer <token>". Anything else is no token. */
export const bearer = (header: string | undefined) =>
  /^Bearer (\S+)$/.exec(header ?? "")?.[1] ?? null;

/**
 * Missing header, wrong scheme, bad or expired token -> 401, next() is not called.
 * Otherwise the user id is stored for the routes.
 */
export const requireAuth =
  (secret: string): MiddlewareHandler<Env> => async (c, next) => {
    const token = bearer(c.req.header("authorization"));
    const id = token ? await verifyToken(secret, token) : null;
    if (id === null) return fail(c, 401, "unauthorized");
    c.set("userId", id);
    await next();
  };
