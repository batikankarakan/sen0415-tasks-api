// STUDENT NAME, STUDENT NUMBER
// Bonus 2: soft delete, restore and a transaction.
import { assertEquals, assertRejects } from "@std/assert";
import { count, eq } from "drizzle-orm";
import { tasks, users } from "../src/schema.ts";
import { registerUser } from "../src/users.ts";
import { freshApp, login, makeTask, send } from "./helpers.ts";

Deno.test("a deleted task is not listed and not found, but its row is still there", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "Soon gone" });

  assertEquals(
    (await send(app, "DELETE", `/api/tasks/${task.id}`, undefined, token)).status,
    200,
  );
  assertEquals(
    (await send(app, "GET", `/api/tasks/${task.id}`, undefined, token)).status,
    404,
  );
  assertEquals(
    (await send(app, "PUT", `/api/tasks/${task.id}`, { title: "x" }, token)).status,
    404,
  );
  const list = await (await send(app, "GET", "/api/tasks", undefined, token)).json();
  assertEquals(list.items.some((t: { id: number }) => t.id === task.id), false);

  const [row] = await app.db.use(({ db }) =>
    db.select().from(tasks).where(eq(tasks.id, task.id))
  );
  assertEquals(typeof row.deletedAt, "number");
});

Deno.test("restore brings a deleted task back; a task that is not deleted is 404", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "Come back" });

  const notDeleted = await send(
    app,
    "POST",
    `/api/tasks/${task.id}/restore`,
    undefined,
    token,
  );
  assertEquals(notDeleted.status, 404);

  await send(app, "DELETE", `/api/tasks/${task.id}`, undefined, token);
  const res = await send(app, "POST", `/api/tasks/${task.id}/restore`, undefined, token);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).deletedAt, null);
  assertEquals(
    (await send(app, "GET", `/api/tasks/${task.id}`, undefined, token)).status,
    200,
  );
});

Deno.test("another user cannot restore my deleted task", async () => {
  const app = await freshApp();
  const a = await login(app, "a@example.com");
  const b = await login(app, "b@example.com");
  const task = await makeTask(app, a, { title: "Mine" });
  await send(app, "DELETE", `/api/tasks/${task.id}`, undefined, a);
  assertEquals(
    (await send(app, "POST", `/api/tasks/${task.id}/restore`, undefined, b)).status,
    404,
  );
});

Deno.test("register creates the user and a welcome task together", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const list = await (await send(app, "GET", "/api/tasks", undefined, token)).json();
  assertEquals(list.total, 1);
  assertEquals(list.items[0].title, "Welcome! Edit or delete this task");
});

Deno.test("if the welcome task fails, the user insert is rolled back too", async () => {
  const app = await freshApp();
  await app.db.use(async ({ db }) => {
    await assertRejects(
      () =>
        registerUser(
          db,
          { email: "rollback@example.com", passwordHash: "x", role: "user" },
          () => {
            throw new Error("second insert fails");
          },
        ),
      Error,
      "second insert fails",
    );

    // A real database error inside the transaction rolls back the same way:
    // the CHECK constraint refuses this status.
    await assertRejects(() =>
      registerUser(
        db,
        { email: "rollback2@example.com", passwordHash: "x", role: "user" },
        (userId) => ({ userId, title: "bad", status: "archived" as "todo" }),
      )
    );

    const [{ n }] = await db.select({ n: count() }).from(users);
    assertEquals(n, 0); // no user was left behind
  });
});
