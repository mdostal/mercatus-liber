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
 * ACP (Agentic Commerce Protocol, agenticcommerce.dev) checkout sessions over REST,
 * API version 2026-04-17.
 *
 * ACP needs an agent platform the store has issued API keys to, so unlike the MCP endpoint
 * and UCP it is off until the store passes `apiKeys`. Completing a purchase inside the agent
 * needs delegated payment, which stores haven't opted into: a valid session is
 * `requires_escalation`, and `continue_url` is where the buyer pays on the store's own page.
 * Sessions are carts and go through the shopper tools, like UCP's.
 */
export const ACP_VERSION = "2026-04-17";

/** The discovery document served at /.well-known/acp.json. `apiBaseUrl` is the REST base, without a trailing slash. */
export function acpDiscovery(options: { apiBaseUrl: string }): Record<string, unknown> {
  return {
    protocol: { name: "acp", version: ACP_VERSION, supported_versions: [ACP_VERSION] },
    api_base_url: options.apiBaseUrl.replace(/\/+$/, ""),
    transports: ["rest"],
    capabilities: { services: ["checkout"] },
  };
}

export interface AcpRequestOptions {
  agentAccess?: AgentAccessConfig;
  env?: Record<string, string | undefined>;
  /** The path the REST endpoint is mounted at, e.g. "/acp". Operations are matched after it. */
  basePath: string;
  /** Bearer tokens issued to agent platforms. Without any, ACP is off (404). Keep them in the environment. */
  apiKeys: string[];
  allow?: (request: Request) => Promise<boolean>;
  idempotency?: IdempotencyStore;
}

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, authorization, api-version, idempotency-key, request-id, signature, timestamp, accept-language",
};

const defaultIdempotency = createInMemoryIdempotencyStore();

type Body = Record<string, unknown>;

export async function handleAcpRequest(request: Request, deps: AgentCommerceDeps, options: AcpRequestOptions): Promise<Response> {
  const access = resolveAgentAccess(options.agentAccess, options.env ?? {});
  const keys = options.apiKeys.filter((key) => key.trim() !== "");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (!access.acp || keys.length === 0 || deps.canShop === false) return httpError(404, "invalid_request", "not_found", "ACP checkout isn't available on this store.");

  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1]?.trim();
  if (!token || !keys.some((key) => timingSafeEqual(key, token))) return httpError(401, "invalid_request", "unauthorized", "A valid Authorization: Bearer key is required.");
  const version = request.headers.get("api-version");
  if (!version) return httpError(400, "invalid_request", "api_version_required", "Send the API-Version header.", { supported_versions: [ACP_VERSION] });
  if (version !== ACP_VERSION) return httpError(400, "invalid_request", "unsupported_api_version", `API version ${version} isn't supported.`, { supported_versions: [ACP_VERSION] });
  if (options.allow && !(await options.allow(request))) return httpError(429, "invalid_request", "rate_limited", "Too many requests. Try again in a minute.", {}, { "retry-after": "60" });

  const path = new URL(request.url).pathname;
  const base = options.basePath.replace(/\/+$/, "");
  const rest = path.startsWith(base) ? path.slice(base.length) : path;
  const match = /^\/checkout_sessions(?:\/([^/]+))?(?:\/(complete|cancel))?\/?$/.exec(rest);
  if (!match) return httpError(404, "invalid_request", "not_found", "No such ACP operation.");
  const [, id, action] = match;
  const op = !id && request.method === "POST" ? "create" : id && !action && request.method === "GET" ? "get" : id && !action && request.method === "POST" ? "update" : id && action && request.method === "POST" ? action : null;
  if (!op) return httpError(405, "invalid_request", "method_not_allowed", "Method not allowed for this operation.");

  let body: Body = {};
  let raw = "";
  if (request.method === "POST") {
    raw = await request.text();
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      body = parsed as Body;
    } catch {
      return httpError(400, "invalid_request", "invalid_json", "The request body must be a JSON object.");
    }
  }

  const store = options.idempotency ?? defaultIdempotency;
  let idemKey: string | null = null;
  if (request.method === "POST") {
    const key = request.headers.get("idempotency-key");
    if (!key) return httpError(400, "invalid_request", "idempotency_key_required", "POST requests need an Idempotency-Key header.");
    idemKey = `acp ${path} ${token.slice(-8)} ${key}`;
    const seen = await store.get(idemKey);
    if (seen && seen.fingerprint !== raw) return httpError(422, "invalid_request", "idempotency_conflict", "This Idempotency-Key was already used with a different request.");
    if (seen) return new Response(seen.body, { status: seen.status, headers: { "content-type": "application/json", ...CORS_HEADERS } });
  }

  const response = await run(deps, access, op, id, body);
  if (idemKey && response.status < 500) await store.set(idemKey, { fingerprint: raw, status: response.status, body: await response.clone().text() });
  return response;
}

