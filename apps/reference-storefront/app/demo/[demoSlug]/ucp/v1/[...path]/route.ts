import { handleUcpRequest } from "@mercatus-liber/agent-commerce";
import { AGENT_ACCESS_CONFIG, agentCommerceDeps, agentLimits } from "../../../../../../lib/agent-commerce";
import { isDemoSlug } from "../../../../../../lib/demos";

/** UCP checkout sessions (REST) for this store. See packages/agent-commerce. */
async function handle(request: Request, { params }: { params: Promise<{ demoSlug: string; path: string[] }> }): Promise<Response> {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug)) return new Response("Not found", { status: 404 });
  const deps = await agentCommerceDeps(demoSlug);
  // Match on everything after /ucp/v1, whether or not a single-store deployment rewrote the path.
  const basePath = new URL(request.url).pathname.replace(/\/ucp\/v1(\/.*)?$/, "/ucp/v1");
  return handleUcpRequest(request, deps, { agentAccess: AGENT_ACCESS_CONFIG, env: process.env, ...(await agentLimits(demoSlug)), basePath });
}

export { handle as GET, handle as POST, handle as PUT, handle as OPTIONS };
export const dynamic = "force-dynamic";
