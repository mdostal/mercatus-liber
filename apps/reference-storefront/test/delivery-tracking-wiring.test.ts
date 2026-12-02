import { shippoTrackingReportFromWebhook } from "@mercatus-liber/adapter-shippo";
import type { FulfillmentOrderStatusChanged } from "@mercatus-liber/fulfillment";
import { SHIPPING_DELIVERY_UPDATED, type DeliveryUpdated, type FulfillmentShipmentChange } from "@mercatus-liber/shipping";
import { describe, expect, it } from "vitest";
import { getServicesForDemo } from "../lib/services";

// Compile-time: fulfillment's real event payload is what shipping's tie-in reads. shipping and fulfillment don't
// depend on each other, so this is checked here where both are installed (`tsc` on the app).
const fits = (change: FulfillmentOrderStatusChanged): FulfillmentShipmentChange => change;
void fits;

describe("delivery tracking wiring", () => {
  it("registers a self-shipped label's number and records a Shippo webhook for it, on that demo's bus", async () => {
    const services = await getServicesForDemo("print-shop");
    const updates: DeliveryUpdated[] = [];
    services.events.subscribe<DeliveryUpdated>(SHIPPING_DELIVERY_UPDATED, async (u) => {
      updates.push(u);
    });
    await services.recordSelfShipment({ orderId: "order-track-1", skuIds: ["sku-a"], trackingNumber: "9400111899223197428490", carrier: "USPS" });
    const [entry] = await services.deliveryTracking.timelineForOrder("order-track-1");
    expect(entry!.shipment).toMatchObject({ carrier: "usps", fulfillmentProvider: "manual", skuIds: ["sku-a"] });

    const report = shippoTrackingReportFromWebhook({
      event: "track_updated",
      test: true,
      data: {
        carrier: "usps",
        tracking_number: "9400111899223197428490",
        tracking_history: [],
        messages: [],
        tracking_status: { object_id: "s1", object_created: "x", object_updated: "x", status: "DELIVERED", status_details: "Delivered, In/At Mailbox", status_date: "2026-12-04T15:00:00Z", location: { city: "Omaha", state: "NE", zip: "68102", country: "US" } },
      },
    })!;
    expect(await services.deliveryTracking.ingest(report)).toMatchObject({ outcome: "recorded", added: 1, published: 1 });
    expect(updates.map((u) => [u.event.kind, u.shipment.orderId, u.isLatest])).toEqual([["delivered", "order-track-1", true]]);
    expect((await services.deliveryTracking.listNeedingAttention({ sinceDays: 10_000 })).map((i) => i.reason)).toContain("delivered_without_proof");
  });
});
