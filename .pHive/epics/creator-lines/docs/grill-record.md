# Grill Record — creator-lines

**Source draft:** `.pHive/epics/creator-lines/docs/design-discussion.md`
**CONTEXT.md substrate:** present (`.pHive/CONTEXT.md`)
**inconsistency_risk_signals:** present (`.pHive/epics/creator-lines/docs/research-brief.md`, 6 signals; every claim also checked against the repo)
**round_number:** 1
**unresolved_count:** 38 (all 38 answered in design-discussion.md "Revision after grill round 1"; 7 owner decisions remain open)
**Generated:** 2026-11-30T00:00:00Z

Evidence key: **[repo]** is read from the code at `feat/creator-lines` (HEAD d257920). **[web]** is a vendor, legal-commentary or tax page fetched or searched on 2026-11-30 (URLs at the end). **[not verified]** means it was not checked; treat it as an open question, not a fact. Nothing here is legal or tax advice; the legal items are flags for someone qualified.

## Summary

- Vocabulary mismatches: 6 findings
- Hidden assumptions: 16 findings
- Unresolved tensions: 8 findings
- Convention violations: 4 findings
- Posture mismatches: 4 findings

---

## Vocabulary mismatches

- **V1**: `netUnitAmount` is proposed as a new field, but `priceAtPurchase` already holds it.
  - Draft location: line 77-78 ("The discounted unit amounts checkout already computes get persisted instead of dropped"); brief gap 3 ("`PricingAdjustment.items[].unitAmount` is computed and dropped").
  - Reference: `startCheckout` writes `priceAtPurchase: unitAmountOf(index, item.skuId, item.priceSnapshot)`, which is the promotion-adjusted unit amount [repo: `packages/checkout-orders/src/service.ts:254-270`]. Cart-scope discounts are also spread into unit amounts by `spreadCartDiscount` [repo: `packages/promotions/src/service.ts:133-166`]; the comment above `applyDiscount` saying cart scope "stays pass-through" is stale. What is not stored is the **pre-discount** price and the `productId`.
  - Question for planner: Is `netUnitAmount` dropped in favour of `priceAtPurchase`, and is the real missing field the list price? Does the draft's "what exists" get corrected before stories are written?

- **V2**: "Core" is used for things that don't live in core.
  - Draft location: §5 title "core change", line 80 ("Core gains a refund event"), line 173.
  - Reference: `OrderLineItem`, `Order` and `OrderStatus` are in `packages/checkout-orders/src/types.ts`, not `packages/core/src/schema.ts` [repo]. Event names are plain strings on the bus; core declares none of them [repo: `packages/core/src/event-bus.ts`]. Only `Sku.costCents` would touch core schema.
  - Question for planner: Which package owns each change (checkout-orders, core, payments, each payment adapter)? Does that change who is affected (shop vendors these as tarballs)?

- **V3**: "Royalty" is the ask's "cut of the profits" renamed, and the name carries a tax meaning.
  - Draft location: lines 6, 21-22, 90-94.
  - Reference: the ask says profit; the default is 15% of net price. US reporting of **royalties** uses Form 1099-MISC box 2 with a **$10** threshold, unchanged for 2026, while most other 1099-NEC/MISC payments moved to $2,000 [web: Tipalti, CU controller, NATP; IRS instructions seen only as an excerpt].
  - Question for planner: Is "royalty" the word the owner wants on statements, knowing how it may be characterised? Which basis did the owner mean by "cut of the profits"?

- **V4**: "A signed-in account" for voters does not exist; "account" in this repo is a cookie.
  - Draft location: line 114.
  - Reference: `packages/account` customers are created by `getOrCreateCustomerId` and held in an `ml_customer_id__<demo>` cookie [repo: `apps/reference-storefront/lib/customer-cookie.ts`]. Goal voters are a random `ml_voter_id` cookie [repo: `lib/voter-cookie.ts`]. The draft's own §1 says shoppers are cookie-only.
  - Question for planner: Who is a voter: a creator, any Clerk user, a new shopper login? Which slice builds that login?

