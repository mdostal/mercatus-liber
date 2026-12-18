import Link from "next/link";
import { StatusBadge } from "../StatusBadge";
import { notFound } from "next/navigation";
import { isDemoSlug, listProductsForDemo } from "../../../../../lib/demos";
import { getServicesForDemo } from "../../../../../lib/services";

export const dynamic = "force-dynamic";

export default async function AdminCatalogPage({ params }: { params: Promise<{ demoSlug: string }> }) {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug)) notFound();
  const { catalog } = await getServicesForDemo(demoSlug);
  // commerce-gap-audit-3: scoped to this demo's own Catalog -- an unscoped
  // catalog.listProducts() showed every demo's products mixed together
  // under the shared Postgres backend (see lib/demos.ts's
  // listProductsForDemo doc comment).
  const products = await listProductsForDemo(catalog, demoSlug);

  return (
    <main>
      <p>
        <Link href={`/demo/${demoSlug}/admin`}>← Admin</Link>
      </p>
      <h1>Admin: Catalog</h1>
      <p>
        {products.length} {products.length === 1 ? "product" : "products"}. Open a product&rsquo;s SKU matrix to edit its
        variants, prices and stock.
      </p>
      <table>
        <caption className="mla-sr">Products in this store</caption>
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Status</th>
            <th scope="col">ID</th>
          </tr>
        </thead>
        <tbody>
          {products.map((product) => (
            <tr key={product.id}>
              <td>
                <Link href={`/demo/${demoSlug}/admin/products/${product.id}/skus`}>{product.title}</Link>
              </td>
              <td>
                <StatusBadge status={product.status} />
              </td>
              <td>
                <code title={product.id}>{product.id.slice(0, 8)}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
