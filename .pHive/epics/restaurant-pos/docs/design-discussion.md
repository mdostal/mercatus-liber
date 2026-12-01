# Design discussion: restaurant plugin set (2026-12-01)

## Ask (verbatim)

"don wants a plugin set for mercatus liber to work at a restauarant. that enables PoS mode on a tablet with the sales
catalogs, a management view like we have that is focused on ingredients and the makeup of items and things -- the
ability for web catalogs vs the PoS ones -- a back of house view that enables it to tie to line orders or whatnot and
have ingredients and cards customized so they know what to make and the order, and the ability to attach bluetooth or
other printers for these sorts of things for reciepts and line cooks etc. THEN we add another separate plugins and
offerrings that would have to be separate repos for doing room maps and placement -- but those get backlogged onto the
github issues for reserved.ff.events as reserved is our venue rental service and that is where the physical venue
location, tables, etc should integrate adn tie in -- and that'll be another thing another day"

## Goal

A Mercatus Liber store can run a restaurant. Staff take orders on a tablet (PoS) from an in-house menu. The web menu
(online pickup ordering) is a separate catalog with its own items and prices. Managers see menu items as recipes made of
ingredients, with costs, allergens and stock. The kitchen sees each order as tickets per station, with build cards in
the order to make them. Receipts and kitchen chits print on Bluetooth, USB or network printers. Room maps and table
placement belong to **Reserved** (`firefly-events/venues`, reserved.ff.events) as GitHub issues there; ML only needs a
table id on an order.