- **V5**: "Creator line" reuses "line", which is not in the glossary, and a catalog has no owner.
  - Draft location: lines 21, 71-73.
  - Reference: CONTEXT.md defines "Marketing catalog" and "Marketing page"; it has no "line", "sales catalog", "creator", "design", "royalty" or "payout". `Catalog` has no owner field [repo: `packages/catalog/src/catalog-entity.ts:35-48`]. The existing public route is `/lines/[lineSlug]`; the draft adds `/creators/[handle]` for the same entity.
  - Question for planner: One page or two per creator line? Where is ownership stored (catalog field, or only in the creators package)? Are the new terms added to CONTEXT.md?

- **V6**: "Contests" in the ask and in the draft are different things; "NEAR" and "multi level" are still open.
  - Draft location: ask line 10 ("contests around them selling") vs §8 (design contests only); open question 1.
  - Reference: brief signals 1, 2 and 5. A sales-based contest is a purchase-driven promotion, which is a different legal and fraud shape from a judged design contest.
  - Question for planner: Are sales contests in scope, out of scope, or deferred, and is that said in the draft? Does planning stop until the owner answers "NEAR"?

---

## Hidden assumptions

- **H1**: The draft assumes a Clerk user with `publicMetadata.role = "creator"` is separate from admins. Today that user is an admin **viewer**.
  - Draft location: lines 37-39.
  - Evidence: `toAdminRole` maps any value that isn't owner/admin/viewer to `"viewer"` [repo: `packages/adapter-clerk/src/index.ts:18-20`]. The proxy only requires a session on `/demo/:demoSlug/admin(.*)` [repo: `apps/reference-storefront/proxy.ts:167-188`], and the admin layout redirects only when there is **no** session [repo: `app/demo/[demoSlug]/admin/layout.tsx`]. Viewer has `view` permission [repo: `packages/admin-auth/src/permissions.ts`]. So a signed-up creator could open `/admin/orders` and read buyers' names, emails and addresses. `listAdminUsers` returns every Clerk user as an admin entry and calls `getUserList()` with no paging [repo: `index.ts:118-122`]. `setAdminUserRole` writes the same single `role` key, so one person can't be both, and an admin role change erases "creator". Clerk public metadata is readable in the browser and writable only from the backend [web: Clerk docs].
  - Why this matters: open creator sign-up on the demo would be open read access to the admin. Whether sign-up on the current Clerk instance is already open is **[not verified]**; if it is, this hole exists today.
  - Question for planner: What separates the two populations (a different metadata key, an explicit admin allow, a fail-closed "no admin role = no admin")? Is a test that a creator session gets 403/redirect on every admin route and action part of slice 1?

- **H2**: The draft assumes five adapters store orders. Two do.
  - Draft location: lines 83-84, 144, 159-160, 173.
  - Evidence: `OrderRepository` is implemented in `checkout-orders/src/in-memory-repository.ts` and `adapter-postgres/src/orders.ts` only; SQLite, Mongo and Convex have no order code [repo: grep of `packages/adapter-*/src`]. Postgres stores `items` as JSONB, so new optional line fields need no DDL [repo: `orders.ts:36`]. Catalogs (lines), `MediaStore`, goal votes and reviews are also Postgres-only [repo].
  - Why this matters: the "five adapters" risk is overstated for orders and unstated for the new entities (creators, designs, links, ledger, payouts, contests, votes, reports, audit log). Broadleaf (Convex) keeps orders in memory, so a ledger there has nothing durable to read.
  - Question for planner: Which adapters must each new entity ship on, given the multi-backend-showcase memory? Is the feature Postgres-only in v1, and is that said?

