"use server";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { checkoutKey } from "@mercatus-liber/agent-commerce";
import { MANUAL_FULFILLMENT_PROVIDER } from "@mercatus-liber/fulfillment";
import type { LabelRecordedPartiallyError } from "@mercatus-liber/shipping";
import { revalidatePath } from "next/cache";
import {
  ADMIN_DEV_SESSION_COOKIE,
  hasPermission,
  verifyDevPassword,
  verifyDevViewerPassword,
  type AdminAction,
  type AdminRole,
} from "@mercatus-liber/admin-auth";
import { resolveTierCartSkuIds, type BundleTier, type CreateBundleInput } from "@mercatus-liber/bundles";
import type { AttributeValue, Money } from "@mercatus-liber/core";
import { InvalidIdentifyingAttributesError } from "@mercatus-liber/catalog";
import { SkuNotOnSaleError } from "@mercatus-liber/cart";
import type { CreateCampaignInput, Creative } from "@mercatus-liber/advertising";
import type { ComponentDefinition, ComponentFieldSchema, ComponentInstance, PageType } from "@mercatus-liber/cms";
import type { CreatePromotionInput } from "@mercatus-liber/promotions";
import type { CreateRuleInput } from "@mercatus-liber/recommendations";
import type { NewStorefrontViewInput } from "@mercatus-liber/storefront-views";
import { getOrCreateCartId, readCartId } from "./cart-cookie";
import { CONTENT_LAYOUT_PAGE_TYPES } from "./content-layout-status";
import { readCouponCode, setCouponCode } from "./coupon-cookie";
import { getOrCreateCustomerId } from "./customer-cookie";
import { isDemoSlug, type DemoSlug } from "./demos";
import { resetDemoData } from "./reset-demo-data";
import { getServicesForDemo } from "./services";
import { themeCookieName } from "./theme-cookie";
import { InvalidColorSelectionError, InvalidPicksError, priceLine, type LineInput } from "@mercatus-liber/customization";
import type { AddToCartResult, QuoteResult } from "@mercatus-liber/storefront-ui";
import { createStoreApiKey, revokeStoreApiKey } from "@mercatus-liber/store-api";

/**
 * demo-routing-04: every one of this file's "use server" actions is bound
 * to a `<form action={...}>` a Server Action doesn't automatically receive
 * route params for, so every calling page/component renders a hidden
 * `<input type="hidden" name="demoSlug" value={demoSlug} />` field inside
 * that form (same convention already used for skuId/id/bundleId/tierId/
 * userId etc. across this whole file's callers) -- this is the one, single
 * mechanism used consistently by all 22 actions below (not just "each
 * family," see the story's "be consistent within a family" requirement --
 * one mechanism app-wide is the strictest reading of that). Throws a clear
 * error rather than silently falling back to a default demo when the field
 * is missing or not a known slug -- a caller-facing bug here should be loud,
 * never a silent cross-demo bleed.
 */
function requireDemoSlug(formData: FormData): DemoSlug {
  const raw = String(formData.get("demoSlug") ?? "");
  if (!isDemoSlug(raw)) {
    throw new Error(`Missing or invalid "demoSlug" in form submission: ${JSON.stringify(raw)}`);
  }
  return raw;
}

/**
 * demo-routing-04: this app has no existing "what is my own public origin"
 * helper anywhere (confirmed by grepping the whole app for headers()/
 * x-forwarded-host/NEXT_PUBLIC_*URL usage -- there is none), so
 * startCheckoutAction below introduces the simplest fix rather than a new
 * headers()-based pattern nothing else in this app uses: an env var with a
 * sensible localhost fallback, matching every other optional-adapter env
 * var in lib/services.ts's own "env var truthy picks the real thing, else a
 * harmless local default" shape. Not NEXT_PUBLIC_-prefixed -- this is only
 * ever read from a "use server" action, never shipped to the client bundle.
 */
function resolveAppOrigin(): string {
  return process.env.APP_ORIGIN ?? "http://localhost:3000";
}

/**
 * admin-auth-03: the guard every admin mutation action below calls as the
 * literal first line of its body. Reads the current session via the wired
 * adminAuth service (Clerk when configured, the dev default otherwise --
 * see lib/services.ts), then checks hasPermission(role, action) --
 * throwing a clear error when there is no session at all, or when the
 * session's role lacks the requested permission. Every one of the 12
 * mutation actions listed in admin-auth-03-route-and-mutation-gating.yaml
 * calls this with action="mutate"; updateAdminUserRoleAction (story 04)
 * will call it with action="manage_users" instead.
 *
 * demo-routing-04: now takes the caller's already-parsed demoSlug (each
 * admin action below calls requireDemoSlug(formData) first, then passes the
 * result here) rather than a hardcoded "print-shop" -- a print-shop
 * admin session has no business gating a northline mutation against
 * print-shop's adminAuth adapter, or vice versa.
 */
async function requireAdminPermission(demoSlug: DemoSlug, action: AdminAction): Promise<void> {
  const { adminAuth } = await getServicesForDemo(demoSlug);
  const session = await adminAuth.getCurrentSession();
  if (!session || !hasPermission(session.role, action)) {
    throw new Error(`Not authorized: this action requires "${action}" permission.`);
  }
}

/**
 * print-shop-02: reads the PDP's optional `customizationNote` text input
 * (only rendered for a product flagged customizable -- see lib/seed.ts's
 * isCustomizableProduct and components/pdp-tabbed-detail.tsx /
 * components/pdp-long-scroll.tsx) and passes it straight through to
 * cart.addItem's new optional 4th param (design-discussion.md §1b).
 * Genuinely additive: a non-customizable product's PDP never renders that
 * field at all, so `formData.get("customizationNote")` is simply null for
 * it and this resolves to `undefined`, byte-identical to this action's
 * pre-personalization behavior.
 */
export async function addToCartAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  const skuId = String(formData.get("skuId"));
  const quantity = Number(formData.get("quantity") ?? 1);
  const customizationNoteRaw = formData.get("customizationNote");
  const customizationNote =
    typeof customizationNoteRaw === "string" && customizationNoteRaw.trim().length > 0
      ? customizationNoteRaw.trim()
      : undefined;
  const cartId = await getOrCreateCartId(demoSlug);
  const { cart, catalog } = await getServicesForDemo(demoSlug);
  try {
    await cart.addItem(cartId, skuId, quantity, customizationNote);
  } catch (err) {
    // Outside its sale window: back to the product, which shows when it opens or that it ended.
    if (err instanceof SkuNotOnSaleError) {
      const sku = await catalog.getSku(skuId);
      const product = sku ? await catalog.getProduct(sku.productId) : null;
      if (product) redirect(`/demo/${demoSlug}/products/${product.slug}?notice=${err.state === "upcoming" ? "not-yet-on-sale" : "sale-ended"}`);
    }
    throw err;
  }
  revalidatePath(`/demo/${demoSlug}/cart`);
}

/**
 * The multi-SKU sibling of addToCartAction -- "add a bundle tier to cart" is
 * app-layer orchestration, not a new cart capability (see
 * design-discussion.md §3). Resolves the tier's skuIds via the bundles
 * service, then calls cart's existing addItem once per constituent SKU at
 * quantity 1 (a tier selection is "one of this configuration," not a
 * quantity control -- see bundle-02's design_decisions). Submitting the same
 * tier twice naturally yields quantity 2 per SKU via addItem's existing
 * same-skuId-merges-quantity behavior -- no special dedup logic needed here.
 *
 * commerce-gap-audit-3 finding #13 (see
 * .pHive/epics/commerce-gap-audit-3/docs/bundle-variant-resolution-design.md):
 * before adding, each of the tier's skuIds is passed through
 * `resolveTierCartSkuIds` against the PDP's own `activeProductId`/
 * `activeSkuId` hidden fields (bundle-tier-selector.tsx) -- a skuId is only
 * ever swapped for the shopper's live variant pick when it belongs to the
 * exact product being viewed AND that product genuinely has 2+ real SKUs.
 * Every other skuId in the tier (a different, non-selectable product) is
 * added exactly as authored. `catalog` structurally satisfies
 * resolveTierCartSkuIds' narrow TierSkuVariantLookup shape (getSku +
 * listSkusByProduct) already -- no adapter object needed, same pattern as
 * `skuLookup: catalog` in services.ts.
 */
