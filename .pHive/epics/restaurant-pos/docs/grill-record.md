# Grill Record — restaurant-pos

**Source draft:** `.pHive/epics/restaurant-pos/docs/design-discussion.md`
**CONTEXT.md substrate:** present (`.pHive/CONTEXT.md`)
**inconsistency_risk_signals:** absent (the epic folder holds only `design-discussion.md`; the draft cites "research notes in the PR", and no PR or research brief was found). Every claim was checked against the repo instead.
**round_number:** 1
**unresolved_count:** 45 (all answered in design-discussion.md "Revision after grill round 1"; 6 owner/Don questions remain)
**Generated:** 2026-12-01T00:00:00Z

Evidence key: **[repo]** is read from the code at `feat/restaurant-pos` (HEAD c97dc11). Note that this branch is one commit behind `origin/master`: PR #99 (90de768) is not in it, so admin-auth facts marked [repo: master] were read from that commit's diff. **[web]** is a vendor or reference page searched on 2026-12-01 (URLs at the end); most were read as search summaries, not full pages. **[not verified]** means it was not checked; treat it as an open question, not a fact. Nothing here is legal, tax or food-safety advice.

## Summary

- Vocabulary mismatches: 8 findings
- Hidden assumptions: 21 findings
- Unresolved tensions: 6 findings
- Convention violations: 5 findings
- Posture mismatches: 5 findings

---

## Vocabulary mismatches

- **V1**: The ask says "plugin set"; the draft proposes four packages with routes, admin screens and schema changes. A plugin here can do none of that.
  - Draft location: title, lines 47-99, slice 8 (`create-store --plugins restaurant`).
  - Reference: `Plugin { name, init(ctx: { events }) }` is the whole surface [repo: `packages/plugins/src/types.ts`]. `create-store` parses `--plugins` and passes the list to the scaffold and manifest [repo: `packages/create-store/src/cli.ts:31`, `scaffold.ts:55,85`]; what the scaffold does with a name beyond recording it is **[not verified]**. The draft itself says there is no admin or route registry (line 42).
  - Question for planner: Is "restaurant" a plugin, a set of subsystem packages, or a store template? What does `--plugins restaurant` have to do for a new store, and which slice builds that?

- **V2**: "Channel" is a third word for what the ask calls "web catalogs vs the PoS ones".
  - Draft location: lines 16-17 ("a separate catalog with its own items and prices"), 56-58 (`Catalog.channels`, `PriceList`), 65 ("the PoS catalog's sections").
  - Reference: `Catalog.kind` is `"master" | "sales"`, with no channel, price or availability [repo: `packages/catalog/src/catalog-entity.ts:35-48`]. CONTEXT.md has "Marketing catalog" and no "sales catalog", "channel", "menu" or "price list". The Goal says two catalogs with their own items; the proposal says one tag on a catalog plus an override table.
  - Question for planner: Is the PoS menu a sales catalog, a catalog tagged with a channel, or both? Can one catalog be on two channels with two prices, and which sentence in the draft is the definition?

- **V3**: "Modifier" duplicates "option / choice / pick / request", which already reach agents with a price delta.
  - Draft location: lines 24, 32-34, 53-55.
  - Reference: `ProductOption`, `OptionChoice` (with `status: "request" | "discontinued"`, `attributeId` for price) [repo: `packages/customization/src/types.ts:153-173`]; agent tools expose `choices?: { id, label, priceDelta?, available? }[]` [repo: `packages/agent-commerce/src/types.ts:210`].
  - Question for planner: When a shopper or agent reads the web menu, are a burger's choices "options" or "modifiers"? Does one product ever have both?

- **V4**: "Tab" means two things two lines apart, and "order", "check", "ticket" and "chit" overlap.
  - Draft location: line 65 ("sections as tabs"), line 66 ("tabs left open"), lines 24-26, slice 7 ("split checks ... tabs").
  - Reference: `Order` is one cart, one payment [repo: `packages/checkout-orders/src/types.ts`]. A "ticket" is also close to a `FulfillmentLineRecord` [repo: `packages/fulfillment/src/types.ts:23`].
  - Question for planner: Is a split check one order with several payments or several orders? Is an open tab an order? Which of these words gets a glossary entry?

- **V5**: "86" would be the fourth availability vocabulary.
  - Draft location: lines 26, 57, 61-62.
  - Reference: product/SKU `status` (cart refuses anything not `"active"`) [repo: `packages/cart/src/service.ts:71`]; customization `AvailabilityStatus`; agent feed `available` / `in_stock` from an optional `availableUnits` [repo: `packages/agent-commerce/src/catalog-view.ts:50-59`, `feed.ts:69`]; sale windows (`activeFrom/To`).
  - Question for planner: Which existing field does an 86 set, if any? If it is new state, which of the four existing readers must learn it?

