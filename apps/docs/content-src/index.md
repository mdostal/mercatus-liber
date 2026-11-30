# Mercatus Liber Documentation

This is the documentation site for **Mercatus Liber** — a free, MIT-licensed, headless
commerce framework built to be AI-agent- and human-accessible from the ground up. If you
landed here from the framework's own pitch page, this site is the other half: not "why
Mercatus Liber," but "how Mercatus Liber actually works, and how to run one."

## Start here

- **[What's new](/whats-new)**: what shipped in the latest release, v0.58.0, and since.
- **[Agent-ready stores](/agent-ready-stores)**: how AI agents find, browse and buy from every store, and how to turn it off.
- **[Getting started](/getting-started)** — the fastest way in: run one of the three live demo
  storefronts already seeded in this repo, or provision your own store with the `create-store`
  CLI.
- **[Architecture](/architecture)** — design principles, the subsystem map, repo shape, and the
  prime directive (no subsystem imports another subsystem's internals).
- **[Subsystem reference](/subsystems/00-core-schema)** — one doc per subsystem (28 total),
  each covering purpose, dependencies, responsibilities, explicit non-responsibilities, and
  open questions. Browse the sidebar for the full list, from `00-core-schema` through
  `25-storefront-views`.
- **[Planning corpus](/planning-index)** — the real design-discussion behind every epic this
  project has shipped: the actual reasoning, rejected alternatives, and evidence, not just
  conclusions. Browse the sidebar's "planning" section for the full list.
- **[Integrations](/integrations)** — every real third-party system this framework talks to
  today (persistence, CMS, auth, payments, fulfillment & shipping, image/media, analytics &
  insights), with each one's real current status and the exact env var(s) to turn it on.
- **[Sample stores](/sample-stores)** — the three real demo storefronts, their real URLs,
  and their per-store backends.
- **[Configuration](/configuration)** — every environment variable the reference storefront reads.
- **[Packages](/packages)**: every package's own README, synced from the repo.

## What's covered here vs. elsewhere

This site is generated from the same real, hand-written docs that live in this monorepo's
`docs/` tree and root `README.md` — a build-time sync script copies them in so this site never
drifts into a second, hand-maintained source of truth. Four pages here are genuinely new,
written for this site specifically: this landing page, [Getting started](/getting-started),
[Integrations](/integrations), and [Sample stores](/sample-stores). Everything else —
[Architecture](/architecture), the
[subsystem reference](/subsystems/00-core-schema), and the [full project README](/readme)
(status, license, why this project exists at all) — is synced straight from the repository.
Loosely-structured, frequently-changing content — FAQ, troubleshooting, a decisions log — lives
instead on the [GitHub Wiki](https://github.com/mdostal/mercatus-liber/wiki), linked from this
site's nav and footer, not duplicated here.

## Status

Mercatus Liber is pre-1.0 and not yet on npm. The latest release is
[v0.58.0](https://github.com/mdostal/mercatus-liber/releases/tag/v0.58.0); see the
[project README](/readme) for the current status.
