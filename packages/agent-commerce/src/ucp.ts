import { AgentInputError } from "./catalog-view.js";
import { resolveAgentAccess, type AgentAccessConfig, type ResolvedAgentAccess } from "./config.js";
import { createAgentToolHandlers, type AgentToolHandler } from "./tools.js";
import type { AgentCommerceDeps } from "./types.js";

/**
 * UCP (Universal Commerce Protocol, ucp.dev) checkout sessions over REST, version 2026-08-25.
 *
 * The store takes payment on its own checkout page, so sessions never reach
 * `ready_for_complete`: once the cart is valid they're `requires_escalation`, and
 * `continue_url` is where the buyer finishes. With the buyer's email that's the payment
 * page itself; without it, the store page that opens the agent's cart (urls.resumeCart).
 * A session is a cart: its id is the cart id, and every operation goes through the same
 * shopper tools (and guard rails) as the MCP endpoint.
 */
export const UCP_VERSION = "2026-08-25";
const SHOPPING = "dev.ucp.shopping";
const CHECKOUT = "dev.ucp.shopping.checkout";

/** The business profile served at /.well-known/ucp. `endpoint` is the REST base, without a trailing slash. */
export function ucpProfile(options: { endpoint: string }): Record<string, unknown> {
  return {
    ucp: {
      version: UCP_VERSION,
      services: {
        [SHOPPING]: [
          {
            version: UCP_VERSION,
            spec: `https://ucp.dev/${UCP_VERSION}/specification/overview/`,
            transport: "rest",
            endpoint: options.endpoint.replace(/\/+$/, ""),
            schema: `https://ucp.dev/${UCP_VERSION}/services/shopping/rest.openapi.json`,
          },
        ],
      },
      capabilities: {
        [CHECKOUT]: [
          {
            version: UCP_VERSION,
            spec: `https://ucp.dev/${UCP_VERSION}/specification/shopping/checkout`,
            schema: `https://ucp.dev/${UCP_VERSION}/schemas/shopping/checkout.json`,
          },
        ],
      },
      // No delegated payment: the buyer pays on the store's own page (continue_url).
      payment_handlers: {},
    },
  };
}

/** Replays a response for a repeated Idempotency-Key. The default store is in memory (best effort on serverless). */
export interface UcpIdempotencyStore {
  get(key: string): Promise<{ fingerprint: string; status: number; body: string } | null>;
  set(key: string, value: { fingerprint: string; status: number; body: string }): Promise<void>;
}

export function createInMemoryIdempotencyStore(maxEntries = 5000, ttlMs = 24 * 60 * 60 * 1000): UcpIdempotencyStore {
  const entries = new Map<string, { at: number; value: { fingerprint: string; status: number; body: string } }>();
  return {
    async get(key) {
      const entry = entries.get(key);
      if (!entry || Date.now() - entry.at > ttlMs) return null;
      return entry.value;
    },
    async set(key, value) {
      entries.set(key, { at: Date.now(), value });
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
    },
  };
}

export interface UcpRequestOptions {
  agentAccess?: AgentAccessConfig;
  env?: Record<string, string | undefined>;
  /** The path the REST endpoint is mounted at, e.g. "/ucp/v1". Operations are matched after it. */
  basePath: string;
  /** Per-client rate limit, as for the MCP endpoint. */
  allow?: (request: Request) => Promise<boolean>;
  idempotency?: UcpIdempotencyStore;
}

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
  "access-control-allow-headers": "content-type, ucp-agent, idempotency-key, request-id, authorization",
};

const defaultIdempotency = createInMemoryIdempotencyStore();

type Body = Record<string, unknown>;
interface CartView {
  cartId: string;
  lines: { skuId: string; lineId?: string; product: { title: string; url: string } | null; options: { key: string; value: unknown }[]; quantity: number; unitPrice: { amount: number; currency: string } | null; personalization?: string }[];
  subtotal: { amount: number; currency: string };
}

/** A business error (HTTP 200), as UCP defines it. */
class UcpBusinessError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly severity: "recoverable" | "requires_buyer_input" | "requires_buyer_review" | "unrecoverable" = "recoverable",
    readonly path?: string,
  ) {
    super(message);
  }
}

