import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  createShippoTrackingSource,
  shippoDeliveryKind,
  shippoTrackingReportFromWebhook,
  verifyShippoWebhookSignature,
  verifyShippoWebhookToken,
  type ShippoHttpClient,
  type ShippoTrackingStatus,
} from "../src/index.js";
import { shippoTrackUpdated } from "./webhook-fixtures.js";

const status = (s: string, code?: string, actionRequired = false): ShippoTrackingStatus =>
  ({ status: s, status_details: `${s} ${code ?? ""}`.trim(), status_date: "2026-12-04T15:00:00Z", substatus: code ? { code, text: code, action_required: actionRequired } : null }) as ShippoTrackingStatus;

describe("Shippo statuses", () => {
  it("maps status and substatus onto the normalized steps", () => {
    expect(shippoDeliveryKind(status("PRE_TRANSIT"))).toBe("label_created");
    expect(shippoDeliveryKind(status("TRANSIT"))).toBe("in_transit");
    expect(shippoDeliveryKind(status("TRANSIT", "package_departed"))).toBe("in_transit");
    expect(shippoDeliveryKind(status("TRANSIT", "out_for_delivery"))).toBe("out_for_delivery");
    expect(shippoDeliveryKind(status("TRANSIT", "delivery_attempted", true))).toBe("delivery_attempted");
    expect(shippoDeliveryKind(status("TRANSIT", "notice_left"))).toBe("delivery_attempted");
    expect(shippoDeliveryKind(status("TRANSIT", "pickup_available"))).toBe("available_for_pickup");
    expect(shippoDeliveryKind(status("TRANSIT", "address_issue", true))).toBe("exception");
    expect(shippoDeliveryKind(status("TRANSIT", "something_new", true))).toBe("exception");
    expect(shippoDeliveryKind(status("DELIVERED"))).toBe("delivered");
    expect(shippoDeliveryKind(status("RETURNED"))).toBe("returned");
    expect(shippoDeliveryKind(status("FAILURE"))).toBe("exception");
    expect(shippoDeliveryKind(status("UNKNOWN"))).toBeNull();
  });
});

describe("track_updated webhook", () => {
  it("turns the body into a report with history, location and no proof", () => {
    const body = shippoTrackUpdated("DELIVERED", { trackingNumber: "9400111899223197428490" });
    body.data.tracking_history = [
      { ...body.data.tracking_status, status: "PRE_TRANSIT", status_date: "2026-11-13T10:00:00Z", status_details: "Label created" },
      { ...body.data.tracking_status, status: "TRANSIT", substatus: { code: "out_for_delivery", text: "Out for delivery", action_required: false } as never, status_date: "2026-11-14T08:00:00Z", status_details: "Out for delivery" },
    ] as never;
    const report = shippoTrackingReportFromWebhook(JSON.stringify(body))!;
    expect(report).toMatchObject({ source: "shippo", carrier: "usps", trackingNumber: "9400111899223197428490", proof: null, estimatedDeliveryAt: "2026-11-15T00:00:00Z", sourceTrackerId: "tx-0001" });
    expect(report.events.map((e) => [e.kind, e.occurredAt, e.sourceStatus])).toEqual([
      ["label_created", "2026-11-13T10:00:00Z", "PRE_TRANSIT"],
      ["out_for_delivery", "2026-11-14T08:00:00Z", "TRANSIT/out_for_delivery"],
      ["delivered", "2026-11-14T15:45:00Z", "DELIVERED"],
    ]);
    expect(report.events[2]!.location).toEqual({ city: "Denver", state: "CO", postalCode: "80202", country: "US" });
  });

  it("ignores other events and refuses a body that is not JSON", () => {
    expect(shippoTrackingReportFromWebhook({ event: "transaction_created", data: {} })).toBeNull();
    expect(() => shippoTrackingReportFromWebhook("not json")).toThrow(/could not be read/);
  });

  it("checks the URL token and the HMAC header", () => {
    expect(verifyShippoWebhookToken("abc", "abc")).toBe(true);
    expect(verifyShippoWebhookToken("abd", "abc")).toBe(false);
    expect(verifyShippoWebhookToken(null, "abc")).toBe(false);
    const rawBody = '{"event":"track_updated"}';
    const t = 1_796_000_000;
    const sig = createHmac("sha256", "s3cret").update(`${t}.${rawBody}`).digest("hex");
    expect(verifyShippoWebhookSignature({ rawBody, header: `t=${t},v1=${sig}`, secret: "s3cret", nowSeconds: t + 10 })).toBe(true);
    expect(verifyShippoWebhookSignature({ rawBody: rawBody + " ", header: `t=${t},v1=${sig}`, secret: "s3cret", nowSeconds: t + 10 })).toBe(false);
    expect(verifyShippoWebhookSignature({ rawBody, header: `t=${t},v1=${sig}`, secret: "s3cret", nowSeconds: t + 3600 })).toBe(false);
    expect(verifyShippoWebhookSignature({ rawBody, header: null, secret: "s3cret" })).toBe(false);
  });
});

describe("Shippo tracking source", () => {
  const track = { carrier: "usps", tracking_number: "9400111899223197428490", tracking_status: status("TRANSIT"), tracking_history: [status("PRE_TRANSIT")] };
  const client = () =>
    ({
      createTrack: vi.fn(async () => track),
      getTrackingStatus: vi.fn(async () => null),
    }) as unknown as ShippoHttpClient & { createTrack: ReturnType<typeof vi.fn>; getTrackingStatus: ReturnType<typeof vi.fn> };

  it("takes the carriers Shippo tracks, not UPS Mail Innovations", () => {
    const source = createShippoTrackingSource({ apiToken: "x", httpClient: client() });
    expect(["usps", "ups", "ups_ground_saver", "fedex", "dhl_ecommerce"].every(source.supports)).toBe(true);
    expect(source.supports("ups_mail_innovations")).toBe(false);
    expect(source.supports("unknown")).toBe(false);
  });

  it("registers with POST /tracks/ and polls with GET /tracks/{carrier}/{number}", async () => {
    const c = client();
    const source = createShippoTrackingSource({ apiToken: "x", httpClient: c });
    const report = await source.register!({ carrier: "ups_ground_saver", trackingNumber: "1Z999", orderId: "o1" });
    expect(c.createTrack).toHaveBeenCalledWith({ carrier: "ups", tracking_number: "1Z999", metadata: "Order o1" });
    expect(report!.events.map((e) => e.kind)).toEqual(["label_created", "in_transit"]);
    expect(await source.fetch!({ carrier: "usps", trackingNumber: "9400", sourceTrackerId: null })).toBeNull();
    expect(c.getTrackingStatus).toHaveBeenCalledWith("usps", "9400");
  });

  it("sends the real request shape over HTTP", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(track), { status: 201 });
    }) as typeof fetch;
    const source = createShippoTrackingSource({ apiToken: "shippo_test_x", fetchImpl, baseUrl: "https://fake.shippo" });
    await source.register!({ carrier: "usps", trackingNumber: "9400", orderId: null });
    expect(calls[0]!.url).toBe("https://fake.shippo/tracks/");
    expect(calls[0]!.init.method).toBe("POST");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("ShippoToken shippo_test_x");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ carrier: "usps", tracking_number: "9400" });
  });
});
