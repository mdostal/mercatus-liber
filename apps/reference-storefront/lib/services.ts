import { cookies } from "next/headers";
import { createAccountService, createInMemoryCustomerProfileRepository, type AccountService } from "@mercatus-liber/account";
import { createClerkAdminAuthAdapter } from "@mercatus-liber/adapter-clerk";
import {
  createPostgresAdapter,
  createPostgresCategoryRepository,
  createPostgresProductCategoryRepository,
  createPostgresCatalogRepository,
  createPostgresProductCatalogRepository,
  createPostgresCartRepository,
  createPostgresIdempotencyStore,
  createPostgresRateLimitStore,
  createPostgresOrderRepository,
  createPostgresCustomerProfileRepository,
  createPostgresPromotionRepository,
  createPostgresReviewRepository,
  createPostgresStorefrontViewRepository,
  createPostgresBundleRepository,
  createPostgresGoalRepository,
  createPostgresGoalVoteRepository,
  createPostgresRecommendationRepository,
  createPostgresCampaignRepository,
  createPostgresServiceAreaRepository,
  createPostgresServiceAreaProductRepository,
  createPostgresBiEventLogRepository,
  createPostgresFulfillmentRoutingRepository,
  createPostgresArtStyleRepository,
  createPostgresFinishTierRepository,
  createPostgresPaletteRepository,
  createPostgresPricingRulesRepository,
  createPostgresProductCustomizationRepository,
  createPostgresProviderCatalogMappingRepository,
  createPostgresMediaStore,
  createPostgresAppliedPromotionStore,
  createPostgresProviderOrderLinkRepository,
  createPostgresManualFulfillmentRecordStore,
  createPostgresStoreApiKeyRepository,
  createPostgresWebhookSubscriptionStore,
  createPostgresWebhookDeliveryLogStore,
  createPostgresDeliveryTrackingStore,
} from "@mercatus-liber/adapter-postgres";
import { createPaypalPaymentAdapter } from "@mercatus-liber/adapter-paypal";
import { createPrintfulCatalogClient, createPrintfulFulfillmentAdapter, PRINTFUL_PROVIDER, type PrintfulCatalogClient, printfulCatalogTargetsFrom, printfulOrderStatusUpdateFrom } from "@mercatus-liber/adapter-printful";
import { createPrintifyFulfillmentAdapter, printifyCatalogTargetsFrom, PRINTIFY_PROVIDER } from "@mercatus-liber/adapter-printify";
import { createSlant3dFulfillmentAdapter, slant3dCatalogTargetsFrom, slant3dOrderStatusUpdateFrom, SLANT3D_PROVIDER } from "@mercatus-liber/adapter-slant3d";
import { createX3dFulfillmentAdapter, createX3dStatusPoller, x3dCatalogTargetsFrom, x3dOrderStoreFrom, X3D_PROVIDER, type X3dPollResult } from "@mercatus-liber/adapter-x3d";
import {
  createSimplyPrintFulfillmentAdapter,
  SIMPLYPRINT_PRINT_FINISHED,
  SIMPLYPRINT_PROVIDER,
  simplyPrintCatalogTargetsFrom,
  simplyPrintOrderStoreFrom,
  simplyPrintPrintLogFrom,
  simplyPrintStatusUpdateFromWebhookAction,
  type SimplyPrintPollResult,
  type SimplyPrintPrintNotice,
} from "@mercatus-liber/adapter-simplyprint";
import { createDapiFulfillmentAdapter, dapiCatalogTargetsFrom, dapiOrderStatusUpdateFrom, dapiSkuIdsFrom, DAPI_PROVIDER } from "@mercatus-liber/adapter-3dapi";
import { dapiSignatureFrom, FULFILLMENT_PROVIDER_EVENT, printfulSignatureFrom, simplyPrintSecretFrom, slant3dSignatureFrom, type FulfillmentProviderEvent, type FulfillmentWebhookReceivers } from "./fulfillment-webhooks";
import { createQuickBooksAccountingSyncAdapter, QUICKBOOKS_PROVIDER } from "@mercatus-liber/adapter-quickbooks";
import { createSanityAdapter } from "@mercatus-liber/adapter-sanity";
import { createCloudinaryFetchAdapter } from "@mercatus-liber/adapter-cloudinary";
import { createShippoShippingAdapter, createShippoTrackingSource } from "@mercatus-liber/adapter-shippo";
import { createShipStationShippingAdapter } from "@mercatus-liber/adapter-shipstation";
import {
  createSqliteAdapterFromDb,
  createSqliteCategoryRepository,
  createSqliteProductCategoryRepository,
  openSqliteDb,
} from "@mercatus-liber/adapter-sqlite";
import { ADMIN_DEV_SESSION_COOKIE, createDefaultAdminAuthAdapter, type AdminAuthAdapter } from "@mercatus-liber/admin-auth";
import {
  createAdvertisingService,
  createInMemoryCampaignRepository,
  type AdvertisingService,
} from "@mercatus-liber/advertising";
import {
  createGa4InsightsAdapter,
  createNoopAdapter,
  createNoopInsightsAdapter,
  createPostHogAdapter,
  createPostHogInsightsAdapter,
  registerAnalyticsSync,
  type AnalyticsAdapter,
  type AnalyticsInsightsAdapter,
} from "@mercatus-liber/analytics";
import { createBundlesService, createInMemoryBundleRepository, type BundlesService } from "@mercatus-liber/bundles";
import {
  createCustomizationService,
  createInMemoryArtStyleRepository,
  createInMemoryFinishTierRepository,
  createInMemoryPaletteRepository,
  createInMemoryPricingRulesRepository,
  createInMemoryProductCustomizationRepository,
  createPricingService,
  type CustomizationService,
  type PricingService,
} from "@mercatus-liber/customization";
import { seedCustomizationExample } from "./customization-seed";
import { createGoalsService, createInMemoryGoalRepository, createInMemoryGoalVoteRepository, type GoalsService } from "@mercatus-liber/community-goals";
import { createCartService, createInMemoryCartRepository, type CartService } from "@mercatus-liber/cart";
import {
  createCatalogService,
  createInMemoryCatalogRepository,
  createInMemoryProductCatalogRepository,
  type CatalogService,
} from "@mercatus-liber/catalog";
import {
  createCmsService,
  createComponentRegistry,
  createInMemoryCmsAdapter,
  type CmsService,
} from "@mercatus-liber/cms";
import {
  createCheckoutOrdersService,
  createInMemoryOrderRepository,
  type CheckoutOrdersService,
} from "@mercatus-liber/checkout-orders";
import {
  createAccountingSyncService,
  createInMemoryAccountingSyncRepository,
  registerAccountingSync,
  type AccountingSyncService,
} from "@mercatus-liber/accounting-sync";
import { createInMemoryEventBus, type EventBus } from "@mercatus-liber/core";
import {
  createFulfillmentService,
  createInMemoryFulfillmentRoutingRepository,
  createManualFulfillmentAdapter,
  MANUAL_FULFILLMENT_PROVIDER,
  type FulfillmentAdapter,
  type FulfillmentRoutingRepository,
  type FulfillmentService,
  type ProviderOrderStatusUpdate,
  createInMemoryProviderCatalogMappingRepository,
  createInMemoryProviderOrderLinkRepository,
  createProviderOrderStatusRecorder,
  externalOrderIdsFrom,
  recordSelfShipment,
  recordSelfShipmentVoided,
  withProviderOrderLinks,
  type ProviderCatalogMappingRepository,
  type ProviderOrderStatusOutcome,
  type SelfShipment,
} from "@mercatus-liber/fulfillment";
import {
  createDefaultBiAdapter,
  createInMemoryBiEventLogRepository,
  registerBiEventLogSync,
  type BiMetricsAdapter,
} from "@mercatus-liber/internal-bi";
import { createInMemoryInventoryAdapter, registerInventorySync, type InventoryAdapter } from "@mercatus-liber/inventory";
import { createPostgresInventoryAdapter } from "@mercatus-liber/adapter-postgres-inventory";
import {
  createMongoAdapter,
  createMongoCategoryRepository,
  createMongoProductCategoryRepository,
  type DbLike as MongoDbLike,
} from "@mercatus-liber/adapter-mongodb";
import {
  connectConvexAdapter,
  connectConvexCartRepository,
  connectConvexCategoryRepository,
  connectConvexProductCategoryRepository,
} from "@mercatus-liber/adapter-convex";
import { MongoClient } from "mongodb";
import { createOrderNotificationPlugin, createPluginRegistry, type OrderNotificationPlugin, type PluginRegistry } from "@mercatus-liber/plugins";
import { createInMemoryAppliedPromotionStore, createInMemoryPromotionRepository, createPromotionsService, type PromotionsService } from "@mercatus-liber/promotions";
import { createInMemoryReviewRepository, createReviewsService, type ReviewsService } from "@mercatus-liber/reviews";
import {
  createInMemoryStorefrontViewRepository,
  createStorefrontViewsService,
  type StorefrontViewsService,
} from "@mercatus-liber/storefront-views";
import {
  createInMemoryRecommendationRepository,
  createRecommendationsService,
  type RecommendationsService,
} from "@mercatus-liber/recommendations";
import {
  createInMemoryCategoryRepository,
  createInMemoryProductCategoryRepository,
  createMarketingCatalogService,
  type MarketingCatalogService,
} from "@mercatus-liber/marketing-catalog";
import { createSandboxPaymentAdapter, createStripeAdapter, type PaymentAdapter } from "@mercatus-liber/payments";
import { createPdpService, type PdpService } from "@mercatus-liber/pdp";
import { createInMemoryIndex, registerCatalogSearchSync, type SearchIndexAdapter } from "@mercatus-liber/search";
import {
  createInMemoryServiceAreaProductRepository,
  createInMemoryServiceAreaRepository,
  createServiceAreaService,
  type ServiceAreaService,
} from "@mercatus-liber/service-areas";
import {
  createDeliveryTrackingService,
  createInMemoryDeliveryTrackingStore,
  createManualShippingAdapter,
  createOrderLabelService,
  registerShipmentsFromFulfillment,
  type DeliveryTrackingService,
  type DeliveryTrackingSource,
  type OrderLabelService,
  type ShippingAdapter,
} from "@mercatus-liber/shipping";
import { createUpsTrackingSource } from "@mercatus-liber/adapter-ups";
import { shipFromAddressFromEnv, voidableLabelIds } from "./shipping-labels";
import { createInMemoryMediaStore, createPassthroughImageAdapter, type ImageAdapter, type MediaStore } from "@mercatus-liber/media";
import { createThemingService, type ThemingService } from "@mercatus-liber/theming";
import { Pool } from "pg";
import { createInMemoryStoreApiKeyRepository, type StoreApiKeyRepository } from "@mercatus-liber/store-api";
import { createInMemoryWebhookDeliveryLogStore, createInMemoryWebhookSubscriptionStore, createWebhookDeliveryService } from "@mercatus-liber/webhooks";
import { DEMO_CATALOG_SLUG, DEMO_REGISTRY, isDemoSlug, type DemoSlug } from "./demos";
import { buildStoreApi, scopeStoreApiKeys, scopeWebhookSubscriptions } from "./store-api";

