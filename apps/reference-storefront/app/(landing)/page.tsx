import type { Metadata } from "next";
import { DEMO_REGISTRY, DEMO_SLUGS, STANDALONE_DEMO_URLS } from "../../lib/demos";
import { JsonLd } from "../../lib/json-ld";
import { canonicalUrl } from "../../lib/site-url";
import { CopyButton } from "./CopyButton";
import { LandingTabs } from "./LandingTabs";

export const metadata: Metadata = {
  title: "Mercatus Liber: free, open-source headless commerce",
  description:
    "Mercatus Liber is a free, MIT-licensed, headless commerce framework: an open alternative to Shopify that you own " +
    "and can run anywhere. Swap the database, CMS, payments, auth or fulfillment without touching the rest, and let AI " +
    "agents shop your store over MCP.",
  alternates: { canonical: canonicalUrl("/") },
};

const REPO = "https://github.com/mdostal/mercatus-liber";

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", name: "Mercatus Liber", description: metadata.description, url: canonicalUrl("/"), sameAs: [REPO] },
    { "@type": "WebSite", name: "Mercatus Liber", description: metadata.description, url: canonicalUrl("/") },
  ],
};

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: "What is Mercatus Liber?",
    a:
      "A free, MIT-licensed, headless commerce framework. It has a schema-first product and SKU catalog, a marketing " +
      "catalog kept separate from the sales catalog, a per-page CMS, a long-lived cart, checkout and orders, " +
      "promotions, inventory, shipping, fulfillment and analytics. Each is its own package behind a narrow interface, " +
      "and everything a person can do in the admin, an AI agent can do over MCP.",
  },
  {
    q: "Is it free?",
    a:
      "Yes. It is MIT-licensed. There is no per-transaction cut, no app-store tax and no required vendor. You pay " +
      "only the providers you choose to plug in, such as your payment processor and host.",
  },
  {
    q: "Can I self-host it?",
    a:
      "Yes, that is the point. It is not a hosted platform. Run it on Vercel, a VPS or your own machine, with SQLite " +
      "for a zero-config start or Postgres, Convex or MongoDB when you need more.",
  },
  {
    q: "Which payment, CMS and auth providers work today?",
    a:
      "Stripe (live in sandbox mode on the demos) and PayPal (unverified) for payments; Sanity or the built-in in-memory " +
      "CMS; Clerk or a development password for admin sign-in. Shipping has Shippo and UPS, with ShipStation unverified. " +
      "The README's adapter table says which adapters are live and which are only unit-tested.",
  },
  {
    q: "Is it ready for production?",
    a:
      "It is pre-1.0 and not yet on npm. The packages run in production on the demo stores and on one real store, but " +
      "expect breaking changes between versions. The changelog lists each release.",
  },
];

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
};

const CAPABILITIES: Array<{ title: string; body: string }> = [
  { title: "Commerce core", body: "Catalog with multi-axis variants, search, product pages, a long-lived cart, checkout, orders, customer accounts and inventory." },
  { title: "Marketing kept apart from sales", body: "A marketing catalog that never leaks into the sales catalog, a per-page CMS, 10 theme bundles and service-area pages." },
  { title: "Made to order", body: "Personalization with an admin-defined pricing engine, products made to the buyer's measurements, and print-on-demand through Printful." },
  { title: "Selling tools", body: "Promotions, bundles, recommendations, advertising, reviews, community goals, scheduled sales lines and abandoned-checkout recovery." },
  { title: "Operations", body: "Role-based admin, fulfillment, shipping labels and delivery tracking, webhooks, accounting sync, analytics, internal BI and a Shopify migration tool." },
  { title: "Agent-ready by default", body: "Every store serves a public MCP endpoint, llms.txt, an MCP server card and UCP checkout. Operators get an admin MCP server over the same interfaces." },
];

const LAYERS: Array<{ label: string; note: string; items: string[] }> = [
  { label: "Surfaces", note: "people and agents", items: ["Storefront", "Admin", "AI agents over MCP", "Store API"] },
  { label: "Subsystems", note: "60 packages, typed interfaces only", items: ["Catalog", "Cart", "Checkout", "CMS", "Promotions", "Inventory", "Shipping", "Fulfillment", "Analytics"] },
  { label: "Adapters", note: "swap one, touch nothing else", items: ["Postgres", "Convex", "SQLite", "Stripe", "Sanity", "Clerk", "Shippo", "Printful", "PostHog"] },
];

