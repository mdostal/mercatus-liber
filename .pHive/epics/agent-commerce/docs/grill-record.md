# Grill Record — agent-commerce

**Source draft:** `.pHive/epics/agent-commerce/docs/design-discussion.md`
**CONTEXT.md substrate:** present (`.pHive/CONTEXT.md`)
**inconsistency_risk_signals:** absent (no research-brief.md in the epic; heuristic pass, with every claim checked against the repo, the live deployments and the protocol docs)
**round_number:** 1
**unresolved_count:** 27
**Generated:** 2026-11-30T00:00:00Z

Evidence key: **[repo]** is read from the code at `feat/agent-commerce-plan` (HEAD 858a4ce). **[live]** is a curl against the deployed site on 2026-11-30. **[web]** is a protocol or vendor doc fetched on 2026-11-30. **[not verified]** means it was not checked; treat it as an open question, not a fact.

## Summary

- Vocabulary mismatches: 4 findings
- Hidden assumptions: 11 findings
- Unresolved tensions: 7 findings
- Convention violations: 2 findings
- Posture mismatches: 3 findings

---

## Vocabulary mismatches

- **V1**: "End to end" has three meanings in the draft, and the ask uses a fourth.
  - Draft location: line 6 (ask: "purchase etc for people END TO END"), line 76 ("Buy, end to end"), line 77-78 ("the person taps pay. Works on every store today"), lines 82-85 (delegated payment completes "without a page"), line 107-108 ("scripted agent finds and buys the dad cap on print-shop in sandbox").
  - Readings: (a) the agent builds the order and a human pays on a hosted page; (b) the agent pays with a platform token and no page is shown; (c) a scripted test in **sandbox** mode, where the demos use `createSandboxPaymentAdapter`, a fake card form with no money moving and no Stripe [repo: `apps/reference-storefront/lib/services.ts:704-707`]; (d) the user's literal ask, which covers "our sites and our stores", shop.mdostal.com included (line 114 excludes it).
  - Question for planner: Which definition is the acceptance criterion for this epic? Does slice 5's sandbox e2e count as "end to end" when it never touches a real payment processor?

- **V2**: The draft calls the shopper MCP endpoint and its checkout "stateless", but the state lives in repositories that are in-memory on one of the three demos.
  - Draft location: line 68 ("stateless, JSON responses so it runs on Vercel functions"), line 77-78 ("Works on every store today").
  - Reference: carts and orders use Postgres only when `pgPool` exists, otherwise `createInMemoryCartRepository()` / `createInMemoryOrderRepository()` [repo: `lib/services.ts:667-668, 771-772`]. Broadleaf runs on Convex [repo: `apps/docs/content-src/sample-stores.md:29`, README:42], so its carts and orders live in per-instance memory.
  - Question for planner: Does "stateless" mean only the MCP transport (no `Mcp-Session-Id`) while all commerce state is durable? If so, Broadleaf breaks that claim today. Which demo or demos does slice 1 promise to work on?

- **V3**: "Per store" and "one endpoint per store" don't match how this repo deploys.
  - Draft location: lines 59, 62, 69 ("one endpoint per store").
  - Reference: one Vercel project (`commerce.mdostal.com`) serves three stores under `/demo/<slug>`, and three single-tenant projects each serve one store through `SINGLE_TENANT_DEMO_SLUG` rewrites [repo: `proxy.ts`, `lib/demos.ts` ss-02 comment]. `/.well-known/*` and `/llms.txt` are per **origin**, not per store.
  - Question for planner: What does "store" mean for discovery documents: a demoSlug, an origin, or a deployment?

- **V4**: The `continue_url` / `start_checkout` URL is called "the hosted checkout URL", but on demos without Stripe it is a **relative** path.
  - Draft location: line 77 ("returns the hosted checkout URL (UCP `continue_url`)").
  - Reference: the sandbox adapter returns `redirectUrl: \`${checkoutPagePath}?…\`` with `checkoutPagePath = /demo/${demoSlug}/checkout/sandbox` [repo: `packages/payments/src/sandbox-adapter.ts:67`, `lib/services.ts:707`]. A remote agent can't open a relative URL.
  - Question for planner: Who makes continue URLs absolute, and from which origin: the shared host or the standalone one?