/**
 * THE ONLY MODULE IN THIS REPO that imports concrete adapter implementations
 * (adapter-sqlite, the Stripe payment adapter). Every subsystem package
 * (catalog/cart/payments/checkout-orders) only ever depends on
 * @mercatus-liber/core plus narrow structural interfaces -- this module is
 * where a real deployment chooses and wires concrete implementations together.
 * See docs/ARCHITECTURE.md's prime directive and cf-07's acceptance criteria.
 *
 * Catalog persistence is env-var-selectable (see the `persistence` branch in
 * buildServices below and lib/adapter-info.ts's Persistence row):
 * `DATABASE_URL` -> Postgres, else `SQLITE_FILE_PATH` -> file-backed SQLite,
 * else the original in-memory SQLite default. Cart/order/promotion/etc.
 * repositories remain in-memory regardless -- this app's documented purpose
 * is still a proof of integration/demo, not a persistent production
 * storefront (see this package's own README and package.json description);
 * durable catalog data is the one piece worth surviving a restart for a
 * real demo/operator, per
 * .pHive/epics/data-backup-restore-and-adapter-portability/docs/design-discussion.md.
 */
/**
 * One configured (or configurable) read-side insights source for the admin
 * "Traffic & Sources" surface (analytics-insights-02). `configured` is a
 * distinct signal from whatever `adapter` actually returns -- the noop
 * adapter also resolves every method with a real empty array, so without
 * this flag the admin page couldn't tell "this provider isn't set up" apart
 * from "this provider is set up and genuinely has zero traffic in range".
 * See design-discussion.md §1c: every configured source is rendered
 * side by side, explicitly labeled, never merged/summed.
 */
export interface InsightsSource {
  /** Matches the `provider` value every row from this adapter carries (AnalyticsInsightsAdapter's ProviderAttributed). */
  provider: string;
  /** Human-readable label for the admin UI, e.g. "PostHog", "Google Analytics (GA4)". */
  label: string;
  configured: boolean;
  adapter: AnalyticsInsightsAdapter;
}

export interface Services {
  events: EventBus;
  analytics: AnalyticsAdapter;
  insightsSources: InsightsSource[];
  catalog: CatalogService;
  cart: CartService;
  checkout: CheckoutOrdersService;
  marketingCatalog: MarketingCatalogService;
  search: SearchIndexAdapter;
  theming: ThemingService;
  pdp: PdpService;
  cms: CmsService;
  account: AccountService;
  inventory: InventoryAdapter;
  serviceAreas: ServiceAreaService;
  plugins: PluginRegistry;
  orderNotificationPlugin: OrderNotificationPlugin;
  promotions: PromotionsService;
  reviews: ReviewsService;
  storefrontViews: StorefrontViewsService;
  bundles: BundlesService;
  goals: GoalsService;
  customization: CustomizationService;
  /** API keys for outside apps such as flayr. See lib/store-api.ts. */
  storeApiKeys: StoreApiKeyRepository;
  /** The store API for this demo, mounted at /api/store/v1/<demoSlug>. */
  storeApi: (request: Request) => Promise<Response>;
  pricing: PricingService;
  recommendations: RecommendationsService;
  advertising: AdvertisingService;
  bi: BiMetricsAdapter;
  adminAuth: AdminAuthAdapter;
  fulfillment: FulfillmentService;
  /** Print-on-demand providers whose webhook secret is set, by provider key. See lib/fulfillment-webhooks.ts. */
  fulfillmentWebhooks: FulfillmentWebhookReceivers;
  /** Set when X3D Studios is configured. X3D sends no webhooks, so this reads its open orders and publishes what changed. */
  pollX3dOrders: (() => Promise<X3dPollResult>) | null;
  /** Set when SimplyPrint is configured. Reads the store's own print queue, publishes what changed, and publishes `simplyprint.print.finished` for each print that is done. */
  pollSimplyPrintQueue: (() => Promise<SimplyPrintPollResult>) | null;
  /** Buying and voiding carrier labels for self-shipped lines, or why that is off. See lib/shipping-labels.ts. */
  orderLabels:
    | { available: true; provider: string; service: OrderLabelService; /** Labels of this order that can still be voided. */ labelsForOrder(orderId: string): Promise<string[]> }
    | { available: false; reason: string };
  /** Publishes `fulfillment.order.status_changed` (provider "manual", status "shipped") for lines the store shipped itself. */
  recordSelfShipment(shipment: SelfShipment): Promise<ProviderOrderStatusOutcome>;
  /**
   * Exposed alongside `fulfillment` (not just wrapped inside it) so the
   * admin fulfillment surface can show a line's routed provider (defaulting
   * to "manual" -- see FulfillmentRoutingRepository) even before any
   * FulfillmentLineRecord exists for it -- FulfillmentService itself only
   * ever reports routing indirectly, via records an adapter has already
   * created (listForOrder/submitOrder), see packages/fulfillment/src/
   * service.ts.
   */
  fulfillmentRouting: FulfillmentRoutingRepository;
  /** Which provider product each SKU is made from (Printful, Printify, X3D, ...). */
  providerCatalogMappings: ProviderCatalogMappingRepository;
  /** Printful's catalog, when PRINTFUL_API_TOKEN is set; null without it (the admin then browses a saved snapshot). */
  printfulCatalog: PrintfulCatalogClient | null;
  /** Files the store keeps itself, such as Printful mockups (whose own URLs are temporary). Served by app/media/[id]. */
  mediaStore: MediaStore;
  /**
   * Non-null only when `payments` was built as a sandbox adapter (see
   * `buildServices`'s payments branch below, sandbox-checkout epic) --
   * `/demo/[demoSlug]/checkout/sandbox`'s own server action calls this
   * directly once the shopper submits the sandbox "Pay" form, exactly the
   * role a verified Stripe webhook plays for `payments` in real-Stripe mode.
   * Null whenever a real STRIPE_SECRET_KEY is configured, since that sandbox
   * checkout page/route is never reached in that mode.
   */
  confirmSandboxPayment: ((sessionId: string) => Promise<void>) | null;
  /** Whether carts and orders survive between requests: Postgres, or one long-running server. In memory on serverless (Vercel) they don't, since each request may hit a new instance. */
  durableCarts: boolean;
  /**
   * Agent rate limits and Idempotency-Key replays kept in the store's Postgres, so they hold
   * across serverless instances. Null without a database (an in-memory counter is used).
   */
  agentLimits: {
    rateLimit: { increment(key: string, windowStart: number): Promise<number> };
    idempotency: { get(key: string): Promise<{ fingerprint: string; status: number; body: string } | null>; set(key: string, value: { fingerprint: string; status: number; body: string }): Promise<void> };
  } | null;
  /**
   * The physical shipping-transaction subsystem (@mercatus-liber/shipping,
   * epic shipping-rate-and-labels) -- distinct from `fulfillment` above
   * (which routes *who produces/ships* a line), this is *the shipping
   * transaction itself*: rate shopping, label purchase, tracking. Keyed by
   * provider, same additive "manual default always present, a real
   * provider's key present only when its env var is configured" shape as
   * `fulfillment`'s own `adapters` map (see the `shipping` build below) --
   * `"manual"` (createManualShippingAdapter, packages/shipping) is always
   * present; `"shippo"` is additionally present only when
   * `SHIPPO_API_TOKEN` is set. Not itself wrapped in a routing service (no
   * ShippingService/routing-repository equivalent of FulfillmentService
   * exists yet -- out of scope for this story, which only builds the real
   * Shippo adapter and its wiring); a caller picks the adapter it wants
   * directly from this map.
   */
  shipping: Record<string, ShippingAdapter>;
  /**
   * Delivery tracking (docs/subsystems/29-delivery-tracking.md): every tracking
   * number fulfillment announces is registered here. Sources: UPS's Track API
   * when `UPS_CLIENT_ID` + `UPS_CLIENT_SECRET` are set (UPS parcels, with
   * proof of delivery), then Shippo when `SHIPPO_API_TOKEN` is set. With
   * neither, shipments are stored but not tracked. Nothing here sends email;
   * a store adds `registerDeliveryNotifications`.
   */
  deliveryTracking: DeliveryTrackingService;
  /** image-cdn epic -- resolves a product's raw image `url` into a real deliverable URL, see @mercatus-liber/media's own doc comment. */
  media: ImageAdapter;
  /**
   * @mercatus-liber/accounting-sync (epic accounting-erp-sync-adapter) --
   * pushes a paid order into a real accounting/ERP system of record. Unlike
   * `fulfillment`/`shipping` above, there is no zero-infra local default
   * here (there is no meaningful "manual" accounting-sync provider) -- this
   * is `null` whenever `QUICKBOOKS_REALM_ID` (plus either a direct access
   * token or full OAuth2 refresh credentials) isn't configured, same
   * null-when-unconfigured shape as `confirmSandboxPayment` above. Admin
   * surfaces/callers must check for `null` before calling `syncOrder`
   * directly (e.g. a "retry sync" button); the automatic
   * `checkout.order.paid` -> sync dispatch itself is only ever registered
   * (see buildServices's own accounting-sync section) when this is
   * non-null.
   */
  accountingSync: AccountingSyncService | null;
}

/**
 * The Stripe SDK throws synchronously at construction time ("Neither apiKey
 * nor config.authenticator provided") when given an empty secretKey --
 * which would otherwise break every page in this app, not just checkout,
 * since `checkout` here is also used to build `account`/`inventory` (via
 * their structural OrderLookup dependency) and so can't simply be built
 * lazily as a whole the way shop.mdostal.com's own services.ts does. This
 * wrapper defers constructing the real Stripe client until a payment
 * method is actually called, so pages that never touch checkout never pay
 * for (or fail on) an unconfigured Stripe key.
 */
function createLazyStripeAdapter(config: { secretKey: string; webhookSecret: string; events: EventBus }): PaymentAdapter {
  let real: PaymentAdapter | null = null;
  function get(): PaymentAdapter {
    if (!real) real = createStripeAdapter(config);
    return real;
  }
  return {
    createPaymentSession: (input) => get().createPaymentSession(input),
    confirmPayment: (sessionId) => get().confirmPayment(sessionId),
    handleWebhookEvent: (rawBody, signature) => get().handleWebhookEvent(rawBody, signature),
  };
}

/**
 * Wraps createDefaultAdminAuthAdapter's dependency-injected cookie reader
 * (subsystem 21, @mercatus-liber/admin-auth) with a real next/headers
 * cookies() lookup. That adapter's `getSessionCookie` dependency is
 * synchronous (`() => string | undefined`), matching how the package (which
 * depends on @mercatus-liber/core only, no Next.js) was designed -- but
 * Next's own `cookies()` is async (`Promise<ReadonlyRequestCookies>`, see
 * node_modules/next/dist/server/request/cookies.d.ts). This wrapper's own
 * getCurrentSession() awaits cookies() first, stashes the resolved value in
 * `latestCookieValue`, then calls straight into the base adapter's
 * getCurrentSession() (which has no `await` before it reads the injected
 * closure -- see default-adapter.ts), so the read-then-consume pair below
 * never has an await between them and nothing from a concurrent request can
 * interleave in that window.
 */
