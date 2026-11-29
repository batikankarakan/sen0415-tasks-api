// STUDENT NAME, STUDENT NUMBER
import type { Conn } from "./db.ts";
import { type Role, tasks, users } from "./schema.ts";

type NewTask = typeof tasks.$inferInsert;

/** The first task every new account gets (Bonus 2). */
export const welcomeTask = (userId: number): NewTask => ({
  userId,
  title: "Welcome! Edit or delete this task",
  notes: "Created together with your account, in one transaction.",
  priority: "low",
});

/**
 * Bonus 2: create the user and their welcome task in one transaction.
 * If the second insert fails, the first one is rolled back: no user without a task.
 * `welcome` is a parameter so that a test can make the second insert fail.
 */
export function registerUser(
  db: Conn["db"],
  values: { email: string; passwordHash: string; role: Role },
  welcome: (userId: number) => NewTask = welcomeTask,
) {
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values(values).returning({
      id: users.id,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
    });
    await tx.insert(tasks).values(welcome(user.id));
    return user;
  });
}

/** True when an error (or one of its causes) is a UNIQUE constraint violation. */
export function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err; e instanceof Error; e = e.cause) {
    if (e.message.includes("UNIQUE constraint failed")) return true;
  }
  return false;
}
