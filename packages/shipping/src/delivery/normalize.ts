import { createHash } from "node:crypto";
import { detectCarrierFromTrackingNumber } from "../manual-adapter.js";
import { DELIVERY_EVENT_KINDS, type DeliveryEventInput, type DeliveryEventKind, type DeliveryLocation, type ProofOfDelivery } from "./types.js";
export { carrierDisplayName, formatDeliveryLocation } from "./display.js";

/** Upper-cased, with spaces and dashes removed: how a shipment is keyed. */
export function normalizeTrackingNumber(trackingNumber: string): string {
  return trackingNumber.replace(/[\s-]+/g, "").toUpperCase();
}

const CARRIER_ALIASES: [RegExp, string][] = [
  [/mail[\s_]*innovations|^upsmi$|^ups_mi$/i, "ups_mail_innovations"],
  [/sure[\s_]*post|ground[\s_]*saver/i, "ups_ground_saver"],
  [/^ups\b|^ups$|united parcel/i, "ups"],
  [/usps|postal service|^us mail/i, "usps"],
  [/fed\s*ex/i, "fedex"],
  [/dhl.*e-?commerce/i, "dhl_ecommerce"],
  [/dhl/i, "dhl_express"],
  [/ontrac/i, "ontrac"],
  [/canada\s*post/i, "canada_post"],
  [/asendia/i, "asendia"],
];

/**
 * A carrier code from any name a provider uses ("USPS", "UPS Mail Innovations",
 * "fedex", "DHL eCommerce"), or from the tracking number's format when no name
 * is given. "unknown" when neither tells.
 */
export function normalizeCarrier(name: string | null | undefined, trackingNumber?: string): string {
  const trimmed = name?.trim() ?? "";
  if (trimmed) {
    for (const [pattern, code] of CARRIER_ALIASES) if (pattern.test(trimmed)) return code;
    return trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  }
  const detected = trackingNumber ? detectCarrierFromTrackingNumber(normalizeTrackingNumber(trackingNumber)) : null;
  return detected ? normalizeCarrier(detected.carrier) : "unknown";
}

/** The carrier's public tracking page for a number, or null for a carrier without a known page. */
export function carrierTrackingPage(carrier: string, trackingNumber: string): string | null {
  const n = encodeURIComponent(trackingNumber);
  switch (carrier) {
    case "usps":
      return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`;
    case "ups":
    case "ups_mail_innovations":
    case "ups_ground_saver":
      return `https://www.ups.com/track?tracknum=${n}`;
    case "fedex":
      return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
    case "dhl_express":
    case "dhl_ecommerce":
      return `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${n}`;
    default:
      return null;
  }
}

const KIND_RANK = new Map<DeliveryEventKind, number>(DELIVERY_EVENT_KINDS.map((kind, index) => [kind, index]));

/** ISO 8601 in UTC with milliseconds, or the input unchanged when it can't be parsed. */
export function normalizeTimestamp(value: string): string {
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? value : new Date(ms).toISOString();
}

/** Oldest first. Steps at the same moment go in the order of DELIVERY_EVENT_KINDS (label, transit, ..., delivered, returned). */
export function compareDeliveryEvents(a: Pick<DeliveryEventInput, "occurredAt" | "kind">, b: Pick<DeliveryEventInput, "occurredAt" | "kind">): number {
  const at = Date.parse(a.occurredAt) - Date.parse(b.occurredAt);
  if (at !== 0 && !Number.isNaN(at)) return at;
  return (KIND_RANK.get(a.kind) ?? 0) - (KIND_RANK.get(b.kind) ?? 0);
}

const lower = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();

/**
 * The id of a step: the same for the same step however often, and through
 * whichever channel (webhook or poll), it is reported. Built from the
 * shipment, kind, time, the carrier's description and the city.
 */
export function deliveryEventId(shipmentId: string, event: Pick<DeliveryEventInput, "kind" | "occurredAt" | "description" | "location">): string {
  const key = JSON.stringify([shipmentId, event.kind, normalizeTimestamp(event.occurredAt), lower(event.description), lower(event.location?.city)]);
  return createHash("sha256").update(key).digest("hex").slice(0, 32);
}

/** A location with every field null becomes null. */
export function compactLocation(location: Partial<DeliveryLocation> | null | undefined): DeliveryLocation | null {
  if (!location) return null;
  const clean = (v: string | null | undefined) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const result = { city: clean(location.city), state: clean(location.state), postalCode: clean(location.postalCode), country: clean(location.country) };
  return result.city || result.state || result.postalCode || result.country ? result : null;
}

/** Proof with nothing in it becomes null. */
export function compactProof(proof: Partial<ProofOfDelivery> | null | undefined): ProofOfDelivery | null {
  if (!proof) return null;
  const clean = (v: string | null | undefined) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const result: ProofOfDelivery = {
    photoUrls: (proof.photoUrls ?? []).filter((url) => typeof url === "string" && url.trim() !== ""),
    signedBy: clean(proof.signedBy),
    signatureImageUrl: clean(proof.signatureImageUrl),
    leftAt: clean(proof.leftAt),
  };
  return result.photoUrls.length || result.signedBy || result.signatureImageUrl || result.leftAt ? result : null;
}

/** Two proofs combined; the newer one's fields win where it has them. */
export function mergeProof(older: ProofOfDelivery | null, newer: ProofOfDelivery | null): ProofOfDelivery | null {
  if (!older) return newer;
  if (!newer) return older;
  return compactProof({
    photoUrls: [...new Set([...older.photoUrls, ...newer.photoUrls])],
    signedBy: newer.signedBy ?? older.signedBy,
    signatureImageUrl: newer.signatureImageUrl ?? older.signatureImageUrl,
    leftAt: newer.leftAt ?? older.leftAt,
  });
}

/** True when the proof has something a person can check: a photo, a signature, or where it was left. */
export function hasProofOfDelivery(proof: ProofOfDelivery | null): boolean {
  return Boolean(proof && (proof.photoUrls.length > 0 || proof.signedBy || proof.signatureImageUrl || proof.leftAt));
}
