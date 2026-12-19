// Types for the vendored dostal-tools motion kit (motion-kit.js): only what this app uses.
export function reducedMotion(): boolean;
export function themeWipe(
  /** Must change the theme, or return a promise that settles once the page shows the new theme. */
  apply: () => void | Promise<unknown>,
  options?: {
    /** A click event, an element or {x, y}: where the new theme starts spreading from. */
    from?: { clientX?: number; clientY?: number; currentTarget?: EventTarget | null; x?: number; y?: number } | Element | null;
    duration?: number;
    easing?: string;
  },
): Promise<void>;
