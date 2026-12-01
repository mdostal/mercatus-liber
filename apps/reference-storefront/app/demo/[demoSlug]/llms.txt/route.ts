import { storeLlmsTxt } from "@mercatus-liber/agent-commerce";
import { agentAccess, agentCommerceDeps } from "../../../../lib/agent-commerce";
import { isDemoSlug } from "../../../../lib/demos";

/** llms.txt for this store: what it sells and how an agent shops it. */
export async function GET(_request: Request, { params }: { params: Promise<{ demoSlug: string }> }): Promise<Response> {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug) || !agentAccess().discovery) return new Response("Not found", { status: 404 });
  const deps = await agentCommerceDeps(demoSlug);
  return new Response(storeLlmsTxt(deps.store, deps.urls, { canShop: deps.canShop !== false, deps }), {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}

export const dynamic = "force-dynamic";