function createDevAdminAuthAdapter(): AdminAuthAdapter {
  let latestCookieValue: string | undefined;
  const base = createDefaultAdminAuthAdapter({ getSessionCookie: () => latestCookieValue });
  return {
    ...base,
    async getCurrentSession() {
      const cookieStore = await cookies();
      latestCookieValue = cookieStore.get(ADMIN_DEV_SESSION_COOKIE)?.value;
      return base.getCurrentSession();
    },
  };
}

/**
 * community-goals-storefront-wiring: pinned onto `globalThis`, not a plain
 * module-level `const`, after a real, confirmed-live bug -- a `next start`
 * production build still had it, so this is NOT a dev/Turbopack-only
 * artifact. Next.js's App Router bundles Route Handlers (app/api/**\/
 * route.ts) into their OWN module graph, separate from the Server Action/
 * page-render bundle -- a plain top-level `const` gets its own, genuinely
 * separate instance per bundle, even inside the same long-running Node
 * process. Confirmed directly: created a goal via the admin page's Server
 * Action, then queried the SAME demo's goals from a Route Handler --
 * `listGoals()` came back empty there. Any backend whose own state is
 * already durable and shared externally (Postgres/Mongo/Convex) never hits
 * this, since both bundles independently connect to the SAME external
 * store regardless of which module instance holds the connection pool --
 * this was invisible until community-goals became the first subsystem
 * pairing a Route Handler with in-memory, Server-Action-written mutable
 * state. `globalThis` is one object shared by every module instance in the
 * process (the same Next.js-recommended pattern used to survive HMR for a
 * Prisma client singleton), so this fix restores "the in-memory default
 * genuinely works, zero infra" (docs/ARCHITECTURE.md principle 4) for
 * every subsystem's in-memory repository, not just this one.
 */
const globalForServices = globalThis as unknown as { __mercatusLiberServicesByDemo?: Map<DemoSlug, Promise<Services>> };
const servicesByDemo: Map<DemoSlug, Promise<Services>> = globalForServices.__mercatusLiberServicesByDemo ?? (globalForServices.__mercatusLiberServicesByDemo = new Map());

/**
 * per-demo-backend-diversity epic: `print-shop` -> `PRINT_SHOP`,
 * `northline` -> `NORTHLINE`, `broadleaf` -> `BROADLEAF` -- the per-demo
 * env-var override prefix, derived from the route's own real demoSlug, not
 * a hardcoded map (so a future demo needs zero code changes here).
 */
export function demoEnvPrefix(demoSlug: DemoSlug): string {
  return demoSlug.toUpperCase().replace(/-/g, "_");
}

interface DemoPersistenceEnv {
  databaseUrl: string | undefined;
  mongodbUrl: string | undefined;
  convexUrl: string | undefined;
  sqliteFilePath: string | undefined;
}

/**
 * Resolves this ONE demo's real persistence backend choice. Real design
 * decision (see .pHive/epics/per-demo-backend-diversity/docs/
 * design-discussion.md §2a for the full reasoning, confirmed with the user
 * at the design sign-off gate): once ANY `<PREFIX>_*` var is set for this
 * demo, resolution uses ONLY this demo's own 4 vars (falling to in-memory
 * if none of ITS OWN 4 are set) -- it does NOT fall back per-field to the
 * global vars. A naive per-field fallback has a real bug: if northline only
 * sets `NORTHLINE_MONGODB_URL`, falling back to the *global* `DATABASE_URL`
 * for its unset `NORTHLINE_DATABASE_URL` would mean northline resolves to
 * the global Postgres URL and never reaches Mongo at all, since Postgres
 * still wins the priority chain below. A demo with ZERO per-demo vars set
 * behaves byte-for-byte as before this epic (falls through to the global
 * chain) -- fully backward compatible for any deployment that never adopts
 * per-demo vars.
 */
export function resolveDemoPersistenceEnv(demoSlug: DemoSlug): DemoPersistenceEnv {
  const prefix = demoEnvPrefix(demoSlug);
  const perDemo: DemoPersistenceEnv = {
    databaseUrl: process.env[`${prefix}_DATABASE_URL`],
    mongodbUrl: process.env[`${prefix}_MONGODB_URL`],
    convexUrl: process.env[`${prefix}_CONVEX_URL`],
    sqliteFilePath: process.env[`${prefix}_SQLITE_FILE_PATH`],
  };
  const hasOverride = Object.values(perDemo).some(Boolean);
  if (hasOverride) return perDemo;
  return {
    databaseUrl: process.env.DATABASE_URL,
    mongodbUrl: process.env.MONGODB_URL,
    convexUrl: process.env.CONVEX_URL,
    sqliteFilePath: process.env.SQLITE_FILE_PATH,
  };
}