async function run(deps: AgentCommerceDeps, access: ResolvedAgentAccess, op: string, id: string | undefined, body: Body): Promise<Response> {
  const tools = createAgentToolHandlers(deps, access);
  try {
    const cartId = id ? await existingSessionCart(deps, id) : null;
    if (id && !cartId) return httpError(404, "invalid_request", "not_found", "No checkout session with that id.");
    // The schema says line_items; the spec's own examples say items.
    const rawItems = body.line_items ?? body.items;
    const itemsPath = body.line_items !== undefined ? "$.line_items" : "$.items";
    switch (op) {
      case "create": {
        const items = parseSessionItems(rawItems, itemsPath);
        if (items.length === 0) return httpError(400, "invalid_request", "missing", "Add at least one line item.", { param: "$.line_items" });
        return json(await session(deps, tools, await createSessionCart(tools, items), body), 201);
      }
      case "get":
        return json(await session(deps, tools, cartId!, {}), 200);
      case "update":
        if (Array.isArray(rawItems)) await replaceSessionLines(tools, cartId!, parseSessionItems(rawItems, itemsPath));
        return json(await session(deps, tools, cartId!, body), 200);
      case "complete":
        return json(
          await session(deps, tools, cartId!, body, {
            type: "error",
            code: "intervention_required",
            content_type: "plain",
            content: "This store takes payment on its own checkout page, not through delegated payment. Send the buyer to continue_url to pay.",
            resolution: "requires_buyer_review",
          }),
          200,
        );
      case "cancel": {
        await emptySessionCart(tools, cartId!);
        const { continue_url: _gone, ...out } = await session(deps, tools, cartId!, {});
        return json({ ...out, status: "canceled" }, 200);
      }
    }
    return httpError(404, "invalid_request", "not_found", "No such ACP operation.");
  } catch (error) {
    if (error instanceof SessionInputError) return httpError(400, "invalid_request", error.code, error.message, { param: error.path });
    if (error instanceof AgentInputError) return httpError(400, "invalid_request", "invalid", error.message);
    console.error(`[agent-commerce] ACP ${op} failed`, error);
    return httpError(500, "processing_error", "processing_error", "Something went wrong. Try again, or send the buyer to the store's site.");
  }
}

async function session(
  deps: AgentCommerceDeps,
  tools: Record<string, AgentToolHandler>,
  cartId: string,
  body: Body,
  extraMessage?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const discounts = body.discounts as { codes?: unknown } | undefined;
  const codes = [...(Array.isArray(discounts?.codes) ? discounts.codes : []), ...(Array.isArray(body.coupons) ? body.coupons : [])];
  const code = codes.find((c): c is string => typeof c === "string" && c.trim() !== "") ?? null;
  const buyer = (body.buyer ?? {}) as { email?: unknown; first_name?: unknown; last_name?: unknown; full_name?: unknown };
  const email = typeof buyer.email === "string" && buyer.email.trim() ? buyer.email.trim() : null;
  const name = typeof buyer.full_name === "string" ? buyer.full_name : [buyer.first_name, buyer.last_name].filter((p) => typeof p === "string" && p).join(" ");
  const state = await sessionState(deps, tools, cartId, { code, email, name: name || null });

  const messages: Record<string, unknown>[] = [];
  if (extraMessage) messages.push(extraMessage);
  if (state.rejectedCode) messages.push({ type: "error", code: "coupon_invalid", content_type: "plain", content: `The code "${state.rejectedCode}" doesn't apply to this cart.`, resolution: "recoverable", param: "$.discounts.codes" });
  if (!state.cart.lines.length) messages.push({ type: "error", code: "missing", content_type: "plain", content: "The session has no line items.", resolution: "recoverable", param: "$.line_items" });
  else
    messages.push({
      type: "info",
      content_type: "plain",
      content: state.atPayment
        ? "The buyer confirms the shipping address and pays on the store's checkout page at continue_url."
        : "The buyer finishes on the store's site at continue_url, which opens this cart. Send buyer.email to go straight to payment.",
    });
  messages.push({ type: "info", content_type: "plain", content: "Shipping and any tax are added on the store's checkout page." });
  if (deps.store.sandbox) messages.push({ type: "info", content_type: "plain", content: "This is a demo store in test mode: no real payment is taken." });

  const links = deps.store.links ?? {};
  return {
    protocol: { version: ACP_VERSION },
    id: cartId,
    status: state.cart.lines.length ? "requires_escalation" : "incomplete",
    currency: state.currency.toLowerCase(),
    line_items: state.cart.lines.map((line) => {
      const unit = line.unitPrice?.amount ?? 0;
      const name = sessionLineTitle(line);
      return {
        id: line.lineId ?? line.skuId,
        item: { id: line.skuId, name, unit_amount: unit },
        quantity: line.quantity,
        name,
        unit_amount: unit,
        totals: [
          { type: "subtotal", display_text: "Subtotal", amount: unit * line.quantity },
          { type: "total", display_text: "Total", amount: unit * line.quantity },
        ],
      };
    }),
    totals: [
      { type: "subtotal", display_text: "Subtotal", amount: state.subtotal },
      ...(state.discount > 0 ? [{ type: "discount", display_text: `Discount (${state.appliedCode})`, amount: state.discount }] : []),
      { type: "total", display_text: "Total before shipping and tax", amount: state.subtotal - state.discount },
    ],
    fulfillment_options: [],
    messages,
    links: [
      links.termsOfService ? { type: "terms_of_use", url: links.termsOfService } : null,
      links.privacyPolicy ? { type: "privacy_policy", url: links.privacyPolicy } : null,
      links.refundPolicy ? { type: "return_policy", url: links.refundPolicy } : null,
      links.shippingPolicy ? { type: "shipping_policy", url: links.shippingPolicy } : null,
      links.faq ? { type: "faq", url: links.faq } : null,
    ].filter((link) => link !== null),
    capabilities: { payment: { handlers: [] } },
    continue_url: state.continueUrl,
  };
}

function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i % (a.length || 1)) || 0) ^ (b.charCodeAt(i % (b.length || 1)) || 0);
  return diff === 0;
}

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...CORS_HEADERS, ...extra } });
}

function httpError(status: number, type: string, code: string, message: string, more: Record<string, unknown> = {}, headers: Record<string, string> = {}): Response {
  return json({ type, code, message, ...more }, status, headers);
}
