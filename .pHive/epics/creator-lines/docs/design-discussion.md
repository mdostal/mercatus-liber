# Design discussion: creator lines (2026-11-30)

## Ask (verbatim)

"Multi level shop is another thing you need to /plan and backlog -- I have always wanted a shop where people
can go, upload their own design, and make a cut of the profits off the design -- then we just run design
contests and letother people design the clothes, everything -- we just let htem submit designs -- and now that
makes more sense than anything -- we should tack it on NEAR and let people run their own lines, their own
printed goods, their own bits of it etc and they just do the design, we do the shop, we do the line, we do the
marketing, and we push and do contests around them selling etc.   They design the clothes, we just sell it."

## Goal

Any Mercatus Liber store can open itself to outside designers. A designer signs up, uploads art, agrees to the
store's terms, and once the store approves it, the art becomes print-on-demand products in a **line under the
designer's name**. Every sale accrues the designer a royalty in a ledger they can see. The store runs **design
contests** that feed the same pipeline. The store does the rest: catalog, checkout, fulfilment, marketing.
Agents can find and buy creator products like any other (agent commerce stays on by default).

Words used below: **creator** (an outside designer), **design** (one submitted piece of art plus its
placements), **creator line** (an epic-110 sales catalog owned by a creator), **royalty** (the creator's
share of one sold item), **payout** (money actually sent).

Not MLM: there is no recruiting, no downline, no earnings from other people's sign-ups. "Multi level" here
means the store has lines run by many creators. A creator's only income is royalties on their own designs
(plus contest prizes).

Shape: one framework package, **`@mercatus-liber/creators`**, persistence in the usual adapters, admin and
creator UI components, reference-storefront wiring on the print-shop demo, docs. shop.mdostal.com is the
first consumer and adopts it on its own session's schedule.

## Proposal

### 1. Creators and sign-in
`Creator { id, handle, displayName, bio, avatar, links, status: applied|active|suspended|closed,
authSubject, agreement: { version, acceptedAt }, royaltyRateBps?, createdAt }`.
- Creators need a real login (shoppers are cookie-only today). Add a **`CreatorAuth` port** with a Clerk
  implementation in `adapter-clerk` (Clerk is already the admin login; a creator is a Clerk user with
  `publicMetadata.role = "creator"`). No new vendor.
- Store setting `creators.signup: "open" | "invite" | "off"`. Default **off** in the framework (it's a
  business decision with legal weight), **open** on the print-shop demo.
- Agreement text is store-owned and versioned; the framework ships a template marked "not legal advice".

### 2. Designs and uploads
`Design { id, creatorId, title, description, tags, files: [{ placement, mediaKey, widthPx, heightPx,
dpiAtTarget }], status: draft|submitted|in_review|approved|rejected|withdrawn|taken_down, rightsAttestation:
{ agreementVersion, attestedAt }, contestId?, reviewNotes?, createdAt }`.
- Validation on upload: PNG (transparency) or JPEG; pixel size checked against the target print area via
  print-art `layoutsAtDpi` (warn under 150 DPI, refuse under 100); byte cap configurable.
- **Storage:** print files are large (a full-front 4500x5400 PNG is commonly 10-40 MB). MediaStore's 10 MB
  cap and Postgres-backed storage don't fit. Proposal: a `DesignFileStore` port; default implementation
  hands the file to the **Printful file library** (free, already authenticated) and keeps only the id and a
  preview in MediaStore. Other stores can plug blob storage.
- Rights attestation is required to submit (checkbox bound to the agreement version).

### 3. Moderation and takedowns
- Admin queue (reviews-package pattern): approve, reject with a reason the creator sees, request changes.
  A checklist: original work, no trademarks/celebrity likeness, content policy, print quality.
