import { test, expect } from '@playwright/test'

test.describe('runtime-only todo app', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.todo-app')).toBeVisible()
  })

  test('renders the app with title and input', async ({ page }) => {
    await expect(page.locator('h1')).toHaveText('Todo')
    await expect(page.locator('.todo-input')).toBeVisible()
    await expect(page.locator('.add-btn')).toBeVisible()
  })

  test('adding a todo via Enter key', async ({ page }) => {
    await page.locator('.todo-input').fill('Buy milk')
    await page.locator('.todo-input').press('Enter')
    await expect(page.locator('.todo-item')).toHaveCount(1)
    await expect(page.locator('.todo-text')).toHaveText('Buy milk')
  })

  test('adding a todo via Add button', async ({ page }) => {
    await page.locator('.todo-input').fill('Walk dog')
    await page.locator('.add-btn').click()
    await expect(page.locator('.todo-item')).toHaveCount(1)
    await expect(page.locator('.todo-text')).toHaveText('Walk dog')
  })

  test('adding empty text is a no-op', async ({ page }) => {
    await page.locator('.todo-input').press('Enter')
    await expect(page.locator('.todo-item')).toHaveCount(0)

    await page.locator('.todo-input').fill('   ')
    await page.locator('.todo-input').press('Enter')
    await expect(page.locator('.todo-item')).toHaveCount(0)
  })

  test('toggling a todo marks it as done', async ({ page }) => {
    await page.locator('.todo-input').fill('Buy milk')
    await page.locator('.todo-input').press('Enter')

    await page.locator('.todo-item input[type="checkbox"]').click()
    await expect(page.locator('.todo-item.done')).toHaveCount(1)
  })

  test('removing a todo', async ({ page }) => {
    await page.locator('.todo-input').fill('Buy milk')
    await page.locator('.todo-input').press('Enter')
    await page.locator('.todo-input').fill('Walk dog')
    await page.locator('.todo-input').press('Enter')
    await expect(page.locator('.todo-item')).toHaveCount(2)

    await page.locator('.remove-btn').first().click()
    await expect(page.locator('.todo-item')).toHaveCount(1)
    await expect(page.locator('.todo-text')).toHaveText('Walk dog')
  })

  test('active count updates correctly', async ({ page }) => {
    await page.locator('.todo-input').fill('Buy milk')
    await page.locator('.todo-input').press('Enter')
    await expect(page.locator('.active-count')).toHaveText('1 items left')

    await page.locator('.todo-input').fill('Walk dog')
    await page.locator('.todo-input').press('Enter')
    await expect(page.locator('.active-count')).toHaveText('2 items left')

    await page.locator('.todo-item input[type="checkbox"]').first().click()
    await expect(page.locator('.active-count')).toHaveText('1 items left')
  })

  test('footer is hidden when no todos exist', async ({ page }) => {
    await expect(page.locator('.footer')).toHaveClass(/hidden/)

    await page.locator('.todo-input').fill('Buy milk')
    await page.locator('.todo-input').press('Enter')
    await expect(page.locator('.footer')).not.toHaveClass(/hidden/)

    await page.locator('.remove-btn').click()
    await expect(page.locator('.footer')).toHaveClass(/hidden/)
  })

  test('filter: Active hides completed items', async ({ page }) => {
    await page.locator('.todo-input').fill('Buy milk')
    await page.locator('.todo-input').press('Enter')
    await page.locator('.todo-input').fill('Walk dog')
    await page.locator('.todo-input').press('Enter')

    await page.locator('.todo-item input[type="checkbox"]').first().click()

    await page.locator('.filter-btn', { hasText: 'Active' }).click()
    await expect(page.locator('.todo-item')).toHaveCount(1)
    await expect(page.locator('.todo-text')).toHaveText('Walk dog')
    await expect(page.locator('.filter-btn.active')).toHaveText('Active')
  })

  test('filter: Completed shows only completed items', async ({ page }) => {
    await page.locator('.todo-input').fill('Buy milk')
    await page.locator('.todo-input').press('Enter')
    await page.locator('.todo-input').fill('Walk dog')
    await page.locator('.todo-input').press('Enter')

    await page.locator('.todo-item input[type="checkbox"]').first().click()

    await page.locator('.filter-btn', { hasText: 'Completed' }).click()
    await expect(page.locator('.todo-item')).toHaveCount(1)
    await expect(page.locator('.todo-text')).toHaveText('Buy milk')
  })

  test('filter: switching back to All restores full list', async ({ page }) => {
    await page.locator('.todo-input').fill('Buy milk')
    await page.locator('.todo-input').press('Enter')
    await page.locator('.todo-input').fill('Walk dog')
    await page.locator('.todo-input').press('Enter')

    await page.locator('.todo-item input[type="checkbox"]').first().click()

    await page.locator('.filter-btn', { hasText: 'Active' }).click()
    await expect(page.locator('.todo-item')).toHaveCount(1)

    await page.locator('.filter-btn', { hasText: 'All' }).click()
    await expect(page.locator('.todo-item')).toHaveCount(2)
  })

  test('input clears after adding a todo', async ({ page }) => {
    await page.locator('.todo-input').fill('Buy milk')
    await page.locator('.todo-input').press('Enter')
    await expect(page.locator('.todo-input')).toHaveValue('')
  })

  test('multiple todos can be added and managed', async ({ page }) => {
    const items = ['Buy milk', 'Walk dog', 'Clean house']
    for (const item of items) {
      await page.locator('.todo-input').fill(item)
      await page.locator('.todo-input').press('Enter')
    }
    await expect(page.locator('.todo-item')).toHaveCount(3)

    // Toggle first two
    await page.locator('.todo-item input[type="checkbox"]').nth(0).click()
    await page.locator('.todo-item input[type="checkbox"]').nth(1).click()
    await expect(page.locator('.todo-item.done')).toHaveCount(2)
    await expect(page.locator('.active-count')).toHaveText('1 items left')

    // Remove second item
    await page.locator('.remove-btn').nth(1).click()
    await expect(page.locator('.todo-item')).toHaveCount(2)
  })
})

