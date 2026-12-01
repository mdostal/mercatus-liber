/**
 * WebMCP (W3C Web Machine Learning CG, webmachinelearning.github.io/webmcp): lets an agent
 * running in the buyer's browser use the store's shopper tools from the page itself.
 *
 * Browser-only and dependency-free, so a storefront can load it on every page without the
 * MCP SDK. Each tool is registered with `document.modelContext.registerTool` (or the older
 * `navigator.modelContext` some trial builds expose) and runs by calling the store's own
 * public MCP endpoint, so the page offers exactly the tools, rules and answers the endpoint
 * does. Does nothing in browsers without WebMCP.
 */

export interface WebMcpToolDefinition {
  name: string;
  title?: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean };
}

interface ModelContext {
  registerTool(
    tool: WebMcpToolDefinition & { execute(input: Record<string, unknown>): Promise<unknown> },
    options?: { signal?: AbortSignal },
  ): Promise<void> | void;
  unregisterTool?(name: string): void;
}

/** The page's WebMCP context, or null when the browser has none. */
export function webMcpContext(scope: { document?: unknown; navigator?: unknown } = globalThis): ModelContext | null {
  const fromDocument = (scope.document as { modelContext?: ModelContext } | undefined)?.modelContext;
  const fromNavigator = (scope.navigator as { modelContext?: ModelContext } | undefined)?.modelContext;
  const context = fromDocument ?? fromNavigator;
  return context && typeof context.registerTool === "function" ? context : null;
}

export interface RegisterWebMcpOptions {
  /** The store's MCP endpoint, e.g. "/mcp". */
  endpoint: string;
  /** Unregisters every tool when aborted (e.g. when the page component unmounts). */
  signal?: AbortSignal;
  fetch?: typeof fetch;
  /** For tests; defaults to the page's own context. */
  context?: ModelContext | null;
}

async function rpc(fetcher: typeof fetch, endpoint: string, method: string, params: Record<string, unknown>, signal?: AbortSignal) {
  const response = await fetcher(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    ...(signal ? { signal } : {}),
  });
  const reply = (await response.json()) as { result?: Record<string, unknown>; error?: { message?: string } };
  if (reply.error) throw new Error(reply.error.message ?? "The store's tools aren't available right now.");
  return reply.result ?? {};
}

/**
 * Registers the store's shopper tools with the browser's WebMCP context. Returns the names
 * registered, or null when the browser has no WebMCP or agent access is off.
 */
export async function registerWebMcpTools(options: RegisterWebMcpOptions): Promise<string[] | null> {
  const context = options.context === undefined ? webMcpContext() : options.context;
  if (!context) return null;
  const fetcher = options.fetch ?? fetch;
  let tools: { name: string; title?: string; description?: string; inputSchema?: Record<string, unknown>; annotations?: { readOnlyHint?: boolean } }[];
  try {
    tools = ((await rpc(fetcher, options.endpoint, "tools/list", {}, options.signal)).tools as typeof tools) ?? [];
  } catch {
    return null; // agent access off (404), offline, or aborted
  }
  const registered: string[] = [];
  for (const tool of tools) {
    if (options.signal?.aborted) break;
    await context.registerTool(
      {
        name: tool.name,
        ...(tool.title ? { title: tool.title } : {}),
        description: tool.description ?? tool.name,
        ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
        annotations: { readOnlyHint: tool.annotations?.readOnlyHint === true },
        async execute(input) {
          const result = await rpc(fetcher, options.endpoint, "tools/call", { name: tool.name, arguments: input ?? {} });
          const text = (result.content as { type: string; text?: string }[] | undefined)?.find((part) => part.type === "text")?.text;
          if (result.isError) throw new Error(text ?? `${tool.name} failed.`);
          return text ?? JSON.stringify(result.structuredContent ?? {});
        },
      },
      options.signal ? { signal: options.signal } : undefined,
    );
    registered.push(tool.name);
  }
  // Older builds have no signal support: unregister by name.
  options.signal?.addEventListener("abort", () => {
    for (const name of registered) context.unregisterTool?.(name);
  });
  return registered;
}
