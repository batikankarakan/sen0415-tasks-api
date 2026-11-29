// STUDENT NAME, STUDENT NUMBER
// Bonus 3: joins and the N+1 problem.
import { assertEquals } from "@std/assert";
import {
  summary,
  summaryNaive,
  usersWithCounts,
  usersWithCountsNaive,
} from "../src/reports.ts";
import { freshApp, login, makeTask, send } from "./helpers.ts";

Deno.test("GET /api/me/summary counts my live tasks per status", async () => {
  const app = await freshApp();
  const a = await login(app, "a@example.com"); // + welcome task (todo)
  const b = await login(app, "b@example.com");
  await makeTask(app, a, { title: "1", status: "done" });
  await makeTask(app, a, { title: "2", status: "done" });
  await makeTask(app, a, { title: "3", status: "in-progress" });
  const gone = await makeTask(app, a, { title: "4", status: "done" });
  await send(app, "DELETE", `/api/tasks/${gone.id}`, undefined, a); // deleted: not counted
  await makeTask(app, b, { title: "B's", status: "done" }); // not mine: not counted

  const res = await send(app, "GET", "/api/me/summary", undefined, a);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { "todo": 1, "in-progress": 1, "done": 2, total: 4 });
});

Deno.test("naive summary sends 1 + one per status, the GROUP BY version sends 1", async () => {
  const queries: string[] = [];
  const app = await freshApp({ onQuery: (sql) => queries.push(sql) });
  const token = await login(app, "a@example.com");
  for (const status of ["done", "in-progress", "done"]) {
    await makeTask(app, token, { title: "t", status });
  }

  queries.length = 0;
  const naive = await app.db.use(({ db }) => summaryNaive(db, 1));
  const naiveCount = queries.length;

  queries.length = 0;
  const good = await app.db.use(({ db }) => summary(db, 1));
  assertEquals(good, naive); // same answer
  assertEquals(naiveCount, 4); // 1 + 3 statuses
  assertEquals(queries.length, 1);
});

Deno.test("users with task counts: N+1 queries naive, 1 query with a JOIN", async () => {
  const queries: string[] = [];
  const app = await freshApp({ onQuery: (sql) => queries.push(sql) });
  for (let i = 1; i <= 5; i++) await login(app, `u${i}@example.com`);

  queries.length = 0;
  const naive = await app.db.use(({ db }) => usersWithCountsNaive(db));
  assertEquals(queries.length, 1 + 5); // grows with the number of users

  queries.length = 0;
  const good = await app.db.use(({ db }) => usersWithCounts(db));
  assertEquals(queries.length, 1); // stays 1
  assertEquals(good, naive);
  assertEquals(good.map((u) => u.tasks), [1, 1, 1, 1, 1]); // each has a welcome task
});
