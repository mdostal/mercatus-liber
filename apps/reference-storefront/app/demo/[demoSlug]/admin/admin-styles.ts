/**
 * Styles for the framework's admin (everything under /demo/[demoSlug]/admin).
 *
 * The admin pages are server components that render bare HTML (`main`, `h1`, `table`,
 * `form`, `input`...). Rather than add class names to ~45 pages, this one stylesheet is
 * scoped to `.mla` (the wrapper rendered in layout.tsx) and styles those elements, so
 * every admin page picks up the same look. It uses the framework's brand tokens
 * (.pHive/brand/brand-system.yaml: Ledger Indigo, Garnet, Carbon Ink, Paper Neutral),
 * not the store theme the admin happens to be mounted inside, and it follows
 * `prefers-color-scheme`. Inline colours in the pages use the `--a-*` custom properties
 * below so they flip with the theme too.
 *
 * Contrast notes (WCAG 2.2, measured): ink on surface 16.9:1, soft text 8.0:1, faint
 * text 5.9:1, primary link on surface 9.1:1, input borders 3.4:1 (non-text, needs 3:1).
 * Dark: ink 15.4:1, soft 9.7:1, faint 6.4:1, link 7.6:1, input borders 3.3:1.
 */
export const ADMIN_CSS = `
.mla {
  --a-bg: #f3f3f1; --a-surface: #ffffff; --a-surface-2: #f8f8f6;
  --a-ink: #1a1a1d; --a-soft: #4a4a50; --a-faint: #5f5f67;
  --a-line: #dcdad6; --a-field: #85858d;
  --a-primary: #4338a0; --a-primary-ink: #ffffff; --a-primary-soft: #eceaf8; --a-link: #4338a0;
  --a-danger: #a13a3a; --a-danger-bg: #fbeeee; --a-ok: #1f6b3a; --a-ok-bg: #e8f4ec; --a-warn: #7a4b00; --a-warn-bg: #fbf1dc;
  --a-shadow: 0 1px 2px rgba(26,26,29,.05), 0 6px 18px rgba(26,26,29,.06);
  --a-radius: 8px;
  /* admin-ui components read the theming package's variables; point them at the admin's own palette */
  --color-text: var(--a-ink); --color-text-muted: var(--a-soft); --color-border: var(--a-field); --color-surface: var(--a-surface);
  --color-background: var(--a-bg); --color-primary: var(--a-primary); --color-on-primary: var(--a-primary-ink);
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  .mla {
    --a-bg: #151518; --a-surface: #1f1f24; --a-surface-2: #26262c;
    --a-ink: #f1f1ef; --a-soft: #cbcbd1; --a-faint: #a9a9b2;
    --a-line: #3a3a43; --a-field: #7c7c86;
    --a-primary: #5b4fd1; --a-primary-ink: #ffffff; --a-primary-soft: #2b2850; --a-link: #b6aef7;
    --a-danger: #f19a9a; --a-danger-bg: #3a2124; --a-ok: #8fd6a6; --a-ok-bg: #1d3025; --a-warn: #f0c36b; --a-warn-bg: #3a2f17;
    --a-shadow: 0 1px 2px rgba(0,0,0,.4);
    color-scheme: dark;
  }
}

/* first paint, before the client hides the store's own chrome around the admin */
body:has(.mla) > nav[aria-label="Site utility links"], body:has(.mla) header:not(.mla header), body:has(.mla) aside:not(.mla-side) { display: none !important; }
.mla, .mla * { box-sizing: border-box; }
.mla {
  display: grid; grid-template-columns: 248px minmax(0, 1fr); gap: 0;
  margin: 16px 0 48px; min-height: 70vh;
  position: relative; left: 50%; transform: translateX(-50%); width: min(1240px, calc(100vw - 32px));
  background: var(--a-bg); color: var(--a-ink);
  border: 1px solid var(--a-line); border-radius: 12px; overflow: clip;
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 15px; line-height: 1.5; font-style: normal; font-weight: 400; letter-spacing: normal; text-transform: none;
}

/* ---- sidebar ---- */
.mla-side { background: var(--a-surface); border-right: 1px solid var(--a-line); padding: 16px 12px 24px; }
.mla-side-inner { position: sticky; top: 12px; max-height: calc(100vh - 24px); overflow-y: auto; }
.mla-brand { display: flex; align-items: center; gap: 10px; padding: 4px 10px 14px; text-decoration: none !important; color: var(--a-ink) !important; }
.mla-brand img { width: 34px; height: auto; }
.mla .mla-brand b { display: block; font-size: 15px; line-height: 1.2; }
.mla .mla-brand span { display: block; font-size: 12px; color: var(--a-faint); }
.mla-navgroup { margin: 8px 0 0; }
.mla .mla-navgroup > summary { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 36px; margin: 0 0 2px; padding: 6px 10px; border-radius: 6px; cursor: pointer; list-style: none; font-size: 12px; letter-spacing: .07em; text-transform: uppercase; color: var(--a-soft); font-weight: 700; transition: background-color 120ms ease; }
.mla .mla-navgroup > summary::-webkit-details-marker { display: none; }
.mla .mla-navgroup > summary::before { content: ""; width: 7px; height: 7px; border-right: 2px solid currentColor; border-bottom: 2px solid currentColor; transform: rotate(-45deg); transition: transform 140ms ease; order: 2; margin-left: auto; margin-right: 4px; }
.mla .mla-navgroup[open] > summary::before { transform: rotate(45deg); }
.mla .mla-navgroup > summary:hover { background: var(--a-surface-2); color: var(--a-ink); }
.mla .mla-count { order: 1; margin-left: 6px; padding: 0 7px; border-radius: 999px; background: var(--a-surface-2); border: 1px solid var(--a-line); font-size: 11px; letter-spacing: 0; color: var(--a-faint); }
.mla .mla-navgroup > .mla-navlist { margin-bottom: 6px; }
.mla-navlist { list-style: none; margin: 0; padding: 0; }
.mla-navlist a {
  display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 6px;
  color: var(--a-soft) !important; text-decoration: none !important; font-weight: 500; font-size: 14px;
  transition: background-color 120ms ease, color 120ms ease, transform 120ms ease;
}
.mla-navlist a:hover { background: var(--a-surface-2); color: var(--a-ink) !important; }
.mla-navlist a[aria-current="page"] { background: var(--a-primary-soft); color: var(--a-link) !important; font-weight: 700; }
.mla-navlist a:active { transform: scale(.985); }
.mla .mla-menu-btn { display: none; }
.mla-side-foot { display: flex; flex-direction: column; gap: 2px; margin-top: 18px; padding-top: 12px; border-top: 1px solid var(--a-line); }
.mla-side-foot a { padding: 6px 10px; font-size: 13px; color: var(--a-soft); text-decoration: none; border-radius: 6px; }
.mla-side-foot a:hover { color: var(--a-link); background: var(--a-surface-2); }

/* ---- content ---- */
.mla-main { min-width: 0; padding: 0 28px 40px; }
.mla-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 0; margin-bottom: 8px; border-bottom: 1px solid var(--a-line); font-size: 13px; color: var(--a-faint); flex-wrap: wrap; }
.mla-bar strong { color: var(--a-ink); font-weight: 600; }
.mla-role { display: inline-block; margin-left: 6px; padding: 1px 8px; border-radius: 999px; background: var(--a-primary-soft); color: var(--a-link); font-size: 12px; font-weight: 600; }
.mla-content { padding-top: 8px; }
.mla-content fieldset { min-width: 0; }
.mla-content :where(form, section, main, div) { min-width: 0; }
.mla-content :where(img, svg, video, canvas) { max-width: 100%; height: auto; }
.mla-content :where(input, select, textarea) { max-width: 100%; }

.mla h1 { margin: 6px 0 10px; font-size: clamp(1.45rem, 1.1rem + 1.2vw, 1.95rem); line-height: 1.2; font-weight: 700; color: var(--a-ink); letter-spacing: -.01em; }
.mla h2 { margin: 28px 0 10px; font-size: 1.1rem; line-height: 1.3; font-weight: 700; color: var(--a-ink); }
.mla h3 { margin: 20px 0 8px; font-size: 1rem; font-weight: 700; color: var(--a-ink); }
.mla p { margin: 0 0 12px; color: var(--a-soft); max-width: 78ch; }
.mla li { color: var(--a-soft); }
.mla strong, .mla th { color: var(--a-ink); }
.mla a { color: var(--a-link); text-underline-offset: 3px; text-decoration-thickness: 1px; }
.mla a:hover { text-decoration-thickness: 2px; }
.mla code, .mla td code { white-space: nowrap; }
.mla pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: .875em; }
.mla code { background: var(--a-surface-2); border: 1px solid var(--a-line); padding: 1px 5px; border-radius: 4px; color: var(--a-ink); }
.mla pre { background: var(--a-surface); border: 1px solid var(--a-line); border-radius: var(--a-radius); padding: 12px 14px; overflow-x: auto; color: var(--a-ink); }
.mla hr { border: 0; border-top: 1px solid var(--a-line); margin: 20px 0; }

/* the "<- Admin" link at the top of every sub-page becomes a breadcrumb */
.mla-content main > p:first-child { margin: 4px 0 0; font-size: 13px; }
.mla-content main > p:first-child a { text-decoration: none; font-weight: 600; }
.mla-content main > p:first-child a:hover { text-decoration: underline; }

/* ---- tables: scroll on small screens, comfortable rows on large ---- */
.mla table { display: block; max-width: 100%; overflow-x: auto; border-collapse: separate; border-spacing: 0; background: var(--a-surface); border: 1px solid var(--a-line); border-radius: var(--a-radius); margin: 8px 0 20px; font-size: 14px; }
@media (min-width: 900px) { .mla table { display: table; width: 100%; overflow: clip; } }
.mla th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: var(--a-faint); font-weight: 700; background: var(--a-surface-2); padding: 9px 12px; border-bottom: 1px solid var(--a-line); white-space: nowrap; }
.mla td { overflow-wrap: anywhere; padding: 9px 12px; border-bottom: 1px solid var(--a-line); vertical-align: top; color: var(--a-soft); }
.mla tbody tr:last-child td { border-bottom: 0; }
.mla td, .mla th { min-width: 5.5rem; }
.mla td:first-child, .mla th:first-child { min-width: 8.5rem; }
.mla td button, .mla td .mla-btn { white-space: nowrap; }
.mla-actions { display: flex; flex-wrap: nowrap; gap: 8px; align-items: center; }
.mla-actions form { margin: 0; }
.mla .mla-btn-danger { color: var(--a-danger); border-color: var(--a-danger); background: transparent; }
.mla .mla-btn-danger:hover { background: var(--a-danger-bg); }
.mla tbody tr { transition: background-color 120ms ease; }
.mla tbody tr:hover { background: var(--a-surface-2); }
.mla td:first-child { color: var(--a-ink); }

/* a table with a header but no rows says so, instead of ending after its header row */
.mla table:has(> tbody:not(:has(tr)))::after { content: "Nothing here yet."; display: block; padding: 22px 12px; text-align: center; color: var(--a-soft); }

.mla-badge { display: inline-flex; align-items: center; gap: 5px; padding: 1px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; text-transform: capitalize; white-space: nowrap; border: 1px solid transparent; }
.mla-badge-ok { background: var(--a-ok-bg); color: var(--a-ok); border-color: var(--a-ok); }
.mla-badge-warn { background: var(--a-warn-bg); color: var(--a-warn); border-color: var(--a-warn); }
.mla-badge-off { background: var(--a-surface-2); color: var(--a-soft); border-color: var(--a-line); }
.mla-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.mla caption { text-align: left; }

.mla .mla-disclosure { background: var(--a-surface); border: 1px solid var(--a-line); border-radius: var(--a-radius); padding: 0 16px; }
.mla .mla-disclosure > summary { cursor: pointer; padding: 12px 0; font-weight: 700; min-height: 44px; display: flex; align-items: center; color: var(--a-ink); }
.mla .mla-disclosure[open] > summary { border-bottom: 1px solid var(--a-line); margin-bottom: 12px; }
.mla .mla-stickybar { position: sticky; bottom: 0; z-index: 2; margin: 16px -16px 0; padding: 12px 16px; background: var(--a-surface); border-top: 1px solid var(--a-line); }

/* ---- forms ---- */
.mla label { display: inline-block; font-weight: 600; font-size: 14px; color: var(--a-ink); margin: 6px 0 4px; }
.mla input:not([type=checkbox]):not([type=radio]):not([type=hidden]), .mla select, .mla textarea {
  width: 100%; max-width: 520px; min-height: 40px; padding: 8px 10px; font: inherit; font-size: 14px;
  color: var(--a-ink); background: var(--a-surface); border: 1px solid var(--a-field); border-radius: 6px;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.mla input[type=checkbox], .mla input[type=radio] { width: 18px; height: 18px; accent-color: var(--a-primary); vertical-align: middle; margin-right: 6px; }
.mla textarea { min-height: 96px; }
.mla input:disabled, .mla select:disabled, .mla textarea:disabled, .mla button:disabled { opacity: .6; cursor: not-allowed; }
.mla fieldset { border: 1px solid var(--a-line); border-radius: var(--a-radius); padding: 10px 14px 14px; margin: 12px 0; background: var(--a-surface); }
.mla legend { padding: 0 6px; font-weight: 700; color: var(--a-ink); }
.mla form > div, .mla form > p { margin-bottom: 10px; }

.mla button, .mla .mla-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 38px; padding: 7px 14px;
  font: inherit; font-size: 14px; font-weight: 600; color: var(--a-ink); background: var(--a-surface);
  border: 1px solid var(--a-field); border-radius: 6px; cursor: pointer; text-decoration: none;
  transition: background-color 120ms ease, border-color 120ms ease, transform 120ms ease, box-shadow 120ms ease;
}
.mla button:hover, .mla .mla-btn:hover { background: var(--a-surface-2); border-color: var(--a-ink); }
.mla button:active { transform: scale(.97); }
.mla form:has(input:not([type=hidden]), textarea, select) button[type=submit], .mla .mla-btn-primary {
  background: var(--a-primary); color: var(--a-primary-ink); border-color: var(--a-primary);
}
.mla form:has(input:not([type=hidden]), textarea, select) button[type=submit]:hover, .mla .mla-btn-primary:hover { filter: brightness(1.1); background: var(--a-primary); border-color: var(--a-primary); }

/* focus: one visible ring everywhere */
.mla a:focus-visible, .mla button:focus-visible, .mla input:focus-visible, .mla select:focus-visible, .mla textarea:focus-visible, .mla summary:focus-visible {
  outline: 3px solid var(--a-link); outline-offset: 2px; border-radius: 6px;
}
.mla input:focus-visible, .mla select:focus-visible, .mla textarea:focus-visible { border-color: var(--a-link); box-shadow: 0 0 0 3px var(--a-primary-soft); }

/* ---- dashboard ---- */
.mla .mla-lede { font-size: 15px; margin-bottom: 18px; }
.mla-start { background: var(--a-primary-soft); border: 1px solid var(--a-line); border-radius: var(--a-radius); padding: 4px 18px 10px; margin: 0 0 16px; }
.mla .mla-start h2 { margin: 10px 0 4px; font-size: 1rem; }
.mla-start ol { margin: 0; padding-left: 20px; display: grid; gap: 2px; }
.mla-start li { color: var(--a-ink); }
.mla-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin: 0 0 8px; padding: 0; list-style: none; }
.mla-stat { background: var(--a-surface); border: 1px solid var(--a-line); border-radius: var(--a-radius); padding: 14px 16px; }
.mla .mla-stat dt { font-size: 12px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--a-faint); margin: 0; }
.mla .mla-stat dd { margin: 4px 0 0; font-size: 1.7rem; font-weight: 700; color: var(--a-ink); line-height: 1.1; }
.mla .mla-stat small { display: block; margin-top: 2px; font-size: 12px; color: var(--a-faint); }
.mla .mla-group > h2 { display: flex; align-items: baseline; gap: 10px; }
.mla-group > h2 small { font-size: 13px; font-weight: 400; color: var(--a-faint); }
.mla-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; list-style: none; margin: 0; padding: 0; }
.mla-card {
  display: block; height: 100%; padding: 14px 16px; background: var(--a-surface); border: 1px solid var(--a-line); border-radius: var(--a-radius);
  text-decoration: none !important; color: var(--a-ink) !important;
  transition: transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease;
}
.mla .mla-card b { display: block; font-size: 15px; margin-bottom: 2px; }
.mla .mla-card span { display: block; font-size: 13.5px; color: var(--a-soft); }
.mla-card:hover { transform: translateY(-2px); box-shadow: var(--a-shadow); border-color: var(--a-link); }
.mla-card:active { transform: translateY(0) scale(.99); }
.mla .mla-note { margin-top: 32px; padding: 14px 16px; background: var(--a-primary-soft); border-radius: var(--a-radius); color: var(--a-ink); font-size: 14px; max-width: none; }
.mla-note a { font-weight: 600; }
.mla-empty { padding: 28px 16px; text-align: center; background: var(--a-surface); border: 1px dashed var(--a-field); border-radius: var(--a-radius); color: var(--a-soft); }
.mla-error { max-width: 520px; margin: 40px auto; padding: 24px; background: var(--a-surface); border: 1px solid var(--a-line); border-radius: 12px; box-shadow: var(--a-shadow); }
.mla-error .mla-actions { display: flex; gap: 10px; margin-top: 16px; flex-wrap: wrap; }

/* ---- motion: only when the visitor hasn't asked for less ---- */
@media (prefers-reduced-motion: no-preference) {
  .mla-content { animation: mla-rise 220ms cubic-bezier(.2,.7,.2,1) both; }
  .mla-cards > li { animation: mla-rise 260ms cubic-bezier(.2,.7,.2,1) both; }
  .mla-cards > li:nth-child(2) { animation-delay: 30ms; } .mla-cards > li:nth-child(3) { animation-delay: 60ms; }
  .mla-cards > li:nth-child(4) { animation-delay: 90ms; } .mla-cards > li:nth-child(n+5) { animation-delay: 120ms; }
  @keyframes mla-rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
}
@media (prefers-reduced-motion: reduce) {
  .mla *, .mla *::before, .mla *::after { transition-duration: .01ms !important; animation: none !important; }
}

/* ---- narrow screens: the sidebar becomes a menu button ---- */
@media (max-width: 899px) {
  .mla { grid-template-columns: minmax(0, 1fr); margin: 8px 0 32px; border-radius: 10px; width: calc(100vw - 20px); }
  .mla-side { border-right: 0; border-bottom: 1px solid var(--a-line); padding: 10px 12px; }
  .mla-side-inner { position: static; max-height: none; overflow: visible; }
  .mla-brand { padding-bottom: 6px; }
  .mla .mla-menu-btn { display: flex; width: 100%; justify-content: space-between; margin-top: 4px; }
  .mla-nav[data-open="false"] { display: none; }
  .mla-main { padding: 0 14px 32px; }
  .mla-navlist a { min-height: 44px; }
}
`;
