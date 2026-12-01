import type { Money } from "@mercatus-liber/core";
import { createCatalogView } from "./catalog-view.js";
import type { AgentCommerceDeps, AgentProduct, AgentVariant, StoreProfile } from "./types.js";

/** What a product feed or structured data says about the seller, beyond the store profile. */
export interface SellerDetails {
  /** Defaults to the store name. */
  brand?: string;
  /** Defaults to the store name. */
  sellerName?: string;
  /** Where the store ships from. Defaults to the first shipsTo country, else US. */
  storeCountry?: string;
  privacyPolicyUrl?: string;
  termsUrl?: string;
  returnPolicyUrl?: string;
  /** Days a buyer has to return an item; omit when returns aren't accepted or vary. */
  returnDays?: number;
  acceptsReturns?: boolean;
  /** A flat shipping price, when the store charges one. Omitted means unknown, not free. */
  shippingPrice?: Money;
}

/**
 * One row of a product feed in the format OpenAI's shopping search reads
 * (developers.openai.com/commerce/specs/feed): one row per variant, grouped by product.
 */
export type ProductFeedItem = Record<string, unknown> & { item_id: string; title: string; price: string };

/** Variants past this many per product are left out of a feed. */
const FEED_MAX_VARIANTS = 1000;

const feedMoney = (amount: number, currency: string) => `${(amount / 100).toFixed(2)} ${currency.toUpperCase()}`;

const optionLabel = (variant: AgentVariant) =>
  variant.options
    .map((option) => String(option.value))
    .filter((value) => value && value !== "none")
    .join(", ");

/**
 * Every variant of every product a shopper can see, as feed rows. Demo stores (sandbox) are
 * marked not eligible for search, so a test store never shows up as a real place to buy.
 * Products without a photo are left out: the feed requires one.
 */
export async function buildProductFeed(deps: Pick<AgentCommerceDeps, "store" | "urls" | "catalog" | "search">, seller: SellerDetails = {}): Promise<ProductFeedItem[]> {
  const view = createCatalogView(deps);
  const { store } = deps;
  const shipsTo = store.shipsTo?.length ? store.shipsTo : ["US"];
  const rows: ProductFeedItem[] = [];
  for (const product of await view.listStoreProducts()) {
    const shown = await view.toAgentProduct(product, {}, FEED_MAX_VARIANTS);
    const [image, ...moreImages] = shown.images;
    if (!image) continue;
    const grouped = shown.variants.length > 1;
    for (const variant of shown.variants) {
      const label = optionLabel(variant);
      const regular = variant.regularPrice ?? variant.price;
      const option = (key: string) => variant.options.find((o) => o.key.toLowerCase() === key)?.value;
      rows.push({
        item_id: variant.skuId,
        title: grouped && label ? `${shown.title} (${label})` : shown.title,
        description: shown.description,
        url: shown.url,
        brand: seller.brand ?? store.name,
        seller_name: seller.sellerName ?? store.name,
        seller_url: store.url,
        image_url: image.url,
        ...(moreImages.length ? { additional_image_urls: moreImages.slice(0, 10).map((img) => img.url) } : {}),
        availability: variant.available ? "in_stock" : "out_of_stock",
        price: feedMoney(regular.amount, regular.currency),
        ...(variant.regularPrice ? { sale_price: feedMoney(variant.price.amount, variant.price.currency) } : {}),
        condition: "new",
        target_countries: shipsTo,
        store_country: seller.storeCountry ?? shipsTo[0] ?? "US",
        ...(grouped
          ? {
              group_id: `${shown.slug}-group`,
              listing_has_variations: true,
              variant_dict: Object.fromEntries(variant.options.map((o) => [o.key, String(o.value)])),
            }
          : {}),
        ...(option("color") !== undefined ? { color: String(option("color")) } : {}),
        ...(option("size") !== undefined ? { size: String(option("size")) } : {}),
        ...(seller.shippingPrice ? { shipping_price: feedMoney(seller.shippingPrice.amount, seller.shippingPrice.currency) } : {}),
        ...(seller.acceptsReturns !== undefined ? { accepts_returns: seller.acceptsReturns } : {}),
        ...(seller.acceptsReturns && seller.returnDays ? { return_deadline_in_days: seller.returnDays } : {}),
        ...(seller.returnPolicyUrl ? { return_policy: seller.returnPolicyUrl } : {}),
        ...(seller.privacyPolicyUrl ? { seller_privacy_policy: seller.privacyPolicyUrl } : {}),
        ...(seller.termsUrl ? { seller_tos: seller.termsUrl } : {}),
        is_eligible_search: store.sandbox !== true,
        // Agent checkout here is a hosted link, not a checkout protocol, so not eligible for in-chat checkout.
        is_eligible_checkout: false,
      });
    }
  }
  return rows;
}

