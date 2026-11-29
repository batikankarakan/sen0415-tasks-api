// STUDENT NAME, STUDENT NUMBER
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { migrate as runMigrations } from "drizzle-orm/libsql/migrator";
import { type Client, createClient } from "@libsql/client";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.ts";
import { Pool } from "./pool.ts";

/** One connection: the libSQL client and the Drizzle wrapper around it. */
export type Conn = { db: LibSQLDatabase<typeof schema>; client: Client };

export type DbOptions = {
  authToken?: string;
  /** How many connections the pool opens (Bonus 6). */
  poolSize?: number;
  /** Called with every SQL statement Drizzle sends (Bonus 3: counting queries). */
  onQuery?: (sql: string, params: unknown[]) => void;
};

export type Db = Awaited<ReturnType<typeof createDb>>;

/** Bonus 1: the folder Drizzle Kit generates, found next to src/ wherever we run from. */
export const MIGRATIONS = fileURLToPath(new URL("../drizzle", import.meta.url));

/**
 * Open a database as a pool of connections to the same file.
 * Tests pass a temporary file; production may pass a libsql:// URL (Turso).
 */
export async function createDb(url: string, options: DbOptions = {}) {
  const { authToken, poolSize = 4, onQuery } = options;
  const logger = onQuery ? { logQuery: onQuery } : false;
  const isFile = url.startsWith("file:");

  const conns: Conn[] = [];
  for (let i = 0; i < poolSize; i++) {
    const client = createClient({ url, authToken });
    if (isFile) {
      // WAL: readers do not block the writer. busy_timeout: wait up to 5 s for a lock
      // held by another connection instead of failing at once with SQLITE_BUSY.
      await client.execute("PRAGMA journal_mode = WAL");
      await client.execute("PRAGMA busy_timeout = 5000");
    }
    conns.push({ client, db: drizzle(client, { schema, logger }) });
  }
  const pool = new Pool(conns);

  return {
    pool,
    /** Borrow one connection for the length of fn. */
    use: <R>(fn: (conn: Conn) => Promise<R>) => pool.use(fn),
    close: () => conns.forEach((c) => c.client.close()),
  };
}

/**
 * Apply every migration in drizzle/ that this database has not seen yet.
 * Drizzle records the applied ones in the __drizzle_migrations table.
 */
export async function migrate(database: Db) {
  await database.use(({ db }) => runMigrations(db, { migrationsFolder: MIGRATIONS }));
}
