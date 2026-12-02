# @mercatus-liber/adapter-ups

UPS's own Track API as a delivery tracking source for `@mercatus-liber/shipping`
(`docs/subsystems/29-delivery-tracking.md`). It exists because it is the only source checked that
returns proof of delivery for parcels the store did not buy through it, and the only one that
tracks UPS Mail Innovations:

- `deliveryInformation.location` ("Front Door") becomes `proof.leftAt`
- `deliveryInformation.receivedBy` becomes `proof.signedBy`
- `deliveryInformation.deliveryPhoto.photo` (base64) becomes a `data:` URI in `proof.photoUrls`,
  unless `photoDispositionCode` is `N` (not viewable) or `U` (not stored)
- `deliveryInformation.signature.image` becomes `proof.signatureImageUrl`, only with
  `returnSignature: true` (UPS treats it as sensitive)
- `alternateTrackingNumber[]` with a `USPS` type becomes the hand-off to USPS

**Status:** built from UPS's published OpenAPI file (`Tracking.yaml` in
github.com/UPS-API/api-documentation, read 2026-12-02) and tested against fakes only. No call has
been made to UPS. Not verified: whether a new app gets `deliveryPhoto.photo` without extra access,
the photo's image format (sniffed from its bytes), and the full list of activity type letters.

## Usage

```ts
import { createUpsTrackingSource } from "@mercatus-liber/adapter-ups";

const ups = createUpsTrackingSource({ clientId: process.env.UPS_CLIENT_ID!, clientSecret: process.env.UPS_CLIENT_SECRET! });
const tracking = createDeliveryTrackingService({ store, events, sources: [ups, shippo] });
await tracking.pollOpen(); // from a scheduled job
```

- Takes the carriers `ups`, `ups_ground_saver` and `ups_mail_innovations`.
- Poll only: UPS Track Alert webhooks take 1Z/1R numbers only and document no request signing.
- `baseUrl: UPS_TEST_BASE_URL` uses UPS's Customer Integration Environment.
- OAuth client credentials (`POST /security/v1/oauth/token`, Basic auth); the token is cached until
  a minute before it expires and refreshed once on a 401.

## Credentials
A UPS developer account at developer.ups.com: create an app with the **Tracking** API product and
use its Client ID and Client Secret. Not verified: the price (UPS lists no fee for Tracking on
the pages read) and whether a UPS shipper account number is needed to get photos and signatures.