async function buildServices(demoSlug: DemoSlug): Promise<Services> {
  const events = createInMemoryEventBus();

  // PostHog by default when a key is configured; no-op otherwise -- same
  // documented "empty config -> harmless fallback" pattern as the Stripe
  // adapter's empty secretKey. Wired before seeding so demo/seed activity
  // is covered by the same event-bus subscription real requests get.
  const analytics: AnalyticsAdapter = process.env.POSTHOG_API_KEY
    ? createPostHogAdapter({ apiKey: process.env.POSTHOG_API_KEY, host: process.env.POSTHOG_HOST })
    : createNoopAdapter();
  registerAnalyticsSync({ events, analytics });

  // Read-side insights sources for /admin/metrics' "Traffic & Sources"
  // section (analytics-insights-02) -- same env-var-truthy-picks-the-real-
  // adapter-else-noop-fallback shape as every other branch in this function,
  // but each of these two is independently configurable (a demo can have
  // neither, either, or both switched on) and each `configured` flag is
  // tracked explicitly so the admin page can render an honest "not
  // configured" state instead of an empty-looking table -- see InsightsSource
  // above.
  //
  // PostHog: per posthog-insights-adapter.ts's own doc comment (researched,
  // not assumed, in story 1), the Query API requires a distinct **personal**
  // API key with query:read scope -- POSTHOG_PERSONAL_API_KEY is deliberately
  // a different env var from the write-side POSTHOG_API_KEY above, they are
  // not interchangeable credentials. POSTHOG_APP_HOST is likewise distinct
  // from the write-side POSTHOG_HOST (ingestion host): the Query API is
  // served from PostHog's **app** host (e.g. https://us.posthog.com), not
  // the ingestion host (e.g. https://us.i.posthog.com).
  const postHogInsightsConfigured = Boolean(process.env.POSTHOG_PERSONAL_API_KEY && process.env.POSTHOG_PROJECT_ID);
  const postHogInsights: AnalyticsInsightsAdapter = postHogInsightsConfigured
    ? createPostHogInsightsAdapter({
        personalApiKey: process.env.POSTHOG_PERSONAL_API_KEY!,
        projectId: process.env.POSTHOG_PROJECT_ID!,
        host: process.env.POSTHOG_APP_HOST,
      })
    : createNoopInsightsAdapter();

  // GA4: a real credential gate (property ID + service-account key) per
  // ga4-insights-adapter.ts's own doc comment and this story's disclosure
  // requirement -- see this story's final report for whether a real
  // credential was available in this environment. GA4_PRIVATE_KEY holds the
  // service-account JSON key file's `private_key` field; env vars can't carry
  // real newlines reliably, so the conventional (Firebase Admin SDK, etc.)
  // escaped-`\n` encoding is unescaped here before use.
  const ga4InsightsConfigured = Boolean(
    process.env.GA4_PROPERTY_ID && process.env.GA4_SERVICE_ACCOUNT_EMAIL && process.env.GA4_PRIVATE_KEY,
  );
  const ga4Insights: AnalyticsInsightsAdapter = ga4InsightsConfigured
    ? createGa4InsightsAdapter({
        propertyId: process.env.GA4_PROPERTY_ID!,
        serviceAccountEmail: process.env.GA4_SERVICE_ACCOUNT_EMAIL!,
        privateKey: process.env.GA4_PRIVATE_KEY!.replace(/\\n/g, "\n"),
      })
    : createNoopInsightsAdapter();

  const insightsSources: InsightsSource[] = [
    { provider: "posthog", label: "PostHog", configured: postHogInsightsConfigured, adapter: postHogInsights },
    { provider: "ga4", label: "Google Analytics (GA4)", configured: ga4InsightsConfigured, adapter: ga4Insights },
  ];

  // Real Clerk adapter when a real Clerk account is configured; the
  // zero-infra, local-development-only dev default otherwise -- same
  // two-branch "env var truthy picks the real adapter, else a harmless
  // local fallback" shape as the analytics branch above (see
  // admin-auth-03-route-and-mutation-gating.yaml). CLERK_SECRET_KEY is also
  // the single signal apps/reference-storefront/app/demo/[demoSlug]/layout.tsx
  // uses to decide whether to render <ClerkProvider/> at all (the
  // demo-agnostic app/(landing)/layout.tsx needs no Clerk UI at all, since
  // no admin route lives outside a demo) -- clerkMiddleware()/<ClerkProvider> both throw immediately when
  // Clerk isn't actually configured (confirmed by reading @clerk/nextjs's
  // own source), so every one of those call sites must agree on the same
  // "is Clerk configured" check.
  // A Clerk account alone is not admin access (sign-up may be public). A
  // public demo can set ADMIN_OPEN_VIEWER=on so signed-in strangers browse
  // the admin read-only; viewers never see buyers' personal details.
  const adminAuth: AdminAuthAdapter = process.env.CLERK_SECRET_KEY
    ? createClerkAdminAuthAdapter({ unassignedRole: process.env.ADMIN_OPEN_VIEWER === "on" ? "viewer" : null })
    : createDevAdminAuthAdapter();

  // Real Postgres adapter when DATABASE_URL is configured; else real
  // file-backed SQLite when SQLITE_FILE_PATH is configured (DATABASE_URL
  // unset); else today's original in-memory SQLite default -- same
  // three/two-branch "env var truthy picks the real adapter, else a
  // harmless local fallback" shape as the CMS/admin-auth/analytics
  // branches above (see
  // .pHive/epics/data-backup-restore-and-adapter-portability/docs/design-discussion.md
  // §1a). Before this story there was no env branch here at all --
  // catalog data was unconditionally in-memory and lost on every restart.
  // createPostgresAdapter (packages/adapter-postgres) owns running its own
  // idempotent schema DDL against the pool; this module only constructs
  // the pg.Pool from DATABASE_URL, mirroring
  // packages/create-store/src/scaffold.ts's generated services.ts wiring
  // for the same adapter.
  // per-demo-backend-diversity epic: resolved per THIS demo (see
  // resolveDemoPersistenceEnv's own doc comment) -- print-shop, northline,
  // and broadleaf can each genuinely run a different real backend
  // simultaneously, provable live at /architecture and each demo's own
  // /start page, not just one global choice forced onto all 3 stores.
  const demoPersistenceEnv = resolveDemoPersistenceEnv(demoSlug);
  // ims-postgres-alternate epic: hoisted (not constructed inline anymore)
  // so the real Postgres-backed InventoryAdapter below can share this exact
  // same connection pool instead of opening a second one against the same
  // database -- both are real uses of the one resolved databaseUrl, not two
  // independent env-var checks that happen to agree. Real production
  // incident, confirmed live: a serverless deployment (each cold start
  // opening its OWN Pool) against Supabase's Supavisor pooler hit
  // `EMAXCONNSESSION: max clients reached in session mode` with the
  // node-postgres default max of 10 per Pool -- many concurrent instances
  // each holding up to 10 connections exhausts a shared pooler fast. max: 1
  // is the documented safe default for serverless (node-postgres's own
  // pool-sizing guide); this also requires DATABASE_URL to point at
  // Supavisor's transaction-mode port (6543), not session-mode (5432),
  // which is Supabase's own documented recommendation for serverless.
  const pgPool = demoPersistenceEnv.databaseUrl
    ? new Pool({ connectionString: demoPersistenceEnv.databaseUrl, max: 1 })
    : null;
  // adapter-mongodb epic: MONGODB_URL is checked only when DATABASE_URL
  // isn't set for this demo -- a demo picks ONE real external catalog
  // backend, not a priority race between two. A real MongoClient (not
  // connectMongoAdapter's own internal one) is constructed here so its `db`
  // can be shared with createMongoCategoryRepository/
  // createMongoProductCategoryRepository below, the same connection-sharing
  // principle as pgPool -- confirmed necessary via real research this
  // session: MongoDB's connection model is TCP/pooled like Postgres, not
  // stateless like Convex's HTTP client, so a second independent MongoClient
  // per demo build would double real connection usage for no reason.
  const mongoClient = !pgPool && demoPersistenceEnv.mongodbUrl
    ? new MongoClient(demoPersistenceEnv.mongodbUrl, { maxPoolSize: 5, maxIdleTimeMS: 60000 })
    : null;
  if (mongoClient) await mongoClient.connect();
  const mongoDb = mongoClient ? (mongoClient.db() as unknown as MongoDbLike) : null;
  // adapter-convex epic: same "only checked when nothing higher-priority
  // is already set" shape as mongo above -- CONVEX_URL is the least
  // preferred of the 3 real external backends here only because it's the
  // newest/least battle-tested in this codebase, not a statement about
  // Convex itself. Convex's ConvexHttpClient is a stateless HTTP client
  // (confirmed via research, docs.convex.dev), not a pooled TCP connection
  // -- no equivalent sharing concern to pgPool/mongoClient above, so the
  // catalog and category repositories below each just call their own
  // independent connect* helper.
  const convexUrl = !pgPool && !mongoDb ? demoPersistenceEnv.convexUrl : undefined;
  const convexAdapter = convexUrl ? await connectConvexAdapter(convexUrl) : null;
  // SQLite (file or :memory:) db handle, opened once and shared with the
  // category repositories below, the same sharing principle as pgPool/
  // mongoDb -- only actually opened when nothing higher-priority resolved.
  const sqliteDb =
    !pgPool && !mongoDb && !convexAdapter
      ? openSqliteDb(demoPersistenceEnv.sqliteFilePath ?? ":memory:")
      : null;
  const persistence = pgPool
    ? await createPostgresAdapter(pgPool)
    : mongoDb
      ? await createMongoAdapter(mongoDb)
      : convexAdapter
        ? convexAdapter
        : createSqliteAdapterFromDb(sqliteDb!);
  // full-commerce-persistence-audit epic: a real, named Catalog entity with
  // its own metadata that products are genuinely assigned to (not implicit
  // from which database a product happens to live in) -- Postgres-only in
  // this pass (see design-discussion.md §2a), falling back to in-memory for
  // every other backend, same two-state pattern every other subsystem below
  // uses.
  const catalogs = pgPool ? createPostgresCatalogRepository(pgPool) : createInMemoryCatalogRepository();
  const productCatalogs = pgPool
    ? createPostgresProductCatalogRepository(pgPool)
    : createInMemoryProductCatalogRepository();
  const catalog = createCatalogService({ persistence, events, catalogs, productCatalogs });

  // per-demo-backend-diversity epic: categories/product-category assignments
  // now genuinely persist to whichever real backend this demo resolved
  // above, sharing the SAME connection as `persistence` (pgPool/mongoDb/
  // sqliteDb) rather than a second independently-chosen backend -- the
  // marketing catalog is built FROM this store's real product/SKU data, not
  // a parallel in-memory set (explicit user correction at this epic's design
  // sign-off gate). Falls to the in-memory reference implementation only
  // when nothing above resolved (matches the in-memory-`persistence` case).
  const categoryRepository = pgPool
    ? createPostgresCategoryRepository(pgPool)
    : mongoDb
      ? await createMongoCategoryRepository(mongoDb)
      : convexUrl
        ? await connectConvexCategoryRepository(convexUrl)
        : sqliteDb
          ? createSqliteCategoryRepository(sqliteDb)
          : createInMemoryCategoryRepository();
  const productCategoryRepository = pgPool
    ? createPostgresProductCategoryRepository(pgPool)
    : mongoDb
      ? createMongoProductCategoryRepository(mongoDb)
      : convexUrl
        ? await connectConvexProductCategoryRepository(convexUrl)
        : sqliteDb
          ? createSqliteProductCategoryRepository(sqliteDb)
          : createInMemoryProductCategoryRepository();

  // Carts live with the store's catalog: Postgres, or Convex for a Convex store (Broadleaf),
  // so they survive between serverless requests and agents can hold one.
  const cartRepository = pgPool ? createPostgresCartRepository(pgPool) : convexUrl ? await connectConvexCartRepository(convexUrl) : null;
  const cart = createCartService({
    repository: cartRepository ?? createInMemoryCartRepository(),
    skus: catalog,
    events,
  });

  // Real Stripe when a real key is configured; else real PayPal when its own
  // real client credentials are configured (second-payment-processor-adapter
  // epic -- PaymentAdapter's second real implementation, proving the
  // interface genuinely is provider-agnostic the same way
  // @mercatus-liber/adapter-postgres proved persistence is); else a real,
  // fully-working no-external-provider sandbox adapter (sandbox-checkout
  // epic). Same priority-chain shape as the persistence branch above
  // (Postgres > Mongo > Convex > SQLite) -- a deployment picks ONE real
  // payment provider, not a race between two; Stripe keeps priority over
  // PayPal only because it was this app's original real provider before
  // this epic (first configured wins, not an endorsement). Unlike every
  // other env-var-truthy branch in this function, the final "else" here is
  // not a harmless-but-inert fallback: it's a third genuine PaymentAdapter
  // implementation that actually completes checkout, so "practice card"
  // orders always work in this deployment (no real Stripe or PayPal account
  // exists for it) without needing any credential. See
  // packages/payments/src/sandbox-adapter.ts's own doc comment for why this
  // is possible with zero changes to checkout-orders.
  //
  // No real PayPal developer account/app exists in this environment -- see
  // this story's final report and @mercatus-liber/adapter-paypal's own unit
  // test suite for the real correctness proof against PayPal's actual,
  // current, live-researched Orders v2 API shape; this branch is
  // unexercised against a live PayPal API here. PAYPAL_WEBHOOK_ID is
  // optional -- handleWebhookEvent fails closed
  // (PaypalWebhookSignatureNotConfiguredError) without it rather than
  // trusting an unverified payload, the same fail-closed-by-default posture
  // as adapter-printify's own webhook verifier. PAYPAL_BASE_URL defaults to
  // PayPal's real sandbox base (adapter-paypal's http-client.ts) -- set it
  // to PayPal's real live base (https://api-m.paypal.com) to go live.
  const paypalConfigured = Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);
  const sandboxPayments =
    process.env.STRIPE_SECRET_KEY || paypalConfigured
      ? null
      : createSandboxPaymentAdapter({ events, checkoutPagePath: `/demo/${demoSlug}/checkout/sandbox` });
  const payments: PaymentAdapter =
    sandboxPayments ??
    (process.env.STRIPE_SECRET_KEY
      ? createLazyStripeAdapter({
          secretKey: process.env.STRIPE_SECRET_KEY,
          webhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
          events,
        })
      : createPaypalPaymentAdapter({
          clientId: process.env.PAYPAL_CLIENT_ID!,
          clientSecret: process.env.PAYPAL_CLIENT_SECRET!,
          ...(process.env.PAYPAL_BASE_URL ? { baseUrl: process.env.PAYPAL_BASE_URL } : {}),
          ...(process.env.PAYPAL_WEBHOOK_ID ? { webhookId: process.env.PAYPAL_WEBHOOK_ID } : {}),
          events,
        }));

  const promotions = createPromotionsService({
    repository: pgPool ? createPostgresPromotionRepository(pgPool) : createInMemoryPromotionRepository(),
    events,
    // Shared by every instance, so a paid webhook landing anywhere counts the redemption once.
    applications: pgPool ? createPostgresAppliedPromotionStore(pgPool) : createInMemoryAppliedPromotionStore(),
    // Lines (sales catalogs) and categories a SKU's product is in, for promotions with targetCollectionIds.
    // marketingCatalog is created further down; this only runs at checkout, after both exist.
    collections: {
      async collectionIdsForSku(skuId) {
        const sku = await catalog.getSku(skuId);
        if (!sku) return [];
        const [catalogIds, categories] = await Promise.all([catalog.listCatalogIdsForProduct(sku.productId), marketingCatalog.listCategoriesForProduct(sku.productId)]);
        return [...catalogIds, ...categories.map((c) => c.id)];
      },
    },
  });

  // bare-basics epic: product reviews/star ratings -- a real moderation
  // queue (submit -> pending -> admin publishes/rejects), never
  // auto-published. See @mercatus-liber/reviews's own doc comment.
  const reviews = createReviewsService({
    repository: pgPool ? createPostgresReviewRepository(pgPool) : createInMemoryReviewRepository(),
    events,
  });

  // storefront-views-and-multi-catalog epic: a curated presentation layer
  // over this store's own already-real catalog. See
  // @mercatus-liber/storefront-views's own doc comment for the 3 real
  // patterns this makes possible (a permanent second storefront over a
  // shared catalog, a time-boxed campaign takeover, and -- needing zero new
  // code here -- the multi-brand pattern this repo's own multi-demo
  // routing already provides).
  const storefrontViews = createStorefrontViewsService({
    repository: pgPool ? createPostgresStorefrontViewRepository(pgPool) : createInMemoryStorefrontViewRepository(),
  });

  // checkout's PricingAdjustment (per design-discussion.md §3) carries only
  // appliedCode, not promotions' own appliedPromotionId -- so this tiny cache
  // bridges the two at the boundary, letting recordApplication (called with
  // just an appliedCode) find the promotionId recordAppliedPromotion needs.
  const promotionIdByAppliedCode = new Map<string, string>();

  // `promotions` structurally satisfies checkout's PricingAdjuster interface
  // (computeAdjustment via evaluate(), recordApplication via
  // recordAppliedPromotion()) -- not a direct pass-through, since the two
  // services' field names/shapes differ slightly at the boundary (evaluate()
  // returns appliedPromotionId; PricingAdjustment carries only appliedCode).
  const checkout = createCheckoutOrdersService({
    repository: pgPool ? createPostgresOrderRepository(pgPool) : createInMemoryOrderRepository(),
    cart,
    payments,
    events,
    // A cart can outlive a sale: each line is checked against its SKU's and product's window again here.
    saleWindows: catalog,
    pricing: {
      async computeAdjustment(input) {
        // commerce-gap-audit-3: this demo's own demoSlug (closed over from
        // this file's per-demo build function) is threaded into evaluate()
        // so coupon-code lookup only considers THIS demo's promotions --
        // before this fix, print-shop's and Northline's checkout each
        // resolved to the same shared Postgres `promotions` table with no
        // filter at all, so either demo's code was redeemable at the
        // other's checkout. checkout-orders' own PricingAdjuster interface
        // is unchanged; demoSlug is added only at this app-composition
        // boundary.
        const evaluation = await promotions.evaluate({ ...input, demoSlug });
        if (evaluation.appliedCode && evaluation.appliedPromotionId) {
          promotionIdByAppliedCode.set(evaluation.appliedCode, evaluation.appliedPromotionId);
        }
        return {
          items: evaluation.items,
          discountTotal: evaluation.discountTotal,
          total: evaluation.total,
          appliedCode: evaluation.appliedCode,
        };
      },
      // Only ever called by startCheckout when adjustment.appliedCode is
      // non-null, so the code -> promotionId lookup below always resolves.
      async recordApplication(input) {
        const promotionId = promotionIdByAppliedCode.get(input.appliedCode);
        if (!promotionId) return;
        await promotions.recordAppliedPromotion({
          orderId: input.orderId,
          promotionId,
          discountAmount: input.discountAmount,
        });
      },
    },
  });

  // `catalog` structurally satisfies bundles' own narrow SkuPriceLookup
  // interface (getSku(id) -> { id, price, title? }) already -- no adapter
  // object needed, same structural-satisfaction pattern used for
  // account/inventory's OrderLookup below.
  const bundles = createBundlesService({
    repository: pgPool ? createPostgresBundleRepository(pgPool) : createInMemoryBundleRepository(),
    skuLookup: catalog,
  });

  // Core-only dependency (plus the shared event bus) -- same posture as
  // bundles/promotions/recommendations above. voterKey is left entirely to
  // the app layer to decide (see @mercatus-liber/community-goals's own
  // GoalVoteRepository doc comment) -- the storefront routes wiring this to
  // an actual customer/session identity, not this file.
  const goals = createGoalsService({
    repository: pgPool ? createPostgresGoalRepository(pgPool) : createInMemoryGoalRepository(),
    votes: pgPool ? createPostgresGoalVoteRepository(pgPool) : createInMemoryGoalVoteRepository(),
    events,
  });

  // Durable on Postgres when this store has it, otherwise in-memory like the
  // other subsystems here. adapter-convex and adapter-mongodb also implement
  // these repositories, but the stores on them don't use a customizer.
  const customization = createCustomizationService({
    palette: pgPool ? createPostgresPaletteRepository(pgPool) : createInMemoryPaletteRepository(),
    finishTiers: pgPool ? createPostgresFinishTierRepository(pgPool) : createInMemoryFinishTierRepository(),
    artStyles: pgPool ? createPostgresArtStyleRepository(pgPool) : createInMemoryArtStyleRepository(),
    productCustomizations: pgPool ? createPostgresProductCustomizationRepository(pgPool) : createInMemoryProductCustomizationRepository(),
  });
  const pricing = createPricingService({
    rules: pgPool ? createPostgresPricingRulesRepository(pgPool) : createInMemoryPricingRulesRepository(),
  });

  // Core-only dependency, mirroring promotions/bundles exactly (see
  // design-discussion.md §3 for upsell-cross-sell) -- never imports catalog,
  // cart, or analytics. The same-category fallback used when a product has
  // no curated rule is app-composed orchestration in the PDP/cart pages
  // themselves, not a dependency this service needs.
  const recommendations = createRecommendationsService({
    repository: pgPool ? createPostgresRecommendationRepository(pgPool) : createInMemoryRecommendationRepository(),
  });

  // Core-only dependency, mirroring promotions/bundles/recommendations
  // exactly (see design-discussion.md §3 for the advertising epic) -- never
  // imports cms/service-areas/catalog. Targeting is resolved at the
  // app-composition layer (cms-sections.tsx's AdSlot), not here.
  const advertising = createAdvertisingService({
    repository: pgPool ? createPostgresCampaignRepository(pgPool) : createInMemoryCampaignRepository(),
  });

  const marketingCatalog = createMarketingCatalogService({
    categories: categoryRepository,
    assignments: productCategoryRepository,
    attributes: catalog,
  });

  // Search index -- default in-memory adapter, kept in sync by reacting to
  // catalog events only (see @mercatus-liber/search's own decoupling test).
  // Registered before seeding so the seeded products get indexed as their
  // creation/publish events fire.
  const search = createInMemoryIndex();
  registerCatalogSearchSync({ events, index: search, products: catalog });

  const theming = createThemingService();
  const pdp = createPdpService({ catalog, theming });

  // Real Sanity adapter when a real Sanity project is configured; the
  // zero-infra in-memory adapter otherwise -- same two-branch "env var
  // truthy picks the real adapter, else a harmless local fallback" shape as
  // the analytics/admin-auth branches above (see
  // cms-disc-01-wire-and-document.yaml). SANITY_DATASET defaults to
  // Sanity's own conventional "production" dataset name when unset.
  const cmsPersistence = process.env.SANITY_PROJECT_ID
    ? createSanityAdapter({
        projectId: process.env.SANITY_PROJECT_ID,
        dataset: process.env.SANITY_DATASET ?? "production",
        token: process.env.SANITY_TOKEN ?? "",
      })
    : createInMemoryCmsAdapter();

  const cms = createCmsService({
    persistence: cmsPersistence,
    components: createComponentRegistry(),
  });

  // `checkout` structurally satisfies account's OrderLookup interface
  // (getOrder + listOrdersByCustomer) already -- no adapter object needed.
  const account = createAccountService({
    profiles: pgPool ? createPostgresCustomerProfileRepository(pgPool) : createInMemoryCustomerProfileRepository(),
    orders: checkout,
    events,
  });

  // `checkout` structurally satisfies inventory's OrderLookup interface too.
  // Registered before seeding so seeded SKUs get their catalog.sku.created
  // init-at-0 handler fired, then seed.ts sets real stock afterward.
  // ims-postgres-alternate epic: a real second InventoryAdapter
  // implementation, reusing the same pgPool DATABASE_URL already set up
  // catalog persistence -- same "env var truthy picks the real adapter,
  // else a harmless local default" shape as every other adapter branch in
  // this function. Unconfigured (the in-memory default) is not a degraded
  // state; a merchant who hasn't turned on real Postgres yet gets the exact
  // same behavior this app has always had.
  const inventory = pgPool ? await createPostgresInventoryAdapter(pgPool) : createInMemoryInventoryAdapter();
  registerInventorySync({ events, inventory, orders: checkout });

  // internal-bi (subsystem 20) -- structural shims bridge checkout/catalog/
  // promotions' real service shapes onto internal-bi's own narrow
  // OrderMetricsSource/SkuMetricsSource/PromotionMetricsSource interfaces (see
  // packages/internal-bi/src/types.ts). registerBiEventLogSync is wired here,
  // same pattern as registerInventorySync above -- it only sees events fired
  // from this point forward, no backfill of pre-existing history (see
  // .pHive/epics/internal-bi-metrics/docs/design-discussion.md §3).
  const biEventLog = pgPool
    ? await createPostgresBiEventLogRepository(pgPool)
    : createInMemoryBiEventLogRepository();
  const bi = createDefaultBiAdapter({
    orders: {
      listOrders: () => checkout.listOrders(),
    },
    skus: {
      getSku: (id) => catalog.getSku(id),
      getProduct: (id) => catalog.getProduct(id),
    },
    promotions: {
      listPromotions: () => promotions.listPromotions(),
    },
    eventLog: biEventLog,
    // This demo's lines (sales catalogs), for sales by line.
    collections: {
      async listCollections() {
        const master = await catalog.getCatalogBySlug(DEMO_CATALOG_SLUG[demoSlug]);
        if (!master) return [];
        return (await catalog.listCatalogs({ kind: "sales", masterCatalogId: master.id })).map((line) => ({ id: line.id, name: line.name, kind: "line", activeFrom: line.activeFrom ?? null, activeTo: line.activeTo ?? null }));
      },
      productIdsInCollection: (id) => catalog.listProductIdsInCatalog(id),
    },
  });
  registerBiEventLogSync({ events, eventLog: biEventLog });

  // @mercatus-liber/accounting-sync (epic accounting-erp-sync-adapter) --
  // pushes a paid order into a real accounting/ERP system of record. Traces
  // to .pHive/planning/epic-backlog.md row 77's ica-02 gap finding: no
  // adapter anywhere in this codebase did this before. `QUICKBOOKS_REALM_ID`
  // set and truthy, plus EITHER `QUICKBOOKS_ACCESS_TOKEN` (a short-lived
  // token supplied directly) OR all three of `QUICKBOOKS_CLIENT_ID` /
  // `QUICKBOOKS_CLIENT_SECRET` / `QUICKBOOKS_REFRESH_TOKEN` (full OAuth2
  // refresh credentials), builds the real adapter and registers the
  // fire-and-forget `checkout.order.paid` -> sync dispatch (see
  // @mercatus-liber/accounting-sync's own registerAccountingSync doc
  // comment for why this is deliberately NOT awaited inline). Unconfigured
  // (the default -- no such env var set anywhere in this repo's own deploy
  // configs), `accountingSync` is `null` and nothing is registered: zero
  // behavior change for every demo/deployment that hasn't adopted this.
  //
  // createQuickBooksAccountingSyncAdapter's config requires two resolver
  // callbacks bridging real gaps between this reference app's own data
  // model and QuickBooks Online's real Customer/Item catalogs (see
  // packages/adapter-quickbooks/src/index.ts's own doc comments and this
  // epic's design-discussion.md for the full research record) -- same
  // "resolveX bridge, honest error when no real mapping exists" shape as
  // the Printful/Printify resolveCatalogTarget branches above:
  //   - resolveCustomer: this reference app's own customerId/shippingInfo
  //     has no built-in relationship to a real QuickBooks Customer.Id --
  //     a real deployment would look this up (or create-on-first-order)
  //     against QuickBooks' own Customer endpoint.
  //   - resolveItem: this reference app's catalog has no notion of
  //     QuickBooks' own Item catalog at all.
  //
  // No real QuickBooks Online account/credentials exist in this environment
  // -- see this epic's design-discussion.md and @mercatus-liber/
  // adapter-quickbooks's own README for the honest disclosure. This branch
  // is therefore unexercised against a live QuickBooks account here; it's
  // covered instead by @mercatus-liber/adapter-quickbooks's own unit test
  // suite plus this file's env-var branch itself being independently
  // verifiable with fake/test credentials for wiring purposes only.
  const quickBooksConfigured =
    Boolean(process.env.QUICKBOOKS_REALM_ID) &&
    Boolean(
      process.env.QUICKBOOKS_ACCESS_TOKEN ||
        (process.env.QUICKBOOKS_CLIENT_ID && process.env.QUICKBOOKS_CLIENT_SECRET && process.env.QUICKBOOKS_REFRESH_TOKEN),
    );
  const accountingSync: AccountingSyncService | null = quickBooksConfigured
    ? createAccountingSyncService({
        orders: checkout,
        adapter: createQuickBooksAccountingSyncAdapter({
          realmId: process.env.QUICKBOOKS_REALM_ID!,
          ...(process.env.QUICKBOOKS_ENVIRONMENT === "sandbox" ? { environment: "sandbox" as const } : {}),
          ...(process.env.QUICKBOOKS_ACCESS_TOKEN
            ? { accessToken: process.env.QUICKBOOKS_ACCESS_TOKEN }
            : {
                oauth: {
                  clientId: process.env.QUICKBOOKS_CLIENT_ID!,
                  clientSecret: process.env.QUICKBOOKS_CLIENT_SECRET!,
                  refreshToken: process.env.QUICKBOOKS_REFRESH_TOKEN!,
                },
              }),
          async resolveCustomer() {
            throw new Error(
              "resolveCustomer: no QuickBooks Customer.Id mapping exists for this order's customer -- " +
                "this reference app's customer data has no notion of QuickBooks' own Customer catalog; a real " +
                "deployment needs an explicit customer -> QuickBooks Customer.Id mapping (or a create-on-first-order " +
                "lookup against QuickBooks' own Customer endpoint) before syncing any order.",
            );
          },
          async resolveItem(skuId: string) {
            throw new Error(
              `resolveItem: no QuickBooks Item.Id mapping exists for SKU "${skuId}" -- this reference app's catalog ` +
                "has no notion of QuickBooks' own Item catalog; a real deployment needs an explicit SKU -> QuickBooks " +
                "Item.Id mapping before syncing any order containing this SKU.",
            );
          },
        }),
        repository: createInMemoryAccountingSyncRepository(),
        provider: QUICKBOOKS_PROVIDER,
      })
    : null;
  if (accountingSync) registerAccountingSync({ events, sync: accountingSync });

  // @mercatus-liber/fulfillment (subsystem 41/42, fulfillment-02 +
  // adapter-printful-02) -- the manual adapter is always registered as the
  // permanent self-fulfillment fallback (see createManualFulfillmentAdapter's
  // own doc comment). `PRINTFUL_API_TOKEN` set and truthy additionally
  // registers the real Printful adapter under its own provider key
  // ("printful") -- same two-state "env var truthy picks the real thing,
  // else nothing extra is registered" shape as every other optional adapter
  // in this file, except this one *adds* a provider rather than swapping one
  // (a SKU only actually routes to "printful" once
  // fulfillmentRouting.setProviderForSku is called for it -- every SKU still
  // defaults to "manual" either way, see FulfillmentRoutingRepository).
  //
  // createPrintfulFulfillmentAdapter's config requires two resolver
  // callbacks that bridge real gaps between this reference app's own data
  // model and Printful's real v2 order API (see packages/adapter-printful/
  // src/mapping.ts's doc comments and design-discussion.md for the full
  // research record):
  //   - resolveRecipient: checkout-orders' own ShippingInfo
  //     (packages/checkout-orders/src/types.ts) is only
  //     `{ name, email, address }` -- one free-text address line, because
  //     the only real payment adapter wired today (Stripe Checkout) collects
  //     and verifies its own address at Stripe's hosted page and never
  //     returns a structured one back to this app. Printful's real v2
  //     `recipient` schema wants structured address1/city/state_code/
  //     zip/country_code fields this app genuinely does not have, so this
  //     is a best-effort bridge (the whole free-text line into address1),
  //     not a fabricated structured address -- a real deployment would need
  //     to collect a structured address at checkout to do better.
  //   - resolveCatalogTarget: this reference app's catalog (@mercatus-liber/
  //     core's `Sku`, see packages/core/src/schema.ts) has no notion of a
  //     Printful `catalog_variant_id` at all -- SKUs here are this app's own
  //     internal marketplace identifiers, not Printful's catalog surface.
  //     No SKU -> Printful-catalog-variant mapping data source exists in
  //     this reference app, so this throws a clear, honest error instead of
  //     inventing one; a real deployment would add that mapping (e.g. a
  //     small config table or a SKU metadata field) before routing any SKU
  //     to "printful" via fulfillmentRouting.setProviderForSku.
  //
  // No real Printful account/API token exists in this environment -- see
  // this story's final report and docs/subsystems/22-fulfillment.md's
  // Printful section for the honest disclosure. This branch is therefore
  // unexercised against a live Printful API here; it's covered instead by
  // @mercatus-liber/adapter-printful's own unit test suite (prior story) plus
  // this file's env-var branch itself being independently verifiable with a
  // fake/test token for wiring purposes only.
  // Which provider order was placed for which store order. Slant 3D and
  // Printify can only read an order by their own id, and a provider's webhook
  // names its own order id, so both directions go through this.
  const providerOrderLinks = pgPool ? createPostgresProviderOrderLinkRepository(pgPool) : createInMemoryProviderOrderLinkRepository();
  const providerOrderStatus = createProviderOrderStatusRecorder({ links: providerOrderLinks, events });
  const linked = <A extends FulfillmentAdapter>(adapter: A, provider: string): A =>
    withProviderOrderLinks(adapter, provider, providerOrderLinks, (err, orderId) => console.error(`[fulfillment] could not store the ${provider} order link for order ${orderId}`, err));

  // Which provider product each SKU is made from: Printful, Printify, Slant 3D and 3DAPI.
  const providerCatalogMappings = pgPool ? createPostgresProviderCatalogMappingRepository(pgPool) : createInMemoryProviderCatalogMappingRepository();
  const fulfillmentRouting = pgPool
    ? createPostgresFulfillmentRoutingRepository(pgPool)
    : createInMemoryFulfillmentRoutingRepository();
  // Slant 3D and 3DAPI: built here, not inline, so their webhook receivers
  // (lib/fulfillment-webhooks.ts) use the same adapter instance. A verified
  // webhook event goes onto the event bus as `fulfillment.provider_event`, and
  // when it says something about an order's status, the recorder publishes
  // `fulfillment.order.status_changed` with the store's own order id.
  const publishProviderEvent =
    <E>(provider: string, statusUpdateFrom: (event: E) => ProviderOrderStatusUpdate | null) =>
    async (event: E) => {
      await events.publish<FulfillmentProviderEvent>(FULFILLMENT_PROVIDER_EVENT, { provider, event });
      const update = statusUpdateFrom(event);
      if (update) await providerOrderStatus.record(provider, update);
    };
  const slant3dAdapter =
    process.env.SLANT3D_API_KEY && process.env.SLANT3D_PLATFORM_ID
      ? createSlant3dFulfillmentAdapter({
          apiKey: process.env.SLANT3D_API_KEY,
          platformId: process.env.SLANT3D_PLATFORM_ID,
          resolveCatalogTarget: slant3dCatalogTargetsFrom(providerCatalogMappings),
          // Slant keeps a held order as an uncharged draft.
          holdOrders: process.env.SLANT3D_HOLD_ORDERS === "true",
          ...(process.env.SLANT3D_WEBHOOK_SECRET ? { webhookSecret: process.env.SLANT3D_WEBHOOK_SECRET } : {}),
          resolveExternalOrderId: externalOrderIdsFrom(providerOrderLinks, SLANT3D_PROVIDER),
          onWebhookEvent: publishProviderEvent(SLANT3D_PROVIDER, slant3dOrderStatusUpdateFrom),
        })
      : null;
  const dapiAdapter = process.env.DAPI_API_KEY
    ? createDapiFulfillmentAdapter({
        apiKey: process.env.DAPI_API_KEY,
        resolveCatalogTarget: dapiCatalogTargetsFrom(providerCatalogMappings),
        resolveSkuId: dapiSkuIdsFrom(providerCatalogMappings),
        // 3DAPI has no draft: a held order is not sent at all.
        holdOrders: process.env.DAPI_HOLD_ORDERS === "true",
        useSampleCredit: process.env.DAPI_USE_SAMPLE_CREDIT === "true",
        ...(process.env.DAPI_WEBHOOK_SECRET ? { webhookSecret: process.env.DAPI_WEBHOOK_SECRET } : {}),
        onWebhookEvent: publishProviderEvent(DAPI_PROVIDER, dapiOrderStatusUpdateFrom),
      })
    : null;
  // X3D Studios (packages/adapter-x3d): the multicolour option. It has no
  // draft and no idempotency key, so placed orders are remembered in
  // providerOrderLinks as soon as X3D accepts them. Not run against a live account.
  const x3dAdapter = process.env.X3D_API_KEY
    ? createX3dFulfillmentAdapter({
        apiKey: process.env.X3D_API_KEY,
        resolveCatalogTarget: x3dCatalogTargetsFrom(providerCatalogMappings),
        orderStore: x3dOrderStoreFrom(providerOrderLinks),
        holdOrders: process.env.X3D_HOLD_ORDERS === "true",
        ...(process.env.X3D_SHIPPING_SPEED === "express" ? { shippingSpeed: "express" as const } : {}),
        emailCustomer: process.env.X3D_EMAIL_CUSTOMER === "true",
        ...(process.env.X3D_NOTIFY_EMAILS ? { notifyEmails: process.env.X3D_NOTIFY_EMAILS.split(",").map((email) => email.trim()).filter(Boolean) } : {}),
      })
    : null;
  const pollX3dOrders = x3dAdapter
    ? createX3dStatusPoller({ getOrder: x3dAdapter.getX3dOrder, links: providerOrderLinks, record: (update) => providerOrderStatus.record(X3D_PROVIDER, update) }).poll
    : null;
  // SimplyPrint (packages/adapter-simplyprint): the store's own printers. A
  // paid line becomes an item in the SimplyPrint print queue; the store packs
  // and ships the part itself, so this adapter never reports "shipped". Queue
  // items are remembered in providerOrderLinks as soon as SimplyPrint accepts
  // them. Not run against a live account.
  const pollSimplyPrint: { run: (() => Promise<SimplyPrintPollResult>) | null } = { run: null };
  const simplyPrintAdapter =
    process.env.SIMPLYPRINT_API_KEY && process.env.SIMPLYPRINT_COMPANY_ID
      ? createSimplyPrintFulfillmentAdapter({
          apiKey: process.env.SIMPLYPRINT_API_KEY,
          companyId: process.env.SIMPLYPRINT_COMPANY_ID,
          resolveCatalogTarget: simplyPrintCatalogTargetsFrom(providerCatalogMappings),
          orderStore: simplyPrintOrderStoreFrom(providerOrderLinks),
          printLog: simplyPrintPrintLogFrom(providerOrderLinks),
          holdOrders: process.env.SIMPLYPRINT_HOLD_ORDERS === "true",
          ...(process.env.SIMPLYPRINT_WEBHOOK_SECRET ? { webhookSecret: process.env.SIMPLYPRINT_WEBHOOK_SECRET } : {}),
          // A deleted or denied queue item frees its line. A job event names no queue item, so it only triggers a read of the queue.
          onWebhookEvent: async (action, event) => {
            await events.publish<FulfillmentProviderEvent>(FULFILLMENT_PROVIDER_EVENT, { provider: SIMPLYPRINT_PROVIDER, event });
            const update = simplyPrintStatusUpdateFromWebhookAction(action);
            if (update) await providerOrderStatus.record(SIMPLYPRINT_PROVIDER, update);
            if (action.kind === "resync") await pollSimplyPrint.run?.();
          },
        })
      : null;
  pollSimplyPrint.run = simplyPrintAdapter
    ? simplyPrintAdapter.createStatusPoller({
        links: providerOrderLinks,
        record: (update) => providerOrderStatus.record(SIMPLYPRINT_PROVIDER, update),
        onPrintFinished: (notice) => events.publish<SimplyPrintPrintNotice>(SIMPLYPRINT_PRINT_FINISHED, notice),
      }).poll
    : null;
  // Printful: built here for the same reason. Its webhooks are verified with
  // the hex secret key Printful returned when the webhook was set up
  // (PRINTFUL_WEBHOOK_SECRET_KEY); without it the adapter refuses every
  // delivery and no receiver is listed.
  const printfulAdapter = process.env.PRINTFUL_API_TOKEN
    ? createPrintfulFulfillmentAdapter({
        apiToken: process.env.PRINTFUL_API_TOKEN,
        ...(process.env.PRINTFUL_STORE_ID ? { storeId: process.env.PRINTFUL_STORE_ID } : {}),
        async resolveRecipient(orderId) {
          const order = await checkout.getOrder(orderId);
          if (!order) {
            throw new Error(`resolveRecipient: no such order "${orderId}"`);
          }
          return {
            name: order.shippingInfo.name,
            email: order.shippingInfo.email,
            address1: order.shippingInfo.address,
          };
        },
        resolveCatalogTarget: printfulCatalogTargetsFrom(providerCatalogMappings),
        holdOrders: process.env.PRINTFUL_HOLD_ORDERS === "true",
        ...(process.env.PRINTFUL_WEBHOOK_SECRET_KEY ? { webhookSecretKeyHex: process.env.PRINTFUL_WEBHOOK_SECRET_KEY } : {}),
        onWebhookEvent: publishProviderEvent(PRINTFUL_PROVIDER, printfulOrderStatusUpdateFrom),
      })
    : null;
  const fulfillmentWebhooks: FulfillmentWebhookReceivers = {
    ...(printfulAdapter?.handleWebhookEvent && process.env.PRINTFUL_WEBHOOK_SECRET_KEY
      ? { [PRINTFUL_PROVIDER]: { signatureFrom: printfulSignatureFrom, handle: printfulAdapter.handleWebhookEvent.bind(printfulAdapter) } }
      : {}),
    ...(slant3dAdapter && process.env.SLANT3D_WEBHOOK_SECRET
      ? { [SLANT3D_PROVIDER]: { signatureFrom: slant3dSignatureFrom, handle: (body, sig) => slant3dAdapter.handleWebhookEvent(body, sig) } }
      : {}),
    ...(dapiAdapter?.handleWebhookEvent && process.env.DAPI_WEBHOOK_SECRET
      ? { [DAPI_PROVIDER]: { signatureFrom: dapiSignatureFrom, handle: dapiAdapter.handleWebhookEvent.bind(dapiAdapter) } }
      : {}),
    ...(simplyPrintAdapter && process.env.SIMPLYPRINT_WEBHOOK_SECRET
      ? { [SIMPLYPRINT_PROVIDER]: { signatureFrom: simplyPrintSecretFrom, handle: (body, secret) => simplyPrintAdapter.handleWebhookEvent(body, secret) } }
      : {}),
  };
  // Built here, not inline, because the label flow needs to put a line back when its label is voided.
  const manualFulfillment = createManualFulfillmentAdapter(pgPool ? { store: createPostgresManualFulfillmentRecordStore(pgPool) } : {});
  const fulfillment = createFulfillmentService({
    orders: checkout,
    routing: fulfillmentRouting,
    adapters: {
      // On Postgres the manual lines' status and tracking are stored, so a label bought on one
      // serverless instance is still there on the next. Other backends keep them in memory.
      [MANUAL_FULFILLMENT_PROVIDER]: manualFulfillment,
      ...(printfulAdapter ? { [PRINTFUL_PROVIDER]: linked(printfulAdapter, PRINTFUL_PROVIDER) } : {}),
      // `PRINTIFY_API_TOKEN` and `PRINTIFY_SHOP_ID` both required and truthy
      // (unlike Printful's single-token gate) -- real Printify accounts can
      // have multiple shops with no auto-discovery endpoint (adapter-printify's
      // own PrintifyFulfillmentAdapterConfig doc comment, design-discussion.md
      // §1b), so a shop id genuinely has to be supplied, not guessed. Additive,
      // same two-state "env var truthy adds a provider, rather than swapping
      // one" shape as the Printful branch immediately above -- both can be
      // registered side by side, and a SKU only actually routes to
      // `"printify"` once fulfillmentRouting.setProviderForSku is called for
      // it (every SKU still defaults to "manual" either way).
      //
      // createPrintifyFulfillmentAdapter's config requires three resolver
      // callbacks bridging real gaps between this reference app's own data
      // model and Printify's real v1 order API (see packages/adapter-printify/
      // src/index.ts and src/mapping.ts's doc comments, and this epic's
      // design-discussion.md for the full research record):
      //   - resolveRecipient: same real gap as Printful's resolveRecipient
      //     above -- checkout-orders' ShippingInfo carries only one free-text
      //     address line, but Printify's real address_to schema wants
      //     structured first_name/last_name/address1/city/zip/country fields.
      //     This is a best-effort bridge (the whole free-text name into
      //     first_name, leaving last_name unset, and the whole free-text
      //     address line into address1), not a fabricated structured name/
      //     address -- a real deployment would need to collect structured
      //     shipping info at checkout to do better.
      //   - resolveCatalogTarget: same real gap as Printful's
      //     resolveCatalogTarget above -- this reference app's catalog has no
      //     notion of a Printify product_id/variant_id at all, so this throws
      //     a clear, honest error instead of inventing one; a real deployment
      //     would add that mapping (e.g. a small config table or a SKU
      //     metadata field) before routing any SKU to "printify".
      //   - resolveExternalOrderId: Printify reads an order only by its own
      //     id (Printful needs no equivalent), so it is looked up in
      //     providerOrderLinks, which `linked` fills in at submit.
      //
      // No real Printify account/API token exists in this environment -- see
      // this story's final report and docs/subsystems/22-fulfillment.md's
      // Printify section for the honest disclosure. This branch is therefore
      // unexercised against a live Printify API here; it's covered instead by
      // @mercatus-liber/adapter-printify's own unit test suite (prior story)
      // plus this file's env-var branch itself being independently verifiable
      // with fake/test credentials for wiring purposes only.
      ...(process.env.PRINTIFY_API_TOKEN && process.env.PRINTIFY_SHOP_ID
        ? {
            [PRINTIFY_PROVIDER]: linked(
              createPrintifyFulfillmentAdapter({
                apiToken: process.env.PRINTIFY_API_TOKEN,
                shopId: process.env.PRINTIFY_SHOP_ID,
                async resolveRecipient(orderId) {
                  const order = await checkout.getOrder(orderId);
                  if (!order) {
                    throw new Error(`resolveRecipient: no such order "${orderId}"`);
                  }
                  return {
                    first_name: order.shippingInfo.name,
                    email: order.shippingInfo.email,
                    address1: order.shippingInfo.address,
                  };
                },
                resolveCatalogTarget: printifyCatalogTargetsFrom(providerCatalogMappings),
                holdOrders: process.env.PRINTIFY_HOLD_ORDERS === "true",
                resolveExternalOrderId: externalOrderIdsFrom(providerOrderLinks, PRINTIFY_PROVIDER),
              }),
              PRINTIFY_PROVIDER,
            ),
          }
        : {}),
      // 3D print on demand (docs/integrations/3d-print-on-demand.md). Each is
      // added only when its credentials are set, and a SKU only goes to one
      // once it is routed there and mapped to a file (Slant 3D) or a quote
      // (3DAPI) in providerCatalogMappings. Neither has been run against a
      // live account from this app.
      ...(slant3dAdapter ? { [SLANT3D_PROVIDER]: linked(slant3dAdapter, SLANT3D_PROVIDER) } : {}),
      ...(dapiAdapter ? { [DAPI_PROVIDER]: linked(dapiAdapter, DAPI_PROVIDER) } : {}),
      // Not wrapped in `linked`: the adapter stores each X3D order itself, the moment it is placed.
      ...(x3dAdapter ? { [X3D_PROVIDER]: x3dAdapter } : {}),
      // Not wrapped either, for the same reason: each queue item is stored the moment SimplyPrint accepts it.
      ...(simplyPrintAdapter ? { [SIMPLYPRINT_PROVIDER]: simplyPrintAdapter } : {}),
    },
  });

  // @mercatus-liber/shipping (subsystem shipping-rate-and-labels, stories
  // shipping-01 + shipping-02) -- the manual/PirateShip default is always
  // registered under `"manual"` (see createManualShippingAdapter's own doc
  // comment: PirateShip has no public API, confirmed by research, so this is
  // a genuine documented-manual-workflow, never fabricated rate/label data).
  // `SHIPPO_API_TOKEN` set and truthy additionally registers the real Shippo
  // adapter under `"shippo"` -- same two-state "env var truthy adds a
  // provider, rather than swapping one" shape as the Printful/Printify
  // branches above (this epic's own design discussion explicitly names that
  // pattern as the one to mirror). No live Shippo account/token exists in
  // this environment -- see this story's final report and
  // @mercatus-liber/adapter-shippo's own unit test suite (prior to this
  // wiring) for the real correctness proof against Shippo's actual, current
  // API shape; this branch is unexercised against a live Shippo API here.
  const shipping: Record<string, ShippingAdapter> = {
    manual: createManualShippingAdapter(),
    ...(process.env.SHIPPO_API_TOKEN
      ? { shippo: createShippoShippingAdapter({ apiToken: process.env.SHIPPO_API_TOKEN }) }
      : {}),
    // ShipStation API v2 (packages/adapter-shipstation); not run against a live account.
    ...(process.env.SHIPSTATION_API_KEY
      ? { shipstation: createShipStationShippingAdapter({ apiKey: process.env.SHIPSTATION_API_KEY }) }
      : {}),
  };

  // Delivery tracking: UPS first for UPS parcels (it has proof of delivery and tracks Mail Innovations), Shippo for the rest.
  const trackingSources: DeliveryTrackingSource[] = [
    ...(process.env.UPS_CLIENT_ID && process.env.UPS_CLIENT_SECRET ? [createUpsTrackingSource({ clientId: process.env.UPS_CLIENT_ID, clientSecret: process.env.UPS_CLIENT_SECRET })] : []),
    ...(process.env.SHIPPO_API_TOKEN ? [createShippoTrackingSource({ apiToken: process.env.SHIPPO_API_TOKEN })] : []),
  ];
  const deliveryTracking = createDeliveryTrackingService({
    store: pgPool ? createPostgresDeliveryTrackingStore(pgPool) : createInMemoryDeliveryTrackingStore(),
    events,
    sources: trackingSources,
    onSourceError: (error, { source, trackingNumber, action }) => console.error(`[tracking] ${source} ${action} failed for ${trackingNumber}`, error),
  });
  registerShipmentsFromFulfillment({ events, tracking: deliveryTracking });

  // Buying labels from the order admin (lib/shipping-labels.ts): on when a provider that
  // sells labels is registered and the store's ship-from address is set.
  const labelProvider = shipping.shippo ? "shippo" : shipping.shipstation ? "shipstation" : null;
  const shipFrom = shipFromAddressFromEnv(process.env);
  const orderLabels: Services["orderLabels"] =
    labelProvider && "address" in shipFrom
      ? {
          available: true,
          provider: labelProvider,
          service: createOrderLabelService({
            adapter: shipping[labelProvider]!,
            fromAddress: shipFrom.address,
            orders: checkout,
            recorder: {
              markLineShipped: (orderId, skuId, tracking) => fulfillment.markLineShipped(orderId, skuId, tracking),
              labelRecorded: ({ orderId, skuIds, label }) =>
                recordSelfShipment({ links: providerOrderLinks, recorder: providerOrderStatus, orderId, skuIds, trackingNumber: label.trackingNumber, trackingUrl: label.trackingUrl, carrier: label.carrier, labelId: label.labelId ?? null }),
              labelVoided: async (labelId) => {
                // The parcel never left: put its lines back so they can be labelled again, then say so.
                const link = await providerOrderLinks.findByExternalOrderId(MANUAL_FULFILLMENT_PROVIDER, labelId);
                for (const skuId of link?.skuIds ?? []) await manualFulfillment.markNotShipped(link!.orderId, skuId);
                await recordSelfShipmentVoided({ recorder: providerOrderStatus, labelId });
              },
            },
          }),
          labelsForOrder: async (orderId) => voidableLabelIds(await providerOrderLinks.listForOrder(orderId, MANUAL_FULFILLMENT_PROVIDER)),
        }
      : { available: false, reason: !labelProvider ? "No shipping provider that sells labels is configured (SHIPPO_API_TOKEN or SHIPSTATION_API_KEY)." : `The store's ship-from address is incomplete. Missing: ${"missing" in shipFrom ? shipFrom.missing.join(", ") : ""}.` };

  // @mercatus-liber/media (image-cdn epic) -- createPassthroughImageAdapter()
  // (serves whatever URL a product's images carry, unchanged) is always the
  // default; CLOUDINARY_CLOUD_NAME set and truthy additionally swaps in the
  // real Cloudinary-fetch-mode adapter, same "env var truthy picks the real
  // adapter, else a harmless functional default" shape as every other
  // subsystem in this function. Fetch mode needs only a cloud name (no API
  // key/secret), so this works against any free Cloudinary account.
  const media: ImageAdapter = process.env.CLOUDINARY_CLOUD_NAME
    ? createCloudinaryFetchAdapter({ cloudName: process.env.CLOUDINARY_CLOUD_NAME })
    : createPassthroughImageAdapter();

  const plugins = createPluginRegistry();
  const orderNotificationPlugin = createOrderNotificationPlugin();
  plugins.register(orderNotificationPlugin);
  await plugins.initAll({ events });

  const serviceAreas = createServiceAreaService({
    areas: pgPool ? createPostgresServiceAreaRepository(pgPool) : createInMemoryServiceAreaRepository(),
    assignments: pgPool
      ? createPostgresServiceAreaProductRepository(pgPool)
      : createInMemoryServiceAreaProductRepository(),
  });

  // demoSlug picks the seed via the lib/demos.ts registry -- replaces the
  // old DEMO_BRAND env var (see design-discussion.md §3). isDemoSlug's
  // guard in getServicesForDemo below guarantees demoSlug is a known key
  // here, so this lookup can't silently miss.
  await DEMO_REGISTRY[demoSlug].seed({
    catalog,
    marketingCatalog,
    cms,
    inventory,
    serviceAreas,
    bundles,
    recommendations,
    advertising,
    promotions,
    reviews,
    storefrontViews,
  });
  if (demoSlug === "print-shop") await seedCustomizationExample({ catalog, customization, pricing });

  // Outbound webhooks for this demo's events, used by the store API's subscribers.
  const webhookSubscriptions = scopeWebhookSubscriptions(
    pgPool ? createPostgresWebhookSubscriptionStore(pgPool) : createInMemoryWebhookSubscriptionStore(),
    demoSlug,
  );
  createWebhookDeliveryService({
    events,
    subscriptions: webhookSubscriptions,
    deliveryLog: pgPool ? createPostgresWebhookDeliveryLogStore(pgPool) : createInMemoryWebhookDeliveryLogStore(),
  });
  const storeApiKeys = scopeStoreApiKeys(pgPool ? createPostgresStoreApiKeyRepository(pgPool) : createInMemoryStoreApiKeyRepository(), demoSlug);
  const storeApi = buildStoreApi({ demoSlug, displayName: DEMO_REGISTRY[demoSlug].displayName, catalogSlug: DEMO_CATALOG_SLUG[demoSlug], catalog, marketingCatalog, promotions, webhookSubscriptions, keys: storeApiKeys });

  return {
    events,
    analytics,
    insightsSources,
    catalog,
    cart,
    checkout,
    marketingCatalog,
    search,
    theming,
    pdp,
    cms,
    account,
    inventory,
    serviceAreas,
    plugins,
    orderNotificationPlugin,
    promotions,
    reviews,
    storefrontViews,
    bundles,
    goals,
    customization,
    pricing,
    storeApiKeys,
    storeApi,
    recommendations,
    advertising,
    bi,
    adminAuth,
    fulfillment,
    fulfillmentWebhooks,
    pollX3dOrders,
    pollSimplyPrintQueue: pollSimplyPrint.run,
    orderLabels,
    recordSelfShipment: (shipment) => recordSelfShipment({ links: providerOrderLinks, recorder: providerOrderStatus, ...shipment }),
    fulfillmentRouting,
    providerCatalogMappings,
    mediaStore: pgPool ? createPostgresMediaStore(pgPool, { baseUrl: "/media" }) : createInMemoryMediaStore({ baseUrl: "/media" }),
    printfulCatalog: process.env.PRINTFUL_API_TOKEN
      ? createPrintfulCatalogClient({ apiToken: process.env.PRINTFUL_API_TOKEN, ...(process.env.PRINTFUL_STORE_ID ? { storeId: process.env.PRINTFUL_STORE_ID } : {}) })
      : null,
    shipping,
    deliveryTracking,
    media,
    confirmSandboxPayment: sandboxPayments ? sandboxPayments.confirmSandboxPayment.bind(sandboxPayments) : null,
    durableCarts: cartRepository !== null || !process.env.VERCEL,
    agentLimits: pgPool ? { rateLimit: createPostgresRateLimitStore(pgPool), idempotency: createPostgresIdempotencyStore(pgPool) } : null,
    accountingSync,
  };
}

