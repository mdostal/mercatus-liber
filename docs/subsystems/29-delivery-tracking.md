# Subsystem 29 — Delivery Tracking

## Purpose
What happened to a parcel after it left: one carrier-agnostic stream of tracking steps per
shipment, whoever shipped it (Printful, a 3D-print dropshipper, a label the store bought) and
whichever service reported it. Stores use it to tell shoppers "out for delivery", "delivered"
(with the carrier's photo and drop-off location when there is one) and "there's a problem", to
show a tracking timeline on the order page, and to give the owner a list of parcels to chase.

Asked for on 2026-12-02 by the owner of The Dragon Shop after a UPS Mail Innovations parcel showed
"delivered" with no photo and no clue where it went, while the shop only ever sent a one-time
"shipped" email.

It lives in `@mercatus-liber/shipping` (`packages/shipping/src/delivery/`), next to the
`ShippingAdapter` contract, and keeps that package's only runtime dependency, `@mercatus-liber/core`.

## The stream

- **Steps** (`DeliveryEventKind`): `label_created`, `in_transit`, `out_for_delivery`,
  `available_for_pickup`, `delivery_attempted`, `exception`, `delivered`, `returned`.
- **A step** (`DeliveryEvent`) has the kind, when it happened, the carrier's own words, a location
  (city, state, postal code, country), the source's raw status (for debugging a mapping), and on a
  delivered step the proof of delivery when the source gave it.
- **Proof of delivery** (`ProofOfDelivery`): `photoUrls` (URLs or `data:` URIs, exactly as the source
  returned them), `signedBy`, `signatureImageUrl`, `leftAt` ("Front Door", "Mailroom"). Never inferred.
- **Hand-off** (`CarrierHandoff`): the carrier that does the last mile and its number, e.g. a UPS
  Mail Innovations parcel handed to USPS. A report for the hand-off number finds the original shipment.
- **A shipment** (`TrackedShipment`) is keyed by its tracking number (upper-cased, spaces and dashes
  removed) and carries the order, lines, who shipped it, the tracking source, status, delivery
  time, proof, hand-off and estimated delivery.
- **Ids.** A step's id is a hash of the shipment, kind, time (normalized to UTC), the carrier's
  description and city, so the same step reported by a webhook and then a poll is stored once.
- **Order.** Oldest first; steps at the same moment follow the order of the kinds above.
- **Publishing.** Each new step is published as `shipping.delivery.updated`
  (`{ changeId, shipment, event, isLatest, previousStatus }`), oldest first. `changeId` is the
  step's id. Only the newest step of an ingest is `isLatest`, so a first poll that brings a week of
  history announces only where the parcel is now. A step is marked published only after its
  publish returned: if a subscriber throws, the error is rethrown (a webhook sender retries) and
  the step is published again on the next ingest of that parcel.
- **Status** is the newest step's kind. A shipment whose status is `delivered` or `returned`, or that
  was stopped (a voided label), is no longer polled.

## API

```ts
const tracking = createDeliveryTrackingService({ store, events, sources, onSourceError });
await tracking.register({ trackingNumber, carrier, orderId, skuIds, lineIds, fulfillmentProvider, trackingUrl });
await tracking.ingest(report);              // a webhook body or a poll, already mapped to a TrackingReport
await tracking.pollOpen({ minIntervalMinutes: 60, maxAgeDays: 60, limit: 50 });
await tracking.stop(trackingNumber);
await tracking.timelineForOrder(orderId);   // [{ shipment, events }]
await tracking.listNeedingAttention({ sinceDays: 60, noMovementDays: 5 });
```

- `register` picks the first source whose `supports(carrier)` is true and calls its `register`
  (Shippo starts sending webhooks) or, for a poll-only source, just records it. A source failure
  never throws: it is kept on the shipment as `registrationError`, and `pollOpen` retries it.
  Registering a number again only fills in what was missing.
- The carrier comes from the name given (`normalizeCarrier`: "USPS", "UPS Mail Innovations",
  "SurePost", "DHL eCommerce", ...) or from the number's format. An unknown carrier is stored and
  listed for the owner as `not_tracked`.
- `listNeedingAttention` reasons: `exception`, `returned`, `delivery_attempted`,
  `available_for_pickup`, `delivered_without_proof`, `no_movement` (no step for `noMovementDays`),
  `not_tracked` (no source took it, or registering failed).

### Storage
`DeliveryTrackingStore`: in memory (`createInMemoryDeliveryTrackingStore`) and Postgres
(`createPostgresDeliveryTrackingStore` in `@mercatus-liber/adapter-postgres`, tables
`delivery_shipments`, `delivery_events`, `delivery_notices`, created on first use). Both run
`packages/shipping/test/delivery-store-contract.ts`; Postgres through PGlite. SQLite, MongoDB and
Convex do not have one yet.

### Tie-ins
- `registerShipmentsFromFulfillment({ events, tracking })` subscribes to
  `fulfillment.order.status_changed`: a `shipped` or `delivered` change with a tracking number is
  registered (with the provider, lines and tracking page); a change back to `submitted` or
  `unfulfilled` with a number stops tracking it. That covers Printful's `shipment_sent`, X3D,
  Slant 3D and 3DAPI polls, and labels bought in the admin. shipping still does not import
  fulfillment: the payload is declared structurally (`FulfillmentShipmentChange`) and
  `apps/reference-storefront/test/delivery-tracking-wiring.test.ts` checks at compile time that
  fulfillment's real payload fits it.

### Notices
- `deliveryNoticeFor(update)` builds the shopper notice: `out_for_delivery`, `delivered` (where it
  was left, who signed, the photo URLs; without proof it tells the shopper where to look and to
  reply), or `problem` (`delivery_attempted`, `exception`, `returned`, `available_for_pickup`).
  Only the newest step, and only within 72 hours. `deliveryNoticeText` is a plain default body.
- Keys (send-once): delivered once per parcel; each problem once per parcel; out for delivery once
  per parcel per day.
- `deliveryAlertFor(update)` builds the owner alert for problems, and for a delivery with no proof
  only with `alertOnDeliveredWithoutProof` (most USPS deliveries come with none through any API, so
  that would alert on nearly every USPS parcel; the attention list shows them instead).
- `registerDeliveryNotifications({ events, store, notifyCustomer, alertOwner })` subscribes and
  sends each key once, recording sent keys in the store. A send that returns false throws, so the
  step is published again later.

### Components
- `DeliveryTimeline` (`@mercatus-liber/storefront-ui/delivery-timeline`): status, carrier and
  tracking link, hand-off, expected date, proof (with `photoSrc` to serve `data:` photos from the
  store's own route), and the steps newest first. Server-rendered, no client code.
- `DeliveryAttentionList` (`@mercatus-liber/admin-ui/delivery-attention`): the attention list as a
  table.
- Both import display helpers from `@mercatus-liber/shipping/display`, which has no Node imports.

## Sources: what each one gives (checked against provider docs on 2026-12-02)

| Source | Track any number | Push | Out for delivery | Photo | Signature | Left-at text | Cost | Built |
|---|---|---|---|---|---|---|---|---|
| Shippo (`createShippoTrackingSource`) | yes, `POST /tracks/` | `track_updated` webhook; HMAC only on request, else `?token=` | substatus `out_for_delivery` | **no** | no | no | free for Shippo labels; 2¢ per number otherwise (API pricing page) | yes |
| UPS Track API (`@mercatus-liber/adapter-ups`) | yes, UPS, Ground Saver, Mail Innovations | Track Alert takes 1Z/1R only, no signing; **polled** | from the activity text | `deliveryInformation.deliveryPhoto.photo` (base64) | `receivedBy`, `signature.image` | `deliveryInformation.location` | not verified | yes |
| EasyPost trackers | yes | `tracker.updated`, `X-Hmac-Signature` | yes | `delivery_evidence` **only for labels bought on EasyPost** | `signed_by` | no | $0.01–0.03 per shipment | no |
| AfterShip (2026-07 API) | yes | yes, `aftership-hmac-sha256` | yes | `proof_of_delivery[]` once enabled; carrier coverage not stated | `signed_by` | no | API needs Premium, $99/month | no |
| USPS Tracking 3.2 | needs the barcode's Mailer ID authorization since 2026-04-01 | subscriptions | not verified | **no** | `recipientName`; signature letter by email | no | free for the shipper | no |
| FedEx Track / AIV | yes | AIV webhooks, US accounts, monthly fee | not verified | AIV only | Track Document (PDF/PNG) | not verified | AIV monthly fee | no |
| Printful v2 webhook | n/a | `shipment_sent`, `shipment_delivered` | no | no | no | no | free | via fulfillment |

What this means for photos, per carrier, as far as any API this repo can call goes:
- **UPS** (including Mail Innovations and Ground Saver): yes, through UPS's own Track API, when UPS
  stored a viewable photo (`photoDispositionCode` V). Whether a new developer app gets the photo
  without extra access is not verified.
- **USPS**: no photo through any API checked. A Mail Innovations parcel delivered by USPS gets the
  USPS number as a hand-off, and UPS's record may still carry a "left at" location.
- **FedEx**: only through Advanced Integrated Visibility (paid, US accounts); not built.
- **DHL eCommerce**: not verified.

Sources are tried in order. The reference storefront puts UPS first (for UPS parcels) and Shippo
second (everything else Shippo tracks: USPS, UPS, FedEx, DHL).

## Wiring (`apps/reference-storefront/lib/services.ts`)
`deliveryTracking` on Services: Postgres store when the demo runs on Postgres, otherwise memory;
UPS source when `UPS_CLIENT_ID` and `UPS_CLIENT_SECRET` are set; Shippo source when
`SHIPPO_API_TOKEN` is set; `registerShipmentsFromFulfillment` always. The reference storefront has
no webhook route, poll job or emails for it; a store adds those (The Dragon Shop does).

## Verified
- Unit and contract tests (in-memory and PGlite), Shippo and UPS mapping tests against fixtures
  shaped from the providers' published specs, the component render tests, and the storefront
  wiring test.
- **Not verified live:** no call has been made to Shippo's tracking endpoints or UPS's Track API
  from this repo, and no Shippo `track_updated` delivery has been received. Every fixture value is
  made up. Shippo's HMAC header name (`Shippo-Auth-Signature`) is read from its sample script's
  `HTTP_SHIPPO_AUTH_SIGNATURE`, not from prose.

## Not this subsystem's job
- Sending email: it builds notices; the store sends them in its own template.
- Hosting photos: `data:` photos are stored as given; the store serves them (only to whoever can
  see the order).
- EasyPost, AfterShip, USPS and FedEx sources (see the table for why not now).
