import type { DeliveryEvent, DeliveryEventKind, TrackedShipment } from "@mercatus-liber/shipping";
import { carrierDisplayName, formatDeliveryLocation } from "@mercatus-liber/shipping/display";

export interface DeliveryTimelineEntry {
  shipment: TrackedShipment;
  events: DeliveryEvent[];
}

export interface DeliveryTimelineProps {
  /** One entry per parcel, as `DeliveryTrackingService.timelineForOrder` returns them. */
  shipments: DeliveryTimelineEntry[];
  /**
   * The URL to show for a delivery photo. Carrier APIs can return photos as
   * `data:` URIs; a store usually serves them from its own route instead.
   * Default: the URL as stored.
   */
  photoSrc?: (shipment: TrackedShipment, index: number, url: string) => string;
  /** Default "UTC". */
  timeZone?: string;
  locale?: string;
  /** e.g. "Package 1 of 2: Tee, Mug"; default "Package 1 of 2". */
  parcelLabel?: (shipment: TrackedShipment, index: number, count: number) => string;
}

const KIND_LABEL: Record<DeliveryEventKind, string> = {
  label_created: "Label created",
  in_transit: "In transit",
  out_for_delivery: "Out for delivery",
  available_for_pickup: "Ready for pickup",
  delivery_attempted: "Delivery attempted",
  exception: "Problem reported",
  delivered: "Delivered",
  returned: "Returned to sender",
};

const PROBLEM = new Set<DeliveryEventKind>(["delivery_attempted", "exception", "returned"]);

export function deliveryStatusLabel(kind: DeliveryEventKind | null): string {
  return kind ? KIND_LABEL[kind] : "Waiting for the carrier's first scan";
}

function when(iso: string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short" }).format(new Date(iso));
}

/**
 * Where each parcel of an order is: the current status, the carrier's steps
 * newest first, and on delivery the photo, signature and drop-off location
 * when the carrier gave them. Renders on the server; no client code.
 */
export function DeliveryTimeline({ shipments, photoSrc, timeZone = "UTC", locale = "en-US", parcelLabel }: DeliveryTimelineProps) {
  if (shipments.length === 0) return null;
  return (
    <section aria-label="Delivery tracking" style={{ display: "grid", gap: "var(--space-md, 1rem)" }}>
      {shipments.map(({ shipment, events }, index) => {
        const carrier = carrierDisplayName(shipment.carrier);
        const proof = shipment.proof;
        const newestFirst = [...events].reverse();
        return (
          <article
            key={shipment.id}
            data-testid="delivery-parcel"
            data-status={shipment.status ?? "pending"}
            style={{ border: "1px solid var(--color-border, #ddd)", borderRadius: "var(--radius, 4px)", padding: "var(--space-sm, 0.75rem) var(--space-md, 1rem)", background: "var(--color-surface, transparent)" }}
          >
            <header style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0.5rem", alignItems: "baseline" }}>
              <strong style={{ color: shipment.status && PROBLEM.has(shipment.status) ? "var(--color-danger, #b00020)" : "var(--color-text, inherit)" }}>{deliveryStatusLabel(shipment.status)}</strong>
              <span style={{ fontSize: "0.85em", color: "var(--color-text-muted, #666)" }}>
                {shipments.length > 1 ? `${parcelLabel ? parcelLabel(shipment, index, shipments.length) : `Package ${index + 1} of ${shipments.length}`} · ` : ""}
                {carrier}{" "}
                {shipment.trackingUrl ? (
                  <a href={shipment.trackingUrl} style={{ color: "var(--color-primary, inherit)", fontFamily: "var(--font-mono, monospace)" }}>
                    {shipment.trackingNumber}
                  </a>
                ) : (
                  <span style={{ fontFamily: "var(--font-mono, monospace)" }}>{shipment.trackingNumber}</span>
                )}
              </span>
            </header>
            {shipment.handoff && (
              <p style={{ margin: "0.25rem 0 0", fontSize: "0.85em", color: "var(--color-text-muted, #666)" }}>
                Handed to {carrierDisplayName(shipment.handoff.carrier)} for final delivery{shipment.handoff.trackingNumber ? ` (${shipment.handoff.trackingNumber})` : ""}.
              </p>
            )}
            {shipment.status !== "delivered" && shipment.estimatedDeliveryAt && (
              <p style={{ margin: "0.25rem 0 0", fontSize: "0.85em" }}>Expected {new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(shipment.estimatedDeliveryAt))}</p>
            )}
            {shipment.status === "delivered" && proof && (
              <div data-testid="delivery-proof" style={{ marginTop: "0.5rem", display: "grid", gap: "0.35rem" }}>
                {proof.leftAt && <span>Left at: {proof.leftAt}</span>}
                {proof.signedBy && <span>Signed for by: {proof.signedBy}</span>}
                {proof.photoUrls.map((url, i) => (
                  <img key={i} src={photoSrc ? photoSrc(shipment, i, url) : url} alt="Delivery photo from the carrier" loading="lazy" style={{ maxWidth: "100%", maxHeight: 360, borderRadius: "var(--radius, 4px)", objectFit: "contain" }} />
                ))}
              </div>
            )}
            {newestFirst.length > 0 && (
              <ol style={{ listStyle: "none", margin: "0.75rem 0 0", padding: 0, display: "grid", gap: "0.4rem", borderLeft: "2px solid var(--color-border, #ddd)" }}>
                {newestFirst.map((event, i) => (
                  <li key={event.id} data-kind={event.kind} style={{ paddingLeft: "0.75rem", fontSize: "0.85em", opacity: i === 0 ? 1 : 0.8 }}>
                    <div style={{ fontWeight: i === 0 ? 700 : 400 }}>{event.description || KIND_LABEL[event.kind]}</div>
                    <div style={{ color: "var(--color-text-muted, #666)" }}>
                      <time dateTime={event.occurredAt}>{when(event.occurredAt, timeZone, locale)}</time>
                      {formatDeliveryLocation(event.location) ? ` · ${formatDeliveryLocation(event.location)}` : ""}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </article>
        );
      })}
    </section>
  );
}
