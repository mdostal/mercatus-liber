# Configuration

Every environment variable the reference storefront reads, plus the keep-alive job's secrets. Nothing here is required to run locally.

Every one has a documented fallback, but real deployments need the identity-provider and payment
keys to get real behavior instead of a local stand-in.

**Admin authentication** (subsystem 21, `@mercatus-liber/admin-auth` + `@mercatus-liber/adapter-clerk`):
- `CLERK_SECRET_KEY` — Clerk's Backend API secret key. This is the single signal the app uses to
  decide whether Clerk is configured at all: when set, `/admin` is gated by real Clerk
  authentication (`middleware.ts`) and the real `createClerkAdminAuthAdapter()` is wired in
  (`lib/services.ts`); when unset, Clerk's middleware/provider are skipped entirely and the app
  falls back to the zero-infra `createDefaultAdminAuthAdapter()` dev adapter.
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` — Clerk's publishable key identifying the Clerk instance,
  required alongside `CLERK_SECRET_KEY`. **Corrected 2026-09-22, real-provider-verification
  (epic 56):** an earlier version of this doc claimed a separate, non-`NEXT_PUBLIC_`-prefixed
  `CLERK_PUBLISHABLE_KEY` was what the server-side SDK (`clerkMiddleware()`, `<ClerkProvider>`)
  reads. That was wrong — confirmed by reading `@clerk/nextjs@7.9.1`'s own published source
  (`server/constants.js`): `PUBLISHABLE_KEY` is read exclusively from
  `process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, both server- and client-side. There is no
  separate `CLERK_PUBLISHABLE_KEY` this SDK version ever reads, anywhere. Setting the
  non-`NEXT_PUBLIC_` name instead (as this doc previously instructed) leaves the real variable
  unset, and `clerkMiddleware()` throws `MissingPublishableKeyError` on every request its broad
  route matcher covers — i.e. nearly the whole site returns 500, not just `/admin` — reproduced
  live against a real Clerk test-mode key during this fix. See
  `packages/adapter-clerk/README.md` for the full writeup, including the separate, expected
  Clerk-SDK behavior (not a bug) where an unauthenticated non-browser request to `/admin` — e.g.
  a bare `curl` with no `Accept: text/html`/`Sec-Fetch-Dest` headers — gets a genuine 404
  instead of a sign-in redirect.
- `ADMIN_OPEN_VIEWER` — set to `on` only on a public demo. With Clerk, a signed-in account that
  has no admin role (`publicMetadata.role`) gets **no** admin access by default; with this on, it
  can browse the admin read-only, and buyers' names and addresses stay hidden from it. Unset on any
  real store, and set the Clerk instance's sign-up mode to Restricted unless you want public sign-up.
- `ADMIN_DEV_PASSWORD` — **local-development-only fallback, never a real security boundary.**
  Gates the dev-default admin adapter's single shared session cookie (see
  `packages/admin-auth/src/default-adapter.ts`): whatever value this is set to must match the
  cookie value for a session to resolve, and it always resolves to a single synthetic "owner"
  identity. No per-user sessions, no expiry, no CSRF protection, no rate limiting. Unset means
  no dev session can ever authenticate. Not used at all once `CLERK_SECRET_KEY` is set.

**Payments** (predates this epic):
- `STRIPE_SECRET_KEY` — Stripe's secret API key. Without it, `lib/services.ts` still constructs
  the payments adapter (`createLazyStripeAdapter`), but it defers building the real Stripe
  client until a payment method is actually called — so every page except checkout keeps
  working, and checkout itself fails loudly only when actually exercised.
- `STRIPE_WEBHOOK_SECRET` — Stripe's webhook signing secret, used to verify incoming webhook
  events. Same empty-string fallback as `STRIPE_SECRET_KEY` above.

**Analytics** (predates this epic):
- `POSTHOG_API_KEY` — PostHog project API key, read server-side. When set, `lib/services.ts`
  wires the real `createPostHogAdapter()`; when unset, it falls back to a deliberately valid,
  fully-functional `createNoopAdapter()` (not an error state).
- `POSTHOG_HOST` — optional PostHog host override, only meaningful alongside `POSTHOG_API_KEY`.
- `NEXT_PUBLIC_POSTHOG_KEY` — PostHog project API key read client-side
  (`lib/analytics-client.ts`), for browser-only interaction/impression events. Without it,
  `trackEvent()` is a safe no-op that never touches the network.
- `NEXT_PUBLIC_POSTHOG_HOST` — optional client-side PostHog host override; falls back to
  `https://us.i.posthog.com` when unset.

**Content (CMS)** (`@mercatus-liber/cms` + `@mercatus-liber/adapter-sanity`):
- `SANITY_PROJECT_ID` — Sanity project ID. This is the single signal `lib/services.ts` uses to
  decide whether Sanity is configured at all: when set, the real `createSanityAdapter()` is
  wired in as the CMS's persistence; when unset, the app falls back to the zero-infra
  `createInMemoryCmsAdapter()` -- no external CMS required to run this app locally.
