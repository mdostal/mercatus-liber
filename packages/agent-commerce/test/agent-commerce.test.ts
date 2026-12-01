import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Product, Sku } from "@mercatus-liber/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_TOOL_DEFINITIONS,
  AgentInputError,
  agentToolDefinitions,
  buildProductFeed,
  createCatalogView,
  customizationAgentHooks,
  createInMemoryIdempotencyStore,
  acpDiscovery,
  handleAcpRequest,
  handleUcpRequest,
  ucpProfile,
  productFeedJsonl,
  productJsonLd,
  createAgentToolHandlers,
  createRateLimiter,
  handleAgentMcpRequest,
  resolveAgentAccess,
  storeLlmsTxt,
  storeMcpServerCard,
  type AgentCommerceDeps,
  type ShopperOrder,
} from "../src/index.js";

const usd = (amount: number) => ({ amount, currency: "USD" });

function product(id: string, slug: string, extra: Partial<Product> = {}): Product {
  return { id, slug, title: `T ${slug}`, description: `D ${slug}`, identifyingAttributeKeys: ["size"], status: "active", ...extra } as Product;
}
function sku(id: string, productId: string, extra: Partial<Sku> = {}): Sku {
  return { id, productId, identifyingAttributes: [{ key: "size", value: "M" }], price: usd(2500), status: "active", ...extra } as Sku;
}

function buildDeps() {
  const products = [product("p1", "dad-cap"), product("p2", "draft-hat", { status: "draft" }), product("p3", "other-store-mug")];
  const skus = [sku("s1", "p1"), sku("s2", "p2"), sku("s3", "p3"), sku("s4", "p1", { status: "archived" })];
  const carts = new Map<string, { id: string; items: { skuId: string; quantity: number; priceSnapshot: { amount: number; currency: string } }[] }>();
  const orders = new Map<string, ShopperOrder>();
  let n = 0;
  const startCheckout = vi.fn(async (input: Parameters<AgentCommerceDeps["checkout"]["startCheckout"]>[0]) => {
    const order: ShopperOrder = {
      id: `order-${input.cartId}`,
      cartId: input.cartId,
      status: "pending_payment",
      items: carts.get(input.cartId)!.items.map((item) => ({ skuId: item.skuId, quantity: item.quantity })),
      shippingInfo: { email: input.shippingInfo.email },
    };
    orders.set(order.id, order);
    return { order, redirectUrl: `https://pay.example/${order.id}` };
  });
  const deps: AgentCommerceDeps = {
    store: { name: "The Print Shop", description: "Embroidery and custom prints.", url: "https://shop.example", currency: "USD", shipsTo: ["US"], sandbox: true, policies: { returns: "30 days." } },
    urls: {
      product: (slug) => `https://shop.example/products/${slug}`,
      cart: "https://shop.example/cart",
      checkoutSuccess: "https://shop.example/order/confirmed",
      checkoutCancel: "https://shop.example/cart",
      mcp: "https://shop.example/mcp",
    },
    catalog: {
      getProductBySlug: async (slug) => products.find((p) => p.slug === slug) ?? null,
      getProduct: async (id) => products.find((p) => p.id === id) ?? null,
      getSku: async (id) => skus.find((s) => s.id === id) ?? null,
      listSkusByProduct: async (id) => skus.filter((s) => s.productId === id),
      isInStore: async (p) => p.id !== "p3",
      availableUnits: async (id) => (id === "s1" ? 7 : null),
    },
    search: { query: async () => products.map((p) => ({ id: p.id, title: p.title, description: p.description })) },
    cart: {
      createCart: async () => {
        const cart = { id: `cart-${++n}`, items: [] };
        carts.set(cart.id, cart);
        return { id: cart.id };
      },
      getCart: async (id) => carts.get(id) ?? null,
      addItem: async (cartId, skuId, quantity) => {
        const cart = carts.get(cartId)!;
        const line = cart.items.find((item) => item.skuId === skuId);
        if (line) line.quantity += quantity;
        else cart.items.push({ skuId, quantity, priceSnapshot: usd(2500) });
      },
      updateQuantity: async (cartId, skuId, quantity) => {
        carts.get(cartId)!.items.find((item) => item.skuId === skuId)!.quantity = quantity;
      },
      removeItem: async (cartId, skuId) => {
        const cart = carts.get(cartId)!;
        cart.items = cart.items.filter((item) => item.skuId !== skuId);
      },
    },
    checkout: { startCheckout, getOrder: async (id) => orders.get(id) ?? null, expireUnpaidOrders: vi.fn(async () => []) },
    unpaidOrderMinutes: 60,
  };
  return { deps, startCheckout, orders };
}

describe("resolveAgentAccess", () => {
  it("is on by default and off with false or AGENT_ACCESS=off", () => {
    expect(resolveAgentAccess(undefined)).toMatchObject({ discovery: true, mcp: true, maxQuantityPerLine: 10 });
    expect(resolveAgentAccess(false)).toMatchObject({ discovery: false, mcp: false });
    expect(resolveAgentAccess({ mcp: false })).toMatchObject({ discovery: true, mcp: false });
    expect(resolveAgentAccess({}, { AGENT_ACCESS: "OFF" })).toMatchObject({ discovery: false, mcp: false });
  });
});

