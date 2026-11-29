// STUDENT NAME, STUDENT NUMBER
import { drizzle } from "drizzle-orm/libsql";
import { migrate as runMigrations } from "drizzle-orm/libsql/migrator";
import { createClient } from "@libsql/client";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.ts";

export type Db = ReturnType<typeof createDb>;

/** Open a database. Tests pass a temporary file. */
export function createDb(url: string, authToken?: string) {
  const client = createClient({ url, authToken });
  const db = drizzle(client, { schema });
  return { db, client };
}

/** Bonus 1: the folder Drizzle Kit generates, found next to src/ wherever we run from. */
export const MIGRATIONS = fileURLToPath(new URL("../drizzle", import.meta.url));

/**
 * Apply every migration in drizzle/ that this database has not seen yet.
 * Drizzle records applied ones in the __drizzle_migrations table.
 */
export async function migrate({ db }: Db) {
  await runMigrations(db, { migrationsFolder: MIGRATIONS });
}
