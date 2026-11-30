import {
  createRateLimiter,
  resolveAgentAccess,
  type AgentAccessConfig,
  type AgentCommerceDeps,
  type ResolvedAgentAccess,
} from "@mercatus-liber/agent-commerce";
import { salePriceFor, type StoreApiPromotion } from "@mercatus-liber/store-api";
import { DEMO_REGISTRY, listProductsForDemo, type DemoSlug } from "./demos";
import { getServicesForDemo } from "./services";
import { canonicalUrl } from "./site-url";

/**
 * Agent access for the sample stores: on by default, so any AI agent can find, browse
 * and shop them for a person (packages/agent-commerce). A store built from this app
 * turns it off by setting AGENT_ACCESS_CONFIG to `false` below, or AGENT_ACCESS=off in
 * its environment.
 */
export const AGENT_ACCESS_CONFIG: AgentAccessConfig = {};

export function agentAccess(): ResolvedAgentAccess {
  return resolveAgentAccess(AGENT_ACCESS_CONFIG, process.env);
}

/** Per-instance brake on each client: 60 requests a minute (best effort on serverless). */
export const agentRateLimit = createRateLimiter({ perMinute: 60 });

/** Unpaid demo orders release their stock after this long (the sandbox never reports expiry). */
const UNPAID_ORDER_MINUTES = 60;

export async function agentCommerceDeps(demoSlug: DemoSlug): Promise<AgentCommerceDeps> {
  const services = await getServicesForDemo(demoSlug);
  const demo = DEMO_REGISTRY[demoSlug];
  const base = `/demo/${demoSlug}`;

  // One database holds several stores: a product belongs here only if it's in this store's catalog.
  let inStore: Promise<Set<string>> | null = null;
  // Automatic (codeless) sales, so agents quote what checkout charges. Loaded once per request.
  let promotions: Promise<StoreApiPromotion[]> | null = null;
  const livePromotions = () =>
    (promotions ??= services.promotions
      .listPromotions({ demoSlug })
      .then((list) => list.map(({ demoSlug: _demoSlug, ...promotion }) => promotion as StoreApiPromotion)));
  const storeProductIds = () => (inStore ??= listProductsForDemo(services.catalog, demoSlug).then((products) => new Set(products.map((product) => product.id))));

  return {
    store: {
      name: demo.displayName,
      description: demo.description,
      url: canonicalUrl(base),
      currency: "USD",
      shipsTo: ["US"],
      sandbox: services.confirmSandboxPayment !== null,
      policies: {
        shipping: "Shipping is priced at checkout from the delivery address.",
        returns: "Contact the store about a return or exchange within 30 days of delivery.",
      },
    },
    urls: {
      product: (slug) => canonicalUrl(`${base}/products/${slug}`),
      cart: canonicalUrl(`${base}/cart`),
      checkoutSuccess: canonicalUrl(`${base}/order/confirmed`),
      checkoutCancel: canonicalUrl(`${base}/cart`),
      mcp: canonicalUrl(`${base}/mcp`),
    },
    catalog: {
      getProductBySlug: (slug) => services.catalog.getProductBySlug(slug),
      getProduct: (id) => services.catalog.getProduct(id),
      getSku: (id) => services.catalog.getSku(id),
      listSkusByProduct: (productId) => services.catalog.listSkusByProduct(productId),
      isInStore: async (product) => (await storeProductIds()).has(product.id),
      salePrice: async (sku) => {
        const sale = salePriceFor(sku, await livePromotions(), new Date());
        return sale ? { amount: sale.amount, currency: sku.price.currency } : null;
      },
      availableUnits: async (skuId) => {
        const level = await services.inventory.getStock(skuId);
        return level ? level.onHand - level.reserved : null;
      },
    },
    search: services.search,
    cart: services.cart,
    checkout: services.checkout,
    // Carts kept in memory don't survive between serverless requests, so those stores are browse-only for agents.
    canShop: services.durableCarts,
    ...(services.confirmSandboxPayment ? { unpaidOrderMinutes: UNPAID_ORDER_MINUTES } : {}),
  };
}