---

## Hidden assumptions

- **H1**: The draft assumes the existing ai-interface server can serve "shopper tools only, never admin tools" (lines 69, 94). Today it can't.
  - Draft location: lines 69, 91-94.
  - Evidence: `createCommerceMcpServer` always lists all of `TOOL_DEFINITIONS`, admin tools included (`create_product`, `update_product`, `manage_cms_page`, `adjust_inventory`), and `createCommerceToolHandlers` always registers their handlers [repo: `packages/ai-interface/src/mcp-server.ts:24-30`, `handlers.ts:86-130`]. `CommerceToolDeps` *requires* `catalogAdmin`, `cms` and `inventory` [repo: `types.ts:CommerceToolDeps`]. Admin tools are gated only by a `confirm:true` flag, which any caller can send. There is no auth.
  - Why this matters: if the public endpoint reuses `createCommerceMcpServer`, anyone on the internet gets anonymous catalog, CMS and inventory writes with `confirm:true`.
  - Question for planner: Does the design require a shopper-only construction path (filter by `category`, and make admin deps optional), plus a test asserting that admin tool names are absent from the public `tools/list` and that calling them fails?

- **H2**: The draft assumes `get_order_status` gets an email check (line 75). It doesn't say how, and the current tool leaks full PII.
  - Evidence: `get_order_status` returns `checkout.getOrder(orderId)` unfiltered [repo: `handlers.ts:83-86`]. `Order` carries `shippingInfo` (name, email, address, phone), `paymentRedirectUrl`, `abandonment.recoveryUrl`/`email`, `marketingConsent.email` and `customerId` [repo: `packages/checkout-orders/src/types.ts` Order]. `OrderRepository` has no lookup by email.
  - Why this matters: even with an email check, the response shape must be redacted. "Order id + email" is weak too, because an agent that placed the order already knows both, and anyone holding a forwarded confirmation email does as well.
  - Question for planner: What is the public order-status response schema (allow-list fields)? Is the match on email case-insensitive and constant-time? Are failed lookups rate-limited?

- **H3**: The draft assumes `start_checkout` is safe to expose anonymously. Its idempotency key is a global, client-chosen lookup that returns another buyer's order.
  - Evidence: `startCheckout` first calls `repository.getByIdempotencyKey(input.idempotencyKey)` and returns `{ order: existing, redirectUrl }` when one exists [repo: `packages/checkout-orders/src/service.ts:214-217`]. It does not check that `existing.cartId === input.cartId`. In Postgres, `idempotency_key` is `UNIQUE` across the whole `orders` table [repo: `packages/adapter-postgres/src/orders.ts:35,119`]. The MCP tool passes the full `order` through, `shippingInfo` included.
  - Why this matters: agents pick idempotency keys like `"checkout-1"` or a timestamp. A collision or a guess returns another shopper's name, email, address and live payment link.
  - Question for planner: Should the public layer namespace or derive idempotency keys server-side (for example, hash of cartId plus a client key) and redact the returned order?

- **H4**: The draft assumes agent-supplied `successUrl`/`cancelUrl` are fine. They are an open redirect through the store's own payment page.
  - Evidence: the tool schema requires the caller to supply `successUrl` and `cancelUrl` [repo: `tool-definitions.ts` start_checkout], and they pass straight to `payments.createPaymentSession` [repo: `service.ts:290-291`]. The web storefront builds them server-side from its own origin [repo: `lib/actions.ts:272-273`]. The sandbox page also reads `success`/`cancel` from the query string [repo: `app/demo/[demoSlug]/checkout/sandbox/page.tsx:36`].
  - Question for planner: Does the public layer ignore caller URLs and build success and cancel URLs from the store origin?