- **H3**: The draft assumes a 10-40 MB file can be uploaded through the store.
  - Draft location: lines 48-53, slice 1.
  - Evidence: the app sets `serverActions: { bodySizeLimit: "4mb" }` and the upload action caps at 4 MB [repo: `next.config`, `lib/printful-actions.ts:193`]. Vercel functions reject request bodies over 4.5 MB with 413 [web: Vercel docs]. Postgres `MediaStore` keeps bytes in a `BYTEA` column on a free-tier Supabase [repo: `adapter-postgres/src/media-store.ts`].
  - Why this matters: validation "on upload" (pixel size, DPI) needs the bytes on the server, and the server can't receive them on Vercel. Large files need a direct browser-to-storage upload, which is a storage service.
  - Question for planner: Where do the bytes go first, and who reads the pixel dimensions? Is the answer a storage product (see P3)?

- **H4**: The draft assumes the Printful file library accepts uploads. Its add-file call takes JSON, not bytes.
  - Draft location: lines 51-53 ("hands the file to the Printful file library (free, already authenticated)").
  - Evidence: `POST /v2/files` has an `application/json` body with a `url` field and no multipart form [web: OpenAPI spec mirrored on apis.io; the official page was too long to read to that section, so "Printful downloads from the URL" is inferred, not quoted]. The repo already works that way: placements carry `{ type: "file", url }` and "Printful downloads the file from the store's public URL" [repo: `adapter-printful/src/products.ts:112`, `lib/printful-actions.ts:203-206`]. `adapter-printful` has no file-library client at all [repo: grep `/files`]. The library needs the `file_library` token scope [web: Printful docs]; whether the store's token has it is **[not verified]**. Size limits conflict: 200 MB and 20,000 px in one Printful article, 100 MB in another [web].
  - Why this matters: the file must already sit at a public URL before Printful can take it, so the library can't be the first place it lands. This also contradicts "No new provider code" (line 68).
  - Question for planner: Is the Printful library still the default store once it needs a public URL first? Has anyone made one real call with the store's token?

- **H5**: The draft assumes print files are private. They are served from public URLs.
  - Draft location: §2, §3.
  - Evidence: `serveMediaFile` serves any id with no auth and `Cache-Control: public, max-age=31536000, immutable` [repo: `packages/media/src/media-store.ts`]. Printful needs a reachable URL for every print file.
  - Why this matters: a creator's full-resolution art is downloadable by anyone with the URL, and a taken-down or rejected file stays in caches for a year. Unreviewed uploads are hosted on the store's domain before moderation.
  - Question for planner: What is served publicly before approval (nothing, a watermarked preview)? How is a file removed on takedown, rejection or creator exit, in the store and in Printful?

- **H6**: The draft assumes an idempotency key of (orderId, skuId). One order can hold two lines of the same SKU.
  - Draft location: line 89.
  - Evidence: "By position, not SKU: two lines of one SKU can have different customized prices" [repo: `checkout-orders/src/service.ts:253`].
  - Question for planner: What identifies an order line (index, a new line id)? Does the refund event's `lines: [{ skuId, quantity }]` have the same problem?

- **H7**: The draft assumes `checkout.order.paid` reliably reaches the ledger.
  - Draft location: line 87.
  - Evidence: the bus is in-process; a failing handler is rethrown as an `AggregateError` after the others run, with no retry or outbox [repo: `core/src/event-bus.ts:26-45`]. The paid event fires inside a webhook-driven handler on a serverless function [repo: `service.ts:168-186`].
  - Question for planner: If the ledger write fails once, how is the royalty recovered (a reconcile job over paid orders)? Is that job in a slice?

- **H8**: The draft assumes refunds can be detected. Nothing in the repo knows about refunds, disputes or cancellation.
  - Draft location: lines 80-82, 95-97.
  - Evidence: no refund or dispute handling in `packages/payments/src` (Stripe adapter); PayPal passes refunded events to an optional callback and publishes nothing [repo: `adapter-paypal/src/index.ts:61`]. `OrderStatus` includes `"cancelled"` but no code sets it [repo: grep]. Chargebacks can arrive after a 30-day hold **[not verified: card-network windows]**.
  - Why this matters: slice 4 is new behaviour in every payment adapter and an admin refund action that moves money, not just an event name. A refund by `amount` with no lines has no defined allocation.
  - Question for planner: Is a real refund (money back through Stripe/PayPal) in scope, or only recording one? How does an amount-only refund or a dispute map to ledger lines?

