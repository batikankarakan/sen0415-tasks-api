// STUDENT NAME, STUDENT NUMBER
// Bonus 6 (option B): a small generic pool, written by hand.

export class Pool<T> {
  #idle: T[];
  #waiting: ((item: T) => void)[] = [];
  readonly size: number;

  constructor(items: T[]) {
    if (items.length === 0) throw new Error("a pool needs at least one item");
    this.#idle = [...items];
    this.size = items.length;
  }

  /** Give an idle item now, or a promise that resolves when one is released. */
  acquire(): Promise<T> {
    const item = this.#idle.pop();
    if (item !== undefined) return Promise.resolve(item);
    return new Promise((resolve) => this.#waiting.push(resolve)); // first come, first served
  }

  release(item: T) {
    const next = this.#waiting.shift();
    if (next) next(item); // hand it straight to the next waiter, it never becomes idle
    else this.#idle.push(item);
  }

  /** Borrow an item for the length of fn. It is given back even when fn throws. */
  async use<R>(fn: (item: T) => Promise<R>): Promise<R> {
    const item = await this.acquire();
    try {
      return await fn(item);
    } finally {
      this.release(item);
    }
  }

  /** For /readyz and the tests: how busy the pool is right now. */
  stats() {
    return {
      size: this.size,
      idle: this.#idle.length,
      inUse: this.size - this.#idle.length,
      waiting: this.#waiting.length,
    };
  }
}