- **H5**: The draft assumes "rateLimit: 60 per client" (line 52) can be enforced. Nothing in the repo rate-limits, Vercel functions share no memory, and "client" is undefined.
  - Evidence: no rate-limit code anywhere in `packages/*/src` or the app [repo: grep `rate.?limit|throttle|upstash` finds only the Printful/Printify/SimplyPrint upstream limits]. The admin-auth adapter documents "no rate limiting on the password check" [repo: `packages/admin-auth/src/default-adapter.ts:53`]. Subsystem 14 lists rate limiting as an open question [repo: `docs/subsystems/14-ai-mcp-interface.md:62`].
  - Why this matters: in-memory counters per Vercel instance are not a limit. Limiting per IP lumps every ChatGPT or Claude user behind one platform egress range into a single bucket, which throttles legitimate traffic while a botnet walks through it. A shared counter needs a store (Postgres row, Upstash/Vercel KV, or Vercel Firewall rules), and what the operator's plan includes is **[not verified]**.
  - Question for planner: What is the identity key (IP, `User-Agent`, signed agent header, cart id)? Where does the counter live? Is it per tool, so writes (`add_to_cart`, `start_checkout`) get tighter limits than reads?

- **H6**: The draft assumes cart and order growth is harmless. On the shared Supabase it is unbounded and can't be pruned.
  - Evidence: the `carts` table is `id TEXT PRIMARY KEY` only, with no `created_at` or `updated_at`, and `cart_items` has none either [repo: `packages/adapter-postgres/src/cart.ts:20-35`]. `add_to_cart` with no `cartId` creates a cart per call [repo: `handlers.ts:66-70`]. Every `start_checkout` writes an order row, publishes `checkout.order.placed` (which appends to the internal-BI event log and fires analytics) and creates a payment session [repo: `service.ts:260-295`, `internal-bi/src/subscriber.ts:25`]. Print Shop and Northline share one **free-tier** Supabase that has already auto-paused once and hit `EMAXCONNSESSION` under serverless fan-out [repo: `sample-stores.md:42`, `services.ts:575-586` (`max: 1` per pool)]. The free-tier storage cap is **[not verified]**.
  - Question for planner: Do carts and orders need timestamps and a TTL sweep (a schema migration in `adapter-postgres`, which shop also vendors)? What happens to the shared Supabase connection budget once anonymous agents are added to normal traffic?

- **H7**: The draft assumes inventory reservation is self-healing. On the demos, agent checkouts reserve stock permanently and flip products to OutOfStock.
  - Evidence: `checkout.order.placed` triggers `inventory.reserve` for every line [repo: `packages/inventory/src/subscriber.ts:18-24`]. Stock is released only on `checkout.order.abandoned` (payment-session expiry) or `payments.payment.failed`. The sandbox adapter expires sessions **only** when `expireSandboxSession` is called by hand, and no app code calls it [repo: `sandbox-adapter.ts:34,95`, grep in `apps/reference-storefront` finds no callers]. `reserve` never clamps and quantities are unbounded [repo: `adapter-postgres-inventory/src/index.ts:23-28`, `cart/service.ts:66`]. The PDP and JSON-LD compute availability as `onHand - reserved` [repo: `products/[slug]/page.tsx:234, 57-61`].
  - Why this matters: one loop of `add_to_cart(qty 10000)` plus `start_checkout` marks every tracked SKU OutOfStock on the demo, and in its JSON-LD to Google, until someone fixes the rows by hand. With real Stripe, the hold lasts until the session expires (adapter-configurable; the Stripe default is 24h, **[not verified]** what the demos would set).
  - Question for planner: Should the agent path reserve at all before payment? If it does, what are the per-order quantity cap and the sandbox expiry?

