# Delivery tracking: design discussion

**Ask (owner, 2026-12-02, via The Dragon Shop session):** "we need to send tracking updates as well
-- get mercatus liber to build the tracking update component with the event stream and tie ins and
stuff so we can track deliveries across things and give people updates when delivered with the
pictures and shit from UPS and other providers through the shipping partners". Trigger: a UPS Mail
Innovations parcel showed "delivered" with no photo and no clue where it went. The shop sent only a
one-time "shipped" email.

## Decisions

1. **Where it lives:** `@mercatus-liber/shipping` (`src/delivery/`), not a new subsystem package.
   Shipping already owns tracking lookups and carrier detection, the Shippo adapter already depends
   on it, and stores that vendor packages need no new core package. Doc number 29.
2. **One stream, normalized:** eight step kinds; a shipment per tracking number; step ids derived
   from content so webhook + poll + retries store a step once; status = newest step.
3. **Publish after store, mark after publish:** each new step is published as
   `shipping.delivery.updated`; it is marked published only once its publish returns, so a failed
   email is retried on the next ingest and the webhook sender gets an error to retry.
4. **Only the newest step is announced**, and only within 72 h, so backfilled history never emails.
   Send-once keys: delivered per parcel, problem per parcel and kind, out-for-delivery per parcel
   per day; recorded in the store (Resend-style idempotency lasts only 24 h).
5. **Fulfillment tie-in by event, structurally typed:** shipping still does not import fulfillment.
   Every `fulfillment.order.status_changed` with a tracking number registers it; a change back to
   submitted (voided label) stops it.
6. **Sources (researched 2026-12-02 against provider docs; see doc 29's table):**
   - Shippo is the primary source: the shop already holds a token, `POST /tracks/` takes any
     number, webhooks exist. But it has **no proof-of-delivery fields** and **does not track UPS
     Mail Innovations**, and numbers not bought on Shippo cost 2¢ each.
   - UPS Track API is the proof source: `deliveryInformation.location`, `receivedBy`,
     `deliveryPhoto.photo`, `signature.image`, and `alternateTrackingNumber` (USPS_PIC). It covers
     Mail Innovations, the trigger case. Polled (Track Alert webhooks are 1Z/1R only, no signing).
   - Not built: EasyPost (photos only for EasyPost-bought labels), AfterShip ($99/mo Premium for API;
     photo coverage unstated), USPS (no photos; MID authorization rule since 2026-04-01), FedEx AIV
     (paid, US accounts).
7. **Polling fallback** is the service's `pollOpen`, at most hourly per parcel, for 60 days; it
   also retries failed registrations.
8. **Photos** are stored as the source gives them (UPS: base64 → `data:` URI). The store serves
   them from its own route so emails and pages carry a normal URL.
9. **Owner alerts:** problems always; "delivered without proof" goes to the attention list, and to
   email only when the store opts in (it would fire on nearly every USPS parcel).

## Verification
Unit, contract (memory + PGlite), mapping, component and storefront-wiring tests. Nothing was run
against live Shippo tracking or UPS; fixtures are shaped from published specs with made-up values.
