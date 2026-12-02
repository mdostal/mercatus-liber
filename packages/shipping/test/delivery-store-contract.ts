import { describe, expect, it } from "vitest";
import type { DeliveryEvent, DeliveryTrackingStore } from "../src/index.js";

const event = (id: string, shipmentId: string, occurredAt: string, kind: DeliveryEvent["kind"], extra: Partial<DeliveryEvent> = {}): DeliveryEvent => ({
  id,
  shipmentId,
  trackingNumber: shipmentId,
  carrier: "usps",
  source: "shippo",
  kind,
  occurredAt,
  description: kind,
  location: { city: "Omaha", state: "NE", postalCode: null, country: "US" },
  sourceStatus: null,
  recordedAt: "2026-12-01T00:00:00.000Z",
  publishedAt: null,
  ...extra,
});

/** What every backend's DeliveryTrackingStore must do. `open` gives a store on a fresh database. */
export function describeDeliveryStoreContract(name: string, open: () => Promise<DeliveryTrackingStore>, options: { timeout?: number } = {}): void {
  describe(`${name}: delivery tracking store contract`, { timeout: options.timeout ?? 5_000 }, () => {
    it("adds a shipment once and only fills in its empty fields later", async () => {
      const store = await open();
      const first = await store.upsertShipment({ id: "9400", trackingNumber: "9400", carrier: "unknown", registeredAt: "2026-12-01T00:00:00.000Z" });
      expect(first.created).toBe(true);
      expect(first.shipment).toMatchObject({ orderId: null, skuIds: [], status: null, source: null, proof: null, stoppedAt: null });
      const second = await store.upsertShipment({ id: "9400", trackingNumber: "9400", carrier: "usps", registeredAt: "2026-12-02T00:00:00.000Z", orderId: "o1", skuIds: ["s1"], lineIds: ["l1"], fulfillmentProvider: "manual", trackingUrl: "https://t/1" });
      expect(second.created).toBe(false);
      expect(second.shipment).toMatchObject({ carrier: "usps", orderId: "o1", skuIds: ["s1"], lineIds: ["l1"], fulfillmentProvider: "manual", trackingUrl: "https://t/1", registeredAt: "2026-12-01T00:00:00.000Z" });
      const third = await store.upsertShipment({ id: "9400", trackingNumber: "9400", carrier: "ups", registeredAt: "2026-12-03T00:00:00.000Z", orderId: "o2", trackingUrl: "https://t/2" });
      expect(third.shipment).toMatchObject({ carrier: "usps", orderId: "o1", trackingUrl: "https://t/1" });
    });

    it("updates a shipment and finds it by its number or its hand-off number", async () => {
      const store = await open();
      await store.upsertShipment({ id: "MI1", trackingNumber: "MI1", carrier: "ups_mail_innovations", registeredAt: "2026-12-01T00:00:00.000Z", orderId: "o1" });
      await store.updateShipment("MI1", {
        status: "delivered",
        statusAt: "2026-12-04T15:00:00.000Z",
        deliveredAt: "2026-12-04T15:00:00.000Z",
        proof: { photoUrls: ["https://p/1.jpg"], signedBy: null, signatureImageUrl: null, leftAt: "Front Door" },
        handoff: { carrier: "usps", trackingNumber: "9274899" },
        source: "shippo",
        sourceTrackerId: "trk_1",
      });
      const found = await store.findByTrackingNumber("9274899");
      expect(found).toMatchObject({ id: "MI1", status: "delivered", source: "shippo", sourceTrackerId: "trk_1", handoff: { carrier: "usps", trackingNumber: "9274899" } });
      expect(found!.proof).toEqual({ photoUrls: ["https://p/1.jpg"], signedBy: null, signatureImageUrl: null, leftAt: "Front Door" });
      expect(await store.findByTrackingNumber("MI1")).toMatchObject({ id: "MI1" });
      expect(await store.findByTrackingNumber("NOPE")).toBeNull();
      expect(await store.getShipment("NOPE")).toBeNull();
    });

    it("lists by order, by registration date, and open ones", async () => {
      const store = await open();
      await store.upsertShipment({ id: "A", trackingNumber: "A", carrier: "usps", registeredAt: "2026-11-01T00:00:00.000Z", orderId: "o1" });
      await store.upsertShipment({ id: "B", trackingNumber: "B", carrier: "usps", registeredAt: "2026-12-01T00:00:00.000Z", orderId: "o1" });
      await store.upsertShipment({ id: "C", trackingNumber: "C", carrier: "usps", registeredAt: "2026-12-02T00:00:00.000Z", orderId: "o2" });
      await store.updateShipment("B", { status: "delivered" });
      await store.updateShipment("C", { stoppedAt: "2026-12-02T01:00:00.000Z" });
      expect((await store.listForOrder("o1")).map((s) => s.id)).toEqual(["A", "B"]);
      expect((await store.listRegisteredSince("2026-11-15T00:00:00.000Z")).map((s) => s.id)).toEqual(["B", "C"]);
      expect((await store.listOpen()).map((s) => s.id)).toEqual(["A"]);
    });

    it("stores each step once, lists them oldest first, and marks them published", async () => {
      const store = await open();
      await store.upsertShipment({ id: "S", trackingNumber: "S", carrier: "usps", registeredAt: "2026-12-01T00:00:00.000Z" });
      const added = await store.addEvents([
        event("e2", "S", "2026-12-02T10:00:00.000Z", "out_for_delivery"),
        event("e1", "S", "2026-12-01T10:00:00.000Z", "in_transit"),
        event("e3", "S", "2026-12-02T10:00:00.000Z", "delivered", { proof: { photoUrls: ["https://p/2.jpg"], signedBy: "J SMITH", signatureImageUrl: null, leftAt: null }, handoff: { carrier: "usps", trackingNumber: null } }),
      ]);
      expect(added.map((e) => e.id)).toEqual(["e2", "e1", "e3"]);
      expect((await store.addEvents([event("e1", "S", "2026-12-01T10:00:00.000Z", "in_transit", { description: "changed" })])).length).toBe(0);
      const listed = await store.listEvents("S");
      expect(listed.map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
      expect(listed[0]!.description).toBe("in_transit");
      expect(listed[2]).toMatchObject({ proof: { photoUrls: ["https://p/2.jpg"], signedBy: "J SMITH" }, handoff: { carrier: "usps", trackingNumber: null }, location: { city: "Omaha", state: "NE", postalCode: null, country: "US" } });
      await store.markPublished("e1", "2026-12-02T11:00:00.000Z");
      expect((await store.listEvents("S")).map((e) => e.publishedAt)).toEqual(["2026-12-02T11:00:00.000Z", null, null]);
      expect(await store.listEvents("other")).toEqual([]);
    });

    it("remembers sent notices", async () => {
      const store = await open();
      expect(await store.hasNotice("k1")).toBe(false);
      await store.recordNotice("k1", "2026-12-01T00:00:00.000Z");
      await store.recordNotice("k1", "2026-12-01T00:00:01.000Z");
      expect(await store.hasNotice("k1")).toBe(true);
      expect(await store.hasNotice("k2")).toBe(false);
    });
  });
}
