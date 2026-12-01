import { NextResponse } from "next/server";
import { adoptCartId } from "../../../../../lib/cart-cookie";
import { isDemoSlug } from "../../../../../lib/demos";

/**
 * Gives the buyer their own copy of a cart an AI agent built, then shows the cart page:
 * agents link here (?id=<cartId>) when the buyer wants to finish on the site. An unknown
 * id shows the buyer's own cart instead.
 */
export async function GET(request: Request, { params }: { params: Promise<{ demoSlug: string }> }): Promise<Response> {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug)) return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (id) await adoptCartId(demoSlug, id);
  // Relative to this route, so a single-store deployment (no /demo/<slug> prefix) lands on its own cart page.
  return NextResponse.redirect(new URL("../cart", url));
}

export const dynamic = "force-dynamic";
