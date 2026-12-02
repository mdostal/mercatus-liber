/**
 * Delivery tracking: one carrier-agnostic stream of what happened to a
 * parcel after it left, whoever shipped it (a POD provider, a dropshipper, or
 * a label the store bought itself) and whichever service reported it (a
 * tracking aggregator's webhook, a poll, a carrier API).
 *
 * See docs/subsystems/29-delivery-tracking.md.
 */

/** The normalized steps every source is mapped onto. */
export const DELIVERY_EVENT_KINDS = [
  "label_created",
  "in_transit",
  "out_for_delivery",
  "available_for_pickup",
  "delivery_attempted",
  "exception",
  "delivered",
  "returned",
] as const;

export type DeliveryEventKind = (typeof DELIVERY_EVENT_KINDS)[number];

/** Kinds a parcel does not move on from by itself. A shipment in one of these is no longer polled. */
export const FINAL_DELIVERY_KINDS: readonly DeliveryEventKind[] = ["delivered", "returned"];

/** Kinds that mean someone (the shopper or the owner) may have to act. */
export const PROBLEM_DELIVERY_KINDS: readonly DeliveryEventKind[] = ["delivery_attempted", "exception", "returned", "available_for_pickup"];

export interface DeliveryLocation {
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
}

/**
 * Proof of delivery, only as the source gave it. Every field is null or empty
 * when the source said nothing; nothing here is ever inferred.
 */
export interface ProofOfDelivery {
  /** Delivery photos. URLs or `data:` URIs, exactly as the source returned them. */
  photoUrls: string[];
  /** The name the carrier recorded as signing for the parcel. */
  signedBy: string | null;
  /** An image of the signature, when the source returns one. */
  signatureImageUrl: string | null;
  /** Where the carrier left it, in the carrier's words: "Front Door", "Mailroom", "Parcel Locker". */
  leftAt: string | null;
}

/**
 * A parcel handed from one carrier to another for the last mile, such as UPS
 * Mail Innovations or UPS Ground Saver passing to USPS. `trackingNumber` is the
 * second carrier's number when the source gives it.
 */
export interface CarrierHandoff {
  carrier: string;
  trackingNumber: string | null;
}

/** One step as a source reports it, before it is stored. */
export interface DeliveryEventInput {
  kind: DeliveryEventKind;
  /** When it happened (ISO 8601), as the carrier reported it. */
  occurredAt: string;
  /** The carrier's own words for the step. */
  description: string;
  location: DeliveryLocation | null;
  /** The source's raw status, e.g. "TRANSIT/out_for_delivery", for debugging a mapping. */
  sourceStatus: string | null;
  proof?: ProofOfDelivery | null;
  handoff?: CarrierHandoff | null;
}

/** Everything one source knows about one tracking number right now: a webhook body or a poll. */
export interface TrackingReport {
  /** The source's key, e.g. "shippo". */
  source: string;
  /** A carrier code from `normalizeCarrier`, or the source's own name for it. */
  carrier: string;
  trackingNumber: string;
  /** Every step the source knows, in any order. Steps already stored are ignored. */
  events: DeliveryEventInput[];
  estimatedDeliveryAt?: string | null;
  trackingUrl?: string | null;
  /** Proof the source gives for the parcel as a whole rather than on a step. */
  proof?: ProofOfDelivery | null;
  handoff?: CarrierHandoff | null;
  /** The source's own id for its tracker, when it has one. */
  sourceTrackerId?: string | null;
}

/** A parcel being tracked. One per tracking number. */
export interface TrackedShipment {
  /** The tracking number, upper-cased with spaces removed. */
  id: string;
  trackingNumber: string;
  /** A carrier code from `normalizeCarrier` ("usps", "ups", "fedex", "dhl_express", ...), or "unknown". */
  carrier: string;
  orderId: string | null;
  skuIds: string[];
  lineIds: string[];
  /** Who shipped it, as fulfillment names providers ("printful", "x3d", "manual"). */
  fulfillmentProvider: string | null;
  trackingUrl: string | null;
  /** The tracking source this shipment is registered with, or null when none could take it. */
  source: string | null;
  sourceTrackerId: string | null;
  /** Why registering with a source failed, the last time it was tried. Cleared on success. */
  registrationError: string | null;
  registeredAt: string;
  /** The kind of the latest step, or null before the first one. */
  status: DeliveryEventKind | null;
  statusAt: string | null;
  estimatedDeliveryAt: string | null;
  deliveredAt: string | null;
  proof: ProofOfDelivery | null;
  handoff: CarrierHandoff | null;
  lastCheckedAt: string | null;
  /** Set when the store stopped tracking it, e.g. a voided label. A stopped shipment is never polled or flagged. */
  stoppedAt: string | null;
}

/** A stored step. */
export interface DeliveryEvent extends DeliveryEventInput {
  /** Derived from the shipment and the step's content, so the same step reported twice gets the same id. */
  id: string;
  shipmentId: string;
  trackingNumber: string;
  carrier: string;
  source: string;
  recordedAt: string;
  /** null until it has been published on the event bus. */
  publishedAt: string | null;
}

/** What `register` needs. Only the tracking number is required. */
export interface RegisterShipmentInput {
  trackingNumber: string;
  /** Any carrier name or code. Detected from the number's format when omitted. */
  carrier?: string | null;
  orderId?: string | null;
  skuIds?: string[];
  lineIds?: string[];
  fulfillmentProvider?: string | null;
  trackingUrl?: string | null;
}

/** Published once per new step, oldest first. */
export const SHIPPING_DELIVERY_UPDATED = "shipping.delivery.updated";

export interface DeliveryUpdated {
  /** The step's id. The same on a republish; a subscriber that acts once keys on it. */
  changeId: string;
  shipment: TrackedShipment;
  event: DeliveryEvent;
  /** True when this step is the shipment's newest. A batch of old steps (a first poll) publishes all of them, but only the newest is "latest". */
  isLatest: boolean;
  /** The shipment's status before this ingest. */
  previousStatus: DeliveryEventKind | null;
}

/**
 * A service that can tell us about a tracking number: an aggregator
 * (Shippo, EasyPost) or a carrier's own API.
 */
export interface DeliveryTrackingSource {
  key: string;
  /** Whether this source can track the carrier (a code from `normalizeCarrier`). */
  supports(carrier: string): boolean;
  /**
   * Starts tracking so the source sends webhooks. Returns what it already
   * knows, or null. Optional: a poll-only source omits it.
   */
  register?(input: { carrier: string; trackingNumber: string; orderId: string | null }): Promise<TrackingReport | null>;
  /** What the source knows now, or null when it has no record. Used by polling. */
  fetch?(input: { carrier: string; trackingNumber: string; sourceTrackerId: string | null }): Promise<TrackingReport | null>;
}