export async function addBundleTierToCartAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  const bundleId = String(formData.get("bundleId"));
  const tierId = String(formData.get("tierId"));
  const activeProductId = formData.get("activeProductId");
  const activeSkuId = formData.get("activeSkuId");
  const cartId = await getOrCreateCartId(demoSlug);
  const { bundles, cart, catalog } = await getServicesForDemo(demoSlug);

  const bundle = await bundles.getBundle(bundleId);
  const tier = bundle?.tiers.find((t) => t.id === tierId);
  if (!tier) throw new Error(`No such bundle tier: ${bundleId}/${tierId}`);

  const activeSelection =
    typeof activeProductId === "string" && activeProductId && typeof activeSkuId === "string" && activeSkuId
      ? { productId: activeProductId, skuId: activeSkuId }
      : undefined;
  const skuIds = await resolveTierCartSkuIds(tier, activeSelection, catalog);

  for (const skuId of skuIds) {
    await cart.addItem(cartId, skuId, 1);
  }
  revalidatePath(`/demo/${demoSlug}/cart`);
}

/**
 * design-system-v2-02: packages/cart's updateQuantity/removeItem were
 * already real, tested CartService methods (see packages/cart/src/
 * service.ts) with no app-layer server action wired to them yet -- the
 * cart page only ever exposed addToCartAction (from the PDP), applyCoupon,
 * and startCheckout. This story's 3 new cart templates need real
 * quantity-update/remove-line controls (per its acceptance criteria), so
 * these two actions expose the existing service methods following the
 * exact same convention as every other action in this file (requireDemoSlug
 * first, then a single service call, then revalidatePath). quantity <= 0 is
 * intentionally allowed through to updateQuantity() itself, which already
 * treats that as "remove the line" (see that method's own doc comment) --
 * no extra validation duplicated here.
 */
export async function updateCartItemQuantityAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  const skuId = String(formData.get("skuId"));
  const quantity = Number(formData.get("quantity") ?? 1);
  const lineId = formData.get("lineId");
  const cartId = await readCartId(demoSlug);
  if (!cartId) throw new Error("Cannot update quantity -- no cart exists yet.");
  const { cart } = await getServicesForDemo(demoSlug);
  await cart.updateQuantity(cartId, skuId, quantity, typeof lineId === "string" && lineId ? lineId : undefined);
  revalidatePath(`/demo/${demoSlug}/cart`);
}

export async function removeCartItemAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  const skuId = String(formData.get("skuId"));
  const cartId = await readCartId(demoSlug);
  if (!cartId) throw new Error("Cannot remove item -- no cart exists yet.");
  const lineId = formData.get("lineId");
  const { cart } = await getServicesForDemo(demoSlug);
  await cart.removeItem(cartId, skuId, typeof lineId === "string" && lineId ? lineId : undefined);
  revalidatePath(`/demo/${demoSlug}/cart`);
}

export async function applyCouponAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  const code = String(formData.get("code") ?? "").trim();
  await setCouponCode(demoSlug, code);
  revalidatePath(`/demo/${demoSlug}/cart`);
}

export async function startCheckoutAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  const cartId = await readCartId(demoSlug);
  if (!cartId) throw new Error("Cannot check out -- no cart exists yet.");

  const customerId = await getOrCreateCustomerId(demoSlug);
  const couponCode = await readCouponCode(demoSlug);
  const { checkout, confirmSandboxPayment, cart } = await getServicesForDemo(demoSlug);
  const cartLines = (await cart.getCart(cartId))?.items ?? [];
  const idempotencyKey = checkoutKey(cartId, [couponCode ?? "", ...cartLines.map((item) => `${item.skuId}x${item.quantity}:${item.lineId ?? ""}:${item.customizationNote ?? ""}`)]);
  // The sandbox never reports an expired session, so unpaid demo orders would hold
  // stock forever. Release anything left unpaid for an hour (Stripe's own expiry
  // handles this when a real key is set).
  if (confirmSandboxPayment) await checkout.expireUnpaidOrders({ olderThanMinutes: 60 });
  // Stripe requires an absolute successUrl/cancelUrl, not a relative path --
  // resolveAppOrigin() (see this file's top) is this app's own "public
  // origin" resolution, reused here rather than re-hardcoding localhost.
  const origin = resolveAppOrigin();
  const result = await checkout.startCheckout({
    cartId,
    // A repeat click on the same cart reuses its order and payment page; a changed
    // cart or coupon starts a fresh one, so the shopper never pays for an older
    // version of the cart (keyed on the cart id alone, they would).
    idempotencyKey,
    customerId,
    couponCode,
    // Structured fields added for dp-01 (epic 82). Judgment call, documented
    // here rather than building a real address form: this demo checkout has
    // no shipping form at all today -- startCheckoutAction already hardcoded
    // a stub shopper (no name/email/address inputs exist in cart-standard.tsx
    // either) -- so this is a type-only change for this story, not a UI one.
    // The stub is populated with structured values anyway (zero cost, same
    // hardcode shape as before) so this call site exercises the real fields
    // end to end rather than leaving them perpetually unpopulated here.
    shippingInfo: {
      name: "Demo Shopper",
      email: "demo@example.com",
      address: "1 Main St, Springfield, IL 62704, US",
      street1: "1 Main St",
      city: "Springfield",
      stateCode: "IL",
      postalCode: "62704",
      countryCode: "US",
    },
    // Minimal demo simplification: a static confirmation page rather than a
    // dynamic /order/[id] redirect (which would need the order id embedded
    // before Stripe returns control -- a real deployment resolves this via
    // Stripe's {CHECKOUT_SESSION_ID} URL placeholder + a session-id lookup,
    // out of scope for this reference proof). /order/[id] still exists as a
    // standalone lookup page.
    successUrl: `${origin}/demo/${demoSlug}/order/confirmed`,
    cancelUrl: `${origin}/demo/${demoSlug}/cart`,
  });

  redirect(result.redirectUrl);
}

/**
 * The dev-default admin sign-in flow -- the piece that was missing entirely
 * before this fix. app/demo/[demoSlug]/admin/layout.tsx redirects an
 * unauthenticated visit to /sign-in, but until now nothing ever SET the
 * ADMIN_DEV_SESSION_COOKIE that packages/admin-auth's default adapter reads
 * -- every prior epic's live-verification that "authenticated as dev-owner"
 * did so by crafting the cookie directly in test code, never through a real
 * page. Only meaningful when CLERK_SECRET_KEY is unset (the dev-default
 * path); when Clerk is configured, middleware.ts's auth.protect() redirects
 * to Clerk's own hosted sign-in before this page is ever reached at all.
 * Per default-adapter.ts's own documented design, the cookie's value IS the
 * password itself, verified via verifyDevPassword() on every read -- this
 * action doesn't change that model, only supplies the missing UI to set it.
 */
export async function signInDevAction(formData: FormData): Promise<void> {
  const password = String(formData.get("password") ?? "");
  const redirectUrl = String(formData.get("redirect_url") ?? "/");

  // Either password authenticates -- default-adapter.ts's own
  // getCurrentSession() re-checks owner-then-viewer on every read (the
  // cookie stores the raw password itself, verified fresh each time), so
  // this action only needs to confirm ONE of the two is valid before
  // setting the cookie; which role that resolves to is decided there, not
  // here.
  if (!verifyDevPassword(password) && !verifyDevViewerPassword(password)) {
    redirect(`/sign-in?error=1&redirect_url=${encodeURIComponent(redirectUrl)}`);
  }

  const cookieStore = await cookies();
  cookieStore.set(ADMIN_DEV_SESSION_COOKIE, password, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 8, // 8 hours -- a real session-length default, not indefinite.
  });

  redirect(redirectUrl);
}

export async function setThemeAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  const theme = String(formData.get("theme"));
  const cookieStore = await cookies();
  cookieStore.set(themeCookieName(demoSlug), theme, { sameSite: "lax", path: "/" });
  // demo-routing-05: app/demo/[demoSlug]/layout.tsx (the layout that
  // actually renders <ThemeSwitcher/> and reads the theme cookie) now
  // exists and is scoped to exactly this path, so this revalidates that
  // demo's own layout only -- it never touches the other demo's layout or
  // the demo-agnostic landing page's layout (app/(landing)/layout.tsx),
  // which don't read this cookie at all.
  revalidatePath(`/demo/${demoSlug}`, "layout");
}

