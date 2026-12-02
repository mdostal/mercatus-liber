import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DeliveryEvent, TrackedShipment } from "@mercatus-liber/shipping";
import { DeliveryTimeline } from "../src/delivery-timeline.js";

const shipment = (extra: Partial<TrackedShipment> = {}): TrackedShipment => ({
  id: "MI1",
  trackingNumber: "MI1",
  carrier: "ups_mail_innovations",
  orderId: "o1",
  skuIds: [],
  lineIds: [],
  fulfillmentProvider: "printful",
  trackingUrl: "https://www.ups.com/track?tracknum=MI1",
  source: "ups",
  sourceTrackerId: null,
  registrationError: null,
  registeredAt: "2026-12-01T00:00:00.000Z",
  status: "delivered",
  statusAt: "2026-12-04T15:30:00.000Z",
  estimatedDeliveryAt: null,
  deliveredAt: "2026-12-04T15:30:00.000Z",
  proof: { photoUrls: ["data:image/jpeg;base64,AAAA"], signedBy: null, signatureImageUrl: null, leftAt: "Front Door" },
  handoff: { carrier: "usps", trackingNumber: "9241990000" },
  lastCheckedAt: null,
  stoppedAt: null,
  ...extra,
});
const event = (id: string, kind: DeliveryEvent["kind"], occurredAt: string, description: string): DeliveryEvent => ({
  id, kind, occurredAt, description, shipmentId: "MI1", trackingNumber: "MI1", carrier: "ups", source: "ups", sourceStatus: null, recordedAt: occurredAt, publishedAt: occurredAt,
  location: { city: "Omaha", state: "NE", postalCode: null, country: "US" },
});

describe("DeliveryTimeline", () => {
  it("shows status, hand-off, proof with a hosted photo, and steps newest first", () => {
    const html = renderToStaticMarkup(
      <DeliveryTimeline
        timeZone="America/Chicago"
        photoSrc={(s, i) => `/order/${s.orderId}/delivery-photo/${s.id}/${i}`}
        shipments={[{ shipment: shipment(), events: [event("a", "in_transit", "2026-12-02T16:15:00.000Z", "Package transferred to post office"), event("b", "delivered", "2026-12-04T15:30:00.000Z", "Delivered")] }]}
      />,
    );
    expect(html).toContain("<strong");
    expect(html).toContain(">Delivered</strong>");
    expect(html).toContain("Handed to USPS for final delivery (9241990000).");
    expect(html).toContain("Left at: Front Door");
    expect(html).toContain('src="/order/o1/delivery-photo/MI1/0"');
    expect(html.indexOf('data-kind="delivered"')).toBeLessThan(html.indexOf('data-kind="in_transit"'));
    expect(html).toContain("Dec 4, 9:30 AM CST</time> · Omaha, NE");
  });

  it("labels parcels when there are several, flags problems, and renders nothing for none", () => {
    const html = renderToStaticMarkup(
      <DeliveryTimeline shipments={[{ shipment: shipment({ id: "A", status: "exception", proof: null, handoff: null }), events: [] }, { shipment: shipment({ id: "B", status: null, proof: null, handoff: null, trackingUrl: null, estimatedDeliveryAt: "2026-12-08" }), events: [] }]} />,
    );
    expect(html).toContain("Package 1 of 2");
    expect(html).toContain("Problem reported");
    expect(html).toContain("Waiting for the carrier&#x27;s first scan");
    expect(html).toContain("Expected Tue, Dec 8");
    expect(html).not.toContain("delivery-proof");
    expect(renderToStaticMarkup(<DeliveryTimeline shipments={[]} />)).toBe("");
  });
});
