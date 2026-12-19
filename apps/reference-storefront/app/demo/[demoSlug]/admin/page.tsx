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

      <section className="mla-start" aria-labelledby="start-here">
        <h2 id="start-here">Start here</h2>
        <ol>
          <li>
            <Link href={`${adminBase}/catalog`}>Review your products</Link>: titles, prices and stock.
          </li>
          <li>
            <Link href={`${adminBase}/promotions`}>Set up a promotion</Link> to see discounts at checkout.
          </li>
          <li>
            <Link href={`${adminBase}/settings`}>Check Settings</Link> for the adapter each subsystem uses, or read{" "}
            <Link href={`/demo/${demoSlug}/start`}>what this store demonstrates</Link>.
          </li>
        </ol>
      </section>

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

    </main>
  );
}
