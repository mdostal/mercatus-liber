import { createHash } from "node:crypto";
import type { EventBus } from "@mercatus-liber/core";
import { carrierDisplayName, formatDeliveryLocation, hasProofOfDelivery } from "./normalize.js";
import type { DeliveryTrackingStore } from "./store.js";
import { SHIPPING_DELIVERY_UPDATED, type DeliveryEventKind, type DeliveryUpdated, type ProofOfDelivery } from "./types.js";

export type DeliveryNoticeKind = "out_for_delivery" | "delivered" | "problem";

/**
 * What to tell the shopper about one step. The store renders it in its own
 * email template; `text` is a plain default it can use as is.
 */
export interface DeliveryNotice {
  kind: DeliveryNoticeKind;
  /** For a problem notice, which problem. */
  problem: DeliveryEventKind | null;
  orderId: string | null;
  trackingNumber: string;
  carrierName: string;
  trackingUrl: string | null;
  subject: string;
  /** Short paragraphs, no greeting or sign-off. */
  lines: string[];
  /** Photos from the carrier, when it gave any. */
  photoUrls: string[];
  proof: ProofOfDelivery | null;
  /**
   * Sent once per key: delivered once per parcel, a given problem once per
   * parcel, out for delivery once per parcel per day (a second attempt the
   * next day is announced again). Safe as an HTTP header (hex only).
   */
  key: string;
}

/** For the owner: something to chase. */
export interface DeliveryAlert {
  orderId: string | null;
  trackingNumber: string;
  subject: string;
  text: string;
  key: string;
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 40);

const PROBLEM_LINES: Partial<Record<DeliveryEventKind, string>> = {
  delivery_attempted: "The carrier tried to deliver your package but couldn't. They usually try again on the next business day, or leave a note saying where to pick it up.",
  exception: "The carrier reported a problem with your package. It may be delayed.",
  returned: "Your package is on its way back to us. We'll reach out about getting it to you.",
  available_for_pickup: "Your package is waiting for you to pick it up.",
};

const PROBLEM_SUBJECTS: Partial<Record<DeliveryEventKind, string>> = {
  delivery_attempted: "We missed you: delivery attempted",
  exception: "A problem with your delivery",
  returned: "Your package is being returned",
  available_for_pickup: "Your package is ready for pickup",
};

/** "Left at: Front Door", "Signed for by: J SMITH", in that order, only what the carrier gave. */
export function proofLines(proof: ProofOfDelivery | null): string[] {
  if (!proof) return [];
  return [proof.leftAt ? `Left at: ${proof.leftAt}` : null, proof.signedBy ? `Signed for by: ${proof.signedBy}` : null].filter((x): x is string => Boolean(x));
}

/**
 * The shopper notice for a published step, or null when this step should not
 * be announced. Only the shipment's newest step is announced, and only when it
 * happened within `maxAgeHours` (default 72), so a first poll that brings in a
 * week of history sends at most one email, about where the parcel is now.
 */
export function deliveryNoticeFor(update: DeliveryUpdated, options: { now?: Date; maxAgeHours?: number } = {}): DeliveryNotice | null {
  const { shipment, event } = update;
  if (!update.isLatest || shipment.stoppedAt) return null;
  const now = (options.now ?? new Date()).getTime();
  if (now - Date.parse(event.occurredAt) > (options.maxAgeHours ?? 72) * 3_600_000) return null;

  const carrierName = carrierDisplayName(event.handoff?.carrier ?? shipment.handoff?.carrier ?? shipment.carrier);
  const base = { orderId: shipment.orderId, trackingNumber: shipment.trackingNumber, carrierName, trackingUrl: shipment.trackingUrl };
  const where = formatDeliveryLocation(event.location);

  if (event.kind === "out_for_delivery") {
    return {
      ...base,
      kind: "out_for_delivery",
      problem: null,
      subject: "Out for delivery today",
      lines: [`Your package is out for delivery with ${carrierName}${where ? ` in ${where}` : ""}. It should arrive today.`],
      photoUrls: [],
      proof: null,
      key: `delivery-ofd-${hash(`${shipment.id}|${event.occurredAt.slice(0, 10)}`)}`,
    };
  }

  if (event.kind === "delivered") {
    const proof = shipment.proof;
    const lines = [`${carrierName} marked your package delivered${where ? ` in ${where}` : ""}.`, ...proofLines(proof)];
    if (proof?.photoUrls.length) lines.push("The carrier's delivery photo is below.");
    lines.push(hasProofOfDelivery(proof) ? "If you can't find it, reply to this email and we'll help." : "If you can't find it, check around your door, mailbox and mailroom, then reply to this email and we'll chase it with the carrier.");
    return { ...base, kind: "delivered", problem: null, subject: "Your package was delivered", lines, photoUrls: proof?.photoUrls ?? [], proof, key: `delivery-delivered-${hash(shipment.id)}` };
  }

  const problemLine = PROBLEM_LINES[event.kind];
  if (problemLine) {
    const lines = [problemLine];
    if (event.description) lines.push(`${carrierName} says: "${event.description}"${where ? ` (${where})` : ""}.`);
    lines.push("Reply to this email if you need a hand.");
    return {
      ...base,
      kind: "problem",
      problem: event.kind,
      subject: PROBLEM_SUBJECTS[event.kind] ?? "An update on your delivery",
      lines,
      photoUrls: [],
      proof: null,
      key: `delivery-problem-${hash(`${shipment.id}|${event.kind}`)}`,
    };
  }
  return null;
}