describe("shopper tools", () => {
  let built: ReturnType<typeof buildDeps>;
  let tools: ReturnType<typeof createAgentToolHandlers>;
  beforeEach(() => {
    built = buildDeps();
    tools = createAgentToolHandlers(built.deps, resolveAgentAccess(undefined));
  });

  it("offers no admin tools", () => {
    const names = AGENT_TOOL_DEFINITIONS.map((tool) => tool.name);
    for (const admin of ["create_product", "update_product", "manage_cms_page", "adjust_inventory", "manage_line", "provider_catalog_bring_over"]) {
      expect(names).not.toContain(admin);
      expect(tools[admin]).toBeUndefined();
    }
  });

  it("shows only active products from this store", async () => {
    const found = (await tools.search_products!({})) as { results: { slug: string }[] };
    expect(found.results.map((r) => r.slug)).toEqual(["dad-cap"]);
    await expect(tools.get_product!({ slug: "draft-hat" })).rejects.toThrow(/No product/);
    await expect(tools.get_product!({ slug: "other-store-mug" })).rejects.toThrow(/No product/);
    const cap = (await tools.get_product!({ slug: "dad-cap" })) as { variants: { skuId: string; unitsLeft?: number; price: { display: string } }[] };
    expect(cap.variants).toEqual([expect.objectContaining({ skuId: "s1", unitsLeft: 7, available: true, price: expect.objectContaining({ display: "$25.00" }) })]);
  });

  it("refuses SKUs that aren't for sale here and caps quantities", async () => {
    await expect(tools.add_to_cart!({ skuId: "s3" })).rejects.toThrow(/No variant/);
    await expect(tools.add_to_cart!({ skuId: "s4" })).rejects.toThrow(/No variant/);
    await expect(tools.add_to_cart!({ skuId: "s1", quantity: 11 })).rejects.toThrow(/At most 10/);
    const cart = (await tools.add_to_cart!({ skuId: "s1", quantity: 6 })) as { cartId: string };
    await expect(tools.add_to_cart!({ cartId: cart.cartId, skuId: "s1", quantity: 5 })).rejects.toThrow(/At most 10/);
  });

  it("checks out with store-chosen URLs and the cart as the retry key", async () => {
    const cart = (await tools.add_to_cart!({ skuId: "s1", quantity: 2 })) as { cartId: string; subtotal: { amount: number } };
    expect(cart.subtotal.amount).toBe(5000);
    const result = (await tools.start_checkout!({ cartId: cart.cartId, email: "ada@example.com" })) as { checkoutUrl: string };
    expect(result.checkoutUrl).toBe(`https://pay.example/order-${cart.cartId}`);
    expect(built.startCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: expect.stringMatching(new RegExp(`^${cart.cartId}:`)),
        successUrl: "https://shop.example/order/confirmed",
        cancelUrl: "https://shop.example/cart",
        collectAddress: { allowedCountries: ["US"] },
      }),
    );
    expect(built.deps.checkout.expireUnpaidOrders).toHaveBeenCalledWith({ olderThanMinutes: 60 });

    // Same cart, same contents: same key. A changed cart gets a new key, so a new order and link.
    const keyOf = (call: number) => (built.startCheckout.mock.calls[call]![0] as { idempotencyKey: string }).idempotencyKey;
    await tools.start_checkout!({ cartId: cart.cartId, email: "ada@example.com" });
    expect(keyOf(1)).toBe(keyOf(0));
    await tools.update_cart_item!({ cartId: cart.cartId, skuId: "s1", quantity: 3 });
    await tools.start_checkout!({ cartId: cart.cartId, email: "ada@example.com" });
    expect(keyOf(2)).not.toBe(keyOf(0));
    await expect(tools.start_checkout!({ cartId: cart.cartId, email: "nope" })).rejects.toThrow(/email/);

    built.startCheckout.mockResolvedValueOnce({ order: { id: "o-rel", status: "pending_payment" }, redirectUrl: "/demo/x/checkout/sandbox?session=1" });
    const other = (await tools.add_to_cart!({ skuId: "s1" })) as { cartId: string };
    const relative = (await tools.start_checkout!({ cartId: other.cartId, email: "ada@example.com" })) as { checkoutUrl: string };
    expect(relative.checkoutUrl).toBe("https://shop.example/demo/x/checkout/sandbox?session=1");
  });

  it("shows an order only with the matching email, without personal details", async () => {
    const cart = (await tools.add_to_cart!({ skuId: "s1" })) as { cartId: string };
    const { orderId } = (await tools.start_checkout!({ cartId: cart.cartId, email: "Ada@Example.com" })) as { orderId: string };
    await expect(tools.get_order_status!({ orderId, email: "eve@example.com" })).rejects.toThrow("No order with that id and email.");
    await expect(tools.get_order_status!({ orderId: "missing", email: "ada@example.com" })).rejects.toThrow("No order with that id and email.");
    const status = await tools.get_order_status!({ orderId, email: "ada@example.com" });
    expect(status).toEqual({ orderId, status: "pending_payment", items: [{ skuId: "s1", quantity: 1 }] });
  });
});

describe("MCP over HTTP", () => {
  const endpoint = "https://shop.example/mcp";

  function clientFor(deps: AgentCommerceDeps, options: Parameters<typeof handleAgentMcpRequest>[2] = {}) {
    const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => handleAgentMcpRequest(new Request(input, init), deps, options);
    return new Client({ name: "test-agent", version: "1.0.0" }, { capabilities: {} }).connect(
      new StreamableHTTPClientTransport(new URL(endpoint), { fetch: fetchImpl as typeof fetch }),
    );
  }

  it("lets an agent find a product, fill a cart and get a checkout link", async () => {
    const { deps } = buildDeps();
    const client = new Client({ name: "test-agent", version: "1.0.0" }, { capabilities: {} });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(endpoint), {
        fetch: (async (input: string | URL | Request, init?: RequestInit) => handleAgentMcpRequest(new Request(input, init), deps)) as typeof fetch,
      }),
    );
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(AGENT_TOOL_DEFINITIONS.filter((tool) => !tool.requires).map((tool) => tool.name));
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).toBeFalsy();
      return JSON.parse((result.content as { text: string }[])[0]!.text);
    };
    const found = await call("search_products", { query: "cap" });
    const cap = await call("get_product", { slug: found.results[0].slug });
    const cart = await call("add_to_cart", { skuId: cap.variants[0].skuId, quantity: 1 });
    const checkout = await call("start_checkout", { cartId: cart.cartId, email: "ada@example.com" });
    expect(checkout.checkoutUrl).toMatch(/^https:\/\/pay\.example\//);
    await client.close();
  });

  it("returns a fixable error to the agent for bad input", async () => {
    const { deps } = buildDeps();
    const client = new Client({ name: "test-agent", version: "1.0.0" }, { capabilities: {} });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(endpoint), {
        fetch: (async (input: string | URL | Request, init?: RequestInit) => handleAgentMcpRequest(new Request(input, init), deps)) as typeof fetch,
      }),
    );
    const result = await client.callTool({ name: "get_product", arguments: { slug: "nope" } });
    expect(result.isError).toBe(true);
    expect((result.content as { text: string }[])[0]!.text).toMatch(/No product "nope"/);
    await client.close();
  });

  it("is off with AGENT_ACCESS=off and rate-limited when asked", async () => {
    const { deps } = buildDeps();
    await expect(clientFor(deps, { env: { AGENT_ACCESS: "off" } })).rejects.toThrow();
    const off = await handleAgentMcpRequest(new Request(endpoint, { method: "POST", body: "{}" }), deps, { agentAccess: false });
    expect(off.status).toBe(404);

    const allow = createRateLimiter({ perMinute: 1, now: () => 0 });
    const first = await handleAgentMcpRequest(new Request(endpoint, { method: "OPTIONS" }), deps, { allow });
    expect(first.status).toBe(204);
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    expect((await handleAgentMcpRequest(new Request(endpoint, { method: "POST", body, headers }), deps, { allow })).status).not.toBe(429);
    expect((await handleAgentMcpRequest(new Request(endpoint, { method: "POST", body, headers }), deps, { allow })).status).toBe(429);
  });
});