- **H8**: The draft assumes the demos share data safely. On the shared Supabase, print-shop and northline share one `carts`/`orders` namespace.
  - Evidence: carts and orders have no demo or tenant column [repo: `adapter-postgres/src/cart.ts`, `orders.ts`]. The storefront scopes products per demo in app code (`DEMO_CATALOG_SLUG`, `listProductsForDemo`) [repo: `lib/demos.ts:113-122`], but the ai-interface handlers call `catalog.getProductBySlug` and `search.query` unscoped [repo: `handlers.ts:52-62`].
  - Why this matters: the print-shop MCP endpoint can read northline orders by id and may return northline products or SKUs (and drafts; see H9).
  - Question for planner: Does the public layer scope every read and write to the endpoint's demo (catalog membership check on products and SKUs, and an ownership check on carts and orders)?

- **H9**: The draft assumes only sellable products reach agents. `get_product` returns drafts.
  - Evidence: `get_product` uses `catalog.getProductBySlug` with no status filter [repo: `handlers.ts:57-62`]. Printful "bring over" creates **draft** products [repo: `types.ts ProviderCatalogOps.bringOver`]. Search filters to `status === "active"` [repo: `packages/search/src/subscriber.ts:21`], so search and get disagree. The feed (line 65) says "sales catalog only", but the tools say nothing about status.
  - Question for planner: Is "active and in this demo's catalog" a shared predicate used by every public tool, the feed and llms.txt?

- **H10**: The draft assumes search works on a cold serverless instance.
  - Evidence: search is `createInMemoryIndex()`, filled only by catalog events in the same process [repo: `services.ts:874-875`, `search/src/subscriber.ts`]. I did not verify whether every cold start re-runs a seed that re-emits `catalog.product.created` for products already in Postgres or Convex **[not verified]**.
  - Question for planner: Has anyone confirmed that `search_products` returns results on a cold instance of each deployment? If not, should slice 1 include that check in sample-health?

- **H11**: The draft assumes that new routes at `/llms.txt` and `/.well-known/*` will resolve on standalone stores. Today they don't, and `llms.txt` already exists.
  - Evidence: `public/llms.txt` exists (51 lines, a framework description, from seo-03 and commit 35e8f8f) [repo], which contradicts line 19 ("No `llms.txt`"). Live: `https://commerce.mdostal.com/llms.txt` returns **200**, while `https://mercatus-liber-print-shop.vercel.app/llms.txt` and `https://mercatus-liber-broadleaf.vercel.app/llms.txt` return **404** [live]. The proxy matcher does not exclude `.txt`/`.json`, so single-tenant mode rewrites `/llms.txt` to `/demo/<slug>/llms.txt` [repo: `proxy.ts:279`, `SINGLE_TENANT_EXCLUDED_PREFIXES`]. This is the same bug class the file documents for `robots.txt`. `/.well-known/mcp.json` returns 404 on the shared host today [live]. UCP requires the profile to be served "over HTTPS and must not use redirects (3xx)", with `Cache-Control: public, max-age>=60` [web: ucp.dev/latest overview].
  - Question for planner: Is the existing framework `llms.txt` replaced, kept on the shared host only, or made per store? Does slice 1 add `/.well-known` and `/llms.txt` handling to the single-tenant exclusion list and add live checks to sample-health?

---

## Unresolved tensions

- **U1**: The shared host serves three stores, but discovery documents are one per origin.
  - Draft location: lines 59-62 vs the deployment model.
  - Tension: `commerce.mdostal.com/.well-known/ucp` can describe only one business profile. The UCP profile requires `ucp.services` and `ucp.payment_handlers`, which differ per store. A single MCP server card describes one server.
  - Question for planner: Options include (a) discovery and checkout protocols only on the single-tenant origins, with the shared host offering a framework-level `llms.txt` that links out; (b) one multi-store server card with per-store MCP URLs (`/api/demo/<slug>/mcp`) and no UCP/ACP on the shared host; (c) something else. Which one? And which origin is canonical for each store, given that the shared and standalone copies both exist and both carry JSON-LD?