/**
 * scc-04 (content-layout dashboard): the per-page-type sibling of
 * applyThemeAction/setThemeAction above -- those two mutate a WHOLE theme
 * bundle (tokens + every page type's template) via a cookie; this calls
 * ThemingService.setDefaultTemplate for JUST one page type, additive on top
 * of the whole-bundle picker (never replacing it). See
 * lib/resolve-page-template.ts's own doc comment for exactly how the two
 * compose at render time: this per-page-type pick wins over the active
 * bundle's own pick for that one page type, but a page type with no admin
 * override still follows the active bundle exactly as before this story.
 * Mutates the demo's own memoized ThemingService singleton (servicesByDemo
 * in lib/services.ts), so it persists across requests, same as every other
 * admin mutation in this file -- no separate persistence layer needed.
 * `templateKey` is validated against `theming.listTemplates(pageType)`
 * (not just any string) so a malformed/stale form submission can't silently
 * set a dangling template key nothing ever renders.
 */
export async function setPageTemplateAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");

  const pageType = String(formData.get("pageType") ?? "").trim();
  if (!CONTENT_LAYOUT_PAGE_TYPES.some((row) => row.pageType === pageType)) {
    throw new Error(`Invalid page type: ${JSON.stringify(pageType)}`);
  }

  const { theming } = await getServicesForDemo(demoSlug);
  const templateKey = String(formData.get("templateKey") ?? "").trim();
  const validKeys = theming.listTemplates(pageType).map((t) => t.key);
  if (!validKeys.includes(templateKey)) {
    throw new Error(`Invalid template key ${JSON.stringify(templateKey)} for page type ${JSON.stringify(pageType)}.`);
  }

  theming.setDefaultTemplate(pageType, templateKey);
  // A page-type template change ripples across every page of that type
  // (every category page, every PDP, the whole nav chrome, ...) -- same
  // broad "whole demo layout" revalidation setThemeAction/
  // resetDemoDataAction already use for a similarly cross-cutting change.
  revalidatePath(`/demo/${demoSlug}`, "layout");
  revalidatePath(`/demo/${demoSlug}/admin/content-layout`);
}

/**
 * sandbox-checkout epic: the landing page's theme gallery reuses this
 * instead of setThemeAction above -- setThemeAction stays on whatever page
 * it was submitted from (theme-switcher.tsx auto-submits from inside a demo
 * page and expects to stay there), while a "preview this theme" link on the
 * demo-agnostic landing page needs to both set the cookie AND actually
 * navigate into that demo. Same cookie write as setThemeAction, plus a
 * redirect; kept as a separate action rather than an optional param on
 * setThemeAction so neither caller has to reason about a conditional
 * redirect.
 */
export async function applyThemeAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  const theme = String(formData.get("theme"));
  const cookieStore = await cookies();
  cookieStore.set(themeCookieName(demoSlug), theme, { sameSite: "lax", path: "/" });
  redirect(`/demo/${demoSlug}`);
}

/**
 * sandbox-checkout epic: the server action `/demo/[demoSlug]/checkout/
 * sandbox`'s own "Pay" form submits to -- the sandbox-mode equivalent of a
 * verified Stripe webhook completing a real payment (see
 * packages/payments/src/sandbox-adapter.ts's doc comment). `successUrl` is
 * round-tripped through that page's own URL query string (originally built
 * by resolveAppOrigin() + `/demo/${demoSlug}/order/confirmed` in
 * startCheckoutAction above), which a shopper's browser could in principle
 * tamper with before this action runs -- checked against resolveAppOrigin()
 * before redirecting so this can never become an open redirect to an
 * arbitrary external host.
 */
export async function confirmSandboxCheckoutAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  const sessionId = String(formData.get("session") ?? "");
  const successUrl = String(formData.get("successUrl") ?? "");
  if (!sessionId) throw new Error("Missing sandbox checkout session id.");
  if (!successUrl.startsWith(resolveAppOrigin())) {
    throw new Error("Refusing to redirect to an untrusted successUrl.");
  }

  const { confirmSandboxPayment } = await getServicesForDemo(demoSlug);
  if (!confirmSandboxPayment) {
    throw new Error(
      "Sandbox checkout is not active for this deployment -- a real STRIPE_SECRET_KEY is configured, so " +
        "checkout should have gone through real Stripe Checkout instead of this page.",
    );
  }

  await confirmSandboxPayment(sessionId);
  redirect(successUrl);
}

/** Parses the promotions admin form fields shared by create and update. */
function parsePromotionFormData(formData: FormData): CreatePromotionInput {
  const code = String(formData.get("code") ?? "").trim();
  const targetSkuIds = String(formData.get("targetSkuIds") ?? "")
    .split(",")
    .map((skuId) => skuId.trim())
    .filter((skuId) => skuId.length > 0);
  const minCartAmount = String(formData.get("minCartAmount") ?? "").trim();
  const startsAt = String(formData.get("startsAt") ?? "").trim();
  const endsAt = String(formData.get("endsAt") ?? "").trim();
  const usageLimit = String(formData.get("usageLimit") ?? "").trim();
  const status = String(formData.get("status") ?? "active");

  return {
    code: code.length > 0 ? code : null,
    kind: formData.get("kind") === "fixed" ? "fixed" : "percentage",
    scope: formData.get("scope") === "product" ? "product" : "cart",
    value: Number(formData.get("value") ?? 0),
    currency: String(formData.get("currency") ?? "USD"),
    targetSkuIds,
    minCartAmount: minCartAmount.length > 0 ? { amount: Number(minCartAmount), currency: String(formData.get("currency") ?? "USD") } : null,
    startsAt: startsAt.length > 0 ? new Date(startsAt).toISOString() : null,
    endsAt: endsAt.length > 0 ? new Date(endsAt).toISOString() : null,
    usageLimit: usageLimit.length > 0 ? Number(usageLimit) : null,
    status: status === "inactive" ? "inactive" : "active",
  };
}

export async function createPromotionAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const { promotions } = await getServicesForDemo(demoSlug);
  // commerce-gap-audit-3: stamp this promotion with the demo it was created
  // from -- without this, an admin-authored coupon code would be
  // redeemable at every demo's checkout (see Promotion.demoSlug's doc
  // comment).
  await promotions.createPromotion({ ...parsePromotionFormData(formData), demoSlug });
  revalidatePath(`/demo/${demoSlug}/admin/promotions`);
  redirect(`/demo/${demoSlug}/admin/promotions`);
}

export async function updatePromotionAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { promotions } = await getServicesForDemo(demoSlug);
  const updated = await promotions.updatePromotion(id, parsePromotionFormData(formData));
  if (!updated) throw new Error(`No such promotion: ${id}`);
  revalidatePath(`/demo/${demoSlug}/admin/promotions`);
  redirect(`/demo/${demoSlug}/admin/promotions`);
}

export async function deactivatePromotionAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { promotions } = await getServicesForDemo(demoSlug);
  await promotions.deactivatePromotion(id);
  revalidatePath(`/demo/${demoSlug}/admin/promotions`);
}

/** Matches BundleFormFields' fixed number of tier slots. */
const BUNDLE_TIER_SLOTS = 5;

/**
 * Parses the bundles admin form's fixed, indexed tier slots (tier_0_label/
 * tier_0_skuIds/tier_0_id, tier_1_..., ...) shared by create and update. A
 * slot with a blank label AND blank skuIds is treated as unused and omitted
 * from the result -- see BundleFormFields' doc comment. skuIds is a single
 * comma-or-newline-separated textarea per tier. Each included tier keeps its
 * existing id (from the hidden tier_N_id field, edit forms only) or gets a
 * freshly generated one (create forms, or a genuinely new slot on an edit).
 */