export async function handleUcpRequest(request: Request, deps: AgentCommerceDeps, options: UcpRequestOptions): Promise<Response> {
  const access = resolveAgentAccess(options.agentAccess, options.env ?? {});
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (!access.ucp || deps.canShop === false) return httpError(404, "not_found", "UCP checkout isn't available on this store.");
  if (options.allow && !(await options.allow(request))) return httpError(429, "rate_limited", "Too many requests. Try again in a minute.", { "retry-after": "60" });

  const path = new URL(request.url).pathname;
  const base = options.basePath.replace(/\/+$/, "");
  const rest = path.startsWith(base) ? path.slice(base.length) : path;
  const match = /^\/checkout-sessions(?:\/([^/]+))?(?:\/(complete|cancel))?\/?$/.exec(rest);
  if (!match) return httpError(404, "not_found", "No such UCP operation.");
  const [, id, action] = match;
  const op =
    !id && request.method === "POST"
      ? "create"
      : id && !action && request.method === "GET"
        ? "get"
        : id && !action && request.method === "PUT"
          ? "update"
          : id && action && request.method === "POST"
            ? action
            : null;
  if (!op) return httpError(405, "method_not_allowed", "Method not allowed for this operation.");

  let body: Body = {};
  let raw = "";
  if (request.method !== "GET") {
    raw = await request.text();
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      body = parsed as Body;
    } catch {
      return httpError(400, "invalid_json", "The request body must be a JSON object.");
    }
  }

  // Idempotency: the same key and body replays the first response; a different body is a conflict.
  const key = request.headers.get("idempotency-key");
  const store = options.idempotency ?? defaultIdempotency;
  const idemKey = key && request.method !== "GET" ? `${request.method} ${path} ${key}` : null;
  if (idemKey) {
    const seen = await store.get(idemKey);
    if (seen && seen.fingerprint !== raw) return httpError(409, "idempotency_conflict", "This Idempotency-Key was already used with a different request.");
    if (seen) return new Response(seen.body, { status: seen.status, headers: { "content-type": "application/json", ...CORS_HEADERS } });
  }

  const response = await run(deps, access, op, id, body);
  if (idemKey && response.status < 500) {
    await store.set(idemKey, { fingerprint: raw, status: response.status, body: await response.clone().text() });
  }
  return response;
}

async function run(deps: AgentCommerceDeps, access: ResolvedAgentAccess, op: string, id: string | undefined, body: Body): Promise<Response> {
  const tools = createAgentToolHandlers(deps, access);
  try {
    switch (op) {
      case "create": {
        const items = lineItems(body);
        if (items.length === 0) throw new UcpBusinessError("Add at least one line item.", "missing", "recoverable", "$.line_items");
        let cartId: string | undefined;
        for (const item of items) cartId = ((await tools.add_to_cart!({ ...(cartId ? { cartId } : {}), skuId: item.id, quantity: item.quantity })) as CartView).cartId;
        return json(await session(deps, tools, cartId!, body), 201);
      }
      case "get":
        return json(await session(deps, tools, await existing(deps, id!), {}), 200);
      case "update": {
        const cartId = await existing(deps, id!);
        if (Array.isArray(body.line_items)) await replaceLines(tools, cartId, lineItems(body));
        return json(await session(deps, tools, cartId, body), 200);
      }
      case "complete": {
        const cartId = await existing(deps, id!);
        // No delegated payment: the buyer completes on the store's page.
        return json(
          await session(deps, tools, cartId, body, {
            type: "error",
            code: "requires_escalation",
            content: "This store takes payment on its own checkout page. Send the buyer to continue_url to confirm and pay.",
            severity: "requires_buyer_review",
          }),
          200,
        );
      }
      case "cancel": {
        const cartId = await existing(deps, id!);
        const cart = (await tools.get_cart!({ cartId })) as CartView;
        for (const line of cart.lines) await tools.remove_cart_item!({ cartId, skuId: line.skuId, ...(line.lineId ? { lineId: line.lineId } : {}) });
        const out = await session(deps, tools, cartId, {});
        return json({ ...out, status: "canceled", continue_url: undefined }, 200);
      }
    }
    return httpError(404, "not_found", "No such UCP operation.");
  } catch (error) {
    if (error instanceof UcpBusinessError) {
      return json({ ucp: { version: UCP_VERSION, status: "error" }, messages: [message(error)] }, error.code === "not_found" ? 404 : 200);
    }
    if (error instanceof AgentInputError) {
      return json(
        {
          ucp: { version: UCP_VERSION, status: "error" },
          messages: [{ type: "error", code: "invalid", content: error.message, severity: "recoverable" }],
          continue_url: deps.urls.cart,
        },
        200,
      );
    }
    console.error(`[agent-commerce] UCP ${op} failed`, error);
    return httpError(500, "processing_error", "Something went wrong. Try again, or send the buyer to the store's site.");
  }
}

