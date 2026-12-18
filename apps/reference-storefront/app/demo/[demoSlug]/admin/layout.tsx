import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { isDemoSlug } from "../../../../lib/demos";
import { getServicesForDemo } from "../../../../lib/services";
import { AdminNav } from "./AdminNav";
import { ADMIN_CSS } from "./admin-styles";

/**
 * Same signal lib/services.ts uses to choose the real Clerk adminAuth
 * adapter over the dev default -- reused here to decide whether it's safe
 * to render Clerk's own <UserButton/> UI. <UserButton/> requires a mounted
 * <ClerkProvider/> (only present in app/layout.tsx when Clerk is actually
 * configured, for the same "don't crash local dev without a live Clerk
 * account" reason middleware.ts documents), so this must stay in lockstep
 * with that check.
 */
const clerkConfigured = Boolean(process.env.CLERK_SECRET_KEY);

/**
 * admin-auth-03: shared parent for every existing app/admin/**\/page.tsx --
 * Next.js App Router applies a layout.tsx to every nested route beneath it
 * automatically, so none of those pages needed to change for this story.
 *
 * This is the second, defense-in-depth authorization layer alongside
 * middleware.ts's authentication check (design-discussion.md §3): it calls
 * the wired adminAuth service's own getCurrentSession() (Clerk when
 * configured, the dev default otherwise) and redirects to a sign-in path
 * when there's no session at all. In a real Clerk deployment, middleware.ts
 * already redirects unauthenticated /admin requests to Clerk's own sign-in
 * flow before this layout ever renders -- this check exists for the cases
 * middleware can't cover alone (a session that middleware accepted but that
 * this adapter no longer considers valid, and the dev-default adapter's
 * local-development mode, which has no Clerk middleware running at all).
 */
export default async function AdminLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ demoSlug: string }>;
}) {
  const { demoSlug } = await params;
  if (!isDemoSlug(demoSlug)) notFound();
  const { adminAuth } = await getServicesForDemo(demoSlug);
  const session = await adminAuth.getCurrentSession();

  if (!session) {
    // With Clerk, the proxy has already made the visitor sign in, so no
    // session here means a signed-in account without an admin role.
    // Redirecting to sign-in would loop; say so instead.
    if (clerkConfigured) {
      return (
        <div className="mla" style={{ display: "block", padding: 16 }}>
          <style>{ADMIN_CSS}</style>
          <main className="mla-error">
            <h1>No admin access</h1>
            <p>
              You&rsquo;re signed in, but this account hasn&rsquo;t been given an admin role for this store. Ask the
              store owner to grant one.
            </p>
            <UserButton />
          </main>
        </div>
      );
    }
    redirect(`/sign-in?redirect_url=${encodeURIComponent(`/demo/${demoSlug}/admin`)}`);
  }

  return (
    <div className="mla">
      <style>{ADMIN_CSS}</style>
      <aside className="mla-side">
        <AdminNav demoSlug={demoSlug} />
      </aside>
      <div className="mla-main">
        {/*
          a11y-audit: a named region, not a <header>: the demo layout already renders the page's
          one banner landmark, and axe flags a second one ("Document has more than one banner
          landmark"; a distinguishing aria-label does not satisfy that rule).
        */}
        <section aria-label="Admin session" className="mla-bar">
          <span>
            Signed in as <strong>{session.email}</strong>
            <span className="mla-role">{session.role}</span>
          </span>
          {clerkConfigured ? <UserButton /> : null}
        </section>
        <div className="mla-content">{children}</div>
      </div>
    </div>
  );
}