/**
 * Lazily builds one, genuinely isolated service graph per demo (separate
 * carts, orders, promotions, everything -- see design-discussion.md §2 on
 * why the whole graph, not just seed data, must be duplicated per demo) and
 * reuses it across requests for that same demo. Throws a clear error for an
 * unknown demo slug rather than silently building an empty/wrong service
 * graph -- callers should validate with `isDemoSlug` first when the slug
 * comes from an untrusted source (e.g. a URL route param).
 */
export function getServicesForDemo(demoSlug: DemoSlug): Promise<Services> {
  if (!isDemoSlug(demoSlug)) {
    throw new Error(`getServicesForDemo: unknown demo slug ${JSON.stringify(demoSlug)}`);
  }
  let promise = servicesByDemo.get(demoSlug);
  if (!promise) {
    promise = buildServices(demoSlug);
    servicesByDemo.set(demoSlug, promise);
  }
  return promise;
}

/**
 * data-reset-and-safety epic: called by resetDemoDataAction (lib/actions.ts,
 * via lib/reset-demo-data.ts) immediately after a real, scoped database
 * reset has completed for `demoSlug` -- evicts that one demo's memoized
 * service graph (including its already-open pgPool/mongoClient/sqliteDb
 * handles and its already-completed seed) from `servicesByDemo`, so the
 * very next `getServicesForDemo(demoSlug)` call cold-starts `buildServices`
 * again from scratch and re-runs that demo's own idempotent seed function
 * against the now-empty tables, exactly like a fresh serverless cold start
 * would. Deliberately narrow: evicts only this one demo's entry, never
 * touching the other two demos' already-built, already-warm service graphs
 * (each is its own independent Map entry -- see getServicesForDemo's own
 * doc comment on why the whole graph, not just seed data, is duplicated per
 * demo). A no-op if this demo was never built yet (nothing to evict).
 */
