import { createInMemoryEventBus } from "@mercatus-liber/core";
import { describe, expect, it, vi } from "vitest";
import {
  SHIPPING_DELIVERY_UPDATED,
  carrierDisplayName,
  createDeliveryTrackingService,
  createInMemoryDeliveryTrackingStore,
  deliveryAlertFor,
  deliveryEventId,
  deliveryNoticeFor,
  deliveryNoticeText,
  normalizeCarrier,
  registerDeliveryNotifications,
  registerShipmentsFromFulfillment,
  type DeliveryEventInput,
  type DeliveryTrackingSource,
  type DeliveryUpdated,
  type TrackingReport,
} from "../src/index.js";
import { describeDeliveryStoreContract } from "./delivery-store-contract.js";

describeDeliveryStoreContract("in memory", async () => createInMemoryDeliveryTrackingStore());

const USPS = "9400111899223197428490";
const step = (kind: DeliveryEventInput["kind"], occurredAt: string, extra: Partial<DeliveryEventInput> = {}): DeliveryEventInput => ({
  kind,
  occurredAt,
  description: `${kind} step`,
  location: { city: "Omaha", state: "NE", postalCode: "68102", country: "US" },
  sourceStatus: null,
  ...extra,
});
const report = (events: DeliveryEventInput[], extra: Partial<TrackingReport> = {}): TrackingReport => ({ source: "fake", carrier: "usps", trackingNumber: USPS, events, ...extra });

function setup(options: { sources?: DeliveryTrackingSource[]; now?: string } = {}) {
  const events = createInMemoryEventBus();
  const store = createInMemoryDeliveryTrackingStore();
  let now = new Date(options.now ?? "2026-12-04T18:00:00.000Z");
  const published: DeliveryUpdated[] = [];
  events.subscribe<DeliveryUpdated>(SHIPPING_DELIVERY_UPDATED, async (u) => {
    published.push(u);
  });
  const errors: unknown[] = [];
  const tracking = createDeliveryTrackingService({ store, events, sources: options.sources ?? [], now: () => now, onSourceError: (e) => errors.push(e) });
  return { events, store, tracking, published, errors, setNow: (iso: string) => (now = new Date(iso)) };
}

describe("carriers", () => {
  it("normalizes the names providers use, and detects from the number when no name is given", () => {
    expect(normalizeCarrier("USPS")).toBe("usps");
    expect(normalizeCarrier("UPS Mail Innovations")).toBe("ups_mail_innovations");
    expect(normalizeCarrier("ups_mail_innovations")).toBe("ups_mail_innovations");
    expect(normalizeCarrier("UPS SurePost")).toBe("ups_ground_saver");
    expect(normalizeCarrier("UPS")).toBe("ups");
    expect(normalizeCarrier("FEDEX")).toBe("fedex");
    expect(normalizeCarrier("DHL eCommerce")).toBe("dhl_ecommerce");
    expect(normalizeCarrier("DHL")).toBe("dhl_express");
    expect(normalizeCarrier(null, "1Z999AA10123456784")).toBe("ups");
    expect(normalizeCarrier(null, USPS)).toBe("usps");
    expect(normalizeCarrier(null, "ABC")).toBe("unknown");
    expect(normalizeCarrier("Some Local Courier")).toBe("some_local_courier");
    expect(carrierDisplayName("ups_mail_innovations")).toBe("UPS Mail Innovations");
    expect(carrierDisplayName("some_local_courier")).toBe("Some Local Courier");
  });

  it("gives the same step the same id however its time is written", () => {
    const a = deliveryEventId("S", { kind: "delivered", occurredAt: "2026-12-04T15:00:00Z", description: "Delivered ", location: { city: "Omaha", state: null, postalCode: null, country: null } });
    const b = deliveryEventId("S", { kind: "delivered", occurredAt: "2026-12-04T09:00:00-06:00", description: "delivered", location: { city: "OMAHA", state: "NE", postalCode: null, country: null } });
    expect(a).toBe(b);
    expect(deliveryEventId("S", { kind: "delivered", occurredAt: "2026-12-04T15:00:01Z", description: "Delivered", location: null })).not.toBe(a);
  });
});

