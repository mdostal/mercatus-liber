import { handleAcpRequest, acpDiscovery } from "./acp.js";
import { resolveAgentAccess, type AgentAccessConfig } from "./config.js";
import { storeLlmsTxt, storeMcpServerCard } from "./discovery.js";
import { buildProductFeed, productFeedJsonl, type SellerDetails } from "./feed.js";
import { handleAgentMcpRequest } from "./mcp.js";
import type { IdempotencyStore } from "./sessions.js";
import type { AgentCommerceDeps } from "./types.js";
import { handleUcpRequest, ucpProfile } from "./ucp.js";

export interface AgentRoutesOptions {
  agentAccess?: AgentAccessConfig;
  env?: Record<string, string | undefined>;
  /** Where the store is mounted, e.g. "" (the site root) or "/shop". Agent paths are matched after it. */
  basePath?: string;
  /** Per-client rate limit for the MCP, UCP and ACP endpoints. */
  allow?: (request: Request) => Promise<boolean>;
  /** Keys issued to agent platforms; ACP stays off without them. */
  acpApiKeys?: string[];
  /** Returns and policy details for the product feed. */
  seller?: SellerDetails;
  idempotency?: IdempotencyStore;
}

/**
 * Every agent-facing path, from one handler, for any server that speaks Request/Response:
 *
 * | Path | What |
 * |---|---|
 * | /mcp | the shopper MCP endpoint |
 * | /llms.txt, /.well-known/mcp.json | discovery |
 * | /feed.jsonl | the product feed |
 * | /.well-known/ucp, /ucp/v1/... | UCP checkout sessions |
 * | /.well-known/acp.json, /acp/... | ACP checkout sessions (with keys) |
 *
 * Returns null for any other path, so a store can try it first and fall through to its own
 * routes. `deps` is called per request; build it the way the store builds its services.
 */
export function createAgentRoutes(
  deps: () => AgentCommerceDeps | Promise<AgentCommerceDeps>,
  options: AgentRoutesOptions = {},
): (request: Request) => Promise<Response | null> {
  const base = (options.basePath ?? "").replace(/\/+$/, "");
  return async (request) => {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(base)) return null;
    const path = url.pathname.slice(base.length) || "/";
    const access = resolveAgentAccess(options.agentAccess, options.env ?? {});
    const shared = { ...(options.agentAccess !== undefined ? { agentAccess: options.agentAccess } : {}), ...(options.env ? { env: options.env } : {}) };
    const notFound = () => new Response("Not found", { status: 404 });
    const keys = options.acpApiKeys ?? [];

    if (path === "/mcp") return handleAgentMcpRequest(request, await deps(), { ...shared, ...(options.allow ? { allow: options.allow } : {}) });
    if (path === "/ucp/v1" || path.startsWith("/ucp/v1/")) {
      return handleUcpRequest(request, await deps(), { ...shared, basePath: `${base}/ucp/v1`, ...(options.allow ? { allow: options.allow } : {}), ...(options.idempotency ? { idempotency: options.idempotency } : {}) });
    }
    if (path === "/acp" || path.startsWith("/acp/")) {
      return handleAcpRequest(request, await deps(), { ...shared, basePath: `${base}/acp`, apiKeys: keys, ...(options.allow ? { allow: options.allow } : {}), ...(options.idempotency ? { idempotency: options.idempotency } : {}) });
    }
    if (request.method !== "GET" && request.method !== "HEAD") return null;

    const cached = { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" };
    switch (path) {
      case "/llms.txt": {
        if (!access.discovery) return notFound();
        const d = await deps();
        return new Response(storeLlmsTxt(d.store, d.urls, { canShop: d.canShop !== false, deps: d }), { headers: { "content-type": "text/plain; charset=utf-8", ...cached } });
      }
      case "/.well-known/mcp.json": {
        if (!access.discovery || !access.mcp) return notFound();
        const d = await deps();
        return Response.json(storeMcpServerCard(d.store, d.urls, { canShop: d.canShop !== false, deps: d }), { headers: cached });
      }
      case "/feed.jsonl": {
        if (!access.discovery) return notFound();
        return new Response(productFeedJsonl(await buildProductFeed(await deps(), options.seller ?? {})), {
          headers: { "content-type": "application/jsonl; charset=utf-8", "cache-control": "public, max-age=900" },
        });
      }
      case "/.well-known/ucp": {
        const d = await deps();
        if (!access.ucp || d.canShop === false) return notFound();
        return Response.json(ucpProfile({ endpoint: d.urls.ucp ?? `${url.origin}${base}/ucp/v1` }), { headers: cached });
      }
      case "/.well-known/acp.json": {
        const d = await deps();
        if (!access.acp || keys.length === 0 || d.canShop === false) return notFound();
        return Response.json(acpDiscovery({ apiBaseUrl: d.urls.acp ?? `${url.origin}${base}/acp` }), { headers: cached });
      }
    }
    return null;
  };
}
