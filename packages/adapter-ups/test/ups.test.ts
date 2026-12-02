import { createInMemoryEventBus } from "@mercatus-liber/core";
import { createDeliveryTrackingService, createInMemoryDeliveryTrackingStore } from "@mercatus-liber/shipping";
import { describe, expect, it } from "vitest";
import { base64ImageToDataUri, createUpsTrackingClient, createUpsTrackingSource, upsActivityTime, upsDeliveryKind, upsTrackingReportFrom, type UpsTrackResponse } from "../src/index.js";

/**
 * Shaped after the `TrackApiResponse` schema in UPS's Tracking.yaml
 * (github.com/UPS-API/api-documentation, read 2026-12-02). Every value is made
 * up; no response was captured from UPS.
 */
const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD";
const miDelivered: UpsTrackResponse = {
  trackResponse: {
    shipment: [
      {
        inquiryNumber: "92748999985435513001234567",
        package: [
          {
            trackingNumber: "92748999985435513001234567",
            service: { code: "M4", description: "UPS Mail Innovations Expedited" },
            alternateTrackingNumber: [{ number: "92419900000033499522966220", type: "USPS_PIC" }],
            deliveryInformation: { location: "Front Door", receivedBy: "", deliveryPhoto: { photo: JPEG, photoCaptureInd: "Y", photoDispositionCode: "V" } },
            activity: [
              { date: "20261204", time: "093000", gmtDate: "20261204", gmtTime: "153000", gmtOffset: "-06:00", status: { type: "D", code: "KB", description: "Delivered" }, location: { address: { city: "Omaha", stateProvince: "NE", postalCode: "68102", countryCode: "US" } } },
              { date: "20261204", time: "071356", gmtOffset: "-06:00", status: { type: "I", code: "OT", description: "Out For Delivery Today" }, location: { address: { city: "Omaha", stateProvince: "NE", countryCode: "US" } } },
              { date: "20261202", time: "101500", gmtDate: "20261202", gmtTime: "161500", status: { type: "I", code: "ZT", description: "Package transferred to post office" }, location: { address: { city: "Kansas City", stateProvince: "MO", countryCode: "US" } } },
              { date: "20261201", time: "80000", gmtDate: "20261201", gmtTime: "80000", status: { type: "M", code: "MP", description: "Shipper created a label, UPS has not received the package yet." } },
            ],
          },
        ],
      },
    ],
  },
};

describe("UPS mapping", () => {
  it("reads the activity time from GMT fields, or local time with its offset", () => {
    expect(upsActivityTime({ gmtDate: "20261204", gmtTime: "74700" })).toBe("2026-12-04T07:47:00.000Z");
    expect(upsActivityTime({ date: "20261204", time: "071356", gmtOffset: "-06:00" })).toBe("2026-12-04T13:13:56.000Z");
    expect(upsActivityTime({ time: "071356" })).toBeNull();
  });

  it("maps statuses to steps", () => {
    expect(upsDeliveryKind({ type: "D", description: "Delivered" })).toBe("delivered");
    expect(upsDeliveryKind({ type: "D", description: "Delivered to UPS Access Point, awaiting customer pickup" })).toBe("available_for_pickup");
    expect(upsDeliveryKind({ type: "X", description: "The receiver was not available for delivery. We'll make a second attempt the next business day." })).toBe("delivery_attempted");
    expect(upsDeliveryKind({ type: "X", description: "The address is incomplete." })).toBe("exception");
    expect(upsDeliveryKind({ type: "RS", description: "Returned to shipper" })).toBe("returned");
    expect(upsDeliveryKind({ type: "I", description: "Out For Delivery Today" })).toBe("out_for_delivery");
    expect(upsDeliveryKind({ type: "M", description: "Shipper created a label" })).toBe("label_created");
    expect(upsDeliveryKind({ type: "I", description: "Departed from Facility" })).toBe("in_transit");
    expect(upsDeliveryKind(undefined)).toBeNull();
  });

  it("turns a delivered Mail Innovations package into a report with photo, drop-off and USPS hand-off", () => {
    const report = upsTrackingReportFrom(miDelivered, "x")!;
    expect(report).toMatchObject({
      source: "ups",
      carrier: "ups_mail_innovations",
      trackingNumber: "92748999985435513001234567",
      handoff: { carrier: "usps", trackingNumber: "92419900000033499522966220" },
      proof: { photoUrls: [`data:image/jpeg;base64,${JPEG}`], signedBy: null, signatureImageUrl: null, leftAt: "Front Door" },
    });
    expect(report.events.map((e) => [e.kind, e.occurredAt])).toEqual([
      ["delivered", "2026-12-04T15:30:00.000Z"],
      ["out_for_delivery", "2026-12-04T13:13:56.000Z"],
      ["in_transit", "2026-12-02T16:15:00.000Z"],
      ["label_created", "2026-12-01T08:00:00.000Z"],
    ]);
    expect(report.events[0]!.proof!.leftAt).toBe("Front Door");
    expect(report.events[2]!.location).toEqual({ city: "Kansas City", state: "MO", postalCode: null, country: "US" });
  });

  it("drops a photo UPS marks as not viewable, and returns null with no package", () => {
    const hidden = structuredClone(miDelivered);
    hidden.trackResponse!.shipment![0]!.package![0]!.deliveryInformation!.deliveryPhoto!.photoDispositionCode = "N";
    expect(upsTrackingReportFrom(hidden, "x")!.proof).toEqual({ photoUrls: [], signedBy: null, signatureImageUrl: null, leftAt: "Front Door" });
    expect(upsTrackingReportFrom({ trackResponse: { shipment: [{ package: [] }] } }, "x")).toBeNull();
    expect(base64ImageToDataUri("iVBORw0KGgo")).toBe("data:image/png;base64,iVBORw0KGgo");
  });
});

