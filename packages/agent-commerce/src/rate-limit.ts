/**
 * A fixed-window request counter. The default store is in memory, so on serverless each
 * instance counts separately: a best-effort brake, not a guarantee. Pass a shared
 * `RateLimitStore` (the store's own database) for a real limit.
 */
export interface RateLimitStore {
  /** Adds one hit to `key` in the window starting at `windowStart` and returns the count. */
  increment(key: string, windowStart: number): Promise<number>;
}

export function createInMemoryRateLimitStore(maxKeys = 10_000): RateLimitStore {
  const counts = new Map<string, number>();
  return {
    async increment(key, windowStart) {
      const id = `${windowStart}:${key}`;
      const next = (counts.get(id) ?? 0) + 1;
      counts.set(id, next);
      if (counts.size > maxKeys) {
        for (const existing of counts.keys()) {
          if (!existing.startsWith(`${windowStart}:`)) counts.delete(existing);
        }
        if (counts.size > maxKeys) counts.clear();
      }
      return next;
    },
  };
}

/** Who a request counts against: the first forwarded-for address, else "anonymous". */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "anonymous";
}

export function createRateLimiter(options: { perMinute: number; store?: RateLimitStore; now?: () => number; key?: (request: Request) => string }) {
  const store = options.store ?? createInMemoryRateLimitStore();
  const now = options.now ?? Date.now;
  const key = options.key ?? clientKey;
  return async (request: Request): Promise<boolean> => {
    const windowStart = Math.floor(now() / 60_000) * 60_000;
    return (await store.increment(key(request), windowStart)) <= options.perMinute;
  };
}
