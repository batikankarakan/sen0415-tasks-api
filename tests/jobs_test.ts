// STUDENT NAME, STUDENT NUMBER
// Bonus 14: the purge job, tested directly.
import { assertEquals } from "@std/assert";
import { sql } from "drizzle-orm";
import { purgeOldDone } from "../src/jobs.ts";
import { tasks, users } from "../src/schema.ts";
import { freshApp, login, makeTask, send } from "./helpers.ts";

const daysAgo = (d: number) => sql<number>`strftime('%s','now') - ${d * 86_400}`;

Deno.test("purgeOldDone removes only tasks done more than 30 days ago, and is idempotent", async () => {
  const app = await freshApp();
  await app.db.use(async ({ db }) => {
    const [u] = await db.insert(users).values({
      email: "j@example.com",
      passwordHash: "x",
    })
      .returning();
    await db.insert(tasks).values([
      {
        userId: u.id,
        title: "done 40 days ago",
        status: "done",
        completedAt: daysAgo(40),
      },
      { userId: u.id, title: "done 5 days ago", status: "done", completedAt: daysAgo(5) },
      { userId: u.id, title: "old but todo", status: "todo", createdAt: daysAgo(90) },
      // created long ago, but only finished yesterday: stays
      {
        userId: u.id,
        title: "finished late",
        status: "done",
        createdAt: daysAgo(90),
        completedAt: daysAgo(1),
      },
    ]);
  });

  assertEquals(await purgeOldDone(app.db, 30), 1);
  assertEquals(await purgeOldDone(app.db, 30), 0); // second run changes nothing

  const left = await app.db.use(({ db }) =>
    db.select({ title: tasks.title }).from(tasks)
  );
  assertEquals(left.map((t) => t.title).sort(), [
    "done 5 days ago",
    "finished late",
    "old but todo",
  ]);
});

Deno.test("completedAt is set when a task becomes done and cleared when it is reopened", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "t" });
  const put = async (status: string) =>
    await (await send(app, "PUT", `/api/tasks/${task.id}`, { title: "t", status }, token))
      .json();

  assertEquals((await put("in-progress")).completedAt, null);
  const done = await put("done");
  assertEquals(typeof done.completedAt, "number");
  assertEquals((await put("done")).completedAt, done.completedAt); // keeps the first time
  assertEquals((await put("todo")).completedAt, null);
});