describe("UPS client", () => {
  it("gets an OAuth token once, sends the required headers, and treats 404 as no record", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/security/v1/oauth/token")) return new Response(JSON.stringify({ access_token: "tok", expires_in: "14399" }), { status: 200 });
      if (url.includes("NOPE")) return new Response("{}", { status: 404 });
      return new Response(JSON.stringify(miDelivered), { status: 200 });
    }) as typeof fetch;
    const client = createUpsTrackingClient({ clientId: "id", clientSecret: "secret", baseUrl: "https://fake.ups", fetchImpl });
    expect(await client.track("1Z999AA10123456784")).toEqual(miDelivered);
    expect(await client.track("NOPE")).toBeNull();
    expect(calls.map((c) => c.url)).toEqual([
      "https://fake.ups/security/v1/oauth/token",
      "https://fake.ups/api/track/v1/details/1Z999AA10123456784?locale=en_US&returnSignature=false",
      "https://fake.ups/api/track/v1/details/NOPE?locale=en_US&returnSignature=false",
    ]);
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("id:secret").toString("base64")}`);
    expect(calls[0]!.init.body).toBe("grant_type=client_credentials");
    const headers = calls[1]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer tok");
    expect(headers.transactionSrc).toBe("mercatus-liber");
    expect(headers.transId).toMatch(/^[0-9a-f]{32}$/);
  });

  it("polls through the tracking service and records the photo and the hand-off", async () => {
    const store = createInMemoryDeliveryTrackingStore();
    const source = createUpsTrackingSource({ client: { track: async () => miDelivered } });
    const tracking = createDeliveryTrackingService({ store, events: createInMemoryEventBus(), sources: [source], now: () => new Date("2026-12-04T18:00:00Z") });
    const registered = await tracking.register({ trackingNumber: "92748999985435513001234567", carrier: "UPS Mail Innovations", orderId: "o1" });
    expect(registered).toMatchObject({ source: "ups", registrationError: null });
    expect(await tracking.pollOpen()).toMatchObject({ checked: 1, published: 4 });
    const [{ shipment }] = (await tracking.timelineForOrder("o1")) as [{ shipment: { status: string; proof: unknown; handoff: unknown } }];
    expect(shipment.status).toBe("delivered");
    expect(shipment.handoff).toEqual({ carrier: "usps", trackingNumber: "92419900000033499522966220" });
    expect(shipment.proof).toMatchObject({ leftAt: "Front Door" });
  });
});
