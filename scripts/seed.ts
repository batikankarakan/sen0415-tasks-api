// STUDENT NAME, STUDENT NUMBER
// Bonus 5: fill a database with demo users and tasks. Safe to run twice.
// Run: deno task seed
import { eq, sql } from "drizzle-orm";
import { hashPassword } from "../src/auth.ts";
import { loadConfig } from "../src/config.ts";
import { createDb, migrate } from "../src/db.ts";
import { TASK_PRIORITIES, TASK_STATUSES, tasks, users } from "../src/schema.ts";

const config = loadConfig(Deno.env.toObject());
if (config.APP_ENV === "production") {
  console.error("refusing to seed: APP_ENV is production");
  Deno.exit(1);
}

export const DEMO_PASSWORD = "demo1234";
const DEMO_USERS = [
  { email: "demo@example.com", role: "user" as const },
  { email: "admin@example.com", role: "admin" as const },
];
const TITLES = [
  "Read chapter 4",
  "Write the README",
  "Fix the login bug",
  "Prepare the slides",
  "Buy coffee",
  "Reply to the instructor",
  "Push to GitHub",
  "Run the tests",
  "Book the lab room",
  "Review a classmate's PR",
];

const db = await createDb(config.DATABASE_URL, { authToken: config.DATABASE_AUTH_TOKEN });
await migrate(db);

await db.use(async ({ db }) => {
  for (const { email, role } of DEMO_USERS) {
    // onConflictDoNothing: a second run finds the email taken and leaves the row alone.
    const inserted = await db.insert(users)
      .values({ email, role, passwordHash: await hashPassword(DEMO_PASSWORD) })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id });
    const [user] = await db.select().from(users).where(eq(users.email, email));

    const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(tasks)
      .where(eq(tasks.userId, user.id));
    if (n > 0) {
      console.log(`${email}: already there with ${n} tasks, skipped`);
      continue;
    }
    await db.insert(tasks).values(TITLES.map((title, i) => {
      const status = TASK_STATUSES[i % 3];
      return {
        userId: user.id,
        title,
        status,
        priority: TASK_PRIORITIES[(i * 2) % 3],
        completedAt: status === "done" ? sql<number>`strftime('%s','now')` : null,
      };
    }));
    console.log(
      `${email}: ${
        inserted.length ? "created" : "existed"
      }, added ${TITLES.length} tasks`,
    );
  }
});
db.close();
console.log(`log in with one of the emails above and the password "${DEMO_PASSWORD}"`);
