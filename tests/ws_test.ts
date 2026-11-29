// STUDENT NAME, STUDENT NUMBER
// Bonus 13: WebSocket live updates.
import { assertEquals } from "@std/assert";
import { freshApp, login, send } from "./helpers.ts";

Deno.test("GET /ws without a token or with a bad token is 401", async () => {
  const app = await freshApp();
  assertEquals((await app.request("/ws")).status, 401);
  const res = await app.request("/ws?token=not-a-jwt");
  assertEquals(res.status, 401);
  assertEquals((await res.json()).error, "unauthorized");
});

/** Open a socket and collect its messages; resolves once the server said hello. */
function connect(port: number, token: string) {
  const socket = new WebSocket(`ws://localhost:${port}/ws?token=${token}`);
  const messages: { type: string; task?: { title: string } }[] = [];
  const ready = new Promise<void>((resolve) => {
    socket.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === "hello") resolve();
      else messages.push(msg);
    };
  });
  const closed = new Promise<void>((resolve) => (socket.onclose = () => resolve()));
  return { socket, messages, ready, closed };
}

Deno.test("two tabs of user A both see A's new task at once; user B sees nothing", async () => {
  const app = await freshApp();
  const a = await login(app, "a@example.com");
  const b = await login(app, "b@example.com");
  const server = Deno.serve({ port: 0, onListen: () => {} }, app.fetch);
  const { port } = server.addr;

  const tab1 = connect(port, a);
  const tab2 = connect(port, a);
  const other = connect(port, b);
  await Promise.all([tab1.ready, tab2.ready, other.ready]);
  assertEquals(app.hub.count(1), 2);

  await send(app, "POST", "/api/tasks", { title: "live!" }, a);
  await new Promise((r) => setTimeout(r, 50)); // let the messages arrive

  assertEquals(tab1.messages.map((m) => [m.type, m.task?.title]), [[
    "task.created",
    "live!",
  ]]);
  assertEquals(tab2.messages.length, 1);
  assertEquals(other.messages.length, 0); // never to everyone

  for (const t of [tab1, tab2, other]) t.socket.close();
  await Promise.all([tab1.closed, tab2.closed, other.closed]);
  await new Promise((r) => setTimeout(r, 20));
  assertEquals(app.hub.count(1), 0); // closed sockets are removed
  await server.shutdown();
});
