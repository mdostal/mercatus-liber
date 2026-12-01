import { storeMcpServerCard } from "@mercatus-liber/agent-commerce";
import { agentAccess, agentCommerceDeps } from "../../../../../lib/agent-commerce";
import { isDemoSlug } from "../../../../../lib/demos";

/** MCP Server Card for this store, so agents find its endpoint without connecting first. */
export async function GET(_request: Request, { params }: { params: Promise<{ demoSlug: string }> }): Promise<Response> {
  const { demoSlug } = await params;
  const access = agentAccess();
  if (!isDemoSlug(demoSlug) || !access.discovery || !access.mcp) return new Response("Not found", { status: 404 });
  const deps = await agentCommerceDeps(demoSlug);
  return Response.json(storeMcpServerCard(deps.store, deps.urls, { canShop: deps.canShop !== false, deps }), {
    headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" },
  });
}

export const dynamic = "force-dynamic";