- **V6**: "Table" and "section" each name two things.
  - Draft location: lines 65, 78-79, 109-111.
  - Reference: `CatalogSection` is a product group [repo: `catalog-entity.ts:21-25`]; the draft's `Table.section` is a floor area. Reserved has no table model: its schema has `Venue`, `Space`, `Booking`, `Location` and no table, seat or layout [repo: `firefly-events/venues`, `reserved/prisma/schema.prisma@development`].
  - Question for planner: What is the floor-area word, so it doesn't collide with menu sections? Is "table" owned by ML's glossary or by Reserved's?

- **V7**: "Paid" and "fired" are used as order states the system doesn't have.
  - Draft location: lines 61, 71 ("recorded as paid with a reference"), 88 ("fired, cooking, ready, served").
  - Reference: `OrderStatus = "pending_payment" | "abandoned" | "paid" | "fulfilled" | "cancelled"`; "paid" is set only by the `payments.payment.succeeded` handler [repo: `checkout-orders/src/service.ts:167-186`]. No literal `status: "fulfilled"` or `"cancelled"` assignment was found by grep [repo, grep only].
  - Question for planner: Does a staff-entered card reference mean the same "paid" that accounting and inventory react to? Where does "fired" live: order, line, or ticket?

- **V8**: "Menu item" is defined as a product, but `Recipe` hangs off `skuId`.
  - Draft location: line 23 vs line 51.
  - Reference: glossary: Product is the concept, SKU the purchasable variant.
  - Question for planner: Is a small and a large fries one recipe with a yield, two recipes, or one product with two SKUs? Which id does a ticket card show?

---

## Hidden assumptions

- **H1**: The draft assumes an in-person order fits the `Order` shape. Most required fields don't apply.
  - Draft location: lines 70-73, slice 0.
  - Evidence: `Order` requires `cartId`, `idempotencyKey`, `shippingInfo { name, email, address }`, `paymentSessionId`, `paymentRedirectUrl` [repo: `checkout-orders/src/types.ts`]. It has no tax, tip, tender, change, table, order type, course or staff field. The type's own comment says an order "is constructed fresh in exactly one place (startCheckout)" [repo: `types.ts:117`]. The reference app calls `expireUnpaidOrders({ olderThanMinutes: 60 })` in sandbox mode [repo: `apps/reference-storefront/lib/actions.ts:242`], which marks `pending_payment` orders abandoned and releases their stock.
  - Why this matters: an open tab that is `pending_payment` gets swept after an hour. A tab that is some new status is invisible to every existing reader.
  - Question for planner: What status is an unpaid dine-in order that the kitchen is already cooking? Is it an `Order` at all before payment, or a different entity that becomes one?

- **H2**: The draft assumes `createInPersonOrder` can reuse the paid event without side effects.
  - Draft location: line 70.
  - Evidence: `checkout.order.paid` has subscribers in account, accounting-sync (QuickBooks), internal-bi, inventory, promotions, and is referenced by webhooks and analytics [repo: grep of `packages/*/src`]. `checkout.order.placed` reserves SKU stock [repo: `inventory/src/subscriber.ts`].
  - Why this matters: a cash sale would post to QuickBooks sync, outbound webhooks and BI exactly like a web order, or silently not at all, depending on whether the event is published.
  - Question for planner: Which existing subscribers should see in-person orders, and does the event payload tell them the channel and tender?

- **H3**: The draft assumes an 86 stops web sales. Nothing in the web path checks stock or availability at payment time.
  - Draft location: lines 57, 61-62, slice 5.
  - Evidence: `reserve` "deliberately never throws on insufficient available stock" [repo: `inventory/src/types.ts`]. `startCheckout` checks sale windows and quote flags, not stock [repo: `service.ts:139-150`]. No code publishes an `inventory.stock.depleted` event; the name appears only as an example in a comment [repo: grep]. A cart outlives the 86, and a hosted payment page stays open after it (session lifetime **[not verified]**). There is no refund path in any payment adapter (creator-lines grill H8).
  - Why this matters: a web order for the last portion can be paid minutes after the PoS sold it. The kitchen then holds a paid ticket it can't make, with no way to give the money back from the system.
  - Question for planner: At which step is availability checked for a web order (add to cart, checkout start, payment webhook)? What happens to a paid order for an 86'd item?