- **Public "report this design"** on every creator product page → report queue. Takedown unpublishes every
  product made from the design, sets `taken_down`, notifies the creator, and is logged. Counter-notice and
  reinstatement are admin actions. The docs explain how a store designates a DMCA agent (the store's job).
- Audit log for every moderation action.

### 4. Design → products → line
- Admin (or, when the store allows, the creator) picks **product templates** the store has set up: a
  Printful catalog product, its placements, retail price rule. Approved design + template → existing
  `planPrintfulProduct` → `applyPrintfulProduct` → `setPrintfulArt` → mockups → `printfulReadiness` →
  publish. No new provider code.
- A **`DesignProduct` link** `{ productId, designId, creatorId, royaltyRateBps }` is stored by the creators
  package, plus a facetable `creator` attribute on the product for search and filters.
- Each active creator gets a **creator line**: an epic-110 sales catalog with hero, sections and a page at
  `/creators/[handle]`. Products join it with `assignProductToCatalog`. Line-scoped promo codes and
  BI-by-line come free from epic 110.

### 5. Orders that can pay royalties (core change)
Royalties need a per-item net amount and a cost. Today neither survives checkout.
- `OrderLineItem` gains `productId`, `netUnitAmount` (after the promotion's allocation) and `unitCost?`
  (cost snapshot). The discounted unit amounts checkout already computes get persisted instead of dropped.
- `Sku` gains `costCents?`, written by the Printful bring-over (it is computed now and thrown away).
- Core gains a **refund event**: `checkout.order.refunded { orderId, lines?: [{ skuId, quantity }], amount }`
  emitted by an admin "refund" action and by payment adapters that receive refund webhooks. Plus the
  existing `cancelled` status.
- Every adapter that stores orders (memory, Postgres, SQLite, Mongo, Convex) migrates; old orders read with
  the new fields absent.

### 6. Royalty ledger
- On `checkout.order.paid`, for each line whose SKU's product has a `DesignProduct` link: append
  `RoyaltyEntry { id, creatorId, designId, orderId, skuId, quantity, basisCents, rateBps, amountCents,
  status: pending|available|paid|reversed, availableAt, createdAt }`. Idempotent per (orderId, skuId).
- **Basis (owner decision, default proposed):** a percentage of the **net item price** (after discounts,
  before tax and shipping). Default 15% with per-creator and per-design overrides. It is easy for creators
  to understand and doesn't depend on cost data. A **guard** caps a royalty at the item's margin when
  `unitCost` is known, so a deep discount never makes the store pay to sell. "Share of profit" is offered
  as the alternative basis (`basis: "net" | "margin"`).
- Hold period (default 30 days after paid, so refunds and chargebacks land first) moves `pending` →
  `available`. A refund appends a negative `reversed` entry; if already paid, it carries forward against
  the next payout.
- Statements per creator per month; CSV export for the store's bookkeeping.

### 7. Payouts
- `PayoutAdapter` port. **v1 ships `manual` only:** a payout run lists creators whose available balance
  is over the store's minimum; the owner pays them however they like (PayPal, bank) and records the
  reference; entries become `paid`.
- **Tax forms:** the framework does not collect or store TINs in v1. It tracks yearly paid totals per
  creator and blocks payouts once a creator passes a store-set threshold until the admin marks "tax form
  on file". The docs say to check the current IRS reporting thresholds; the framework doesn't hard-code them.
- **Stripe Connect** (it handles onboarding, KYC and 1099s) is a separate, blocked story: a paid service
  with money-movement implications, needs the owner's go.

### 8. Contests
`Contest { id, slug, title, brief, rulesUrl, productTemplateIds, prize, opensAt, submissionsCloseAt,
votingClosesAt, judging: "votes"|"judges"|"hybrid", status: draft|open|voting|judging|closed }`.
- Entries are designs with `contestId`, going through the same moderation.
- Voting reuses the community-goals one-vote-per-key repository. The voter key is a signed-in account. Votes
  are rate-limited per IP and account, and unusual patterns (a burst of votes, many new accounts) are flagged
  for the judges rather than auto-rejected. Displayed counts are delayed during voting.
- **No purchase necessary.** Winners are chosen by judges or by judged votes, not by chance. The framework ships
  an official-rules template (eligibility, 18+, void where prohibited, prize, how winners are picked).
  Not legal advice.
- The winner's design goes through the §4 pipeline with a "Contest winner" badge in a contest line.

### 9. Marketing and agents
- Creator page, line page and contest page are real routes with JSON-LD; `Product.brand` / "Design by"
  per product (agent-commerce gets a per-product brand override in the feed and JSON-LD).
- Agent tools (read-only): `list_creators`, `get_creator_line`, `list_contests`; product results include the
  creator. Agents can buy creator products like any other. **Agents can't vote or submit** (a human
  attests rights).
- Share kit on the creator dashboard: mockup images and links with `?ref=<handle>` (attribution recorded in
  analytics; a referral bonus is out of scope).
- Webhook events: `creators.design.approved`, `creators.product.published`, `contests.opened`,
  `contests.winner`. flayr can pick these up for campaign beats via store-api; the flayr side belongs to the
  flayr session.

### 10. Creator dashboard and admin
- `/creator` (creator login): profile, upload, submissions with status and reasons, products, sales and
  royalties (pending/available/paid), statements, share kit, contests.
- Admin: Creators, Moderation (designs and reports), Contests, Royalties and payout runs.

## Slices (each its own PR, each leaves a working store)
1. Creators and sign-in, design upload with validation and file store, attestation. *A creator can sign in
   and submit.*
2. Moderation queue, reports, takedown, audit log. *Admin can approve, reject or take down.*
3. Design → products → creator line and page. *Buyers can buy a creator's product.*
4. Orders carry `productId`/`netUnitAmount`/`unitCost`, SKU cost, refund event (all adapters). *Can run
   parallel with 1-3.*
5. Royalty ledger, hold, reversals, statements, creator earnings view, admin report.
6. Manual payouts, minimums, tax-form gate.
7. Contests: entries, voting, judging, winner pipeline, rules template.
8. Agent and marketing surfaces: per-product brand, agent tools, share kit, webhooks, store-api.
9. Docs (subsystem 29, docs-site page, templates), create-store option, release, tarballs to shop.
10. *(Blocked on owner)* Stripe Connect payout adapter.

## Risks
- **Legal.** IP infringement on uploaded art, contest law, tax reporting, money transmission. Mitigations: off by
  default, attestation, moderation before anything is published, takedown flow, templates marked "not legal advice". The
  store doesn't hold creator funds in a separate account; royalties are store expenses it pays.
- **Fraud:** self-purchase to farm royalties (net-price royalty < price, so it costs money: low risk;
  cap with the margin guard), vote stuffing (see §8), stolen art (moderation, reports).
- **Core order change** touches every adapter. Mitigation: optional fields, read-old-orders tests per
  adapter.
- **Printful file library** as default storage ties uploads to Printful; Printify stores need their own
  store (epic 111).

## Open questions for the owner
1. "NEAR": near-term priority, or NEAR Protocol (crypto payouts/NFTs)? Plan assumes near-term.
2. Royalty basis and default: % of net price (proposed 15%) or % of profit?
3. Payouts v1: manual (proposed), or approve Stripe Connect now?
4. Who turns an approved design into products: admin only (proposed v1), or creators pick templates?
5. First consumer: the print-shop demo (proposed) then shop.mdostal.com when its session adopts?
6. Contest prizes: cash, royalty boost, or merch? (Affects the rules template.)

## Scale
Large: new package, core order schema change across five adapters, legal-sensitive flows, ~10 slices.

## Revision after grill round 1 (2026-11-30, 38 findings; see grill-record.md)

The round-1 draft got four repo facts wrong (C1). They're corrected here, with references, and the decisions below
replace the matching parts of the proposal above.

### Corrected facts
- **`priceAtPurchase` is already the net amount after discounts.** `startCheckout` writes the promotion-adjusted
  unit amount, and `spreadCartDiscount` spreads cart-scope discounts across lines
  (`checkout-orders/src/service.ts:254-270`, `promotions/src/service.ts:133-166`). What's missing is the
  **list price**, `productId` and a **line id**. `netUnitAmount` is dropped. (V1)
- **Order types live in `checkout-orders`, not core.** Events are plain strings. Only memory and Postgres store
  orders; Postgres keeps `items` as JSONB, so new optional line fields need no DDL. (V2, H2)
- **Printful's add-file call takes a `url`, not bytes, and there's no file-library client.** Uploads can't go
  through the store's own functions either: Vercel rejects bodies over 4.5 MB and the app caps them at 4 MB. (H3, H4)
- **A Clerk user with no admin role resolves to `viewer`,** and the admin layout only checks that a session
  exists. The live Clerk instance (`more-lark-7491`) has sign-up mode **`public`** with no allowlist (read from
  its public `/v1/environment`, 2026-11-30). A browser request for `/demo/print-shop/admin/orders` redirects to
  Clerk sign-in. Not tested end to end (that would mean creating an account on the owner's instance), but by
  the code path, **anyone who signs up can view the admin today**. This is a security fix that stands on its
  own; it goes first and doesn't wait on this epic. (H1)

### Decisions
1. **Story 0, admin fails closed.** Admin access needs an explicit admin role under its own metadata key
   (`mlAdminRole`). Absent or unknown means no admin access, so the layout and actions return 403. A test covers
   every admin route and server action for a session with no role. `listAdminUsers` lists only users with a role.
   Owner action: switch the Clerk instance's sign-up mode to Restricted until creators launch.
2. **Identity.** One non-admin account port, `MemberAuth` (Clerk implementation), covers creators and contest
   voters. A member is a Clerk user. Creator status lives in the creators package, not in Clerk metadata, so the
   admin role and creator status never share a key. (H1, V4)
3. **Order data (checkout-orders).** `OrderLineItem` gains `lineId`, `productId` and `listPriceAtPurchase`, all
   optional so old orders still read. Add `recordRefund(orderId, lines: [{ lineId, quantity }] | "all", reason)`
   (bookkeeping only, no money moves) and publish `checkout.order.refunded`. The Stripe and PayPal adapters map
   their refund and dispute webhooks onto it: a dispute holds the order's earnings, a lost dispute reverses them.
   Real refunds stay in the processor's dashboard. With creators off, this is inert, and a test proves it. (H6, H8, U8)
4. **Earnings basis: a % of the list price at purchase,** default 15%, with per-creator and per-design rates.
   Store promotions don't reduce creator earnings; the store funds its own discounts (U3). Cost is never stored on
   `Sku`: it lives on the creators package's `DesignProduct` link and is never returned by public surfaces (H9, C3).
   The margin check moves from sale time to **publish time**: a product can't publish if earnings at list price
   plus cost exceed the price (a new `printfulReadiness`-style code). The owner can still choose `basis: "margin"`.
   UI wording is "earnings"; whether it's characterized as a royalty for tax is the owner's accountant's call.
   The docs flag that royalties are reported on 1099-MISC from $10 [web; verify]. (V3)
5. **Earnings ledger before anything sells.** Slice order changes so products can't be sold under a creator until
   the ledger exists (H16). Entries are keyed by `(orderId, lineId)`. A **reconcile job** re-derives entries from
   paid orders, so a failed event handler loses nothing (H7). The hold period defaults to **60 days**,
   configurable. Earnings from sandbox-mode orders are marked `test` and are never payable (H10). Earnings where the
   buyer's email matches the creator's are flagged for review.
6. **Takedown and earnings.** A takedown freezes the design's unpaid earnings (`held`) until resolution. Paid
   earnings are not clawed back automatically. Orders already in production are listed for the admin to cancel
   with Printful by hand. Products are unpublished and files deleted from storage and Printful. (U4)
7. **Balances (U1).** On closure, any positive balance is payable with no minimum. Negative balances are never
   collected, only offset against future earnings, then written off on closure. The docs flag
   unclaimed-property rules as the store's responsibility.
8. **Tax gate (H14).** By default, a tax form must be on file **before the first payout**, not after a
   threshold. Country is captured at sign-up. v1 allows US creators only by default, and the store can widen
   that. No TINs are stored.
9. **Uploads (H3-H5).** A `DesignFileStore` port: `createUploadUrl` (the browser uploads straight to private
   storage), `inspect` (reads the PNG/JPEG header with a range read to get pixel size, so the server never needs
   the whole file), `signedReadUrl(ttl)` and `delete`. The reference implementation uses **Supabase Storage** on the
   existing project with a private bucket. Free-tier limits are [not verified], so the owner confirms before
   slice 2. Nothing is public before approval; admins review through short-lived signed URLs. After approval,
   Printful gets a signed URL and copies the file, and the public sees only Printful mockups.
10. **Persistence (H2).** v1 ships memory and Postgres for every new entity: creators, designs, design-product
    links, lines, earnings, payouts, contests, votes, reports and the audit log. The feature refuses to switch on
    without durable repositories, so Broadleaf/Convex and Northline/Mongo don't offer it in v1. Their adapters
    are later stories. This deviates from the multi-backend showcase memory on purpose: the money ledger lands on
    one well-tested store first.
11. **Contests (H11, H15, V6, C2).** Judging is `judges` or `hybrid` only (votes build a shortlist, judges
    pick). There is no votes-only mode. Each voter gets one vote per entry, up to N per contest, and must be a
    member with a verified email (Clerk captcha is on). The contest vote repository lives in the creators package
    and mirrors the community-goals pattern without importing it. The rate limit is passed in (`allow`), the
    same way `createAgentRoutes` takes it. **Sales contests are out of scope** (different legal shape). The
    contest slice waits on the owner's prize answer.
12. **Agents (U5).** No agent tool submits or votes. Submitting needs a signed-in member, Clerk captcha and the
    attestation. That's a control, but it won't stop a browser-driving agent; the docs say so plainly. Agents
    browse creators, lines and contests and buy as usual.
13. **Attribution (U7).** The feed and JSON-LD `brand` stay the store's. Products carry "Design by <name>" in
    copy and as JSON-LD `additionalProperty` `designer`. Handles are moderated against a reserved list (brands,
    "admin", the store's name).
14. **Licence fields (H13).** `Design.licence = { exclusive, sellOffDays, aiAssisted }`. `withdrawn` unpublishes
    after `sellOffDays` (default 0). The creator attests they're 18+ and gives their country. Status adds
    `changes_requested` (U6). Submissions per creator per day are capped.
15. **Lines (V5).** Ownership lives in the creators package as `CreatorLine { catalogId, creatorId }`. The
    existing `/lines/[lineSlug]` renders the creator header when a line is owned, and `/creators/[handle]`
    redirects to it. CONTEXT.md gains: creator, design, creator line, earnings, payout, contest.
16. **Legal (H12, H15, P4).** The framework ships the fields, flows and a **checklist of what a store must
    supply** (agreement, licence terms, content policy, DMCA agent, contest rules, tax forms), not legal template
    text. The docs say plainly that a store that makes and sells the goods is not protected the way a marketplace
    is (Zazzle, RageOn), that takedown is not a safe harbor, and that a lawyer should review before a live launch.
17. **Scope and posture (P1-P3).** This plan ends at a backlog awaiting the owner's go. This session builds the
    framework and the print-shop demo wiring. The demo is **invite-only with seeded demo creators and sandbox
    earnings**, never open sign-up (U2). Running a real creator program on shop.mdostal.com is a store operation
    for the owner and the shop session. Costs to approve before the slices that need them: Supabase Storage
    (slice 2), Clerk member accounts (slice 2; free-tier MAU limit [not verified]) and a lawyer before any live
    launch. Stripe Connect stays a blocked story. NEAR Protocol is not planned.

### Revised slices
0. Admin fails closed (security, ships now on its own).
1. Order lines: `lineId`, `productId`, `listPriceAtPurchase`; refund/dispute recording; Stripe and PayPal mapping.
2. Creators: member sign-in, creator profiles, invite/apply, design upload to private storage, inspection,
   attestation, licence fields, **plus** the moderation queue, reports, takedown and audit log. (Upload ships
   together with review.)
3. Earnings ledger, cost on links, publish-time margin check, reconcile job, holds, test-mode marking, statements,
   creator earnings view.
4. Design → products → creator line and page, "Design by", reserved handles. *Buyers can buy; earnings accrue.*
5. Manual payouts, tax-form gate, closure rules.
6. Contests (waits on the owner's prize answer).
7. Agents and marketing: read-only agent tools, share kit and `?ref=`, webhooks, store-api.
8. Docs: subsystem 29, docs site, store checklist, create-store option, CONTEXT terms, backlog closeout.
9. *(Blocked on owner)* Stripe Connect payouts.
10. *(Later)* Mongo/SQLite/Convex repositories for creators.

### Still open for the owner
NEAR meaning; earnings basis and default rate; manual payouts v1; contest prize type; Supabase Storage and Clerk
member accounts; flipping Clerk sign-up to Restricted now; legal review before any live launch.

## Owner decisions (2026-12-01)

Answers given through the planning questions, quoted where they set direction.

1. **Admin hole: fix now.** Shipped separately as PR #99 (`fix/admin-fail-closed`). A Clerk account alone is no longer
   admin access. The public demo opts in to read-only browsing with `ADMIN_OPEN_VIEWER=on`, and viewers never see buyer
   details. cl-00 is done once #99 merges.
2. **Earnings are deals, not one rate.** "Customizable just like everything else -- we should be able to set it PER (if we
   had a deal with shaq he isn't going to want the same deal as everyone else) AND it should have it capable of being a
   bit more complex where they could have both. HOWEVER, the default and BASE version should be a % of list price."
   - Design: an `EarningsDeal` holds one or more **components**, each a percentage of the list price at purchase, a
     percentage of margin, or a fixed amount per item. An item's earnings are the sum of the components.
   - A deal attaches to a creator, a design or a line, plus a validity window. The most specific deal in force wins:
     design, then line, then creator, then the store default (15% of list).
   - Every earnings entry snapshots the deal and component amounts it used, so later changes never rewrite history.
   - The publish-time margin check runs the full deal.
   - This replaces the single `rateBps` / `basis` in decision 4 above (cl-03).
3. **Payouts.** "Manual first, stripe connect next, and we also should tie in with squarespace and other payment systems
   so that we could enable custom sign up with their own system or bank of preference."
   - cl-05 (manual) comes first and cl-09 (Stripe Connect) is next in line. Before building cl-09 I still show the
     current Stripe pricing and get a yes, per the paid-services rule.
   - Each creator picks a **payout method** from the adapters the store enables. More payout rails go to the long-term
     backlog (below).
4. **NEAR = near-term priority.** Blockchain options go to the long-term backlog, including "our own blockchain escrow
   option as we finish that off soon". That's the Dostal Tech escrow project (`mdostal/escrow`, Base chain; modes: bond,
   classic, multi-party split, tracking).

## Long-term vision (backlog beyond cl-10)
- **More payout rails:** PayPal Payouts, Wise, Square, bank transfer (ACH/SEPA) through the creator's bank of choice,
  and others behind the same `PayoutAdapter`. ("Squarespace" was named; Squarespace has no payout API I know of,
  [not verified], so I'm reading it as "Square and similar systems". To be confirmed.)
- **Richer deals:** advances recouped against earnings, minimum guarantees, volume tiers, time-boxed promo rates,
  co-designer splits on one design.
- **Escrow settlement:** settle creator earnings through the Dostal Tech escrow as a `PayoutAdapter`. Its multi-party
  split mode fits co-designer and contest-prize splits. Testnet first; real funds wait on the escrow project's own legal
  read (holding others' money can be money transmission).
- **Other chain options to research:** stablecoin (USDC) payouts; on-chain provenance for a design (a hash of the
  approved file and the creator, as proof of authorship); NEAR Protocol as an alternative chain. Research only. Nothing
  is built without the owner's go.
- **Sales contests and referral bonuses** (left out of v1 for legal and fraud reasons; they come back once there's a
  legal read).
- **Creator-run storefront themes** and custom domains per creator line.