describe("registering and ingesting", () => {
  it("registers with the first source that takes the carrier, and ingests what it already knows", async () => {
    const register = vi.fn(async () => report([step("label_created", "2026-12-01T10:00:00Z")], { sourceTrackerId: "trk_1" }));
    const ups: DeliveryTrackingSource = { key: "ups", supports: (c) => c.startsWith("ups") };
    const shippo: DeliveryTrackingSource = { key: "shippo", supports: (c) => c === "usps", register };
    const { tracking, published } = setup({ sources: [ups, shippo] });
    const shipment = await tracking.register({ trackingNumber: `${USPS.slice(0, 4)} ${USPS.slice(4)}`, carrier: "USPS", orderId: "o1", skuIds: ["s1"], fulfillmentProvider: "manual" });
    expect(register).toHaveBeenCalledWith({ carrier: "usps", trackingNumber: `${USPS.slice(0, 4)} ${USPS.slice(4)}`, orderId: "o1" });
    expect(shipment).toMatchObject({ id: USPS, carrier: "usps", source: "shippo", sourceTrackerId: "trk_1", status: "label_created", registrationError: null });
    expect(published.map((u) => [u.event.kind, u.isLatest])).toEqual([["label_created", true]]);

    // Registering again (Printful re-sending the shipment) fills gaps and does not call the source again.
    await tracking.register({ trackingNumber: USPS, orderId: "o2", trackingUrl: "https://t/1" });
    expect(register).toHaveBeenCalledTimes(1);
    expect((await tracking.timelineForOrder("o1"))[0]!.shipment).toMatchObject({ orderId: "o1", trackingUrl: "https://t/1" });
  });

  it("keeps a source failure on the shipment instead of throwing, and polling retries it", async () => {
    let fail = true;
    const shippo: DeliveryTrackingSource = {
      key: "shippo",
      supports: () => true,
      register: async () => {
        if (fail) throw new Error("HTTP 503");
        return null;
      },
    };
    const { tracking, errors, setNow } = setup({ sources: [shippo] });
    const shipment = await tracking.register({ trackingNumber: USPS });
    expect(shipment.registrationError).toBe("shippo: HTTP 503");
    expect(errors).toHaveLength(1);
    fail = false;
    setNow("2026-12-04T20:00:00.000Z");
    expect(await tracking.pollOpen()).toEqual({ checked: 1, published: 0, failed: 0 });
    // Registered now, and only two hours old: nothing to flag.
    expect(await tracking.listNeedingAttention()).toEqual([]);
  });

  it("stores no source for a carrier nobody takes, and lists it for the owner", async () => {
    const { tracking } = setup({ sources: [{ key: "shippo", supports: (c) => c === "usps" }] });
    const shipment = await tracking.register({ trackingNumber: "ZZ1", orderId: "o1" });
    expect(shipment).toMatchObject({ carrier: "unknown", source: null });
    expect(shipment.registrationError).toMatch(/could not be told/);
    expect((await tracking.listNeedingAttention()).map((i) => i.reason)).toEqual(["not_tracked"]);
  });

  it("dedupes, orders, publishes each new step once, and marks only the newest as latest", async () => {
    const { tracking, published } = setup();
    await tracking.register({ trackingNumber: USPS, orderId: "o1" });
    const first = await tracking.ingest(report([step("in_transit", "2026-12-02T10:00:00Z"), step("label_created", "2026-12-01T10:00:00Z"), step("out_for_delivery", "2026-12-04T13:00:00Z")]));
    expect(first).toMatchObject({ outcome: "recorded", added: 3, published: 3 });
    expect(published.map((u) => [u.event.kind, u.isLatest])).toEqual([
      ["label_created", false],
      ["in_transit", false],
      ["out_for_delivery", true],
    ]);
    // The same body again (a webhook retry, or a poll after a webhook) publishes nothing.
    expect(await tracking.ingest(report([step("out_for_delivery", "2026-12-04T13:00:00Z"), step("in_transit", "2026-12-02T10:00:00Z")]))).toMatchObject({ added: 0, published: 0 });
    expect(published).toHaveLength(3);
    const [{ shipment, events }] = (await tracking.timelineForOrder("o1")) as [{ shipment: { status: string }; events: { kind: string }[] }];
    expect(shipment.status).toBe("out_for_delivery");
    expect(events.map((e) => e.kind)).toEqual(["label_created", "in_transit", "out_for_delivery"]);
  });

  it("collects proof of delivery and the last-mile hand-off, and finds the shipment by the hand-off number later", async () => {
    const { tracking, published } = setup();
    await tracking.register({ trackingNumber: "MI123456789", carrier: "UPS Mail Innovations", orderId: "o1" });
    await tracking.ingest({
      source: "ups",
      carrier: "ups_mail_innovations",
      trackingNumber: "MI123456789",
      events: [step("in_transit", "2026-12-02T10:00:00Z", { handoff: { carrier: "usps", trackingNumber: "92419900000033499522966220" } })],
    });
    await tracking.ingest({
      source: "ups",
      carrier: "usps",
      trackingNumber: "9241 9900 0000 3349 9522 966220",
      events: [step("delivered", "2026-12-04T15:00:00Z", { proof: { photoUrls: ["data:image/jpeg;base64,AAAA"], signedBy: null, signatureImageUrl: null, leftAt: "Front Door" } })],
      proof: { photoUrls: [], signedBy: "J SMITH", signatureImageUrl: null, leftAt: null },
    });
    const last = published[published.length - 1]!;
    expect(last.shipment).toMatchObject({
      id: "MI123456789",
      carrier: "ups_mail_innovations",
      status: "delivered",
      deliveredAt: "2026-12-04T15:00:00.000Z",
      handoff: { carrier: "usps", trackingNumber: "92419900000033499522966220" },
      proof: { photoUrls: ["data:image/jpeg;base64,AAAA"], signedBy: "J SMITH", leftAt: "Front Door" },
    });
    expect(await tracking.listNeedingAttention()).toEqual([]);
  });

  it("ignores a report for a number nobody registered, and a stopped shipment is never polled or flagged", async () => {
    const fetch = vi.fn(async () => null);
    const { tracking } = setup({ sources: [{ key: "s", supports: () => true, fetch }] });
    expect(await tracking.ingest(report([step("delivered", "2026-12-04T15:00:00Z")]))).toEqual({ outcome: "unknown_shipment" });
    await tracking.register({ trackingNumber: USPS });
    await tracking.stop(USPS);
    expect(await tracking.pollOpen()).toEqual({ checked: 0, published: 0, failed: 0 });
    expect(fetch).not.toHaveBeenCalled();
    expect(await tracking.listNeedingAttention()).toEqual([]);
  });

  it("polls open shipments at most once per interval and stops at delivered", async () => {
    let events: DeliveryEventInput[] = [step("in_transit", "2026-12-02T10:00:00Z")];
    const fetch = vi.fn(async () => report(events));
    const { tracking, setNow } = setup({ sources: [{ key: "s", supports: () => true, fetch }] });
    await tracking.register({ trackingNumber: USPS });
    expect(await tracking.pollOpen()).toMatchObject({ checked: 1, published: 1 });
    expect(await tracking.pollOpen()).toMatchObject({ checked: 0 });
    setNow("2026-12-04T19:30:00.000Z");
    events = [...events, step("delivered", "2026-12-04T19:00:00Z")];
    expect(await tracking.pollOpen()).toMatchObject({ checked: 1, published: 1 });
    setNow("2026-12-05T19:30:00.000Z");
    expect(await tracking.pollOpen()).toMatchObject({ checked: 0 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("republishes a step whose subscriber failed, on the next ingest", async () => {
    const { tracking, events, published } = setup();
    let fail = true;
    events.subscribe(SHIPPING_DELIVERY_UPDATED, async () => {
      if (fail) throw new Error("mail down");
    });
    await tracking.register({ trackingNumber: USPS });
    await expect(tracking.ingest(report([step("delivered", "2026-12-04T15:00:00Z")]))).rejects.toThrow();
    fail = false;
    expect(await tracking.ingest(report([step("delivered", "2026-12-04T15:00:00Z")]))).toMatchObject({ added: 0, published: 1 });
    expect(published.map((u) => u.event.kind)).toEqual(["delivered", "delivered"]);
    expect(published[0]!.changeId).toBe(published[1]!.changeId);
  });

  it("flags problems, deliveries with no proof, and parcels that stopped moving", async () => {
    const { tracking, setNow } = setup();
    for (const n of ["A1", "B1", "C1", "D1"]) await tracking.register({ trackingNumber: n, carrier: "usps", orderId: `o-${n}` });
    await tracking.ingest({ ...report([step("exception", "2026-12-04T10:00:00Z", { description: "Address issue" })]), trackingNumber: "A1" });
    await tracking.ingest({ ...report([step("delivered", "2026-12-04T10:00:00Z")]), trackingNumber: "B1" });
    await tracking.ingest({ ...report([step("delivered", "2026-12-04T10:00:00Z", { proof: { photoUrls: [], signedBy: null, signatureImageUrl: null, leftAt: "Mailroom" } })]), trackingNumber: "C1" });
    await tracking.ingest({ ...report([step("in_transit", "2026-12-04T10:00:00Z")]), trackingNumber: "D1" });
    setNow("2026-12-12T10:00:00.000Z");
    expect((await tracking.listNeedingAttention()).map((i) => [i.shipment.id, i.reason])).toEqual([
      ["D1", "no_movement"],
      ["B1", "delivered_without_proof"],
      ["A1", "exception"],
    ]);
  });
});

describe("notices", () => {
  const updateFor = async (events: DeliveryEventInput[], extra: Partial<TrackingReport> = {}) => {
    const s = setup();
    await s.tracking.register({ trackingNumber: USPS, orderId: "o1", trackingUrl: "https://track/1" });
    await s.tracking.ingest(report(events, extra));
    return s.published[s.published.length - 1]!;
  };
  const now = new Date("2026-12-04T18:00:00.000Z");

  it("announces out for delivery and delivered, with where it was left and the photo", async () => {
    const ofd = deliveryNoticeFor(await updateFor([step("out_for_delivery", "2026-12-04T13:00:00Z")]), { now })!;
    expect(ofd).toMatchObject({ kind: "out_for_delivery", subject: "Out for delivery today", orderId: "o1", carrierName: "USPS" });
    expect(ofd.lines[0]).toBe("Your package is out for delivery with USPS in Omaha, NE 68102. It should arrive today.");
    expect(ofd.key).toMatch(/^delivery-ofd-[0-9a-f]{40}$/);

    const delivered = deliveryNoticeFor(await updateFor([step("delivered", "2026-12-04T15:00:00Z", { proof: { photoUrls: ["https://p/1.jpg"], signedBy: null, signatureImageUrl: null, leftAt: "Front Door" } })]), { now })!;
    expect(delivered).toMatchObject({ kind: "delivered", photoUrls: ["https://p/1.jpg"] });
    expect(delivered.lines).toContain("Left at: Front Door");
    expect(deliveryNoticeText(delivered, { orderUrl: "https://shop/order/o1" })).toContain("Track it: https://track/1\nYour order: https://shop/order/o1");
  });

  it("tells the shopper where to look when the carrier gave no proof", async () => {
    const delivered = deliveryNoticeFor(await updateFor([step("delivered", "2026-12-04T15:00:00Z")]), { now })!;
    expect(delivered.photoUrls).toEqual([]);
    expect(delivered.lines.join(" ")).toMatch(/check around your door, mailbox and mailroom/);
  });

  it("announces problems once per kind, and nothing for old or superseded steps", async () => {
    const attempted = deliveryNoticeFor(await updateFor([step("delivery_attempted", "2026-12-04T15:00:00Z", { description: "Notice Left (No Authorized Recipient Available)" })]), { now })!;
    expect(attempted).toMatchObject({ kind: "problem", problem: "delivery_attempted", subject: "We missed you: delivery attempted" });
    expect(attempted.lines[1]).toBe('USPS says: "Notice Left (No Authorized Recipient Available)" (Omaha, NE 68102).');
    expect(deliveryNoticeFor(await updateFor([step("in_transit", "2026-12-04T15:00:00Z")]), { now })).toBeNull();
    expect(deliveryNoticeFor(await updateFor([step("delivered", "2026-11-20T15:00:00Z")]), { now })).toBeNull();
    const latest = await updateFor([step("out_for_delivery", "2026-12-04T13:00:00Z"), step("delivered", "2026-12-04T15:00:00Z")]);
    expect(deliveryNoticeFor({ ...latest, isLatest: false }, { now })).toBeNull();
  });

  it("alerts the owner on problems, and on deliveries without proof only when asked", async () => {
    const exception = await updateFor([step("exception", "2026-12-04T15:00:00Z", { description: "Damaged" })]);
    expect(deliveryAlertFor(exception, { adminUrl: "https://shop/admin/deliveries" })).toMatchObject({ subject: "Delivery exception: order o1" });
    expect(deliveryAlertFor(exception)!.text).toContain('Carrier: "Damaged"');
    const bare = await updateFor([step("delivered", "2026-12-04T15:00:00Z")]);
    expect(deliveryAlertFor(bare)).toBeNull();
    expect(deliveryAlertFor(bare, { alertOnDeliveredWithoutProof: true })!.subject).toBe("Delivered with no proof: order o1");
  });

  it("sends each notice once, and throws when a send fails so the step is published again", async () => {
    const s = setup();
    const sent: string[] = [];
    let ok = false;
    registerDeliveryNotifications({
      events: s.events,
      store: s.store,
      now: () => now,
      notifyCustomer: async (notice) => {
        sent.push(notice.kind);
        return ok;
      },
      alertOwner: async (alert) => {
        sent.push(alert.subject);
        return true;
      },
    });
    await s.tracking.register({ trackingNumber: USPS, orderId: "o1" });
    await expect(s.tracking.ingest(report([step("delivery_attempted", "2026-12-04T15:00:00Z")]))).rejects.toThrow(/handlers for "shipping.delivery.updated" failed/);
    ok = true;
    await s.tracking.ingest(report([step("delivery_attempted", "2026-12-04T15:00:00Z")]));
    await s.tracking.ingest(report([step("delivery_attempted", "2026-12-04T15:00:00Z"), step("delivery_attempted", "2026-12-04T16:00:00Z", { description: "second" })]));
    expect(sent).toEqual(["problem", "Delivery delivery attempted: order o1", "problem"]);
  });
});

describe("fulfillment tie-in", () => {
  it("registers shipped tracking numbers and stops voided ones", async () => {
    const s = setup();
    registerShipmentsFromFulfillment({ events: s.events, tracking: s.tracking });
    const change = { orderId: "o1", provider: "printful", status: "shipped", trackingNumber: USPS, carrier: null, trackingUrl: "https://pf/t", skuIds: ["s1"], lineIds: [] };
    await s.events.publish("fulfillment.order.status_changed", change);
    await s.events.publish("fulfillment.order.status_changed", { ...change, trackingNumber: null });
    const [entry] = await s.tracking.timelineForOrder("o1");
    expect(entry!.shipment).toMatchObject({ carrier: "usps", fulfillmentProvider: "printful", trackingUrl: "https://pf/t", skuIds: ["s1"] });
    await s.events.publish("fulfillment.order.status_changed", { ...change, status: "submitted" });
    expect((await s.tracking.timelineForOrder("o1"))[0]!.shipment.stoppedAt).not.toBeNull();
  });
});
