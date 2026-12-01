import {
  createInMemoryRateLimitStore,
  createRateLimiter,
  customizationAgentHooks,
  resolveAgentAccess,
  type AgentAccessConfig,
  type AgentCategory,
  type AgentCommerceDeps,
  type IdempotencyStore,
  type ResolvedAgentAccess,
  type SellerDetails,
} from "@mercatus-liber/agent-commerce";
import { defaultSelection, priceLine, type LineInput } from "@mercatus-liber/customization";
import { salePriceFor, type StoreApiPromotion } from "@mercatus-liber/store-api";
import { DEMO_REGISTRY, listProductsForDemo, type DemoSlug } from "./demos";
import { listLinesForDemo } from "./lines";
import { searchScope } from "./search-scope";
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

/**
 * Keys issued to agent platforms for ACP checkout (comma-separated in ACP_API_KEYS). ACP is
 * off until there's at least one: unlike MCP and UCP, its agents must authenticate.
 */
export function acpApiKeys(): string[] {
  return (process.env.ACP_API_KEYS ?? "")
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);
}

const AGENT_REQUESTS_PER_MINUTE = 60;
const inMemoryLimit = createInMemoryRateLimitStore();
const limitsByStore = new WeakMap<object, AgentLimits>();

export interface AgentLimits {
  allow: (request: Request) => Promise<boolean>;
  idempotency?: IdempotencyStore;
}

/**
 * Each client's limit (60 requests a minute) and Idempotency-Key replays for this store's
 * agent endpoints. Kept in the store's Postgres when it has one, so they hold across
 * serverless instances; otherwise counted per instance. A database error falls back to the
 * in-memory counter rather than turning agents away.
 */
export async function agentLimits(demoSlug: DemoSlug): Promise<AgentLimits> {
  const shared = (await getServicesForDemo(demoSlug)).agentLimits;
  if (!shared) return (limitsByStore.get(inMemoryLimit) ?? remember(inMemoryLimit, { allow: createRateLimiter({ perMinute: AGENT_REQUESTS_PER_MINUTE, store: inMemoryLimit }) }));
  return (
    limitsByStore.get(shared) ??
    remember(shared, {
      allow: createRateLimiter({
        perMinute: AGENT_REQUESTS_PER_MINUTE,
        store: { increment: (key, windowStart) => shared.rateLimit.increment(key, windowStart).catch(() => inMemoryLimit.increment(key, windowStart)) },
      }),
      idempotency: shared.idempotency,
    })
  );
}

function remember(key: object, limits: AgentLimits): AgentLimits {
  limitsByStore.set(key, limits);
  return limits;
}

/** What the product feed and product pages' structured data say about returns. */
export const AGENT_SELLER_DETAILS: SellerDetails = { acceptsReturns: true, returnDays: 30 };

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

  // The same categories and lines the site's own navigation and search filters use. Loaded once per request.
  let groupingList: Promise<AgentCategory[]> | null = null;
  const loadGroupings = async (): Promise<AgentCategory[]> => {
    const [categories, lines] = await Promise.all([services.marketingCatalog.listCategories({ demoSlug }), listLinesForDemo(services.catalog, demoSlug)]);
    return [
      ...categories.map((category) => ({
        id: category.id,
        slug: category.slug,
        name: category.title,
        kind: "category",
        ...(category.description ? { description: category.description } : {}),
        url: canonicalUrl(`${base}/category/${category.slug}`),
      })),
      ...lines.map(({ line }) => ({ id: line.id, slug: line.slug, name: line.hero?.title ?? line.name, kind: "line", url: canonicalUrl(`${base}/lines/${line.slug}`) })),
    ];
  };
  const groupings = () => (groupingList ??= loadGroupings());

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
      feed: canonicalUrl(`${base}/feed.jsonl`),
      ucp: canonicalUrl(`${base}/ucp/v1`),
      acp: canonicalUrl(`${base}/acp`),
      resumeCart: (cartId) => canonicalUrl(`${base}/cart/resume?id=${encodeURIComponent(cartId)}`),
    },
    catalog: {
      getProductBySlug: (slug) => services.catalog.getProductBySlug(slug),
      getProduct: (id) => services.catalog.getProduct(id),
      getSku: (id) => services.catalog.getSku(id),
      listSkusByProduct: (productId) => services.catalog.listSkusByProduct(productId),
      isInStore: async (product) => (await storeProductIds()).has(product.id),
      listProducts: () => listProductsForDemo(services.catalog, demoSlug),
      salePrice: async (sku) => {
        const sale = salePriceFor(sku, await livePromotions(), new Date());
        return sale ? { amount: sale.amount, currency: sku.price.currency } : null;
      },
      availableUnits: async (skuId) => {
        const level = await services.inventory.getStock(skuId);
        return level ? level.onHand - level.reserved : null;
      },
      listCategories: () => groupings(),
      listProductIdsInCategory: async (key) => {
        // Agents may pass an id or a slug; the site's scopes are by slug.
        const found = (await groupings()).find((group) => group.id === key || group.slug === key);
        if (!found) return null;
        const scope = await searchScope(services, demoSlug, found.kind === "line" ? { line: found.slug } : { category: found.slug });
        return scope ? scope.ids : null;
      },
    },
    // Made-to-order products: the same validation and pricing as the product page's customizer.
    customization: customizationAgentHooks({
      source: {
        ...services.customization,
        // The product page offers the customizer only when the product also has pricing rules.
        getProductCustomizationByProductId: async (productId) =>
          (await services.pricing.getRules(productId)) ? services.customization.getProductCustomizationByProductId(productId) : null,
        listPalette: () => services.customization.listPalette(),
        listFinishTiers: () => services.customization.listFinishTiers(),
        listArtStyles: () => services.customization.listArtStyles(),
        getRegionChoices: (id, finishId, picks) => services.customization.getRegionChoices(id, finishId, picks),
      },
      priceLine: (id, productId, input) => priceLine({ customization: services.customization, pricing: services.pricing }, id, productId, input as LineInput),
      addLine: ({ cartId, skuId, quantity, priced, currency }) =>
        services.cart
          .addItem(cartId, skuId, quantity, undefined, { customization: priced.line, unitPrice: { amount: priced.unitAmount, currency } })
          .then(() => undefined),
      defaultSkuId: async (product) => (await services.catalog.listSkusByProduct(product.id)).find((sku) => sku.status === "active")?.id ?? null,
      defaultSelection: async (id, finishId) => {
        const [made, palette, finishes] = await Promise.all([
          services.customization.getProductCustomization(id),
          services.customization.listPalette(),
          services.customization.listFinishTiers(),
        ]);
        const finish = finishes.find((tier) => tier.id === finishId);
        return made && finish ? defaultSelection(palette, made.regions, finish) : {};
      },
      currency: "USD",
      nameLabel: "Name to embroider",
    }),
    search: services.search,
    cart: services.cart,
    checkout: services.checkout,
    // Carts kept in memory don't survive between serverless requests, so those stores are browse-only for agents.
    canShop: services.durableCarts,
    ...(services.confirmSandboxPayment ? { unpaidOrderMinutes: UNPAID_ORDER_MINUTES } : {}),
  };
}
