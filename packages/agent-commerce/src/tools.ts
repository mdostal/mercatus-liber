import type { Product, Sku } from "@mercatus-liber/core";
import type { ResolvedAgentAccess } from "./config.js";
import type { AgentCommerceDeps, AgentExtraTool, AgentProduct, AgentVariant, ShopperOrder } from "./types.js";

/**
 * The shopper tools a public agent endpoint offers. Shopper tools only: nothing here
 * creates products, edits content, changes stock or reads another buyer's details.
 * Every handler calls the store's own services, so an agent hits the same rules a
 * person clicking through the site does.
 */
export interface AgentToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
  /** True for tools that only read. */
  readOnly: boolean;
}

export const AGENT_TOOL_DEFINITIONS: AgentToolDefinition[] = [
  {
    name: "get_store_info",
    title: "About this store",
    description: "What this store sells, where it ships, its shipping, returns and contact policies, and how checkout works. Call this first.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    readOnly: true,
  },
  {
    name: "search_products",
    title: "Search products",
    description: "Search the store's products by words. Returns each product's slug, title, short description and page URL. Leave query empty to list products.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Words to search for, e.g. 'embroidered cap'." }, limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
      additionalProperties: false,
    },
    readOnly: true,
  },
  {
    name: "get_product",
    title: "Product details",
    description:
      "One product by slug: description, images, each option's values, and its variants with skuId, price and whether it's available. Products with many variants return the first 50; pass options (e.g. {\"color\":\"Black\",\"size\":\"M\"}) to narrow to the one the buyer wants. Use a variant's skuId to add it to the cart.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string" },
        options: { type: "object", additionalProperties: { type: "string" }, description: "Option values to match, by option name (see optionValues)." },
      },
      required: ["slug"],
      additionalProperties: false,
    },
    readOnly: true,
  },
  {
    name: "add_to_cart",
    title: "Add to cart",
    description: "Adds a variant to a cart. Omit cartId to start a new cart; keep the returned cartId for every later cart and checkout call.",
    inputSchema: {
      type: "object",
      properties: { cartId: { type: "string" }, skuId: { type: "string" }, quantity: { type: "integer", minimum: 1, default: 1 } },
      required: ["skuId"],
      additionalProperties: false,
    },
    readOnly: false,
  },
  {
    name: "get_cart",
    title: "View cart",
    description: "The cart's lines (product, options, quantity, price) and subtotal.",
    inputSchema: { type: "object", properties: { cartId: { type: "string" } }, required: ["cartId"], additionalProperties: false },
    readOnly: true,
  },
  {
    name: "update_cart_item",
    title: "Change quantity",
    description: "Sets a cart line's quantity. Quantity 0 removes the line.",
    inputSchema: {
      type: "object",
      properties: { cartId: { type: "string" }, skuId: { type: "string" }, quantity: { type: "integer", minimum: 0 }, lineId: { type: "string" } },
      required: ["cartId", "skuId", "quantity"],
      additionalProperties: false,
    },
    readOnly: false,
  },
  {
    name: "remove_cart_item",
    title: "Remove from cart",
    description: "Removes a line from the cart.",
    inputSchema: {
      type: "object",
      properties: { cartId: { type: "string" }, skuId: { type: "string" }, lineId: { type: "string" } },
      required: ["cartId", "skuId"],
      additionalProperties: false,
    },
    readOnly: false,
  },
  {
    name: "start_checkout",
    title: "Check out",
    description:
      "Creates the order and returns a secure checkout link. Give the link to the person you're shopping for: they confirm the address and pay there. The order isn't paid until they do. Include their email so the store can send the receipt.",
    inputSchema: {
      type: "object",
      properties: {
        cartId: { type: "string" },
        email: { type: "string", description: "The buyer's email, for the receipt and order updates." },
        name: { type: "string", description: "The buyer's name, if known." },
        discountCode: { type: "string", description: "A discount code the buyer has, if any." },
      },
      required: ["cartId", "email"],
      additionalProperties: false,
    },
    readOnly: false,
  },
  {
    name: "get_order_status",
    title: "Order status",
    description: "Status and items of an order. Needs the order id and the email used at checkout.",
    inputSchema: {
      type: "object",
      properties: { orderId: { type: "string" }, email: { type: "string" } },
      required: ["orderId", "email"],
      additionalProperties: false,
    },
    readOnly: true,
  },
];

