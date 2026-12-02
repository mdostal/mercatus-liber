import type { Pool } from "pg";
import { blankShipment, fillShipment, type DeliveryEvent, type DeliveryEventKind, type DeliveryTrackingStore, type ShipmentPatch, type TrackedShipment } from "@mercatus-liber/shipping";

// A shipment is one JSONB document keyed by its normalized tracking number; the columns beside it are only what is
// filtered or sorted on. Steps are rows so a step is stored once (primary key) and listed in order.
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS delivery_shipments (
  id TEXT PRIMARY KEY,
  order_id TEXT,
  handoff_number TEXT,
  registered_at TIMESTAMPTZ NOT NULL,
  open BOOLEAN NOT NULL DEFAULT TRUE,
  doc JSONB NOT NULL,
  seq BIGSERIAL
);
CREATE INDEX IF NOT EXISTS delivery_shipments_order_idx ON delivery_shipments (order_id);
CREATE INDEX IF NOT EXISTS delivery_shipments_handoff_idx ON delivery_shipments (handoff_number);
CREATE INDEX IF NOT EXISTS delivery_shipments_open_idx ON delivery_shipments (open, seq);
CREATE TABLE IF NOT EXISTS delivery_events (
  id TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  kind_rank INT NOT NULL,
  published_at TEXT,
  doc JSONB NOT NULL,
  seq BIGSERIAL
);
CREATE INDEX IF NOT EXISTS delivery_events_shipment_idx ON delivery_events (shipment_id, occurred_at, kind_rank, seq);
CREATE TABLE IF NOT EXISTS delivery_notices (
  key TEXT PRIMARY KEY,
  sent_at TEXT NOT NULL
);
`;

const KIND_RANK: Record<DeliveryEventKind, number> = {
  label_created: 0,
  in_transit: 1,
  out_for_delivery: 2,
  available_for_pickup: 3,
  delivery_attempted: 4,
  exception: 5,
  delivered: 6,
  returned: 7,
};

const handoffNumber = (s: TrackedShipment) => (s.handoff?.trackingNumber ? s.handoff.trackingNumber.replace(/[\s-]+/g, "").toUpperCase() : null);
const isOpen = (s: TrackedShipment) => !s.stoppedAt && s.status !== "delivered" && s.status !== "returned";

/** Postgres-backed DeliveryTrackingStore (tables `delivery_shipments`, `delivery_events`, `delivery_notices`, created on first use). */
export function createPostgresDeliveryTrackingStore(pool: Pool): DeliveryTrackingStore {
  let ready: Promise<unknown> | undefined;
  const ensure = (): Promise<unknown> => {
    ready ??= pool.query(SCHEMA_SQL).catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    return ready;
  };
  const write = async (s: TrackedShipment) => {
    await pool.query("UPDATE delivery_shipments SET order_id = $2, handoff_number = $3, open = $4, doc = $5::jsonb WHERE id = $1", [s.id, s.orderId, handoffNumber(s), isOpen(s), JSON.stringify(s)]);
  };
  const get = async (id: string): Promise<TrackedShipment | null> => {
    const { rows } = await pool.query<{ doc: TrackedShipment }>("SELECT doc FROM delivery_shipments WHERE id = $1", [id]);
    return rows[0]?.doc ?? null;
  };
  const list = async (where: string, values: unknown[]): Promise<TrackedShipment[]> => {
    await ensure();
    const { rows } = await pool.query<{ doc: TrackedShipment }>(`SELECT doc FROM delivery_shipments WHERE ${where} ORDER BY seq`, values);
    return rows.map((r) => r.doc);
  };

  return {
    async upsertShipment(input) {
      await ensure();
      const fresh = blankShipment(input);
      const { rows } = await pool.query<{ id: string }>(
        "INSERT INTO delivery_shipments (id, order_id, handoff_number, registered_at, open, doc) VALUES ($1, $2, NULL, $3, TRUE, $4::jsonb) ON CONFLICT (id) DO NOTHING RETURNING id",
        [fresh.id, fresh.orderId, fresh.registeredAt, JSON.stringify(fresh)],
      );
      if (rows.length) return { shipment: fresh, created: true };
      const existing = (await get(input.id))!;
      const filled = fillShipment(existing, input);
      await write(filled);
      return { shipment: filled, created: false };
    },
    async getShipment(id) {
      await ensure();
      return get(id);
    },
    async findByTrackingNumber(n) {
      await ensure();
      const { rows } = await pool.query<{ doc: TrackedShipment }>("SELECT doc FROM delivery_shipments WHERE id = $1 OR handoff_number = $1 ORDER BY (id = $1) DESC, seq LIMIT 1", [n]);
      return rows[0]?.doc ?? null;
    },
    listForOrder: (orderId) => list("order_id = $1", [orderId]),
    listRegisteredSince: (since) => list("registered_at >= $1::timestamptz", [since]),
    listOpen: () => list("open", []),
    async updateShipment(id, patch: ShipmentPatch) {
      await ensure();
      const existing = await get(id);
      if (existing) await write({ ...existing, ...patch });
    },
    async addEvents(events) {
      await ensure();
      const added: DeliveryEvent[] = [];
      for (const event of events) {
        const { rows } = await pool.query<{ id: string }>(
          "INSERT INTO delivery_events (id, shipment_id, occurred_at, kind_rank, published_at, doc) VALUES ($1, $2, $3::timestamptz, $4, $5, $6::jsonb) ON CONFLICT (id) DO NOTHING RETURNING id",
          [event.id, event.shipmentId, event.occurredAt, KIND_RANK[event.kind] ?? 0, event.publishedAt, JSON.stringify(event)],
        );
        if (rows.length) added.push(event);
      }
      return added;
    },
    async listEvents(shipmentId) {
      await ensure();
      const { rows } = await pool.query<{ doc: DeliveryEvent; published_at: string | null }>(
        "SELECT doc, published_at FROM delivery_events WHERE shipment_id = $1 ORDER BY occurred_at, kind_rank, seq",
        [shipmentId],
      );
      return rows.map((r) => ({ ...r.doc, publishedAt: r.published_at }));
    },
    async markPublished(eventId, at) {
      await ensure();
      await pool.query("UPDATE delivery_events SET published_at = $2 WHERE id = $1", [eventId, at]);
    },
    async hasNotice(key) {
      await ensure();
      const { rows } = await pool.query("SELECT 1 FROM delivery_notices WHERE key = $1", [key]);
      return rows.length > 0;
    },
    async recordNotice(key, at) {
      await ensure();
      await pool.query("INSERT INTO delivery_notices (key, sent_at) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING", [key, at]);
    },
  };
}
