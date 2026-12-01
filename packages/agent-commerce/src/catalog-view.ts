import type { Money, Product, Sku } from "@mercatus-liber/core";
import type { AgentCommerceDeps, AgentProduct, AgentVariant } from "./types.js";

/** A mistake the agent can fix (bad input, unknown product). Its message is safe to show. */
export class AgentInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentInputError";
  }
}

/** get_product returns at most this many variants; agents narrow with options. */
export const MAX_VARIANTS_SHOWN = 50;

/**
 * The store's products as a shopper (or an agent) sees them: only active products in this
 * store, sale prices, stock and absolute links. Shared by the agent tools, the product feed
 * and structured data, so all three always agree.
 */
export function createCatalogView(deps: Pick<AgentCommerceDeps, "store" | "urls" | "catalog" | "search">) {
  const { store, urls, catalog, search } = deps;

  const formatPrice = (amount: number, currency: string): string => {
    try {
      return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount / 100);
    } catch {
      return `${(amount / 100).toFixed(2)} ${currency}`;
    }
  };

  /** Active, in this store, and so something a shopper can see. */
  const visible = async (product: Product | null): Promise<Product | null> =>
    product && product.status === "active" && (await catalog.isInStore(product)) ? product : null;

  const productBySlug = async (slug: string): Promise<Product> => {
    const product = await visible(await catalog.getProductBySlug(slug));
    if (!product) throw new AgentInputError(`No product "${slug}" in ${store.name}. Use search_products to find one.`);
    return product;
  };

  /** A SKU this store sells, with its product. */
  const sellableSku = async (skuId: string): Promise<{ sku: Sku; product: Product }> => {
    const sku = await catalog.getSku(skuId);
    const product = sku && sku.status === "active" ? await visible(await catalog.getProduct(sku.productId)) : null;
    if (!sku || !product) throw new AgentInputError(`No variant "${skuId}" for sale in ${store.name}. Use get_product for valid skuIds.`);
    return { sku, product };
  };

  const toVariant = async (sku: Sku): Promise<AgentVariant> => {
    const units = catalog.availableUnits ? await catalog.availableUnits(sku.id) : null;
    const sale = catalog.salePrice ? await catalog.salePrice(sku) : null;
    const onSale = sale !== null && sale.currency === sku.price.currency && sale.amount < sku.price.amount;
    const pays = onSale ? sale : sku.price;
    return {
      skuId: sku.id,
      options: sku.identifyingAttributes,
      price: { amount: pays.amount, currency: pays.currency, display: formatPrice(pays.amount, pays.currency) },
      ...(onSale ? { regularPrice: { amount: sku.price.amount, currency: sku.price.currency, display: formatPrice(sku.price.amount, sku.price.currency) } } : {}),
      available: sku.status === "active" && (units === null || units > 0),
      ...(units !== null ? { unitsLeft: Math.max(0, units) } : {}),
    };
  };

  const absolute = (url: string) => {
    try {
      return new URL(url, store.url).toString();
    } catch {
      return url;
    }
  };

  const toAgentProduct = async (product: Product, wanted: Record<string, string> = {}, maxVariants: number = MAX_VARIANTS_SHOWN): Promise<AgentProduct> => {
    const skus = (await catalog.listSkusByProduct(product.id)).filter((sku) => sku.status === "active");
    const optionValues: Record<string, string[]> = {};
    for (const key of product.identifyingAttributeKeys) optionValues[key] = [];
    for (const sku of skus) {
      for (const { key, value } of sku.identifyingAttributes) {
        const values = (optionValues[key] ??= []);
        if (!values.includes(String(value))) values.push(String(value));
      }
    }
    const matches = (sku: Sku) =>
      Object.entries(wanted).every(([key, value]) =>
        sku.identifyingAttributes.some((attr) => attr.key.toLowerCase() === key.toLowerCase() && String(attr.value).toLowerCase() === value.toLowerCase()),
      );
    const matching = skus.filter(matches);
    const shown = matching.slice(0, maxVariants);
    return {
      slug: product.slug,
      title: product.title,
      description: product.description,
      url: urls.product(product.slug),
      images: (product.images ?? []).map((image) => ({ url: absolute(image.url), alt: image.alt })),
      options: product.identifyingAttributeKeys,
      optionValues,
      variants: await Promise.all(shown.map(toVariant)),
      ...(shown.length < matching.length || matching.length === 0
        ? {
            note:
              matching.length === 0
                ? "No variant matches those options. Check optionValues for the values on offer."
                : `Showing ${shown.length} of ${matching.length} variants. Pass options to narrow to the one the buyer wants.`,
          }
        : {}),
    };
  };

  const money = (m: Money) => ({ amount: m.amount, currency: m.currency, display: formatPrice(m.amount, m.currency) });

  /** Every product a shopper can see in this store: from catalog.listProducts when given, else an empty search. */
  const listStoreProducts = async (): Promise<Product[]> => {
    const candidates = catalog.listProducts
      ? await catalog.listProducts()
      : await Promise.all((await search.query({})).map((hit) => catalog.getProduct(hit.id)));
    const seen = new Set<string>();
    const out: Product[] = [];
    for (const candidate of candidates) {
      const product = await visible(candidate);
      if (product && !seen.has(product.id)) {
        seen.add(product.id);
        out.push(product);
      }
    }
    return out;
  };

  return { formatPrice, money, visible, productBySlug, sellableSku, toVariant, absolute, toAgentProduct, listStoreProducts };
}

export type CatalogView = ReturnType<typeof createCatalogView>;