function parseBundleFormData(formData: FormData): CreateBundleInput {
  const tiers: BundleTier[] = [];
  for (let i = 0; i < BUNDLE_TIER_SLOTS; i++) {
    const label = String(formData.get(`tier_${i}_label`) ?? "").trim();
    const skuIds = String(formData.get(`tier_${i}_skuIds`) ?? "")
      .split(/[,\n]/)
      .map((skuId) => skuId.trim())
      .filter((skuId) => skuId.length > 0);
    if (label.length === 0 && skuIds.length === 0) continue;
    const existingId = String(formData.get(`tier_${i}_id`) ?? "").trim();
    tiers.push({ id: existingId.length > 0 ? existingId : randomUUID(), label, skuIds });
  }

  const status = String(formData.get("status") ?? "active");

  return {
    productId: String(formData.get("productId") ?? "").trim(),
    title: String(formData.get("title") ?? "").trim(),
    tiers,
    status: status === "inactive" ? "inactive" : "active",
  };
}

export async function createBundleAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const { bundles } = await getServicesForDemo(demoSlug);
  await bundles.createBundle(parseBundleFormData(formData));
  revalidatePath(`/demo/${demoSlug}/admin/bundles`);
  redirect(`/demo/${demoSlug}/admin/bundles`);
}

export async function updateBundleAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { bundles } = await getServicesForDemo(demoSlug);
  const updated = await bundles.updateBundle(id, parseBundleFormData(formData));
  if (!updated) throw new Error(`No such bundle: ${id}`);
  revalidatePath(`/demo/${demoSlug}/admin/bundles`);
  redirect(`/demo/${demoSlug}/admin/bundles`);
}

export async function deactivateBundleAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { bundles } = await getServicesForDemo(demoSlug);
  await bundles.deactivateBundle(id);
  revalidatePath(`/demo/${demoSlug}/admin/bundles`);
}

/**
 * pc-03: the "admin combination rules" half of the product-configurator
 * epic's original ask -- lets an admin add a new SKU combination to an
 * existing product's real SKU matrix. Renders one `attr_<key>` text input
 * per the product's own real identifyingAttributeKeys (see the SKU-matrix
 * page component, which reads those keys off the real product and builds
 * the form), so this parses exactly the keys that product actually declares
 * -- never a hardcoded color/size pair, since a non-apparel product may use
 * entirely different keys (see core schema's own IdentifyingAttribute doc
 * comment).
 *
 * Deliberately calls catalog.generateSkus directly rather than
 * reimplementing any of its validation -- generateSkus already throws
 * InvalidIdentifyingAttributesError when the submitted key set doesn't
 * exactly match the product's identifyingAttributeKeys (missing or
 * unexpected key), and this action's own job is only to surface that as a
 * legible admin-facing message instead of an unhandled 500: caught here and
 * redirected back to the SKU-matrix page with `?error=<message>` in the
 * query string (the page reads it via searchParams and renders it), the
 * simplest form-plus-redirect mechanism consistent with this file's
 * existing "plain HTML form -> server action -> redirect" convention (no
 * new state/flash-message library introduced for this one case).
 *
 * valuesByKey is built from whichever `attr_*` fields the submission
 * actually contains, NOT normalized against product.identifyingAttributeKeys
 * first -- genuinely forwarding whatever key set was submitted is what lets
 * generateSkus's own missing/unexpected-key check ever actually fire here
 * (confirmed live: an earlier version of this action derived the key set
 * from product.identifyingAttributeKeys directly, which made a real
 * key-mismatch structurally unreachable through this form -- every
 * submission trivially "matched" by construction). The rendered form always
 * emits exactly the right `attr_<key>` fields for a normal admin (see the
 * SKU-matrix page component), so a real mismatch here only ever comes from
 * a tampered/stale submission -- exactly the case InvalidIdentifyingAttributesError
 * exists to catch, never reachable in this app's own honest UI flow.
 *
 * Initial stock is optional -- catalog.sku.created already zero-initializes
 * stock via the inventory subscriber (same as every seed call site, see
 * lib/seed.ts), so a blank "stock" field simply leaves the new SKU at 0,
 * exactly like a freshly seeded one; a real value calls inventory.setStock
 * directly afterward, same "generateSkus then setStock" two-step already
 * used by lib/seed.ts's own DEMO_MULTI_AXIS_VARIANT_PRODUCTS loop.
 */
export async function generateSkuComboAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const productId = String(formData.get("productId") ?? "").trim();
  const { catalog, inventory } = await getServicesForDemo(demoSlug);

  const product = await catalog.getProduct(productId);
  if (!product) throw new Error(`No such product: ${productId}`);

  const valuesByKey: Record<string, AttributeValue[]> = {};
  for (const [name, value] of formData.entries()) {
    if (!name.startsWith("attr_")) continue;
    valuesByKey[name.slice("attr_".length)] = [String(value).trim()];
  }
  const price: Money = {
    amount: Number(formData.get("price") ?? 0),
    currency: String(formData.get("currency") ?? "USD").trim() || "USD",
  };
  const stockRaw = String(formData.get("stock") ?? "").trim();

  const matrixPath = `/demo/${demoSlug}/admin/products/${productId}/skus`;

  let created;
  try {
    created = await catalog.generateSkus(productId, valuesByKey, price);
  } catch (err) {
    const message =
      err instanceof InvalidIdentifyingAttributesError || err instanceof Error ? err.message : String(err);
    redirect(`${matrixPath}?error=${encodeURIComponent(message)}`);
  }

  if (stockRaw.length > 0 && created) {
    const stock = Number(stockRaw);
    for (const sku of created) {
      await inventory.setStock(sku.id, stock);
    }
  }

  revalidatePath(matrixPath);
  redirect(matrixPath);
}

/**
 * Parses the recommendations admin form fields shared by create and update.
 * targetProductIds is a single comma-or-newline-separated textarea, same
 * splitting convention as a bundle tier's skuIds field (see
 * parseBundleFormData above).
 */
function parseRecommendationRuleFormData(formData: FormData): CreateRuleInput {
  const targetProductIds = String(formData.get("targetProductIds") ?? "")
    .split(/[,\n]/)
    .map((productId) => productId.trim())
    .filter((productId) => productId.length > 0);

  const placement = formData.get("placement");
  const status = String(formData.get("status") ?? "active");

  return {
    sourceProductId: String(formData.get("sourceProductId") ?? "").trim(),
    label: String(formData.get("label") ?? "").trim(),
    placement: placement === "pdp" || placement === "cart" ? placement : "both",
    targetProductIds,
    status: status === "inactive" ? "inactive" : "active",
  };
}

export async function createRecommendationRuleAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const { recommendations } = await getServicesForDemo(demoSlug);
  await recommendations.createRule(parseRecommendationRuleFormData(formData));
  revalidatePath(`/demo/${demoSlug}/admin/recommendations`);
  redirect(`/demo/${demoSlug}/admin/recommendations`);
}

export async function updateRecommendationRuleAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { recommendations } = await getServicesForDemo(demoSlug);
  const updated = await recommendations.updateRule(id, parseRecommendationRuleFormData(formData));
  if (!updated) throw new Error(`No such recommendation rule: ${id}`);
  revalidatePath(`/demo/${demoSlug}/admin/recommendations`);
  redirect(`/demo/${demoSlug}/admin/recommendations`);
}

export async function deactivateRecommendationRuleAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { recommendations } = await getServicesForDemo(demoSlug);
  await recommendations.deactivateRule(id);
  revalidatePath(`/demo/${demoSlug}/admin/recommendations`);
}

/** Matches CampaignFormFields' fixed number of creative slots. */
const CAMPAIGN_CREATIVE_SLOTS = 5;

/**
 * Parses the advertising admin form's fixed, indexed creative slots
 * (creative_0_headline/creative_0_body/creative_0_imageUrl/
 * creative_0_linkHref/creative_0_weight/creative_0_id, creative_1_..., ...)
 * shared by create and update -- mirrors parseBundleFormData's tier-slot
 * convention. A slot with a blank headline, body, AND linkHref is treated as
 * unused and omitted from the result. Each included creative keeps its
 * existing id (from the hidden creative_N_id field, edit forms only) or gets
 * a freshly generated one (create forms, or a genuinely new slot on an
 * edit) -- creative ids are caller-supplied per the advertising package's
 * CreateCampaignInput.
 */