/** A mistake the agent can fix (bad input, unknown product). Its message is safe to show. */
export class AgentInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentInputError";
  }
}

/** Tools that change a cart or start an order; left out when a store can only be browsed. */
export const SHOPPING_TOOL_NAMES = new Set(["add_to_cart", "get_cart", "update_cart_item", "remove_cart_item", "start_checkout", "get_order_status"]);

/** The tools a store offers: all of them, or the browsing ones when it can't hold a cart, plus its own. */
export function agentToolDefinitions(canShop = true, extraTools: AgentExtraTool[] = []): AgentToolDefinition[] {
  const builtIn = canShop ? AGENT_TOOL_DEFINITIONS : AGENT_TOOL_DEFINITIONS.filter((tool) => !SHOPPING_TOOL_NAMES.has(tool.name));
  const extra = extraTools
    .filter((tool) => canShop || !tool.shopping)
    .map(({ name, title, description, inputSchema, readOnly }) => ({ name, title, description, inputSchema, readOnly }));
  return [...builtIn, ...extra];
}

export type AgentToolHandler = (input: Record<string, unknown>) => Promise<unknown>;

/** get_product returns at most this many variants; agents narrow with options. */
const MAX_VARIANTS_SHOWN = 50;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A checkout key for this cart's exact contents: same cart and contents, same key. */
export function checkoutKey(cartId: string, parts: (string | number)[]): string {
  let hash = 0x811c9dc5;
  for (const char of parts.join("|")) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${cartId}:${hash.toString(36)}`;
}

export function createAgentToolHandlers(deps: AgentCommerceDeps, access: ResolvedAgentAccess): Record<string, AgentToolHandler> {
  const { store, urls, catalog, search, cart, checkout } = deps;
  const shipsTo = store.shipsTo?.length ? store.shipsTo : ["US"];

  const formatPrice = (amount: number, currency: string): string => {
    try {
      return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount / 100);
    } catch {
      return `${(amount / 100).toFixed(2)} ${currency}`;
    }
  };

  /** Active, in this store, and so something a shopper can see. */
  const visible = async (product: Product | null): Promise<Product | null> =>
    product && product.status === "active" && (await catalog.isInStore(product)) ? product : null;

  const productBySlug = async (slug: string): Promise<Product> => {
    const product = await visible(await catalog.getProductBySlug(slug));
    if (!product) throw new AgentInputError(`No product "${slug}" in ${store.name}. Use search_products to find one.`);
    return product;
  };

  /** A SKU this store sells, with its product. */
  const sellableSku = async (skuId: string): Promise<{ sku: Sku; product: Product }> => {
    const sku = await catalog.getSku(skuId);
    const product = sku && sku.status === "active" ? await visible(await catalog.getProduct(sku.productId)) : null;
    if (!sku || !product) throw new AgentInputError(`No variant "${skuId}" for sale in ${store.name}. Use get_product for valid skuIds.`);
    return { sku, product };
  };

  const toVariant = async (sku: Sku): Promise<AgentVariant> => {
    const units = catalog.availableUnits ? await catalog.availableUnits(sku.id) : null;
    const sale = catalog.salePrice ? await catalog.salePrice(sku) : null;
    const onSale = sale !== null && sale.currency === sku.price.currency && sale.amount < sku.price.amount;
    const pays = onSale ? sale : sku.price;
    return {
      skuId: sku.id,
      options: sku.identifyingAttributes,
      price: { amount: pays.amount, currency: pays.currency, display: formatPrice(pays.amount, pays.currency) },
      ...(onSale ? { regularPrice: { amount: sku.price.amount, currency: sku.price.currency, display: formatPrice(sku.price.amount, sku.price.currency) } } : {}),
      available: sku.status === "active" && (units === null || units > 0),
      ...(units !== null ? { unitsLeft: Math.max(0, units) } : {}),
    };
  };

  const absolute = (url: string) => {
    try {
      return new URL(url, store.url).toString();
    } catch {
      return url;
    }
  };

  const toAgentProduct = async (product: Product, wanted: Record<string, string> = {}): Promise<AgentProduct> => {
    const skus = (await catalog.listSkusByProduct(product.id)).filter((sku) => sku.status === "active");
    const optionValues: Record<string, string[]> = {};
    for (const key of product.identifyingAttributeKeys) optionValues[key] = [];
    for (const sku of skus) {
      for (const { key, value } of sku.identifyingAttributes) {
        const values = (optionValues[key] ??= []);
        if (!values.includes(String(value))) values.push(String(value));
      }
    }
    const matches = (sku: Sku) =>
      Object.entries(wanted).every(([key, value]) =>
        sku.identifyingAttributes.some((attr) => attr.key.toLowerCase() === key.toLowerCase() && String(attr.value).toLowerCase() === value.toLowerCase()),
      );
    const matching = skus.filter(matches);
    const shown = matching.slice(0, MAX_VARIANTS_SHOWN);
    return {
      slug: product.slug,
      title: product.title,
      description: product.description,
      url: urls.product(product.slug),
      images: (product.images ?? []).map((image) => ({ url: absolute(image.url), alt: image.alt })),
      options: product.identifyingAttributeKeys,
      optionValues,
      variants: await Promise.all(shown.map(toVariant)),
      ...(shown.length < matching.length || matching.length === 0
        ? {
            note:
              matching.length === 0
                ? "No variant matches those options. Check optionValues for the values on offer."
                : `Showing ${shown.length} of ${matching.length} variants. Pass options to narrow to the one the buyer wants.`,
          }
        : {}),
    };
  };

  const requireString = (input: Record<string, unknown>, key: string): string => {
    const value = input[key];
    if (typeof value !== "string" || value.trim() === "") throw new AgentInputError(`"${key}" is required.`);
    return value.trim();
  };

  const loadCart = async (cartId: string) => {
    const found = await cart.getCart(cartId);
    if (!found) throw new AgentInputError(`No cart "${cartId}". Start one with add_to_cart.`);
    return found;
  };

  const describeCart = async (cartId: string) => {
    const found = await loadCart(cartId);
    const lines = await Promise.all(
      found.items.map(async (item) => {
        const sku = await catalog.getSku(item.skuId);
        const product = sku ? await catalog.getProduct(sku.productId) : null;
        const price = item.priceSnapshot ?? sku?.price ?? null;
        return {
          skuId: item.skuId,
          ...(item.lineId ? { lineId: item.lineId } : {}),
          product: product ? { slug: product.slug, title: product.title, url: urls.product(product.slug) } : null,
          options: sku?.identifyingAttributes ?? [],
          quantity: item.quantity,
          unitPrice: price ? { amount: price.amount, currency: price.currency, display: formatPrice(price.amount, price.currency) } : null,
        };
      }),
    );
    const money = (m: { amount: number; currency: string }) => ({ amount: m.amount, currency: m.currency, display: formatPrice(m.amount, m.currency) });
    // What checkout will charge (automatic sales applied), when the store can say.
    const preview = checkout.previewCheckout && found.items.length > 0 ? await checkout.previewCheckout({ cartId: found.id }).catch(() => null) : null;
    if (preview) {
      lines.forEach((line, index) => {
        const priced = preview.items[index];
        if (priced && priced.skuId === line.skuId) line.unitPrice = money(priced.unitAmount);
      });
    }
    const currency = lines.find((line) => line.unitPrice)?.unitPrice?.currency ?? store.currency;
    const saved = preview && preview.discountTotal.amount > 0 ? money(preview.discountTotal) : null;
    const subtotal = preview ? preview.total.amount : lines.reduce((sum, line) => sum + (line.unitPrice?.amount ?? 0) * line.quantity, 0);
    return {
      cartId: found.id,
      lines,
      subtotal: money({ amount: subtotal, currency: preview?.total.currency ?? currency }),
      ...(saved ? { savings: saved } : {}),
      cartUrl: urls.cart,
      note: saved
        ? `The subtotal already includes ${saved.display} in savings. Shipping is added at checkout.`
        : preview
          ? "Shipping is added at checkout."
          : "Shipping and any discounts are worked out at checkout.",
    };
  };

  const quantityOf = (input: Record<string, unknown>, fallback: number): number => {
    const raw = input.quantity ?? fallback;
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) throw new AgentInputError("quantity must be a whole number.");
    if (raw > access.maxQuantityPerLine) {
      throw new AgentInputError(`At most ${access.maxQuantityPerLine} of one item per order through an agent. For more, send the buyer to ${urls.cart}.`);
    }
    return raw;
  };

  const redactOrder = (order: ShopperOrder) => ({
    orderId: order.id,
    status: order.status,
    items: order.items.map((item) => ({ skuId: item.skuId, quantity: item.quantity })),
    ...(order.shippingTotal ? { shipping: order.shippingTotal } : {}),
    ...(order.createdAt ? { placedAt: order.createdAt } : {}),
  });

  const handlers: Record<string, AgentToolHandler> = {
    async get_store_info() {
      return {
        name: store.name,
        description: store.description,
        url: store.url,
        currency: store.currency,
        shipsTo,
        policies: store.policies ?? {},
        ...(store.notes?.length ? { notes: store.notes } : {}),
        checkout:
          deps.canShop === false
            ? `Agents can browse this store but not hold a cart yet. Send the buyer to a product's url to buy it.`
            : "Build a cart with add_to_cart, then call start_checkout with the buyer's email. It returns a secure link; the buyer confirms the address and pays there.",
        ...(store.sandbox ? { sandbox: "This is a demo store in test mode. No real payment is taken and nothing ships." } : {}),
      };
    },

    async search_products(input) {
      const text = typeof input.query === "string" ? input.query.trim() : "";
      const limit = typeof input.limit === "number" && input.limit > 0 ? Math.min(50, Math.floor(input.limit)) : 20;
      const hits = await search.query(text ? { text } : {});
      const results = [];
      for (const hit of hits) {
        if (results.length >= limit) break;
        const product = await visible(await catalog.getProduct(hit.id));
        if (product) results.push({ slug: product.slug, title: product.title, description: product.description, url: urls.product(product.slug) });
      }
      return { query: text, results };
    },

    async get_product(input) {
      const raw = input.options;
      const wanted: Record<string, string> = {};
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        for (const [key, value] of Object.entries(raw)) if (typeof value === "string" && value.trim()) wanted[key] = value.trim();
      }
      return toAgentProduct(await productBySlug(requireString(input, "slug")), wanted);
    },

    async add_to_cart(input) {
      const skuId = requireString(input, "skuId");
      const quantity = quantityOf(input, 1);
      if (quantity === 0) throw new AgentInputError("quantity must be at least 1.");
      await sellableSku(skuId);
      let cartId = typeof input.cartId === "string" && input.cartId.trim() ? input.cartId.trim() : null;
      if (cartId) {
        const existing = await loadCart(cartId);
        const line = existing.items.find((item) => item.skuId === skuId);
        if (!line && existing.items.length >= access.maxLinesPerCart) {
          throw new AgentInputError(`A cart can hold ${access.maxLinesPerCart} different items through an agent.`);
        }
        if (line && line.quantity + quantity > access.maxQuantityPerLine) {
          throw new AgentInputError(`At most ${access.maxQuantityPerLine} of one item per order through an agent.`);
        }
      } else {
        cartId = (await cart.createCart()).id;
      }
      await cart.addItem(cartId, skuId, quantity);
      return describeCart(cartId);
    },

    async get_cart(input) {
      return describeCart(requireString(input, "cartId"));
    },

    async update_cart_item(input) {
      const cartId = requireString(input, "cartId");
      const skuId = requireString(input, "skuId");
      const quantity = quantityOf(input, 0);
      const lineId = typeof input.lineId === "string" ? input.lineId : undefined;
      await loadCart(cartId);
      if (quantity === 0) await cart.removeItem(cartId, skuId, lineId);
      else await cart.updateQuantity(cartId, skuId, quantity, lineId);
      return describeCart(cartId);
    },

    async remove_cart_item(input) {
      const cartId = requireString(input, "cartId");
      await loadCart(cartId);
      await cart.removeItem(cartId, requireString(input, "skuId"), typeof input.lineId === "string" ? input.lineId : undefined);
      return describeCart(cartId);
    },

    async start_checkout(input) {
      const cartId = requireString(input, "cartId");
      const email = requireString(input, "email");
      if (!EMAIL.test(email)) throw new AgentInputError("email doesn't look like an email address.");
      const found = await loadCart(cartId);
      if (found.items.length === 0) throw new AgentInputError("The cart is empty.");
      for (const item of found.items) await sellableSku(item.skuId);
      if (deps.unpaidOrderMinutes && checkout.expireUnpaidOrders) await checkout.expireUnpaidOrders({ olderThanMinutes: deps.unpaidOrderMinutes });
      const name = typeof input.name === "string" && input.name.trim() ? input.name.trim() : "";
      const discountCode = typeof input.discountCode === "string" && input.discountCode.trim() ? input.discountCode.trim() : null;
      const { order, redirectUrl } = await checkout.startCheckout({
        cartId,
        // Retrying the same cart returns the same order and link; a changed cart or code starts a new one,
        // so the buyer never pays for an older version of the cart.
        idempotencyKey: checkoutKey(cartId, [discountCode ?? "", ...found.items.map((item) => `${item.skuId}x${item.quantity}:${item.lineId ?? ""}`)]),
        // The checkout page collects the address, limited to where the store ships.
        shippingInfo: { name, email, address: "", ...(shipsTo.length === 1 ? { countryCode: shipsTo[0] } : {}) },
        successUrl: urls.checkoutSuccess,
        cancelUrl: urls.checkoutCancel,
        couponCode: discountCode,
        collectAddress: { allowedCountries: shipsTo },
      });
      return {
        orderId: order.id,
        status: order.status,
        // Some payment adapters (the sandbox) return a path; a person needs a full link.
        checkoutUrl: new URL(redirectUrl, store.url).toString(),
        next: "Give checkoutUrl to the buyer. They confirm the shipping address and pay there; the order is placed once they do. Use get_order_status with the order id and email to follow it.",
        ...(store.sandbox ? { sandbox: "Demo store: the checkout page takes no real payment." } : {}),
      };
    },

    async get_order_status(input) {
      const orderId = requireString(input, "orderId");
      const email = requireString(input, "email").toLowerCase();
      const order = await checkout.getOrder(orderId);
      // Same answer for "no such order" and "wrong email", so ids can't be probed.
      const notFound = new AgentInputError("No order with that id and email.");
      if (!order || (order.shippingInfo.email ?? "").trim().toLowerCase() !== email) throw notFound;
      for (const item of order.items) {
        const sku = await catalog.getSku(item.skuId);
        const product = sku ? await catalog.getProduct(sku.productId) : null;
        if (!product || !(await catalog.isInStore(product))) throw notFound;
      }
      return redactOrder(order);
    },
  };
  if (deps.canShop === false) for (const name of SHOPPING_TOOL_NAMES) delete handlers[name];
  for (const tool of deps.extraTools ?? []) {
    if (AGENT_TOOL_DEFINITIONS.some((builtIn) => builtIn.name === tool.name)) throw new Error(`agent-commerce: extra tool "${tool.name}" clashes with a built-in tool.`);
    if (deps.canShop === false && tool.shopping) continue;
    handlers[tool.name] = (input) => tool.handler(input);
  }
  return handlers;
}
