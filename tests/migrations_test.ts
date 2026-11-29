// STUDENT NAME, STUDENT NUMBER
// Bonus 1 and 4: the generated migrations are complete and create what schema.ts says.
import { assertEquals } from "@std/assert";
import { MIGRATIONS } from "../src/db.ts";
import { freshApp } from "./helpers.ts";

Deno.test("every .sql file in drizzle/ is listed in the journal (else it never runs)", async () => {
  const files = [...Deno.readDirSync(MIGRATIONS)]
    .filter((e) => e.name.endsWith(".sql"))
    .map((e) => e.name.replace(".sql", ""))
    .sort();
  const journal = JSON.parse(await Deno.readTextFile(`${MIGRATIONS}/meta/_journal.json`));
  assertEquals(journal.entries.map((e: { tag: string }) => e.tag), files);
});

Deno.test("a fresh database has the tables, columns and the index of schema.ts", async () => {
  const app = await freshApp();
  const q = (sql: string) =>
    app.db.use(async ({ client }) => (await client.execute(sql)).rows.map((r) => r[0]));

  assertEquals(
    await q(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '%sqlite%' ORDER BY name",
    ),
    ["__drizzle_migrations", "tasks", "users"],
  );
  assertEquals(await q("SELECT name FROM pragma_table_info('tasks')"), [
    "id",
    "user_id",
    "title",
    "notes",
    "due_date",
    "status",
    "priority",
    "created_at",
    "completed_at",
    "deleted_at",
    "attachment_path",
    "attachment_type",
  ]);
  assertEquals(await q("SELECT name FROM pragma_index_info('idx_tasks_user_status')"), [
    "user_id",
    "status",
    "created_at",
  ]);
});
