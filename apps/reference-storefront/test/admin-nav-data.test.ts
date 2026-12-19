import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_GROUPS } from "../app/demo/[demoSlug]/admin/admin-nav-data.js";

describe("admin navigation data", () => {
  const links = ADMIN_GROUPS.flatMap((g) => g.links);

  it("has no duplicate slugs and every entry has a label and a blurb", () => {
    expect(new Set(links.map((l) => l.slug)).size).toBe(links.length);
    for (const l of links) {
      expect(l.label.length).toBeGreaterThan(0);
      expect(l.blurb.length).toBeGreaterThan(0);
    }
  });

  it("points only at admin routes that exist", () => {
    const adminDir = join(__dirname, "..", "app", "demo", "[demoSlug]", "admin");
    for (const l of links) {
      expect(existsSync(join(adminDir, l.slug, "page.tsx")), `admin/${l.slug}/page.tsx`).toBe(true);
    }
  });
});
