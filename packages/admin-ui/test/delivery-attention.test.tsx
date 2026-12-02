import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TrackedShipment } from "@mercatus-liber/shipping";
import { DeliveryAttentionList } from "../src/delivery-attention.js";

const shipment = { id: "9400", trackingNumber: "9400", carrier: "usps", orderId: "abcdef1234", skuIds: [], lineIds: [], fulfillmentProvider: "manual", trackingUrl: null, source: "shippo", sourceTrackerId: null, registrationError: null, registeredAt: "2026-12-01T00:00:00.000Z", status: "delivered", statusAt: "2026-12-04T15:00:00.000Z", estimatedDeliveryAt: null, deliveredAt: "2026-12-04T15:00:00.000Z", proof: null, handoff: null, lastCheckedAt: null, stoppedAt: null } as TrackedShipment;

describe("DeliveryAttentionList", () => {
  it("lists why each parcel needs a look with links", () => {
    const html = renderToStaticMarkup(<DeliveryAttentionList orderHref={(id) => `/admin/orders#${id}`} items={[{ shipment, reason: "delivered_without_proof", detail: "No photo." }]} />);
    expect(html).toContain('data-reason="delivered_without_proof"');
    expect(html).toContain("Delivered, no proof");
    expect(html).toContain('href="/admin/orders#abcdef1234">abcdef12</a>');
    expect(html).toContain("USPS");
    expect(html).toContain("Shipped by manual");
  });
  it("says so when there is nothing to chase", () => {
    expect(renderToStaticMarkup(<DeliveryAttentionList items={[]} />)).toContain("Nothing to chase");
  });
});
