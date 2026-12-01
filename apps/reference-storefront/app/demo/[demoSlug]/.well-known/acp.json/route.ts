import { acpDiscovery } from "@mercatus-liber/agent-commerce";
import { acpApiKeys, agentAccess, agentCommerceDeps } from "../../../../../lib/agent-commerce";
import { isDemoSlug } from "../../../../../lib/demos";

/** ACP discovery document, served only when ACP is set up (ACP_API_KEYS). */
export async function GET(_request: Request, { params }: { params: Promise<{ demoSlug: string }> }): Promise<Response> {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug) || !agentAccess().acp || acpApiKeys().length === 0) return new Response("Not found", { status: 404 });
  const deps = await agentCommerceDeps(demoSlug);
  if (deps.canShop === false || !deps.urls.acp) return new Response("Not found", { status: 404 });
  return Response.json(acpDiscovery({ apiBaseUrl: deps.urls.acp }), { headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}

export const dynamic = "force-dynamic";
