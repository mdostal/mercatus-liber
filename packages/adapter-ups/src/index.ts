import { randomUUID } from "node:crypto";
import type { CarrierHandoff, DeliveryEventInput, DeliveryEventKind, DeliveryTrackingSource, ProofOfDelivery, TrackingReport } from "@mercatus-liber/shipping";

/**
 * UPS's own Track API as a delivery tracking source.
 *
 * Built from UPS's published OpenAPI files (github.com/UPS-API/api-documentation,
 * `Tracking.yaml`, read 2026-12-02): `GET /api/track/v1/details/{inquiryNumber}`
 * with an OAuth client-credentials token (`POST /security/v1/oauth/token`,
 * client id and secret as HTTP Basic), plus the required `transId` and
 * `transactionSrc` headers. The API covers "Small Package 1Z, Infonotice, Mail
 * Innovations" numbers.
 *
 * Why this source exists next to Shippo: Shippo's tracking has no proof of
 * delivery and does not track UPS Mail Innovations. UPS's response has, on a
 * delivered package, `deliveryInformation.location` ("Front Door"),
 * `receivedBy`, `signature.image` (base64, only with `returnSignature=true`)
 * and `deliveryPhoto.photo`, and `alternateTrackingNumber[]` with type
 * `USPS_PIC` for the USPS number a Mail Innovations parcel is handed to.
 *
 * Not verified: whether a UPS developer app gets `deliveryPhoto.photo` filled
 * without extra access (UPS says signature and POD content "may only be
 * returned for a user that has rights to the package"), the image format of
 * `photo` (it is sniffed from its bytes), and the full list of activity
 * `status.type` letters (the mapping below uses D, X, M, I, P and RS plus the
 * description text). No call has been made to UPS from this repo.
 */

export const UPS_PRODUCTION_BASE_URL = "https://onlinetools.ups.com";
export const UPS_TEST_BASE_URL = "https://wwwcie.ups.com";

export interface UpsAddress {
  city?: string;
  stateProvince?: string;
  postalCode?: string;
  country?: string;
  countryCode?: string;
}
export interface UpsStatus {
  type?: string;
  code?: string;
  description?: string;
  simplifiedTextDescription?: string;
  statusCode?: string;
}
export interface UpsActivity {
  date?: string;
  time?: string;
  gmtDate?: string;
  gmtTime?: string;
  gmtOffset?: string;
  location?: { address?: UpsAddress };
  status?: UpsStatus;
}
export interface UpsPackage {
  trackingNumber?: string;
  activity?: UpsActivity[];
  currentStatus?: UpsStatus;
  alternateTrackingNumber?: { number?: string; type?: string }[];
  deliveryDate?: { date?: string; type?: string }[];
  deliveryInformation?: {
    location?: string;
    receivedBy?: string;
    signature?: { image?: string };
    deliveryPhoto?: { photo?: string; photoCaptureInd?: string; photoDispositionCode?: string; isNonPostalCodeCountry?: boolean };
  };
  service?: { code?: string; description?: string };
}
export interface UpsTrackResponse {
  trackResponse?: { shipment?: { inquiryNumber?: string; package?: UpsPackage[]; warnings?: { code?: string; message?: string }[] }[] };
}

export class UpsApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly path: string,
    body: string,
  ) {
    super(`UPS API error: ${path} -> HTTP ${status}: ${body.slice(0, 300)}`);
    this.name = "UpsApiError";
  }
}

const t = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** `image/jpeg` etc. from the first bytes of base64 data; a data: URI so it can be stored and served as is. */
export function base64ImageToDataUri(base64: string): string {
  const clean = base64.replace(/\s+/g, "");
  const type = clean.startsWith("/9j/") ? "image/jpeg" : clean.startsWith("iVBOR") ? "image/png" : clean.startsWith("R0lGOD") ? "image/gif" : clean.startsWith("UklGR") ? "image/webp" : clean.startsWith("JVBER") ? "application/pdf" : "application/octet-stream";
  return `data:${type};base64,${clean}`;
}