function parseCampaignFormData(formData: FormData): CreateCampaignInput {
  const creatives: Array<Omit<Creative, "weight"> & { weight?: number }> = [];
  for (let i = 0; i < CAMPAIGN_CREATIVE_SLOTS; i++) {
    const headline = String(formData.get(`creative_${i}_headline`) ?? "").trim();
    const body = String(formData.get(`creative_${i}_body`) ?? "").trim();
    const linkHref = String(formData.get(`creative_${i}_linkHref`) ?? "").trim();
    if (headline.length === 0 && body.length === 0 && linkHref.length === 0) continue;

    const imageUrl = String(formData.get(`creative_${i}_imageUrl`) ?? "").trim();
    const weight = String(formData.get(`creative_${i}_weight`) ?? "").trim();
    const existingId = String(formData.get(`creative_${i}_id`) ?? "").trim();

    creatives.push({
      id: existingId.length > 0 ? existingId : randomUUID(),
      headline,
      body,
      imageUrl: imageUrl.length > 0 ? imageUrl : null,
      linkHref,
      weight: weight.length > 0 ? Number(weight) : undefined,
    });
  }

  const serviceAreaId = String(formData.get("serviceAreaId") ?? "").trim();
  const pageSlug = String(formData.get("pageSlug") ?? "").trim();
  const startsAt = String(formData.get("startsAt") ?? "").trim();
  const endsAt = String(formData.get("endsAt") ?? "").trim();
  const status = String(formData.get("status") ?? "active");

  return {
    name: String(formData.get("name") ?? "").trim(),
    startsAt: startsAt.length > 0 ? new Date(startsAt).toISOString() : null,
    endsAt: endsAt.length > 0 ? new Date(endsAt).toISOString() : null,
    targeting: {
      serviceAreaId: serviceAreaId.length > 0 ? serviceAreaId : null,
      pageSlug: pageSlug.length > 0 ? pageSlug : null,
    },
    creatives,
    status: status === "inactive" ? "inactive" : "active",
  };
}

export async function createCampaignAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const { advertising } = await getServicesForDemo(demoSlug);
  // commerce-gap-audit-3: stamp this campaign with the demo it was created
  // from -- without this, an admin-authored campaign would render on every
  // demo's ad slots (see Campaign.demoSlug's doc comment).
  await advertising.createCampaign({ ...parseCampaignFormData(formData), demoSlug });
  revalidatePath(`/demo/${demoSlug}/admin/advertising`);
  redirect(`/demo/${demoSlug}/admin/advertising`);
}

export async function updateCampaignAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { advertising } = await getServicesForDemo(demoSlug);
  const updated = await advertising.updateCampaign(id, parseCampaignFormData(formData));
  if (!updated) throw new Error(`No such campaign: ${id}`);
  revalidatePath(`/demo/${demoSlug}/admin/advertising`);
  redirect(`/demo/${demoSlug}/admin/advertising`);
}

export async function deactivateCampaignAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { advertising } = await getServicesForDemo(demoSlug);
  await advertising.deactivateCampaign(id);
  revalidatePath(`/demo/${demoSlug}/admin/advertising`);
}

/** The three AdminRole values a role-change form is allowed to submit. Kept local, mirroring adapter-clerk's own VALID_ROLES convention. */
const VALID_ADMIN_ROLES: readonly AdminRole[] = ["owner", "admin", "viewer"];

/**
 * admin-auth-04: the one admin UI in this epic gated to "owner" only, not
 * "admin or owner" like every other mutation action above -- this is the
 * SECOND of two independent owner-only gates (see app/admin/settings/
 * users/page.tsx's own render-time getCurrentSession() check), so a
 * non-owner session is refused here even if the page-level check were
 * somehow bypassed. Calls requireAdminPermission with action="manage_users"
 * (not "mutate"), which hasPermission only ever grants to "owner" -- see
 * packages/admin-auth/src/permissions.ts.
 */
export async function updateAdminUserRoleAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "manage_users");

  const userId = String(formData.get("userId") ?? "").trim();
  const role = formData.get("role");
  if (!(typeof role === "string" && (VALID_ADMIN_ROLES as readonly string[]).includes(role))) {
    throw new Error(`Invalid role: ${String(role)}`);
  }

  const { adminAuth } = await getServicesForDemo(demoSlug);
  await adminAuth.setAdminUserRole(userId, role as AdminRole);
  revalidatePath(`/demo/${demoSlug}/admin/settings/users`);
}

/** Matches CmsSectionFields' fixed number of section slots. */
const CMS_SECTION_SLOTS = 6;

/** The non-"marketing" PageType values -- marketing pages go through createMarketingPageAction instead (see design-discussion.md §3). */
const CMS_PAGE_TYPES: readonly PageType[] = ["home", "category", "search", "pdp", "location"];

/** Matches CmsSectionFields' `fieldInputName` helper exactly -- must stay in sync with that component's field input `name`s. */
function cmsFieldInputName(slotIndex: number, key: string): string {
  return `section_${slotIndex}_field_${key}`;
}

/**
 * scc-02's ComponentFieldSchema has no separate "this text field is really a
 * list" flag by design (see packages/cms/src/types.ts's own doc comment) --
 * every field whose real grounded usage is a list (see component-registry.ts's
 * fields[]) documents that in its own helpText with the word "array"
 * (categorySlugs/productIds/servicesOffered all do; scalar fields like
 * headline/subheadline/hours/blurb never do). Mirrored exactly from
 * CmsSectionFields.tsx's own isListTextField -- both sides of this form must
 * agree on which fields are comma/newline-separated lists.
 */
function isListTextField(field: ComponentFieldSchema): boolean {
  return (field.kind === "text" || field.kind === "richtext") && !!field.helpText && /array/i.test(field.helpText);
}

/**
 * Reads one field's typed input(s) out of `formData` for the given slot,
 * per scc-02's ComponentFieldSchema `kind` -- returns `undefined` when the
 * field should be omitted from the resulting config object entirely (a
 * blank/empty optional field), matching how a careful raw-JSON author would
 * simply leave an unused key out. Booleans and required-but-typed-empty
 * numbers are the only kinds that can legitimately resolve to a defined
 * "empty" value (false / not provided) rather than being omitted.
 */
function parseCmsFieldValue(formData: FormData, slotIndex: number, field: ComponentFieldSchema): unknown {
  const name = cmsFieldInputName(slotIndex, field.key);
  switch (field.kind) {
    case "boolean":
      // Checkbox: present in FormData only when checked.
      return formData.get(name) != null;

    case "number": {
      const raw = String(formData.get(name) ?? "").trim();
      if (raw.length === 0) return undefined;
      const num = Number(raw);
      return Number.isNaN(num) ? undefined : num;
    }

    case "categoryRef":
    case "productRef": {
      // Real, grounded usage (component-registry.ts's fields[]): every
      // categoryRef/productRef field here is an ARRAY of references
      // (categorySlugs/productIds), never a single one -- the <select
      // multiple> this pairs with (CmsSectionFields.tsx) submits one
      // FormData entry per chosen option under this same name.
      const values = formData
        .getAll(name)
        .map((v) => String(v).trim())
        .filter((v) => v.length > 0);
      return values.length > 0 ? values : undefined;
    }

    case "text":
    case "richtext":
    case "image":
    default: {
      const raw = String(formData.get(name) ?? "");
      if (isListTextField(field)) {
        const values = raw
          .split(/[,\n]/)
          .map((v) => v.trim())
          .filter((v) => v.length > 0);
        return values.length > 0 ? values : undefined;
      }
      const trimmed = raw.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }
  }
}

/**
 * Parses the CMS admin forms' fixed, indexed section slots (
 * section_0_componentType, section_0_field_<key>, section_1_..., ...)
 * shared by the new-page, new-marketing-page, and edit forms -- mirrors
 * parseBundleFormData's tier-slot convention. A slot with a blank
 * componentType is treated as unused and omitted from the result.
 *
 * scc-03: replaces the old whole-slot raw-JSON textarea/JSON.parse with
 * real per-field parsing driven by scc-02's ComponentFieldSchema
 * (`componentTypes`, from `cms.components.list()`) -- each slot's
 * componentType looks up that type's `fields[]` and reads one named input
 * per field (see CmsSectionFields.tsx, which renders those same names),
 * reassembling `config` from them. A componentType with no matching
 * definition (shouldn't happen -- the <select> is populated from this same
 * `componentTypes` list) or an empty `fields[]` (ad-slot, deliberately)
 * simply yields `config: {}`, the same shape the old raw-JSON editor
 * produced for that case.
 */
