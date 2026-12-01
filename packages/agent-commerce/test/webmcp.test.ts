import { describe, expect, it, vi } from "vitest";
import { registerWebMcpTools, webMcpContext } from "../src/webmcp.js";

function fakeEndpoint() {
  return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: { name?: string; arguments?: Record<string, unknown> } };
    const result =
      method === "tools/list"
        ? { tools: [{ name: "search_products", title: "Search products", description: "Search.", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } }, { name: "add_to_cart", description: "Add." }] }
        : params.name === "add_to_cart"
          ? { content: [{ type: "text", text: "No variant." }], isError: true }
          : { content: [{ type: "text", text: JSON.stringify({ results: [params.arguments] }) }], structuredContent: {} };
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
  });
}

describe("WebMCP", () => {
  it("finds document.modelContext, falling back to navigator.modelContext", () => {
    const context = { registerTool: () => undefined };
    expect(webMcpContext({ document: { modelContext: context } })).toBe(context);
    expect(webMcpContext({ document: {}, navigator: { modelContext: context } })).toBe(context);
    expect(webMcpContext({ document: {}, navigator: {} })).toBeNull();
  });

  it("registers the endpoint's tools, runs them through it, and unregisters on abort", async () => {
    const registered = new Map<string, { execute(input: Record<string, unknown>): Promise<unknown>; annotations?: { readOnlyHint?: boolean } }>();
    const unregisterTool = vi.fn();
    const context = { registerTool: vi.fn(async (tool: { name: string } & Parameters<typeof registered.set>[1]) => void registered.set(tool.name, tool)), unregisterTool };
    const controller = new AbortController();
    const names = await registerWebMcpTools({ endpoint: "/mcp", fetch: fakeEndpoint() as unknown as typeof fetch, context, signal: controller.signal });
    expect(names).toEqual(["search_products", "add_to_cart"]);
    expect(registered.get("search_products")!.annotations).toEqual({ readOnlyHint: true });
    expect(await registered.get("search_products")!.execute({ query: "cap" })).toBe(JSON.stringify({ results: [{ query: "cap" }] }));
    await expect(registered.get("add_to_cart")!.execute({})).rejects.toThrow("No variant.");
    controller.abort();
    expect(unregisterTool).toHaveBeenCalledTimes(2);
  });

  it("does nothing without WebMCP or when the endpoint is off", async () => {
    expect(await registerWebMcpTools({ endpoint: "/mcp", context: null })).toBeNull();
    const off = vi.fn(async () => new Response("Not found", { status: 404 }));
    expect(await registerWebMcpTools({ endpoint: "/mcp", context: { registerTool: vi.fn() }, fetch: off as unknown as typeof fetch })).toBeNull();
  });
});
