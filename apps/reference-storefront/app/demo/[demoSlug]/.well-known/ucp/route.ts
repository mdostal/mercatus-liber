import { ucpProfile } from "@mercatus-liber/agent-commerce";
import { agentAccess, agentCommerceDeps } from "../../../../../lib/agent-commerce";
import { isDemoSlug } from "../../../../../lib/demos";

/** UCP business profile: where agents create checkout sessions for this store. */
export async function GET(_request: Request, { params }: { params: Promise<{ demoSlug: string }> }): Promise<Response> {
  const { demoSlug } = await params;
  const access = agentAccess();
  if (!isDemoSlug(demoSlug) || !access.ucp) return new Response("Not found", { status: 404 });
  const deps = await agentCommerceDeps(demoSlug);
  if (deps.canShop === false || !deps.urls.ucp) return new Response("Not found", { status: 404 });
  return Response.json(ucpProfile({ endpoint: deps.urls.ucp }), {
    headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" },
  });
}

export const dynamic = "force-dynamic";