- **H4**: "A paid or fired order consumes ingredients" has two triggers and no reversal.
  - Draft location: lines 61-62.
  - Evidence: dine-in fires before it is paid, so both triggers hit the same order. Voids and comps arrive in slice 7, depletion in slice 5. Recipe components carry their own `unit` next to the ingredient's `unit` (line 50-51), so conversion (oz to g, each to g) is implied and not designed. `InventoryAdapter` is keyed by `skuId` only [repo], so ingredient stock is a second stock system.
  - Question for planner: Exactly one event depletes: which? What restores stock on void before cooking versus after? Is unit conversion in scope, or must a recipe use the ingredient's unit?

- **H5**: "Polling plus at-least-once delivery" names a guarantee without a mechanism.
  - Draft location: lines 86-87, 130-131.
  - Evidence: the event bus is in-process, runs handlers once, and rethrows on failure with no retry or outbox [repo: `core/src/event-bus.ts`]. If tickets are created by a subscriber and that handler fails, the order exists and the ticket never does; polling can't deliver a row that was never written. The printed-chit backup is slice 4, after kitchen v1 in slice 3. Whether a KDS browser tab keeps polling when the tablet dims or sleeps is **[not verified]**.
  - Question for planner: Is the ticket written in the same transaction as the order, or derived on read? What does a cook see when the feed has been silent for 30 seconds: "no orders" or "connection lost"?

- **H6**: "Vercel functions don't hold long connections well" is stated as the reason for polling; current limits are more generous, and polling has its own ceiling.
  - Draft location: line 86.
  - Evidence: Vercel lists a 300 s maximum duration on Hobby and 300 s default / 800 s maximum on Pro with Fluid compute [web: Vercel limits]. Hobby includes 1M function invocations a month, has no overage (the account may be paused), and is for non-commercial use only [web: Vercel fluid pricing, Hobby plan]. Arithmetic, not a source: one screen polling every 2.5 s for a 12-hour service is about 17,000 requests a day; four screens is about 2M a month. Which plan the store's project is on is **[not verified]**; no `vercel.json` or `maxDuration` was found [repo].
  - Question for planner: Is the polling choice still right given a 300 s stream is allowed? Whatever the choice, what is the monthly request count for Don's real number of screens, and on which paid plan?

- **H7**: Cloud printing is described as "works from serverless"; it is also a second polling load, a durable job queue and an unauthenticated-by-default endpoint.
  - Draft location: lines 96-97.
  - Evidence: a Star CloudPRNT printer POSTs its status on an interval (5 s default on mC-Print3 and TSP100IV), GETs the job, then DELETEs to confirm [web: Star CloudPRNT guide, client settings]. A newer MQTT mode avoids the periodic poll and needs specific firmware and a broker [web: Star]. Epson Server Direct Print is a different protocol (ePOS-Print XML over a polled URL); its default interval was not found in an Epson source [web: Odoo guide, Epson FAQ; interval **not verified**]. Arithmetic: one printer at 5 s is about 17,000 requests a day, around the clock. How the store authenticates a printer is **[not verified]**.
  - Why this matters: a print job needs a table, statuses, retry and a "printer hasn't polled in N seconds" alarm. That is a new entity on some adapter, and two vendor protocols are two implementations.
  - Question for planner: Which one vendor is v1? Where do jobs live, and what identifies a printer so a stranger's request can't drain the queue?

- **H8**: Web Bluetooth is assumed to reach "Bluetooth printers". It reaches BLE GATT devices only, with small writes and vendor-specific services.
  - Draft location: lines 94, 129.
  - Evidence: Chrome on Android and desktop support Web Bluetooth; Safari has no plan to [web: caniuse, WHATWG implementation status]. Writes must be chunked to the negotiated MTU; working drivers use 100-500 byte chunks with delays, and Android has been reported at 20 bytes without an MTU request [web: thermal-label docs, Web Bluetooth CG issue 383, dated]. Whether Don's printer speaks BLE or Bluetooth Classic serial is unknown (open question 1); Classic serial not being reachable from Web Bluetooth is my understanding and **[not verified]** by a source here. Whether a page can reconnect and print without a fresh tap after reload is **[not verified]**.
  - Question for planner: Can slice 4 be written at all before the printer model is known? Does a kitchen chit need to print with no one touching the tablet?

