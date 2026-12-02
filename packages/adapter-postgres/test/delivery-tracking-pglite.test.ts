import { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { describeDeliveryStoreContract } from "../../shipping/test/delivery-store-contract.js";
import { createPostgresDeliveryTrackingStore } from "../src/delivery-tracking.js";

function poolFor(db: PGlite): Pool {
  const query = async (text: string, values?: unknown[]) => {
    if (values) return db.query(text, values);
    const results = await db.exec(text);
    return results[results.length - 1];
  };
  return { query } as unknown as Pool;
}

// Real SQL through PGlite: the same contract the in-memory store runs.
describeDeliveryStoreContract("Postgres (PGlite)", async () => createPostgresDeliveryTrackingStore(poolFor(new PGlite())), { timeout: 30_000 });