function parseCmsSectionFormData(formData: FormData, componentTypes: ComponentDefinition[]): ComponentInstance[] {
  const sections: ComponentInstance[] = [];
  for (let i = 0; i < CMS_SECTION_SLOTS; i++) {
    const componentType = String(formData.get(`section_${i}_componentType`) ?? "").trim();
    if (componentType.length === 0) continue;

    const definition = componentTypes.find((def) => def.type === componentType);
    const fields = definition?.fields ?? [];
    const config: Record<string, unknown> = {};
    for (const field of fields) {
      const value = parseCmsFieldValue(formData, i, field);
      if (value !== undefined) config[field.key] = value;
    }
    sections.push({ componentType, config });
  }
  return sections;
}

function parseCmsPageType(formData: FormData): PageType {
  const pageType = formData.get("pageType");
  if (typeof pageType === "string" && (CMS_PAGE_TYPES as readonly string[]).includes(pageType)) {
    return pageType as PageType;
  }
  throw new Error(`Invalid page type: ${String(pageType)}`);
}

export async function createCmsPageAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");

  const pageType = parseCmsPageType(formData);
  const slug = String(formData.get("slug") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();

  const { cms } = await getServicesForDemo(demoSlug);
  const sections = parseCmsSectionFormData(formData, cms.components.list());
  await cms.createPage({ pageType, slug, title, sections, demoSlug });
  revalidatePath(`/demo/${demoSlug}/admin/cms`);
  redirect(`/demo/${demoSlug}/admin/cms`);
}

export async function createMarketingPageAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");

  const slug = String(formData.get("slug") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const campaignName = String(formData.get("campaignName") ?? "").trim();
  const startDate = String(formData.get("startDate") ?? "").trim();
  const endDate = String(formData.get("endDate") ?? "").trim();
  const productIds = String(formData.get("productIds") ?? "")
    .split(",")
    .map((productId) => productId.trim())
    .filter((productId) => productId.length > 0);

  const { cms } = await getServicesForDemo(demoSlug);
  const sections = parseCmsSectionFormData(formData, cms.components.list());
  await cms.createMarketingPage({
    slug,
    title,
    sections,
    campaignName,
    startDate,
    endDate: endDate.length > 0 ? endDate : null,
    productIds,
    demoSlug,
  });
  revalidatePath(`/demo/${demoSlug}/admin/cms`);
  redirect(`/demo/${demoSlug}/admin/cms`);
}

/** pageType and slug are intentionally not accepted here -- CmsService.updatePage's own type signature only accepts a title/sections patch (see packages/cms/src/service.ts). */
export async function updateCmsPageAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");

  const id = String(formData.get("id") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();

  const { cms } = await getServicesForDemo(demoSlug);
  const sections = parseCmsSectionFormData(formData, cms.components.list());
  await cms.updatePage(id, { title, sections });
  revalidatePath(`/demo/${demoSlug}/admin/cms`);
  redirect(`/demo/${demoSlug}/admin/cms`);
}

export async function publishCmsPageAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");

  const id = String(formData.get("id") ?? "").trim();

  const { cms } = await getServicesForDemo(demoSlug);
  await cms.publishPage(id);
  revalidatePath(`/demo/${demoSlug}/admin/cms`);
}

/**
 * fulfillment-02: routes and submits a whole order's lines to their
 * configured fulfillment provider (defaulting to "manual" -- see
 * @mercatus-liber/fulfillment's FulfillmentRoutingRepository), via
 * FulfillmentService.submitOrder (packages/fulfillment/src/service.ts).
 * Guarded like every other admin mutation.
 *
 * The manual adapter's submitOrder has no dedup logic of its own -- it
 * blindly appends a fresh FulfillmentLineRecord per line on every call (see
 * manual-adapter.ts) -- so this action checks listForOrder first and is a
 * no-op when this order already has at least one record, rather than
 * risking duplicate records from a double form submission or a repeat
 * click on the extended orders admin page.
 */
export async function submitOrderForFulfillmentAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const orderId = String(formData.get("orderId") ?? "").trim();

  const { fulfillment } = await getServicesForDemo(demoSlug);
  const existing = await fulfillment.listForOrder(orderId);
  if (existing.length === 0) {
    await fulfillment.submitOrder(orderId);
  }
  revalidatePath(`/demo/${demoSlug}/admin/orders`);
}

/**
 * fulfillment-02: the operator-driven "mark shipped by hand" action for one
 * order line -- delegates to FulfillmentService.markLineShipped, which
 * itself delegates to the line's routed provider's adapter (only the manual
 * adapter supports this today; a future webhook-driven provider updates
 * status via handleWebhookEvent instead of this action -- see service.ts's
 * ManualStatusUpdateNotSupportedError). trackingNumber/trackingUrl are both
 * optional free-text fields, same blank-input-means-omit convention as
 * every other optional text field parsed in this file (e.g.
 * parsePromotionFormData's minCartAmount above). Guarded like every other
 * admin mutation.
 */
export async function markFulfillmentLineShippedAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const orderId = String(formData.get("orderId") ?? "").trim();
  const skuId = String(formData.get("skuId") ?? "").trim();
  const trackingNumber = String(formData.get("trackingNumber") ?? "").trim();
  const trackingUrl = String(formData.get("trackingUrl") ?? "").trim();

  const { fulfillment, recordSelfShipment } = await getServicesForDemo(demoSlug);
  await fulfillment.markLineShipped(orderId, skuId, {
    trackingNumber: trackingNumber.length > 0 ? trackingNumber : undefined,
    trackingUrl: trackingUrl.length > 0 ? trackingUrl : undefined,
  });
  // The same event a provider's "shipped" webhook produces, so one subscriber covers both. The form has no carrier field.
  await recordSelfShipment({ orderId, skuIds: [skuId], trackingNumber: trackingNumber || null });
  revalidatePath(`/demo/${demoSlug}/admin/orders`);
}

/**
 * bare-basics epic: the real shopper-facing review submission action --
 * deliberately public/no requireAdminPermission call, unlike every mutation
 * action above it in this file. Writing a review isn't an admin capability;
 * every submitted review starts "pending" per ReviewsService.submitReview's
 * own contract (see packages/reviews/src/service.ts) and only becomes
 * visible after a real moderation action (publishReviewAction below). The
 * rating is validated (a real integer 1-5), not silently clamped -- a
 * caller-facing mistake here should be loud, matching this file's other
 * strict-validation actions (e.g. parseCmsPageType). No redirect() here,
 * same convention as updateCartItemQuantityAction: this form posts from the
 * PDP and should leave the shopper exactly where they were. The product's
 * own slug isn't in scope here (only its id), so this revalidates the whole
 * demo's layout rather than one specific PDP path -- broad but safe, same
 * pattern setThemeAction already uses for a similarly cross-cutting
 * revalidation.
 */
export async function submitReviewAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  const productId = String(formData.get("productId") ?? "").trim();
  const ratingRaw = Number(formData.get("rating"));
  if (!Number.isInteger(ratingRaw) || ratingRaw < 1 || ratingRaw > 5) {
    throw new Error(`Invalid rating: must be a whole number 1-5, got ${JSON.stringify(formData.get("rating"))}`);
  }
  const rating = ratingRaw as 1 | 2 | 3 | 4 | 5;
  const authorName = String(formData.get("authorName") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();

  const { reviews } = await getServicesForDemo(demoSlug);
  await reviews.submitReview({ productId, rating, authorName, title, body });
  revalidatePath(`/demo/${demoSlug}`, "layout");
}

/** Admin-gated: pending -> published, the real moderation action that makes a review visible on the PDP. */
export async function publishReviewAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { reviews } = await getServicesForDemo(demoSlug);
  await reviews.moderateReview(id, "published");
  revalidatePath(`/demo/${demoSlug}/admin/reviews`);
}

/** Admin-gated: pending -> rejected (or published -> rejected), a terminal moderation outcome -- see Review.status's own doc comment in packages/reviews/src/types.ts. */
export async function rejectReviewAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { reviews } = await getServicesForDemo(demoSlug);
  await reviews.moderateReview(id, "rejected");
  revalidatePath(`/demo/${demoSlug}/admin/reviews`);
}