describe("a store that can't hold carts", () => {
  it("offers browsing only, over MCP and in llms.txt", async () => {
    const { deps } = buildDeps();
    const browseOnly = { ...deps, canShop: false };
    const tools = createAgentToolHandlers(browseOnly, resolveAgentAccess(undefined));
    expect(Object.keys(tools).sort()).toEqual(["get_product", "get_store_info", "search_products"]);
    expect(((await tools.get_store_info!({})) as { checkout: string }).checkout).toMatch(/browse/);
    const client = new Client({ name: "test-agent", version: "1.0.0" }, { capabilities: {} });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("https://shop.example/mcp"), {
        fetch: (async (input: string | URL | Request, init?: RequestInit) => handleAgentMcpRequest(new Request(input, init), browseOnly)) as typeof fetch,
      }),
    );
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(["get_store_info", "search_products", "get_product"]);
    await client.close();
    expect(storeLlmsTxt(deps.store, deps.urls, { canShop: false })).not.toContain("add_to_cart");
  });
});

describe("live prices", () => {
  it("quotes the sale price with the regular price beside it, and cart totals from checkout's own pricing", async () => {
    const { deps } = buildDeps();
    const priced: AgentCommerceDeps = {
      ...deps,
      catalog: { ...deps.catalog, salePrice: async (s) => (s.id === "s1" ? usd(1500) : null) },
      checkout: {
        ...deps.checkout,
        previewCheckout: async () => ({ items: [{ skuId: "s1", quantity: 2, unitAmount: usd(1500) }], discountTotal: usd(2000), total: usd(3000), appliedCode: null }),
      },
    };
    const tools = createAgentToolHandlers(priced, resolveAgentAccess(undefined));
    const cap = (await tools.get_product!({ slug: "dad-cap" })) as { variants: { price: { display: string }; regularPrice?: { display: string } }[] };
    expect(cap.variants[0]).toMatchObject({ price: { display: "$15.00" }, regularPrice: { display: "$25.00" } });
    const cart = (await tools.add_to_cart!({ skuId: "s1", quantity: 2 })) as { lines: { unitPrice: { amount: number } }[]; subtotal: { amount: number }; savings?: { amount: number }; note: string };
    expect(cart.lines[0]!.unitPrice.amount).toBe(1500);
    expect(cart.subtotal.amount).toBe(3000);
    expect(cart.savings?.amount).toBe(2000);
    expect(cart.note).toMatch(/already includes/);
  });
});

describe("store-specific notes and tools", () => {
  it("adds the store's own tools and notes, and refuses a clash with a built-in", async () => {
    const { deps } = buildDeps();
    const queueDate = {
      name: "print_queue_start",
      title: "When printing starts",
      description: "The date made-to-order 3D prints start.",
      inputSchema: { type: "object" as const, properties: {} },
      readOnly: true,
      handler: async () => ({ startsOn: "2026-12-01" }),
    };
    const store = { ...deps, store: { ...deps.store, notes: ["3D-printed items start printing Dec 1."] }, extraTools: [queueDate] };
    const tools = createAgentToolHandlers(store, resolveAgentAccess(undefined));
    expect(await tools.print_queue_start!({})).toEqual({ startsOn: "2026-12-01" });
    expect(((await tools.get_store_info!({})) as { notes: string[] }).notes).toEqual(["3D-printed items start printing Dec 1."]);
    expect(storeLlmsTxt(store.store, store.urls, { extraTools: [queueDate] })).toContain("print_queue_start");
    expect(storeLlmsTxt(store.store, store.urls)).toContain("- 3D-printed items start printing Dec 1.");
    const client = new Client({ name: "test-agent", version: "1.0.0" }, { capabilities: {} });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("https://shop.example/mcp"), {
        fetch: (async (input: string | URL | Request, init?: RequestInit) => handleAgentMcpRequest(new Request(input, init), store)) as typeof fetch,
      }),
    );
    expect((await client.listTools()).tools.map((tool) => tool.name)).toContain("print_queue_start");
    expect(client.getInstructions()).toContain("start printing Dec 1");
    await client.close();
    expect(() => createAgentToolHandlers({ ...deps, extraTools: [{ ...queueDate, name: "get_cart" }] }, resolveAgentAccess(undefined))).toThrow(/clashes/);
  });
});