/** An activity's time as ISO 8601 UTC: from gmtDate/gmtTime when given, else the local date/time with gmtOffset. Null without a date. */
export function upsActivityTime(activity: UpsActivity): string | null {
  const fmt = (date: string, time: string, offset: string) => {
    if (!/^\d{8}$/.test(date)) return null;
    const hms = (time || "000000").padStart(6, "0");
    const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${hms.slice(0, 2)}:${hms.slice(2, 4)}:${hms.slice(4, 6)}${offset}`;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  };
  const gmt = t(activity.gmtDate) ? fmt(t(activity.gmtDate), t(activity.gmtTime), "Z") : null;
  if (gmt) return gmt;
  const offset = /^[+-]\d{2}:\d{2}$/.test(t(activity.gmtOffset)) ? t(activity.gmtOffset) : "Z";
  return fmt(t(activity.date), t(activity.time), offset);
}

/** The normalized step for a UPS activity status. */
export function upsDeliveryKind(status: UpsStatus | undefined): DeliveryEventKind | null {
  if (!status) return null;
  const type = t(status.type).toUpperCase();
  const words = `${t(status.description)} ${t(status.simplifiedTextDescription)}`.toLowerCase();
  if (type === "RS" || /return(ed|ing)? to (the )?sender|returning to sender/.test(words)) return "returned";
  // "Delivered to UPS Access Point, awaiting customer pickup" is waiting for the shopper, not delivered to them.
  if (/ready for (customer )?pick ?up|available for pick ?up|awaiting (customer )?pick ?up/.test(words)) return "available_for_pickup";
  if (type === "D") return "delivered";
  if (/attempt/.test(words)) return "delivery_attempted";
  if (type === "X") return "exception";
  if (/out for delivery/.test(words)) return "out_for_delivery";
  if (type === "M" || type === "MV" || /label created|shipper created a label|billing information/.test(words)) return "label_created";
  if (type === "I" || type === "P" || words.trim()) return "in_transit";
  return null;
}

/** The carrier code for a UPS package, from its service name. */
export function upsCarrierCode(pkg: UpsPackage): string {
  const service = t(pkg.service?.description).toLowerCase();
  if (/mail innovations/.test(service)) return "ups_mail_innovations";
  if (/ground saver|surepost/.test(service)) return "ups_ground_saver";
  return "ups";
}

function proofFrom(pkg: UpsPackage): ProofOfDelivery | null {
  const info = pkg.deliveryInformation;
  if (!info) return null;
  const photo = t(info.deliveryPhoto?.photo);
  // N = not viewable, U = not stored (UPS's own codes); anything else with bytes is kept.
  const viewable = photo && !["N", "U"].includes(t(info.deliveryPhoto?.photoDispositionCode).toUpperCase());
  const signature = t(info.signature?.image);
  const proof: ProofOfDelivery = {
    photoUrls: viewable ? [base64ImageToDataUri(photo)] : [],
    signedBy: t(info.receivedBy) || null,
    signatureImageUrl: signature ? base64ImageToDataUri(signature) : null,
    leftAt: t(info.location) || null,
  };
  return proof.photoUrls.length || proof.signedBy || proof.signatureImageUrl || proof.leftAt ? proof : null;
}

function handoffFrom(pkg: UpsPackage): CarrierHandoff | null {
  const usps = (pkg.alternateTrackingNumber ?? []).find((a) => /usps/i.test(t(a.type)) && t(a.number));
  return usps ? { carrier: "usps", trackingNumber: t(usps.number) } : null;
}

/** A UPS Track API response as a tracking report, or null when it has no package. */
export function upsTrackingReportFrom(response: UpsTrackResponse, inquiryNumber: string): TrackingReport | null {
  const pkg = response.trackResponse?.shipment?.[0]?.package?.[0];
  if (!pkg) return null;
  const proof = proofFrom(pkg);
  const handoff = handoffFrom(pkg);
  const events: DeliveryEventInput[] = [];
  for (const activity of pkg.activity ?? []) {
    const kind = upsDeliveryKind(activity.status);
    const occurredAt = upsActivityTime(activity);
    if (!kind || !occurredAt) continue;
    const a = activity.location?.address;
    events.push({
      kind,
      occurredAt,
      description: t(activity.status?.description) || t(activity.status?.simplifiedTextDescription) || kind.replace(/_/g, " "),
      location: a ? { city: t(a.city) || null, state: t(a.stateProvince) || null, postalCode: t(a.postalCode) || null, country: t(a.countryCode) || t(a.country) || null } : null,
      sourceStatus: [t(activity.status?.type), t(activity.status?.code)].filter(Boolean).join("/") || null,
      ...(kind === "delivered" && proof ? { proof } : {}),
    });
  }
  const scheduled = (pkg.deliveryDate ?? []).find((d) => ["RDD", "SDD"].includes(t(d.type)) && /^\d{8}$/.test(t(d.date)));
  return {
    source: "ups",
    carrier: upsCarrierCode(pkg),
    trackingNumber: t(pkg.trackingNumber) || inquiryNumber,
    events,
    estimatedDeliveryAt: scheduled ? `${t(scheduled.date).slice(0, 4)}-${t(scheduled.date).slice(4, 6)}-${t(scheduled.date).slice(6, 8)}` : null,
    trackingUrl: `https://www.ups.com/track?tracknum=${encodeURIComponent(t(pkg.trackingNumber) || inquiryNumber)}`,
    proof,
    handoff,
  };
}

