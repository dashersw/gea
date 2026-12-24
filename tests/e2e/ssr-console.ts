import type { Page } from '@playwright/test'

/** Start listening before navigation so asset failures and synchronous hydration warnings are visible. */
export function trackHydrationErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' || (msg.type() === 'warning' && msg.text().includes('[gea-ssr] Hydration mismatch'))) {
      errors.push(msg.text())
    }
  })
  return errors
}
