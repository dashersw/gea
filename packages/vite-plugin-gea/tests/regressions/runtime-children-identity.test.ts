import assert from 'node:assert/strict'
import test from 'node:test'
import { flushMicrotasks, installDom } from '../../../../tests/helpers/jsdom-setup'
import { keptOf } from '../../../gea/src/runtime/kept'
import { compileJsxModule, loadComponentUnseeded } from '../helpers/compile'

for (const receiver of ['props', 'this.props']) {
  test(`#252: ${receiver}.children keeps the mounted list across a child state update`, async (t) => {
    t.after(installDom())
    const Component = await loadComponentUnseeded()
    const source = `
      import { Component } from '@geajs/core'
      let mounts = 0
      export function mountCount() { return mounts }
      export class ItemList extends Component {
        items: string[] = []
        onAfterRender() {
          // Bound the microtask loop so a regression fails instead of hanging the suite.
          if (++mounts > 5) return
          queueMicrotask(() => { this.items = ['alpha', 'beta', 'gamma'] })
        }
        template() {
          return <ul>{this.items.map(item => <li>{item}</li>)}</ul>
        }
      }
      export class Layout extends Component {
        declare props: { children?: unknown }
        template(${receiver === 'props' ? 'props: { children?: unknown }' : ''}) {
          return <section>{${receiver}.children}</section>
        }
      }
      export class Page extends Component {
        template() {
          return <main><Layout><ItemList /></Layout></main>
        }
      }
    `
    const { Page, mountCount } = (await compileJsxModule(source, '/Page.tsx', ['Page', 'mountCount'], {
      Component,
    })) as {
      Page: new () => InstanceType<typeof Component>
      mountCount: () => number
    }
    const page = new Page()
    const root = document.createElement('div')
    page.render(root)
    const list = root.querySelector('ul')
    await flushMicrotasks()
    assert.equal(mountCount(), 1)
    assert.equal(root.querySelector('ul'), list)
    assert.deepEqual(
      Array.from(root.querySelectorAll('li'), (el) => el.textContent),
      ['alpha', 'beta', 'gamma'],
    )
    page.dispose()
  })
}

test('#246: nested layouts settle when a fragment forwards children through a section', async (t) => {
  t.after(installDom())
  const Component = await loadComponentUnseeded()
  const source = `
    import { Component } from '@geajs/core'
    class Layout extends Component {
      template() { return <><header>header</header>{this.props.children}<footer>footer</footer></> }
    }
    class Center extends Component {
      template() { return <div class={this.props.class}>{this.props.children}</div> }
    }
    class Section extends Component {
      template({ title, id }) {
        return <Center class="column"><h2 id={id}>{title}</h2>{this.props.children}</Center>
      }
    }
    class Child extends Component {
      template() { return <div>child content</div> }
    }
    export class Page extends Component {
      template() {
        return <Layout><Section title="Overview" id="about"><Child /></Section></Layout>
      }
    }
  `
  const { Page } = (await compileJsxModule(source, '/Nested.tsx', ['Page'], { Component })) as {
    Page: new () => InstanceType<typeof Component>
  }
  const root = document.createElement('div')
  const page = new Page()
  const enqueue = globalThis.queueMicrotask
  let queued = 0
  // The unbounded production loop would otherwise starve the test runner.
  t.mock.method(globalThis, 'queueMicrotask', (fn: () => void) => {
    if (++queued <= 50) enqueue(fn)
  })
  page.render(root)
  const heading = root.querySelector('#about')
  await flushMicrotasks()
  assert.ok(queued <= 50, 'nested layouts never settled')
  assert.equal(root.querySelector('#about'), heading)
  assert.equal(root.textContent, 'headerOverviewchild contentfooter')
  page.dispose()
})

