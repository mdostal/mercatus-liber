/**
 * Display helpers with no Node imports, so browser and React code can use
 * them through `@mercatus-liber/shipping/display` without pulling in the rest
 * of the package.
 */
import type { DeliveryLocation } from "./types.js";

const CARRIER_NAMES: Record<string, string> = {
  usps: "USPS",
  ups: "UPS",
  ups_mail_innovations: "UPS Mail Innovations",
  ups_ground_saver: "UPS Ground Saver",
  fedex: "FedEx",
  dhl_express: "DHL Express",
  dhl_ecommerce: "DHL eCommerce",
  ontrac: "OnTrac",
  canada_post: "Canada Post",
  asendia: "Asendia",
};

/** A carrier code as a shopper would read it. */
export function carrierDisplayName(code: string): string {
  return CARRIER_NAMES[code] ?? (code === "unknown" ? "the carrier" : code.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()));
}

/** "Omaha, NE 68102", "Omaha, NE", "NE", or null. */
export function formatDeliveryLocation(location: DeliveryLocation | null): string | null {
  if (!location) return null;
  const region = [location.state, location.postalCode].filter(Boolean).join(" ");
  const text = [location.city, region].filter(Boolean).join(", ");
  return text || location.country;
}

