// STUDENT NAME, STUDENT NUMBER
// Bonus 16: a cache with Deno KV.
import { assertEquals } from "@std/assert";
import { freshApp, login, makeTask, send } from "./helpers.ts";

/** An app that counts the SELECT queries on the tasks table. */
async function countingApp() {
  const reads: string[] = [];
  const app = await freshApp({
    onQuery: (sql) => {
      if (/^select .* from "tasks"/i.test(sql)) reads.push(sql);
    },
  });
  return { app, reads };
}

Deno.test("the second GET of a task is a cache hit: no database read", async () => {
  const { app, reads } = await countingApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "cached" });

  reads.length = 0;
  const first = await send(app, "GET", `/api/tasks/${task.id}`, undefined, token);
  assertEquals(reads.length, 1); // miss: loaded from the database
  const second = await send(app, "GET", `/api/tasks/${task.id}`, undefined, token);
  assertEquals(reads.length, 1); // hit: still 1
  assertEquals(await second.json(), await first.json());
});

Deno.test("an update clears the entry, so the changed task is never served stale", async () => {
  const { app, reads } = await countingApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "old title" });
  await send(app, "GET", `/api/tasks/${task.id}`, undefined, token); // now cached

  await send(app, "PUT", `/api/tasks/${task.id}`, { title: "new title" }, token);
  reads.length = 0;
  const res = await send(app, "GET", `/api/tasks/${task.id}`, undefined, token);
  assertEquals((await res.json()).title, "new title");
  assertEquals(reads.length, 1); // it had to go back to the database
});

Deno.test("a delete clears the entry: the cached task is not served after delete", async () => {
  const { app } = await countingApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "t" });
  await send(app, "GET", `/api/tasks/${task.id}`, undefined, token);
  await send(app, "DELETE", `/api/tasks/${task.id}`, undefined, token);
  assertEquals(
    (await send(app, "GET", `/api/tasks/${task.id}`, undefined, token)).status,
    404,
  );
});

Deno.test("the cache key includes the user: B never gets A's cached task", async () => {
  const { app } = await countingApp();
  const a = await login(app, "a@example.com");
  const b = await login(app, "b@example.com");
  const task = await makeTask(app, a, { title: "A's" });
  await send(app, "GET", `/api/tasks/${task.id}`, undefined, a); // cached for A

  assertEquals((await app.kv.get(["task", 1, task.id])).value !== null, true);
  assertEquals(
    (await send(app, "GET", `/api/tasks/${task.id}`, undefined, b)).status,
    404,
  );
  assertEquals((await app.kv.get(["task", 2, task.id])).value, null);
});