- `SANITY_DATASET` — optional, defaults to `"production"` (Sanity's own conventional dataset
  name) when unset. Only meaningful alongside `SANITY_PROJECT_ID`.
- `SANITY_TOKEN` — Sanity API token used to authenticate reads/writes against the configured
  project and dataset. Falls back to an empty string when unset, same posture as the Stripe
  keys above; only meaningful alongside `SANITY_PROJECT_ID`.

**AI content copilot** (`apps/reference-storefront/lib/copilot/`, `/admin/copilot`):
- `ANTHROPIC_API_KEY` — a real Anthropic API key. This is the single signal
  `lib/copilot-runtime.ts`'s `isCopilotConfigured()` checks: when set, `/admin/copilot` runs the
  real tool-calling loop against the live Anthropic API; when unset, the page renders an honest
  "AI copilot is not configured for this environment" message instead of a broken or fake UI.
  **Deliberately never set on `commerce.mdostal.com` (the shared public demo), and this is not an
  oversight to "fix" — it's the intended, permanent posture.** A public demo with a shared
  Anthropic key would let any anonymous visitor burn real API spend on the site owner's account;
  the copilot's backend, UI, permission gating, and tests are all fully real and shippable without
  it (see `.pHive/epics/sanity-challenge-commerce-copilot/docs/design-discussion.md`). If you're
  running this framework yourself (locally, or your own deployment) and want to actually try the
  copilot, set this to your own key in your own `.env.local`/hosting environment — never the
  shared public one.
- `SANITY_CONTEXT_ORG_ID` / `SANITY_CONTEXT_ENDPOINT_NAME` — optional, only meaningful alongside
  `SANITY_TOKEN` (see Content (CMS) above): a Sanity Context MCP org-scoped token and endpoint
  name for the copilot's Sanity Context (Knowledge Base) search tool. Same "bring your own
  credential" posture as `ANTHROPIC_API_KEY` above — never set on the shared public demo.

**Persistence (catalog)** (`@mercatus-liber/adapter-sqlite` + `@mercatus-liber/adapter-postgres`):
- `DATABASE_URL` — a Postgres connection string. This is the highest-priority signal
  `lib/services.ts` uses to decide catalog persistence: when set, a real `createPostgresAdapter()`
  is wired in, backed by a `pg` `Pool` connected to this string; when unset, the app falls back to
  checking `SQLITE_FILE_PATH` next.