export interface UpsTrackingClientConfig {
  clientId: string;
  clientSecret: string;
  /** Defaults to production; `UPS_TEST_BASE_URL` is UPS's Customer Integration Environment. */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Sent as `transactionSrc`. Default "mercatus-liber". */
  transactionSrc?: string;
  /** Ask for the signature image (`returnSignature=true`). Off by default: UPS treats it as sensitive. */
  returnSignature?: boolean;
  now?: () => number;
}

export interface UpsTrackingClient {
  /** The package for an inquiry number, or null when UPS has no record (404). */
  track(inquiryNumber: string): Promise<UpsTrackResponse | null>;
}

export function createUpsTrackingClient(config: UpsTrackingClientConfig): UpsTrackingClient {
  const base = (config.baseUrl ?? UPS_PRODUCTION_BASE_URL).replace(/\/$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;
  const now = config.now ?? Date.now;
  let token: { value: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (token && token.expiresAt > now()) return token.value;
    const path = "/security/v1/oauth/token";
    const response = await fetchImpl(`${base}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    if (!response.ok) throw new UpsApiError(response.status, path, await response.text());
    const json = (await response.json()) as { access_token?: string; expires_in?: string | number };
    if (!json.access_token) throw new UpsApiError(response.status, path, "no access_token in the response");
    // A minute early, so a token never expires mid-request.
    token = { value: json.access_token, expiresAt: now() + Math.max(60, Number(json.expires_in ?? 3600) - 60) * 1000 };
    return token.value;
  }

  return {
    async track(inquiryNumber) {
      const path = `/api/track/v1/details/${encodeURIComponent(inquiryNumber)}`;
      const query = new URLSearchParams({ locale: "en_US", returnSignature: config.returnSignature ? "true" : "false" });
      const request = async () =>
        fetchImpl(`${base}${path}?${query}`, {
          headers: { Authorization: `Bearer ${await accessToken()}`, transId: randomUUID().replace(/-/g, "").slice(0, 32), transactionSrc: config.transactionSrc ?? "mercatus-liber", Accept: "application/json" },
        });
      let response = await request();
      if (response.status === 401) {
        token = null;
        response = await request();
      }
      if (response.status === 404) return null;
      if (!response.ok) throw new UpsApiError(response.status, path, await response.text());
      return (await response.json()) as UpsTrackResponse;
    },
  };
}

const UPS_CARRIERS = new Set(["ups", "ups_mail_innovations", "ups_ground_saver"]);

/**
 * Polls UPS for UPS, Ground Saver and Mail Innovations parcels. No `register`:
 * UPS Track Alert webhooks accept only 1Z/1R numbers and document no request
 * signing, so this source is polled (the tracking service's `pollOpen`).
 */
export function createUpsTrackingSource(config: UpsTrackingClientConfig | { client: UpsTrackingClient }): DeliveryTrackingSource {
  const client = "client" in config ? config.client : createUpsTrackingClient(config);
  return {
    key: "ups",
    supports: (carrier) => UPS_CARRIERS.has(carrier),
    async fetch({ trackingNumber }) {
      const response = await client.track(trackingNumber);
      return response ? upsTrackingReportFrom(response, trackingNumber) : null;
    },
  };
}