- **H9**: The draft assumes `unitCost` is the cost of the sale.
  - Draft location: lines 77-79, 92-94.
  - Evidence: `printfulUnitCostCents` is the product price plus extra placements [repo: `adapter-printful/src/catalog.ts:367-378`]. It leaves out shipping, payment fees, tax and any later Printful price change. `Sku` has no cost field today [repo: `core/src/schema.ts:133`]. The public MCP `get_product` returns raw SKU objects [repo: `ai-interface/src/handlers.ts:61-62`], so a `costCents` on `Sku` would publish the store's wholesale cost.
  - Question for planner: Where is cost stored so public surfaces never return it? Does the "margin guard" promise more than the cost data supports?

- **H10**: The draft rates self-purchase farming "low risk" on one case only.
  - Draft location: lines 157-158.
  - Evidence: the demos take sandbox payments unless a Stripe or PayPal key is set [repo: `lib/services.ts:721-723`], so on the print-shop demo paid orders cost nothing and the ledger fills with fake royalties. Other routes the draft doesn't weigh: stolen cards (payout before the chargeback), line-scoped promo codes, per-creator rate overrides, anonymous agent checkout, and any contest or badge decided by sales.
  - Question for planner: Does the demo ledger run on sandbox payments, and how is it labelled? What stops payout on orders later disputed? Are sales ever an input to a prize?

- **H11**: The draft assumes the community-goals vote repository fits contest voting.
  - Draft location: lines 114-116.
  - Evidence: `GoalVoteRepository.recordIfNew(goalId, voterKey, …)` dedupes per goal and the service bumps `Goal.voteCount` [repo: `community-goals/src/types.ts`, `service.ts:112-120`]; it is Postgres-only. One vote per contest vs one per entry isn't stated. The rate limiter lives in `agent-commerce` (see C2). Sybil cost is one email address per vote; Clerk email-verification settings are **[not verified]**.
  - Question for planner: One vote per entry or per contest? What makes a second account expensive? What do judges see when a pattern is "flagged"?

