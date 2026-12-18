import type { ReactNode } from 'react'

const REPO = 'https://github.com/mdostal/mercatus-liber'

/** Home page hero: logo mark, one-line value proposition, three ways in. */
export function Hero() {
  return (
    <section className="mlh-hero" aria-labelledby="mlh-hero-title">
      <div className="mlh-hero-copy">
        <p className="mlh-eyebrow">Documentation &middot; MIT &middot; Pre-1.0</p>
        <h1 id="mlh-hero-title">Mercatus Liber</h1>
        <p className="mlh-lede">
          A free, MIT-licensed, headless commerce framework: an open alternative to Shopify that you own and can run
          anywhere. These docs cover how it works and how to run a store on it.
        </p>
        <div className="mlh-actions">
          <a className="mlh-btn mlh-btn-primary" href="/getting-started">
            Get started
          </a>
          <a className="mlh-btn" href="/agent-ready-stores">
            Agent-ready stores
          </a>
          <a className="mlh-btn" href={REPO}>
            GitHub
          </a>
        </div>
      </div>
      <img className="mlh-mark" src="/logo-mark.svg" alt="" width={220} height={157} />
    </section>
  )
}

export interface Feature {
  title: string
  body: string
  href?: string
}

/** A responsive grid of short feature cards. */
export function FeatureGrid({ items }: { items: Feature[] }) {
  return (
    <ul className="mlh-grid">
      {items.map((f) => (
        <li key={f.title} className="mlh-card">
          <h3>{f.href ? <a href={f.href}>{f.title}</a> : f.title}</h3>
          <p>{f.body}</p>
        </li>
      ))}
    </ul>
  )
}

const LAYERS: Array<{ label: string; note: string; items: string[] }> = [
  { label: 'Surfaces', note: 'people and agents', items: ['Storefront', 'Admin', 'AI agents over MCP', 'Store API'] },
  {
    label: 'Subsystems',
    note: 'one package each, typed interfaces only',
    items: ['Catalog', 'Cart', 'Checkout & orders', 'CMS', 'Promotions', 'Inventory', 'Shipping', 'Fulfillment', 'Analytics']
  },
  {
    label: 'Adapters',
    note: 'swap one, touch nothing else',
    items: ['Postgres', 'Convex', 'SQLite', 'Stripe', 'Sanity', 'Clerk', 'Shippo', 'Printful', 'PostHog']
  }
]

/** The three-layer architecture as a plain, accessible list. */
export function Layers(): ReactNode {
  return (
    <ol className="mlh-layers" aria-label="Architecture layers">
      {LAYERS.map((layer) => (
        <li key={layer.label} className="mlh-layer">
          <div>
            <b>{layer.label}</b>
            <span>{layer.note}</span>
          </div>
          <ul>
            {layer.items.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  )
}