export function evictServicesForDemo(demoSlug: DemoSlug): void {
  servicesByDemo.delete(demoSlug);
}

/**
 * Test-only. `servicesByDemo` moved onto `globalThis` (see that const's own
 * doc comment, community-goals-storefront-wiring) specifically so it
 * survives a fresh module re-evaluation across a bundle boundary -- which
 * means it now ALSO survives `vi.resetModules()` in this app's own test
 * suite, breaking every test file that relied on "resetModules() + a fresh
 * dynamic import of lib/services.js gives a clean, empty services cache"
 * (cms-persistence-wiring.test.ts, persistence-wiring.test.ts,
 * persistence-postgres-live.test.ts, services-demo-registry.test.ts,
 * traffic-sources-wiring.test.ts -- confirmed by running the full suite
 * after the globalThis fix: 14 failures, all in exactly these files, all
 * state bleeding in from an earlier test's cached instance). Call this in
 * `beforeEach` alongside `vi.resetModules()` to restore that isolation --
 * it works through a STATIC top-level import (unaffected by
 * vi.resetModules(), which only changes what a SUBSEQUENT dynamic import()
 * returns) specifically because `servicesByDemo` resolves through
 * `globalThis` the same way regardless of which module instance's closure
 * calls it.
 */
export function __resetServicesCacheForTests(): void {
  servicesByDemo.clear();
}