- **U2**: The demos run in sandbox payment mode, but slice 4 promises Stripe SPT delegated payment "sandbox on the demos".
  - Draft location: lines 23, 82-85, 104-105.
  - Tension: the demos' sandbox adapter is not Stripe [repo: `services.ts:704-707`], so SPT can't run there. SPT needs real Stripe (test mode works: Stripe documents a `test_helpers/shared_payment/granted_tokens` helper). It also needs a Stripe **profile**, acceptance of the "Stripe Agentic Commerce Seller Services **preview**" terms, and the preview API version `2026-09-30.preview` [web: docs.stripe.com/agentic-commerce/concepts/shared-payment-tokens (seller variant)]. Availability is US/CA/select EU. A preview API version may not match the `stripe@^22.6.2` SDK's pinned version **[not verified]**.
  - Question for planner: Does slice 4 need a Stripe test key on a demo (a new account action for the owner, and per memory `feedback_dont-build-on-musings-or-paid-services` it must be asked first)? Is a preview-terms API acceptable as a **default-on** feature?

- **U3**: Delegated payment would "reuse the same pipeline" (line 84-85), but the current pipeline depends on Stripe's hosted page for things a token charge skips.
  - Evidence: `PaymentAdapter` has only `createPaymentSession`, `confirmPayment` and `handleWebhookEvent`, with no charge-with-token method [repo: `payments/src/types.ts:107-118`]. The Stripe webhook handler reacts only to `checkout.session.completed` and `checkout.session.expired` [repo: `stripe-adapter.ts:271,282`], so a PaymentIntent confirmed with an SPT fires `payment_intent.succeeded`, which nothing maps to `checkout.order.paid`. Tax is computed by Checkout's `automatic_tax: { enabled: true }` and shipping addresses are collected on the hosted page [repo: `stripe-adapter.ts:229`, `collectShippingAddress`]. A token charge gets neither, so the store would charge without sales tax or a verified address. PayPal and sandbox would need the new method too, or a capability flag.
  - Question for planner: How does a token charge get tax (Stripe Tax Calculation API?), address validation, the paid event and idempotency? Is "no second order pipeline" still true once a second payment entry point exists?

