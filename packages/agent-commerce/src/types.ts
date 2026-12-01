import type { IdentifyingAttribute, Money, Product, Sku } from "@mercatus-liber/core";

/** What an agent is told about the store. Plain text an owner writes; never secrets. */
export interface StoreProfile {
  name: string;
  /** One or two sentences: what the store sells and for whom. */
  description: string;
  /** The store's public home page, absolute. */
  url: string;
  currency: string;
  /** Countries the store ships to (ISO 3166-1 alpha-2). */
  shipsTo?: string[];
  policies?: {
    shipping?: string;
    returns?: string;
    contact?: string;
  };
  /** Policy pages, absolute. Listed as links in UCP checkout sessions. */
  links?: { privacyPolicy?: string; termsOfService?: string; refundPolicy?: string; shippingPolicy?: string; faq?: string };
  /** Set on demo stores so agents tell people no real money changes hands. */
  sandbox?: boolean;
  /**
   * Short, true things an agent should tell a buyer, e.g. "3D-printed items start
   * printing Dec 1." Shown in get_store_info, llms.txt and the server instructions.
   */
  notes?: string[];
}

/** Where the store sends people. All absolute, all chosen by the store, never by the agent. */
export interface StoreUrls {
  product(slug: string): string;
  cart: string;
  checkoutSuccess: string;
  checkoutCancel: string;
  /** This store's MCP endpoint. */
  mcp: string;
  /**
   * A store page that opens an agent's cart in the buyer's own browser, e.g.
   * /cart/resume?id=<cartId>. Agents hand it to buyers who want to finish on the site, and
   * UCP checkout sessions use it as continue_url. Without it, agents get the plain cart page,
   * which shows the buyer's own cart rather than the agent's. The page should give the buyer
   * their own copy of the cart (a cart id works like a password), and refuse empty or
   * already-paid carts (checkout-orders' listOrdersForCart).
   */
  resumeCart?(cartId: string): string;
  /** The ACP REST base (handleAcpRequest), when the store serves one. */
  acp?: string;
  /** The UCP REST endpoint, when the store serves one (handleUcpRequest). Listed in llms.txt and the profile. */
  ucp?: string;
  /** The store's product feed (JSON Lines), when it serves one. Listed in llms.txt. */
  feed?: string;
}

export interface ShopperCatalog {
  getProductBySlug(slug: string): Promise<Product | null>;
  getProduct(id: string): Promise<Product | null>;
  getSku(id: string): Promise<Sku | null>;
  listSkusByProduct(productId: string): Promise<Sku[]>;
  /** Whether a product belongs to this store. One database can hold several stores. */
  isInStore(product: Product): Promise<boolean>;
  /** Units a shopper can buy now, or null when stock isn't tracked (made to order). */
  availableUnits?(skuId: string): Promise<number | null>;
  /**
   * The price a shopper pays now without a code (an automatic sale), or null for the
   * list price. Without it agents quote list prices, which overstate sale items.
   */
  salePrice?(sku: Sku): Promise<Money | null>;
  /** Every product in the store, for the product feed. Without it, an empty search lists them. */
  listProducts?(): Promise<Product[]>;
  /** The store's categories and product lines. Turns on list_categories and the category filter in search_products. */
  listCategories?(): Promise<AgentCategory[]>;
  /** Product ids in a category or line, by its id or slug; null when there's no such category. Needed for the category filter. */
  listProductIdsInCategory?(idOrSlug: string): Promise<string[] | null>;
}

/** A category or product line a shopper can browse. */
export interface AgentCategory {
  id: string;
  slug?: string;
  name: string;
  description?: string;
  /** "category", "line" or "collection": whatever the store calls its groupings. */
  kind?: string;
  /** Its page on the store, absolute. */
  url?: string;
}

export interface ShopperSearch {
  query(params: { text?: string }): Promise<{ id: string; title: string; description: string }[]>;
}

export interface ShopperCartLine {
  skuId: string;
  quantity: number;
  priceSnapshot?: Money;
  lineId?: string;
  /** The buyer's personalization as text, on customized lines. */
  customizationNote?: string;
  /** Structured choices on a made-to-order line; summarized by `customization.summarize` when given. */
  customization?: unknown;
}

export interface ShopperCart {
  createCart(): Promise<{ id: string }>;
  getCart(id: string): Promise<{ id: string; items: ShopperCartLine[] } | null>;
  addItem(cartId: string, skuId: string, quantity: number): Promise<unknown>;
  updateQuantity(cartId: string, skuId: string, quantity: number, lineId?: string): Promise<unknown>;
  removeItem(cartId: string, skuId: string, lineId?: string): Promise<unknown>;
}

export interface ShopperOrder {
  id: string;
  cartId: string;
  status: string;
  items: { skuId: string; quantity: number; priceAtPurchase?: Money }[];
  shippingInfo: { email?: string | null };
  shippingTotal?: Money | null;
  discountTotal?: Money | null;
  createdAt?: string;
}

