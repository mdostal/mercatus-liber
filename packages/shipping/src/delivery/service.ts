import type { EventBus } from "@mercatus-liber/core";
import {
  compactLocation,
  compactProof,
  compareDeliveryEvents,
  deliveryEventId,
  hasProofOfDelivery,
  mergeProof,
  normalizeCarrier,
  normalizeTimestamp,
  normalizeTrackingNumber,
} from "./normalize.js";
import { isOpenShipment, type DeliveryTrackingStore, type ShipmentPatch } from "./store.js";
import {
  PROBLEM_DELIVERY_KINDS,
  SHIPPING_DELIVERY_UPDATED,
  type DeliveryEvent,
  type DeliveryEventKind,
  type DeliveryTrackingSource,
  type DeliveryUpdated,
  type RegisterShipmentInput,
  type TrackedShipment,
  type TrackingReport,
} from "./types.js";

export interface DeliveryTrackingServiceDeps {
  store: DeliveryTrackingStore;
  events: EventBus;
  /** Tried in order; the first that supports the carrier takes the shipment. Empty is allowed: shipments are then stored but not tracked. */
  sources?: DeliveryTrackingSource[];
  now?: () => Date;
  /** Called with a source's error when registering or polling fails. Nothing is thrown for those. */
  onSourceError?: (error: unknown, context: { source: string; trackingNumber: string; action: "register" | "fetch" }) => void;
}

export type IngestOutcome = { outcome: "unknown_shipment" } | { outcome: "recorded"; shipment: TrackedShipment; added: number; published: number };

export type AttentionReason =
  | "exception"
  | "returned"
  | "delivery_attempted"
  | "available_for_pickup"
  | "delivered_without_proof"
  | "no_movement"
  | "not_tracked";

export interface AttentionItem {
  shipment: TrackedShipment;
  reason: AttentionReason;
  /** One sentence for the owner. */
  detail: string;
}

export interface DeliveryTrackingService {
  /**
   * Starts tracking a parcel. Registering the same number again only fills in
   * what was missing (order, lines, tracking page) and retries a source that
   * failed before. Never throws for a source failure: the error is kept on the
   * shipment (`registrationError`) and polling retries it.
   */
  register(input: RegisterShipmentInput): Promise<TrackedShipment>;
  /**
   * Records what a source reported (a webhook body or a poll). New steps are
   * stored, the shipment's status, proof and hand-off are updated, and each
   * new step is published as `shipping.delivery.updated`, oldest first. A
   * report for a number nobody registered changes nothing.
   *
   * A step is marked published only after its publish returned, so if a
   * subscriber throws, the next ingest of that shipment publishes it again
   * (and the error is rethrown now, so a webhook sender retries).
   */
  ingest(report: TrackingReport): Promise<IngestOutcome>;
  /**
   * The polling fallback: asks each open shipment's source for news, at most
   * once per `minIntervalMinutes` per shipment, and retries failed
   * registrations. Shipments registered more than `maxAgeDays` ago are skipped.
   */
  pollOpen(options?: { minIntervalMinutes?: number; maxAgeDays?: number; limit?: number }): Promise<{ checked: number; published: number; failed: number }>;
  /** Stops tracking, e.g. after a label was voided. */
  stop(trackingNumber: string): Promise<void>;
  /** Every shipment of an order with its steps, oldest first. */
  timelineForOrder(orderId: string): Promise<{ shipment: TrackedShipment; events: DeliveryEvent[] }[]>;
  /** Shipments the owner should look at, newest registration first. */
  listNeedingAttention(options?: { sinceDays?: number; noMovementDays?: number }): Promise<AttentionItem[]>;
}

const DAY = 86_400_000;

