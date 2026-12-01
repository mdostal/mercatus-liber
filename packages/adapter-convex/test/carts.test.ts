// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { anyApi } from "convex/server";
import { describe, expect, it } from "vitest";
import schema from "../convex-functions/schema.js";
import { createConvexCartRepository } from "../src/carts.js";
import type { ConvexClientLike } from "../src/index.js";

const modules = {
  "../convex-functions/_generated/server.js": async () => ({}),
  "../convex-functions/carts.ts": () => import("../convex-functions/carts.js"),
};

function repository() {
  const t = convexTest(schema, modules);
  const reference = (name: string) => {
    const [file, fn] = name.split(":") as [string, string];
    return anyApi[file]![fn]! as never;
  };
  const client: ConvexClientLike = {
    query: (name, args) => t.query(reference(name), args as never),
    mutation: (name, args) => t.mutation(reference(name), args as never),
  };
  return createConvexCartRepository(client);
}

describe("Convex cart repository (real functions under convex-test)", () => {
  it("returns null for an unknown cart and round-trips every line field", async () => {
    const carts = repository();
    expect(await carts.get("nope")).toBeNull();
    const cart = {
      id: "c1",
      items: [
        { skuId: "s1", quantity: 2, priceSnapshot: { amount: 2500, currency: "USD" } },
        {
          skuId: "s2",
          quantity: 1,
          priceSnapshot: { amount: 3750, currency: "USD" },
          lineId: "l1",
          customizationNote: "Name: Sarah",
          customization: { finish: "mix", colorMode: "palette" as const, colors: { crown: "navy" }, name: "Sarah" },
        },
      ],
    };
    await carts.save(cart);
    expect(await carts.get("c1")).toEqual(cart);
  });

  it("replaces a cart on save, as the in-memory repository does", async () => {
    const carts = repository();
    await carts.save({ id: "c1", items: [{ skuId: "s1", quantity: 1, priceSnapshot: { amount: 100, currency: "USD" } }] });
    await carts.save({ id: "c1", items: [] });
    expect(await carts.get("c1")).toEqual({ id: "c1", items: [] });
  });
});
