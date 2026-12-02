import { createHmac, timingSafeEqual } from "node:crypto";
import type { DeliveryEventInput, DeliveryEventKind, DeliveryTrackingSource, TrackingReport } from "@mercatus-liber/shipping";
import { createShippoHttpClient, type ShippoHttpClient } from "./http-client.js";
import type { ShippoTrackingResponse, ShippoTrackingStatus } from "./shippo-types.js";
import { ShippoWebhookPayloadParseError } from "./webhook.js";

/**
 * Shippo as a delivery tracking source (@mercatus-liber/shipping's
 * `DeliveryTrackingSource`).
 *
 * Checked against Shippo's docs and OpenAPI spec on 2026-12-02
 * (docs.goshippo.com/docs/tracking/tracking/, /docs/tracking/webhooks/,
 * /docs/tracking/webhooksecurity/, /docs/Tracking/TrackingCarriers.md,
 * /spec/shippoapi/public-api.yaml, goshippo.com/pricing/api):
 *
 * - `POST /tracks/` starts tracking any number, including labels not bought
 *   on Shippo. Those cost a fee per tracking number (the API pricing page lists
 *   2 cents a track); labels bought on Shippo are tracked at no extra cost.
 * - The `Track` object has no proof of delivery: no photo, signature or
 *   drop-off location. Reports from this source never carry proof.
 * - UPS Mail Innovations is not a supported tracking carrier, so this source
 *   does not take `ups_mail_innovations`.
 * - Webhooks are unsigned unless the account asks Shippo for HMAC signing;
 *   the alternative is a secret `?token=` on the webhook URL. Both checks are
 *   below. No live webhook has been received by this repo.
 */

/** Shippo's tracking carrier token for a carrier code from `normalizeCarrier`. */
const SHIPPO_TRACKING_TOKENS: Record<string, string> = {
  usps: "usps",
  ups: "ups",
  // Ground Saver (formerly SurePost) parcels carry 1Z numbers that UPS's own tracking answers for.
  ups_ground_saver: "ups",
  fedex: "fedex",
  dhl_ecommerce: "dhl_ecommerce",
  // Not in the tracking carrier list read on 2026-12-02; kept because the label side of this adapter already used it.
  dhl_express: "dhl_express",
};

