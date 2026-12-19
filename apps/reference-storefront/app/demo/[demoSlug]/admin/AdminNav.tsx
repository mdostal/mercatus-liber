"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ADMIN_GROUPS } from "./admin-nav-data";

/** Sidebar on wide screens, a menu button on narrow ones. Marks the current section. */
export function AdminNav({ demoSlug }: { demoSlug: string }) {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const base = `/demo/${demoSlug}/admin`;
  const onDashboard = pathname === base || pathname === `${base}/`;
  const current = ADMIN_GROUPS.flatMap((g) => g.links).find((l) => pathname.startsWith(`${base}/${l.slug}`));

  // The admin is mounted inside the store's own layout. Hide the storefront chrome around it (shop nav,
  // cart, theme picker, utility strip) while the admin is on screen, and put it back on the way out.
  useEffect(() => {
    const hidden: HTMLElement[] = [];
    let el: HTMLElement | null | undefined = rootRef.current?.closest<HTMLElement>(".mla");
    const keep = new Set(["SCRIPT", "STYLE", "LINK", "TEMPLATE", "NEXT-ROUTE-ANNOUNCER", "NEXTJS-PORTAL"]);
    while (el && el !== document.body) {
      const parent: HTMLElement | null = el.parentElement;
      if (!parent) break;
      for (const sib of Array.from(parent.children) as HTMLElement[]) {
        if (sib === el || keep.has(sib.tagName) || sib.style.display === "none") continue;
        sib.dataset.mlaHid = sib.style.display || "-";
        sib.style.display = "none";
        sib.setAttribute("inert", "");
        hidden.push(sib);
      }
      el = parent;
    }
    return () => {
      for (const h of hidden) {
        h.style.display = h.dataset.mlaHid === "-" ? "" : (h.dataset.mlaHid ?? "");
        delete h.dataset.mlaHid;
        h.removeAttribute("inert");
      }
    };
  }, []);

  return (
    <div className="mla-side-inner" ref={rootRef}>
      <Link href={base} className="mla-brand" aria-label="Mercatus Liber admin home">
        <img src="/logo-mark.svg" alt="" width={34} height={24} />
        <span>
          <b>Admin</b>
          <span>Mercatus Liber</span>
        </span>
      </Link>
      <button
        type="button"
        className="mla-menu-btn"
        aria-expanded={open}
        aria-controls="mla-nav"
        onClick={() => setOpen((v) => !v)}
      >
        <span>{onDashboard ? "Dashboard" : (current?.label ?? "Menu")}</span>
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      <nav id="mla-nav" className="mla-nav" aria-label="Admin sections" data-open={open}>
        <div className="mla-navgroup">
          <ul className="mla-navlist">
            <li>
              <Link href={base} aria-current={onDashboard ? "page" : undefined} onClick={() => setOpen(false)}>
                Dashboard
              </Link>
            </li>
          </ul>
        </div>
        {ADMIN_GROUPS.map((group) => {
          const hasCurrent = group.links.some((l) => l.slug === current?.slug);
          return (
            // The group holding the current page opens; the rest stay closed so the sidebar stays short.
            <details className="mla-navgroup" key={`${group.title}-${hasCurrent}`} open={hasCurrent}>
              <summary>
                {group.title}
                <span className="mla-count" aria-hidden="true">
                  {group.links.length}
                </span>
              </summary>
              <ul className="mla-navlist">
                {group.links.map((link) => (
                  <li key={link.slug}>
                    <Link
                      href={`${base}/${link.slug}`}
                      aria-current={current?.slug === link.slug ? "page" : undefined}
                      onClick={() => setOpen(false)}
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}

        <div className="mla-side-foot">
          <a href={`/demo/${demoSlug}`}>View the store</a>
          <a href="/">Framework home</a>
          <a href={process.env.NEXT_PUBLIC_DOCS_URL ?? "https://mercatus-liber-docs.vercel.app"}>Documentation</a>
        </div>
      </nav>
    </div>
  );
}
