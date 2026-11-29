// STUDENT NAME, STUDENT NUMBER
// Bonus 10: logging and request ids.
import { assert, assertEquals, assertMatch } from "@std/assert";
import { freshApp, login, send } from "./helpers.ts";

Deno.test("every response has an x-request-id, and error bodies quote the same id", async () => {
  const app = await freshApp();
  const ok = await app.request("/health");
  assertMatch(ok.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/);

  const missing = await app.request("/nope");
  const id = missing.headers.get("x-request-id");
  assertEquals((await missing.json()).requestId, id);
});

Deno.test("one JSON log line per request with method, path, status, ms and the id", async () => {
  const app = await freshApp();
  const res = await app.request("/nope");
  assertEquals(app.logs.length, 1);
  const line = JSON.parse(app.logs[0]);
  assertEquals([line.method, line.path, line.status], ["GET", "/nope", 404]);
  assertEquals(typeof line.ms, "number");
  assertEquals(line.requestId, res.headers.get("x-request-id"));
});

Deno.test("no log line contains a password or a token", async () => {
  const app = await freshApp();
  const password = "very-secret-password";
  const token = await login(app, "a@example.com", password);
  await send(app, "GET", "/api/tasks", undefined, token);
  await send(app, "POST", "/auth/login", {
    email: "a@example.com",
    password: "wrong-password",
  });

  assertEquals(app.logs.length, 4);
  const all = app.logs.join("\n");
  assert(!all.includes(password));
  assert(!all.includes("wrong-password"));
  assert(!all.includes(token));
  assert(!all.includes(token.split(".")[2])); // not even the signature part
  // the logged-in request knows who called
  assertEquals(JSON.parse(app.logs[2]).userId, 1);
});
