import type { AttentionItem, AttentionReason } from "@mercatus-liber/shipping";
import { carrierDisplayName } from "@mercatus-liber/shipping/display";

export interface DeliveryAttentionListProps {
  /** From `DeliveryTrackingService.listNeedingAttention`. */
  items: AttentionItem[];
  /** Link for an order, e.g. to the admin order page. */
  orderHref?: (orderId: string) => string;
  /** Default "UTC". */
  timeZone?: string;
}

const REASON_LABEL: Record<AttentionReason, string> = {
  exception: "Carrier problem",
  returned: "Returning to us",
  delivery_attempted: "Delivery attempted",
  available_for_pickup: "Waiting for pickup",
  delivered_without_proof: "Delivered, no proof",
  no_movement: "Stopped moving",
  not_tracked: "Not tracked",
};

/** Parcels the owner should chase: carrier problems, deliveries with no photo/signature/drop-off, stalled and untracked parcels. */
export function DeliveryAttentionList({ items, orderHref, timeZone = "UTC" }: DeliveryAttentionListProps) {
  if (items.length === 0) return <p style={{ color: "var(--color-text-muted, #666)" }}>Nothing to chase: every tracked parcel is moving or delivered with proof.</p>;
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone });
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.9em" }}>
      <thead>
        <tr style={{ textAlign: "left", color: "var(--color-text-muted, #666)" }}>
          <th style={{ padding: "0.4rem" }}>Why</th>
          <th style={{ padding: "0.4rem" }}>Order</th>
          <th style={{ padding: "0.4rem" }}>Parcel</th>
          <th style={{ padding: "0.4rem" }}>Last update</th>
        </tr>
      </thead>
      <tbody>
        {items.map(({ shipment, reason, detail }) => (
          <tr key={shipment.id} data-reason={reason} style={{ borderTop: "1px solid var(--color-border, #ddd)", verticalAlign: "top" }}>
            <td style={{ padding: "0.4rem" }}>
              <strong style={{ color: reason === "delivered_without_proof" || reason === "no_movement" || reason === "not_tracked" ? "var(--color-text, inherit)" : "var(--color-danger, #b00020)" }}>{REASON_LABEL[reason]}</strong>
              <div style={{ color: "var(--color-text-muted, #666)" }}>{detail}</div>
            </td>
            <td style={{ padding: "0.4rem" }}>{shipment.orderId ? orderHref ? <a href={orderHref(shipment.orderId)}>{shipment.orderId.slice(0, 8)}</a> : shipment.orderId.slice(0, 8) : "-"}</td>
            <td style={{ padding: "0.4rem" }}>
              {carrierDisplayName(shipment.carrier)}{" "}
              {shipment.trackingUrl ? <a href={shipment.trackingUrl} style={{ fontFamily: "var(--font-mono, monospace)" }}>{shipment.trackingNumber}</a> : <span style={{ fontFamily: "var(--font-mono, monospace)" }}>{shipment.trackingNumber}</span>}
              {shipment.handoff && <div style={{ color: "var(--color-text-muted, #666)" }}>Then {carrierDisplayName(shipment.handoff.carrier)} {shipment.handoff.trackingNumber ?? ""}</div>}
              {shipment.fulfillmentProvider && <div style={{ color: "var(--color-text-muted, #666)" }}>Shipped by {shipment.fulfillmentProvider}</div>}
            </td>
            <td style={{ padding: "0.4rem", whiteSpace: "nowrap" }}>{shipment.statusAt ? fmt.format(new Date(shipment.statusAt)) : "-"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
