import type { AgentToolHandler } from "./tools.js";
import type { AgentCommerceDeps } from "./types.js";

/*
 * What UCP and ACP checkout sessions share. A session is a cart; every change goes through
 * the shopper tools, so both protocols get the same guard rails as the MCP endpoint. Payment
 * happens on the store's own page, reached through the session's continue URL.
 */

export interface SessionCart {
  cartId: string;
  lines: {
    skuId: string;
    lineId?: string;
    product: { title: string; url: string } | null;
    options: { key: string; value: unknown }[];
    quantity: number;
    unitPrice: { amount: number; currency: string } | null;
    personalization?: string;
  }[];
  subtotal: { amount: number; currency: string };
}

/** A mistake in a session request, pointing at the field (a JSON path). */
export class SessionInputError extends Error {
  constructor(
    message: string,
    readonly path: string,
    readonly code: "missing" | "invalid" = "invalid",
  ) {
    super(message);
    this.name = "SessionInputError";
  }
}

/** Line items as { id, quantity }: UCP sends { item: { id }, quantity }, ACP { id, quantity }. */
export function parseSessionItems(raw: unknown, path: string): { id: string; quantity: number }[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((value, index) => {
    const entry = (value ?? {}) as { id?: unknown; item?: { id?: unknown }; quantity?: unknown };
    const id = typeof entry.item?.id === "string" ? entry.item.id : typeof entry.id === "string" ? entry.id : null;
    const quantity = entry.quantity === undefined ? 1 : entry.quantity;
    if (!id) throw new SessionInputError("Each line item needs the variant's id (the skuId from the catalog).", `${path}[${index}]`, "missing");
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) {
      throw new SessionInputError("quantity must be a whole number of at least 1.", `${path}[${index}].quantity`);
    }
    return { id, quantity };
  });
}

/** Starts a cart holding these lines. */
export async function createSessionCart(tools: Record<string, AgentToolHandler>, items: { id: string; quantity: number }[]): Promise<string> {
  let cartId: string | undefined;
  for (const item of items) cartId = ((await tools.add_to_cart!({ ...(cartId ? { cartId } : {}), skuId: item.id, quantity: item.quantity })) as SessionCart).cartId;
  return cartId!;
}

/** Makes the cart's plain lines match `wanted` exactly. Personalized lines are left alone. */
export async function replaceSessionLines(tools: Record<string, AgentToolHandler>, cartId: string, wanted: { id: string; quantity: number }[]) {
  const current = (await tools.get_cart!({ cartId })) as SessionCart;
  const want = new Map<string, number>();
  for (const item of wanted) want.set(item.id, (want.get(item.id) ?? 0) + item.quantity);
  for (const line of current.lines) {
    if (!line.lineId && !want.has(line.skuId)) await tools.remove_cart_item!({ cartId, skuId: line.skuId });
  }
  for (const [skuId, quantity] of want) {
    const line = current.lines.find((l) => l.skuId === skuId && !l.lineId);
    if (!line) await tools.add_to_cart!({ cartId, skuId, quantity });
    else if (line.quantity !== quantity) await tools.update_cart_item!({ cartId, skuId, quantity });
  }
}

export async function emptySessionCart(tools: Record<string, AgentToolHandler>, cartId: string) {
  const cart = (await tools.get_cart!({ cartId })) as SessionCart;
  for (const line of cart.lines) await tools.remove_cart_item!({ cartId, skuId: line.skuId, ...(line.lineId ? { lineId: line.lineId } : {}) });
}

export async function existingSessionCart(deps: AgentCommerceDeps, id: string): Promise<string | null> {
  return (await deps.cart.getCart(decodeURIComponent(id)))?.id ?? null;
}

export interface SessionState {
  cart: SessionCart;
  currency: string;
  /** The cart's items at the prices checkout charges (sales applied). */
  subtotal: number;
  /** What the discount code takes off, 0 without one. */
  discount: number;
  appliedCode: string | null;
  /** A code the buyer gave that doesn't apply. */
  rejectedCode: string | null;
  /** Where the buyer finishes: the payment page once there's an email, else the page that opens this cart. */
  continueUrl: string;
  /** True when continueUrl is the payment page. */
  atPayment: boolean;
}

/** The session's numbers and where the buyer goes next. With an email, starts (or reuses) the store's checkout. */
export async function sessionState(
  deps: AgentCommerceDeps,
  tools: Record<string, AgentToolHandler>,
  cartId: string,
  input: { code?: string | null; email?: string | null; name?: string | null } = {},
): Promise<SessionState> {
  const cart = (await tools.get_cart!({ cartId })) as SessionCart;
  const subtotal = cart.subtotal.amount;
  let discount = 0;
  let appliedCode: string | null = null;
  let rejectedCode: string | null = null;
  if (input.code && tools.check_discount_code && cart.lines.length) {
    const checked = (await tools.check_discount_code({ cartId, code: input.code })) as { valid: boolean; code: string; subtotal: { amount: number } };
    if (checked.valid) {
      appliedCode = checked.code;
      discount = subtotal - checked.subtotal.amount;
    } else rejectedCode = input.code;
  }
  let continueUrl = deps.urls.resumeCart ? deps.urls.resumeCart(cartId) : deps.urls.cart;
  let atPayment = false;
  if (cart.lines.length && input.email && tools.start_checkout) {
    const started = (await tools.start_checkout({
      cartId,
      email: input.email,
      ...(input.name ? { name: input.name } : {}),
      ...(appliedCode ? { discountCode: appliedCode } : {}),
    })) as { checkoutUrl: string };
    continueUrl = started.checkoutUrl;
    atPayment = true;
  }
  return { cart, currency: cart.subtotal.currency, subtotal, discount, appliedCode, rejectedCode, continueUrl, atPayment };
}

/** A line's display title: product, options and personalization. */
export function sessionLineTitle(line: SessionCart["lines"][number]): string {
  if (!line.product) return line.skuId;
  const label = line.options
    .map((o) => String(o.value))
    .filter((v) => v && v !== "none" && v !== "one-size")
    .join(", ");
  return `${line.product.title}${label ? ` (${label})` : ""}${line.personalization ? ` — ${line.personalization}` : ""}`;
}

/** Replays a response for a repeated Idempotency-Key. The default store is in memory (best effort on serverless). */
export interface IdempotencyStore {
  get(key: string): Promise<{ fingerprint: string; status: number; body: string } | null>;
  set(key: string, value: { fingerprint: string; status: number; body: string }): Promise<void>;
}

export function createInMemoryIdempotencyStore(maxEntries = 5000, ttlMs = 24 * 60 * 60 * 1000): IdempotencyStore {
  const entries = new Map<string, { at: number; value: { fingerprint: string; status: number; body: string } }>();
  return {
    async get(key) {
      const entry = entries.get(key);
      if (!entry || Date.now() - entry.at > ttlMs) return null;
      return entry.value;
    },
    async set(key, value) {
      entries.set(key, { at: Date.now(), value });
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
    },
  };
}
