import type { Product, Sku } from "@mercatus-liber/core";
import { describe, expect, it } from "vitest";
import { createAgentRoutes, type AgentCommerceDeps } from "../src/index.js";

const usd = (amount: number) => ({ amount, currency: "USD" });
const cap = { id: "p1", slug: "cap", title: "Cap", description: "A cap.", identifyingAttributeKeys: ["size"], status: "active", images: [{ url: "/cap.jpg", alt: "Cap" }] } as unknown as Product;
const sku = { id: "s1", productId: "p1", identifyingAttributes: [{ key: "size", value: "M" }], price: usd(2500), status: "active" } as unknown as Sku;

function deps(canShop = true): AgentCommerceDeps {
  return {
    store: { name: "Caps", description: "Caps.", url: "https://caps.example", currency: "USD" },
    urls: {
      product: (slug) => `https://caps.example/p/${slug}`,
      cart: "https://caps.example/cart",
      checkoutSuccess: "https://caps.example/thanks",
      checkoutCancel: "https://caps.example/cart",
      mcp: "https://caps.example/mcp",
      feed: "https://caps.example/feed.jsonl",
    },
    catalog: {
      getProductBySlug: async (slug) => (slug === "cap" ? cap : null),
      getProduct: async (id) => (id === "p1" ? cap : null),
      getSku: async (id) => (id === "s1" ? sku : null),
      listSkusByProduct: async () => [sku],
      isInStore: async () => true,
    },
    search: { query: async () => [{ id: "p1", title: "Cap", description: "A cap." }] },
    cart: { createCart: async () => ({ id: "c1" }), getCart: async () => null, addItem: async () => {}, updateQuantity: async () => {}, removeItem: async () => {} },
    checkout: { startCheckout: async () => ({ order: { id: "o1", status: "pending_payment" }, redirectUrl: "https://pay.example/o1" }), getOrder: async () => null },
    canShop,
  };
}

describe("createAgentRoutes", () => {
  const get = (routes: ReturnType<typeof createAgentRoutes>, path: string) => routes(new Request(`https://caps.example${path}`));

  it("serves every agent path and passes others through", async () => {
    const routes = createAgentRoutes(() => deps());
    expect(await (await get(routes, "/llms.txt"))!.text()).toContain("# Caps");
    expect(((await (await get(routes, "/.well-known/mcp.json"))!.json()) as { remotes: { url: string }[] }).remotes[0]!.url).toBe("https://caps.example/mcp");
    expect(await (await get(routes, "/feed.jsonl"))!.text()).toContain('"item_id":"s1"');
    expect(((await (await get(routes, "/.well-known/ucp"))!.json()) as { ucp: { services: Record<string, { endpoint: string }[]> } }).ucp.services["dev.ucp.shopping"]![0]!.endpoint).toBe(
      "https://caps.example/ucp/v1",
    );
    expect((await get(routes, "/.well-known/acp.json"))!.status).toBe(404);
    const tools = await routes(
      new Request("https://caps.example/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      }),
    );
    expect(await tools!.text()).toContain("search_products");
    expect(await get(routes, "/products/cap")).toBeNull();
  });

  it("honours a base path, the off switch, ACP keys and browse-only stores", async () => {
    const mounted = createAgentRoutes(() => deps(), { basePath: "/shop/", acpApiKeys: ["k"] });
    expect((await get(mounted, "/shop/llms.txt"))!.status).toBe(200);
    expect(await get(mounted, "/llms.txt")).toBeNull();
    expect((await get(mounted, "/shop/.well-known/acp.json"))!.status).toBe(200);
    const off = createAgentRoutes(() => deps(), { env: { AGENT_ACCESS: "off" } });
    expect((await get(off, "/llms.txt"))!.status).toBe(404);
    expect((await get(off, "/feed.jsonl"))!.status).toBe(404);
    const browseOnly = createAgentRoutes(() => deps(false));
    expect((await get(browseOnly, "/.well-known/ucp"))!.status).toBe(404);
    expect(await (await get(browseOnly, "/llms.txt"))!.text()).toContain("Agent carts aren't available");
  });
});
