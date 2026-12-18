<img src="docs/assets/logo.png" alt="Mercatus Liber -- free market, free software" width="320">

[![CI](https://img.shields.io/github/actions/workflow/status/mdostal/mercatus-liber/ci.yml?branch=master&label=CI)](https://github.com/mdostal/mercatus-liber/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/mdostal/mercatus-liber?label=release)](https://github.com/mdostal/mercatus-liber/releases)
[![Sample stores](https://img.shields.io/github/actions/workflow/status/mdostal/mercatus-liber/sample-health.yml?branch=master&label=sample%20stores)](https://github.com/mdostal/mercatus-liber/actions/workflows/sample-health.yml)
[![License: MIT](https://img.shields.io/github/license/mdostal/mercatus-liber)](LICENSE)

# Mercatus Liber

**A free, MIT-licensed, headless commerce framework: an open alternative to Shopify that you
own and can run anywhere.**

No per-transaction cut, no app-store tax, no required vendor. Every subsystem is its own
package behind a narrow interface, so you can swap the database, CMS, payments, auth, or
fulfillment provider without touching the rest. Everything a person can do in the admin, an AI
agent can do through the same interfaces over MCP.

[Live demo](https://commerce.mdostal.com) · [Docs](https://mercatus-liber-docs.vercel.app) ·
[What's new](https://mercatus-liber-docs.vercel.app/whats-new) ·
[Wiki](https://github.com/mdostal/mercatus-liber/wiki) · [Vision and roadmap](VISION.md) ·
[Contributing](CONTRIBUTING.md) · [More tools at tools.mdostal.com](https://tools.mdostal.com)

![The Mercatus Liber admin dashboard: a sidebar of sections, store counters and cards for catalog, orders, promotions and settings](docs/assets/screenshot-admin.png)

<sub>The framework's admin, running on a sample store's fictional data. Everything in it is also available to AI agents over MCP.</sub>

> **Status: pre-1.0, not yet on npm.** The packages run in production on the demo stores below
> and on a real store ([shop.mdostal.com](https://shop.mdostal.com)). You consume them from this
> monorepo, or from the packed builds attached to each
> [release](https://github.com/mdostal/mercatus-liber/releases) (latest: v0.58.0). npm
> publishing comes later. Expect breaking changes between versions; see
> [CHANGELOG.md](CHANGELOG.md).

## See it running

Three sample stores, all built from the same open-source app
([`apps/reference-storefront`](apps/reference-storefront)). They are meant to be read and
copied: each one is a public example of building a storefront on the framework. Each store has
its own site (standalone), and all three also run side by side on the shared demo, which adds
the framework's landing page and architecture tour.

| Store | What it is | Theme | Backend | Links |
|---|---|---|---|---|
| The Print Shop | Embroidery and custom prints | `editorial` | Postgres | [standalone](https://mercatus-liber-print-shop.vercel.app) · [shared](https://commerce.mdostal.com/demo/print-shop) |
| Northline Home Tech | Smart-home installer with service-area pages | `northline` | Postgres | [standalone](https://mercatus-liber-northline.vercel.app) · [shared](https://commerce.mdostal.com/demo/northline) |
| Broadleaf & Co. | Artisan and handmade goods | `vibrant` | Convex | [standalone](https://mercatus-liber-broadleaf.vercel.app) · [shared](https://commerce.mdostal.com/demo/broadleaf) |

The demos run in sandbox payment mode, so no real charges happen. A scheduled check
([`sample-health.yml`](.github/workflows/sample-health.yml)) requests every store's pages every
6 hours and opens a `sample-down` issue if one stops answering. Details:
[sample stores](apps/docs/content-src/sample-stores.md).

## Quick start

Requires Node 22.13 or newer and pnpm 11 (`corepack enable` picks up the pinned version).

```bash
git clone https://github.com/mdostal/mercatus-liber.git
cd mercatus-liber
pnpm install
pnpm turbo run build --filter=@mercatus-liber/reference-storefront^...
pnpm --filter @mercatus-liber/reference-storefront dev
```

Then open <http://localhost:3000/demo/print-shop>. No accounts or environment variables are
needed: with nothing configured, the app runs on in-memory SQLite and reseeds on restart.
Set `DATABASE_URL` or `SQLITE_FILE_PATH` to persist the catalog. Every variable is listed in
the [configuration reference](apps/docs/content-src/configuration.md).

To start your own store, use the scaffolder:
[`packages/create-store`](packages/create-store/README.md).

## What's in the box

**Commerce core:** catalog with multi-axis variants, a marketing catalog kept separate from the
sales catalog, search, product pages, long-lived cart, checkout and orders, customer accounts,
inventory.

**Merchandising and content:** per-page CMS (no forced whole-site theme), 10 theme bundles,
promotions, bundles, recommendations, advertising, reviews, storefront views, service-area
pages, community goals, and made-to-order customization with an admin-defined pricing engine.
Scheduled lines (limited-time sales catalogs with their own landing pages, countdowns and
promotions), sale windows on any product, and products made to the buyer's own measurements.

**Checkout:** Stripe-hosted checkout with address collection, cart-wide and product discounts,
abandoned-checkout recovery links with consent-aware reminders, and a per-store card statement
name.

**Operations:** role-based admin auth, fulfillment, shipping, webhooks, accounting sync,
analytics, internal BI, a store scaffolder, auto-update, and a Shopify migration tool. A Printful
catalog browser (browse every product, place art, generate mockups, publish), versioned print
art, and reusable admin components ([`packages/admin-ui`](packages/admin-ui/README.md)).

**Outside apps:** a key-authenticated store API and typed client, so apps such as flayr can import the catalog and run promotions ([`packages/store-api`](packages/store-api/README.md), [flayr plan](docs/integrations/flayr.md)).

**AI access:** agent-ready by default. Every store has a public MCP endpoint, `llms.txt` and an
MCP server card, so any AI agent can find it, browse it, fill a cart and hand the person a
checkout link ([`packages/agent-commerce`](packages/agent-commerce/README.md); turn it off with
`AGENT_ACCESS=off`). Operators get an admin MCP server and tool catalog calling the same subsystem
interfaces as the admin ([`packages/ai-interface`](packages/ai-interface/README.md)).

## Adapters

An adapter implements a subsystem's interface for one provider. "Live" means running on the demo
stores. "Unverified" means built and unit-tested against the provider's documented API, but
never run against a real account.

| Area | Adapter | State |
|---|---|---|
| Database | `adapter-sqlite` | Local and zero-config default |
| Database | `adapter-postgres`, `adapter-postgres-inventory` | Live |
| Database | `adapter-convex` | Live |
| Database | `adapter-mongodb` | Built and tested, not live |
| Commerce backend | `adapter-shopify` | Unverified; available through `create-store`, not used by the demos |
| CMS | `adapter-sanity` | Live |
| Admin auth | `adapter-clerk` | Live |
| Payments | Stripe (in `payments`) | Live in sandbox mode |
| Payments | `adapter-paypal` | Unverified |
| Print on demand | `adapter-printful` | Catalog, art placement and mockups run against Printful's API with a real token; no live order placed yet |
| Print on demand | `adapter-printify` | Unverified; activates when credentials are set |
| 3D print on demand | `adapter-slant3d`, `adapter-3dapi`, `adapter-x3d` (multicolour), `adapter-simplyprint` (the store's own printers, queued through SimplyPrint) | Unverified; activates when credentials are set. See `docs/integrations/3d-print-on-demand.md` |
| Shipping | `adapter-shippo` | Rates, label and void verified against Shippo's API in test mode; not with a live token |
| Shipping | `adapter-shipstation` | Unverified |
| Images | `adapter-cloudinary` | Unverified |
| Accounting | `adapter-quickbooks` | Unverified |
| Analytics | PostHog (in `analytics`) | Live |
| Analytics | GA4 (in `analytics`) | Unverified |

Database support is not uniform yet. Postgres covers nearly every commerce subsystem, while Convex,
MongoDB, and SQLite mainly cover the catalog and customization. The
[integrations catalog](apps/docs/content-src/integrations.md) has per-adapter detail and the
environment variables for each.

**Leaving Shopify:** [`migrate-shopify`](packages/migrate-shopify/README.md) reads a store once
and writes it into native persistence, with a dry-run default. It covers products, collections,
and inventory, but not orders, customers, or images yet. `adapter-shopify` is the other route: it
keeps Shopify as the backend.

## Build on it

**Write a plugin** for anything that should react to commerce events. A plugin gets the event bus
and nothing else:

```ts
import type { Plugin } from "@mercatus-liber/plugins";

export const orderLogger: Plugin = {
  name: "order-logger",
  init({ events }) {
    events.subscribe<{ orderId: string }>("checkout.order.placed", async ({ orderId }) => {
      console.log(`order placed: ${orderId}`);
    });
  },
};
```

**Write an adapter** to connect a new provider: implement the subsystem's interface in a new
`packages/adapter-*` package. See [the adapter pattern](CONTRIBUTING.md#the-adapter-pattern--how-most-contributions-are-shaped).

**Looking for something to build?** Wishlists, gift cards, subscriptions, returns, marketplace
sync, and more are listed in [VISION.md's community frontier](VISION.md#wanted-not-started--the-community-plugin-frontier).

## UI: how it's organized

| Layer | Where | State |
|---|---|---|
| Sample stores | `apps/reference-storefront` | Live, public, and meant to be copied |
| Theme tokens and bundles | `packages/theming` | Live, 10 bundles |
| Other storefront components | `apps/reference-storefront/components` | Live, but navigation, home, category, and CMS components are still inside the app |
| Common components | `packages/storefront-ui` | Partial: cart and product page templates, plus the customizer and price breakdown, live on The Print Shop's [dad cap](https://commerce.mdostal.com/demo/print-shop/products/embroidered-dad-cap) |
| Customizer Web Component | `packages/customization-ui` | Framework-free, but still on hex colors and not used by a sample store |
| Default UI | Not built | Planned: move the remaining app components into `storefront-ui` as a default storefront |

## What's being worked on

- **Customization:** a quote flow for request-only options; see its
  [known limitations](packages/customization/README.md#known-limitations).
- **UI:** moving the rest of the app's components into `storefront-ui` as a default UI.
- **Docs and samples:** keeping the docs site and the standalone sample stores deploying from
  master; a [scheduled check](.github/workflows/sample-health.yml) watches the samples.
- **Release:** npm publishing, after dogfooding on a real store.

## How it's built

```
packages/    60 packages: core types, one package per subsystem, one per adapter
apps/
  reference-storefront/   the sample stores (Next.js)
  docs/                   the docs site (Nextra)
docs/        architecture and one reference doc per subsystem
```

One rule holds it together: **no subsystem imports another subsystem's internals.** They share
core types, adapter interfaces, and a typed event bus. If replacing subsystem A means changing
code inside subsystem B, that's a bug. `apps/reference-storefront/lib/services.ts` is where
concrete adapters get chosen. Read more in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Documentation

- [What's new](apps/docs/content-src/whats-new.md) in the latest release
- [Getting started](apps/docs/content-src/getting-started.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Subsystem reference](docs/subsystems/) (29 docs)
- [Configuration reference](apps/docs/content-src/configuration.md)
- [Integrations catalog](apps/docs/content-src/integrations.md)
- Each package's own `README.md`, also on the docs site under [Packages](https://mercatus-liber-docs.vercel.app/packages)

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Please report
security problems as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
