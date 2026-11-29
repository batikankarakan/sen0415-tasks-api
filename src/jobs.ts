// STUDENT NAME, STUDENT NUMBER
// Bonus 14: a background job. The work is a plain function, so it can be tested
// without waiting for the clock; main.ts registers it with Deno.cron.
import { and, eq, isNotNull, lt, sql } from "drizzle-orm";
import { join } from "@std/path";
import type { Db } from "./db.ts";
import { tasks } from "./schema.ts";

/**
 * Delete tasks that were done more than `days` days ago (by completedAt), together with
 * their attachment files. Idempotent: a second run finds nothing left to delete.
 * Returns how many rows were removed.
 */
export async function purgeOldDone(database: Db, days: number, uploadDir?: string) {
  const removed = await database.use(({ db }) =>
    db.delete(tasks).where(and(
      eq(tasks.status, "done"),
      isNotNull(tasks.completedAt),
      lt(tasks.completedAt, sql`strftime('%s','now') - ${days * 86_400}`),
    )).returning({ id: tasks.id, attachmentPath: tasks.attachmentPath })
  );
  if (uploadDir) {
    for (const { attachmentPath } of removed) {
      if (attachmentPath) {
        await Deno.remove(join(uploadDir, attachmentPath)).catch(() => {});
      }
    }
  }
  return removed.length;
}