describe("discovery", () => {
  it("writes llms.txt and a server card that point at the endpoint", () => {
    const { deps } = buildDeps();
    const text = storeLlmsTxt(deps.store, deps.urls, { categories: [{ name: "Hats", url: "https://shop.example/category/hats" }] });
    expect(text).toContain("# The Print Shop");
    expect(text).toContain("MCP endpoint (Streamable HTTP, no sign-in): https://shop.example/mcp");
    expect(text).toContain("- [Hats](https://shop.example/category/hats)");
    expect(text).toContain("test mode");
    const card = storeMcpServerCard(deps.store, deps.urls);
    expect(card).toMatchObject({ remotes: [{ type: "streamable-http", url: "https://shop.example/mcp" }], authentication: { required: false } });
  });

  it("keeps big products small: option values, at most 50 variants, a filter, absolute images", async () => {
    const { deps } = buildDeps();
    const hoodie = product("p9", "hoodie", { identifyingAttributeKeys: ["color", "size"], images: [{ url: "/img/hoodie.jpg", alt: "Hoodie" }] } as Partial<Product>);
    const colors = ["Black", "Navy", "Sand", "Red", "Green", "White", "Grey", "Blue", "Pink", "Olive", "Maroon", "Gold"];
    const sizes = ["S", "M", "L", "XL", "2XL"];
    const many = colors.flatMap((color) => sizes.map((size) => sku(`h-${color}-${size}`, "p9", { identifyingAttributes: [{ key: "color", value: color }, { key: "size", value: size }] })));
    const base = deps.catalog;
    deps.catalog = {
      ...base,
      getProductBySlug: async (slug) => (slug === "hoodie" ? hoodie : base.getProductBySlug(slug)),
      getProduct: async (id) => (id === "p9" ? hoodie : base.getProduct(id)),
      listSkusByProduct: async (id) => (id === "p9" ? many : base.listSkusByProduct(id)),
    };
    const tools = createAgentToolHandlers(deps, resolveAgentAccess(undefined, {}));
    type Out = { variants: { skuId: string }[]; optionValues: Record<string, string[]>; note?: string; images: { url: string }[] };
    const all = (await tools.get_product!({ slug: "hoodie" })) as Out;
    expect(all.variants).toHaveLength(50);
    expect(all.note).toMatch(/50 of 60/);
    expect(all.optionValues.color).toHaveLength(12);
    expect(all.optionValues.size).toEqual(sizes);
    expect(all.images[0]!.url).toBe("https://shop.example/img/hoodie.jpg");
    const one = (await tools.get_product!({ slug: "hoodie", options: { color: "navy", size: "M" } })) as Out;
    expect(one.variants.map((v) => v.skuId)).toEqual(["h-Navy-M"]);
    expect(one.note).toBeUndefined();
    const none = (await tools.get_product!({ slug: "hoodie", options: { color: "Plaid" } })) as Out;
    expect(none.variants).toHaveLength(0);
    expect(none.note).toMatch(/No variant matches/);
  });

});

describe("help tools", () => {
  function withHelp() {
    const built = buildDeps();
    const { deps } = built;
    deps.catalog.listCategories = async () => [
      { id: "c1", slug: "hats", name: "Hats", kind: "category", url: "/c/hats" },
      { id: "l1", slug: "spring", name: "Spring line", kind: "line" },
    ];
    deps.catalog.listProductIdsInCategory = async (key) => (key === "hats" || key === "c1" ? ["p1", "p3"] : key === "spring" ? [] : null);
    deps.checkout.previewCheckout = async ({ couponCode }) =>
      couponCode === "SAVE10"
        ? { items: [{ skuId: "s1", quantity: 2, unitAmount: usd(2250) }], discountTotal: usd(500), total: usd(4500), appliedCode: "SAVE10" }
        : { items: [{ skuId: "s1", quantity: 2, unitAmount: usd(2500) }], discountTotal: usd(0), total: usd(5000), appliedCode: null };
    deps.checkout.estimateShipping = async ({ countryCode, postalCode }) =>
      countryCode === "US"
        ? [{ label: "Standard", amount: usd(postalCode?.startsWith("9") ? 799 : 599), estimatedDays: 5 }]
        : countryCode === "CA"
          ? [{ label: "International", amount: usd(1499) }]
          : [];
    return { ...built, tools: createAgentToolHandlers(deps, resolveAgentAccess(undefined, {})) };
  }

  it("lists only the optional tools a store has hooks for", async () => {
    const { deps } = buildDeps();
    expect(agentToolDefinitions(true, [], deps).map((t) => t.name)).not.toContain("list_categories");
    const { deps: helped } = withHelp();
    const names = agentToolDefinitions(true, [], helped).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["list_categories", "check_discount_code", "estimate_shipping"]));
    expect(names).not.toContain("get_customization_options");
    expect(Object.keys(createAgentToolHandlers(deps, resolveAgentAccess(undefined, {})))).not.toContain("estimate_shipping");
    expect(agentToolDefinitions(false, [], helped).map((t) => t.name)).not.toContain("check_discount_code");
  });

  it("lists categories and searches within one, staying in the store", async () => {
    const { tools } = withHelp();
    const { categories } = (await tools.list_categories!({})) as { categories: { id: string; url?: string; kind?: string }[] };
    expect(categories.map((c) => c.id)).toEqual(["c1", "l1"]);
    expect(categories[0]!.url).toBe("https://shop.example/c/hats");
    const hats = (await tools.search_products!({ category: "hats" })) as { results: { slug: string }[] };
    expect(hats.results.map((r) => r.slug)).toEqual(["dad-cap"]);
    await expect(tools.search_products!({ category: "nope" })).rejects.toThrow(/No category/);
    const { tools: plain } = { tools: createAgentToolHandlers(buildDeps().deps, resolveAgentAccess(undefined, {})) };
    await expect(plain.search_products!({ category: "hats" })).rejects.toThrow(/doesn't filter by category/);
  });

  it("checks a discount code against the cart and estimates shipping", async () => {
    const built = withHelp();
    const { tools } = built;
    const { cartId } = (await tools.add_to_cart!({ skuId: "s1", quantity: 2 })) as { cartId: string };
    const good = (await tools.check_discount_code!({ cartId, code: "save10" })) as { valid: boolean; subtotal: { amount: number }; codeSaves: { amount: number } };
    expect(good).toMatchObject({ code: "SAVE10", valid: true, subtotal: { amount: 4500 }, codeSaves: { amount: 500 } });
    const bad = (await tools.check_discount_code!({ cartId, code: "NOPE" })) as { valid: boolean; subtotal: { amount: number } };
    expect(bad).toMatchObject({ valid: false, subtotal: { amount: 5000 } });
    const us = (await tools.estimate_shipping!({ cartId, countryCode: "us", postalCode: "94110" })) as { options: { price: { amount: number }; estimatedDays: number }[] };
    expect(us.options).toEqual([{ label: "Standard", price: { amount: 799, currency: "USD", display: "$7.99" }, estimatedDays: 5 }]);
    const de = (await tools.estimate_shipping!({ cartId, countryCode: "DE" })) as { options: unknown[]; note: string };
    expect(de.options).toEqual([]);
    expect(de.note).toMatch(/ships to US only/);
    const ca = (await tools.estimate_shipping!({ cartId, countryCode: "CA" })) as { options: { price: { amount: number } }[]; agentCheckout: boolean; note: string };
    expect(ca).toMatchObject({ agentCheckout: false, options: [{ price: { amount: 1499 } }] });
    expect(ca.note).toMatch(/Agent checkout ships to US only.*does ship here.*shop.example\/cart/);
    await expect(tools.start_checkout!({ cartId, email: "a@b.co", discountCode: "NOPE" })).rejects.toThrow(/doesn't apply/);
    await tools.start_checkout!({ cartId, email: "a@b.co", discountCode: "save10" });
    expect(built.startCheckout).toHaveBeenLastCalledWith(expect.objectContaining({ couponCode: "SAVE10" }));
  });
});