- **H12**: The draft assumes takedown plus attestation contains IP exposure. For a store that sells the goods itself, courts have said otherwise.
  - Draft location: lines 54, 59-61, 154-156.
  - Evidence: Zazzle and RageOn lost the DMCA safe harbor for products they made and sold; Zazzle faced a $460,000 willful-infringement verdict; Redbubble kept it where third parties printed and it was not the seller [web: Eric Goldman's blog, Proskauer; commentary, not the opinions]. The DMCA does not cover trademark or likeness claims. Here the store is the seller and merchant of record ("They design the clothes, we just sell it"). An indemnity from an individual designer may be worth little.
  - Why this matters: the store owner, a named individual, may be directly liable for a design an admin approved. Moderation makes the store a reviewer, not a passive host.
  - Question for planner: Has the owner been told that selling it yourself is the higher-liability shape, and does that need a lawyer before slice 3? Does the docs page say the takedown flow is not a safe harbor?

- **H13**: The draft assumes a rights attestation is enough of an agreement.
  - Draft location: lines 42, 54.
  - Evidence: nothing in the draft states the licence the creator grants (exclusive or not, territory, term, what happens on `withdrawn` or account closure, sell-off of live products, who owns mockups, AI-generated art, creator age). Design status has `withdrawn` but no rule for products already on sale.
  - Question for planner: Which of these are framework fields and flows (they change the data model) and which are only template text?

- **H14**: The draft assumes a store-set tax threshold is a safe default.
  - Draft location: lines 104-106.
  - Evidence: royalties report from $10 [web, as V3]; contest prizes fall under the $2,000 line for 2026 [web]. "Tax form on file" with no TIN storage means the owner collects W-9s by email. Foreign creators (W-8BEN, withholding) and backup withholding are not mentioned **[not verified]**.
  - Why this matters: a threshold of $600 or $2,000 typed in by a store owner would be wrong for royalties. With a $10 line, the gate is in effect "tax form before first payout".
  - Question for planner: Should the gate default to "form before any payout"? Is creator country collected at sign-up, and are non-US creators allowed in v1?

- **H15**: The draft assumes judged public voting keeps the contest a skill contest everywhere.
  - Draft location: lines 117-119.
  - Evidence: public voting that can be gamed can reintroduce chance, and states apply different skill-versus-chance tests [web: Kilpatrick guide, Revision Legal; general, no state-by-state check]. Whether handing over a design licence counts as consideration, state registration, and non-US entrants are **[not verified]**. Open question 6 (prize type) changes all of it.
  - Question for planner: Is `judging: "votes"` (votes alone decide) allowed at all, or only "judges" and "hybrid"? Does the contest slice wait on the owner's prize answer and a legal read?

- **H16**: The draft assumes each slice leaves a working store.
  - Draft location: lines 139-151.
  - Evidence and gaps: slice 1 (sign-in, upload) ships before slice 2 (moderation), so with `signup: "open"` on the demo, uploads arrive with no review or removal tool, and slice 1 rests on H1, H3 and H4. Slice 3 puts products on sale before slice 5 exists, so those sales earn nothing unless there is a backfill; slice 5 needs slice 4. Slice 6 pays out before any real refund path is proven (H8). Slice 7 needs a voter login no slice builds (V4). Slice 9 sends tarballs to shop.
  - Question for planner: Is creator sign-up held off on every live deployment until slice 2? Is there a backfill for sales between slices 3 and 5, or does 3 wait for 5?

---

## Unresolved tensions

- **U1**: "The store doesn't hold creator funds" versus a ledger with available balances, minimums, holds and negative carry-forward.
  - Draft location: lines 95-97, 101-103, 155-156.
  - Tension: a balance owed and withheld under a minimum is a debt to a third party that can sit for years. A negative balance means the creator owes the store. Whether paying one's own royalty debts is ever money transmission, and unclaimed-property rules, are **[not verified]**.
  - Question for planner: What happens to a balance under the minimum when a creator closes or is suspended? Is a negative balance ever collected?

- **U2**: Default off in the framework versus default open on a live public demo.
  - Draft location: lines 40-41.
  - Tension: print-shop is a public site on a shared free-tier Supabase with the owner's real Printful token, sandbox payments (H10) and the admin-viewer hole (H1). "A business decision with legal weight" is being made for the owner's own domain by a default.
  - Question for planner: Does the demo run invite-only or with seeded creators until the owner opts in?

- **U3**: The 15% net-price royalty is "easy to understand", but the margin guard changes it without the creator's say.
  - Draft location: lines 90-94.
  - Tension: store-run promotions lower the basis, and the guard caps the amount using a cost the creator can't see (and that is incomplete, H9). The ask said profit.
  - Question for planner: What does a statement line show when the guard applies? Can the store discount a creator's product without consent?

- **U4**: Takedown versus money already accrued or paid, and orders in production.
  - Draft location: lines 59-61 vs §6.
  - Question for planner: When a design is taken down for infringement, do pending, available and paid royalties reverse? What happens to orders Printful is already making?

- **U5**: "Agents can't vote or submit" versus no way to tell an agent from a person.
  - Draft location: lines 126-127.
  - Tension: agent commerce is on by default and anonymous; a browser-driving agent can sign up, tick the attestation and upload. Agents buying creator products is also the cheapest farming route (H10).
  - Question for planner: Is the rule a policy statement or an enforced control? If enforced, by what?

- **U6**: Moderation of everything by the store versus the ask's scale ("everything — we just let them submit").
  - Draft location: §3, open question 4.
  - Tension: every design, every report and every contest entry goes through one admin. The moderation list offers "request changes" but `Design.status` has no such state (draft lines 46, 57).
  - Question for planner: What is the expected volume and who reviews it? Is the status list complete?

- **U7**: Per-product brand set to the creator versus the store being the seller.
  - Draft location: lines 123-124.
  - Tension: `brand` is store-wide today [repo: `agent-commerce/src/feed.ts:64,129`]. Putting a creator's handle in `Product.brand` publishes it to feeds and JSON-LD; handles themselves can infringe ("nike"), and how the store presents who made the goods is a factor in trademark cases [web: Goldman].
  - Question for planner: Are handles and display names moderated? Is it `brand`, or a separate "Design by" property?

- **U8**: Slice 4 "can run parallel with 1-3" versus being the one change that reaches shop.mdostal.com.
  - Draft location: lines 144-145.
  - Tension: checkout-orders, payments and adapter-postgres are vendored by shop as tarballs; a refund action and new line fields arrive there on the next refresh whether or not shop uses creators.
  - Question for planner: Which slice-4 changes are inert for a store with creators off, and what test proves it?

---

## Convention violations

- **C1**: The draft and brief state repo facts that are wrong.
  - Evidence: "computed and dropped" (V1), "five adapters store orders" (H2), "No new provider code" (H4), "Clerk is already the admin login… a creator is a Clerk user with role creator" without the viewer fallback (H1).
  - Convention: global CLAUDE.md, "check the real resource before stating a fact".
  - Question for planner: Is the "what exists" material re-verified, with file references, before round 2?

- **C2**: Reusing `createRateLimiter` and the goal-vote repository pulls one subsystem into another.
  - Evidence: the limiter is exported from `@mercatus-liber/agent-commerce` [repo: `agent-commerce/src/index.ts:6`]; the vote ledger belongs to `community-goals`.
  - Convention: CONTEXT.md, "No subsystem package imports another subsystem's internals".
  - Question for planner: Do these move to a shared home, get duplicated, or get injected by the app?

- **C3**: Provider cost on the core `Sku` type.
  - Evidence: `Sku` is provider-neutral core schema; `costCents` comes from one provider's price list (H9).
  - Convention: adapters implement core interfaces; core does not carry adapter data.
  - Question for planner: Does cost belong on `Sku`, on the provider mapping, or in the creators package?

- **C4**: Missing backlog and glossary steps.
  - Evidence: the brief says the backlog row is #112 and new entities ship memory + Postgres; no slice adds the row or the glossary terms (V5). The backlog ends at #111 [repo: `.pHive/planning/epic-backlog.md`].
  - Question for planner: Which slice carries the backlog row, CONTEXT.md terms and the per-entity adapter list?

---

## Posture mismatches

- **P1**: The ask was "/plan and backlog"; the draft is a ten-slice build ending in a release.
  - Draft location: ask line 5 vs lines 139-151.
  - Memory: `feedback_dont-build-on-musings-or-paid-services` ("I have always wanted…" is thinking out loud; pin an ambiguous go-ahead to one thing).
  - Question for planner: Does the plan end at a backlog row and stories awaiting the owner's go, and does the draft say so?

- **P2**: Store operations inside a framework epic.
  - Draft location: lines 29-30, 41, 131-132, 150.
  - Memory: `feedback_ml-session-builds-plugins-not-store-ops`. Opening sign-up on a live site, registering a DMCA agent, collecting W-9s, paying people and running contests are store operations with a named person responsible.
  - Question for planner: Which of these does this session do on the demo, and which are documented for a store owner only?

- **P3**: The paid-services rule is respected for Stripe Connect and not examined elsewhere.
  - Draft location: lines 107-108 (blocked, correct), 37-39, 52-53.
  - Evidence: Stripe Connect is $2 per active account per month plus 0.25% and 25¢ per payout, and $2.99 per 1099 e-filed [web: Stripe pricing]; the draft gives no figures. Creators and voters become Clerk users on a plan whose limits are **[not verified]**. H3 and H4 point to blob storage, which costs money. A lawyer's review of the agreement and rules is a cost too. Reading "NEAR" as NEAR Protocol would add another.
  - Question for planner: Which of Clerk usage, file storage and legal review need the owner's yes before slice 1, with what cost shown?

- **P4**: A framework shipping legal templates.
  - Draft location: lines 42, 61, 117-119.
  - Tension: a creator agreement, official contest rules and DMCA guidance marked "not legal advice" will be used as written by store owners. The framework's posture is a composable substrate, not a compliance product.
  - Question for planner: Does the framework ship template text, or only the fields and a checklist of what a store must supply?

---

## Notes

- **Respected:** Stripe Connect is a blocked slice; sign-up is off by default in the package; TINs are not stored; the MLM reading is ruled out in the draft.
- **Not checked:** the current Clerk instance's sign-up mode and plan limits; the Printful token's scopes; a live `POST /v2/files` call; whether a paid sandbox order on print-shop submits a real Printful order; Supabase storage limits; card dispute windows; state contest law; money-transmission and unclaimed-property rules; foreign-payee withholding.
- **Printful search gap:** no source confirmed whether the file library accepts base64 in JSON. The OpenAPI mirror shows only a `url` string.
- **Case-law caveat:** the print-on-demand cases are from commentary summaries. An "Atari v. Redbubble" ruling was not found in the search and is not relied on.

## Out of scope (this pass)

Grill does NOT propose solutions, score quality, gate work, or prioritize findings. Each finding ends with a question for the planner; the planner's job is to revise the draft (or document accepted deviations) before stories are written.

Sources (web): [Printful files OpenAPI mirror](https://artifacts.apis.io/printful/openapi/printful-files-api-openapi.yml), [Printful API docs](https://developers.printful.com/docs/), [Printful max print file size](https://help.printful.com/hc/en-us/articles/360014066319-What-is-the-maximum-file-size-of-a-print-file), [Printful print file types](https://support.printful.com/hc/en-us/articles/41396495537553-What-type-of-print-files-does-Printful-require), [Vercel function limits](https://vercel.com/docs/functions/limitations), [Vercel FUNCTION_PAYLOAD_TOO_LARGE](https://vercel.com/docs/errors/FUNCTION_PAYLOAD_TOO_LARGE), [Clerk user metadata](https://clerk.com/docs/guides/users/extending), [Tipalti 1099 for royalties](https://tipalti.com/blog/1099-for-royalties/), [CU controller 1099 reporting](https://www.cu.edu/controller/news/office-university-controller-news/december-16-2025-edition/irs-1099-reporting), [NATP $2,000 threshold](https://www.natptax.com/news-insights/blog/form-1099-filing-changes-under-the-new-2-000-threshold/), [Goldman: Greg Young v. Zazzle](https://blog.ericgoldman.org/archives/2017/06/dmca-safe-harbor-doesnt-protect-zazzles-printing-of-physical-items-greg-young-v-zazzle.htm), [Goldman: Feingold v. RageOn](https://blog.ericgoldman.org/archives/2020/07/print-on-demand-vendor-doesnt-qualify-for-dmca-safe-harbor-feingold-v-rageon.htm), [Goldman: Wallshoppe v. Redbubble](https://blog.ericgoldman.org/amp/archives/2024/07/dmca-512c-helps-redbubble-defeats-copyright-lawsuit-wallshoppe-v-redbubble.htm), [Goldman: Canvasfish v. Pixels](https://blog.ericgoldman.org/archives/2024/03/print-on-demand-services-face-more-legal-woes-canvasfish-v-pixels.htm), [Proskauer: Zazzle verdict reinstated](https://www.proskauer.com/blog/online-willful-infringement-standard-clarified-zazzle-jury-award-reinstated), [Stripe Connect pricing](https://stripe.com/connect/pricing), [Stripe Connect 1099](https://stripe.com/connect/1099), [Kilpatrick sweepstakes and skill contests guide](https://ktslaw.com/-/media/2019/advertising-law-guidessweepstakes--skill-contests012019final.pdf), [Revision Legal online contest laws](https://revisionlegal.com/internet-law/online-contest-laws).
