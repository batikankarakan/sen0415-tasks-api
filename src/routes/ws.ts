// STUDENT NAME, STUDENT NUMBER
// Bonus 13: GET /ws?token=... opens a WebSocket that receives my task changes.
import type { OpenAPIHono } from "@hono/zod-openapi";
import { type Env, verifyToken } from "../auth.ts";
import type { Services } from "../app.ts";
import { fail } from "../http.ts";

export function wsRoutes(app: OpenAPIHono<Env>, s: Services) {
  app.get("/ws", async (c) => {
    // A browser cannot set headers on a WebSocket, so the token comes in the query.
    // It is checked before the upgrade: no socket is ever opened for a stranger.
    const caller = await verifyToken(s.config.JWT_SECRET, c.req.query("token") ?? "");
    if (caller === null) return fail(c, 401, "unauthorized");
    c.set("userId", caller.userId); // so the request log line knows who connected
    if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
      return fail(c, 400, "expected a websocket upgrade");
    }

    const { socket, response } = Deno.upgradeWebSocket(c.req.raw);
    socket.onopen = () => {
      s.hub.add(caller.userId, socket);
      socket.send(JSON.stringify({ type: "hello", userId: caller.userId }));
    };
    socket.onclose = () => s.hub.remove(caller.userId, socket);
    socket.onerror = () => s.hub.remove(caller.userId, socket);
    return response;
  });
}
