import { createSqliteAdapter } from "@mercatus-liber/adapter-sqlite";
import { createInMemoryCartRepository, createCartService, type CartService } from "@mercatus-liber/cart";
import { createCatalogService, type CatalogService } from "@mercatus-liber/catalog";
import { createInMemoryEventBus, type EventBus } from "@mercatus-liber/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryOrderRepository } from "../src/in-memory-repository.js";
import { createCheckoutOrdersService, type CheckoutOrdersService } from "../src/service.js";
import { CartNotFoundForCheckoutError, EmptyCartError, IdempotencyKeyConflictError, NoShippingCountryError, QuoteRequiredError } from "../src/types.js";
import type { OrderRepository, PaymentSessionCreator, PricingAdjuster, PricingAdjustment } from "../src/types.js";

const SHIPPING = { name: "A", email: "a@example.com", address: { line1: "1 Main", city: "X", state: "Y", postalCode: "1", country: "US" } };

describe("checkout-orders service", () => {
  let events: EventBus;
  let catalog: CatalogService;
  let cartService: CartService;
  let checkout: CheckoutOrdersService;
  let orderRepository: OrderRepository;
  let createPaymentSession: ReturnType<typeof vi.fn>;
  const orderPlacedEvents: unknown[] = [];
  const orderPaidEvents: unknown[] = [];
  let activeSkuId: string;
  let cartId: string;

  beforeEach(async () => {
    orderPlacedEvents.length = 0;
    orderPaidEvents.length = 0;
    events = createInMemoryEventBus();
    events.subscribe("checkout.order.placed", async (p) => {
      orderPlacedEvents.push(p);
    });
    events.subscribe("checkout.order.paid", async (p) => {
      orderPaidEvents.push(p);
    });

    const persistence = createSqliteAdapter(":memory:");
    catalog = createCatalogService({ persistence, events: createInMemoryEventBus() });
    const product = await catalog.createProduct({
      slug: "organizer",
      title: "Organizer",
      description: "d",
      identifyingAttributeKeys: ["color"],
    });
    const sku = await catalog.createSku({
      productId: product.id,
      identifyingAttributes: [{ key: "color", value: "red" }],
      price: { amount: 1500, currency: "USD" },
    });
    activeSkuId = sku.id;

    cartService = createCartService({
      repository: createInMemoryCartRepository(),
      skus: catalog,
      events: createInMemoryEventBus(),
    });
    const createdCart = await cartService.createCart();
    cartId = createdCart.id;

    let sessionCounter = 0;
    createPaymentSession = vi.fn(async () => {
      sessionCounter += 1;
      return { sessionId: `sess_${sessionCounter}`, redirectUrl: `https://checkout.example/${sessionCounter}` };
    });
    const payments: PaymentSessionCreator = { createPaymentSession };

    orderRepository = createInMemoryOrderRepository();
    checkout = createCheckoutOrdersService({
      repository: orderRepository,
      cart: cartService,
      payments,
      events,
    });
  });

  it("starts checkout for a non-empty cart: creates a pending_payment order, calls payments with line items, and publishes checkout.order.placed", async () => {
    await cartService.addItem(cartId, activeSkuId, 2);

    const result = await checkout.startCheckout({
      cartId,
      idempotencyKey: "idem-1",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
    });

    expect(result.order.status).toBe("pending_payment");
    expect(result.order.items).toEqual([{ skuId: activeSkuId, quantity: 2, priceAtPurchase: { amount: 1500, currency: "USD" } }]);
    expect(result.order.customerId).toBeNull(); // guest checkout -- customerId omitted
    // No PricingAdjuster wired (promo-02): byte-identical pass-through -- priceAtPurchase
    // matches priceSnapshot exactly (asserted above), discountTotal is zero, no applied code.
    expect(result.order.discountTotal).toEqual({ amount: 0, currency: "USD" });
    expect(result.order.appliedPromotionCode).toBeNull();
    // createdAt: a valid ISO 8601 timestamp, stamped close to "now" (bi-01).
    expect(result.order.createdAt).toEqual(expect.any(String));
    expect(new Date(result.order.createdAt).toISOString()).toBe(result.order.createdAt);
    expect(Date.now() - new Date(result.order.createdAt).getTime()).toBeLessThan(5000);
    expect(result.redirectUrl).toBe("https://checkout.example/1");
    expect(createPaymentSession).toHaveBeenCalledWith(
      expect.objectContaining({
        orderRef: result.order.id,
        lineItems: [{ name: `SKU ${activeSkuId}`, unitAmount: { amount: 1500, currency: "USD" }, quantity: 2 }],
      }),
    );
    expect(orderPlacedEvents).toEqual([{ orderId: result.order.id }]);
  });

  describe("an address collected by the payment page", () => {
    const start = (extra: Record<string, unknown> = {}) =>
      checkout.startCheckout({
        cartId,
        idempotencyKey: "idem-collect",
        shippingInfo: { name: "", email: "typed@example.com", address: "", countryCode: "US" },
        successUrl: "https://shop.example/success",
        cancelUrl: "https://shop.example/cancel",
        collectAddress: { phone: true },
        ...extra,
      });
    const stripeAddress = { name: "Ada Example", line1: "1 Main St", line2: "Apt 2", city: "Omaha", state: "Nebraska", postalCode: "68102", countryCode: "US" };

    it("asks the payment page to collect it for the quoted country, prefilled with the email", async () => {
      await cartService.addItem(cartId, activeSkuId, 1);
      await start();
      expect(createPaymentSession).toHaveBeenCalledWith(expect.objectContaining({ collectShippingAddress: { allowedCountries: ["US"], phone: true }, customerEmail: "typed@example.com" }));
    });

    it("needs a country to allow", async () => {
      await cartService.addItem(cartId, activeSkuId, 1);
      await expect(start({ shippingInfo: { name: "", email: "", address: "" } })).rejects.toThrow(NoShippingCountryError);
    });

    it("replaces the caller's address on the order before checkout.order.paid is published", async () => {
      await cartService.addItem(cartId, activeSkuId, 1);
      const { order } = await start();
      let seenAtPaid: unknown = null;
      events.subscribe("checkout.order.paid", async () => {
        seenAtPaid = (await orderRepository.get(order.id))!.shippingInfo;
      });
      await events.publish("payments.payment.succeeded", {
        sessionId: "sess_1",
        orderRef: order.id,
        customer: { name: "Ada Payer", email: "ada@example.com", phone: "+14025550100" },
        shippingAddress: stripeAddress,
      });
      const expected = {
        name: "Ada Example",
        email: "ada@example.com",
        address: "1 Main St, Apt 2, Omaha, NE 68102, US",
        street1: "1 Main St",
        street2: "Apt 2",
        city: "Omaha",
        stateCode: "NE",
        stateName: "Nebraska",
        postalCode: "68102",
        countryCode: "US",
        phone: "+14025550100",
      };
      expect(seenAtPaid).toEqual(expected);
      expect((await orderRepository.get(order.id))!.status).toBe("paid");
    });

    it("keeps the caller's address when the payment page collected none", async () => {
      await cartService.addItem(cartId, activeSkuId, 1);
      const info = { name: "B", email: "b@example.com", address: "2 Elm St", street1: "2 Elm St", city: "Lincoln", stateCode: "NE", postalCode: "68508", countryCode: "US" };
      const { order } = await checkout.startCheckout({ cartId, idempotencyKey: "idem-own", shippingInfo: info, successUrl: "https://s/ok", cancelUrl: "https://s/no" });
      await events.publish("payments.payment.succeeded", { sessionId: "sess_1", orderRef: order.id, customer: { name: "B", email: "other@example.com", phone: null } });
      expect((await orderRepository.get(order.id))!.shippingInfo).toEqual(info);
    });
  });

  it("throws EmptyCartError for a cart with no items", async () => {
    await expect(
      checkout.startCheckout({
        cartId,
        idempotencyKey: "idem-2",
        shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
        successUrl: "https://shop.example/success",
        cancelUrl: "https://shop.example/cancel",
      }),
    ).rejects.toThrow(EmptyCartError);
  });

  it("throws CartNotFoundForCheckoutError for an unknown cart id", async () => {
    await expect(
      checkout.startCheckout({
        cartId: "missing",
        idempotencyKey: "idem-3",
        shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
        successUrl: "https://shop.example/success",
        cancelUrl: "https://shop.example/cancel",
      }),
    ).rejects.toThrow(CartNotFoundForCheckoutError);
  });

  it("is idempotent: a retried checkout with the same key returns the same order/redirect without creating a second payment session", async () => {
    await cartService.addItem(cartId, activeSkuId, 1);
    const input = {
      cartId,
      idempotencyKey: "idem-4",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
    };
    const first = await checkout.startCheckout(input);
    const second = await checkout.startCheckout(input);

    expect(second.order.id).toBe(first.order.id);
    expect(second.redirectUrl).toBe(first.redirectUrl);
    expect(createPaymentSession).toHaveBeenCalledTimes(1);
    // createdAt must never be re-stamped on an idempotent retry (bi-01).
    expect(second.order.createdAt).toBe(first.order.createdAt);
  });

  it("refuses an idempotency key already used by another cart instead of returning that cart's order", async () => {
    await cartService.addItem(cartId, activeSkuId, 1);
    const base = { idempotencyKey: "idem-shared", shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" }, successUrl: "https://shop.example/success", cancelUrl: "https://shop.example/cancel" };
    await checkout.startCheckout({ ...base, cartId });

    const otherCart = await cartService.createCart();
    await cartService.addItem(otherCart.id, activeSkuId, 1);
    await expect(checkout.startCheckout({ ...base, cartId: otherCart.id })).rejects.toThrow(IdempotencyKeyConflictError);
    expect(createPaymentSession).toHaveBeenCalledTimes(1);
  });

  it("lists the orders started from a cart, and none for another cart", async () => {
    await cartService.addItem(cartId, activeSkuId, 1);
    const base = { shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" }, successUrl: "https://shop.example/success", cancelUrl: "https://shop.example/cancel" };
    const first = await checkout.startCheckout({ ...base, cartId, idempotencyKey: "k-1" });
    await cartService.addItem(cartId, activeSkuId, 1);
    const second = await checkout.startCheckout({ ...base, cartId, idempotencyKey: "k-2" });
    expect((await checkout.listOrdersForCart(cartId)).map((order) => order.id)).toEqual([first.order.id, second.order.id]);
    expect(await checkout.listOrdersForCart("another-cart")).toEqual([]);
  });

  it("transitions an order to paid when payments.payment.succeeded fires for its orderRef, and publishes checkout.order.paid", async () => {
    await cartService.addItem(cartId, activeSkuId, 1);
    const { order } = await checkout.startCheckout({
      cartId,
      idempotencyKey: "idem-5",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
    });

    await events.publish("payments.payment.succeeded", { sessionId: "sess_1", orderRef: order.id });

    const updated = await checkout.getOrder(order.id);
    expect(updated?.status).toBe("paid");
    expect(orderPaidEvents).toEqual([{ orderId: order.id }]);
  });

  it("is idempotent on a redelivered payment-succeeded event -- only transitions/publishes once", async () => {
    await cartService.addItem(cartId, activeSkuId, 1);
    const { order } = await checkout.startCheckout({
      cartId,
      idempotencyKey: "idem-6",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
    });

    await events.publish("payments.payment.succeeded", { sessionId: "sess_1", orderRef: order.id });
    await events.publish("payments.payment.succeeded", { sessionId: "sess_1", orderRef: order.id });

    expect(orderPaidEvents).toEqual([{ orderId: order.id }]);
  });

  it("getOrder returns null for an unknown order id", async () => {
    expect(await checkout.getOrder("missing")).toBeNull();
  });

  it("stamps customerId on the order when provided, for account-subsystem lookups", async () => {
    await cartService.addItem(cartId, activeSkuId, 1);
    const { order } = await checkout.startCheckout({
      cartId,
      idempotencyKey: "idem-7",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
      customerId: "cust-1",
    });
    expect(order.customerId).toBe("cust-1");
  });

  it("repository.listByCustomerId returns only that customer's orders", async () => {
    await cartService.addItem(cartId, activeSkuId, 1);
    const { order: custOrder } = await checkout.startCheckout({
      cartId,
      idempotencyKey: "idem-8",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
      customerId: "cust-2",
    });
    // A second, guest checkout must not appear in cust-2's results.
    const secondCart = await cartService.createCart();
    await cartService.addItem(secondCart.id, activeSkuId, 1);
    await checkout.startCheckout({
      cartId: secondCart.id,
      idempotencyKey: "idem-9",
      shippingInfo: { name: "B", email: "b@example.com", address: "2 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
    });

    const custOrders = await orderRepository.listByCustomerId("cust-2");
    expect(custOrders.map((o) => o.id)).toEqual([custOrder.id]);
  });

  it("service.listOrdersByCustomer delegates to the repository, so consumers can depend on the service alone", async () => {
    await cartService.addItem(cartId, activeSkuId, 1);
    const { order } = await checkout.startCheckout({
      cartId,
      idempotencyKey: "idem-10",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
      customerId: "cust-3",
    });
    expect((await checkout.listOrdersByCustomer("cust-3")).map((o) => o.id)).toEqual([order.id]);
  });

  it("carries a cart line's customizationNote through to the resulting order line, and omits it entirely for a plain line", async () => {
    await cartService.addItem(cartId, activeSkuId, 1, "Text: Sarah -- thread color: navy");

    const { order } = await checkout.startCheckout({
      cartId,
      idempotencyKey: "idem-custom-1",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
    });

    expect(order.items).toEqual([
      { skuId: activeSkuId, quantity: 1, priceAtPurchase: { amount: 1500, currency: "USD" }, customizationNote: "Text: Sarah -- thread color: navy" },
    ]);

    // A second, plain (non-customized) checkout on a fresh cart keeps
    // byte-identical order.items shape -- no regression for non-customized products.
    const plainCart = await cartService.createCart();
    await cartService.addItem(plainCart.id, activeSkuId, 1);
    const { order: plainOrder } = await checkout.startCheckout({
      cartId: plainCart.id,
      idempotencyKey: "idem-custom-2",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
    });
    expect(plainOrder.items).toEqual([{ skuId: activeSkuId, quantity: 1, priceAtPurchase: { amount: 1500, currency: "USD" } }]);
    expect(Object.keys(plainOrder.items[0]!)).not.toContain("customizationNote");
  });

  it("service.listOrders returns every order across guests and customers, and can filter by status", async () => {
    await cartService.addItem(cartId, activeSkuId, 1);
    const { order: guestOrder } = await checkout.startCheckout({
      cartId,
      idempotencyKey: "idem-11",
      shippingInfo: { name: "Guest", email: "g@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
    });

    const custCart = await cartService.createCart();
    await cartService.addItem(custCart.id, activeSkuId, 1);
    const { order: custOrder } = await checkout.startCheckout({
      cartId: custCart.id,
      idempotencyKey: "idem-12",
      shippingInfo: { name: "Cust", email: "c@example.com", address: "2 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
      customerId: "cust-4",
    });

    const all = await checkout.listOrders();
    expect(all.map((o) => o.id)).toEqual(expect.arrayContaining([guestOrder.id, custOrder.id]));

    await events.publish("payments.payment.succeeded", { sessionId: "sess-x", orderRef: custOrder.id });
    const paidOnly = await checkout.listOrders({ status: "paid" });
    expect(paidOnly.map((o) => o.id)).toEqual([custOrder.id]);

    const pendingOnly = await checkout.listOrders({ status: "pending_payment" });
    expect(pendingOnly.map((o) => o.id)).toContain(guestOrder.id);
    expect(pendingOnly.map((o) => o.id)).not.toContain(custOrder.id);
  });

  describe("shipping and line names", () => {
    const START = { cartId: "", idempotencyKey: "k-ship", shippingInfo: SHIPPING as never, successUrl: "https://s", cancelUrl: "https://c" };

    it("charges the quoted shipping, records it on the order, and names lines", async () => {
      const quote = vi.fn(async () => ({ label: "Standard shipping", amount: { amount: 599, currency: "USD" } }));
      const withShipping = createCheckoutOrdersService({
        repository: orderRepository,
        cart: cartService,
        payments: { createPaymentSession },
        events,
        shipping: { quote },
        nameLineItem: async (skuId) => (skuId === activeSkuId ? "Organizer (red)" : null),
      });
      await cartService.addItem(cartId, activeSkuId, 2);
      const { order } = await withShipping.startCheckout({ ...START, cartId });
      expect(order.shippingTotal).toEqual({ amount: 599, currency: "USD" });
      expect(quote).toHaveBeenCalledWith({ items: [{ skuId: activeSkuId, quantity: 2, unitAmount: { amount: 1500, currency: "USD" } }], shippingInfo: SHIPPING });
      const session = createPaymentSession.mock.calls[0]![0] as { lineItems: { name: string }[]; shipping?: unknown };
      expect(session.lineItems[0]!.name).toBe("Organizer (red)");
      expect(session.shipping).toEqual({ label: "Standard shipping", amount: { amount: 599, currency: "USD" } });
    });

    it("🔍 charges no shipping when the quoter returns null or none is wired, and falls back to the SKU name", async () => {
      const free = createCheckoutOrdersService({ repository: orderRepository, cart: cartService, payments: { createPaymentSession }, events, shipping: { quote: async () => null }, nameLineItem: async () => null });
      await cartService.addItem(cartId, activeSkuId, 1);
      const { order } = await free.startCheckout({ ...START, cartId });
      expect(order).not.toHaveProperty("shippingTotal");
      const session = createPaymentSession.mock.calls[0]![0] as { lineItems: { name: string }[] };
      expect(session).not.toHaveProperty("shipping");
      expect(session.lineItems[0]!.name).toBe(`SKU ${activeSkuId}`);
    });
  });

  describe("customized lines", () => {
    const START = { cartId: "", idempotencyKey: "k", shippingInfo: SHIPPING as never, successUrl: "https://s", cancelUrl: "https://c" };
    const RED = { finish: "ams", colorMode: "palette" as const, colors: { body: "red" }, requests: [{ kind: "color" as const, id: "pink", at: "body" }] };
    const BLUE = { finish: "ams", colorMode: "palette" as const, colors: { body: "blue" } };

    it("🔍 charges two lines of one SKU their own prices, and carries each customization onto the order", async () => {
      await cartService.addItem(cartId, activeSkuId, 1, undefined, { customization: RED, unitPrice: { amount: 8000, currency: "USD" } });
      await cartService.addItem(cartId, activeSkuId, 2, undefined, { customization: BLUE, unitPrice: { amount: 9000, currency: "USD" } });
      const { order } = await checkout.startCheckout({ ...START, cartId });
      expect(order.items.map((i) => i.priceAtPurchase.amount)).toEqual([8000, 9000]);
      expect(order.items[0]!.customization).toEqual(RED);
      expect(order.items[1]!.customization).toEqual(BLUE);
      const { lineItems } = createPaymentSession.mock.calls[0]![0] as { lineItems: { unitAmount: { amount: number }; quantity: number }[] };
      expect(lineItems.map((l) => [l.unitAmount.amount, l.quantity])).toEqual([[8000, 1], [9000, 2]]);
    });

    it("🔍 refuses a line that needs a quote, creating no order or payment", async () => {
      await cartService.addItem(cartId, activeSkuId, 1, undefined, { customization: { ...RED, quoteRequired: true } });
      await expect(checkout.startCheckout({ ...START, cartId })).rejects.toThrow(QuoteRequiredError);
      expect(createPaymentSession).not.toHaveBeenCalled();
      expect(await checkout.listOrders()).toEqual([]);
    });

    it("🔍 applies a promotion's per-line price by position, not by SKU", async () => {
      const pricing: PricingAdjuster = {
        computeAdjustment: async ({ items }) => ({
          items: items.map((item) => ({ skuId: item.skuId, quantity: item.quantity, unitAmount: { amount: item.priceSnapshot.amount - 100, currency: "USD" } })),
          discountTotal: { amount: 200, currency: "USD" },
          total: { amount: 0, currency: "USD" },
          appliedCode: null,
        }),
      };
      const discounted = createCheckoutOrdersService({ repository: orderRepository, cart: cartService, payments: { createPaymentSession }, events, pricing });
      await cartService.addItem(cartId, activeSkuId, 1, undefined, { customization: RED, unitPrice: { amount: 8000, currency: "USD" } });
      await cartService.addItem(cartId, activeSkuId, 1, undefined, { customization: BLUE, unitPrice: { amount: 9000, currency: "USD" } });
      const { order } = await discounted.startCheckout({ ...START, cartId });
      expect(order.items.map((i) => i.priceAtPurchase.amount)).toEqual([7900, 8900]);
    });
  });
});

describe("checkout-orders service with a wired PricingAdjuster (promo-02)", () => {
  let events: EventBus;
  let catalog: CatalogService;
  let cartService: CartService;
  let checkout: CheckoutOrdersService;
  let createPaymentSession: ReturnType<typeof vi.fn>;
  let recordApplication: ReturnType<typeof vi.fn>;
  let activeSkuId: string;
  let cartId: string;

  // A fake PricingAdjuster: "SAVE10" grants a flat 10% cart-level discount;
  // any other/missing code is a pass-through with a null appliedCode -- mirrors
  // @mercatus-liber/promotions' own "never throw for an invalid code" contract.
  const pricing: PricingAdjuster = {
    async computeAdjustment(input): Promise<PricingAdjustment> {
      const currency = input.items[0]?.priceSnapshot.currency ?? "USD";
      const subtotal = input.items.reduce((sum, item) => sum + item.priceSnapshot.amount * item.quantity, 0);
      if (input.couponCode === "SAVE10") {
        const discountTotal = Math.round(subtotal * 0.1);
        return {
          items: input.items.map((item) => ({ skuId: item.skuId, quantity: item.quantity, unitAmount: item.priceSnapshot })),
          discountTotal: { amount: discountTotal, currency },
          total: { amount: subtotal - discountTotal, currency },
          appliedCode: "SAVE10",
        };
      }
      return {
        items: input.items.map((item) => ({ skuId: item.skuId, quantity: item.quantity, unitAmount: item.priceSnapshot })),
        discountTotal: { amount: 0, currency },
        total: { amount: subtotal, currency },
        appliedCode: null,
      };
    },
    recordApplication: vi.fn(async () => {}),
  };

  beforeEach(async () => {
    events = createInMemoryEventBus();
    recordApplication = pricing.recordApplication as ReturnType<typeof vi.fn>;
    recordApplication.mockClear();

    const persistence = createSqliteAdapter(":memory:");
    catalog = createCatalogService({ persistence, events: createInMemoryEventBus() });
    const product = await catalog.createProduct({
      slug: "organizer",
      title: "Organizer",
      description: "d",
      identifyingAttributeKeys: ["color"],
    });
    const sku = await catalog.createSku({
      productId: product.id,
      identifyingAttributes: [{ key: "color", value: "red" }],
      price: { amount: 1000, currency: "USD" },
    });
    activeSkuId = sku.id;

    cartService = createCartService({
      repository: createInMemoryCartRepository(),
      skus: catalog,
      events: createInMemoryEventBus(),
    });
    const createdCart = await cartService.createCart();
    cartId = createdCart.id;

    let sessionCounter = 0;
    createPaymentSession = vi.fn(async () => {
      sessionCounter += 1;
      return { sessionId: `sess_${sessionCounter}`, redirectUrl: `https://checkout.example/${sessionCounter}` };
    });
    const payments: PaymentSessionCreator = { createPaymentSession };

    checkout = createCheckoutOrdersService({
      repository: createInMemoryOrderRepository(),
      cart: cartService,
      payments,
      events,
      pricing,
    });
  });

  it("applies a valid couponCode: discounted priceAtPurchase, non-zero discountTotal, appliedPromotionCode set, discounted Stripe lineItems, and recordApplication called", async () => {
    await cartService.addItem(cartId, activeSkuId, 2); // subtotal 2000, 10% off -> 200 discount

    const { order } = await checkout.startCheckout({
      cartId,
      idempotencyKey: "idem-promo-1",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
      couponCode: "SAVE10",
    });

    // Cart-scope discount: per-line unitAmount stays pass-through, only the
    // totals reflect the discount -- matches @mercatus-liber/promotions'
    // documented cart-scope allocation behavior.
    expect(order.items).toEqual([{ skuId: activeSkuId, quantity: 2, priceAtPurchase: { amount: 1000, currency: "USD" } }]);
    expect(order.discountTotal).toEqual({ amount: 200, currency: "USD" });
    expect(order.appliedPromotionCode).toBe("SAVE10");

    expect(createPaymentSession).toHaveBeenCalledWith(
      expect.objectContaining({
        lineItems: [{ name: `SKU ${activeSkuId}`, unitAmount: { amount: 1000, currency: "USD" }, quantity: 2 }],
      }),
    );

    expect(recordApplication).toHaveBeenCalledTimes(1);
    expect(recordApplication).toHaveBeenCalledWith({
      orderId: order.id,
      appliedCode: "SAVE10",
      discountAmount: { amount: 200, currency: "USD" },
    });
  });

  it("proceeds at full price for an invalid/unknown couponCode: no discount, no appliedPromotionCode, no error, recordApplication not called", async () => {
    await cartService.addItem(cartId, activeSkuId, 1);

    const { order } = await checkout.startCheckout({
      cartId,
      idempotencyKey: "idem-promo-2",
      shippingInfo: { name: "A", email: "a@example.com", address: "1 Main St" },
      successUrl: "https://shop.example/success",
      cancelUrl: "https://shop.example/cancel",
      couponCode: "NOT-A-REAL-CODE",
    });

    expect(order.items).toEqual([{ skuId: activeSkuId, quantity: 1, priceAtPurchase: { amount: 1000, currency: "USD" } }]);
    expect(order.discountTotal).toEqual({ amount: 0, currency: "USD" });
    expect(order.appliedPromotionCode).toBeNull();
    expect(recordApplication).not.toHaveBeenCalled();
  });

  it("previewCheckout returns the same PricingAdjustment startCheckout would use, without creating an order or a payment session", async () => {
    await cartService.addItem(cartId, activeSkuId, 3); // subtotal 3000, 10% off -> 300 discount

    const preview = await checkout.previewCheckout({ cartId, couponCode: "SAVE10" });

    expect(preview).toEqual({
      items: [{ skuId: activeSkuId, quantity: 3, unitAmount: { amount: 1000, currency: "USD" } }],
      discountTotal: { amount: 300, currency: "USD" },
      total: { amount: 2700, currency: "USD" },
      appliedCode: "SAVE10",
    });
    expect(createPaymentSession).not.toHaveBeenCalled();
    expect(await checkout.listOrders()).toEqual([]);
  });
});

describe("sale windows at checkout", () => {
  it("refuses a cart whose line's sale ended after it was added, and allows it while on sale", async () => {
    const events = createInMemoryEventBus();
    const items = [{ skuId: "tee-m", quantity: 1, priceSnapshot: { amount: 3000, currency: "USD" } }];
    const make = (iso: string) =>
      createCheckoutOrdersService({
        repository: createInMemoryOrderRepository(),
        cart: { getCart: async () => ({ items }) },
        payments: { createPaymentSession: async () => ({ sessionId: "s", redirectUrl: "https://pay.example/s" }) },
        events,
        saleWindows: { getSku: async () => ({ productId: "tee", status: "active" }), getProduct: async () => ({ activeFrom: "2026-11-30T18:00:00Z", activeTo: "2026-12-07T18:00:00Z" }) },
        now: () => new Date(iso),
      });
    const input = { cartId: "c", idempotencyKey: "k", shippingInfo: { name: "A", email: "a@example.com", address: "1 Main" }, successUrl: "https://s/ok", cancelUrl: "https://s/no" };
    await expect(make("2026-12-07T18:00:00Z").startCheckout(input)).rejects.toMatchObject({ name: "ItemsNotOnSaleError", skuIds: ["tee-m"] });
    await expect(make("2026-12-01T00:00:00Z").startCheckout(input)).resolves.toMatchObject({ redirectUrl: "https://pay.example/s" });
  });
});
