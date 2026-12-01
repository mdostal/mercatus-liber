/**
 * A Clerk account alone is not admin access (sign-up can be public), and
 * read-only viewers on a public demo never see a buyer's name or address.
 */
import { describe, expect, it, vi } from "vitest";
import type { AdminSession } from "@mercatus-liber/admin-auth";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@clerk/nextjs", () => ({ UserButton: () => null }));
const redirect = vi.fn((url: string) => {
  throw new Error(`redirect:${url}`);
});
vi.mock("next/navigation", () => ({ notFound: vi.fn(() => { throw new Error("notFound"); }), redirect }));

let session: AdminSession | null = null;
const order = { id: "o1", shippingInfo: { name: "Pat Buyer", email: "pat@example.com", address: "1 Main St, Springfield" } };
vi.mock("../lib/services.js", () => ({
  getServicesForDemo: vi.fn(async () => ({
    adminAuth: { getCurrentSession: async () => session },
    checkout: { getOrder: async () => order },
    orderLabels: { available: true, provider: "manual", labelsForOrder: async () => [], service: {} },
    fulfillment: { listForOrder: async () => [] },
  })),
}));

process.env.CLERK_SECRET_KEY = "sk_test_placeholder";
const { default: AdminLayout } = await import("../app/demo/[demoSlug]/admin/layout.js");
const { default: LabelPage } = await import("../app/demo/[demoSlug]/admin/orders/[orderId]/label/page.js");

/** Flattens a rendered element tree (no DOM renderer) to its text, skipping functions and cycles. */
function text(node: unknown, seen = new Set<unknown>()): string {
  if (node === null || node === undefined || typeof node === "boolean" || typeof node === "function") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (typeof node !== "object" || seen.has(node)) return "";
  seen.add(node);
  if (Array.isArray(node)) return node.map((child) => text(child, seen)).join("");
  const props = (node as { props?: { children?: unknown } }).props;
  return props ? text(props.children, seen) : "";
}

async function renderLabel() {
  return text(await LabelPage({ params: Promise.resolve({ demoSlug: "print-shop", orderId: "o1" }), searchParams: Promise.resolve({}) } as never));
}

describe("admin access", () => {
  it("shows a signed-in account without an admin role 'No admin access', not the admin", async () => {
    session = null;
    const out = text(await AdminLayout({ children: "SECRET ADMIN CONTENT", params: Promise.resolve({ demoSlug: "print-shop" }) }));
    expect(out).toContain("No admin access");
    expect(out).not.toContain("SECRET ADMIN CONTENT");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("hides the buyer's name and address from read-only viewers", async () => {
    session = { userId: "u1", email: "v@example.com", role: "viewer" };
    const out = await renderLabel();
    expect(out).not.toContain("Pat Buyer");
    expect(out).not.toContain("1 Main St");
    expect(out).toContain("hidden from read-only viewers");
  });

  it("shows the buyer's name and address to admins", async () => {
    session = { userId: "u2", email: "a@example.com", role: "admin" };
    const out = await renderLabel();
    expect(out).toContain("Pat Buyer");
    expect(out).toContain("1 Main St");
  });
});
