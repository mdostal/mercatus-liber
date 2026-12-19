// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installThemeRipple } from '../components/theme-ripple'

/**
 * A stand-in for Nextra's theme switch: a Headless UI-style listbox whose options are role="option".
 * Clicking one does what next-themes does: flips the `dark` class on <html>.
 */
function mountSwitch(startDark: boolean) {
  document.documentElement.classList.toggle('dark', startDark)
  document.body.innerHTML = `
    <button id="btn">Theme</button>
    <ul role="listbox" aria-labelledby="btn" aria-activedescendant="o-dark" tabindex="0">
      <li role="option" id="o-light">Light</li>
      <li role="option" id="o-dark">Dark</li>
      <li role="option" id="o-system">System</li>
    </ul>`
  const picks: string[] = []
  for (const id of ['o-light', 'o-dark', 'o-system']) {
    document.getElementById(id)!.addEventListener('click', () => {
      picks.push(id)
      if (id === 'o-dark') document.documentElement.classList.add('dark')
      if (id === 'o-light') document.documentElement.classList.remove('dark')
    })
  }
  return picks
}

/** Stands in for matchMedia: `on` says which media queries match. */
function stubMedia(on: (q: string) => boolean) {
  window.matchMedia = ((q: string) => ({ matches: on(q), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
}

let wipes: string[]
let seen: string[]
let remove: () => void

beforeEach(() => {
  wipes = []
  seen = []
  document.documentElement.removeAttribute('data-motion')
  stubMedia((q) => false)
  ;(document as unknown as { startViewTransition: unknown }).startViewTransition = (cb: () => unknown) => {
    wipes.push('start')
    // The browser holds the old frame, then runs the callback and waits for what it returns.
    const finished = Promise.resolve().then(async () => {
      seen.push(document.documentElement.classList.contains('dark') ? 'dark-before-apply' : 'light-before-apply')
      await cb()
    })
    return { ready: Promise.resolve(), finished }
  }
  remove = installThemeRipple()
})

afterEach(() => {
  remove()
  delete (document as unknown as { startViewTransition?: unknown }).startViewTransition
})

const settle = () => new Promise((r) => setTimeout(r, 30))

describe('theme ripple on the docs theme switch', () => {
  it('wraps a real click on another theme in one wipe, and the theme only changes inside it', async () => {
    const picks = mountSwitch(false)
    document.getElementById('o-dark')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }))
    // The page's own handler has not run yet: the old frame is still held.
    expect(picks).toEqual([])
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    await settle()
    expect(wipes).toEqual(['start'])
    expect(seen).toEqual(['light-before-apply'])
    expect(picks).toEqual(['o-dark'])
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('leaves a click on the theme that is already showing alone: no wipe, handler runs once', async () => {
    const picks = mountSwitch(true)
    document.getElementById('o-dark')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await settle()
    expect(wipes).toEqual([])
    expect(picks).toEqual(['o-dark'])
  })

  it('treats System as the theme the OS prefers', async () => {
    stubMedia((q) => q.includes('dark'))
    // Dark is showing and the OS prefers dark: choosing System changes nothing, so there is no wipe.
    const picks = mountSwitch(true)
    document.getElementById('o-system')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await settle()
    expect(wipes).toEqual([])
    expect(picks).toEqual(['o-system'])
    // Light is showing: System (dark) is a real change.
    const picks2 = mountSwitch(false)
    document.getElementById('o-system')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await settle()
    expect(wipes).toEqual(['start'])
    expect(picks2).toEqual(['o-system'])
  })

  it('does the same for keyboard activation (Enter and Space on the active option)', async () => {
    for (const key of ['Enter', ' ']) {
      wipes.length = 0
      const picks = mountSwitch(false)
      document.querySelector('[role="listbox"]')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      expect(picks).toEqual([])
      await settle()
      expect(wipes).toEqual(['start'])
      expect(picks).toEqual(['o-dark'])
    }
  })

  it('ignores other keys and elements outside the theme listbox', async () => {
    const picks = mountSwitch(false)
    document.querySelector('[role="listbox"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    document.getElementById('btn')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    document.body.insertAdjacentHTML('beforeend', '<ul role="listbox" aria-labelledby="x"><li role="option" id="lang">English</li></ul>')
    const lang = vi.fn()
    document.getElementById('lang')!.addEventListener('click', lang)
    document.getElementById('lang')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await settle()
    expect(wipes).toEqual([])
    expect(picks).toEqual([])
    expect(lang).toHaveBeenCalledTimes(1)
  })

  it('does not start a wipe under data-motion="reduce": the theme just changes', async () => {
    document.documentElement.setAttribute('data-motion', 'reduce')
    const picks = mountSwitch(false)
    document.getElementById('o-dark')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await settle()
    expect(wipes).toEqual([])
    expect(picks).toEqual(['o-dark'])
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('does not start a wipe under prefers-reduced-motion', async () => {
    stubMedia((q) => q.includes('reduce'))
    const picks = mountSwitch(false)
    document.getElementById('o-dark')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await settle()
    expect(wipes).toEqual([])
    expect(picks).toEqual(['o-dark'])
  })
})
