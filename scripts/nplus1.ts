// STUDENT NAME, STUDENT NUMBER
// Bonus 3: print the SQL that the naive and the good reports send.
// Run: deno task n+1
import { createDb, migrate } from "../src/db.ts";
import { tasks, users } from "../src/schema.ts";
import {
  summary,
  summaryNaive,
  usersWithCounts,
  usersWithCountsNaive,
} from "../src/reports.ts";

const log: string[] = [];
const file = await Deno.makeTempFile({ suffix: ".db" });
const db = await createDb(`file:${file}`, {
  poolSize: 1,
  onQuery: (sql, params) => log.push(`${sql} -- params: ${JSON.stringify(params)}`),
});
await migrate(db);

const USERS = Number(Deno.args[0] ?? 10);
await db.use(async ({ db }) => {
  for (let i = 1; i <= USERS; i++) {
    const [u] = await db.insert(users).values({
      email: `u${i}@example.com`,
      passwordHash: "x",
    })
      .returning();
    await db.insert(tasks).values([
      { userId: u.id, title: "a", status: "todo" },
      { userId: u.id, title: "b", status: "done" },
      { userId: u.id, title: "c", status: "in-progress" },
    ]);
  }
});

async function run(name: string, fn: () => Promise<unknown>) {
  log.length = 0;
  const result = await fn();
  console.log(`=== ${name}: ${log.length} queries`);
  for (const line of log.slice(0, 4)) console.log(`  ${line}`);
  if (log.length > 4) console.log(`  ... and ${log.length - 4} more like the one above`);
  console.log(`  result: ${JSON.stringify(result).slice(0, 120)}\n`);
}

console.log(`${USERS} users, 3 tasks each\n`);
await db.use(async ({ db }) => {
  await run("summaryNaive (user 1)", () => summaryNaive(db, 1));
  await run("summary, GROUP BY (user 1)", () => summary(db, 1));
  await run("usersWithCountsNaive", () => usersWithCountsNaive(db));
  await run("usersWithCounts, LEFT JOIN + GROUP BY", () => usersWithCounts(db));
});
db.close();
