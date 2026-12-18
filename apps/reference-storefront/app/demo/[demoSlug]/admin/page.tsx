import Link from "next/link";
import { notFound } from "next/navigation";
import { isDemoSlug, listProductsForDemo } from "../../../../lib/demos";
import { getServicesForDemo } from "../../../../lib/services";
import { ADMIN_GROUPS } from "./admin-nav-data";

export const dynamic = "force-dynamic";

async function count<T>(load: () => Promise<T[]>): Promise<number | null> {
  try {
    return (await load()).length;
  } catch {
    return null;
  }
}

export default async function AdminHomePage({ params }: { params: Promise<{ demoSlug: string }> }) {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug)) notFound();
  const adminBase = `/demo/${demoSlug}/admin`;
  const { catalog, checkout, promotions } = await getServicesForDemo(demoSlug);
  const [products, orders, activePromotions] = await Promise.all([
    count(() => listProductsForDemo(catalog, demoSlug)),
    count(() => checkout.listOrders()),
    count(async () => (await promotions.listPromotions({ demoSlug })).filter((p) => p.status === "active")),
  ]);

  return (
    <main>
      <h1>Dashboard</h1>
      <p className="mla-lede">
        Run the store from here: products, content, orders, promotions and the adapters underneath. Everything on these
        pages is also available to an AI agent through the admin MCP server.
      </p>

      <dl className="mla-stats" aria-label="Store at a glance">
        <div className="mla-stat">
          <dt>Products</dt>
          <dd>{products ?? "n/a"}</dd>
          <small>
            <Link href={`${adminBase}/catalog`}>Open catalog</Link>
          </small>
        </div>
        <div className="mla-stat">
          <dt>Orders</dt>
          <dd>{orders ?? "n/a"}</dd>
          <small>
            <Link href={`${adminBase}/orders`}>Open orders</Link>
          </small>
        </div>
        <div className="mla-stat">
          <dt>Active promotions</dt>
          <dd>{activePromotions ?? "n/a"}</dd>
          <small>
            <Link href={`${adminBase}/promotions`}>Open promotions</Link>
          </small>
        </div>
      </dl>

      {ADMIN_GROUPS.map((group) => (
        <section className="mla-group" key={group.title} aria-labelledby={`g-${group.title}`}>
          <h2 id={`g-${group.title}`}>{group.title}</h2>
          <ul className="mla-cards">
            {group.links.map((link) => (
              <li key={link.slug}>
                <Link className="mla-card" href={`${adminBase}/${link.slug}`}>
                  <b>{link.label}</b>
                  <span>{link.blurb}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <p className="mla-note">
        New here? <Link href={`/demo/${demoSlug}/start`}>The start page</Link> explains what this store demonstrates, and{" "}
        <Link href={`${adminBase}/settings`}>Settings</Link> shows which adapter each subsystem is using right now.
      </p>
    </main>
  );
}
