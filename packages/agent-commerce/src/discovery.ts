import { AGENT_SERVER_NAME } from "./mcp.js";
import { agentToolDefinitions } from "./tools.js";
import type { AgentCommerceDeps, AgentExtraTool, StoreProfile, StoreUrls } from "./types.js";

/**
 * llms.txt for one store (https://llmstxt.org): what it sells, its policies, and how an
 * agent shops it. Plain Markdown.
 */
export function storeLlmsTxt(
  store: StoreProfile,
  urls: Pick<StoreUrls, "mcp" | "cart" | "feed" | "ucp">,
  extra: { categories?: { name: string; url: string }[]; canShop?: boolean; extraTools?: AgentExtraTool[]; /** Lists the optional tools its hooks support. */ deps?: AgentCommerceDeps } = {},
): string {
  const canShop = extra.canShop !== false;
  const lines: string[] = [`# ${store.name}`, "", `> ${oneLine(store.description)}`, ""];
  if (store.sandbox) lines.push("This is a demo store in test mode. Checkout takes no real payment and nothing ships.", "");
  if (store.notes?.length) lines.push("## Good to know", "", ...store.notes.map((note) => `- ${oneLine(note)}`), "");
  lines.push(
    "## Shop with an agent",
    "",
    `- MCP endpoint (Streamable HTTP, no sign-in): ${urls.mcp}`,
    `- Tools: ${agentToolDefinitions(canShop, extra.extraTools, extra.deps).map((tool) => tool.name).join(", ")}`,
    canShop
      ? "- Flow: search_products, get_product, add_to_cart, then start_checkout with the buyer's email. It returns a checkout link the buyer opens to confirm the address and pay."
      : "- Flow: search_products and get_product, then send the buyer to the product's url to buy. Agent carts aren't available on this store yet.",
    `- Cart page for the buyer: ${urls.cart}`,
    ...(urls.ucp && canShop ? [`- UCP checkout sessions (REST, version 2026-08-25): ${urls.ucp}/checkout-sessions; profile at /.well-known/ucp`] : []),
    ...(urls.feed ? [`- Product feed (JSON Lines, every variant with price and stock): ${urls.feed}`] : []),
    "",
  );
  if (extra.categories?.length) {
    lines.push("## Categories", "", ...extra.categories.map((category) => `- [${category.name}](${category.url})`), "");
  }
  const policies = store.policies ?? {};
  const policyLines = [
    policies.shipping ? `- Shipping: ${oneLine(policies.shipping)}` : null,
    policies.returns ? `- Returns: ${oneLine(policies.returns)}` : null,
    policies.contact ? `- Contact: ${oneLine(policies.contact)}` : null,
    store.shipsTo?.length ? `- Ships to: ${store.shipsTo.join(", ")}` : null,
    `- Prices in ${store.currency}`,
  ].filter((line): line is string => line !== null);
  lines.push("## Policies", "", ...policyLines, "");
  return lines.join("\n");
}

/** An MCP Server Card (served at /.well-known/mcp.json), so agents can find the endpoint without connecting first. */
export function storeMcpServerCard(
  store: StoreProfile,
  urls: Pick<StoreUrls, "mcp">,
  options: { canShop?: boolean; extraTools?: AgentExtraTool[]; /** Lists the optional tools its hooks support. */ deps?: AgentCommerceDeps } = {},
): Record<string, unknown> {
  const canShop = options.canShop !== false;
  return {
    name: AGENT_SERVER_NAME,
    title: store.name,
    description: oneLine(store.description),
    version: "1.0.0",
    websiteUrl: store.url,
    remotes: [{ type: "streamable-http", url: urls.mcp }],
    authentication: { required: false },
    capabilities: { tools: { listChanged: false } },
    tools: agentToolDefinitions(canShop, options.extraTools, options.deps).map((tool) => ({ name: tool.name, title: tool.title, description: tool.description })),
    commerce: { currency: store.currency, shipsTo: store.shipsTo ?? [], checkout: canShop ? "hosted-link" : "on-site", sandbox: store.sandbox === true },
  };
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