describe("personalized products", () => {
  function withCustomization() {
    const built = buildDeps();
    const { deps } = built;
    const added: { cartId: string; choices: Record<string, unknown>; quantity: number; skuId: string | null }[] = [];
    const carts = new Map<string, { id: string; items: { skuId: string; quantity: number; lineId?: string; customizationNote?: string; customization?: unknown }[] }>();
    const baseGet = deps.cart.getCart;
    deps.cart.getCart = async (id) => {
      const base = await baseGet(id);
      return base ? { ...base, items: [...base.items, ...(carts.get(id)?.items ?? [])] } : null;
    };
    deps.customization = {
      describe: async (product) =>
        product.slug === "dad-cap"
          ? {
              summary: "Embroidered name, up to 12 letters.",
              fields: [
                { id: "name", label: "Name", type: "text", required: true, maxLength: 12 },
                { id: "thread", label: "Thread", type: "choice", choices: [{ id: "gold", label: "Gold", priceDelta: usd(300) }, { id: "navy", label: "Navy" }] },
              ],
            }
          : null,
      price: async ({ choices }) => {
        if (typeof choices.name !== "string" || choices.name.length > 12) throw new AgentInputError("name: up to 12 letters.");
        return { unitPrice: usd(choices.thread === "gold" ? 2800 : 2500), breakdown: [{ label: "Cap", amount: usd(2500) }], summary: `Name: ${choices.name}` };
      },
      addToCart: async (input) => {
        added.push({ cartId: input.cartId, choices: input.choices, quantity: input.quantity, skuId: input.skuId });
        const list = carts.get(input.cartId) ?? { id: input.cartId, items: [] };
        list.items.push({ skuId: input.skuId ?? "s1", quantity: input.quantity, lineId: `line-${added.length}`, customization: input.choices });
        carts.set(input.cartId, list);
      },
      summarize: async (line) => `Name: ${(line.customization as { name: string }).name}`,
    };
    return { ...built, added, tools: createAgentToolHandlers(deps, resolveAgentAccess(undefined, {})) };
  }

  it("describes options, prices choices on the store's side, and adds a personalized line", async () => {
    const { tools, added } = withCustomization();
    const options = (await tools.get_customization_options!({ slug: "dad-cap" })) as { customizable: boolean; fields: { choices?: { priceDelta?: { display: string } }[] }[] };
    expect(options.customizable).toBe(true);
    expect(options.fields[1]!.choices![0]!.priceDelta!.display).toBe("$3.00");
    await expect(tools.add_to_cart!({ skuId: "s1" })).rejects.toThrow(/made to order/);
    const price = (await tools.price_customization!({ slug: "dad-cap", customization: { name: "Sarah", thread: "gold" } })) as { unitPrice: { amount: number }; summary: string };
    expect(price).toMatchObject({ unitPrice: { amount: 2800 }, summary: "Name: Sarah" });
    await expect(tools.price_customization!({ slug: "dad-cap", customization: { name: "Bartholomew-the-Great" } })).rejects.toThrow(/12 letters/);
    const cart = (await tools.add_to_cart!({ slug: "dad-cap", customization: { name: "Sarah" }, quantity: 2 })) as { lines: { lineId?: string; personalization?: string }[] };
    expect(added).toEqual([{ cartId: expect.any(String), choices: { name: "Sarah" }, quantity: 2, skuId: null }]);
    expect(cart.lines[0]).toMatchObject({ lineId: "line-1", personalization: "Name: Sarah" });
    await expect(tools.add_to_cart!({ skuId: "s1", slug: "other-store-mug", customization: { name: "x" } })).rejects.toThrow(/isn't one of/);
  });

  it("sends site-only products to their page and refuses personalization where none is offered", async () => {
    const built = withCustomization();
    built.deps.customization!.describe = async () => ({ summary: "Upload a photo.", fields: [], siteOnly: true });
    const tools = createAgentToolHandlers(built.deps, resolveAgentAccess(undefined, {}));
    await expect(tools.add_to_cart!({ skuId: "s1" })).rejects.toThrow(/https:\/\/shop.example\/products\/dad-cap/);
    const plain = createAgentToolHandlers(buildDeps().deps, resolveAgentAccess(undefined, {}));
    await expect(plain.add_to_cart!({ slug: "dad-cap", customization: { name: "x" } })).rejects.toThrow(/doesn't take personalization/);
  });
});

describe("product feed and structured data", () => {
  function catalogDeps() {
    const { deps } = buildDeps();
    const cap = product("p1", "dad-cap", { identifyingAttributeKeys: ["color", "size"], images: [{ url: "/img/cap.jpg", alt: "Cap" }, { url: "/img/cap-2.jpg", alt: "Back" }] } as Partial<Product>);
    const mug = product("p5", "mug", { images: [{ url: "https://cdn.example/mug.jpg", alt: "Mug" }] } as Partial<Product>);
    const bare = product("p6", "no-photo");
    const skus = [
      sku("s1", "p1", { identifyingAttributes: [{ key: "color", value: "Navy" }, { key: "size", value: "M" }] }),
      sku("s7", "p1", { identifyingAttributes: [{ key: "color", value: "Navy" }, { key: "size", value: "L" }], price: usd(2700) }),
      sku("s5", "p5", { price: usd(1200) }),
      sku("s6", "p6"),
    ];
    const products = [cap, mug, bare, product("p3", "other-store-mug", { images: [{ url: "/x.jpg", alt: "x" }] } as Partial<Product>)];
    deps.catalog = {
      ...deps.catalog,
      getProduct: async (id) => products.find((p) => p.id === id) ?? null,
      getProductBySlug: async (slug) => products.find((p) => p.slug === slug) ?? null,
      listSkusByProduct: async (id) => skus.filter((s) => s.productId === id),
      availableUnits: async (id) => (id === "s7" ? 0 : null),
      salePrice: async (s) => (s.id === "s1" ? usd(2000) : null),
    };
    deps.search = { query: async () => products.map((p) => ({ id: p.id, title: p.title, description: p.description })) };
    return deps;
  }

  it("lists every variant a shopper can see, in the feed's format", async () => {
    const deps = catalogDeps();
    const rows = await buildProductFeed(deps, { returnPolicyUrl: "https://shop.example/returns", acceptsReturns: true, returnDays: 30 });
    expect(rows.map((row) => row.item_id)).toEqual(["s1", "s7", "s5"]);
    expect(rows[0]).toMatchObject({
      title: "T dad-cap (Navy, M)",
      url: "https://shop.example/products/dad-cap",
      image_url: "https://shop.example/img/cap.jpg",
      additional_image_urls: ["https://shop.example/img/cap-2.jpg"],
      price: "25.00 USD",
      sale_price: "20.00 USD",
      availability: "in_stock",
      group_id: "dad-cap-group",
      listing_has_variations: true,
      variant_dict: { color: "Navy", size: "M" },
      color: "Navy",
      size: "M",
      target_countries: ["US"],
      store_country: "US",
      return_deadline_in_days: 30,
      // The test store is a sandbox, so it never shows up as a real place to buy.
      is_eligible_search: false,
      is_eligible_checkout: false,
    });
    expect(rows[1]).toMatchObject({ availability: "out_of_stock", price: "27.00 USD" });
    expect(rows[1]).not.toHaveProperty("sale_price");
    expect(rows[2]).not.toHaveProperty("group_id");
    expect(productFeedJsonl(rows).trim().split("\n")).toHaveLength(3);
  });

  it("describes a product group with sale prices for search engines and agents", async () => {
    const deps = catalogDeps();
    const view = createCatalogView(deps);
    const cap = await view.toAgentProduct((await deps.catalog.getProductBySlug("dad-cap"))!);
    const ld = productJsonLd(cap, deps.store, { rating: { average: 4.5, count: 2 } }) as {
      "@type": string;
      variesBy: string[];
      hasVariant: { name: string; color: string; size: string; offers: { price: string; availability: string; priceSpecification?: { price: string } } }[];
      aggregateRating: unknown;
    };
    expect(ld["@type"]).toBe("ProductGroup");
    expect(ld.variesBy).toEqual(["https://schema.org/color", "https://schema.org/size"]);
    expect(ld.hasVariant[0]).toMatchObject({ name: "T dad-cap (Navy, M)", color: "Navy", size: "M", offers: { price: "20.00", priceSpecification: { price: "25.00" } } });
    expect(ld.hasVariant[1]!.offers.availability).toBe("https://schema.org/OutOfStock");
    expect(ld.aggregateRating).toBeDefined();
    const mug = productJsonLd(await view.toAgentProduct((await deps.catalog.getProductBySlug("mug"))!), deps.store) as { "@type": string; offers: { price: string } };
    expect(mug).toMatchObject({ "@type": "Product", offers: { price: "12.00" } });
  });

  it("points agents at the feed from llms.txt", () => {
    const { deps } = buildDeps();
    expect(storeLlmsTxt(deps.store, { ...deps.urls, feed: "https://shop.example/feed.jsonl" })).toContain("Product feed (JSON Lines");
  });
});

describe("customization adapter", () => {
  class InvalidColorSelectionError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "InvalidColorSelectionError";
    }
  }
  function adapter() {
    const pc = {
      id: "pc1",
      finishIds: ["one", "mix"],
      regions: [
        { id: "crown", label: "Crown" },
        { id: "patch", label: "Patch", when: { patch: ["leather"] } },
      ],
      options: [{ id: "patch", label: "Front", choices: [{ id: "plain", label: "Plain" }, { id: "leather", label: "Leather" }, { id: "gold", label: "Gold leaf", status: "request" as const }] }],
    };
    const palette = [
      { id: "navy", label: "Navy" },
      { id: "red", label: "Red" },
    ];
    const lines: unknown[] = [];
    const priceLine = vi.fn(async (_id: string, _productId: string, input: { finish: string; selection: Record<string, string>; picks?: Record<string, string>; name?: string }) => {
      if (Object.values(input.selection).includes("plaid")) throw new InvalidColorSelectionError("crown: plaid isn't offered");
      return {
        line: { finish: input.finish, colorMode: "palette" as const, colors: input.selection, ...(input.picks ? { picks: input.picks } : {}), ...(input.picks?.patch === "gold" ? { quoteRequired: true } : {}), ...(input.name ? { name: input.name } : {}) },
        unitAmount: input.finish === "mix" ? 3000 : 2400,
        lines: [{ label: "Base", amount: 2400 }],
      };
    });
    const hooks = customizationAgentHooks({
      source: {
        getProductCustomizationByProductId: async (id) => (id === "p1" ? pc : null),
        listPalette: async () => palette,
        listFinishTiers: async () => [
          { id: "one", label: "One color", description: "All one color." },
          { id: "mix", label: "Mix", description: "Each part its own color." },
        ],
        listArtStyles: async () => [],
        getRegionChoices: async (_id, finishId, picks) =>
          finishId === "one"
            ? { __all: { palette, freeColor: false, locked: false }, crown: { palette, freeColor: false, locked: true } }
            : { crown: { palette, freeColor: false, locked: false }, ...(picks?.patch === "leather" ? { patch: { palette, freeColor: false, locked: false } } : {}) },
      },
      priceLine,
      addLine: async (input) => void lines.push(input),
      defaultSkuId: async () => "s1",
      currency: "USD",
      nameLabel: "Name to embroider",
      nameMaxLength: 10,
    });
    return { hooks, priceLine, lines, cap: product("p1", "dad-cap") };
  }

  it("describes finishes, options, colors per finish and pick, and the name", async () => {
    const { hooks, cap } = adapter();
    const spec = (await hooks.describe(cap))!;
    const byId = Object.fromEntries(spec.fields.map((field) => [field.id, field]));
    expect(Object.keys(byId)).toEqual(["finish", "option:patch", "color:__all", "color:crown", "color:patch", "name"]);
    expect(byId["color:__all"]!.when).toEqual({ field: "finish", values: ["one"] });
    expect(byId["color:patch"]!.when).toEqual({ field: "finish", values: ["mix"] });
    expect(byId["option:patch"]!.choices!.map((c) => c.label)).toContain("Gold leaf (priced by hand)");
    expect(await hooks.describe(product("p2", "plain-mug"))).toBeNull();
  });

  it("fills defaults, prices on the store's side, and passes the package's own errors on", async () => {
    const { hooks, priceLine, cap } = adapter();
    const priced = await hooks.price({ product: cap, skuId: null, choices: { finish: "mix", "color:crown": "red", name: "Sarah" } });
    expect(priced).toMatchObject({ unitPrice: { amount: 3000, currency: "USD" }, summary: "Finish: Mix; patch: plain; crown: Red; Name: Sarah" });
    expect(priceLine).toHaveBeenLastCalledWith("pc1", "p1", { finish: "mix", selection: { crown: "red" }, picks: { patch: "plain" }, name: "Sarah" });
    await expect(hooks.price({ product: cap, skuId: null, choices: { "color:crown": "plaid" } })).rejects.toThrow(AgentInputError);
    await expect(hooks.price({ product: cap, skuId: null, choices: { name: "Bartholomew" } })).rejects.toThrow(/at most 10/);
    await expect(hooks.price({ product: cap, skuId: null, choices: { colour: "red" } })).rejects.toThrow(/Unknown choice "colour"/);
  });

  it("adds a priced line, and refuses one that needs a quote", async () => {
    const { hooks, lines, cap } = adapter();
    await hooks.addToCart({ cartId: "c1", product: cap, skuId: null, choices: { name: "Bo" }, quantity: 2 });
    expect(lines).toEqual([expect.objectContaining({ cartId: "c1", skuId: "s1", quantity: 2, currency: "USD" })]);
    await expect(hooks.addToCart({ cartId: "c1", product: cap, skuId: null, choices: { "option:patch": "gold" }, quantity: 1 })).rejects.toThrow(/need a quote/);
  });
});

