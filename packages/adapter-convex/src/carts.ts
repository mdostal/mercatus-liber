import type { Cart, CartRepository } from "@mercatus-liber/cart";
import type { ConvexClientLike } from "./index.js";

interface CartDoc {
  value: string;
}

/** Convex-backed CartRepository: carts survive between requests on serverless. Deploy convex-functions/carts.ts first. */
export function createConvexCartRepository(client: ConvexClientLike): CartRepository {
  return {
    async get(id) {
      const doc = (await client.query("carts:get", { externalId: id })) as CartDoc | null;
      return doc ? (JSON.parse(doc.value) as Cart) : null;
    },
    async save(cart) {
      await client.mutation("carts:save", { externalId: cart.id, value: JSON.stringify(cart), updatedAt: new Date().toISOString() });
    },
  };
}