const QS_RUN = `git clone ${REPO}.git
cd mercatus-liber
pnpm install
pnpm turbo run build --filter=@mercatus-liber/reference-storefront^...
pnpm --filter @mercatus-liber/reference-storefront dev`;

const QS_SCAFFOLD = `# from the checkout above. The packages are not on npm yet, so the scaffold links to this checkout.
pnpm --filter @mercatus-liber/create-store build
node packages/create-store/dist/cli.js my-shop --adapter sqlite --theme editorial --dir ~/my-shop
# the docs' getting-started page covers linking the packages and typechecking`;

const QS_MCP = `# the shop's public MCP endpoint: try it with the inspector
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP
# URL: https://commerce.mdostal.com/demo/print-shop/mcp

# the operator's admin tools, as a stdio server (Claude Code picks up .mcp.json at the repo root)
pnpm --filter @mercatus-liber/reference-storefront mcp`;

function Code({ text, label }: { text: string; label: string }) {
  return (
    <div className="mlp-code">
      <CopyButton text={text} label={label} />
      <pre>
        <code>{text}</code>
      </pre>
    </div>
  );
}

export default function LandingPage() {
  const previewTabs = [
    {
      id: "admin",
      label: "Admin dashboard",
      content: (
        <figure className="mlp-shot">
          <div className="mlp-shot-scroll" tabIndex={0} role="region" aria-label="Screenshot, scrolls sideways on small screens"><img src="/landing/admin-dashboard.png" alt="The admin dashboard: sidebar of sections, three store counters and cards for catalog, orders, promotions and settings" width={1400} height={880} loading="lazy" /></div>
          <figcaption>One admin for the catalog, content, orders, promotions and the adapters underneath.</figcaption>
        </figure>
      ),
    },
    {
      id: "catalog",
      label: "Catalog",
      content: (
        <figure className="mlp-shot">
          <div className="mlp-shot-scroll" tabIndex={0} role="region" aria-label="Screenshot, scrolls sideways on small screens"><img src="/landing/admin-catalog.png" alt="The catalog page: a table of products with a status badge and short id for each" width={1400} height={880} loading="lazy" /></div>
          <figcaption>Products with their status at a glance. Open one to edit its variants, prices and stock.</figcaption>
        </figure>
      ),
    },
    {
      id: "agent",
      label: "An agent shops",
      content: (
        <figure className="mlp-shot mlp-shot-code">
          <pre aria-label="Example agent session">
            <code>{`you    "Find a coaster set I can personalize."
agent  search_products { query: "coaster set personalize" }
store  4 products
agent  get_customization_options { productId: "..." }
agent  add_to_cart { skuId: "...", quantity: 1 }
agent  start_checkout { email: "buyer@example.com" }
store  checkoutUrl: https://shop.example/checkout/abc123
you    open the link, confirm the address, pay on the store's own page`}</code>
          </pre>
          <figcaption>An example session over the store&rsquo;s MCP endpoint. The agent never sees card details.</figcaption>
        </figure>
      ),
    },
  ];

  const quickstartTabs = [
    { id: "run", label: "Run the samples", content: <Code text={QS_RUN} label="Copy commands" /> },
    { id: "scaffold", label: "Start your own store", content: <Code text={QS_SCAFFOLD} label="Copy commands" /> },
    { id: "mcp", label: "Connect an agent", content: <Code text={QS_MCP} label="Copy commands" /> },
  ];

  return (
    <>
      <JsonLd data={organizationJsonLd} />
      <JsonLd data={faqJsonLd} />
      <style>{PAGE_CSS}</style>

      <section className="mlp-hero">
        <div className="ml-shell mlp-hero-inner">
          <div className="mlp-hero-copy">
            <span className="ml-eyebrow mlp-eyebrow-dark">Free &middot; MIT &middot; Pre-1.0</span>
            <h1 className="mlp-hero-title">Commerce you own, not rent.</h1>
            <p className="mlp-hero-tagline">
              Mercatus Liber is a free, MIT-licensed, headless commerce framework: an open alternative to Shopify that
              you can run anywhere. Swap the database, CMS, payments or fulfillment without touching the rest, and let
              AI agents shop your store over MCP.
            </p>
            <div className="mlp-hero-actions">
              <a className="ml-btn mlp-btn-light" href="#quickstart">
                Quickstart
              </a>
              <a className="ml-btn mlp-btn-outline-light" href="#mlp-demos">
                Browse live demos
              </a>
              <a className="ml-btn mlp-btn-outline-light" href={REPO}>
                GitHub
              </a>
            </div>
            <div className="mlp-hero-cmd" aria-label="Quick install">
              <code>git clone {REPO.replace("https://", "")}.git</code>
              <CopyButton text={`git clone ${REPO}.git`} />
            </div>
          </div>
          <div className="mlp-hero-mark" aria-hidden="true">
            <img src="/logo-mark.svg" alt="" width={260} height={186} />
          </div>
        </div>
      </section>

      <div className="ml-shell">
        <section className="ml-section mlp-preview" aria-labelledby="preview-h">
          <div className="ml-section-head">
            <span className="ml-eyebrow">See it</span>
            <h2 id="preview-h">One framework, three ways in</h2>
            <p>The same interfaces serve the admin you click, the storefront shoppers use and the agents that shop for them.</p>
          </div>
          <LandingTabs tabs={previewTabs} label="Product previews" />
        </section>

        <section className="ml-section" aria-labelledby="cap-h">
          <div className="ml-section-head">
            <span className="ml-eyebrow">What you get</span>
            <h2 id="cap-h">The parts of a store, as separate packages</h2>
            <p>Use all of it or take one piece. Nothing assumes you adopted anything else.</p>
          </div>
          <ul className="ml-grid ml-grid-3 mlp-caps">
            {CAPABILITIES.map((c) => (
              <li key={c.title} className="ml-card mlp-cap">
                <h3>{c.title}</h3>
                <p>{c.body}</p>
              </li>
            ))}
          </ul>
          <p className="mlp-more">
            Plus a plugin event bus, a store API for outside apps, auto-update and a scaffolder.{" "}
            <a href="/architecture">See what runs on this deployment &rarr;</a>
          </p>
        </section>

        <section className="ml-section" aria-labelledby="how-h">
          <div className="ml-section-head">
            <span className="ml-eyebrow">How it works</span>
            <h2 id="how-h">One rule: no subsystem imports another&rsquo;s internals</h2>
            <p>
              Subsystems talk through shared core types and a typed event bus. Adapters implement a subsystem&rsquo;s
              interface for one provider. Replacing the payments or database adapter never touches catalog, cart or CMS code.
            </p>
          </div>
          <ol className="mlp-layers" aria-label="Architecture layers">
            {LAYERS.map((layer) => (
              <li key={layer.label} className="mlp-layer">
                <div className="mlp-layer-label">
                  <b>{layer.label}</b>
                  <span>{layer.note}</span>
                </div>
                <ul className="mlp-chips">
                  {layer.items.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>

        <section className="ml-section" id="quickstart" aria-labelledby="qs-h">
          <div className="ml-section-head">
            <span className="ml-eyebrow">Quickstart</span>
            <h2 id="qs-h">Running in a minute, no accounts needed</h2>
            <p>
              Needs Node 22.13+ and pnpm 11. With nothing configured the app runs on in-memory SQLite and reseeds on
              restart. Then open <code>http://localhost:3000/demo/print-shop</code>.
            </p>
          </div>
          <LandingTabs tabs={quickstartTabs} label="Quickstart" />
          <p className="mlp-more">
            Every setting is in the{" "}
            <a href={`${process.env.NEXT_PUBLIC_DOCS_URL ?? "https://mercatus-liber-docs.vercel.app"}/configuration`}>configuration reference</a>.
          </p>
        </section>

        <section className="ml-section mlp-demos" id="mlp-demos" aria-labelledby="demos-h">
          <div className="ml-section-head">
            <span className="ml-eyebrow">Live demos</span>
            <h2 id="demos-h">Three storefronts, one framework</h2>
            <p>Each runs on its own theme, catalog and CMS content, in sandbox payment mode, so no real charges happen.</p>
          </div>
          <div className="ml-grid ml-grid-3">
            {DEMO_SLUGS.map((slug) => {
              const demo = DEMO_REGISTRY[slug];
              return (
                <div key={slug} className="ml-card mlp-demo-card">
                  <a href={`/demo/${slug}`} className="mlp-demo-card-link">
                    <span className="mlp-demo-name">{demo.displayName}</span>
                    <p className="mlp-demo-desc">{demo.description}</p>
                    <span className="mlp-demo-cta">Visit store &rarr;</span>
                  </a>
                  <a href={STANDALONE_DEMO_URLS[slug]} className="mlp-demo-standalone-link" target="_blank" rel="noreferrer">
                    Open as its own standalone site &rarr;
                  </a>
                </div>
              );
            })}
          </div>
        </section>

        <section className="ml-section mlp-themes-teaser" aria-label="Themes">
          <div className="ml-card mlp-themes-card">
            <div>
              <span className="ml-eyebrow">10 theme bundles</span>
              <h2>Ten visual identities from one theming system</h2>
              <p>
                Each theme is a set of design tokens and page templates, from a warm editorial look to a bold maximalist
                grid to a precise datasheet layout. Preview one, then apply it to any demo store.
              </p>
            </div>
            <a className="ml-btn ml-btn-primary" href="/themes">
              Open the theme gallery &rarr;
            </a>
          </div>
        </section>

        <section className="ml-section mlp-faq" aria-labelledby="faq-h">
          <div className="ml-section-head">
            <span className="ml-eyebrow">FAQ</span>
            <h2 id="faq-h">Questions people ask first</h2>
          </div>
          <div className="mlp-faq-list">
            {FAQ.map((f, i) => (
              <details key={f.q} className="mlp-faq-item" open={i === 0}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

const PAGE_CSS = `
  .mlp-hero { background: #1a1a1d; color: #f3f3f1; background-image: radial-gradient(900px 420px at 12% 0%, rgba(111,98,221,.32), transparent 60%); }
  .mlp-hero-inner { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); align-items: center; gap: 40px; padding-top: 72px; padding-bottom: 72px; }
  .mlp-eyebrow-dark { background: rgba(255,255,255,.1); color: #d9d6f7; }
  .mlp-hero-title { font-size: clamp(2.2rem, 1.2rem + 3.6vw, 3.6rem); line-height: 1.05; margin: 0 0 18px; color: #fff; letter-spacing: -0.02em; }
  .mlp-hero-tagline { font-size: 1.12rem; line-height: 1.6; color: #d9d9dd; max-width: 56ch; margin-bottom: 26px; }
  .mlp-hero-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 22px; }
  .mlp-btn-light { background: #fff; color: #1a1a1d; }
  .mlp-btn-light:hover { transform: translateY(-1px); box-shadow: 0 8px 22px rgba(0,0,0,.35); }
  .mlp-btn-outline-light { background: transparent; color: #fff; border-color: rgba(255,255,255,.45); }
  .mlp-btn-outline-light:hover { border-color: #fff; background: rgba(255,255,255,.08); }
  .mlp-hero-cmd { display: inline-flex; align-items: center; gap: 12px; max-width: 100%; padding: 8px 8px 8px 14px; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.16); border-radius: 8px; }
  .mlp-hero-copy { min-width: 0; }
  .mlp-hero-cmd code { min-width: 0; background: none; color: #f3f3f1; padding: 0; font-size: .88rem; overflow-x: auto; white-space: nowrap; }
  .mlp-hero-mark { display: flex; justify-content: center; }
  .mlp-hero-mark img { width: min(100%, 300px); height: auto; padding: 28px; background: #f3f3f1; border-radius: 24px; box-shadow: 0 24px 60px rgba(0,0,0,.45); }

  .mlc-copy { font: inherit; font-size: .8rem; font-weight: 600; padding: 6px 12px; min-height: 32px; color: #fff; background: #4338a0; border: 1px solid #4338a0; border-radius: 6px; cursor: pointer; transition: transform 120ms ease, filter 120ms ease; white-space: nowrap; }
  .mlc-copy:hover { filter: brightness(1.12); }
  .mlc-copy:active { transform: scale(.96); }
  .mlc-copy:focus-visible, .mlt-tab:focus-visible, .mlp-faq-item summary:focus-visible, .ml-btn:focus-visible, .ml-nav a:focus-visible, .ml-wordmark:focus-visible, .mlp-demo-card a:focus-visible, .ml-footer a:focus-visible { outline: 3px solid #6f62dd; outline-offset: 2px; border-radius: 6px; }

  .mlt-list { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 16px; }
  .mlt-tab { font: inherit; font-size: .92rem; font-weight: 600; padding: 9px 16px; min-height: 40px; border-radius: 999px; border: 1px solid var(--ml-border); background: var(--ml-bg-alt); color: var(--ml-ink-soft); cursor: pointer; transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, transform 120ms ease; }
  .mlt-tab:hover { border-color: var(--ml-primary); color: var(--ml-primary); }
  .mlt-tab:active { transform: scale(.97); }
  .mlt-tab[aria-selected="true"] { background: var(--ml-primary); border-color: var(--ml-primary); color: #fff; }
  .mlt-panel[hidden] { display: none; }

  .mlp-shot { margin: 0; background: var(--ml-bg-alt); border: 1px solid var(--ml-border); border-radius: var(--ml-radius); box-shadow: var(--ml-shadow); overflow: hidden; }
  .mlp-shot-scroll { overflow-x: auto; }
  .mlp-shot img { display: block; width: 100%; height: auto; }
  @media (max-width: 720px) { .mlp-shot-scroll img { width: 760px; max-width: none; } }
  .mlp-shot figcaption { padding: 12px 18px; font-size: .9rem; color: var(--ml-ink-soft); border-top: 1px solid var(--ml-border); }
  .mlp-shot-code pre { margin: 0; padding: 24px; background: #1a1a1d; color: #f3f3f1; overflow-x: auto; font-size: .88rem; line-height: 1.7; }
  .mlp-shot-code code { background: none; color: inherit; padding: 0; }

  .mlp-caps { list-style: none; padding: 0; margin: 0; }
  .mlp-cap { padding: 22px; transition: transform 160ms ease, box-shadow 160ms ease; }
  .mlp-cap:hover { transform: translateY(-3px); box-shadow: 0 2px 4px rgba(26,26,29,.06), 0 16px 32px rgba(26,26,29,.1); }
  .mlp-cap h3 { font-size: 1.05rem; margin-bottom: 8px; }
  .mlp-cap p { margin: 0; font-size: .95rem; }
  .mlp-more { margin-top: 22px; font-size: .95rem; }
  .mlp-more a { color: var(--ml-primary); font-weight: 600; }

  .mlp-layers { list-style: none; margin: 0; padding: 0; display: grid; gap: 28px; }
  .mlp-layer { position: relative; display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 20px; align-items: center; padding: 20px 22px; background: var(--ml-bg-alt); border: 1px solid var(--ml-border); border-radius: var(--ml-radius); }
  .mlp-layer:not(:last-child)::after { content: "\\2193  typed interfaces"; position: absolute; left: 22px; bottom: -26px; font-family: var(--ml-font-mono); font-size: .74rem; color: var(--ml-ink-faint); }
  .mlp-layer-label b { display: block; font-size: 1.02rem; }
  .mlp-layer-label span { display: block; font-size: .85rem; color: var(--ml-ink-faint); }
  .mlp-chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
  .mlp-chips li { font-family: var(--ml-font-mono); font-size: .8rem; padding: 6px 12px; border-radius: 6px; background: var(--ml-primary-soft); color: #2f2680; border: 1px solid #d8d4f0; }

  .mlp-code { position: relative; background: #1a1a1d; border-radius: var(--ml-radius); }
  .mlp-code .mlc-copy { position: absolute; top: 10px; right: 10px; }
  .mlp-code pre { margin: 0; padding: 22px 110px 22px 22px; overflow-x: auto; white-space: pre-wrap; overflow-wrap: anywhere; color: #f3f3f1; font-size: .88rem; line-height: 1.7; }
  .mlp-code code { background: none; color: inherit; padding: 0; }

  .mlp-demo-card { display: flex; flex-direction: column; padding: 0; overflow: hidden; transition: transform 160ms ease, box-shadow 160ms ease; }
  .mlp-demo-card:hover { transform: translateY(-3px); box-shadow: 0 2px 4px rgba(26,26,29,.06), 0 16px 32px rgba(26,26,29,.1); }
  .mlp-demo-card-link { display: block; padding: 24px 24px 12px; text-decoration: none; flex: 1; }
  .mlp-demo-name { display: block; font-weight: 700; font-size: 1.1rem; margin-bottom: 8px; color: var(--ml-ink); }
  .mlp-demo-desc { font-size: .92rem; margin-bottom: 14px; }
  .mlp-demo-cta { color: var(--ml-primary); font-weight: 600; font-size: .92rem; }
  .mlp-demo-standalone-link { display: block; padding: 12px 24px; border-top: 1px solid var(--ml-border); font-size: .85rem; color: var(--ml-ink-soft); text-decoration: none; }
  .mlp-demo-standalone-link:hover { color: var(--ml-primary); }

  .mlp-themes-card { display: flex; align-items: center; justify-content: space-between; gap: 32px; background: linear-gradient(120deg, #ebe9f6, #f3e8e7); }
  .mlp-themes-card h2 { font-size: 1.5rem; max-width: 24ch; }
  .mlp-themes-card p { max-width: 52ch; margin: 0; }
  .mlp-themes-card .ml-eyebrow { background: #fff; }

  .mlp-faq-list { display: grid; gap: 10px; max-width: 820px; }
  .mlp-faq-item { background: var(--ml-bg-alt); border: 1px solid var(--ml-border); border-radius: var(--ml-radius); padding: 0 20px; transition: border-color 140ms ease; }
  .mlp-faq-item[open] { border-color: #b9b3e6; }
  .mlp-faq-item summary { cursor: pointer; list-style: none; padding: 16px 0; font-weight: 600; display: flex; justify-content: space-between; gap: 12px; min-height: 48px; }
  .mlp-faq-item summary::-webkit-details-marker { display: none; }
  .mlp-faq-item summary::after { content: "+"; font-family: var(--ml-font-mono); color: var(--ml-ink-soft); }
  .mlp-faq-item[open] summary::after { content: "\\2212"; }
  .mlp-faq-item p { padding-bottom: 16px; margin: 0; }

  @media (prefers-reduced-motion: no-preference) {
    .mlp-hero-copy > * { animation: mlp-rise 560ms cubic-bezier(.2,.7,.2,1) both; }
    .mlp-hero-copy > *:nth-child(2) { animation-delay: 60ms; } .mlp-hero-copy > *:nth-child(3) { animation-delay: 120ms; }
    .mlp-hero-copy > *:nth-child(4) { animation-delay: 180ms; } .mlp-hero-copy > *:nth-child(5) { animation-delay: 240ms; }
    .mlp-hero-mark img { animation: mlp-pop 700ms cubic-bezier(.2,.8,.2,1) 120ms both; }
    .mlt-panel:not([hidden]) { animation: mlp-fade 260ms ease both; }
    @keyframes mlp-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
    @keyframes mlp-pop { from { opacity: 0; transform: scale(.9) rotate(-2deg); } to { opacity: 1; transform: none; } }
    @keyframes mlp-fade { from { opacity: 0; } to { opacity: 1; } }
  }

  @media (max-width: 860px) {
    .mlp-hero-inner { grid-template-columns: minmax(0, 1fr); padding-top: 48px; padding-bottom: 48px; }
    .mlp-hero-mark { order: -1; justify-content: flex-start; }
    .mlp-hero-mark img { width: 140px; padding: 16px; border-radius: 16px; }
    .mlp-layer { grid-template-columns: 1fr; gap: 10px; }
    .mlp-themes-card { flex-direction: column; align-items: flex-start; }
  }
  @media (max-width: 620px) {
    .mlp-code pre { padding-right: 22px; padding-top: 52px; }
    .mlp-hero-cmd code { font-size: .78rem; white-space: pre-wrap; overflow-wrap: anywhere; overflow-x: visible; }
    .mlp-hero-cmd { align-items: flex-start; }
  }

  @media (prefers-color-scheme: dark) {
    .mlt-tab[aria-selected="true"] { color: var(--ml-primary-ink); }
    .mlp-hero-mark img { background: #e9e1d2; }
    .mlp-chips li { color: #d9d6f7; border-color: #4a4580; }
    .mlp-themes-card { background: linear-gradient(120deg, #26233f, #31242a); }
    .mlp-themes-card .ml-eyebrow { background: #1f1f24; }
    .mlp-faq-item[open] { border-color: #5b4fd1; }
    .mlp-cap:hover, .mlp-demo-card:hover { box-shadow: 0 2px 4px rgba(0,0,0,.4), 0 16px 32px rgba(0,0,0,.4); }
  }
`;