- **H9**: The iPad risk is stated for printing only. It also undercuts the offline slice.
  - Draft location: lines 76-77, 129, slice 6.
  - Evidence: no Web Bluetooth or WebUSB on iOS/iPadOS Safari; other iOS browsers use WebKit [web: caniuse web-bluetooth, caniuse webusb; Chrome-on-iOS status in 2026 not confirmed]. iOS has no Background Sync, so a queue drains only while the app is open [web: caniuse background-sync, Apple forums]. Sources conflict on whether an installed web app's storage is exempt from Safari's 7-day eviction [web: WebKit bug 201866, MagicBell guide] — **[not verified]**.
  - Question for planner: If Don answers "iPad", which of slices 4 and 6 survive as written?

- **H10**: Offline order capture assumes the tablet may price, tax, number and key orders by itself.
  - Draft location: lines 76-77.
  - Evidence: idempotency keys are unique store-wide and tied to a cart; reuse with another cart throws `IdempotencyKeyConflictError` [repo: `types.ts`; Postgres `idempotency_key TEXT NOT NULL UNIQUE`, `adapter-postgres/src/orders.ts:35`]. The repo's rule is "never accept a price from the browser" [repo: `customization/src/line.ts:16`]. Offline, the tablet holds stale prices, stale 86s and stale tax rates, and the kitchen screen and cloud printers are offline with it, so an order taken offline reaches no cook.
  - Question for planner: What does "keeps working" promise: taking the order, or getting it cooked? When a synced order's totals differ from the server's, which wins after cash has changed hands? Who assigns the order number a customer is called by?

- **H11**: A 4-6 digit PIN with a stored `pinHash` is assumed to be an auth factor.
  - Draft location: lines 67-69.
  - Evidence: a 4-digit PIN has 10,000 values, so any hash of it is reversed instantly if read; offline manager approval (slice 6 + 7) would need hashes on the device. A PIN alone identifies the staff member, so PINs must be unique, and a "taken" error reveals a coworker's PIN. No audit-log entity exists [repo: grep found none]. Attempt limiting exists only for agents (`createPostgresRateLimitStore` in `adapter-postgres/src/agent-limits.ts`) [repo].
  - Question for planner: Is the PIN checked on the server only? What limits guesses, and what happens to manager approvals offline? Is the PIN an identity or a second factor after tapping a name?

- **H12**: "The device is signed in once by an admin" doesn't say what credential stays on the tablet.
  - Draft location: line 67-68; line 44 ("Roles: owner/admin/viewer only").
  - Evidence: `AdminRole` is owner/admin/viewer; `mutate` needs admin or owner [repo: `admin-auth/src/permissions.ts`]. Since PR #99, a Clerk user with no role gets no admin session at all unless `ADMIN_OPEN_VIEWER=on`, and `listAdminUsers` lists only users with a role [repo: master 90de768, `adapter-clerk/src/index.ts`]. The proxy gate covers only `/demo/:demoSlug/admin(.*)` [repo: `proxy.ts:146`], so `/pos` and `/kitchen` are outside it. Clerk session lifetime is **[not verified]**.
  - Why this matters: if the tablet holds an admin's Clerk session, anyone holding the tablet can open `/admin` with mutate rights. If it holds a role-less "device" user, #99 gives it no session. Neither a device identity nor a staff role exists in `AdminAuthAdapter`.
  - Question for planner: What is the device credential, who can revoke it, and what can it do with no PIN entered? Do staff PINs extend `AdminAuthAdapter` or sit beside it? Is the draft rebased onto #99 first?

- **H13**: The "external terminal" tender is treated as the safe option. It is an unverified claim of payment.
  - Draft location: lines 71-72, 132.
  - Evidence: nothing links the typed reference to a real charge; a tip added on the card machine never reaches the PoS. The draft has cash with change due and a drawer kick (line 92) but no till, shift open/close, cash count or end-of-day report.
  - Question for planner: Who reconciles PoS totals against the card machine's batch and the drawer, and with what report? Is a wrong or invented reference detectable?

- **H14**: Store-set tax rates are assumed to be enough for in-person orders, next to Stripe Tax for web orders.
  - Draft location: lines 74-75, 133.
  - Evidence: the Stripe adapter always sends `automatic_tax: { enabled: true }` [repo: `payments/src/stripe-adapter.ts:229`]; `Order` stores no tax amount; no tax category exists on Product or SKU (the only `tax_code` is the shipping one) [repo: grep]. The demos take sandbox payments with no tax unless a key is set [repo: `lib/services.ts:720-723`]. So one diner would compute tax two ways for the same burger. Whether tips are taxed, dine-in versus takeout rates, and inclusive pricing vary by place and are **[not verified]**.
  - Question for planner: Do web and PoS orders for the same store have to produce the same tax? Where is the tax amount stored on an order, and where does an item get its category? Does the framework ship default rates or an empty table?

