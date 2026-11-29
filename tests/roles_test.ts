// STUDENT NAME, STUDENT NUMBER
// Bonus 9: roles.
import { assertEquals } from "@std/assert";
import { freshApp, login, send } from "./helpers.ts";

const ADMIN = { ADMIN_EMAIL: "boss@example.com" };

Deno.test("GET /api/admin/users without a token is 401", async () => {
  const app = await freshApp({ config: ADMIN });
  const res = await app.request("/api/admin/users");
  assertEquals(res.status, 401);
  assertEquals((await res.json()).error, "unauthorized");
});

Deno.test("GET /api/admin/users as a normal user is 403", async () => {
  const app = await freshApp({ config: ADMIN });
  const token = await login(app, "someone@example.com");
  const res = await send(app, "GET", "/api/admin/users", undefined, token);
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error, "forbidden");
});

Deno.test("GET /api/admin/users as the ADMIN_EMAIL user is 200 with every user", async () => {
  const app = await freshApp({ config: ADMIN });
  await login(app, "someone@example.com");
  const reg = await send(app, "POST", "/auth/register", {
    email: "Boss@Example.com", // the email is compared lower-cased
    password: "secret123",
  });
  assertEquals((await reg.json()).role, "admin");
  const token = await login(app, "boss@example.com");

  const res = await send(app, "GET", "/api/admin/users", undefined, token);
  assertEquals(res.status, 200);
  const rows = await res.json();
  assertEquals(rows.map((r: { email: string }) => r.email), [
    "someone@example.com",
    "boss@example.com",
  ]);
  assertEquals(rows.map((r: { role: string }) => r.role), ["user", "admin"]);
});

Deno.test("an admin still only sees their own tasks on /api/tasks", async () => {
  const app = await freshApp({ config: ADMIN });
  const user = await login(app, "someone@example.com");
  await send(app, "POST", "/api/tasks", { title: "private" }, user);
  const admin = await login(app, "boss@example.com");
  const list = await (await send(app, "GET", "/api/tasks", undefined, admin)).json();
  assertEquals(list.total, 1); // only the admin's welcome task
});
