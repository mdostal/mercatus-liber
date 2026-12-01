import { PGlite } from "@electric-sql/pglite";
import type { Order } from "@mercatus-liber/checkout-orders";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";
import { createPostgresOrderRepository } from "../src/orders.js";

function poolFor(db: PGlite): Pool {
  const query = async (text: string, values?: unknown[]) => {
    if (values) return db.query(text, values);
    const results = await db.exec(text);
    return results[results.length - 1];
  };
  return { query } as unknown as Pool;
}

const order = (id: string, cartId: string, createdAt: string) =>
  ({
    id,
    cartId,
    idempotencyKey: `k-${id}`,
    items: [{ skuId: "s1", quantity: 1, priceAtPurchase: { amount: 100, currency: "USD" } }],
    status: "pending_payment",
    shippingInfo: { name: "A", email: "a@b.co", address: "" },
    paymentSessionId: null,
    discountTotal: { amount: 0, currency: "USD" },
    appliedPromotionCode: null,
    createdAt,
  }) as unknown as Order;

describe("orders by cart (Postgres, PGlite)", () => {
  it("lists a cart's orders oldest first", { timeout: 30_000 }, async () => {
    const repository = createPostgresOrderRepository(poolFor(new PGlite()));
    await repository.save(order("o2", "c1", "2026-12-01T00:00:02.000Z"));
    await repository.save(order("o1", "c1", "2026-12-01T00:00:01.000Z"));
    await repository.save(order("o3", "c2", "2026-12-01T00:00:03.000Z"));
    expect((await repository.listByCartId!("c1")).map((o) => o.id)).toEqual(["o1", "o2"]);
    expect(await repository.listByCartId!("nope")).toEqual([]);
  });
});