- **H15**: A new `ModifierGroup` model is assumed cheaper than extending customization. It forks four things that already exist.
  - Draft location: lines 32-34, 53-55.
  - Evidence, draft claims confirmed: picks are `Record<string, string>` (one choice per option) and `LineCustomization` requires `finish`, `colorMode`, `colors` [repo: `core/src/schema.ts:205-230`, `customization/src/types.ts:189-200`]. What a second model duplicates: option/choice definitions with availability; choice pricing (`PricingAttribute`); the order-line snapshot (`OrderLineItem.customization` beside a new `modifiers`); and the agent-facing choice list (`agent-commerce/src/customization-adapter.ts`). Customization was explicitly required on all four databases (backlog #101) [repo: `.pHive/planning/epic-backlog.md`]. The cart carries `customization` and a server-set `unitPrice`; it has no modifiers field, and no slice lists a cart change [repo: `cart/src/service.ts`].
  - Question for planner: Has the cost of "make customization multi-select and print fields optional" been compared with a parallel subsystem, in files touched? How does a web or agent order carry modifiers through the cart?

- **H16**: Allergens are treated as a display feature.
  - Draft location: lines 50, 59-60, 83.
  - Evidence: the matrix is derived from ingredient tags typed by a manager. Removing an ingredient by modifier doesn't remove cross-contact. "Allergies highlighted" on the card has no stated source (a structured flag, or the free-text `note`?). Agent commerce stays on for the web menu (line 103), so agents and feeds would relay the allergen data as fact. The regulatory list of allergens and any menu-labelling duty are **[not verified]**.
  - Why this matters: a wrong "contains no peanuts" on a store's menu is a safety claim made by the store, produced by framework arithmetic.
  - Question for planner: Is allergen output worded as "contains" only, never "free from"? Is a diner's stated allergy structured data that must reach every station ticket and chit? Has the owner been told this needs someone qualified to review?

- **H17**: The draft never says which adapters each new entity ships on.
  - Draft location: lines 50-58, 67, 78, 88, 102; "diner (Postgres)".
  - Evidence: orders are in-memory and Postgres only; `Catalog` entities are in-memory and Postgres only; inventory is in-memory and `adapter-postgres-inventory`; carts are Postgres and Convex [repo: grep of `packages/adapter-*/src`, `lib/services.ts:647,682`]. New entities implied: Ingredient, Recipe, ModifierGroup, PriceList, channel availability, StaffMember, Table, Ticket, Station, Printer, PrintJob, TaxRates, tender/payment records, audit entries. Existing demos: print-shop Postgres, northline Postgres, broadleaf Convex [repo: `README.md:40-42`]. Memory `feedback_multi-backend-showcase` asks for live, per-demo provider variety.
  - Why this matters: a Postgres diner makes three of four demos Postgres. Convex has subscriptions (the draft's "later adapter" for the kitchen feed) but no order repository.
  - Question for planner: For each entity, which adapters in v1? Is Postgres-only stated as a deliberate exception to the showcase memory, or is the diner on another backend?

- **H18**: A fourth demo is assumed to be additive.
  - Draft location: lines 101-104, 134.
  - Evidence: `DemoSlug` is a closed union with a registry entry, seed function and env prefix per demo [repo: `lib/demos.ts`]. The demos are public sites. "Staff with demo PINs" plus sandbox payments means any visitor can ring up paid orders, queue print jobs and read the kitchen screen, which would show whatever names other visitors typed. "A PoS you can try in a browser" contradicts "`/pos` (staff only)" (line 65). Supabase's free project limit is **[not verified]**.
  - Question for planner: Is the fourth demo needed to plan and backlog, or only at build time? What does a public visitor get to do on the diner's PoS and kitchen, and how is that data reset?

- **H19**: Web orders are assumed to "flow in by pickup time". There is no pickup.
  - Draft location: lines 85, 103-104.
  - Evidence: no pickup concept in checkout-orders, shipping, cart or fulfillment [repo: grep "pickup" found nothing]; `shippingInfo` is required; checkout can make the payment page collect a shipping address. No field holds a requested time; nothing throttles orders to kitchen capacity or opening hours.
  - Question for planner: Is online ordering in v1 at all (the draft's own open question 2)? If yes, which slice adds pickup, a time slot and store hours?

- **H20**: `/pos` and `/kitchen` are assumed to have a home.
  - Draft location: lines 65, 82.
  - Evidence: every store route is under `app/demo/[demoSlug]/…` with single-tenant rewrites [repo: `proxy.ts`]; neither path exists. A PWA manifest and service worker have a scope; on the shared multi-demo host that scope would cover other demos (behaviour **[not verified]**). Packages can't register routes, so each store copies folders by hand, including the create-store scaffold and shop's vendored copy.
  - Question for planner: Where do the PoS and kitchen UIs ship: a package of components plus hand-made route folders, like admin today? What is the PWA scope on a shared host?

- **H21**: Reusing fulfillment line records for tickets is left open; the record's key can't hold a ticket.
  - Draft location: lines 88-89.
  - Evidence: `FulfillmentLineRecord` is keyed by `orderId` + `skuId` (+ optional `lineId`), one provider, statuses `unfulfilled | held | submitted | shipped | delivered` [repo: `fulfillment/src/types.ts:15-36`]. `OrderLineItem` has no line id [repo]. One menu line can go to two stations (recipe station plus a modifier's station, line 54), and two burgers with different modifiers share a SKU. `fulfillment.order.status_changed` already has consumers that expect shipping states.
  - Question for planner: Given one line can be on two stations, is "own entity" already the answer? If so, how does `Order.status` learn that everything was served?

---

## Unresolved tensions

- **U1**: "ML only needs a table id on an order" versus a `Table` entity, a `TableSource` port and an integration issue.
  - Draft location: lines 20-21 vs 78-79, 111, slice 10.
  - Tension: v1 makes ML the owner of tables; the Reserved issue makes Reserved "the source of truth" with "shared ids". Reserved ids are MongoDB ObjectIds (`Space.id @db.ObjectId`) and Reserved has no table today [repo: `firefly-events/venues`, `reserved/prisma/schema.prisma`]. Nothing maps an ML store to a Reserved Venue or Space, or says how the two authenticate (Reserved has a `PartnerKey` model; its use is **[not verified]**).
  - Question for planner: Is the port designed now, against a consumer that doesn't exist, or deferred until Reserved has tables? What happens to a store's v1 tables when Reserved takes over?

- **U2**: The three Reserved issues are already filed; the draft says to file them.
  - Draft location: lines 106-113, slice 10.
  - Tension: issues #319, #320, #321 were opened in `firefly-events/venues` on 2026-12-01 at 20:54 UTC [repo: `gh issue list`], before this grill and before the owner answered any open question. #321 describes table status flowing both ways and bookings, which is more than the draft's "expose tables and live status". The ask said "another thing another day".
  - Question for planner: Do the filed issues match what the owner wants on Reserved's backlog, and does #321 get trimmed to what the draft states? Does the draft record that this step is done?

- **U3**: "A dropped ticket is a lost meal" versus the infrastructure the plan sits on.
  - Draft location: lines 86-87, 130-131, 134.
  - Tension: polling on serverless, an in-process event bus, a free-tier database, and (if used) Vercel Hobby, which is non-commercial and pauses on overage [web]. Supabase Realtime's free plan allows 200 connections and 2M messages a month [web: Supabase Realtime limits]; whether free projects pause when idle is **[not verified]**.
  - Question for planner: What uptime and latency does a real dinner service need, and which paid tiers does that imply for Don's store?

- **U4**: Slice order versus the draft's own mitigations.
  - Draft location: lines 115-126.
  - Tension: kitchen v1 (slice 3) ships before its paper backup (slice 4). PoS v1 (slice 2) takes money five slices before voids and comps (slice 7). Slice 2 emails receipts, and no email-sending code exists in the repo [repo: grep]. Slice 0 changes checkout-orders and catalog, which shop vendors as tarballs, before any restaurant code uses them. Depletion (slice 5) follows two slices of orders that deplete nothing.
  - Question for planner: After each slice, could a real service run on it? If not, which slices are only shippable together?

- **U5**: Price lists and channels "all stores can use" versus a restaurant epic.
  - Draft location: lines 56-58, slice 0.
  - Tension: price is `Sku.price` [repo: `core/src/schema.ts:138`], snapshotted by the cart, then adjusted by customization pricing and promotions. A per-catalog override is a fourth price source in the general path, justified by wholesale/retail, which nobody asked for here. The cart doesn't know which catalog a line came from.
  - Question for planner: Where in cart-to-checkout is the price list applied, and how does a line know its channel? Is this its own epic?

- **U6**: Agent commerce on for the web menu versus 86, allergens and kitchen capacity.
  - Draft location: line 103.
  - Tension: agents shop anonymously and fast; H3, H16 and H19 all get worse with an automated buyer.
  - Question for planner: Is agent ordering for food on by default, or off until availability is enforced at payment?

---

## Convention violations

- **C1**: A second order constructor and a second way to become "paid".
  - Evidence: "constructed fresh in exactly one place (startCheckout)" and "never a direct call" for payment confirmation [repo: `checkout-orders/src/types.ts:117`, `service.ts:167`].
  - Convention: the package's own documented invariants.
  - Question for planner: Are these invariants retired on purpose, and which tests guard the existing hosted-checkout path while they change?

- **C2**: Cross-subsystem reads with no stated seam.
  - Evidence: kitchen needs recipes (menu), orders (checkout-orders) and maybe fulfillment; depletion needs menu and stock; pos needs catalog, menu, checkout, printing.
  - Convention: CONTEXT.md, "No subsystem package imports another subsystem's internals"; existing packages use narrow structural interfaces and events.
  - Question for planner: For each arrow between the four packages, is it an event, a structural interface, or app wiring?

- **C3**: Persistence needs listed as types, with no repository interfaces or adapters.
  - Evidence: H17.
  - Convention: CONTEXT.md, "Every persistence need is expressed as a repository interface… adapters live in their own packages".
  - Question for planner: Which slice carries each entity's repository, contract tests and adapter list?

- **C4**: "What exists" has no file references, cites notes that aren't in the epic folder, and was written on a branch missing #99.
  - Evidence: most claims checked out (catalog shape, single-choice picks, print-shop line fields, per-SKU stock, hosted-only checkout, in-process events, plugin surface, three roles, three demos) [repo]. Stale or unsupported: line 44 omits the #99 change; "see research notes in the PR" has nothing behind it; "outbound webhooks exist" and "shipping labels are carrier PDFs" were **[not verified]** here.
  - Convention: global CLAUDE.md, "check the real resource before stating a fact"; scope the claim to what was checked.
  - Question for planner: Is the section re-issued with file references after rebasing onto master?

- **C5**: Backlog, glossary and docs numbering are not in any slice.
  - Evidence: the backlog ends at row 112 [repo: `.pHive/planning/epic-backlog.md`]; subsystem docs end at 28 [repo: `docs/subsystems/`], and slice 8 says "29/30" for four packages. CONTEXT.md has none of the draft's nine terms. The branch is named `feat/` for a planning task.
  - Question for planner: Which step adds backlog row 113 and the glossary terms? How many subsystem docs, numbered what?

---

## Posture mismatches

- **P1**: The ask was to plan and backlog; the draft is an eleven-slice build with a deployed demo.
  - Draft location: lines 115-126, 143-144.
  - Memory: `feedback_dont-build-on-musings-or-paid-services`. The request is relayed ("don wants"), and all five open questions are Don's to answer.
  - Question for planner: Does the plan end at a backlog row and stories awaiting a go, and does the draft say so? Which stories can even be written before Don answers question 1?

- **P2**: Paid services and hardware are flagged for card readers only.
  - Draft location: lines 72-73, 125, 132.
  - Evidence: Stripe Terminal is 2.7% + 5¢ in person, readers roughly $249-$349, and its no-SDK server-driven mode works only with smart readers and not offline [web: Stripe Terminal, Stripe reader docs, NerdWallet for prices]. Square in person is about 2.6% + 15¢ and its Terminal API pairs a Square Terminal by device code [web: Square help, Square developer docs; hardware price **not verified**]. Unflagged costs: a receipt printer to develop against, a tablet, an email provider for receipts, Vercel Pro for commercial use, a database tier that doesn't pause, and any realtime plan.
  - Question for planner: Which of these need the owner's yes before the slice that depends on them, with the cost shown? Can slice 4 be accepted with no physical printer in hand?

- **P3**: Running Don's restaurant is store operations.
  - Draft location: open question 4; lines 74-75.
  - Memory: `feedback_ml-session-builds-plugins-not-store-ops`. Setting tax rates, allergen statements, staff PINs, cash procedures and hardware for a real business are the store's jobs.
  - Question for planner: Does this epic stop at framework packages and a demo, with Don's store as a separate session's work?

- **P4**: A framework shipping tax defaults, allergen matrices and tip handling.
  - Draft location: lines 59-60, 73-75.
  - Tension: these read as compliance features. The framework's posture is a composable substrate (same point as creator-lines P4).
  - Question for planner: Which of these ship as empty, store-supplied configuration with a checklist, and which as working defaults?

- **P5**: The showcase memory versus "a diner (Postgres)".
  - Draft location: line 102.
  - Memory: `feedback_multi-backend-showcase` (adapter work must land as live, per-demo provider variety).
  - Question for planner: Same as H17: is a third Postgres demo an accepted exception, and is that written down?

---

## Notes

- **Respected:** card-present payments are an owner-decision slice; Reserved work stays in its own repo as issues; the draft names the iPad printing limit and the ticket-loss risk itself; its "what exists" list is largely accurate.
- **Draft claims confirmed in code:** `Catalog` shape; many-to-many `assign`; single-choice picks; print-specific `LineCustomization`; per-SKU `onHand`/`reserved`; `startCheckout` as the only order path with "paid" from the payment event; `automatic_tax` on Stripe Checkout; fulfillment statuses, `manual` provider and the status-changed event; in-process bus; no service worker, manifest, ESC/POS or Bluetooth code; `Plugin` surface; three roles; three demos; `Space.attendeeLimits` and no table model in Reserved.
- **Not checked:** Don's hardware; the Vercel plan and Supabase tier in use; Clerk session lifetime; Stripe Checkout session expiry; Bluetooth Classic versus BLE for common receipt printers; reconnect-without-gesture in Web Bluetooth; WebUSB driver needs on Windows; Epson's default poll interval; CloudPRNT printer authentication; iOS storage eviction for installed web apps; KDS polling on a sleeping tablet; tax, tip and allergen law; Square hardware prices; what `--plugins` does in the scaffold; Reserved's `PartnerKey` use.
- **Search caveat:** web facts are from search summaries of the linked pages. Hardware prices conflicted between sources.

## Out of scope (this pass)

Grill does NOT propose solutions, score quality, gate work, or prioritize findings. Each finding ends with a question for the planner; the planner's job is to revise the draft (or document accepted deviations) before stories are written.

Sources (web): [caniuse Web Bluetooth](https://caniuse.com/web-bluetooth), [WHATWG Web Bluetooth implementation status](https://raw.githubusercontent.com/whatwg/bluetooth/main/implementation-status.md), [caniuse WebUSB](https://caniuse.com/webusb), [web-features WebUSB](https://web-platform-dx.github.io/web-features-explorer/features/webusb), [Star CloudPRNT protocol guide](https://star-m.jp/products/s_print/sdk/StarCloudPRNT/manual/en/protocol-guide.html), [Star CloudPRNT client settings](https://star-m.jp/products/s_print/sdk/StarCloudPRNT/manual/en/client.html), [Star CloudPRNT introduction](https://star-m.jp/starcloudprnt-introduction.html), [Odoo: Epson Server Direct Print](https://www.odoo.com/documentation/master/applications/sales/point_of_sale/configuration/epson_server_direct_print.html), [Epson SDP FAQ](https://www.epson.pt/pt_PT/faq/KA-01044/contents?loc=en-us), [Epson ePOS-Print XML reference](https://download4.epson.biz/sec_pubs/pos/reference_en/epos_print/index.html), [thermal-label WebBluetoothTransport](https://thermal-label.github.io/transport/api/web/classes/WebBluetoothTransport), [Web Bluetooth CG issue 383](https://github.com/WebBluetoothCG/web-bluetooth/issues/383), [caniuse Background Sync](https://caniuse.com/background-sync), [Apple forums: PWA background sync](https://developer.apple.com/forums/thread/694805), [WebKit bug 201866](https://bugs.webkit.org/show_bug.cgi?id=201866), [MagicBell: PWA iOS limitations](https://www.magicbell.com/blog/pwa-ios-limitations-safari-support-complete-guide), [Vercel function limits](https://vercel.com/docs/functions/limitations), [Vercel fluid compute pricing](https://vercel.com/docs/fluid-compute/pricing), [Vercel Hobby plan](https://vercel.com/docs/accounts/plans/hobby-plan), [Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits), [Supabase Realtime pricing](https://supabase.com/docs/guides/realtime/pricing), [Stripe Terminal](https://stripe.com/terminal), [Stripe Terminal readers](https://docs.stripe.com/terminal/payments/setup-reader), [Stripe: server-driven integration](https://support.stripe.com/questions/terminal-server-driven-integration), [NerdWallet: Stripe fees](https://www.nerdwallet.com/business/software/learn/stripe-fees), [Square payments pricing](https://developer.squareup.com/docs/payments-pricing), [Square fees help](https://squareup.com/help/us/en/article/5068), [Square Terminal API pairing](https://developer.squareup.com/docs/terminal-api/pos-integration), [Square CreateTerminalCheckout](https://developer.squareup.com/reference/square/terminal-api/create-terminal-checkout).
