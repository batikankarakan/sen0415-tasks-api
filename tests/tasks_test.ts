// STUDENT NAME, STUDENT NUMBER
import { assertEquals } from "@std/assert";
import { errorOf, freshApp, login, makeTask, send } from "./helpers.ts";

Deno.test("no token, a bad token and a wrong scheme are 401 in the error shape", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const cases = [
    await app.request("/api/tasks"),
    await send(app, "GET", "/api/tasks", undefined, "not-a-real-token"),
    await app.request("/api/tasks", { headers: { authorization: `Basic ${token}` } }),
  ];
  for (const res of cases) {
    assertEquals(res.status, 401);
    assertEquals(await errorOf(res), { error: "unauthorized", issues: [] });
  }
});

Deno.test("create fills the defaults, then the task can be read back", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const res = await send(app, "POST", "/api/tasks", { title: "  Write README  " }, token);
  assertEquals(res.status, 201);
  const task = await res.json();
  assertEquals(task.title, "Write README");
  assertEquals(task.status, "todo");
  assertEquals(task.priority, "medium");
  assertEquals(typeof task.createdAt, "number");

  const read = await send(app, "GET", `/api/tasks/${task.id}`, undefined, token);
  assertEquals(read.status, 200);
  assertEquals(await read.json(), task);
});

Deno.test("a bad task body is 400: empty title, invalid status, bad date", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const bodies = [
    {},
    { title: "" },
    { title: "x".repeat(101) },
    { title: "ok", status: "finished" },
    { title: "ok", priority: "urgent" },
    { title: "ok", dueDate: "next friday" },
  ];
  for (const body of bodies) {
    const res = await send(app, "POST", "/api/tasks", body, token);
    assertEquals(res.status, 400, JSON.stringify(body));
    assertEquals((await res.json()).error, "validation failed");
  }
});

Deno.test("PUT with an invalid status is 400 and leaves the task unchanged", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "Keep me" });
  const res = await send(app, "PUT", `/api/tasks/${task.id}`, {
    title: "Keep me",
    status: "archived",
  }, token);
  assertEquals(res.status, 400);
  assertEquals((await res.json()).issues[0].path, ["status"]);
  const read = await send(app, "GET", `/api/tasks/${task.id}`, undefined, token);
  assertEquals((await read.json()).status, "todo");
});

Deno.test("PUT updates and DELETE removes the own task", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const task = await makeTask(app, token, { title: "Draft" });

  const put = await send(app, "PUT", `/api/tasks/${task.id}`, {
    title: "Final",
    status: "done",
    priority: "high",
  }, token);
  assertEquals(put.status, 200);
  const updated = await put.json();
  assertEquals([updated.title, updated.status, updated.priority], [
    "Final",
    "done",
    "high",
  ]);

  const del = await send(app, "DELETE", `/api/tasks/${task.id}`, undefined, token);
  assertEquals(del.status, 200);
  assertEquals(await del.json(), { ok: true });
  const again = await send(app, "DELETE", `/api/tasks/${task.id}`, undefined, token);
  assertEquals(again.status, 404);
});

Deno.test("user B cannot read, change, delete or list user A's task", async () => {
  const app = await freshApp();
  const a = await login(app, "a@example.com");
  const b = await login(app, "b@example.com");
  const task = await makeTask(app, a, { title: "A's secret" });

  for (
    const [method, body] of [["GET"], ["PUT", { title: "hacked" }], ["DELETE"]] as const
  ) {
    const res = await send(app, method, `/api/tasks/${task.id}`, body, b);
    assertEquals(res.status, 404, method);
    assertEquals((await res.json()).error, "task not found");
  }
  // B only sees B's own welcome task
  const list = await (await send(app, "GET", "/api/tasks", undefined, b)).json();
  assertEquals(list.total, 1);
  assertEquals(list.items[0].title.startsWith("Welcome"), true);

  // and A's task is untouched
  const mine = await (await send(app, "GET", `/api/tasks/${task.id}`, undefined, a))
    .json();
  assertEquals(mine.title, "A's secret");
});

Deno.test("a malformed or unknown id is 404", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  for (const id of ["abc", "0", "-1", "1.5", "999"]) {
    const res = await send(app, "GET", `/api/tasks/${id}`, undefined, token);
    assertEquals(res.status, 404, id);
  }
});

Deno.test("pagination: 3 tasks, page 2 with limit 2 holds the oldest one", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  // Every new account starts with a welcome task (id 1). Remove it to count only ours.
  await send(app, "DELETE", "/api/tasks/1", undefined, token);
  for (const title of ["first", "second", "third"]) await makeTask(app, token, { title });

  const res = await send(app, "GET", "/api/tasks?page=2&limit=2", undefined, token);
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals([body.page, body.limit, body.total], [2, 2, 3]);
  assertEquals(body.items.map((t: { title: string }) => t.title), ["first"]);
});

Deno.test("list defaults to page 1, limit 20, and filters by status", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  await makeTask(app, token, { title: "a", status: "done" });
  await makeTask(app, token, { title: "b" });
  await makeTask(app, token, { title: "c", status: "done" });

  const all = await (await send(app, "GET", "/api/tasks", undefined, token)).json();
  assertEquals([all.page, all.limit, all.total], [1, 20, 4]); // 3 + the welcome task

  const done = await (await send(app, "GET", "/api/tasks?status=done", undefined, token))
    .json();
  assertEquals(done.total, 2);
  assertEquals(done.items.every((t: { status: string }) => t.status === "done"), true);
});

Deno.test("a bad query string is 400, not a crash", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  for (const q of ["page=abc", "page=0", "limit=1000", "limit=0", "status=finished"]) {
    const res = await send(app, "GET", `/api/tasks?${q}`, undefined, token);
    assertEquals(res.status, 400, q);
    assertEquals((await res.json()).error, "validation failed");
  }
});

Deno.test("an unknown route answers 404 in the same error shape", async () => {
  const app = await freshApp();
  const res = await app.request("/nope");
  assertEquals(res.status, 404);
  assertEquals(await errorOf(res), { error: "not found", issues: [] });
});
