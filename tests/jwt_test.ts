// STUDENT NAME, STUDENT NUMBER
// Bonus 7: JWT instead of sessions.
import { assertEquals } from "@std/assert";
import { signToken, verifyToken } from "../src/auth.ts";
import { freshApp, login, send } from "./helpers.ts";

const status = async (app: Awaited<ReturnType<typeof freshApp>>, token: string) =>
  (await send(app, "GET", "/api/tasks", undefined, token)).status;

Deno.test("a token with one changed character is 401", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  assertEquals(await status(app, token), 200);

  // Change one character in the payload: the signature no longer matches.
  const [h, p, s] = token.split(".");
  const i = 10;
  const tampered = `${h}.${p.slice(0, i)}${p[i] === "A" ? "B" : "A"}${
    p.slice(i + 1)
  }.${s}`;
  assertEquals(await status(app, tampered), 401);
});

Deno.test("an expired token is 401", async () => {
  const app = await freshApp();
  await login(app, "a@example.com");
  const tenSecondsAgo = Math.floor(Date.now() / 1000) - 10;
  const expired = await signToken(app.config.JWT_SECRET, 1, "user", tenSecondsAgo);
  assertEquals(await status(app, expired), 401);
});

Deno.test("a token signed with another secret is 401", async () => {
  const app = await freshApp();
  await login(app, "a@example.com");
  const foreign = await signToken("some-other-secret", 1);
  assertEquals(await status(app, foreign), 401);
});

Deno.test("an unsigned token (alg none) is refused", async () => {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "");
  const none = `${b64({ alg: "none" })}.${b64({ sub: "1", exp: 9999999999 })}.`;
  assertEquals(await verifyToken("dev-secret", none), null);
});

Deno.test("the token carries the user id in sub and expires after one hour", async () => {
  const app = await freshApp();
  const token = await login(app, "a@example.com");
  const payload = JSON.parse(
    atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
  );
  assertEquals(payload.sub, "1");
  assertEquals(payload.exp - payload.iat, 3600);
});