test.describe('runtime-only router', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/router.html')
    await expect(page.locator('.routed')).toBeVisible()
  })

  test('shows the page of the path it was opened at', async ({ page }) => {
    await expect(page.locator('main h2')).toHaveText('Home')
    await expect(page.locator('.where')).toHaveText('/')
    await expect(page.locator('nav a.active')).toHaveText('Home')
  })

  test('a handler passed to observe is called when the path changes', async ({ page }) => {
    await page.locator('nav a', { hasText: 'About' }).click()
    await expect(page.locator('main h2')).toHaveText('About')
    await expect(page.locator('.where')).toHaveText('/about')
    await expect(page.locator('nav a.active')).toHaveText('About')
    expect(new URL(page.url()).pathname).toBe('/router.html/about')
  })

  test('a path with a parameter, and one with no page', async ({ page }) => {
    await page.locator('nav a', { hasText: 'User 7' }).click()
    await expect(page.locator('main h2')).toHaveText('User 7')
    await page.locator('nav a', { hasText: 'Nowhere' }).click()
    await expect(page.locator('main h2')).toHaveText('Not found')
    await expect(page.locator('nav a.active')).toHaveText('Nowhere')
  })

  test('back and forward', async ({ page }) => {
    await page.locator('nav a', { hasText: 'About' }).click()
    await page.locator('nav a', { hasText: 'User 7' }).click()
    await expect(page.locator('main h2')).toHaveText('User 7')
    await page.goBack()
    await expect(page.locator('main h2')).toHaveText('About')
    await page.goForward()
    await expect(page.locator('main h2')).toHaveText('User 7')
    await expect(page.locator('.where')).toHaveText('/users/7')
  })

  // The router file brings no runtime of its own: its view and its links
  // are components of the runtime the page loaded, and follow its stores.
  test('the view and the links of the router file follow the stores of the page', async ({ page }) => {
    await page.evaluate(() => {
      const { Component, Store } = (window as any).gea
      const { RouterView, Link } = (window as any).geaRouter
      const setProps = Symbol.for('gea.component.setProps')
      const mount = (Tag: any, id: string, props: Record<string, () => unknown>) => {
        const host = document.body.appendChild(document.createElement('div'))
        host.id = id
        const component = new Tag()
        component[setProps](props)
        component.render(host)
      }
      class Home extends Component {
        template() {
          return `<b id="${this.id}">home view</b>`
        }
      }
      class About extends Component {
        template() {
          return `<b id="${this.id}">about view</b>`
        }
      }
      const labels = new Store({ about: 'About' })
      ;(window as any).labels = labels
      mount(RouterView, 'view', { routes: () => ({ '/': Home, '/about': About }) })
      mount(Link, 'links', { to: () => '/about', label: () => labels.about, class: () => 'plain' })
      mount(Link, 'links-home', { to: () => '/', label: () => 'Home', exact: () => true })
    })
    await expect(page.locator('#view')).toHaveText('home view')
    await expect(page.locator('#links a')).toHaveText('About')
    await expect(page.locator('#links a')).toHaveAttribute('class', 'plain')
    await expect(page.locator('#links-home a')).toHaveAttribute('class', 'active')

    await page.locator('#links a').click()
    await expect(page.locator('#view')).toHaveText('about view')
    await expect(page.locator('#links a')).toHaveAttribute('class', 'plain active')
    await expect(page.locator('#links-home a')).not.toHaveAttribute('class', 'active')
    // The component of the page was told through `observe`, by the same router.
    await expect(page.locator('.where')).toHaveText('/about')

    await page.evaluate(() => {
      ;(window as any).labels.about = 'About us'
    })
    await expect(page.locator('#links a')).toHaveText('About us')
  })
})