/** A feed as JSON Lines, one row per line. */
export function productFeedJsonl(rows: ProductFeedItem[]): string {
  return rows.map((row) => JSON.stringify(row)).join("\n") + (rows.length ? "\n" : "");
}

/** schema.org properties a variant can vary by. Other options become additionalProperty. */
const VARIES_BY: Record<string, string> = {
  color: "https://schema.org/color",
  colour: "https://schema.org/color",
  size: "https://schema.org/size",
  material: "https://schema.org/material",
  pattern: "https://schema.org/pattern",
};

const AVAILABILITY = { in: "https://schema.org/InStock", out: "https://schema.org/OutOfStock" };

/** Variants past this many are left out of a page's structured data, to keep pages light. */
const JSON_LD_MAX_VARIANTS = 100;

/**
 * schema.org structured data for a product page: a Product with one Offer, or a
 * ProductGroup with a Product per variant (what search engines and agents read for
 * variants). Sale prices carry the regular price as a StrikethroughPrice. Pass the
 * product from createCatalogView(...).toAgentProduct so prices and stock match the tools.
 */
export function productJsonLd(
  product: AgentProduct,
  store: StoreProfile,
  options: SellerDetails & { rating?: { average: number; count: number }; maxVariants?: number } = {},
): Record<string, unknown> {
  const brand = { "@type": "Brand", name: options.brand ?? store.name };
  const seller = { "@type": "Organization", name: options.sellerName ?? store.name, url: store.url };
  const returns =
    options.acceptsReturns !== undefined
      ? {
          hasMerchantReturnPolicy: {
            "@type": "MerchantReturnPolicy",
            applicableCountry: store.shipsTo ?? [],
            returnPolicyCategory: options.acceptsReturns
              ? options.returnDays
                ? "https://schema.org/MerchantReturnFiniteReturnWindow"
                : "https://schema.org/MerchantReturnUnspecified"
              : "https://schema.org/MerchantReturnNotPermitted",
            ...(options.acceptsReturns && options.returnDays ? { merchantReturnDays: options.returnDays } : {}),
            ...(options.returnPolicyUrl ? { merchantReturnLink: options.returnPolicyUrl } : {}),
          },
        }
      : {};
  const offer = (variant: AgentVariant) => ({
    "@type": "Offer",
    sku: variant.skuId,
    price: (variant.price.amount / 100).toFixed(2),
    priceCurrency: variant.price.currency,
    availability: variant.available ? AVAILABILITY.in : AVAILABILITY.out,
    itemCondition: "https://schema.org/NewCondition",
    url: product.url,
    seller,
    ...(variant.regularPrice
      ? {
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            priceType: "https://schema.org/StrikethroughPrice",
            price: (variant.regularPrice.amount / 100).toFixed(2),
            priceCurrency: variant.regularPrice.currency,
          },
        }
      : {}),
    ...returns,
  });
  const common = {
    "@context": "https://schema.org",
    name: product.title,
    description: product.description,
    url: product.url,
    brand,
    ...(product.images.length ? { image: product.images.map((image) => image.url) } : {}),
    ...(options.rating && options.rating.count > 0
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: options.rating.average, reviewCount: options.rating.count } }
      : {}),
  };
  if (product.variants.length <= 1) {
    const only = product.variants[0];
    return { ...common, "@type": "Product", ...(only ? { sku: only.skuId, offers: offer(only) } : {}) };
  }
  const variesBy = [...new Set(product.options.map((key) => VARIES_BY[key.toLowerCase()]).filter((url): url is string => url !== undefined))];
  return {
    ...common,
    "@type": "ProductGroup",
    productGroupID: product.slug,
    ...(variesBy.length ? { variesBy } : {}),
    hasVariant: product.variants.slice(0, options.maxVariants ?? JSON_LD_MAX_VARIANTS).map((variant) => {
      const label = optionLabel(variant);
      const props: Record<string, unknown> = {};
      const extra: { "@type": string; name: string; value: string }[] = [];
      for (const option of variant.options) {
        const mapped = VARIES_BY[option.key.toLowerCase()];
        if (mapped) props[mapped.replace("https://schema.org/", "")] = String(option.value);
        else extra.push({ "@type": "PropertyValue", name: option.key, value: String(option.value) });
      }
      return {
        "@type": "Product",
        sku: variant.skuId,
        name: label ? `${product.title} (${label})` : product.title,
        ...props,
        ...(extra.length ? { additionalProperty: extra } : {}),
        offers: offer(variant),
      };
    }),
  };
}