- **U4**: The draft says delegated payment is "default true", while subsystem 14 and the existing tool contract say spending money needs a human or a defined policy.
  - Draft location: line 51 vs `docs/subsystems/14-ai-mcp-interface.md:36-40` ("model 'agent proposes, human or a defined policy approves' for anything that spends money … not assume every agent caller is automatically trusted to act unattended") and the `start_checkout` description ("this never completes a charge itself; Stripe's own hosted page is the human-in-the-loop confirmation step").
  - Tension: SPT consent lives with the agent platform, and the store verifies amount and currency only. Refunds, chargebacks and fraud liability for unattended charges fall on the merchant **[not verified: Stripe's liability terms for SPT]**.
  - Question for planner: Should delegated payment be default **off** at the package level (opt-in per store, with its own kill switch) even if discovery, MCP and `continue_url` are default on? Or does the design explicitly redefine "defined policy" to mean "the platform holds consent", with the subsystem 14 doc amended?

- **U5**: UCP and ACP are churning fast, yet the draft builds both checkout protocols as default-on.
  - Draft location: lines 30-37, 79-81, 102-105.
  - Evidence: UCP has shipped dated versions 2026-01-11, 2026-01-23, 2026-04-08 and 2026-08-25 (current) [web: ucp.dev]. ACP's latest stable is 2026-04-17 and still labeled beta. Vercel reports an open schema mismatch (six fields in the JSON Schema that the OpenAPI document rejects), and OpenAI narrowed ChatGPT Instant Checkout in March 2026 toward completing on the merchant's own storefront [web: Stripe ACP docs, Vercel, dev.to ucptools write-up (author sells UCP tools; treat as secondary)]. ACP reach also needs OpenAI merchant onboarding (line 37), which is out of scope (line 112), so the ACP slice has no live consumer at ship time.
  - Tension: line 92-93 says churn "touches one package", but each protocol version is still a new mapping, new conformance runs and a new well-known document per store.
  - Question for planner: Is MCP plus `continue_url` (slices 1-2) the shippable default, with UCP gated on a conformance pass and ACP deferred until an onboarded platform exists? What evidence would justify building ACP checkout now?

- **U6**: UCP/ACP checkout sessions are multi-step and mutable, but `checkout-orders` creates an order and reserves stock on the first call.
  - Evidence: `startCheckout` persists an `Order` in `pending_payment`, publishes `checkout.order.placed` (inventory reserve, BI, analytics, webhooks, order-notification plugin) and creates the payment session in one call [repo: `service.ts:210-300`]. UCP defines `create`, `update` and `complete` on `/checkout-sessions/{id}` [web: ucp.dev checkout-rest]. ACP is the same shape.
  - Tension: mapping `create_checkout` to `startCheckout` creates orders and reservations on every exploratory session and makes `update` impossible without a new order. Mapping it to cart only puts pricing, shipping and tax preview into the adapter, which is duplicated logic and breaks line 91.
  - Question for planner: Does `checkout-orders` need a pre-order "checkout session" concept (with `previewCheckout` as a seed [repo: `service.ts:321`])? Is that a change to a shared subsystem that shop vendors?

- **U7**: The `AGENT_ACCESS=off` kill switch "without a deploy of code" (line 55), versus how Vercel applies env vars.
  - Tension: on Vercel, an env var change takes effect only on a new deployment (a redeploy, even with no code change) **[not verified against the operator's project settings]**. There is also no runtime flag store.
  - Question for planner: Is "redeploy with the env var flipped" acceptable as the emergency stop? Or does the switch need a runtime source (DB row, Edge Config) and a firewall rule as a faster backstop?

---

## Convention violations

- **C1**: The draft names "every store scaffolded by `create-store`" as a beneficiary (line 42-43). `create-store` does not scaffold the reference storefront.
  - Evidence: `scaffoldStore` writes `package.json`, a `services.ts` (catalog, cart and theming only, with an in-memory cart) and the manifest. It writes no Next app, routes, checkout, payments or ai-interface [repo: `packages/create-store/src/scaffold.ts:36-127`; its own generated comment says "not a full copy of the reference storefront's composition"].
  - Convention: global CLAUDE.md, "verify before you assert".
  - Question for planner: Does create-store get a template change in this epic (and which slice), or is the claim dropped?

- **C2**: The draft states facts about the repo that are wrong or incomplete: "No `llms.txt`" (line 19) and the omission of the existing `FAQPage` JSON-LD [repo: commit 9ed0c83 "seo-03: real llms.txt, FAQPage JSON-LD"]. Its UCP/ACP claims (lines 25-37) are "cite sources in the PR" only.
  - Convention: global CLAUDE.md ("Check the real resource before stating a fact … scope the claim to what you checked").
  - Question for planner: Should the "What exists today" section be re-verified and its sources linked in the design doc itself, not deferred to the PR?

---

## Posture mismatches

- **P1**: A new `@mercatus-liber/agent-commerce` package beside `@mercatus-liber/ai-interface` splits one concern across two packages without justification.
  - Draft location: line 42 vs `docs/subsystems/14-ai-mcp-interface.md` (ai-interface is *the* agent-protocol adapter and "sibling to apps/reference-storefront"; its tool definitions are deliberately "protocol-agnostic" [repo: `mcp-server.ts:8-14`]).
  - Question for planner: Is the split (MCP tools in ai-interface, UCP/ACP/discovery in agent-commerce) deliberate? Where do new shopper tools (lines 71-74) live, and who owns the shopper/admin boundary?

- **P2**: "Default on" for a framework (prime directive: composable substrate; consumers wire what they want) conflicts with the fact that consumers vendor shared packages.
  - Draft location: lines 40-45, 114.
  - Evidence: shop.mdostal.com consumes `@mercatus-liber/*` as vendored tarballs and does **not** depend on `ai-interface` or the reference app [repo: `../shop/package.json`]. So the new routes can't reach shop by themselves. The changes the draft implies for **shared** packages (H3 redaction, H6 cart/order timestamps, U3 `PaymentAdapter` token method, U6 checkout-session concept) *do* reach shop on its next tarball refresh, including any DDL in `adapter-postgres`.
  - Memory: `feedback_ml-session-builds-plugins-not-store-ops`, `feedback_vendor-tarballs-carry-commit`.
  - Question for planner: Where does the "default" live: in the package API (`agentAccess` defaulting to on for any consumer) or only in the reference app's wiring? Which shared-package changes are additive and inert for shop, and how is that tested?

- **P3**: Anonymous public writes go against subsystem 14's open question 1 (authorization model for writes), which the draft neither answers nor cites.
  - Draft location: lines 68-75, 113 ("Agent identity verification … design leaves a hook, not built now").
  - Question for planner: For anonymous agents, which writes are allowed unattended (cart only?) and which are policy-gated (checkout creation, discount-code tries: `apply_discount_code` is an anonymous coupon brute-force oracle with no rate limit, see H5)? What does the "hook" look like concretely, so it isn't a placeholder?

---

## Notes

- **Prompt injection:** the draft doesn't address this. Text that reaches agents includes product titles and descriptions (admin-authored, but Printful bring-over can import provider text), Sanity CMS content, approved reviews (anonymous submission exists, moderated to "pending" first [repo: `lib/actions.ts:1062-1088`]), line and category copy, and the cart `customizationNote` / measured-param free text that buyers or agents write and admins read. I checked: the admin copilot (`lib/copilot/*`) does not read orders, so there is no found path from public text into an admin LLM with write tools today. The surface is still worth a design statement (tool results as data, length caps, no URLs that the store didn't produce).
- **MCP transport (verified):** `@modelcontextprotocol/sdk@1.32.2` is installed and ships `WebStandardStreamableHTTPServerTransport`, which takes `Request` and returns `Response` (suits Next route handlers) [repo: `node_modules/.pnpm/@modelcontextprotocol+sdk@1.32.2…/server/webStandardStreamableHttp.d.ts`]. It supports stateless mode (`sessionIdGenerator: undefined`), `enableJsonResponse`, and `allowedHosts`/`allowedOrigins` DNS-rebinding protection. Its source throws "Stateless transport cannot be reused across requests. Create a new transport per request", and `Protocol.connect` throws "Already connected", so the design needs a **new `Server` and transport per request**. That is cheap, but the `getServicesForDemo` graph build on a cold start is not, and its cost is **[not verified]**. GET (SSE) has no use in stateless JSON mode. A stale `@modelcontextprotocol+sdk@1.30.0` directory sits in `node_modules/.pnpm` but is not in the lockfile.
- **Live checks** (2026-11-30): shared host `/llms.txt` 200; standalone print-shop and broadleaf `/llms.txt` 404; print-shop `/robots.txt` 200; shared host `/.well-known/mcp.json` 404.
- **Robots:** the draft's plan to "name the known AI shopping agents explicitly" (line 66-67) puts a moving list of user agents into a framework default. Who maintains it?
- **Not checked:** Vercel plan, firewall or rate-limit features; Supabase free-tier storage cap; Stripe default session expiry for this adapter; whether `stripe@22.6.2` can send a `.preview` API version per request.

## Out of scope (this pass)

Grill does NOT propose solutions, score quality, gate work, or prioritize findings. Each finding ends with a question for the planner; the planner's job is to revise the draft (or document accepted deviations) before stories are written.

Sources (web): [ucp.dev latest overview](https://ucp.dev/latest/specification/overview/), [ucp.dev checkout REST](https://ucp.dev/specification/checkout-rest/), [Stripe shared payment tokens (seller)](https://docs.stripe.com/agentic-commerce/concepts/shared-payment-tokens.md?agent-seller=seller), [Stripe ACP docs](https://docs.stripe.com/agentic-commerce/acp), [Vercel ACP page](https://vercel.com/i/agentic-commerce-protocol), [dev.to ucptools ACP pivot article](https://dev.to/ucptools/acp-pivoted-from-checkout-to-discovery-ucp-wins-by-default-heres-the-protocol-convergence-374e).
