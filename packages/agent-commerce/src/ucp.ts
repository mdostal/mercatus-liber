import { AgentInputError } from "./catalog-view.js";
import { resolveAgentAccess, type AgentAccessConfig, type ResolvedAgentAccess } from "./config.js";
import {
  createInMemoryIdempotencyStore,
  createSessionCart,
  emptySessionCart,
  existingSessionCart,
  parseSessionItems,
  replaceSessionLines,
  SessionInputError,
  sessionLineTitle,
  sessionState,
  type IdempotencyStore,
} from "./sessions.js";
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

export interface UcpRequestOptions {
  agentAccess?: AgentAccessConfig;
  env?: Record<string, string | undefined>;
  /** The path the REST endpoint is mounted at, e.g. "/ucp/v1". Operations are matched after it. */
  basePath: string;
  /** Per-client rate limit, as for the MCP endpoint. */
  allow?: (request: Request) => Promise<boolean>;
  idempotency?: IdempotencyStore;
}

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
  "access-control-allow-headers": "content-type, ucp-agent, idempotency-key, request-id, authorization",
};

const defaultIdempotency = createInMemoryIdempotencyStore();

type Body = Record<string, unknown>;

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
    const cartId = id ? await existingSessionCart(deps, id) : null;
    if (id && !cartId) throw new UcpBusinessError("No checkout session with that id.", "not_found", "unrecoverable");
    switch (op) {
      case "create": {
        const items = parseSessionItems(body.line_items, "$.line_items");
        if (items.length === 0) throw new UcpBusinessError("Add at least one line item.", "missing", "recoverable", "$.line_items");
        return json(await session(deps, tools, await createSessionCart(tools, items), body), 201);
      }
      case "get":
        return json(await session(deps, tools, cartId!, {}), 200);
      case "update":
        if (Array.isArray(body.line_items)) await replaceSessionLines(tools, cartId!, parseSessionItems(body.line_items, "$.line_items"));
        return json(await session(deps, tools, cartId!, body), 200);
      case "complete":
        // No delegated payment: the buyer completes on the store's page.
        return json(
          await session(deps, tools, cartId!, body, {
            type: "error",
            code: "requires_escalation",
            content: "This store takes payment on its own checkout page. Send the buyer to continue_url to confirm and pay.",
            severity: "requires_buyer_review",
          }),
          200,
        );
      case "cancel": {
        await emptySessionCart(tools, cartId!);
        const { continue_url: _gone, ...out } = await session(deps, tools, cartId!, {});
        return json({ ...out, status: "canceled" }, 200);
      }
    }
    return httpError(404, "not_found", "No such UCP operation.");
  } catch (error) {
    if (error instanceof UcpBusinessError) {
      return json({ ucp: { version: UCP_VERSION, status: "error" }, messages: [message(error)] }, error.code === "not_found" ? 404 : 200);
    }
    if (error instanceof SessionInputError) {
      return json({ ucp: { version: UCP_VERSION, status: "error" }, messages: [{ type: "error", code: error.code, content: error.message, severity: "recoverable", path: error.path }] }, 200);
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

async function session(
  deps: AgentCommerceDeps,
  tools: Record<string, AgentToolHandler>,
  cartId: string,
  body: Body,
  extraMessage?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  // Discount codes as the discount extension sends them.
  const discounts = body.discounts as { codes?: unknown } | undefined;
  const code = Array.isArray(discounts?.codes) ? (discounts.codes.find((c): c is string => typeof c === "string" && c.trim() !== "") ?? null) : null;
  const buyer = (body.buyer ?? {}) as { email?: unknown; first_name?: unknown; last_name?: unknown; full_name?: unknown };
  const email = typeof buyer.email === "string" && buyer.email.trim() ? buyer.email.trim() : null;
  const name = typeof buyer.full_name === "string" ? buyer.full_name : [buyer.first_name, buyer.last_name].filter((p) => typeof p === "string" && p).join(" ");
  const state = await sessionState(deps, tools, cartId, { code, email, name: name || null });

  const messages: Record<string, unknown>[] = [];
  if (extraMessage) messages.push(extraMessage);
  if (state.rejectedCode) messages.push({ type: "warning", code: "discount_code_invalid", content: `The code "${state.rejectedCode}" doesn't apply to this cart.`, path: "$.discounts.codes[0]" });
  const status = state.cart.lines.length ? "requires_escalation" : "incomplete";
  if (!state.cart.lines.length) messages.push({ type: "error", code: "missing", content: "The session has no line items.", severity: "recoverable", path: "$.line_items" });
  else
    messages.push({
      type: "error",
      code: "requires_escalation",
      content: state.atPayment
        ? "The buyer confirms the shipping address and pays on the store's checkout page at continue_url."
        : "The buyer finishes on the store's site at continue_url, which opens this cart. Send buyer.email to go straight to payment.",
      severity: "requires_buyer_input",
    });
  messages.push({ type: "info", content: "Shipping and any tax are added on the store's checkout page." });
  if (deps.store.sandbox) messages.push({ type: "info", content: "This is a demo store in test mode: no real payment is taken." });

  const links = deps.store.links ?? {};
  return {
    ucp: { version: UCP_VERSION, capabilities: { [CHECKOUT]: [{ version: UCP_VERSION }] }, payment_handlers: {} },
    id: cartId,
    status,
    currency: state.currency,
    line_items: state.cart.lines.map((line) => {
      const unit = line.unitPrice?.amount ?? 0;
      return {
        id: line.lineId ?? line.skuId,
        item: { id: line.skuId, title: sessionLineTitle(line), price: unit },
        quantity: line.quantity,
        totals: [
          { type: "subtotal", amount: unit * line.quantity },
          { type: "total", amount: unit * line.quantity },
        ],
      };
    }),
    totals: [
      { type: "subtotal", amount: state.subtotal },
      ...(state.discount > 0 ? [{ type: "discount", amount: -state.discount, display_text: `Code ${state.appliedCode}` }] : []),
      { type: "total", amount: state.subtotal - state.discount },
    ],
    links: [
      links.privacyPolicy ? { type: "privacy_policy", url: links.privacyPolicy } : null,
      links.termsOfService ? { type: "terms_of_service", url: links.termsOfService } : null,
      links.refundPolicy ? { type: "refund_policy", url: links.refundPolicy } : null,
      links.shippingPolicy ? { type: "shipping_policy", url: links.shippingPolicy } : null,
      links.faq ? { type: "faq", url: links.faq } : null,
    ].filter((link) => link !== null),
    messages,
    continue_url: state.continueUrl,
  };
}

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...CORS_HEADERS, ...extra } });
}

function httpError(status: number, code: string, content: string, extra: Record<string, string> = {}): Response {
  return json({ ucp: { version: UCP_VERSION, status: "error" }, messages: [{ type: "error", code, content, severity: "unrecoverable" }] }, status, extra);
}
