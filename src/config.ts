// STUDENT NAME, STUDENT NUMBER
// Bonus 11: one validated configuration object instead of loose Deno.env.get calls.
import { z } from "zod";

export const DEV_SECRET = "dev-secret";

/** Treat an empty variable (`PORT=`) like a missing one, so the default applies. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema);

const ConfigSchema = z
  .object({
    APP_ENV: optional(
      z.enum(["development", "test", "production"]).default("development"),
    ),
    PORT: optional(z.coerce.number().int().min(1).max(65535).default(8000)),
    // file: for a local SQLite file, libsql:// or https:// for a hosted libSQL (Turso).
    DATABASE_URL: optional(
      z.string().regex(
        /^(file:|libsql:\/\/|https?:\/\/)/,
        "must start with file:, libsql:// or https://",
      )
        .default("file:./tasks.db"),
    ),
    DATABASE_AUTH_TOKEN: optional(z.string().optional()),
    DB_POOL_SIZE: optional(z.coerce.number().int().min(1).max(32).default(4)),
    JWT_SECRET: optional(z.string().min(8).default(DEV_SECRET)),
    ADMIN_EMAIL: optional(z.email().toLowerCase().optional()),
    UPLOAD_DIR: optional(z.string().default("./uploads")),
    // Empty means Deno's default KV location (and the managed KV on Deno Deploy).
    KV_PATH: optional(z.string().optional()),
    PURGE_CRON: optional(z.string().default("0 3 * * *")),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.APP_ENV !== "production") return;
    if (cfg.JWT_SECRET === DEV_SECRET || cfg.JWT_SECRET.length < 32) {
      ctx.addIssue({
        code: "custom",
        path: ["JWT_SECRET"],
        message:
          "production needs a JWT_SECRET of at least 32 characters, not the dev default",
      });
    }
  });

export type Config = z.infer<typeof ConfigSchema>;

export class ConfigError extends Error {}

/** Read the configuration once. Throws a ConfigError that names every bad variable. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = ConfigSchema.safeParse(env);
  if (parsed.success) return parsed.data;
  const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
  throw new ConfigError(`invalid configuration:\n${lines.join("\n")}`);
}

/** A configuration for tests: the defaults plus what the test overrides. */
export const testConfig = (overrides: Record<string, string> = {}) =>
  loadConfig({ APP_ENV: "test", ...overrides });