describe("UCP checkout sessions", () => {
  const endpoint = "https://shop.example/ucp/v1";
  function ucp() {
    const built = buildDeps();
    built.deps.urls.resumeCart = (id) => `https://shop.example/cart/resume?id=${id}`;
    const idempotency = createInMemoryIdempotencyStore();
    const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const response = await handleUcpRequest(
        new Request(`${endpoint}${path}`, {
          method,
          headers: { "content-type": "application/json", "ucp-agent": 'profile="https://agent.example/profile.json"', ...headers },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        }),
        built.deps,
        { basePath: "/ucp/v1", idempotency },
      );
      return { status: response.status, body: (await response.json()) as Record<string, any> };
    };
    return { ...built, call };
  }

  it("publishes a profile with the checkout capability and no payment handlers", () => {
    const profile = ucpProfile({ endpoint: `${endpoint}/` }) as { ucp: Record<string, any> };
    expect(profile.ucp.version).toBe("2026-08-25");
    expect(profile.ucp.services["dev.ucp.shopping"][0]).toMatchObject({ transport: "rest", endpoint });
    expect(profile.ucp.capabilities["dev.ucp.shopping.checkout"][0].version).toBe("2026-08-25");
    expect(profile.ucp.payment_handlers).toEqual({});
  });

  it("creates a session the buyer finishes on the store's page", async () => {
    const { call } = ucp();
    const created = await call("POST", "/checkout-sessions", { line_items: [{ item: { id: "s1" }, quantity: 2 }] });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      status: "requires_escalation",
      currency: "USD",
      line_items: [{ item: { id: "s1", price: 2500 }, quantity: 2 }],
      totals: [{ type: "subtotal", amount: 5000 }, { type: "total", amount: 5000 }],
    });
    expect(created.body.ucp).toMatchObject({ version: "2026-08-25", payment_handlers: {} });
    expect(created.body.continue_url).toBe(`https://shop.example/cart/resume?id=${created.body.id}`);
    expect(created.body.messages.some((m: { severity?: string }) => m.severity === "requires_buyer_input")).toBe(true);
    const fetched = await call("GET", `/checkout-sessions/${created.body.id}`);
    expect(fetched.body.line_items[0].quantity).toBe(2);
  });

  it("goes straight to payment with the buyer's email, replaces lines on update, and refuses to complete", async () => {
    const { call, startCheckout } = ucp();
    const created = await call("POST", "/checkout-sessions", { line_items: [{ item: { id: "s1" }, quantity: 1 }] });
    const updated = await call("PUT", `/checkout-sessions/${created.body.id}`, { line_items: [{ item: { id: "s1" }, quantity: 3 }], buyer: { email: "a@b.co", first_name: "Ann" } });
    expect(updated.body.line_items[0].quantity).toBe(3);
    expect(updated.body.continue_url).toMatch(/^https:\/\/pay.example\//);
    expect(startCheckout).toHaveBeenLastCalledWith(expect.objectContaining({ shippingInfo: expect.objectContaining({ email: "a@b.co", name: "Ann" }) }));
    const completed = await call("POST", `/checkout-sessions/${created.body.id}/complete`, { payment: {} });
    expect(completed.body.status).toBe("requires_escalation");
    expect(completed.body.messages[0]).toMatchObject({ code: "requires_escalation", severity: "requires_buyer_review" });
    const canceled = await call("POST", `/checkout-sessions/${created.body.id}/cancel`, {});
    expect(canceled.body).toMatchObject({ status: "canceled", line_items: [] });
    expect(canceled.body.continue_url).toBeUndefined();
  });

  it("reports bad input as business errors, unknown sessions as 404, and replays idempotent requests", async () => {
    const { call } = ucp();
    const bad = await call("POST", "/checkout-sessions", { line_items: [{ item: { id: "s3" }, quantity: 1 }] });
    expect(bad.status).toBe(200);
    expect(bad.body).toMatchObject({ ucp: { status: "error" }, messages: [{ code: "invalid" }] });
    expect((await call("GET", "/checkout-sessions/nope")).status).toBe(404);
    const body = { line_items: [{ item: { id: "s1" }, quantity: 1 }] };
    const first = await call("POST", "/checkout-sessions", body, { "idempotency-key": "k1" });
    const again = await call("POST", "/checkout-sessions", body, { "idempotency-key": "k1" });
    expect(again.body.id).toBe(first.body.id);
    expect((await call("POST", "/checkout-sessions", { line_items: [] }, { "idempotency-key": "k1" })).status).toBe(409);
  });

  it("is off with agent access, and on browse-only stores", async () => {
    const { deps } = buildDeps();
    const request = () => new Request(`${endpoint}/checkout-sessions`, { method: "POST", body: "{}" });
    expect((await handleUcpRequest(request(), deps, { basePath: "/ucp/v1", agentAccess: { ucp: false } })).status).toBe(404);
    expect((await handleUcpRequest(request(), deps, { basePath: "/ucp/v1", env: { AGENT_ACCESS: "off" } })).status).toBe(404);
    expect((await handleUcpRequest(request(), { ...deps, canShop: false }, { basePath: "/ucp/v1" })).status).toBe(404);
  });
});