export function shippoTrackingCarrierToken(carrier: string): string | null {
  return SHIPPO_TRACKING_TOKENS[carrier] ?? null;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Shippo substatus codes that pick a more precise step than the status alone. */
const SUBSTATUS_KIND: Record<string, DeliveryEventKind> = {
  information_received: "label_created",
  out_for_delivery: "out_for_delivery",
  delivery_attempted: "delivery_attempted",
  notice_left: "delivery_attempted",
  pickup_available: "available_for_pickup",
  return_to_sender: "returned",
  address_issue: "exception",
  package_damaged: "exception",
  package_lost: "exception",
  package_undeliverable: "exception",
  package_disposed: "exception",
  package_unclaimed: "exception",
  location_inaccessible: "exception",
  contact_carrier: "exception",
};

/** The normalized step for one Shippo status, or null for UNKNOWN. */
export function shippoDeliveryKind(status: ShippoTrackingStatus): DeliveryEventKind | null {
  const code = text(status.substatus?.code).toLowerCase();
  switch (text(status.status).toUpperCase()) {
    case "PRE_TRANSIT":
      return "label_created";
    case "TRANSIT":
      return SUBSTATUS_KIND[code] ?? (status.substatus?.action_required ? "exception" : "in_transit");
    case "DELIVERED":
      return "delivered";
    case "RETURNED":
      return "returned";
    case "FAILURE":
      return SUBSTATUS_KIND[code] ?? "exception";
    default:
      return null;
  }
}

function toStep(status: ShippoTrackingStatus): DeliveryEventInput | null {
  const kind = shippoDeliveryKind(status);
  const occurredAt = text(status.status_date);
  if (!kind || !occurredAt) return null;
  const code = text(status.substatus?.code);
  return {
    kind,
    occurredAt,
    description: text(status.status_details) || text(status.substatus?.text) || kind.replace(/_/g, " "),
    location: status.location
      ? { city: text(status.location.city) || null, state: text(status.location.state) || null, postalCode: text(status.location.zip) || null, country: text(status.location.country) || null }
      : null,
    sourceStatus: `${text(status.status)}${code ? `/${code}` : ""}`,
  };
}

/** A Shippo `Track` object as a tracking report: `tracking_history` plus the current `tracking_status`. */
export function shippoTrackingReportFrom(track: ShippoTrackingResponse): TrackingReport {
  const steps = [...(track.tracking_history ?? []), ...(track.tracking_status ? [track.tracking_status] : [])].map(toStep).filter((s): s is DeliveryEventInput => s !== null);
  return {
    source: "shippo",
    carrier: text(track.carrier),
    trackingNumber: text(track.tracking_number),
    events: steps,
    estimatedDeliveryAt: text(track.eta) || null,
    proof: null,
    sourceTrackerId: text(track.transaction) || null,
  };
}

/**
 * A `track_updated` webhook body (raw string, Buffer, or parsed JSON) as a
 * tracking report; null for any other event. Authenticate the request first
 * (`verifyShippoWebhookToken` or `verifyShippoWebhookSignature`).
 */
export function shippoTrackingReportFromWebhook(body: unknown): TrackingReport | null {
  let payload = body;
  if (typeof body === "string" || Buffer.isBuffer(body)) {
    try {
      payload = JSON.parse(typeof body === "string" ? body : body.toString("utf-8"));
    } catch (err) {
      throw new ShippoWebhookPayloadParseError(err);
    }
  }
  if (typeof payload !== "object" || payload === null) return null;
  const { event, data } = payload as { event?: unknown; data?: unknown };
  if (event !== "track_updated" || typeof data !== "object" || data === null) return null;
  const track = data as ShippoTrackingResponse;
  if (!text(track.tracking_number)) return null;
  return shippoTrackingReportFrom({ ...track, tracking_history: Array.isArray(track.tracking_history) ? track.tracking_history : [] });
}

const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** The `?token=` check: the token on the request equals the one the store put in the webhook URL. */
export function verifyShippoWebhookToken(provided: string | null | undefined, expected: string): boolean {
  return Boolean(provided && expected && safeEqual(provided, expected));
}

/**
 * Shippo's opt-in HMAC check. The header value is `t=<unix seconds>,v1=<hex>`,
 * where `v1` is HMAC-SHA256 over `"<t>.<raw body>"` with the secret Shippo
 * gives the account. Shippo's sample reads the header as
 * `HTTP_SHIPPO_AUTH_SIGNATURE` (CGI naming), so the header is most likely
 * `Shippo-Auth-Signature`; that name and the hex encoding are read from the
 * sample script, not stated in prose. A timestamp older than
 * `toleranceSeconds` (default 300) is refused.
 */
export function verifyShippoWebhookSignature(input: { rawBody: string; header: string | null | undefined; secret: string; nowSeconds?: number; toleranceSeconds?: number }): boolean {
  if (!input.header || !input.secret) return false;
  const parts = Object.fromEntries(input.header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1 || !/^\d+$/.test(t)) return false;
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(t)) > (input.toleranceSeconds ?? 300)) return false;
  const expected = createHmac("sha256", input.secret).update(`${t}.${input.rawBody}`).digest("hex");
  return safeEqual(v1.toLowerCase(), expected);
}

export interface ShippoTrackingSourceConfig {
  apiToken: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  httpClient?: ShippoHttpClient;
  /** Up to 100 characters stored on the Shippo track; default "Order <orderId>". */
  metadata?: (orderId: string | null) => string | undefined;
}

/**
 * Registers numbers with `POST /tracks/` (so Shippo sends `track_updated`
 * webhooks) and polls with `GET /tracks/{carrier}/{number}`.
 */
export function createShippoTrackingSource(config: ShippoTrackingSourceConfig): DeliveryTrackingSource {
  const client =
    config.httpClient ??
    createShippoHttpClient({ apiToken: config.apiToken, ...(config.baseUrl !== undefined ? { baseUrl: config.baseUrl } : {}), ...(config.fetchImpl !== undefined ? { fetchImpl: config.fetchImpl } : {}) });
  const metadata = config.metadata ?? ((orderId: string | null) => (orderId ? `Order ${orderId}`.slice(0, 100) : undefined));
  const token = (carrier: string) => {
    const t = shippoTrackingCarrierToken(carrier);
    if (!t) throw new Error(`Shippo does not track ${carrier}.`);
    return t;
  };
  return {
    key: "shippo",
    supports: (carrier) => shippoTrackingCarrierToken(carrier) !== null,
    async register({ carrier, trackingNumber, orderId }) {
      if (!client.createTrack) throw new Error("This Shippo client cannot register tracking numbers.");
      const note = metadata(orderId);
      const track = await client.createTrack({ carrier: token(carrier), tracking_number: trackingNumber, ...(note ? { metadata: note } : {}) });
      return shippoTrackingReportFrom({ ...track, tracking_history: track.tracking_history ?? [] });
    },
    async fetch({ carrier, trackingNumber }) {
      const track = await client.getTrackingStatus(token(carrier), trackingNumber);
      return track ? shippoTrackingReportFrom({ ...track, tracking_history: track.tracking_history ?? [] }) : null;
    },
  };
}
