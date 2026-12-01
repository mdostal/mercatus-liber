import { buildProductFeed, productFeedJsonl } from "@mercatus-liber/agent-commerce";
import { AGENT_SELLER_DETAILS, agentAccess, agentCommerceDeps } from "../../../../lib/agent-commerce";
import { isDemoSlug } from "../../../../lib/demos";

/**
 * This store's product feed: every variant with its price, sale price and stock, as JSON
 * Lines in the format agent shopping search reads. Off with agent discovery.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ demoSlug: string }> }): Promise<Response> {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug) || !agentAccess().discovery) return new Response("Not found", { status: 404 });
  const rows = await buildProductFeed(await agentCommerceDeps(demoSlug), AGENT_SELLER_DETAILS);
  return new Response(productFeedJsonl(rows), {
    headers: { "content-type": "application/jsonl; charset=utf-8", "cache-control": "public, max-age=900" },
  });
}

export const dynamic = "force-dynamic";