for (const layout of [
  '<Layout><ItemList /></Layout>',
  '<Layout><span /><ItemList /></Layout>',
  '<Layout>{<ItemList />}</Layout>',
  '<Layout children={<ItemList />} />',
]) {
  test(`child dependencies stay isolated in ${layout}`, async (t) => {
    t.after(installDom())
    const Component = await loadComponentUnseeded()
    const source = `
      import { Component } from '@geajs/core'
      let mounts = 0
      export class ItemList extends Component {
        items: string[] = []
        initial = 'alpha'
        onAfterRender() {
          if (++mounts > 5) return
          const first = this.initial
          queueMicrotask(() => { this.items = [first] })
        }
        template() {
          return <ul>{this.items.map(item => <li>{item}</li>)}</ul>
        }
      }
      class Layout extends Component {
        template() { return <section>{this.props.children}</section> }
      }
      export class Page extends Component {
        template() { return ${layout} }
      }
    `
    const { Page, ItemList } = (await compileJsxModule(source, '/Isolated.tsx', ['Page', 'ItemList'], {
      Component,
    })) as {
      Page: new () => InstanceType<typeof Component>
      ItemList: typeof Component
    }
    const mounted = t.mock.method(ItemList.prototype, 'onAfterRender')
    const root = document.createElement('div')
    const page = new Page()
    t.after(() => page.dispose())
    page.render(root)
    const list = root.querySelector('ul')
    await flushMicrotasks()
    assert.equal(root.querySelector('li')?.textContent, 'alpha')
    // The write of the child ran its own list and nothing above it.
    assert.equal(mounted.mock.callCount(), 1)
    assert.equal(root.querySelector('ul'), list)
    // Only the list of the child reads a field of the child.
    const readers = [...keptOf(mounted.mock.calls[0].this as object)!.by!].filter(([, subs]) => subs)
    assert.deepEqual(
      readers.map(([key]) => key),
      ['items'],
    )
    // A slot with one reader has the reader itself, and a set only for more.
    assert.ok(!(readers[0][1] instanceof Set), 'one reader of `items`')
  })
}

test('primitive children stay reactive when the parent changes', async (t) => {
  t.after(installDom())
  const Component = await loadComponentUnseeded()
  const source = `
    import { Component } from '@geajs/core'
    class Layout extends Component {
      template() { return <section>{this.props.children}</section> }
    }
    export class Page extends Component {
      title = 'first'
      template() { return <Layout>{this.title}</Layout> }
    }
  `
  const { Page } = (await compileJsxModule(source, '/Text.tsx', ['Page'], { Component })) as {
    Page: new () => InstanceType<typeof Component> & { title: string }
  }
  const root = document.createElement('div')
  const page = new Page()
  t.after(() => page.dispose())
  page.render(root)
  const section = root.querySelector('section')
  assert.equal(section?.textContent, 'first')
  for (const title of ['second', '', 'third']) {
    page.title = title
    await flushMicrotasks()
    assert.equal(section?.textContent, title)
  }
})

test('mapped children track their own list updates inside an isolated factory', async (t) => {
  t.after(installDom())
  const Component = await loadComponentUnseeded()
  const source = `
    import { Component } from '@geajs/core'
    class Layout extends Component {
      template() { return <section>{this.props.children}</section> }
    }
    export class Page extends Component {
      rows = ['alpha']
      template() {
        return <Layout>{this.rows.map(item => <span>{item}</span>)}</Layout>
      }
    }
  `
  const { Page } = (await compileJsxModule(source, '/Mapped.tsx', ['Page'], { Component })) as {
    Page: new () => InstanceType<typeof Component> & { rows: string[] }
  }
  const page = new Page()
  const root = document.createElement('div')
  t.after(() => page.dispose())
  page.render(root)
  assert.equal(root.textContent, 'alpha')
  page.rows = ['alpha', 'beta']
  await flushMicrotasks()
  assert.equal(root.textContent, 'alphabeta')
})

test('a layout reevaluating visible children preserves the input and its typed value', async (t) => {
  t.after(installDom())
  const Component = await loadComponentUnseeded()
  const source = `
    import { Component } from '@geajs/core'
    let mounts = 0
    export function mountCount() { return mounts }
    function showWhen(visible: boolean, child: unknown) { return visible ? child : null }
    class Field extends Component {
      onAfterRender() { mounts++ }
      template() { return <input /> }
    }
    class Layout extends Component {
      width = 800
      template() {
        return (
          <section>
            <button click={() => this.width += 100}>{this.width}</button>
            {showWhen(this.width > 600, this.props.children)}
          </section>
        )
      }
    }
    export class Page extends Component {
      template() { return <Layout><Field /></Layout> }
    }
  `
  const { Page, mountCount } = (await compileJsxModule(source, '/Visible.tsx', ['Page', 'mountCount'], {
    Component,
  })) as {
    Page: new () => InstanceType<typeof Component>
    mountCount: () => number
  }
  const page = new Page()
  const root = document.createElement('div')
  document.body.appendChild(root)
  t.after(() => page.dispose())
  page.render(root)
  await flushMicrotasks()
  const field = root.querySelector('input')!
  const button = root.querySelector('button')!
  assert.equal(button.textContent, '800')
  assert.equal(mountCount(), 1)
  field.value = 'typed'
  button.click()
  await flushMicrotasks()
  assert.equal(button.textContent, '900')
  const current = root.querySelector('input')
  assert.deepEqual(
    { mounts: mountCount(), sameInput: current === field, value: current?.value },
    { mounts: 1, sameInput: true, value: 'typed' },
  )
})
