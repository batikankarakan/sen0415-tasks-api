// STUDENT NAME, STUDENT NUMBER
// Bonus 4: show what an index changes, with the query plan and a stopwatch.
// Run: deno task explain
import { createClient } from "@libsql/client";
import { createDb, migrate } from "../src/db.ts";
import { tasks, users } from "../src/schema.ts";

const USERS = 20;
const TASKS = 20_000;
const RUNS = 200;
const STATUSES = ["todo", "in-progress", "done"] as const;

const file = await Deno.makeTempFile({ suffix: ".db" });
const db = await createDb(`file:${file}`, { poolSize: 1 });
await migrate(db);

await db.use(async ({ db }) => {
  await db.insert(users).values(
    Array.from(
      { length: USERS },
      (_, i) => ({ email: `u${i + 1}@example.com`, passwordHash: "x" }),
    ),
  );
  for (let start = 0; start < TASKS; start += 500) { // batches: one INSERT per 500 rows
    await db.insert(tasks).values(Array.from({ length: 500 }, (_, j) => {
      const n = start + j;
      return { userId: (n % USERS) + 1, title: `task ${n}`, status: STATUSES[n % 3] };
    }));
  }
});
console.log(`filled: ${USERS} users, ${TASKS} tasks\n`);

let client = createClient({ url: `file:${file}` });
/**
 * A schema change on a fresh connection. On the connection that just ran the timed
 * queries, DROP INDEX failed with "SQLITE_LOCKED: database table is locked": a
 * finished SELECT was still open on it.
 */
async function change(...statements: string[]) {
  client.close();
  client = createClient({ url: `file:${file}` });
  for (const s of statements) await client.execute(s);
}
const QUERIES = {
  "handout query": {
    sql: "SELECT * FROM tasks WHERE user_id = ? AND status = ?",
    args: [2, "done"],
  },
  "GET /api/tasks?status=done (the real list query)": {
    sql: `SELECT * FROM tasks WHERE user_id = ? AND deleted_at IS NULL AND status = ?
          ORDER BY created_at DESC, id DESC LIMIT 20 OFFSET 0`,
    args: [2, "done"],
  },
};

async function report(label: string) {
  console.log(`=== ${label}`);
  for (const [name, q] of Object.entries(QUERIES)) {
    const plan = await client.execute({
      sql: `EXPLAIN QUERY PLAN ${q.sql}`,
      args: q.args,
    });
    await client.execute(q); // warm up the page cache, so we time the query, not the disk
    const start = performance.now();
    for (let i = 0; i < RUNS; i++) await client.execute(q);
    const ms = (performance.now() - start) / RUNS;
    console.log(`${name}:`);
    for (const row of plan.rows) console.log(`  ${row.detail}`);
    console.log(`  average over ${RUNS} runs: ${ms.toFixed(3)} ms\n`);
  }
}

// The migration created the index; drop it to see the "before".
await change("DROP INDEX IF EXISTS idx_tasks_user_status");
await report("without an index");
await change("CREATE INDEX idx_tasks_user_status ON tasks (user_id, status)", "ANALYZE");
await report("with idx_tasks_user_status (user_id, status)");

// One step further: with created_at as the third column the rows come out of the index
// already sorted (id, the rowid, is stored in every index entry), so no sort is needed.
await change(
  "DROP INDEX idx_tasks_user_status",
  "CREATE INDEX idx_tasks_user_status ON tasks (user_id, status, created_at)",
  "ANALYZE",
);
await report("with idx_tasks_user_status (user_id, status, created_at)");

const size = await client.execute(
  "SELECT name, SUM(pgsize) AS bytes FROM dbstat WHERE name IN ('tasks', 'idx_tasks_user_status') GROUP BY name",
).catch(() => null);
if (size) {
  for (const r of size.rows) {
    console.log(`size of ${r.name}: ${r.bytes} bytes`);
  }
}

client.close();
db.close();
