// STUDENT NAME, STUDENT NUMBER
// Bonus 6 (option B): the hand-written pool.
import { assertEquals, assertRejects } from "@std/assert";
import { Pool } from "../src/pool.ts";
import { createDb, migrate } from "../src/db.ts";
import { tasks, users } from "../src/schema.ts";
import { count } from "drizzle-orm";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.test("20 jobs on a pool of 3: never more than 3 at once, and all 20 finish", async () => {
  const pool = new Pool(["a", "b", "c"]);
  let running = 0;
  let maxRunning = 0;
  const seen = new Set<string>();

  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      pool.use(async (item) => {
        running++;
        maxRunning = Math.max(maxRunning, running);
        seen.add(item);
        await sleep(5 + (i % 4) * 3); // jobs of different length
        running--;
        return i;
      })),
  );

  assertEquals(maxRunning, 3);
  assertEquals(results, Array.from({ length: 20 }, (_, i) => i));
  assertEquals(seen.size, 3);
  assertEquals(pool.stats(), { size: 3, idle: 3, inUse: 0, waiting: 0 });
});

Deno.test("a job that throws still gives its item back", async () => {
  const pool = new Pool([1]);
  await assertRejects(
    () => pool.use(() => Promise.reject(new Error("boom"))),
    Error,
    "boom",
  );
  assertEquals(pool.stats().idle, 1);
  // and the next job gets it at once instead of waiting forever
  assertEquals(await pool.use((n) => Promise.resolve(n + 1)), 2);
});

Deno.test("waiters are served first come, first served", async () => {
  const pool = new Pool(["only"]);
  const order: number[] = [];
  const held = await pool.acquire();
  const waiters = [1, 2, 3].map((n) => pool.use(() => Promise.resolve(order.push(n))));
  assertEquals(pool.stats().waiting, 3);
  pool.release(held);
  await Promise.all(waiters);
  assertEquals(order, [1, 2, 3]);
});

Deno.test("50 concurrent inserts through a pool of 3 SQLite connections all succeed", async () => {
  const file = await Deno.makeTempFile({ suffix: ".db" });
  const db = await createDb(`file:${file}`, { poolSize: 3 });
  await migrate(db);
  const [user] = await db.use(({ db }) =>
    db.insert(users).values({ email: "p@example.com", passwordHash: "x" }).returning()
  );
  // Without busy_timeout some of these would fail with SQLITE_BUSY.
  await Promise.all(
    Array.from(
      { length: 50 },
      (_, i) =>
        db.use(({ db }) => db.insert(tasks).values({ userId: user.id, title: `t${i}` })),
    ),
  );
  const [{ n }] = await db.use(({ db }) => db.select({ n: count() }).from(tasks));
  assertEquals(n, 50);
  db.close();
});