/**
 * storefront-views-and-multi-catalog epic: parses the storefront-views admin
 * form's fields, shared shape with every other admin form in this file --
 * categoryIds is a single comma-separated text field, same split+trim+
 * filter-empty convention as parsePromotionFormData's targetSkuIds above.
 * `demoSlug` is intentionally not included in the returned input -- callers
 * (createStorefrontViewAction below) already have their own real, validated
 * DemoSlug from requireDemoSlug, so it's threaded through separately rather
 * than re-derived from this untyped form value.
 */
function parseStorefrontViewFormData(formData: FormData): Omit<NewStorefrontViewInput, "demoSlug"> {
  const categoryIds = String(formData.get("categoryIds") ?? "")
    .split(",")
    .map((categoryId) => categoryId.trim())
    .filter((categoryId) => categoryId.length > 0);
  const themeKey = String(formData.get("themeKey") ?? "").trim();
  const startsAt = String(formData.get("startsAt") ?? "").trim();
  const endsAt = String(formData.get("endsAt") ?? "").trim();

  return {
    slug: String(formData.get("slug") ?? "").trim(),
    name: String(formData.get("name") ?? "").trim(),
    heroHeadline: String(formData.get("heroHeadline") ?? "").trim(),
    heroSubheadline: String(formData.get("heroSubheadline") ?? "").trim(),
    categoryIds,
    themeKey: themeKey.length > 0 ? themeKey : undefined,
    isDefaultOverride: formData.get("isDefaultOverride") === "on",
    startsAt: startsAt.length > 0 ? new Date(startsAt).toISOString() : null,
    endsAt: endsAt.length > 0 ? new Date(endsAt).toISOString() : null,
  };
}

export async function createStorefrontViewAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const { storefrontViews } = await getServicesForDemo(demoSlug);
  await storefrontViews.createView({ demoSlug, ...parseStorefrontViewFormData(formData) });
  revalidatePath(`/demo/${demoSlug}/admin/storefront-views`);
  redirect(`/demo/${demoSlug}/admin/storefront-views`);
}

/**
 * gap-audit-3-storefront-view-edit: the previously-missing counterpart to
 * createStorefrontViewAction above -- StorefrontViewsService.updateView was
 * a real, exported service method with zero call site anywhere in this app
 * (see audit-findings.md §7). Same "no separate parse function" reuse of
 * parseStorefrontViewFormData as create, and same
 * requireAdminPermission(demoSlug, "mutate")-first shape as every other
 * mutation in this file. Works regardless of the view's current status
 * (draft/active/archived) -- editing an archived view is deliberately
 * allowed, same as every other admin-CRUD family in this repo never blocks
 * editing a terminal-state record, just re-activating one (see
 * publishView's own draft-only transition, unaffected by this).
 * Deliberately no redirect() -- same "revalidatePath only, stays on the
 * page it was submitted from" shape as publishStorefrontViewAction/
 * archiveStorefrontViewAction above (the edit page re-renders in place with
 * the now-persisted values), rather than updatePromotionAction's
 * redirect()-to-list shape; this also keeps the golden path directly
 * testable here (see admin-mutation-guard.test.ts), the same reasoning
 * setPageTemplateAction/markFulfillmentLineShippedAction's own doc comments
 * give for staying redirect-free.
 */
export async function updateStorefrontViewAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { storefrontViews } = await getServicesForDemo(demoSlug);
  await storefrontViews.updateView(id, parseStorefrontViewFormData(formData));
  revalidatePath(`/demo/${demoSlug}/admin/storefront-views`);
  revalidatePath(`/demo/${demoSlug}/admin/storefront-views/${id}`);
}

/** draft -> active. Admin-gated, same shape as publishCmsPageAction above -- no redirect, this stays on the admin list page it was submitted from. */
export async function publishStorefrontViewAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { storefrontViews } = await getServicesForDemo(demoSlug);
  await storefrontViews.publishView(id);
  revalidatePath(`/demo/${demoSlug}/admin/storefront-views`);
}

/** A terminal state, not a delete -- see StorefrontView.status's own doc comment in packages/storefront-views/src/types.ts. Admin-gated, no redirect. */
export async function archiveStorefrontViewAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const id = String(formData.get("id"));
  const { storefrontViews } = await getServicesForDemo(demoSlug);
  await storefrontViews.archiveView(id);
  revalidatePath(`/demo/${demoSlug}/admin/storefront-views`);
}

/**
 * data-reset-and-safety epic: the single most destructive action in this
 * whole file -- resets ONE demo store's real persisted data back to its
 * canonical seeded state. Follows the EXACT convention
 * updateAdminUserRoleAction (admin-auth-04) established for this file's one
 * other owner-only action: `requireDemoSlug(formData)` first, then
 * `requireAdminPermission(demoSlug, "reset_demo_data")` as the literal first
 * permission check (owner-only -- see packages/admin-auth/src/
 * permissions.ts), THEN this action's own extra gate on top of that: a real
 * typed-confirmation check, case-sensitive exact match against the demo's
 * own real slug (GitHub's "type the repo name to delete" precedent) --
 * checked only after authorization, so an unauthorized caller learns
 * nothing about whether their guess would have matched.
 *
 * The actual scoped-delete plan (which tables, how each is safely
 * attributed to exactly this one demo under the real shared-Postgres-
 * database deployment, and which rows are a documented, deliberate gap) is
 * lib/reset-demo-data.ts's own responsibility -- see that module's header
 * comment for the full scoping audit. This action also evicts (inside
 * resetDemoData itself) this demo's cached service graph, so the very next
 * request cold-starts and re-seeds from scratch via that demo's own
 * already-idempotent seed function.
 */
export async function resetDemoDataAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "reset_demo_data");

  const confirmSlug = String(formData.get("confirmSlug") ?? "");
  if (confirmSlug !== demoSlug) {
    throw new Error(
      `Typed confirmation did not match this demo's slug -- expected exactly ${JSON.stringify(demoSlug)}, got ${JSON.stringify(confirmSlug)}. No data was deleted.`,
    );
  }

  await resetDemoData(demoSlug);
  revalidatePath(`/demo/${demoSlug}`, "layout");
}

/**
 * Minimal admin CRUD for @mercatus-liber/community-goals, same plain-form
 * shape as createBundleAction/deactivateBundleAction above -- no visual/
 * animation concern here, just the data (see that package's own doc
 * comment for why). targetCount/bonusCount come through as form strings;
 * bonusCount is omitted entirely (not sent as 0/empty-string) when the
 * input is left blank, matching GoalsService.createGoal's own
 * optional-bonusCount contract.
 */
export async function createGoalAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const { goals } = await getServicesForDemo(demoSlug);

  const bonusCountRaw = String(formData.get("bonusCount") ?? "").trim();
  await goals.createGoal({
    slug: String(formData.get("slug") ?? "").trim(),
    title: String(formData.get("title") ?? "").trim(),
    description: String(formData.get("description") ?? "").trim(),
    targetCount: Number(formData.get("targetCount") ?? 0),
    ...(bonusCountRaw ? { bonusCount: Number(bonusCountRaw) } : {}),
    demoSlug,
  });
  revalidatePath(`/demo/${demoSlug}/admin/community-goals`);
  redirect(`/demo/${demoSlug}/admin/community-goals`);
}

export async function enableGoalAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const { goals } = await getServicesForDemo(demoSlug);
  await goals.enableGoal(String(formData.get("id")));
  revalidatePath(`/demo/${demoSlug}/admin/community-goals`);
}

export async function disableGoalAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const { goals } = await getServicesForDemo(demoSlug);
  await goals.disableGoal(String(formData.get("id")));
  revalidatePath(`/demo/${demoSlug}/admin/community-goals`);
}

function customizationError(error: unknown): string {
  return error instanceof InvalidPicksError || error instanceof InvalidColorSelectionError ? error.message : "We couldn't price that. Try again.";
}

/** The live price while a shopper customizes. Always computed here from the saved rules, so the browser can't influence it. */
export async function quoteCustomizationAction(demoSlug: DemoSlug, customizationId: string, productId: string, input: LineInput): Promise<QuoteResult> {
  if (!isDemoSlug(demoSlug)) return { ok: false, error: "Unknown store." };
  const { customization, pricing } = await getServicesForDemo(demoSlug);
  try {
    const priced = await priceLine({ customization, pricing }, customizationId, productId, input);
    return { ok: true, lines: priced.lines, total: priced.unitAmount, quoteRequired: priced.price.quoteRequired };
  } catch (error) {
    return { ok: false, error: customizationError(error) };
  }
}

