// STUDENT NAME, STUDENT NUMBER
// Bonus 13: WebSocket live updates. Each user only hears about their own tasks.

export type LiveEvent = {
  type: "task.created" | "task.updated" | "task.deleted" | "task.restored";
  task: { id: number } & Record<string, unknown>;
};

export class Hub {
  #sockets = new Map<number, Set<WebSocket>>(); // user id -> that user's open sockets

  add(userId: number, socket: WebSocket) {
    const set = this.#sockets.get(userId) ?? new Set();
    set.add(socket);
    this.#sockets.set(userId, set);
  }

  remove(userId: number, socket: WebSocket) {
    const set = this.#sockets.get(userId);
    set?.delete(socket);
    if (set?.size === 0) this.#sockets.delete(userId); // no empty sets left behind
  }

  /** Send to every open socket of this user, and of nobody else. */
  publish(userId: number, event: LiveEvent) {
    const message = JSON.stringify(event);
    for (const socket of this.#sockets.get(userId) ?? []) {
      if (socket.readyState === WebSocket.OPEN) socket.send(message);
    }
  }

  count(userId: number) {
    return this.#sockets.get(userId)?.size ?? 0;
  }
}
