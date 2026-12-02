import type { EventBus } from "@mercatus-liber/core";
import type { DeliveryTrackingService } from "./service.js";

/**
 * The fields of @mercatus-liber/fulfillment's
 * `fulfillment.order.status_changed` payload this package reads. Written out
 * here so shipping and fulfillment still do not depend on each other; a
 * compile-time check in the reference storefront's tests keeps the two in step.
 */
export interface FulfillmentShipmentChange {
  orderId: string;
  provider: string;
  status: string;
  trackingNumber: string | null;
  carrier: string | null;
  trackingUrl?: string | null;
  skuIds?: string[];
  lineIds?: string[];
}

/** The event @mercatus-liber/fulfillment publishes for every provider status change. */
export const FULFILLMENT_STATUS_CHANGED_EVENT = "fulfillment.order.status_changed";

/**
 * Registers every tracking number fulfillment announces (Printful's
 * shipments, a dropshipper's poll, a label the store bought) with delivery
 * tracking. A change back to "submitted" with a tracking number (a voided
 * label) stops tracking that number.
 *
 * Source failures never throw here (see `register`), so a fulfillment
 * webhook is not failed by a tracking service being down.
 */
export function registerShipmentsFromFulfillment(deps: { events: EventBus; tracking: Pick<DeliveryTrackingService, "register" | "stop"> }): void {
  deps.events.subscribe<FulfillmentShipmentChange>(FULFILLMENT_STATUS_CHANGED_EVENT, async (change) => {
    if (!change.trackingNumber) return;
    if (change.status === "shipped" || change.status === "delivered") {
      await deps.tracking.register({
        trackingNumber: change.trackingNumber,
        carrier: change.carrier,
        orderId: change.orderId,
        skuIds: change.skuIds ?? [],
        lineIds: change.lineIds ?? [],
        fulfillmentProvider: change.provider,
        trackingUrl: change.trackingUrl ?? null,
      });
    } else if (change.status === "submitted" || change.status === "unfulfilled") {
      await deps.tracking.stop(change.trackingNumber);
    }
  });
}
