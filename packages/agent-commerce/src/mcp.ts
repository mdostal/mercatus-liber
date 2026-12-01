import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { resolveAgentAccess, type AgentAccessConfig, type ResolvedAgentAccess } from "./config.js";
import { AgentInputError, agentToolDefinitions, createAgentToolHandlers } from "./tools.js";
import type { AgentCommerceDeps } from "./types.js";

export const AGENT_SERVER_NAME = "mercatus-liber-shop";

/**
 * A shopper-only MCP server for one store. Admin tools aren't registered here at all,
 * so no input can reach them.
 */
export function createShopperMcpServer(deps: AgentCommerceDeps, access: ResolvedAgentAccess = resolveAgentAccess(undefined)): Server {
  const handlers = createAgentToolHandlers(deps, access);
  const server = new Server(
    { name: AGENT_SERVER_NAME, title: deps.store.name, version: "1.0.0" },
    {
      capabilities: { tools: {} },
      instructions: `${deps.canShop === false ? `You can browse ${deps.store.name} for the person you're helping: search and read product details, then send them to the product page to buy.` : `You can shop ${deps.store.name} for the person you're helping: search, read product details, build a cart and start checkout. Checkout returns a link the person opens to confirm the address and pay.`} Call get_store_info first.${deps.store.notes?.length ? ` Tell the buyer: ${deps.store.notes.join(" ")}` : ""}${deps.store.sandbox ? " This is a demo store in test mode: no real payment is taken." : ""}`,
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: agentToolDefinitions(deps.canShop !== false, deps.extraTools, deps).map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: { title: tool.title, readOnlyHint: tool.readOnly, destructiveHint: false, openWorldHint: false },
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const handler = handlers[name];
    if (!handler) return { isError: true, content: [{ type: "text", text: `Unknown tool "${name}".` }] };
    try {
      const result = await handler(args ?? {});
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result as Record<string, unknown> };
    } catch (err) {
      // Input mistakes are explained; anything else is logged and kept vague, so internals don't leak.
      if (err instanceof AgentInputError) return { isError: true, content: [{ type: "text", text: err.message }] };
      console.error(`[agent-commerce] ${name} failed`, err);
      return { isError: true, content: [{ type: "text", text: `${name} failed. Try again, or send the buyer to ${deps.store.url}.` }] };
    }
  });

  return server;
}

export interface AgentMcpRequestOptions {
  agentAccess?: AgentAccessConfig;
  env?: Record<string, string | undefined>;
  /** Called before each request; return false to refuse it (rate limiting). */
  allow?: (request: Request) => Promise<boolean> | boolean;
}

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type, accept, mcp-protocol-version, mcp-session-id, authorization",
  "access-control-expose-headers": "mcp-session-id, mcp-protocol-version",
};

/**
 * Handles one HTTP request to a store's MCP endpoint (Streamable HTTP, stateless,
 * JSON responses), so it runs on serverless functions. A new server and transport per
 * request: nothing is shared between requests or buyers.
 */
export async function handleAgentMcpRequest(request: Request, deps: AgentCommerceDeps, options: AgentMcpRequestOptions = {}): Promise<Response> {
  const access = resolveAgentAccess(options.agentAccess, options.env ?? {});
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (!access.mcp) return json({ error: "Agent access is turned off for this store." }, 404);
  if (request.method === "GET" || request.method === "DELETE") {
    // Stateless: there's no server-to-client stream or session to end.
    return json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. POST JSON-RPC to this endpoint." }, id: null }, 405);
  }
  if (options.allow && !(await options.allow(request))) {
    return json({ jsonrpc: "2.0", error: { code: -32000, message: "Too many requests. Slow down and try again in a minute." }, id: null }, 429, { "retry-after": "60" });
  }

  const server = createShopperMcpServer(deps, access);
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true }) // no sessionIdGenerator: stateless;
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(CORS_HEADERS)) headers.set(key, value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  } finally {
    await server.close();
  }
}

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...CORS_HEADERS, ...extra } });
}
