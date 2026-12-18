"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Admin error boundary. A failed server action or a backend that is down used to fall through to the
 * store-wide boundary; this one keeps the admin shell and always offers a way out.
 */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const pathname = usePathname();
  const demoSlug = pathname?.split("/")[2] ?? "";

  useEffect(() => {
    // eslint-disable-next-line no-console -- the real error still belongs in the console, not on the page.
    console.error(error);
  }, [error]);

  return (
    <main className="mla-error" role="alert">
      <h1>That didn&rsquo;t work</h1>
      <p>This admin page hit an error and could not finish. Nothing was changed by the failed request.</p>
      <div className="mla-actions">
        <button type="button" onClick={() => reset()}>
          Try again
        </button>
        <Link className="mla-btn" href={`/demo/${demoSlug}/admin`}>
          Back to the dashboard
        </Link>
      </div>
    </main>
  );
}
