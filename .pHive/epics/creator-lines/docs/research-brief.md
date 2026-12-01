# Research brief: creator-lines (2026-11-30)

Checked in the repo at `feat/creator-lines` (from master d257920). Facts only; "not found" means searched and absent.

## Reusable today
| Need | What exists | Where |
|---|---|---|
| Lines (a named collection with its own landing page, schedule, scoped search and promos, BI by line) | `Catalog { kind: "master"\|"sales", masterCatalogId, hero, sections, activeFrom/To }`, `assignProductToCatalog`, `listProductsInCatalog`, `getCatalogLanding`, `applyCatalogWindowToProducts` (epic 110) | `packages/catalog/src/catalog-entity.ts` |
| Tag a product with an owner | `ProductAttribute { productId, key, value, facetable }`, `setAttribute`/`listAttributes` | `packages/catalog/src/service.ts` |
| Turn art into a POD product | `planPrintfulProduct` (SKUs with `costCents`, `marginCents`), `applyPrintfulProduct`, `setPrintfulArt`, `printfulMockupRequest`/`printfulMockupImages`, `printfulReadiness` (`no-art`, `below-cost`, ...), `publishPrintfulProduct`; plain functions with injected deps | `packages/adapter-printful/src` |
| Print-area sizing | `layoutsAtDpi`, `layoutsFromPrintAreas`, `printCoverage`; admin-ui `artFitWarning` | `packages/print-art`, `packages/admin-ui` |
| Store bytes | `MediaStore { put, get, urlFor }`, max 10 MB, PNG/JPEG/WebP/GIF; Postgres impl | `packages/media`, `adapter-postgres/src/media-store.ts` |
| One vote per voter | `GoalVoteRepository.recordIfNew(goalId, voterKey, createdAt)`; Postgres impl | `packages/community-goals` |
| Abuse limits | `createRateLimiter`, `clientKey`, Postgres `createPostgresRateLimitStore` | `packages/agent-commerce/src/rate-limit.ts`, `adapter-postgres/src/agent-limits.ts` |
| Moderation pattern | `ReviewStatus pending/published/rejected`, `listAllForModeration`, `moderateReview` | `packages/reviews` |
| Per-line promo codes | `Promotion { scope: "product", targetCollectionIds }` + `CollectionLookup` | `packages/promotions` |
| Paid-order trigger | `checkout.order.paid` on `EventBus`; plugins `init({events})`; outbound webhooks `KNOWN_EVENT_TYPES` | `packages/core/src/event-bus.ts`, `packages/plugins`, `packages/webhooks` |
| Admin components and routes | `CatalogGrid`, `BringOverForm`, `PlacementArtEditor`, `MockupGallery`, ...; routes `app/demo/[demoSlug]/admin/<section>/` behind Clerk | `packages/admin-ui`, `apps/reference-storefront` |
| Agent surfaces | `SellerDetails.brand` (store-level only) feeds the feed and JSON-LD | `packages/agent-commerce/src/feed.ts` |

## Gaps (each one is work in this epic)
1. **No creator identity.** Shoppers are a cookie; `AdminRole = owner|admin|viewer`; `adapter-clerk` is admin-only. No owner on products or catalogs.
2. **No store for uploaded print files.** print-art versions are code-defined copy, not uploads. MediaStore caps at 10 MB; the Printful upload action caps at 4 MB PNG/JPEG. No DPI or pixel checks on upload.
3. **Orders can't carry royalties.** `OrderLineItem { skuId, quantity, priceAtPurchase }`: no productId, no per-line discount (only order-level `discountTotal`; `PricingAdjustment.items[].unitAmount` is computed and dropped). No refund or return model in core. SKU cost (`costCents`) is computed during Printful planning and thrown away.
4. **No money-out.** No Stripe Connect, transfers or split payments; `accounting-sync` pushes orders to QuickBooks, it is not a payout ledger.
5. **No takedown/report flow** and no content-policy surface.
6. **No person/author type in the CMS** (Sanity maps only `page`).
7. **Brand is store-wide** in the agent feed and JSON-LD.

## Conventions
Packages are plain nouns under `@mercatus-liber/*`, adapters `adapter-<vendor>`. Next subsystem doc is `docs/subsystems/29-*.md`. Backlog row goes in `.pHive/planning/epic-backlog.md` as #112. Every persisted entity ships memory + Postgres (+ SQLite/Mongo/Convex where the epic-110 pattern did; Convex needs a schema deploy).

## inconsistency_risk_signals
- "Multi level" in the ask can read as MLM; the intent is creators running lines, not recruiting.
- "NEAR" may mean near-term or NEAR Protocol.
- Royalty "cut of the profits" needs a cost basis the system doesn't store.
- Payouts and tax forms pull toward paid services and PII the owner hasn't approved.
- Contests with prizes and public voting carry legal and fraud exposure.
- Large uploaded print files vs the 10 MB / 4 MB limits.
