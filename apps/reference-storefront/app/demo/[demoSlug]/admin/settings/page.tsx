import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdapterInfo } from "../../../../../lib/adapter-info";
import { isDemoSlug } from "../../../../../lib/demos";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage({ params }: { params: Promise<{ demoSlug: string }> }) {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug)) notFound();
  const rows = getAdapterInfo(demoSlug);

  return (
    <main>
      <p>
        <Link href={`/demo/${demoSlug}/admin`}>← Admin</Link>
      </p>
      <h1>Admin: Settings</h1>
      <p style={{ color: "var(--a-soft, #4a4a50)" }}>
        Which concrete adapter this running instance actually chose for each swappable
        subsystem, computed fresh from the current environment on every load.
      </p>

      <p>
        <Link href={`/demo/${demoSlug}/admin/settings/users`}>Manage admin users</Link>
      </p>

      {/*
        data-reset-and-safety epic: same "reachable to anyone but owner-gated
        at the destination page + server action" posture as the users link
        immediately above (admin-auth-04's own precedent) -- the real
        owner-only check lives in this page's own AdminResetDemoDataPage
        render AND resetDemoDataAction's requireAdminPermission call, not
        here.
      */}
      <p>
        <Link href={`/demo/${demoSlug}/admin/settings/reset`}>Reset demo data</Link>
      </p>

      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left", borderBottom: "1px solid #ccc", padding: "4px 8px" }}>
              Subsystem
            </th>
            <th style={{ textAlign: "left", borderBottom: "1px solid #ccc", padding: "4px 8px" }}>
              Adapter
            </th>
            <th style={{ textAlign: "left", borderBottom: "1px solid #ccc", padding: "4px 8px" }}>
              Detail
            </th>
            <th style={{ textAlign: "left", borderBottom: "1px solid #ccc", padding: "4px 8px" }}>
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.subsystem}>
              <td style={{ borderBottom: "1px solid #eee", padding: "4px 8px" }}>
                {row.subsystem}
              </td>
              <td style={{ borderBottom: "1px solid #eee", padding: "4px 8px" }}>
                {row.adapter}
              </td>
              <td style={{ borderBottom: "1px solid #eee", padding: "4px 8px" }}>
                {row.detail}
              </td>
              <td style={{ borderBottom: "1px solid #eee", padding: "4px 8px" }}>
                {row.status === "unconfigured" ? (
                  <strong>⚠ unconfigured</strong>
                ) : (
                  "active"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