function message(error: UcpBusinessError) {
  return { type: "error", code: error.code, content: error.message, severity: error.severity, ...(error.path ? { path: error.path } : {}) };
}

async function existing(deps: AgentCommerceDeps, id: string): Promise<string> {
  const cart = await deps.cart.getCart(decodeURIComponent(id));
  if (!cart) throw new UcpBusinessError("No checkout session with that id.", "not_found", "unrecoverable");
  return cart.id;
}

function lineItems(body: Body): { id: string; quantity: number }[] {
  if (!Array.isArray(body.line_items)) return [];
  return body.line_items.map((raw, index) => {
    const entry = (raw ?? {}) as { item?: { id?: unknown }; quantity?: unknown };
    const id = typeof entry.item?.id === "string" ? entry.item.id : null;
    const quantity = entry.quantity === undefined ? 1 : entry.quantity;
    if (!id) throw new UcpBusinessError("Each line item needs item.id (a variant id from the catalog).", "missing", "recoverable", `$.line_items[${index}].item.id`);
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) {
      throw new UcpBusinessError("quantity must be a whole number of at least 1.", "invalid", "recoverable", `$.line_items[${index}].quantity`);
    }
    return { id, quantity };
  });
}

/** PUT replaces the whole session: lines not listed go, listed ones take the given quantity. */
async function replaceLines(tools: Record<string, AgentToolHandler>, cartId: string, wanted: { id: string; quantity: number }[]) {
  const current = (await tools.get_cart!({ cartId })) as CartView;
  const want = new Map<string, number>();
  for (const item of wanted) want.set(item.id, (want.get(item.id) ?? 0) + item.quantity);
  for (const line of current.lines) {
    if (line.lineId) continue; // personalized lines are added through the store's own tools; leave them
    if (!want.has(line.skuId)) await tools.remove_cart_item!({ cartId, skuId: line.skuId });
  }
  for (const [skuId, quantity] of want) {
    const line = current.lines.find((l) => l.skuId === skuId && !l.lineId);
    if (!line) await tools.add_to_cart!({ cartId, skuId, quantity });
    else if (line.quantity !== quantity) await tools.update_cart_item!({ cartId, skuId, quantity });
  }
}

