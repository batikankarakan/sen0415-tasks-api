// STUDENT NAME, STUDENT NUMBER
// Bonus 15: rate limit on login.
import { assert, assertEquals } from "@std/assert";
import { LoginLimiter } from "../src/ratelimit.ts";
import { freshApp, send } from "./helpers.ts";

const creds = { email: "a@example.com", password: "secret123" };
const wrong = { ...creds, password: "wrongpass" };

Deno.test("5 failures, then the 6th try is 429 with Retry-After, even with the right password", async () => {
  const app = await freshApp();
  await send(app, "POST", "/auth/register", creds);
  for (let i = 0; i < 5; i++) {
    assertEquals((await send(app, "POST", "/auth/login", wrong)).status, 401);
  }
  const res = await send(app, "POST", "/auth/login", creds);
  assertEquals(res.status, 429);
  const retry = Number(res.headers.get("retry-after"));
  assert(retry > 0 && retry <= 60, `Retry-After was ${retry}`);
  assertEquals((await res.json()).error, "too many failed logins, try again later");
});

Deno.test("a successful login clears the counter", async () => {
  const app = await freshApp();
  await send(app, "POST", "/auth/register", creds);
  for (let i = 0; i < 4; i++) await send(app, "POST", "/auth/login", wrong);
  assertEquals((await send(app, "POST", "/auth/login", creds)).status, 200);
  for (let i = 0; i < 4; i++) await send(app, "POST", "/auth/login", wrong);
  assertEquals((await send(app, "POST", "/auth/login", creds)).status, 200); // not blocked
});

Deno.test("one blocked email does not block another one", async () => {
  const app = await freshApp();
  await send(app, "POST", "/auth/register", {
    email: "b@example.com",
    password: "secret123",
  });
  for (let i = 0; i < 6; i++) await send(app, "POST", "/auth/login", wrong);
  const other = await send(app, "POST", "/auth/login", {
    email: "b@example.com",
    password: "secret123",
  });
  assertEquals(other.status, 200);
});

Deno.test("after the window the count starts again from 0", async () => {
  const kv = await Deno.openKv(":memory:");
  const limiter = new LoginLimiter(kv, 5, 60_000);
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) await limiter.recordFailure("x", t0);
  assertEquals(await limiter.retryAfter("x", t0 + 1_000), 59);
  assertEquals(await limiter.retryAfter("x", t0 + 60_000), null); // window over
  assertEquals((await limiter.recordFailure("x", t0 + 61_000)).n, 1);
  kv.close();
});

Deno.test("parallel failures are all counted (atomic check-and-set)", async () => {
  const kv = await Deno.openKv(":memory:");
  const limiter = new LoginLimiter(kv);
  await Promise.all(Array.from({ length: 10 }, () => limiter.recordFailure("y")));
  const { value } = await kv.get<{ n: number }>(["login-fail", "y"]);
  assertEquals(value?.n, 10);
  kv.close();
});
