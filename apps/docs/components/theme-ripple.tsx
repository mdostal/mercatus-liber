'use client'

import { useEffect } from 'react'
import './motion-kit.css'
import { themeWipe } from './motion-kit.js'

/**
 * Gives Nextra's built-in theme switch (Light / Dark / System, a Headless UI listbox in the sidebar
 * and the mobile menu) the same ripple as the other tools: the new theme spreads from the pointer,
 * or from the middle of the list for keyboard use.
 *
 * Nextra owns the switch and calls next-themes' setTheme from the option's click handler, so this
 * does not replace it. It catches the activation first, starts the view transition, and replays the
 * activation inside the transition so the page changes while the old frame is held. The option is
 * clicked for real, so Headless UI, next-themes and the stored choice behave exactly as before.
 * Under prefers-reduced-motion or html[data-motion="reduce"] the kit just calls apply and nothing
 * else changes.
 */

// The labels Nextra shows for the three choices; they are also what the options' text reads.
const LABELS = ['light', 'dark', 'system']

type Choice = { option: HTMLElement; target: 'light' | 'dark' }

function optionOf(node: EventTarget | null): HTMLElement | null {
  return node instanceof Element ? node.closest<HTMLElement>('[role="option"]') : null
}

/** The theme an option leads to, or null if it is not one of the theme options. */
function choiceFor(option: HTMLElement | null): Choice | null {
  if (!option) return null
  const label = (option.textContent ?? '').trim().toLowerCase()
  if (!LABELS.includes(label)) return null
  if (option.closest('[role="listbox"]')?.getAttribute('aria-labelledby') == null) return null
  const target =
    label === 'system'
      ? matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : (label as 'light' | 'dark')
  return { option, target }
}

const isDark = () => document.documentElement.classList.contains('dark')

/** Resolves when <html> next changes its class or style (next-themes writes both), or after `ms`. */
function themeSettled(ms = 400): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      observer.disconnect()
      clearTimeout(timer)
      resolve()
    }
    const observer = new MutationObserver(done)
    const timer = setTimeout(done, ms)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
  })
}

export function installThemeRipple(): () => void {
  let replaying = false

  const run = (option: HTMLElement, from: Event | Element) => {
    replaying = true
    void themeWipe(
      () => {
        const settled = themeSettled()
        option.click()
        return settled
      },
      { from: from as Element },
    ).finally(() => {
      replaying = false
    })
  }

  const onClick = (e: MouseEvent) => {
    if (replaying) return
    const choice = choiceFor(optionOf(e.target))
    // Choosing what is already showing changes nothing: let it through without a ripple.
    if (!choice || (choice.target === 'dark') === isDark()) return
    e.preventDefault()
    e.stopImmediatePropagation()
    run(choice.option, e)
  }

  const onKey = (e: KeyboardEvent) => {
    if (replaying || (e.key !== 'Enter' && e.key !== ' ')) return
    const list = e.target instanceof Element ? e.target.closest<HTMLElement>('[role="listbox"]') : null
    const active = list?.getAttribute('aria-activedescendant')
    const choice = choiceFor(active ? document.getElementById(active) : null)
    if (!list || !choice || (choice.target === 'dark') === isDark()) return
    e.preventDefault()
    e.stopImmediatePropagation()
    run(choice.option, list)
  }

  window.addEventListener('click', onClick, true)
  window.addEventListener('keydown', onKey, true)
  return () => {
    window.removeEventListener('click', onClick, true)
    window.removeEventListener('keydown', onKey, true)
  }
}

export function ThemeRipple() {
  useEffect(() => installThemeRipple(), [])
  return null
}
