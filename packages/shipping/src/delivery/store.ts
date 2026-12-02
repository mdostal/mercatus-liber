import { compareDeliveryEvents } from "./normalize.js";
import type { DeliveryEvent, TrackedShipment } from "./types.js";

/** A new shipment, or what to merge into an existing one. */
export type ShipmentRecordInput = Pick<TrackedShipment, "id" | "trackingNumber" | "carrier"> &
  Partial<Pick<TrackedShipment, "orderId" | "skuIds" | "lineIds" | "fulfillmentProvider" | "trackingUrl">> & { registeredAt: string };

export type ShipmentPatch = Partial<Omit<TrackedShipment, "id" | "trackingNumber" | "registeredAt">>;

/**
 * Where tracked shipments, their steps and sent notices are kept.
 * In memory here; Postgres in @mercatus-liber/adapter-postgres
 * (`createPostgresDeliveryTrackingStore`). Every implementation runs
 * `test/delivery-store-contract.ts`.
 */
export interface DeliveryTrackingStore {
  /**
   * Adds a shipment, or fills in an existing one's empty fields: an order id,
   * lines or a tracking page learned later are kept; what is already set is not
   * overwritten. `created` says which happened.
   */
  upsertShipment(input: ShipmentRecordInput): Promise<{ shipment: TrackedShipment; created: boolean }>;
  getShipment(id: string): Promise<TrackedShipment | null>;
  /** The shipment with this id, or whose last-mile hand-off carries this number. */
  findByTrackingNumber(normalizedTrackingNumber: string): Promise<TrackedShipment | null>;
  /** Oldest registration first. */
  listForOrder(orderId: string): Promise<TrackedShipment[]>;
  /** Shipments registered at or after `since` (ISO), oldest first. */
  listRegisteredSince(since: string): Promise<TrackedShipment[]>;
  /** Shipments not stopped whose status is not delivered or returned, oldest registration first. */
  listOpen(): Promise<TrackedShipment[]>;
  updateShipment(id: string, patch: ShipmentPatch): Promise<void>;
  /** Stores the steps whose id is new and returns those; steps already stored are left as they are. */
  addEvents(events: DeliveryEvent[]): Promise<DeliveryEvent[]>;
  /** A shipment's steps, oldest first. */
  listEvents(shipmentId: string): Promise<DeliveryEvent[]>;
  markPublished(eventId: string, at: string): Promise<void>;
  /** Whether a notice with this key was recorded as sent. */
  hasNotice(key: string): Promise<boolean>;
  recordNotice(key: string, at: string): Promise<void>;
}

const copyShipment = (s: TrackedShipment): TrackedShipment => ({
  ...s,
  skuIds: [...s.skuIds],
  lineIds: [...s.lineIds],
  proof: s.proof ? { ...s.proof, photoUrls: [...s.proof.photoUrls] } : null,
  handoff: s.handoff ? { ...s.handoff } : null,
});

const copyEvent = (e: DeliveryEvent): DeliveryEvent => ({
  ...e,
  location: e.location ? { ...e.location } : null,
  ...(e.proof ? { proof: { ...e.proof, photoUrls: [...e.proof.photoUrls] } } : {}),
  ...(e.handoff ? { handoff: { ...e.handoff } } : {}),
});

/** A shipment with every optional field empty. */
export function blankShipment(input: ShipmentRecordInput): TrackedShipment {
  return {
    id: input.id,
    trackingNumber: input.trackingNumber,
    carrier: input.carrier,
    orderId: input.orderId ?? null,
    skuIds: [...(input.skuIds ?? [])],
    lineIds: [...(input.lineIds ?? [])],
    fulfillmentProvider: input.fulfillmentProvider ?? null,
    trackingUrl: input.trackingUrl ?? null,
    source: null,
    sourceTrackerId: null,
    registrationError: null,
    registeredAt: input.registeredAt,
    status: null,
    statusAt: null,
    estimatedDeliveryAt: null,
    deliveredAt: null,
    proof: null,
    handoff: null,
    lastCheckedAt: null,
    stoppedAt: null,
  };
}

/** What `upsertShipment` changes on an existing shipment: only fields still empty. */
export function fillShipment(existing: TrackedShipment, input: ShipmentRecordInput): TrackedShipment {
  return {
    ...existing,
    carrier: existing.carrier === "unknown" ? input.carrier : existing.carrier,
    orderId: existing.orderId ?? input.orderId ?? null,
    skuIds: existing.skuIds.length ? existing.skuIds : [...(input.skuIds ?? [])],
    lineIds: existing.lineIds.length ? existing.lineIds : [...(input.lineIds ?? [])],
    fulfillmentProvider: existing.fulfillmentProvider ?? input.fulfillmentProvider ?? null,
    trackingUrl: existing.trackingUrl ?? input.trackingUrl ?? null,
  };
}

export function isOpenShipment(s: TrackedShipment): boolean {
  return !s.stoppedAt && s.status !== "delivered" && s.status !== "returned";
}

export function createInMemoryDeliveryTrackingStore(): DeliveryTrackingStore {
  const shipments = new Map<string, TrackedShipment>();
  const events = new Map<string, DeliveryEvent>();
  const notices = new Set<string>();
  const ordered = () => [...shipments.values()];

  return {
    async upsertShipment(input) {
      const existing = shipments.get(input.id);
      const shipment = existing ? fillShipment(existing, input) : blankShipment(input);
      shipments.set(input.id, shipment);
      return { shipment: copyShipment(shipment), created: !existing };
    },
    async getShipment(id) {
      const s = shipments.get(id);
      return s ? copyShipment(s) : null;
    },
    async findByTrackingNumber(n) {
      const s = shipments.get(n) ?? ordered().find((x) => x.handoff?.trackingNumber && x.handoff.trackingNumber.replace(/[\s-]+/g, "").toUpperCase() === n);
      return s ? copyShipment(s) : null;
    },
    async listForOrder(orderId) {
      return ordered().filter((s) => s.orderId === orderId).map(copyShipment);
    },
    async listRegisteredSince(since) {
      const from = Date.parse(since);
      return ordered().filter((s) => Date.parse(s.registeredAt) >= from).map(copyShipment);
    },
    async listOpen() {
      return ordered().filter(isOpenShipment).map(copyShipment);
    },
    async updateShipment(id, patch) {
      const s = shipments.get(id);
      if (s) shipments.set(id, { ...s, ...patch });
    },
    async addEvents(list) {
      const added: DeliveryEvent[] = [];
      for (const event of list) {
        if (events.has(event.id)) continue;
        events.set(event.id, copyEvent(event));
        added.push(copyEvent(event));
      }
      return added;
    },
    async listEvents(shipmentId) {
      return [...events.values()].filter((e) => e.shipmentId === shipmentId).sort(compareDeliveryEvents).map(copyEvent);
    },
    async markPublished(eventId, at) {
      const e = events.get(eventId);
      if (e) e.publishedAt = at;
    },
    async hasNotice(key) {
      return notices.has(key);
    },
    async recordNotice(key) {
      notices.add(key);
    },
  };
}
