// STUDENT NAME, STUDENT NUMBER
// Bonus 15: after 5 failed logins for one email within a minute, answer 429.
// The counters live in Deno KV, so they survive a restart of the server.

type Entry = { n: number; reset: number }; // failures so far, and when the window ends

export class LoginLimiter {
  constructor(private kv: Deno.Kv, private max = 5, private windowMs = 60_000) {}

  #key = (email: string) => ["login-fail", email];

  /** Seconds to wait if this email is blocked right now, otherwise null. */
  async retryAfter(email: string, now = Date.now()): Promise<number | null> {
    const { value } = await this.kv.get<Entry>(this.#key(email));
    if (!value || value.reset <= now || value.n < this.max) return null;
    return Math.ceil((value.reset - now) / 1000);
  }

  /**
   * Count one failure. The read and the write are one atomic operation: if another
   * request changed the counter in between, the check fails and we try again, so two
   * parallel failures can never be counted as one.
   */
  async recordFailure(email: string, now = Date.now()) {
    const key = this.#key(email);
    while (true) {
      const current = await this.kv.get<Entry>(key);
      const old = current.value;
      const next: Entry = !old || old.reset <= now
        ? { n: 1, reset: now + this.windowMs } // no window or an old one: start again
        : { n: old.n + 1, reset: old.reset };
      const res = await this.kv.atomic().check(current)
        .set(key, next, { expireIn: next.reset - now }) // KV forgets it by itself
        .commit();
      if (res.ok) return next;
    }
  }

  /** A successful login clears the counter. */
  async reset(email: string) {
    await this.kv.delete(this.#key(email));
  }
}