/** Re-validates and re-prices from scratch, ignoring anything the browser last saw. A line that needs a quote is refused here as well as at checkout. */
export async function addCustomizedToCartAction(demoSlug: DemoSlug, customizationId: string, productId: string, skuId: string, input: LineInput, quantity: number): Promise<AddToCartResult> {
  if (!isDemoSlug(demoSlug)) return { ok: false, error: "Unknown store." };
  if (!Number.isInteger(quantity) || quantity < 1) return { ok: false, error: "Choose a quantity of at least 1." };
  const { customization, pricing, cart, catalog } = await getServicesForDemo(demoSlug);
  const sku = await catalog.getSku(skuId);
  if (!sku || sku.productId !== productId) return { ok: false, error: "That product isn't available." };
  let priced;
  try {
    priced = await priceLine({ customization, pricing }, customizationId, productId, input);
  } catch (error) {
    return { ok: false, error: customizationError(error) };
  }
  if (priced.line.quoteRequired) return { ok: false, error: "This combination needs a quote." };
  const cartId = await getOrCreateCartId(demoSlug);
  await cart.addItem(cartId, skuId, quantity, undefined, { customization: priced.line, unitPrice: { amount: priced.unitAmount, currency: sku.price.currency } });
  revalidatePath(`/demo/${demoSlug}/cart`);
  return { ok: true };
}

/** Saves an admin's rates. Only changes numbers on charges that already exist, leaving the rest of the product's formula alone. */
export async function savePricingRatesAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const productId = String(formData.get("productId"));
  const { pricing } = await getServicesForDemo(demoSlug);
  const rules = await pricing.getRules(productId);
  if (!rules) throw new Error(`No pricing rules for product ${productId}.`);
  const cents = (name: string): number | undefined => {
    const raw = formData.get(name);
    if (typeof raw !== "string" || raw.trim() === "") return undefined;
    const value = Number(raw);
    if (!Number.isInteger(value)) throw new Error(`${name} must be a whole number of cents.`);
    return value;
  };
  const basePriceCents = { ...rules.basePriceCents };
  const colorMarkupCents = { ...rules.colorMarkupCents };
  for (const key of formData.keys()) {
    // The form also carries the store, the product, and Next's own action id.
    if (key.startsWith("base:")) {
      const value = cents(key);
      if (value === undefined) continue;
      if (value < 0) throw new Error("A base price can't be negative.");
      basePriceCents[key.slice("base:".length)] = value;
    } else if (key.startsWith("markup:")) {
      const value = cents(key);
      if (value === undefined) continue;
      const id = key.slice("markup:".length);
      if (value === 0) delete colorMarkupCents[id];
      else colorMarkupCents[id] = value;
    }
  }
  const attributes = rules.attributes.map((attribute) => {
    const value = attribute.quoteOnly ? undefined : cents(`attr:${attribute.id}`);
    return value === undefined ? attribute : { ...attribute, perUnitCents: value };
  });
  await pricing.saveRules(productId, { ...rules, basePriceCents, attributes, colorMarkupCents });
  revalidatePath(`/demo/${demoSlug}/admin/customization`);
}

export type CreateStoreApiKeyResult = { ok: true; secret: string } | { ok: false; error: string };

/** Creates a store API key and returns it once. Only its hash is stored. */
export async function createStoreApiKeyAction(_previous: CreateStoreApiKeyResult | null, formData: FormData): Promise<CreateStoreApiKeyResult> {
  const demoSlug = requireDemoSlug(formData);
  try {
    await requireAdminPermission(demoSlug, "mutate");
  } catch {
    return { ok: false, error: "Sign in as an admin who can make changes." };
  }
  const name = String(formData.get("name") ?? "").trim();
  const scopes = formData.getAll("scopes").map(String);
  if (!name) return { ok: false, error: "Give the key a name, such as the app that will use it." };
  if (scopes.length === 0) return { ok: false, error: "Choose at least one scope." };
  const { storeApiKeys } = await getServicesForDemo(demoSlug);
  try {
    const { secret } = await createStoreApiKey(storeApiKeys, { name, scopes });
    revalidatePath(`/demo/${demoSlug}/admin/store-api`);
    return { ok: true, secret };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Couldn't create the key." };
  }
}

export async function revokeStoreApiKeyAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const { storeApiKeys } = await getServicesForDemo(demoSlug);
  await revokeStoreApiKey(storeApiKeys, String(formData.get("keyId")));
  revalidatePath(`/demo/${demoSlug}/admin/store-api`);
}

/**
 * Buys the carrier label an operator picked on the order's label page, for
 * every line of the order the store ships itself that is not shipped yet.
 * The lines are worked out here, not taken from the form, so a stale page
 * cannot label a line that has since shipped.
 *
 * Goes back to the label page with what happened in the query string: the
 * tracking number and the label's URL on success, the provider's reason on a
 * refusal. A label that was bought but could not be fully recorded is
 * reported as such, never as a failure, so nobody buys a second one.
 */
export async function buyOrderLabelAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const orderId = String(formData.get("orderId") ?? "").trim();
  const rateId = String(formData.get("rateId") ?? "").trim();
  const back = `/demo/${demoSlug}/admin/orders/${encodeURIComponent(orderId)}/label`;
  const to = (params: Record<string, string>): never => redirect(`${back}?${new URLSearchParams(params).toString()}`);

  const { orderLabels, fulfillment } = await getServicesForDemo(demoSlug);
  if (!orderLabels.available) return to({ error: orderLabels.reason });
  if (!orderId || !rateId) return to({ error: "Pick a rate first." });
  const skuIds = (await fulfillment.listForOrder(orderId)).filter((record) => record.provider === MANUAL_FULFILLMENT_PROVIDER && record.status === "submitted").map((record) => record.skuId);
  if (skuIds.length === 0) return to({ error: "This order has no self-shipped line waiting for a label. Submit it for fulfillment first, or it has already shipped." });

  let outcome: Record<string, string>;
  try {
    const result = await orderLabels.service.buy(orderId, [...new Set(skuIds)], rateId);
    outcome = result.purchased
      ? { bought: result.label.trackingNumber, carrier: result.label.carrier, label: result.label.labelUrl, ...(result.labelRecordedError ? { warning: "The label is bought and on the order, but the shipped notice could not be published." } : {}) }
      : { error: result.reason };
  } catch (err) {
    // Matched by name, not instanceof: a production build can hold its own copy of the package's class.
    if (!(err instanceof Error && err.name === "LabelRecordedPartiallyError")) throw err;
    const partial = err as LabelRecordedPartiallyError;
    outcome = { bought: partial.label.trackingNumber, carrier: partial.label.carrier, label: partial.label.labelUrl, warning: partial.message };
  }
  revalidatePath(`/demo/${demoSlug}/admin/orders`);
  return to(outcome);
}

/** Voids a bought label that has not been used, which puts its lines back to waiting for a label. */
export async function voidOrderLabelAction(formData: FormData): Promise<void> {
  const demoSlug = requireDemoSlug(formData);
  await requireAdminPermission(demoSlug, "mutate");
  const orderId = String(formData.get("orderId") ?? "").trim();
  const labelId = String(formData.get("labelId") ?? "").trim();
  const back = `/demo/${demoSlug}/admin/orders/${encodeURIComponent(orderId)}/label`;
  const to = (params: Record<string, string>): never => redirect(`${back}?${new URLSearchParams(params).toString()}`);

  const { orderLabels } = await getServicesForDemo(demoSlug);
  if (!orderLabels.available) return to({ error: orderLabels.reason });
  // Only a label this order actually has can be voided from its page.
  if (!(await orderLabels.labelsForOrder(orderId)).includes(labelId)) return to({ error: "That label is not on this order, or can no longer be voided." });
  const result = await orderLabels.service.void(labelId);
  revalidatePath(`/demo/${demoSlug}/admin/orders`);
  if (!result.voided) return to({ error: result.reason });
  return to({ voided: result.pending ? "pending" : "done", ...(result.labelVoidedError ? { warning: "The label is voided, but the order's lines could not be put back. Check the order." } : {}) });
}
