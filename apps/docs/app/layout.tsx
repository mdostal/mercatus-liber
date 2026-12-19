import type { Metadata } from 'next'
import { Footer, Layout, Navbar } from 'nextra-theme-docs'
import { Head } from 'nextra/components'
import { getPageMap } from 'nextra/page-map'
import 'nextra-theme-docs/style.css'
import './globals.css'
import { ThemeRipple } from '../components/theme-ripple'

export const metadata: Metadata = {
  title: {
    template: '%s - Mercatus Liber Docs',
    default: 'Mercatus Liber Docs'
  },
  description: 'Documentation for Mercatus Liber: architecture and subsystem reference.',
  metadataBase: new URL('https://mercatus-liber-docs.vercel.app'),
  openGraph: {
    type: 'website',
    siteName: 'Mercatus Liber Docs',
    title: 'Mercatus Liber Docs',
    description: 'Documentation for Mercatus Liber: architecture and subsystem reference.',
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'Mercatus Liber documentation home page' }]
  },
  twitter: { card: 'summary_large_image', images: ['/og.png'] }
}

// bs-03-docs-site-and-favicon: HSL derived from brand-system.yaml's real hex tokens
// (Ledger Indigo #4338A0 -> H246 S48% L42%; Paper Neutral #F3F3F1 -> rgb(243,243,241);
// Carbon Ink #1A1A1D -> rgb(26,26,29)) rather than picked by eye. Dark-mode lightness is
// raised from 42% to 58% (same hue/saturation) for legibility against the near-black
// surface -- the same light-vs-dark lightness-delta pattern Nextra's own default color
// prop already uses (45% light / 55% dark), just anchored to this brand's hue/saturation
// instead of Nextra's stock blue.
const navbar = (
  <Navbar
    logo={
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
        <img src="/logo-mark.svg" alt="" width={30} height={21} />
        <b
          style={{
            whiteSpace: 'nowrap',
            fontFamily: 'var(--x-font-mono)',
            fontWeight: 600,
            letterSpacing: '-0.01em'
          }}
        >
          Mercatus Liber <span className="ml-docs-word" style={{ opacity: 0.75, fontWeight: 400 }}>Docs</span>
        </b>
      </span>
    }
    projectLink="https://github.com/mdostal/mercatus-liber"
  >
    <a className="ml-nav-extra" href="https://commerce.mdostal.com" style={{ fontSize: '0.875rem', fontWeight: 500, whiteSpace: 'nowrap' }}>
      Live demos
    </a>
    <a
      className="ml-nav-extra"
      href="https://github.com/mdostal/mercatus-liber/wiki"
      target="_blank"
      rel="noreferrer"
      style={{ fontSize: '0.875rem', fontWeight: 500, whiteSpace: 'nowrap' }}
    >
      Wiki
    </a>
  </Navbar>
)

const footer = (
  <Footer>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 20px', alignItems: 'center', width: '100%' }}>
      <span>MIT {new Date().getFullYear()} &copy; Mercatus Liber</span>
      <a href="https://github.com/mdostal/mercatus-liber">GitHub</a>
      <a href="https://github.com/mdostal/mercatus-liber/releases">Releases</a>
      <a href="https://github.com/mdostal/mercatus-liber/wiki">Wiki</a>
      <a href="https://github.com/mdostal/mercatus-liber/issues">Issues</a>
      <a href="https://commerce.mdostal.com">Live demos</a>
      <a href="https://tools.mdostal.com">More tools</a>
    </div>
  </Footer>
)

export default async function RootLayout({
  children
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <Head
        color={{
          hue: 246,
          saturation: 48,
          lightness: { light: 42, dark: 72 }
        }}
        backgroundColor={{
          light: '#F3F3F1',
          dark: '#1A1A1D'
        }}
      >
        <link
          rel="preload"
          href="/fonts/public-sans-latin-wght-normal.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </Head>
      <body>
        <ThemeRipple />
        <Layout
          navbar={navbar}
          pageMap={await getPageMap()}
          // dw-03 (epic 80): same nonexistent-org/wrong-branch bug as projectLink above --
          // real repo is mdostal/mercatus-liber, default branch is master, not main.
          docsRepositoryBase="https://github.com/mdostal/mercatus-liber/tree/master/apps/docs"
          footer={footer}
          sidebar={{ defaultMenuCollapseLevel: 1, autoCollapse: true }}
        >
          {children}
        </Layout>
      </body>
    </html>
  )
}