/** A plain-text body for a notice, with the tracking link and the order page. */
export function deliveryNoticeText(notice: DeliveryNotice, options: { orderUrl?: string | null } = {}): string {
  return [
    ...notice.lines,
    "",
    notice.trackingUrl ? `Track it: ${notice.trackingUrl}` : `Tracking number: ${notice.trackingNumber} (${notice.carrierName})`,
    ...(options.orderUrl ? [`Your order: ${options.orderUrl}`] : []),
  ].join("\n");
}

/**
 * The owner alert for a published step, or null. Problems always alert
 * (once per parcel and problem). A delivery with no photo, signature or
 * drop-off location alerts only with `alertOnDeliveredWithoutProof`, because
 * most USPS deliveries come without any proof through an API.
 */
export function deliveryAlertFor(update: DeliveryUpdated, options: { alertOnDeliveredWithoutProof?: boolean; adminUrl?: string | null } = {}): DeliveryAlert | null {
  const { shipment, event } = update;
  if (!update.isLatest || shipment.stoppedAt) return null;
  const name = carrierDisplayName(shipment.carrier);
  const where = formatDeliveryLocation(event.location);
  const head = `Order ${shipment.orderId ?? "(none)"} · ${name} ${shipment.trackingNumber}${shipment.handoff ? ` (handed to ${carrierDisplayName(shipment.handoff.carrier)}${shipment.handoff.trackingNumber ? ` ${shipment.handoff.trackingNumber}` : ""})` : ""}`;
  const tail = [shipment.trackingUrl ? `Tracking: ${shipment.trackingUrl}` : null, options.adminUrl ? `Admin: ${options.adminUrl}` : null].filter(Boolean) as string[];

  if (PROBLEM_LINES[event.kind]) {
    return {
      orderId: shipment.orderId,
      trackingNumber: shipment.trackingNumber,
      subject: `Delivery ${event.kind.replace(/_/g, " ")}: order ${shipment.orderId ?? shipment.trackingNumber}`,
      text: [head, `${event.kind.replace(/_/g, " ")} at ${event.occurredAt}${where ? ` in ${where}` : ""}`, event.description ? `Carrier: "${event.description}"` : "", ...tail].filter(Boolean).join("\n"),
      key: `delivery-alert-${hash(`${shipment.id}|${event.kind}`)}`,
    };
  }
  if (event.kind === "delivered" && options.alertOnDeliveredWithoutProof && !hasProofOfDelivery(shipment.proof)) {
    return {
      orderId: shipment.orderId,
      trackingNumber: shipment.trackingNumber,
      subject: `Delivered with no proof: order ${shipment.orderId ?? shipment.trackingNumber}`,
      text: [head, `Marked delivered at ${event.occurredAt}${where ? ` in ${where}` : ""} with no photo, signature or drop-off location.`, ...tail].join("\n"),
      key: `delivery-alert-${hash(`${shipment.id}|delivered_without_proof`)}`,
    };
  }
  return null;
}

export interface DeliveryNotificationDeps {
  events: EventBus;
  /** Records which notices went out, so each is sent once even past an email service's idempotency window. */
  store: Pick<DeliveryTrackingStore, "hasNotice" | "recordNotice">;
  /** Sends the shopper notice. Return false (or throw) when it was not sent; it is then tried again on the next publish. */
  notifyCustomer?: (notice: DeliveryNotice, update: DeliveryUpdated) => Promise<boolean>;
  /** Sends the owner alert. Same contract as `notifyCustomer`. */
  alertOwner?: (alert: DeliveryAlert, update: DeliveryUpdated) => Promise<boolean>;
  alertOnDeliveredWithoutProof?: boolean;
  adminUrl?: (update: DeliveryUpdated) => string | null;
  /** Hours after which a step is too old to announce. Default 72. */
  maxAgeHours?: number;
  now?: () => Date;
}

/**
 * Subscribes to `shipping.delivery.updated` and sends the shopper notices and
 * owner alerts, each once per key. A send that fails throws, so the step stays
 * unpublished and goes out again on the next ingest of that parcel.
 */
export function registerDeliveryNotifications(deps: DeliveryNotificationDeps): void {
  deps.events.subscribe<DeliveryUpdated>(SHIPPING_DELIVERY_UPDATED, async (update) => {
    const now = deps.now ? deps.now() : new Date();
    const failures: string[] = [];
    const notice = deps.notifyCustomer ? deliveryNoticeFor(update, { now, ...(deps.maxAgeHours !== undefined ? { maxAgeHours: deps.maxAgeHours } : {}) }) : null;
    if (notice && deps.notifyCustomer && !(await deps.store.hasNotice(notice.key))) {
      if (await deps.notifyCustomer(notice, update)) await deps.store.recordNotice(notice.key, now.toISOString());
      else failures.push(`customer ${notice.kind} notice for ${update.shipment.trackingNumber}`);
    }
    const alert = deps.alertOwner ? deliveryAlertFor(update, { alertOnDeliveredWithoutProof: deps.alertOnDeliveredWithoutProof ?? false, adminUrl: deps.adminUrl?.(update) ?? null }) : null;
    if (alert && deps.alertOwner && !(await deps.store.hasNotice(alert.key))) {
      if (await deps.alertOwner(alert, update)) await deps.store.recordNotice(alert.key, now.toISOString());
      else failures.push(`owner alert for ${update.shipment.trackingNumber}`);
    }
    if (failures.length) throw new Error(`Not sent: ${failures.join("; ")}`);
  });
}
