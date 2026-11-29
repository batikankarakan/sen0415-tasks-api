// STUDENT NAME, STUDENT NUMBER
// The one error shape, shared by every route, middleware and the docs.
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "@hono/zod-openapi";

export type Issue = { path: PropertyKey[]; message: string };

export type ErrorBody = {
  error: string;
  issues: { path: (string | number)[]; message: string }[];
  requestId: string | null;
};

/**
 * { error, issues, requestId }: the same keys for every failure.
 * Generic over the status, so a typed route knows a 404 here is its declared 404.
 */
export function fail<S extends ContentfulStatusCode>(
  c: Context,
  status: S,
  error: string,
  issues: Issue[] = [],
) {
  const body: ErrorBody = {
    error,
    issues: issues.map(({ path, message }) => ({
      path: path.map((p) => (typeof p === "symbol" ? String(p) : p)),
      message,
    })),
    requestId: c.get("requestId") ?? null,
  };
  return c.json(body, status);
}

export const ErrorSchema = z.object({
  error: z.string().openapi({ example: "validation failed" }),
  issues: z.array(z.object({
    path: z.array(z.union([z.string(), z.number()])),
    message: z.string(),
  })),
  requestId: z.string().nullable(),
}).openapi("Error");

const DESCRIPTIONS = {
  400: "the body, query or path failed validation",
  401: "no token, or a bad or expired token",
  403: "logged in, but the role is not allowed",
  404: "no such task for this user",
  409: "conflict with existing data",
  413: "the upload is too large",
  415: "unsupported media type",
  429: "too many attempts, see Retry-After",
} as const;

type ErrorCode = keyof typeof DESCRIPTIONS;
type ErrorResponse = {
  description: string;
  content: { "application/json": { schema: typeof ErrorSchema } };
};

/** OpenAPI response objects for the given failure codes, keyed by the literal codes. */
export const errors = <const C extends ErrorCode[]>(...codes: C) =>
  Object.fromEntries(codes.map((code) => [code, {
    description: DESCRIPTIONS[code],
    content: { "application/json": { schema: ErrorSchema } },
  }])) as { [K in C[number]]: ErrorResponse };