export function createDeliveryTrackingService(deps: DeliveryTrackingServiceDeps): DeliveryTrackingService {
  const { store, events } = deps;
  const sources = deps.sources ?? [];
  const now = () => (deps.now ? deps.now() : new Date());
  const onSourceError = deps.onSourceError ?? (() => {});
  const sourceByKey = (key: string | null) => (key ? sources.find((s) => s.key === key) : undefined);

  async function registerWithSource(shipment: TrackedShipment): Promise<TrackedShipment> {
    const source = sourceByKey(shipment.source) ?? sources.find((s) => s.supports(shipment.carrier));
    if (!source) {
      const registrationError = shipment.carrier === "unknown" ? "The carrier could not be told from the tracking number, and none was given." : `No tracking source takes ${shipment.carrier}.`;
      await store.updateShipment(shipment.id, { registrationError });
      return { ...shipment, registrationError };
    }
    if (!source.register) {
      await store.updateShipment(shipment.id, { source: source.key, registrationError: null });
      return { ...shipment, source: source.key, registrationError: null };
    }
    try {
      const report = await source.register({ carrier: shipment.carrier, trackingNumber: shipment.trackingNumber, orderId: shipment.orderId });
      const patch: ShipmentPatch = { source: source.key, registrationError: null, sourceTrackerId: report?.sourceTrackerId ?? shipment.sourceTrackerId, lastCheckedAt: now().toISOString() };
      await store.updateShipment(shipment.id, patch);
      if (report) await ingest(report);
      return (await store.getShipment(shipment.id)) ?? { ...shipment, ...patch };
    } catch (error) {
      onSourceError(error, { source: source.key, trackingNumber: shipment.trackingNumber, action: "register" });
      const registrationError = `${source.key}: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500);
      await store.updateShipment(shipment.id, { registrationError });
      return { ...shipment, registrationError };
    }
  }

  async function register(input: RegisterShipmentInput): Promise<TrackedShipment> {
    const id = normalizeTrackingNumber(input.trackingNumber);
    if (!id) throw new Error("A tracking number is required.");
    const { shipment, created } = await store.upsertShipment({
      id,
      trackingNumber: input.trackingNumber.trim(),
      carrier: normalizeCarrier(input.carrier, id),
      registeredAt: now().toISOString(),
      orderId: input.orderId ?? null,
      skuIds: input.skuIds ?? [],
      lineIds: input.lineIds ?? [],
      fulfillmentProvider: input.fulfillmentProvider ?? null,
      trackingUrl: input.trackingUrl ?? null,
    });
    if (shipment.stoppedAt) return shipment;
    if (created || !shipment.source || shipment.registrationError) return registerWithSource(shipment);
    return shipment;
  }

  async function ingest(report: TrackingReport): Promise<IngestOutcome> {
    const shipment = await store.findByTrackingNumber(normalizeTrackingNumber(report.trackingNumber));
    if (!shipment) return { outcome: "unknown_shipment" };
    const recordedAt = now().toISOString();
    const reportedCarrier = normalizeCarrier(report.carrier, shipment.id);
    const carrier = shipment.carrier === "unknown" ? reportedCarrier : shipment.carrier;

    const incoming: DeliveryEvent[] = report.events
      .filter((e) => e.occurredAt && !Number.isNaN(Date.parse(e.occurredAt)))
      .map((e) => {
        const location = compactLocation(e.location);
        const proof = compactProof(e.proof ?? null);
        const base = { kind: e.kind, occurredAt: normalizeTimestamp(e.occurredAt), description: e.description.trim(), location };
        return {
          ...base,
          id: deliveryEventId(shipment.id, base),
          shipmentId: shipment.id,
          trackingNumber: shipment.trackingNumber,
          carrier,
          source: report.source,
          sourceStatus: e.sourceStatus,
          ...(proof ? { proof } : {}),
          ...(e.handoff ? { handoff: { ...e.handoff } } : {}),
          recordedAt,
          publishedAt: null,
        };
      });
    const added = await store.addEvents(incoming);
    const all = await store.listEvents(shipment.id);
    const latest = all.length ? all[all.length - 1]! : null;

    // Proof: from the delivered step, plus whatever the report gives for the parcel as a whole.
    let proof = shipment.proof;
    for (const e of all) if (e.kind === "delivered" && e.proof) proof = mergeProof(proof, e.proof);
    proof = mergeProof(proof, compactProof(report.proof ?? null));
    const handoff = report.handoff ?? [...all].reverse().find((e) => e.handoff)?.handoff ?? shipment.handoff;
    const delivered = [...all].reverse().find((e) => e.kind === "delivered");

    const patch: ShipmentPatch = {
      status: latest?.kind ?? shipment.status,
      statusAt: latest?.occurredAt ?? shipment.statusAt,
      deliveredAt: delivered?.occurredAt ?? shipment.deliveredAt,
      proof,
      handoff: handoff ?? null,
      estimatedDeliveryAt: report.estimatedDeliveryAt ?? shipment.estimatedDeliveryAt,
      trackingUrl: shipment.trackingUrl ?? report.trackingUrl ?? null,
      sourceTrackerId: shipment.sourceTrackerId ?? report.sourceTrackerId ?? null,
      lastCheckedAt: recordedAt,
      ...(carrier !== shipment.carrier ? { carrier } : {}),
      // A source that reports a shipment nobody registered with it (a webhook from a label bought there) is its source from now on.
      ...(shipment.source ? {} : { source: report.source, registrationError: null }),
    };
    await store.updateShipment(shipment.id, patch);
    const updated: TrackedShipment = { ...shipment, ...patch };

    // Everything not yet published, oldest first: this ingest's new steps and any a failed subscriber left behind.
    const pending = all.filter((e) => !e.publishedAt).sort(compareDeliveryEvents);
    let published = 0;
    for (const event of pending) {
      await events.publish<DeliveryUpdated>(SHIPPING_DELIVERY_UPDATED, {
        changeId: event.id,
        shipment: updated,
        event,
        isLatest: event.id === latest?.id,
        previousStatus: shipment.status,
      });
      await store.markPublished(event.id, now().toISOString());
      published += 1;
    }
    return { outcome: "recorded", shipment: updated, added: added.length, published };
  }

  return {
    register,
    ingest,

    async pollOpen(options = {}) {
      const minInterval = (options.minIntervalMinutes ?? 60) * 60_000;
      const maxAge = (options.maxAgeDays ?? 60) * DAY;
      const limit = options.limit ?? 50;
      const at = now().getTime();
      let checked = 0;
      let published = 0;
      let failed = 0;
      for (const shipment of await store.listOpen()) {
        if (checked >= limit) break;
        if (at - Date.parse(shipment.registeredAt) > maxAge) continue;
        if (shipment.lastCheckedAt && at - Date.parse(shipment.lastCheckedAt) < minInterval) continue;
        checked += 1;
        if (!shipment.source || shipment.registrationError) {
          const after = await registerWithSource(shipment);
          if (after.registrationError) failed += 1;
          await store.updateShipment(shipment.id, { lastCheckedAt: now().toISOString() });
          continue;
        }
        const source = sourceByKey(shipment.source);
        if (!source?.fetch) {
          await store.updateShipment(shipment.id, { lastCheckedAt: now().toISOString() });
          continue;
        }
        try {
          const report = await source.fetch({ carrier: shipment.carrier, trackingNumber: shipment.trackingNumber, sourceTrackerId: shipment.sourceTrackerId });
          if (report) {
            const result = await ingest(report);
            if (result.outcome === "recorded") published += result.published;
          } else {
            await store.updateShipment(shipment.id, { lastCheckedAt: now().toISOString() });
          }
        } catch (error) {
          failed += 1;
          onSourceError(error, { source: source.key, trackingNumber: shipment.trackingNumber, action: "fetch" });
          await store.updateShipment(shipment.id, { lastCheckedAt: now().toISOString() });
        }
      }
      return { checked, published, failed };
    },

    async stop(trackingNumber) {
      const shipment = await store.findByTrackingNumber(normalizeTrackingNumber(trackingNumber));
      if (shipment && !shipment.stoppedAt) await store.updateShipment(shipment.id, { stoppedAt: now().toISOString() });
    },

    async timelineForOrder(orderId) {
      const shipments = await store.listForOrder(orderId);
      return Promise.all(shipments.map(async (shipment) => ({ shipment, events: await store.listEvents(shipment.id) })));
    },

    async listNeedingAttention(options = {}) {
      const at = now().getTime();
      const since = new Date(at - (options.sinceDays ?? 60) * DAY).toISOString();
      const noMovement = (options.noMovementDays ?? 5) * DAY;
      const items: AttentionItem[] = [];
      for (const shipment of await store.listRegisteredSince(since)) {
        if (shipment.stoppedAt) continue;
        const item = attentionFor(shipment, at, noMovement);
        if (item) items.push(item);
      }
      return items.reverse();
    },
  };
}

const PROBLEM_TEXT: Partial<Record<DeliveryEventKind, string>> = {
  exception: "The carrier reported a problem.",
  returned: "The parcel is being returned to the sender.",
  delivery_attempted: "The carrier tried to deliver and could not.",
  available_for_pickup: "The parcel is waiting for pickup.",
};

/** Why a shipment needs a look, or null. Exported for stores that build their own list. */
export function attentionFor(shipment: TrackedShipment, nowMs: number, noMovementMs: number): AttentionItem | null {
  if (shipment.status && PROBLEM_DELIVERY_KINDS.includes(shipment.status)) {
    return { shipment, reason: shipment.status as AttentionReason, detail: PROBLEM_TEXT[shipment.status] ?? shipment.status };
  }
  if (shipment.status === "delivered" && !hasProofOfDelivery(shipment.proof)) {
    return { shipment, reason: "delivered_without_proof", detail: "Marked delivered with no photo, signature or drop-off location from the carrier." };
  }
  if (!shipment.source || shipment.registrationError) {
    return { shipment, reason: "not_tracked", detail: shipment.registrationError ?? "No tracking source is registered for this parcel." };
  }
  const lastMove = Date.parse(shipment.statusAt ?? shipment.registeredAt);
  if (isOpenShipment(shipment) && nowMs - lastMove > noMovementMs) {
    return { shipment, reason: "no_movement", detail: `No carrier update for ${Math.floor((nowMs - lastMove) / DAY)} days.` };
  }
  return null;
}
