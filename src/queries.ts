// STUDENT NAME, STUDENT NUMBER
// Shared pieces of task queries, so no route can forget the owner or the soft delete.
import { and, eq, getTableColumns, isNull, type SQL } from "drizzle-orm";
import { tasks } from "./schema.ts";

/** The owner filter. Every task query goes through this. */
export const own = (userId: number, ...more: (SQL | undefined)[]) =>
  and(eq(tasks.userId, userId), ...more);

/** Owner filter plus "not deleted" (Bonus 2): what every normal read and write uses. */
export const live = (userId: number, ...more: (SQL | undefined)[]) =>
  own(userId, isNull(tasks.deletedAt), ...more);

/** The columns a client sees: the file name on disk stays private (Bonus 12). */
const { attachmentPath: _, ...publicColumns } = getTableColumns(tasks);
export const publicTask = publicColumns;