export interface ShopperCheckout {
  startCheckout(input: {
    cartId: string;
    idempotencyKey: string;
    shippingInfo: { name: string; email: string; address: string; countryCode?: string };
    successUrl: string;
    cancelUrl: string;
    couponCode?: string | null;
    collectAddress?: { allowedCountries?: string[] };
  }): Promise<{ order: { id: string; status: string }; redirectUrl: string }>;
  getOrder(id: string): Promise<ShopperOrder | null>;
  /**
   * What checkout would charge for the cart, before shipping (the same pricing checkout
   * uses). When given, get_cart reports these amounts instead of the cart's list prices.
   */
  previewCheckout?(input: { cartId: string; couponCode?: string | null }): Promise<{
    items: { skuId: string; quantity: number; unitAmount: Money }[];
    discountTotal: Money;
    total: Money;
    appliedCode?: string | null;
  }>;
  /**
   * Shipping options for the cart to a destination, before checkout. Turns on
   * estimate_shipping. Return [] when the store can't ship there.
   */
  estimateShipping?(input: { cartId: string; countryCode: string; postalCode?: string; region?: string }): Promise<
    { label: string; amount: Money; estimatedDays?: number | null }[]
  >;
  /** Releases stock held by unpaid orders before starting a new one. Optional. */
  expireUnpaidOrders?(input: { olderThanMinutes: number }): Promise<string[]>;
}

export interface AgentCommerceDeps {
  store: StoreProfile;
  urls: StoreUrls;
  catalog: ShopperCatalog;
  search: ShopperSearch;
  cart: ShopperCart;
  checkout: ShopperCheckout;
  /**
   * False when carts don't survive between requests (in-memory carts on serverless):
   * the endpoint then offers browsing only and points buyers at the site. Default true.
   */
  canShop?: boolean;
  /**
   * The store's own tools, added to the shopper tools (e.g. an engraving preview or a
   * made-to-order queue date). Shopper-safe only: they're public like the rest. A name
   * that matches a built-in tool is refused.
   */
  extraTools?: AgentExtraTool[];
  /** Minutes an unpaid order holds stock when the payment adapter never reports expiry. Omit when it does. */
  unpaidOrderMinutes?: number;
  /** Made-to-order choices (engraving, colors, measurements). Turns on get_customization_options and price_customization. */
  customization?: AgentCustomization;
}

/**
 * How agents personalize made-to-order products. The store validates and prices every
 * choice on its own server, the same way its product page does; an agent never sets a price.
 * Throw AgentInputError with a message the agent can act on when a choice is invalid.
 */
export interface AgentCustomization {
  /** What a buyer can choose for this product, or null when it isn't customizable. */
  describe(product: Product): Promise<AgentCustomizationSpec | null>;
  /** The unit price for these choices, with how it was reached. */
  price(input: { product: Product; skuId: string | null; choices: Record<string, unknown> }): Promise<AgentCustomizationPrice>;
  /** Adds one customized line to the cart, priced on the server. */
  addToCart(input: { cartId: string; product: Product; skuId: string | null; choices: Record<string, unknown>; quantity: number }): Promise<void>;
  /** A short description of a customized cart line, e.g. "Name: Sarah, lid: gold". */
  summarize?(line: ShopperCartLine): Promise<string | null>;
}

export interface AgentCustomizationSpec {
  /** One or two sentences on what can be personalized and how long it takes. */
  summary: string;
  fields: AgentCustomizationField[];
  /** True when the product can't be added without choices. Default true. */
  required?: boolean;
  /** Set when a person must finish the order on the site (e.g. an upload). Agents then send the buyer to the product page. */
  siteOnly?: boolean;
}

export interface AgentCustomizationField {
  id: string;
  label: string;
  type: "choice" | "multi-choice" | "text" | "number" | "color" | "numbers";
  required?: boolean;
  description?: string;
  choices?: { id: string; label: string; priceDelta?: Money; available?: boolean }[];
  min?: number;
  max?: number;
  /** For numbers, e.g. "mm". */
  unit?: string;
  maxLength?: number;
  default?: unknown;
  /** Show only when another field has one of these values, e.g. { field: "finish", values: ["ams"] }. */
  when?: { field: string; values: string[] };
}

export interface AgentCustomizationPrice {
  unitPrice: Money;
  breakdown?: { label: string; amount: Money }[];
  /** The store must quote this by hand; the line can't be checked out at a listed price. */
  quoteRequired?: boolean;
  /** Choices as the store understood them, in words, to read back to the buyer. */
  summary?: string;
}

/** A product as an agent sees it. */
export interface AgentProduct {
  slug: string;
  title: string;
  description: string;
  url: string;
  images: { url: string; alt: string }[];
  options: string[];
  /** Every value each option takes across the product's active variants. */
  optionValues: Record<string, string[]>;
  /** At most 50, filtered by the requested options. */
  variants: AgentVariant[];
  /** Set when variants were cut short or nothing matched. */
  note?: string;
}

export interface AgentVariant {
  skuId: string;
  options: IdentifyingAttribute[];
  /** What the shopper pays now (the sale price when there is one). */
  price: { amount: number; currency: string; display: string };
  /** The regular price, only when the variant is on sale. */
  regularPrice?: { amount: number; currency: string; display: string };
  available: boolean;
  /** Units left, when the store tracks stock. */
  unitsLeft?: number;
}

/** A store-specific tool. `handler` throws AgentInputError for mistakes the agent can fix. */
export interface AgentExtraTool {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
  readOnly: boolean;
  /** Left out when the store can only be browsed (canShop false). */
  shopping?: boolean;
  handler(input: Record<string, unknown>): Promise<unknown>;
}
