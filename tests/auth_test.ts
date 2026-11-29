// STUDENT NAME, STUDENT NUMBER
import { assert, assertEquals, assertMatch } from "@std/assert";
import { errorOf, freshApp, send } from "./helpers.ts";

const alice = { email: "alice@example.com", password: "secret123" };

Deno.test("register answers 201 with id and email, never the hash", async () => {
  const app = await freshApp();
  const res = await send(app, "POST", "/auth/register", alice);
  assertEquals(res.status, 201);
  const body = await res.json();
  assertEquals(body.email, alice.email);
  assertEquals(typeof body.id, "number");
  assertEquals(body.passwordHash, undefined);
  assert(!JSON.stringify(body).includes(alice.password));
});

Deno.test("register with a taken email is 409, also with other capitals", async () => {
  const app = await freshApp();
  await send(app, "POST", "/auth/register", alice);
  const res = await send(app, "POST", "/auth/register", {
    ...alice,
    email: "ALICE@example.com",
  });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).error, "email already registered");
});

Deno.test("register with a bad body is 400 and lists every issue", async () => {
  const app = await freshApp();
  const res = await send(app, "POST", "/auth/register", {
    email: "nope",
    password: "short",
  });
  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error, "validation failed");
  const paths = body.issues.map((i: { path: string[] }) => i.path[0]).sort();
  assertEquals(paths, ["email", "password"]);
});

Deno.test("register with broken JSON is 400, not 500", async () => {
  const app = await freshApp();
  const res = await app.request("/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{not json",
  });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error, "validation failed");
});

Deno.test("login with the right password returns a token", async () => {
  const app = await freshApp();
  await send(app, "POST", "/auth/register", alice);
  const res = await send(app, "POST", "/auth/login", alice);
  assertEquals(res.status, 200);
  // a JWT: header.payload.signature, base64url
  assertMatch((await res.json()).token, /^[\w-]+\.[\w-]+\.[\w-]+$/);
});

Deno.test("wrong password and unknown email give the same 401", async () => {
  const app = await freshApp();
  await send(app, "POST", "/auth/register", alice);
  const wrongPw = await send(app, "POST", "/auth/login", {
    ...alice,
    password: "wrongpass",
  });
  const noUser = await send(app, "POST", "/auth/login", {
    email: "bob@example.com",
    password: "secret123",
  });
  assertEquals(wrongPw.status, 401);
  assertEquals(noUser.status, 401);
  assertEquals(await errorOf(wrongPw), await errorOf(noUser));
});

Deno.test("login with a bad body is 400", async () => {
  const app = await freshApp();
  const res = await send(app, "POST", "/auth/login", { email: "alice@example.com" });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).issues[0].path, ["password"]);
});
