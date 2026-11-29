// STUDENT NAME, STUDENT NUMBER
// Bonus 3: joins and the N+1 problem. Each report exists twice: a naive version that
// sends one query per row, and a good one that sends a single query.
import { and, count, eq, isNull } from "drizzle-orm";
import type { Conn } from "./db.ts";
import { TASK_STATUSES, tasks, users } from "./schema.ts";
import { live } from "./queries.ts";

type DB = Conn["db"];
export type Summary = Record<(typeof TASK_STATUSES)[number], number> & { total: number };

const emptySummary = (): Summary => ({
  "todo": 0,
  "in-progress": 0,
  "done": 0,
  total: 0,
});

/** Naive: load my tasks, then one COUNT query for each status found. */
export async function summaryNaive(db: DB, userId: number): Promise<Summary> {
  const mine = await db.select({ status: tasks.status }).from(tasks).where(live(userId));
  const result = emptySummary();
  for (const status of new Set(mine.map((t) => t.status))) {
    const [{ n }] = await db.select({ n: count() }).from(tasks)
      .where(live(userId, eq(tasks.status, status)));
    result[status] = n;
    result.total += n;
  }
  return result;
}

/** Good: one GROUP BY query, whatever the number of tasks. */
export async function summary(db: DB, userId: number): Promise<Summary> {
  const rows = await db.select({ status: tasks.status, n: count() })
    .from(tasks).where(live(userId)).groupBy(tasks.status);
  const result = emptySummary();
  for (const { status, n } of rows) {
    result[status] = n;
    result.total += n;
  }
  return result;
}

export type UserRow = { id: number; email: string; role: string; tasks: number };

/** Naive N+1: one query for the users, then one more query for every user. */
export async function usersWithCountsNaive(db: DB): Promise<UserRow[]> {
  const all = await db.select({ id: users.id, email: users.email, role: users.role })
    .from(users).orderBy(users.id);
  const result: UserRow[] = [];
  for (const u of all) {
    const [{ n }] = await db.select({ n: count() }).from(tasks)
      .where(and(eq(tasks.userId, u.id), isNull(tasks.deletedAt)));
    result.push({ ...u, tasks: n });
  }
  return result;
}

/** Good: one LEFT JOIN with GROUP BY. Users without tasks still appear, with 0. */
export function usersWithCounts(db: DB): Promise<UserRow[]> {
  return db.select({
    id: users.id,
    email: users.email,
    role: users.role,
    tasks: count(tasks.id), // COUNT(column) skips the NULLs of a user without tasks
  })
    .from(users)
    .leftJoin(tasks, and(eq(tasks.userId, users.id), isNull(tasks.deletedAt)))
    .groupBy(users.id)
    .orderBy(users.id);
}
