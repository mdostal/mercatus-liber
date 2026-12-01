import { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";
import { createPostgresIdempotencyStore, createPostgresRateLimitStore } from "../src/agent-limits.js";

function poolFor(db: PGlite): Pool {
  const query = async (text: string, values?: unknown[]) => {
    if (values) return db.query(text, values);
    const results = await db.exec(text);
    return results[results.length - 1];
  };
  return { query } as unknown as Pool;
}

describe("agent limits in Postgres", () => {
  it("counts hits per client and window, shared by every instance on the database", { timeout: 30_000 }, async () => {
    const pool = poolFor(new PGlite());
    const one = createPostgresRateLimitStore(pool);
    const two = createPostgresRateLimitStore(pool);
    expect(await one.increment("1.2.3.4", 60_000)).toBe(1);
    expect(await two.increment("1.2.3.4", 60_000)).toBe(2);
    expect(await one.increment("5.6.7.8", 60_000)).toBe(1);
    expect(await one.increment("1.2.3.4", 120_000)).toBe(1);
  });

  it("replays a stored response by key", { timeout: 30_000 }, async () => {
    const store = createPostgresIdempotencyStore(poolFor(new PGlite()));
    expect(await store.get("k")).toBeNull();
    await store.set("k", { fingerprint: "{}", status: 201, body: '{"id":"c1"}' });
    expect(await store.get("k")).toEqual({ fingerprint: "{}", status: 201, body: '{"id":"c1"}' });
  });
});