Words: **menu item** (a product sold in a restaurant), **ingredient**, **recipe** (a menu item's ingredients and
build steps), **modifier** (a change to an item: "no onion", "extra cheese +$1"), **channel** (web or PoS), **ticket**
(an order's items for one kitchen station), **station** (grill, fry, cold, bar, expo), **chit** (a printed ticket),
**86** (mark an item unavailable).

## What exists (checked in the repo 2026-12-01; see research notes in the PR)
- **Sales catalogs** (epic 110): `Catalog { kind: "master"|"sales", masterCatalogId, sections, activeFrom/To }`, with
  many-to-many `assign(productId, catalogId)`. No channel, no price per catalog (price lives only on the SKU), and no
  availability per catalog.
- **Options:** `customization` has `ProductOption`/`OptionChoice` with prices via `PricingAttribute`, and choices are
  saved on order lines (`OrderLineItem.customization`). But picks are single-choice per option, and `LineCustomization`
  requires print-shop fields (`finish`, `colorMode`, `colors`). Restaurant modifiers don't fit without a refactor.
- **Inventory** is per SKU (`onHand`, `reserved`). There are no ingredients, recipes or units.
- **Orders:** the only way in is `startCheckout`, a hosted payment redirect; "paid" comes only from the payment
  webhook. There is no cash or in-person tender, no card-present adapter, no tips, no split checks. Tax is Stripe Tax on
  hosted Checkout only.
- **Fulfillment:** per-line records with statuses and a `manual` provider; `fulfillment.order.status_changed` event.
- **Events** are in-process only; outbound webhooks exist. No realtime (SSE, websockets).
- **No PWA or offline support, no printing** (ESC/POS, Bluetooth). Shipping labels are carrier PDFs.
- **Plugins:** `Plugin { name, init({ events }) }`, with no admin or route registry; admin sections are hand-made
  folders.
- **Roles:** owner/admin/viewer only, with no staff roles or PIN login.
- **Demos:** print-shop, northline, broadleaf; none is food.

## Proposal: four packages and a demo

### 1. `@mercatus-liber/menu`: recipes, ingredients, modifiers, channels
- `Ingredient { id, name, unit (g|ml|each|oz|lb…), costPerUnit, allergens[], onHand?, parLevel? }`.
- `Recipe { skuId, yield, components: [{ ingredientId, qty, unit }], station, prepSeconds, buildSteps[] }`. The build
  steps make up the kitchen card.
- `ModifierGroup { id, label, min, max, choices: [{ id, label, priceDelta, adjustments: [{ ingredientId, op:
  add|remove|extra|side, qty? }], station? }] }`. This is multi-select and attached to products. It's a new model
  rather than bending print-shop `customization`. Order lines carry `modifiers` (the snapshot) and `note`.
- **Channels:** `Catalog.channels?: ("web"|"pos")[]` plus a `PriceList { catalogId, skuId, price }` override, and
  per-channel availability (86 an item on the web only, or everywhere). This is a catalog-package change that all
  stores can use (wholesale vs retail too).
- **Costing:** plate cost from the recipe and ingredient costs, food cost %, an allergen matrix per item, and allergens
  shown on the web menu.
- **Depletion:** a paid or fired order consumes ingredients by recipe and modifiers. Low stock alerts at par, and an
  item auto-86s when an ingredient runs out (optional).

### 2. `@mercatus-liber/pos`: the tablet
- An installable PWA at `/pos` (staff only). Large touch targets, the PoS catalog's sections as tabs, modifier sheets,
  notes, order types (dine-in with table, takeout, pickup), coursing (hold and fire mains), and tabs left open.
- **Staff:** `StaffMember { id, name, role: cashier|server|cook|manager, pinHash }`. The device is signed in once by an
  admin, then staff switch with a 4-6 digit PIN. Manager PIN to approve voids, comps and discounts, each with a reason
  and an audit entry.
- **Payment in person:** a new `createInPersonOrder` path in checkout-orders with tenders: cash (with change due),
  "external terminal" (the card machine the restaurant already has, recorded as paid with a reference), and later a
  card-present adapter (Stripe Terminal or Square; paid service plus hardware, so the owner decides). Tips, split by
  item or evenly, and receipts by print or email.
- **Tax:** in-person orders can't use Stripe Tax, so the plan adds a `TaxRates` port with store-set rates by category
  (food, alcohol) as the default.
- **Offline:** the tablet keeps working through a Wi-Fi drop. Orders queue locally (IndexedDB) and sync with
  idempotency keys. Only cash and external-terminal tenders work offline.
- **Tables:** v1 is a simple `Table { id, name, section, seats }` list for dine-in orders, behind a `TableSource` port,
  so Reserved can supply floor maps later.

### 3. `@mercatus-liber/kitchen`: back of house
- **Kitchen display (KDS)** at `/kitchen`. Each order becomes one ticket per station (from the recipe's and modifiers'
  stations). The cards show build steps, components and modifiers, with "NO onion" and allergies highlighted. Tickets
  sort by course and fire time with timers; cooks bump and recall; an **expo** view shows a whole order coming together.
  Web orders flow in too, by pickup time.
- **Live updates:** no realtime exists, and Vercel functions don't hold long connections well. v1 is short polling
  (2-3 s) behind a `KitchenFeed` port. Supabase Realtime or Convex subscriptions are later adapters.
- Ticket state uses fulfillment line records (new statuses fired, cooking, ready, served) or its own entity (open
  question for the grill).

### 4. `@mercatus-liber/printing`: receipts and chits
- An ESC/POS encoder (text, bold, double size, cut, cash-drawer kick, QR) with receipt and chit templates.
- Transports behind a `PrinterTransport` port:
  - **Web Bluetooth** (Chrome on Android, desktop): pair once, then print.
  - **WebUSB** (Chrome).
  - **Cloud printing for network printers** (Star CloudPRNT, Epson Server Direct Print): the printer polls the store
    over HTTPS for jobs. This works from serverless and from any tablet, including iPads.
  - **Browser print** as a fallback for receipts.
- Routing: each station prints its own chit; receipts go to the front printer.

### 5. Demo and reference wiring
A fourth demo store, a diner (Postgres), with a seeded menu, ingredients, recipes, modifiers, web and PoS catalogs,
stations, staff with demo PINs, and a PoS and kitchen you can try in a browser. Agent commerce stays on by default for
the web menu (pickup), not for PoS.

### 6. Reserved (separate repo, GitHub issues only)
File in `firefly-events/venues`:
1. **Room maps:** a floor-plan editor per Space (walls, zones, fixtures).
2. **Table and seat placement:** tables with seats and shapes; layout presets (banquet, theater, classroom); capacity
   checks against `Space.attendeeLimits`.
3. **Table service integration:** expose a venue's tables and live status to ML's PoS `TableSource`, with shared ids.

This is backlog only: "another thing another day".

## Slices
0. Channels and price lists on catalogs (catalog package) and in-person orders, tenders and tax rates (checkout-orders).
1. Menu: ingredients, recipes, modifier groups, costing, allergens; admin management view; diner demo seeded.
2. PoS v1: PWA, staff and PINs, order entry with modifiers, cash and external-terminal tenders, tips, receipts by email.
3. Kitchen v1: tickets per station, build cards, bump and expo, polling feed; web orders included.
4. Printing: ESC/POS, Web Bluetooth, WebUSB, CloudPRNT; receipt and chit routing.
5. Depletion and 86: ingredient stock, par alerts, auto-86 per channel.
6. Offline PoS queue and sync.
7. Coursing, split checks, comps and voids with manager approval, tabs.
8. Docs (subsystem 29/30), create-store `--plugins restaurant`, backlog closeout.
9. *(Owner decision)* Card-present adapter (Stripe Terminal or Square).
10. *(Reserved repo)* Issues filed; ML `TableSource` adapter for Reserved once Reserved has tables.

## Risks
- iPads have no Web Bluetooth or WebUSB, so Bluetooth printing from an iPad needs a native app or a cloud printer.
- Restaurant service is unforgiving: a dropped ticket is a lost meal. Polling plus at-least-once delivery, and a
  printed chit as backup.
- Card-present payments mean hardware, fees and PCI scope; the "external terminal" tender avoids it in v1.
- Sales tax and tip rules vary by state.
- One-tenant-per-demo databases on the free tier.

## Open questions for the owner (and Don)
1. Don's hardware: iPad or Android tablet? Which printers (model, Bluetooth/USB/network)? Is there a card terminal already?
2. Online ordering in v1, or PoS and kitchen first?
3. Card-present payments: keep the current terminal (record only) or integrate one (Stripe Terminal / Square)?
4. Is Don's restaurant the first real consumer (a store of its own), or the demo first?
5. Menu size and stations (how many kitchen screens/printers)?

## Scale
Large: four new packages, catalog and checkout changes, a new demo, offline, device APIs.

## Revision after grill round 1 (2026-12-01, 45 findings; see grill-record.md)

The decisions below replace the matching parts of the proposal. Repo facts in "What exists" were re-checked with file
references by a research pass. Highlights:
- `Order` and `OrderStatus` (`checkout-orders/src/types.ts`);
- `Catalog` (`catalog/src/catalog-entity.ts`);
- `ProductOption` and `LineCustomization` (`customization/src/types.ts`, `core/src/schema.ts`);
- `InventoryAdapter` (`inventory/src/types.ts`);
- `Plugin { name, init({ events }) }` (`plugins/src/types.ts`).

This branch predates PR #99 (admin fails closed) and gets rebased onto master before merging (C4).

### Words (V1-V8; these go into CONTEXT.md in the docs slice)
- **Plugin set:** opt-in packages plus a `create-store --plugins restaurant` wiring. The `Plugin` interface can't add
  routes or admin screens today; adding that is out of scope (V1).
- **Channel:** a catalog's audience, `web` or `pos` (V2).
- **Modifier:** UI wording for a customization choice. No new model (V3, see decision 2).
- **Order:** one sale. **Tab:** an in-person order left open. **Ticket:** one station's share of an order.
  **Chit:** a printed ticket. "Check" means only the printed bill (V4).
- **86:** UI wording for "unavailable on a channel", stored with catalog availability. No new state (V5).
- **Table:** a physical dining table. **Zone:** an area of the floor (matching the Reserved issues). Catalog sections stay
  "menu sections" (V6).
- **Sent:** an order's items have gone to the kitchen; this replaces "fired" (V7).
- **Menu item:** a product. **Recipes hang off SKUs**, because sizes differ (V8).

### Decisions
1. **One `Order`, new channel (H1, H2, C1, V7).**
   - `Order` gains `channel: "web" | "pos"`. `cartId`, `shippingInfo` and the payment session become optional for pos.
   - New fields: `tableId?`, `tenders[]`, `taxTotal`, `tipTotal`, and in-person states `open → sent → paid → closed`.
   - checkout-orders gets `openOrder`, `addItems`, `send`, `settle(tenders)` and `void`. `startCheckout` is unchanged.
   - `expireUnpaidOrders` skips pos orders.
   - `checkout.order.paid` carries `channel`. Every existing subscriber is audited and made to skip pos where it should:
     Printful/fulfillment routing, order emails, BI.
2. **Extend customization, don't fork it (H15, V3).**
   - Picks allow several choices per option (`string | string[]`), with min/max per option.
   - The print-shop fields (`finish`, `colorMode`, `colors`) become optional on `LineCustomization`.
   - A choice can carry `adjustments` (ingredient add, remove, extra, side) that the menu package reads.
   - The cart and order keep the same snapshot, and agents keep the same choice list.
   - The current print-shop tests must stay green untouched.
3. **Availability on the web path (H3, U6).**
   - `startCheckout` and the payment-success handler refuse items unavailable on the web channel, a check that doesn't
     exist today.
   - A remaining race (web paid just as the PoS 86'd it) shows on the kitchen ticket as "86 conflict" for staff to resolve.
     Refunds are recorded with creator-lines cl-01's refund recording when that lands.
4. **Depletion (H4):** one trigger, `send` for pos and `paid` for web. A void before cooking restocks; after cooking it's
   recorded as waste.
5. **Tickets are written with the order, not by an event handler (H5, H21, U3, U4).**
   - `KitchenTicket { id, orderId, station, items: [{ lineId, qty, modifiers }], state: new|cooking|ready|bumped,
     sentAt, bumpedAt }` is its own entity, not a fulfillment record. It's saved in the same write as `send` / `paid`.
   - A reconcile job re-creates any missing tickets.
   - The KDS shows a red "not updating" banner when its last successful poll is older than 15 s.
   - **Printing moves into the same slice as the KDS**, so a chit is the backup from day one.
6. **Live updates and load (H6, H7, P2).**
   - The KDS polls a cheap, conditional endpoint (ETag, 304 when nothing changed) every 5 s by default.
   - A push adapter (Supabase Realtime on the existing project; free-tier limits [not verified]) is its own story.
   - Docs give the request budget per screen and per CloudPRNT printer.
   - The grill's estimate is about 2M requests a month for four screens at 2.5 s, against Vercel Hobby's 1M. Hobby is
     also non-commercial [web], so a real restaurant needs a paid Vercel plan or another host. That's for the owner and
     Don to decide.
   - The CloudPRNT endpoint is authenticated per printer, and jobs are a durable queue in the database.
7. **Printing reality (H8, H9).**
   - Web Bluetooth reaches BLE printers only, in Chrome on Android and desktop. Many receipt printers are Bluetooth
     Classic, and iPads support neither Web Bluetooth nor WebUSB [web].
   - Recommended setup: network printers with Star CloudPRNT or Epson Server Direct Print for the kitchen and the
     receipt, which works from any tablet. BLE printing is supported for Android setups that already own a BLE printer.
   - Exact printer models get verified with Don's hardware before the printing story starts.
8. **Device and staff auth (H11, H12, H20).**
   - An admin, signed in with an admin role (post-#99), **enrolls a device**. The device gets a long random token in an
     httpOnly cookie, scoped to one store and to pos or kitchen, revocable from the admin.
   - Staff PINs only pick *who* is working on an enrolled device: rate-limited, locked after 5 failures, hashed with a
     per-store secret. A PIN is never a credential on its own; the device token is the boundary.
   - Manager approval re-enters a manager PIN.
   - Routes: `/demo/[slug]/pos` and `/demo/[slug]/kitchen` (and `/pos`, `/kitchen` in single-tenant mode), gated by the
     device token, not Clerk.
9. **External-terminal tender (H13).** It's an unverified claim of payment, as at many small restaurants. Only staff can
   record it, an optional auth code or last-4 is captured, and an end-of-day report reconciles against the terminal's
   batch total. Voids need a manager.
10. **Tax (H14, P4).**
    - A `TaxRates` port; a store on it uses it for **both** web and pos orders, so totals match.
    - Stripe Tax stays the option for stores without it.
    - `Order` stores `taxTotal`.
    - The framework ships no tax rates. Rates, tip rules and their legal correctness are the store's.
11. **Allergens (H16).**
    - Staff-facing "contains (per recipe)", built from the ingredients the store entered, plus a guest allergy note that
      highlights the ticket.
    - The web menu shows them with a store-written disclaimer.
    - Cross-contact isn't modeled. Accuracy is the store's responsibility, and the docs say so.
12. **Persistence (H17, C3).** Memory + Postgres for every new entity:
    - ingredients, recipes, stations, tables, devices, staff, tickets, print jobs, tenders, price lists.
    - The restaurant feature refuses to turn on without durable repositories. Other backends are a later story.
13. **Demo (H18, P5, P1).**
    - No new public demo in v1. A seeded "diner" fixture drives tests and local dev, and Don's store is the real test.
    - Whether to add a public fourth demo, and on which backend, is the owner's call: a Mongo diner would honour the
      showcase memory, but Mongo has no order code yet.
    - A public PoS with demo PINs would need sandbox-only data and nightly resets.
14. **Online ordering (H19).** Pickup doesn't exist yet. Web pickup ordering (a pickup fulfillment option with time slots
    capped per slot) is its own slice and waits on Don's answer. Agent ordering of the web menu comes with it. Agents see
    channel availability and the allergen disclaimer.
15. **Seams (C2).** Restaurant packages reach catalog, checkout and inventory only through their public services, passed
    in by the app (the agent-commerce `deps` pattern).
16. **Reserved (U1, U2).**
    - Issues #319 (room maps), #320 (table placement) and #321 (ML integration) were filed at the owner's direct
      request ("those get backlogged onto the github issues for reserved.ff.events"), not as a scope overrun.
    - ML v1 keeps a plain `Table { id, name, zoneId, seats }` list as its built-in `TableSource`. A Reserved adapter
      follows #321.
17. **Generic catalog features (U5).** Channels, per-channel availability and price lists are their own story in the
    catalog package, useful to any store (wholesale vs retail).
18. **Scope and ops (P1, P3).** This plan ends at a backlog awaiting the owner's go. Setting up and running Don's
    restaurant (hosting plan, hardware, menu entry, staff) is store operations for the owner and Don, not this session.

### Revised slices
0. Catalog channels, per-channel availability and price lists; the web checkout availability check.
1. Orders: channel, open/sent/paid/closed, tenders, tax and tip totals, expiry exemption, paid-subscriber audit; `TaxRates`.
2. Customization generalized (multi-select, optional print fields, choice adjustments).
3. Menu: ingredients, recipes per SKU, stations, costing, allergens, management view; diner fixture.
4. Device enrollment, staff PINs, PoS v1 (online): tables, modifiers, cash and external-terminal tenders, tips, receipts.
5. Kitchen: tickets written with the order, reconcile job, KDS (polling, stale banner, expo), printing (ESC/POS,
   CloudPRNT/Epson SDP, BLE on Android), chit and receipt routing.
6. Depletion and 86 per channel, with void and waste reversal.
7. Coursing, split checks, comps and voids with manager approval, end-of-day report.
8. *(Waits on Don)* Web pickup ordering with slots, plus agent ordering.
9. Docs: subsystem 30, docs site, CONTEXT terms, create-store `--plugins restaurant`, backlog row 113.
10. *(Later)* Offline queue (Android first; server re-prices on sync).
11. *(Later)* Push feed adapter (Supabase Realtime).
12. *(Owner decision)* Card-present adapter (Stripe Terminal or Square).
13. *(After Reserved #321)* Reserved `TableSource` adapter.

### Open for the owner and Don
1. Tablet (iPad or Android) and printers (models, connection).
2. Existing card terminal.
3. Online pickup in v1?
4. Hosting plan for a real restaurant (Vercel Hobby is non-commercial).
5. A public fourth demo, and which backend.
6. Who runs Don's store setup.