async function session(
  deps: AgentCommerceDeps,
  tools: Record<string, AgentToolHandler>,
  cartId: string,
  body: Body,
  extraMessage?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const cart = (await tools.get_cart!({ cartId })) as CartView;
  const currency = cart.subtotal.currency;
  const messages: Record<string, unknown>[] = [];
  const subtotal = cart.subtotal.amount;
  let discount = 0;

  // Discount codes, when the platform sends them (the discount extension's shape, or a plain list).
  const discounts = body.discounts as { codes?: unknown } | undefined;
  const codes = Array.isArray(discounts?.codes) ? discounts.codes.filter((c): c is string => typeof c === "string" && c.trim() !== "") : [];
  let appliedCode: string | null = null;
  if (codes[0] && tools.check_discount_code && cart.lines.length) {
    const checked = (await tools.check_discount_code({ cartId, code: codes[0] })) as { valid: boolean; code: string; subtotal: { amount: number } };
    if (checked.valid) {
      appliedCode = checked.code;
      discount = subtotal - checked.subtotal.amount;
    } else {
      messages.push({ type: "warning", code: "discount_code_invalid", content: `The code "${codes[0]}" doesn't apply to this cart.`, path: "$.discounts.codes[0]" });
    }
  }

  const buyer = (body.buyer ?? {}) as { email?: unknown; first_name?: unknown; last_name?: unknown; full_name?: unknown };
  const email = typeof buyer.email === "string" ? buyer.email.trim() : "";
  let continueUrl = deps.urls.resumeCart ? deps.urls.resumeCart(cartId) : deps.urls.cart;
  let status = cart.lines.length ? "requires_escalation" : "incomplete";
  if (!cart.lines.length) messages.push({ type: "error", code: "missing", content: "The session has no line items.", severity: "recoverable", path: "$.line_items" });
  if (cart.lines.length && email && tools.start_checkout) {
    const name = typeof buyer.full_name === "string" ? buyer.full_name : [buyer.first_name, buyer.last_name].filter((p) => typeof p === "string" && p).join(" ");
    const started = (await tools.start_checkout({ cartId, email, ...(name ? { name } : {}), ...(appliedCode ? { discountCode: appliedCode } : {}) })) as { checkoutUrl: string };
    continueUrl = started.checkoutUrl;
  }
  if (status === "requires_escalation") {
    messages.push({
      type: "error",
      code: "requires_escalation",
      content: email
        ? "The buyer confirms the shipping address and pays on the store's checkout page at continue_url."
        : "The buyer finishes on the store's site at continue_url, which opens this cart. Send buyer.email to go straight to payment.",
      severity: "requires_buyer_input",
    });
  }
  messages.push({ type: "info", content: "Shipping and any tax are added on the store's checkout page." });
  if (deps.store.sandbox) messages.push({ type: "info", content: "This is a demo store in test mode: no real payment is taken." });
  if (extraMessage) messages.unshift(extraMessage);

  const links = deps.store.links ?? {};
  return {
    ucp: { version: UCP_VERSION, capabilities: { [CHECKOUT]: [{ version: UCP_VERSION }] }, payment_handlers: {} },
    id: cartId,
    status,
    currency,
    line_items: cart.lines.map((line) => {
      const unit = line.unitPrice?.amount ?? 0;
      const label = line.options
        .map((o) => String(o.value))
        .filter((v) => v && v !== "none" && v !== "one-size")
        .join(", ");
      const title = line.product ? `${line.product.title}${label ? ` (${label})` : ""}${line.personalization ? ` — ${line.personalization}` : ""}` : line.skuId;
      return {
        id: line.lineId ?? line.skuId,
        item: { id: line.skuId, title, price: unit },
        quantity: line.quantity,
        totals: [
          { type: "subtotal", amount: unit * line.quantity },
          { type: "total", amount: unit * line.quantity },
        ],
      };
    }),
    totals: [
      { type: "subtotal", amount: subtotal },
      ...(discount > 0 ? [{ type: "discount", amount: -discount, display_text: `Code ${appliedCode}` }] : []),
      { type: "total", amount: subtotal - discount },
    ],
    links: [
      links.privacyPolicy ? { type: "privacy_policy", url: links.privacyPolicy } : null,
      links.termsOfService ? { type: "terms_of_service", url: links.termsOfService } : null,
      links.refundPolicy ? { type: "refund_policy", url: links.refundPolicy } : null,
      links.shippingPolicy ? { type: "shipping_policy", url: links.shippingPolicy } : null,
      links.faq ? { type: "faq", url: links.faq } : null,
    ].filter((link) => link !== null),
    messages,
    ...(status === "canceled" ? {} : { continue_url: continueUrl }),
  };
}

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...CORS_HEADERS, ...extra } });
}

function httpError(status: number, code: string, content: string, extra: Record<string, string> = {}): Response {
  return json({ ucp: { version: UCP_VERSION, status: "error" }, messages: [{ type: "error", code, content, severity: "unrecoverable" }] }, status, extra);
}