describe("ACP checkout sessions", () => {
  const api = "https://shop.example/acp";
  function acp(keys = ["k_live_agent"]) {
    const built = buildDeps();
    built.deps.urls.resumeCart = (id) => `https://shop.example/cart/resume?id=${id}`;
    const idempotency = createInMemoryIdempotencyStore();
    let n = 0;
    const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const response = await handleAcpRequest(
        new Request(`${api}${path}`, {
          method,
          headers: {
            "content-type": "application/json",
            authorization: "Bearer k_live_agent",
            "api-version": "2026-04-17",
            ...(method === "POST" ? { "idempotency-key": `idem-${++n}` } : {}),
            ...headers,
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        }),
        built.deps,
        { basePath: "/acp", apiKeys: keys, idempotency },
      );
      return { status: response.status, body: (await response.json()) as Record<string, any> };
    };
    return { ...built, call };
  }

  it("advertises checkout in its discovery document", () => {
    expect(acpDiscovery({ apiBaseUrl: `${api}/` })).toEqual({
      protocol: { name: "acp", version: "2026-04-17", supported_versions: ["2026-04-17"] },
      api_base_url: api,
      transports: ["rest"],
      capabilities: { services: ["checkout"] },
    });
  });

  it("creates a session with positive discount totals and hands payment to the store's page", async () => {
    const { call, deps } = acp();
    deps.checkout.previewCheckout = async ({ couponCode }) =>
      couponCode === "SAVE10"
        ? { items: [{ skuId: "s1", quantity: 2, unitAmount: usd(2250) }], discountTotal: usd(500), total: usd(4500), appliedCode: "SAVE10" }
        : { items: [{ skuId: "s1", quantity: 2, unitAmount: usd(2500) }], discountTotal: usd(0), total: usd(5000), appliedCode: null };
    const created = await call("POST", "/checkout_sessions", { items: [{ id: "s1", quantity: 2 }], currency: "usd", capabilities: {}, discounts: { codes: ["save10"] } });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      status: "requires_escalation",
      currency: "usd",
      line_items: [{ item: { id: "s1", unit_amount: 2500 }, quantity: 2 }],
      totals: [
        { type: "subtotal", amount: 5000 },
        { type: "discount", amount: 500, display_text: "Discount (SAVE10)" },
        { type: "total", amount: 4500 },
      ],
      fulfillment_options: [],
      capabilities: { payment: { handlers: [] } },
    });
    expect(created.body.continue_url).toBe(`https://shop.example/cart/resume?id=${created.body.id}`);
    const paid = await call("POST", `/checkout_sessions/${created.body.id}`, { buyer: { email: "a@b.co" } });
    expect(paid.body.continue_url.startsWith("https://pay.example/")).toBe(true);
    const completed = await call("POST", `/checkout_sessions/${created.body.id}/complete`, { payment_data: { handler_id: "x", instrument: {} } });
    expect(completed.body.messages[0]).toMatchObject({ code: "intervention_required", resolution: "requires_buyer_review" });
  });

  it("enforces keys, the API version and idempotency, and is off without keys", async () => {
    const { call } = acp();
    expect((await call("GET", "/checkout_sessions/x", undefined, { authorization: "Bearer wrong" })).status).toBe(401);
    expect((await call("GET", "/checkout_sessions/x", undefined, { "api-version": "2025-01-01" })).body.code).toBe("unsupported_api_version");
    expect((await call("POST", "/checkout_sessions", { items: [{ id: "s1" }] }, { "idempotency-key": "" })).body.code).toBe("idempotency_key_required");
    const body = { line_items: [{ id: "s1", quantity: 1 }], currency: "usd", capabilities: {} };
    const first = await call("POST", "/checkout_sessions", body, { "idempotency-key": "same" });
    expect((await call("POST", "/checkout_sessions", body, { "idempotency-key": "same" })).body.id).toBe(first.body.id);
    expect((await call("POST", "/checkout_sessions", { ...body, currency: "eur" }, { "idempotency-key": "same" })).status).toBe(422);
    expect((await call("GET", "/checkout_sessions/nope")).status).toBe(404);
    expect((await call("POST", "/checkout_sessions", { items: [{ id: "s3" }] })).status).toBe(400);
    expect((await acp([]).call("GET", "/checkout_sessions/x")).status).toBe(404);
  });
});

