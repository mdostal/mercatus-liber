import { handleAgentMcpRequest } from "@mercatus-liber/agent-commerce";
import { AGENT_ACCESS_CONFIG, agentCommerceDeps, agentLimits } from "../../../../lib/agent-commerce";
import { isDemoSlug } from "../../../../lib/demos";

/**
 * This store's public MCP endpoint: any AI agent can search, read products, fill a cart
 * and start checkout for the person it's helping. Shopper tools only (no admin tools are
 * registered). Stateless Streamable HTTP, so each request stands alone on serverless.
 * Off with AGENT_ACCESS=off.
 */
async function handle(request: Request, { params }: { params: Promise<{ demoSlug: string }> }): Promise<Response> {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug)) return new Response("Not found", { status: 404 });
  return handleAgentMcpRequest(request, await agentCommerceDeps(demoSlug), { agentAccess: AGENT_ACCESS_CONFIG, env: process.env, ...(await agentLimits(demoSlug)) });
}

export const dynamic = "force-dynamic";
export { handle as GET, handle as POST, handle as DELETE, handle as OPTIONS };
