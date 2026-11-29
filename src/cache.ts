// STUDENT NAME, STUDENT NUMBER
// Bonus 16: GET /api/tasks/:id is cached in Deno KV for 60 seconds.

/**
 * The key holds the user id as well as the task id, so one user can never be served
 * another user's cached task, even if the ids were guessed.
 */
export class TaskCache<T> {
  constructor(private kv: Deno.Kv, private ttlMs = 60_000) {}

  key = (userId: number, id: number) => ["task", userId, id];

  async get(userId: number, id: number): Promise<T | null> {
    return (await this.kv.get<T>(this.key(userId, id))).value;
  }

  async set(userId: number, id: number, value: T) {
    await this.kv.set(this.key(userId, id), value, { expireIn: this.ttlMs });
  }

  /** Called after every change to the task, so it is never served stale. */
  async drop(userId: number, id: number) {
    await this.kv.delete(this.key(userId, id));
  }
}