- `SQLITE_FILE_PATH` — a filesystem path for a durable, file-backed SQLite database. Only
  consulted when `DATABASE_URL` is unset. When set, `lib/services.ts` wires in
  `createSqliteAdapter(path)` against that real file (`journal_mode = WAL`, durable across
  restarts) instead of the zero-infra default; when both this and `DATABASE_URL` are unset, the
  app falls back to `createSqliteAdapter(":memory:")` — no setup required to run locally, but
  catalog data resets on every restart. A file-backed database at this path can be backed up and
  restored with `packages/adapter-sqlite`'s own CLI — see that package's README and
  [`apps/docs/content-src/deep-dive/adapters-and-portability.md`](apps/docs/content-src/deep-dive/adapters-and-portability.md#backup-and-restore).

**Demo content**:
- Demo selection is routed, not env-var-driven — `apps/reference-storefront/lib/demos.ts`'s
  `DEMO_REGISTRY` holds three real public demo stores, each picked live via the
  `/demo/[demoSlug]/...` route param (see `.pHive/epics/commerce-landing-and-demo-routing/docs/design-discussion.md`
  §3; this replaced an earlier `DEMO_BRAND` env var, no longer read anywhere): `print-shop`
  ("The Print Shop", embroidery/custom prints, opens on the `editorial` theme by default),
  `northline` ("Northline Home Tech", a smart-home installer, opens on the `northline` theme by
  default), and `broadleaf` ("Broadleaf & Co.", an eclectic artisan/handmade-goods shop across
  Plants, Ceramics & Planters, Textiles & Fiber Arts, and Paper & Ephemera, opens on the
  `vibrant` theme by default).

**Docs site link**:
- `NEXT_PUBLIC_DOCS_URL` — the public URL of the deployed `apps/docs` documentation site,
  read client-side by the framework landing page's "Docs" link
  (`app/(landing)/layout.tsx`). Unset falls back to a clearly-labeled placeholder URL rather
  than a broken bare `/docs` link — the docs site's real, deployed public domain is an
  operational decision (DNS/domain binding, Vercel project creation) outside this repo's
  scope, not something to hardcode as a guess.

**SEO canonical URLs** (epic 45, `seo-01-dynamic-metadata-and-canonical`):
- `NEXT_PUBLIC_SITE_URL` — `NEXT_PUBLIC_DOCS_URL`'s sibling for `apps/reference-storefront`
  itself: the real deployed base URL (`commerce.mdostal.com` per
  `.pHive/epics/commerce-landing-and-demo-routing/docs/design-discussion.md`) used to build
  every page's real absolute `<link rel="canonical">` URL (`lib/site-url.ts`). Unlike
  `NEXT_PUBLIC_DOCS_URL`'s decorative placeholder, canonical tags need to actually resolve in
  local dev too, so unset falls back to `http://localhost:3000` rather than a placeholder.

**Delivery tracking** (subsystem 29, `docs/subsystems/29-delivery-tracking.md`):
- `SHIPPO_API_TOKEN` — also makes Shippo a tracking source (USPS, UPS, FedEx, DHL). Numbers for
  labels not bought on Shippo are billed per tracking number by Shippo.
- `UPS_CLIENT_ID`, `UPS_CLIENT_SECRET` — a UPS developer app with the Tracking API. Makes UPS the
  tracking source for UPS parcels (including Mail Innovations), with drop-off location and
  delivery photo when UPS has them. Without either, shipments are stored but not tracked.

## Agent access

Every store is agent-ready by default ([Agent-ready stores](/agent-ready-stores)).

- `AGENT_ACCESS` (optional): `off` (or `false`, `0`, `no`, `disabled`) turns off everything
  agents use: the public MCP endpoint, `llms.txt`, the MCP Server Card, the product feed, and UCP
  and ACP checkout sessions. Unset means on. On Vercel, redeploy for a change to apply.
- `ACP_API_KEYS` (optional, secret): comma-separated keys issued to agent platforms for ACP
  checkout. ACP is off until at least one is set. Keep them in the deployment's secret
  environment, never in code.

## Keep-alive job (GitHub Actions)
free-tier-resilience-and-keepalive epic (fr-03): `.github/workflows/keepalive.yml` runs daily
(06:00 UTC cron, plus manual `workflow_dispatch`) to ping — and, if needed, attempt a real
Management API resume against — the one free backend actually live-wired to a public demo today:
Supabase Postgres (print-shop and northline both share `DATABASE_URL`; Broadleaf & Co. runs on
Convex, which has no comparable pause/resume concept; MongoDB Atlas isn't wired into any live
demo right now, so it's deliberately not pinged — see the workflow file's own header comment for
the researched Atlas-specific pause/resume semantics if that ever changes). This is a **separate**
set of credentials from the app's own `DATABASE_URL` above — GitHub Actions cannot read Vercel's
environment variables, so these must be added by hand as their own repository secrets (GitHub repo
→ Settings → Secrets and variables → Actions → New repository secret):

- `SUPABASE_DATABASE_URL` — the same Supavisor pooler connection string as production's
  `DATABASE_URL` (Supabase dashboard → Project Settings → Database → Connection string → URI,
  transaction-pooler/`:6543` form). Required for the job to do anything at all — without it the
  job can't even ping.
- `SUPABASE_ACCESS_TOKEN` — a Supabase account Personal Access Token
  ([supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens)) with
  the `projects:write` scope (`project_admin_write` fine-grained permission), used only to call the
  real Management API restore endpoint (`POST /v1/projects/{ref}/restore`) if a ping ever fails.
  Optional in the sense that the job still runs and still pings without it, but can't attempt a
  real resume.
- `SUPABASE_PROJECT_REF` — the Supabase project's ref/ID, visible in the dashboard URL and as the
  `postgres.<ref>` pooler username inside `DATABASE_URL` itself. Only meaningful alongside
  `SUPABASE_ACCESS_TOKEN`.

Every run's real outcome (already healthy / woke it up / unrecoverable — needs manual check) is
recorded in that run's own GitHub Actions step summary, and the job fails loudly (visible in the
repo's Actions tab) on an unrecoverable outcome rather than failing silently. See
`.github/scripts/keepalive-supabase.sh`'s own header comment for the full Supabase
pause/auto-resume research this logic is built from, and
`.github/scripts/keepalive-supabase.test.sh` (also run on every CI push/PR) for its dry-run test
harness against fake/injected provider responses.

## Print-on-demand testing

| Variable | Effect |
|---|---|
| `PRINTFUL_HOLD_ORDERS` | `true` leaves new Printful orders as drafts instead of confirming them. |
| `PRINTFUL_WEBHOOK_SECRET_KEY` | The hex `secret_key` Printful returned when the v2 webhook was set up. Turns on the Printful webhook receiver at `/api/demo/<demoSlug>/fulfillment/printful/webhook`. |
| `PRINTIFY_HOLD_ORDERS` | `true` leaves new Printify orders on hold instead of sending them to production. |

Without these, orders go straight to production and are charged. SKUs also need a provider catalog mapping before they can route to either provider; see [fulfillment](../../docs/subsystems/22-fulfillment.md).

