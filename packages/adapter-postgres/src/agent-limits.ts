import type { Pool } from "pg";

/*
 * Shared counters for @mercatus-liber/agent-commerce, in the store's own database, so the
 * per-client rate limit and Idempotency-Key replays hold across serverless instances. The
 * shapes match agent-commerce's RateLimitStore and IdempotencyStore structurally, so this
 * package doesn't depend on it.
 */

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS agent_rate_limits (
  key TEXT NOT NULL,
  window_start BIGINT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
);
CREATE TABLE IF NOT EXISTS agent_idempotency (
  key TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  status INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

function schema(pool: Pool) {
  let ready: Promise<unknown> | undefined;
  return (): Promise<unknown> => {
    ready ??= pool.query(SCHEMA_SQL).catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    return ready;
  };
}

/** A RateLimitStore for agent-commerce's createRateLimiter. Old windows are cleared now and then. */
export function createPostgresRateLimitStore(pool: Pool): { increment(key: string, windowStart: number): Promise<number> } {
  const ensure = schema(pool);
  let lastSweep = 0;
  return {
    async increment(key, windowStart) {
      await ensure();
      const { rows } = await pool.query<{ count: number }>(
        `INSERT INTO agent_rate_limits (key, window_start, count) VALUES ($1, $2, 1)
         ON CONFLICT (key, window_start) DO UPDATE SET count = agent_rate_limits.count + 1
         RETURNING count`,
        [key, windowStart],
      );
      if (windowStart - lastSweep > 10 * 60_000) {
        lastSweep = windowStart;
        await pool.query("DELETE FROM agent_rate_limits WHERE window_start < $1", [windowStart - 60 * 60_000]);
      }
      return Number(rows[0]?.count ?? 1);
    },
  };
}

type Replay = { fingerprint: string; status: number; body: string };

/** An IdempotencyStore for agent-commerce's UCP and ACP endpoints. Entries last 24 hours. */
export function createPostgresIdempotencyStore(pool: Pool): { get(key: string): Promise<Replay | null>; set(key: string, value: Replay): Promise<void> } {
  const ensure = schema(pool);
  return {
    async get(key) {
      await ensure();
      const { rows } = await pool.query<Replay>(
        "SELECT fingerprint, status, body FROM agent_idempotency WHERE key = $1 AND created_at > now() - interval '24 hours'",
        [key],
      );
      return rows[0] ? { fingerprint: rows[0].fingerprint, status: Number(rows[0].status), body: rows[0].body } : null;
    },
    async set(key, value) {
      await ensure();
      await pool.query(
        `INSERT INTO agent_idempotency (key, fingerprint, status, body) VALUES ($1, $2, $3, $4)
         ON CONFLICT (key) DO UPDATE SET fingerprint = EXCLUDED.fingerprint, status = EXCLUDED.status, body = EXCLUDED.body, created_at = now()`,
        [key, value.fingerprint, value.status, value.body],
      );
      if (Math.random() < 0.02) await pool.query("DELETE FROM agent_idempotency WHERE created_at < now() - interval '24 hours'");
    },
  };
}
