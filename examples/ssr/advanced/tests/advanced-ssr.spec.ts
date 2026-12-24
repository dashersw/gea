import { test, expect, type Page } from '@playwright/test'
import { trackHydrationErrors } from '../../../../tests/e2e/ssr-console'

/** `hydrate` clears the root, so the state script the server left in it is gone once the client has mounted. */
async function hydrated(page: Page) {
  await expect(page.locator('#app > script')).toHaveCount(0)
}

/** Holds the client entry back until `start()` is called, so chunks can be made to arrive first. */
async function holdClient(page: Page): Promise<() => void> {
  let start!: () => void
  const ready = new Promise<void>((resolve) => (start = resolve))
  await page.route('**/src/main.ts', async (route) => {
    await ready
    await route.continue()
  })
  return start
}

function mismatchWarnings(page: Page): string[] {
  const warnings: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'warning' && msg.text().includes('Hydration mismatch')) warnings.push(msg.text())
  })
  return warnings
}

test.describe('Advanced SSR Features', () => {
  // --- Head Management ---

  test.describe('Head Management', () => {
    test('onBeforeRender sets document title via SSR', async ({ page }) => {
      const response = await page.request.get('/head')
      const html = await response.text()
      expect(html).toContain('<title>Dynamic SSR Title</title>')
    })

    test('meta description injected into head', async ({ page }) => {
      const response = await page.request.get('/head')
      const html = await response.text()
      expect(html).toContain('<meta name="description" content="Server-rendered meta description">')
    })

    test('og:title meta tag injected into head', async ({ page }) => {
      const response = await page.request.get('/head')
      const html = await response.text()
      expect(html).toContain('<meta property="og:title" content="OG Title from SSR">')
    })

    test('canonical link tag injected into head', async ({ page }) => {
      const response = await page.request.get('/head')
      const html = await response.text()
      expect(html).toContain('<link rel="canonical" href="https://example.com/head">')
    })

    test('head tags appear before </head>', async ({ page }) => {
      const response = await page.request.get('/head')
      const html = await response.text()
      const headEnd = html.indexOf('</head>')
      const titlePos = html.indexOf('<title>Dynamic SSR Title</title>')
      expect(titlePos).toBeGreaterThan(-1)
      expect(titlePos).toBeLessThan(headEnd)
    })

    test('hydrated page reflects SSR title in document.title', async ({ page }) => {
      await page.goto('/head')
      await page.waitForLoadState('domcontentloaded')
      await page.waitForSelector('.head-page', { timeout: 15000 })
      // Browser picks the last <title> tag — the SSR-injected one
      await expect(page).toHaveTitle('Dynamic SSR Title')
    })
  })

  // --- Streaming SSR ---

  test.describe('Streaming SSR', () => {
    test('server response contains __GEA_STATE__ with store data', async ({ page }) => {
      const response = await page.request.get('/')
      const html = await response.text()
      expect(html).toContain('window.__GEA_STATE__=')
      expect(html).toContain('AdvancedStore')
      expect(html).toContain('greeting')
    })

    test('response is valid HTML with doctype and closing tags', async ({ page }) => {
      const response = await page.request.get('/')
      const html = await response.text()
      expect(html).toMatch(/^<!DOCTYPE html>/i)
      expect(html).toContain('</html>')
      expect(html).toContain('</body>')
    })

    test('app content is rendered in server HTML', async ({ page }) => {
      const response = await page.request.get('/')
      const html = await response.text()
      expect(html).toContain('Server rendered content')
      expect(html).toContain('Hello from SSR')
    })

    test('hydration restores store state from __GEA_STATE__', async ({ page }) => {
      await page.goto('/')
      await page.waitForLoadState('domcontentloaded')
      await page.waitForSelector('.home-page', { timeout: 15000 })
      const greeting = await page.locator('.home-page h1').textContent()
      expect(greeting).toBe('Hello from SSR')
    })

    test('matching content with serialized state hydrates without errors or mismatch warnings', async ({ page }) => {
      const errors = trackHydrationErrors(page)
      await page.goto('/')
      await expect(page.locator('.home-page')).toBeVisible()
      await expect(page.locator('#app > script')).toHaveCount(0)
      expect(errors).toEqual([])
    })
  })

  // --- Error Boundaries ---

  test.describe('Error Boundaries', () => {
    test('render error returns 200 with onRenderError fallback HTML', async ({ page }) => {
      const response = await page.request.get('/error-render')
      expect(response.status()).toBe(200)
      const html = await response.text()
      expect(html).toContain('Render Error')
      expect(html).toContain('Render explosion')
    })

    test('render error fallback has correct CSS class', async ({ page }) => {
      const response = await page.request.get('/error-render')
      const html = await response.text()
      expect(html).toContain('class="render-error"')
    })

    test('render fallback survives hydration and stays local to the failed request', async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.goto('/error-render')
      await expect(page.locator('.render-error .error-message')).toHaveText('Render explosion')
      await expect(page.locator('#app > script')).toHaveCount(0)
      expect(errors).toEqual([])
      const home = await page.request.get('/')
      expect(await home.text()).toContain('Hello from SSR')
    })

    test('data error returns 500 with onError response', async ({ page }) => {
      const response = await page.request.get('/error-data')
      expect(response.status()).toBe(500)
      const html = await response.text()
      expect(html).toContain('Data Error')
      expect(html).toContain('Data loading failed')
    })

    test('data error includes deterministic digest', async ({ page }) => {
      const response1 = await page.request.get('/error-data')
      const html1 = await response1.text()
      const digest1 = html1.match(/class="error-digest">(gea-[0-9a-z]+)</)?.[1]
      expect(digest1).toBeTruthy()
      expect(digest1).toMatch(/^gea-[0-9a-z]+$/)

      // Same error produces same digest
      const response2 = await page.request.get('/error-data')
      const html2 = await response2.text()
      const digest2 = html2.match(/class="error-digest">(gea-[0-9a-z]+)</)?.[1]
      expect(digest2).toBe(digest1)
    })
  })

  // --- After-Response Hook ---

  test.describe('After-Response Hook', () => {
    test('afterResponse fires after successful render', async ({ page }) => {
      await page.goto('/')
      await page.waitForSelector('.home-page', { timeout: 15000 })
      await page.waitForTimeout(500)

      const debug = await page.request.get('/_debug/last-hook')
      const data = await debug.json()
      expect(data.route).toBe('/')
    })

    test('afterResponse receives correct route for /head', async ({ page }) => {
      await page.goto('/head')
      await page.waitForLoadState('domcontentloaded')
      await page.waitForTimeout(500)

      const debug = await page.request.get('/_debug/last-hook')
      const data = await debug.json()
      expect(data.route).toBe('/head')
    })

    test('afterResponse does NOT fire on error response', async ({ page }) => {
      // Set side-channel via successful request
      await page.request.get('/head')
      await page.waitForTimeout(500)

      const before = await page.request.get('/_debug/last-hook')
      const dataBefore = await before.json()
      expect(dataBefore.route).toBe('/head')

      // Trigger data error — afterResponse should NOT fire
      await page.request.get('/error-data')
      await page.waitForTimeout(500)

      // Side-channel should still show /head, not /error-data
      const after = await page.request.get('/_debug/last-hook')
      const dataAfter = await after.json()
      expect(dataAfter.route).toBe('/head')
    })
  })

  // --- Deferred Streaming ---

  test.describe('Deferred Streaming', () => {
    test('displays streamed nodes before the client loads and keeps them through hydration', async ({ page }) => {
      const warnings: string[] = []
      page.on('console', (msg) => {
        if (msg.type() === 'warning' && msg.text().includes('Hydration mismatch')) warnings.push(msg.text())
      })
      let startClient!: () => void
      const clientReady = new Promise<void>((resolve) => (startClient = resolve))
      await page.route('**/src/main.ts', async (route) => {
        await clientReady
        await route.continue()
      })
      await page.goto('/deferred', { waitUntil: 'commit' })
      try {
        const fast = page.locator('.resolved-fast')
        await expect(fast).toBeVisible()
        await expect(page.locator('#app > script')).toHaveCount(1)
        const node = await fast.evaluateHandle((el) => el)
        startClient()
        await page.waitForLoadState('load')
        await expect(page.locator('#app > script')).toHaveCount(0)
        expect(await node.evaluate((el) => el.isConnected)).toBe(true)
        // The chunk is the placeholder's content: the placeholder itself stays.
        await expect(page.locator('#deferred-fast.deferred-slot > .resolved-fast')).toHaveText('Fast data loaded!')
        await expect(page.locator('#deferred-slow.deferred-slot > .resolved-slow')).toBeVisible()
        expect(warnings).toEqual([])
      } finally {
        startClient()
      }
    })

    test('deferred page contains page structure', async ({ page }) => {
      const response = await page.request.get('/deferred')
      const html = await response.text()
      expect(html).toContain('Deferred Streaming Demo')
    })

    test('fast deferred resolves with a chunk script', async ({ page }) => {
      const response = await page.request.get('/deferred')
      const html = await response.text()
      expect(html).toContain('Fast data loaded!')
      expect(html).toContain('document.getElementById')
    })

    test('slow deferred resolves with a chunk script', async ({ page }) => {
      const response = await page.request.get('/deferred')
      const html = await response.text()
      expect(html).toContain('Slow data loaded!')
    })

    test('failed deferred has no chunk script', async ({ page }) => {
      const response = await page.request.get('/deferred')
      const html = await response.text()
      const failScriptPattern = /document\.getElementById\(["']deferred-fail["']\)/
      expect(html).not.toMatch(failScriptPattern)
      expect(html).toContain('Loading failing data...')
    })

    test('browser renders resolved content after script execution', async ({ page }) => {
      await page.goto('/deferred')
      await page.waitForLoadState('domcontentloaded')
      await expect(page.locator('.resolved-fast')).toBeVisible({ timeout: 5000 })
      await expect(page.locator('.resolved-slow')).toBeVisible({ timeout: 5000 })
      await expect(page.locator('.resolved-fast')).toHaveText('Fast data loaded!')
      await expect(page.locator('.resolved-slow')).toHaveText('Slow data loaded!')
    })

    test('failed deferred keeps fallback in browser', async ({ page }) => {
      await page.goto('/deferred')
      await page.waitForLoadState('domcontentloaded')
      await expect(page.locator('.resolved-slow')).toBeVisible({ timeout: 5000 })
      await expect(page.locator('#deferred-fail')).toHaveText('Loading failing data...')
    })
  })

  // --- Streaming Into a Conditional ---

  test.describe('Streaming Into a Conditional', () => {
    /** The app still owns the placeholder: hiding it takes the streamed content with it. */
    async function expectPanelFollowsItsCondition(page: Page) {
      const panel = page.locator('#deferred-panel')
      await expect(panel.locator('.resolved-panel')).toHaveText('Panel data loaded!')
      await expect(panel).toHaveClass('deferred-slot')
      await page.locator('.toggle').click()
      await expect(panel).toHaveCount(0)
      await expect(page.locator('.resolved-panel')).toHaveCount(0)
      // A placeholder the app creates again starts from its fallback.
      await page.locator('.toggle').click()
      await expect(panel).toHaveText('Loading panel...')
      await expect(page.locator('.resolved-panel')).toHaveCount(0)
      await expect(page.locator('#deferred-list > li')).toHaveText(['First', 'Second'])
    }

    test('a chunk that arrived before hydration is removed with its conditional', async ({ page }) => {
      const errors = trackHydrationErrors(page)
      const startClient = await holdClient(page)
      await page.goto('/toggle', { waitUntil: 'commit' })
      try {
        const streamed = page.locator('#deferred-panel > .resolved-panel')
        await expect(streamed).toBeVisible()
        const node = await streamed.evaluateHandle((el) => el)
        startClient()
        await hydrated(page)
        expect(await node.evaluate((el) => el.isConnected)).toBe(true)
        await expectPanelFollowsItsCondition(page)
        expect(errors).toEqual([])
      } finally {
        startClient()
      }
    })

    test('a chunk that arrives after hydration fills the live placeholder and is removed with its conditional', async ({
      page,
    }) => {
      const errors = trackHydrationErrors(page)
      await page.goto('/toggle?hold=1', { waitUntil: 'commit' })
      try {
        // The async entry hydrates while the response is still open.
        await hydrated(page)
        expect(await page.evaluate(() => document.readyState)).toBe('loading')
        const panel = page.locator('#deferred-panel')
        await expect(panel).toHaveText('Loading panel...')
        await page.locator('.toggle').click()
        await expect(panel).toHaveCount(0)
        await page.locator('.toggle').click()
        await expect(panel).toHaveText('Loading panel...')

        const slot = await panel.evaluateHandle((el) => el)
        expect((await (await page.request.get('/_debug/release')).json()).released).toBe(true)
        await expect(panel.locator('.resolved-panel')).toBeVisible()
        expect(await slot.evaluate((el) => el.isConnected)).toBe(true)
        await expectPanelFollowsItsCondition(page)
        expect(errors).toEqual([])
      } finally {
        await page.request.get('/_debug/release')
      }
    })

    test('a chunk for a placeholder the app has removed is dropped', async ({ page }) => {
      const errors = trackHydrationErrors(page)
      await page.goto('/toggle?hold=1', { waitUntil: 'commit' })
      try {
        await hydrated(page)
        await page.locator('.toggle').click()
        await expect(page.locator('#deferred-panel')).toHaveCount(0)
        await page.request.get('/_debug/release')
        await expect(page.locator('#deferred-list > li')).toHaveText(['First', 'Second'])
        await expect(page.locator('.resolved-panel')).toHaveCount(0)
        await page.locator('.toggle').click()
        await expect(page.locator('#deferred-panel')).toHaveText('Loading panel...')
        expect(errors).toEqual([])
      } finally {
        await page.request.get('/_debug/release')
      }
    })

    test('the state is restored when the entry hydrates before the response ends', async ({ page }) => {
      const errors = trackHydrationErrors(page)
      await page.goto('/', { waitUntil: 'commit' })
      await hydrated(page)
      await expect(page.locator('.home-page')).toHaveCount(1)
      await expect(page.locator('.home-page h1')).toHaveText('Hello from SSR')
      expect(errors).toEqual([])
    })
  })

  // --- Form Bindings ---

  test.describe('Form Bindings', () => {
    test('server HTML carries bound values, the selected option and inline styles', async ({ page }) => {
      const html = await (await page.request.get('/form')).text()
      expect(html).toContain('class="form-page"')
      expect(html).not.toContain('Render Error')
      expect(html).toMatch(/<input[^>]*class="name"[^>]*value="Ada"|<input[^>]*value="Ada"[^>]*class="name"/)
      expect(html).toContain('Likes streaming</textarea>')
      expect(html).toMatch(/<option (selected(="")? value="pro"|value="pro" selected(="")?)>Pro<\/option>/)
      expect(html).not.toMatch(/<option [^>]*selected[^>]*>(Free|Team)</)
      expect(html).toContain('Ada is on pro')
    })

    test('hydrates bound values, styles and visibility without a mismatch warning', async ({ page }) => {
      const errors = trackHydrationErrors(page)
      await page.goto('/form')
      await hydrated(page)
      const form = page.locator('.form-page')
      await expect(form.locator('.name')).toHaveValue('Ada')
      await expect(form.locator('.nickname')).toHaveValue('')
      await expect(form.locator('.notes')).toHaveValue('Likes streaming')
      await expect(form.locator('.plan')).toHaveValue('pro')
      await expect(form.locator('.terms')).toBeChecked()
      await expect(form.locator('.accent')).toHaveCSS('color', 'rgb(0, 82, 204)')
      await expect(form.locator('.accent')).toHaveCSS('margin-top', '4px')
      await expect(form.locator('.upsell')).toBeHidden()
      await expect(form.locator('.thanks')).toBeVisible()
      expect(errors).toEqual([])
    })

    test('bindings stay live after hydration', async ({ page }) => {
      await page.goto('/form')
      await hydrated(page)
      const form = page.locator('.form-page')
      await form.locator('.name').fill('Grace')
      await expect(form.locator('.summary')).toHaveText('Grace is on pro')
      await form.locator('.plan').selectOption('free')
      await expect(form.locator('.summary')).toHaveText('Grace is on free')
      await expect(form.locator('.upsell')).toBeVisible()
      await expect(form.locator('.thanks')).toBeHidden()
    })
  })

  // --- Hydration Mismatch Detection ---

  test.describe('Hydration Mismatch Detection', () => {
    test('mismatch page produces hydration mismatch console warning with server/client diff', async ({ page }) => {
      const warnings: string[] = []
      page.on('console', (msg) => {
        if (msg.type() === 'warning' && msg.text().includes('mismatch')) {
          warnings.push(msg.text())
        }
      })
      await page.goto('/mismatch')
      await page.waitForSelector('.mismatch-page', { timeout: 15000 })
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('Hydration mismatch detected')
      // Server renders "Rendered on server", client renders "Rendered on client"
      expect(warnings[0]).toContain('Rendered on server')
      expect(warnings[0]).toContain('Rendered on client')
      await expect(page.locator('.mismatch-value')).toHaveText('Rendered on client')
    })

    test('a bound input value that differs is reported', async ({ page }) => {
      const warnings = mismatchWarnings(page)
      await page.goto('/mismatch/value')
      await hydrated(page)
      await expect(page.locator('.mismatch-page .origin')).toHaveValue('client')
      expect(warnings).toHaveLength(1)
    })

    test('an inline style that differs is reported', async ({ page }) => {
      const warnings = mismatchWarnings(page)
      await page.goto('/mismatch/style')
      await hydrated(page)
      await expect(page.locator('.mismatch-page .tint')).toHaveCSS('color', 'rgb(0, 0, 255)')
      expect(warnings).toHaveLength(1)
    })

    test('the same page with nothing different is not reported', async ({ page }) => {
      const warnings = mismatchWarnings(page)
      await page.goto('/mismatch/none')
      await hydrated(page)
      await expect(page.locator('.mismatch-page .origin')).toHaveValue('same')
      await expect(page.locator('.mismatch-page .tint')).toHaveCSS('color', 'rgb(255, 0, 0)')
      expect(warnings).toEqual([])
    })

    test('mismatch page server HTML contains "Rendered on server"', async ({ page }) => {
      const response = await page.request.get('/mismatch')
      const html = await response.text()
      expect(html).toContain('Rendered on server')
    })
  })
})
