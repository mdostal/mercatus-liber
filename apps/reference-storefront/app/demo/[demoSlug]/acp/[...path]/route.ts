import { handleAcpRequest } from "@mercatus-liber/agent-commerce";
import { acpApiKeys, AGENT_ACCESS_CONFIG, agentCommerceDeps, agentLimits } from "../../../../../lib/agent-commerce";
import { isDemoSlug } from "../../../../../lib/demos";

/** ACP checkout sessions (REST) for this store. Off (404) until ACP_API_KEYS is set. See packages/agent-commerce. */
async function handle(request: Request, { params }: { params: Promise<{ demoSlug: string; path: string[] }> }): Promise<Response> {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug)) return new Response("Not found", { status: 404 });
  const deps = await agentCommerceDeps(demoSlug);
  const basePath = new URL(request.url).pathname.replace(/\/acp(\/.*)?$/, "/acp");
  return handleAcpRequest(request, deps, { agentAccess: AGENT_ACCESS_CONFIG, env: process.env, ...(await agentLimits(demoSlug)), basePath, apiKeys: acpApiKeys() });
}

export { handle as GET, handle as POST, handle as OPTIONS };
export const dynamic = "force-dynamic";
