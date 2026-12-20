/**
 * Port of deleted two-way-binding matrix: parent → child prop updates (compiled JSX).
 */
import assert from 'node:assert/strict'
import { describe, it, beforeEach, afterEach } from 'node:test'
import { installDom, flushMicrotasks } from '../../../../tests/helpers/jsdom-setup'
import { GEA_DOM_COMPONENT } from '../../../gea/src/runtime/symbols'
import { compileJsxModule, loadRuntimeModules } from '../helpers/compile'

describe('parent → child prop reactivity (compiled)', { concurrency: false }, () => {
  let restoreDom: () => void

  beforeEach(() => {
    restoreDom = installDom()
  })

  afterEach(async () => {
    restoreDom()
  })

  it('primitive prop from parent state updates the child’s rendered output', async () => {
    const seed = `pc-${Date.now()}`
    const [{ default: Component }] = await loadRuntimeModules(seed)
    const m = await compileJsxModule(
      `
        import { Component } from '@geajs/core'
        class Child extends Component {
          template({ n }: { n?: number }) {
            return <em class="n">{n}</em>
          }
        }
        export default class Parent extends Component {
          count = 1
          template() { return <div class="p"><Child n={this.count} /></div> }
        }
      `,
      '/virtual/ParentChild.tsx',
      ['Child', 'Parent'],
      { Component },
    )
    const Parent = m.Parent as {
      new (): { render: (n: Node) => void; dispose: () => void; el: Element; count: number }
    }
    const root = document.createElement('div')
    document.body.appendChild(root)
    const p = new Parent()
    p.render(root)
    await flushMicrotasks()
    assert.equal(root.querySelector('.n')?.textContent, '1')
    p.count = 42
    await flushMicrotasks()
    assert.equal(root.querySelector('.n')?.textContent, '42')
    p.dispose()
  })

  it('nested object field passed as prop → deep mutation in parent updates the child', async () => {
    const seed = `pc-obj-${Date.now()}`
    const [{ default: Component }] = await loadRuntimeModules(seed)
    const m = await compileJsxModule(
      `
        import { Component } from '@geajs/core'
        class Show extends Component {
          template({ row }: { row?: { k: string } }) {
            return <span class="k">{row.k}</span>
          }
        }
        export default class App extends Component {
          row = { k: 'a' }
          template() { return <div><Show row={this.row} /></div> }
        }
      `,
      '/virtual/ObjProps.tsx',
      ['Show', 'App'],
      { Component },
    )
    const App = m.App as { new (): { render: (n: Node) => void; dispose: () => void; el: Element; row: { k: string } } }
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = new App()
    app.render(root)
    await flushMicrotasks()
    app.row.k = 'b'
    await flushMicrotasks()
    assert.equal(root.querySelector('.k')?.textContent, 'b')
    app.dispose()
  })

  it('array push on parent-owned array passed to a child: child text tracks length (getter path)', async () => {
    const seed = `pc-arr-${Date.now()}`
    const [{ default: Component }] = await loadRuntimeModules(seed)
    const m = await compileJsxModule(
      `
        import { Component } from '@geajs/core'
        class Len extends Component {
          template({ xs }: { xs?: number[] }) {
            return <span class="len">{xs.length}</span>
          }
        }
        export default class App extends Component {
          xs: number[] = [1, 2]
          template() { return <div><Len xs={this.xs} /></div> }
        }
      `,
      '/virtual/ArrProps.tsx',
      ['Len', 'App'],
      { Component },
    )
    const App = m.App as { new (): { render: (n: Node) => void; dispose: () => void; el: Element; xs: number[] } }
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = new App()
    app.render(root)
    await flushMicrotasks()
    assert.equal(root.querySelector('.len')?.textContent, '2')
    app.xs.push(3)
    await flushMicrotasks()
    assert.equal(root.querySelector('.len')?.textContent, '3')
    app.dispose()
  })

  it('callback prop: child button triggers parent state change', async () => {
    const seed = `pc-cb-${Date.now()}`
    const [{ default: Component }] = await loadRuntimeModules(seed)
    const m = await compileJsxModule(
      `
        import { Component } from '@geajs/core'
        class Child extends Component {
          template({ onBoom }: { onBoom?: () => void }) {
            return <button class="go" click={onBoom}>go</button>
          }
        }
        export default class App extends Component {
          hits = 0
          template() { return <div><span class="hits">{this.hits}</span><Child onBoom={() => { this.hits++ }} /></div> }
        }
      `,
      '/virtual/CallbackProps.tsx',
      ['Child', 'App'],
      { Component },
    )
    const App = m.App as { new (): { render: (n: Node) => void; dispose: () => void; el: Element; hits: number } }
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = new App()
    app.render(root)
    await flushMicrotasks()
    ;(root.querySelector('button.go') as HTMLButtonElement).click()
    await flushMicrotasks()
    assert.equal(root.querySelector('.hits')?.textContent, '1')
    app.dispose()
  })
})

// Restore the child-write cases from the original two-way-binding matrix.
describe('child-local primitive props (compiled)', { concurrency: false }, () => {
  async function checkWrites(
    source: 'store' | 'parent',
    initial: number,
    writes: [who: 'child' | 'parent', value: number][],
  ) {
    const restore = installDom()
    try {
      const [{ default: Component }, { Store }] = await loadRuntimeModules('primitive-writes')
      const store = new Store({ count: initial })
      const expr = source === 'store' ? 'store.count' : 'this.count'
      const m = await compileJsxModule(
        `
          import { Component } from '@geajs/core'
          ${source === 'store' ? "import store from './store'" : ''}
          class Child extends Component {
            created() { Child.instance = this }
            template({ count }) { return <em>{count}</em> }
          }
          export default class Parent extends Component {
            count = ${initial}
            template() { return <div><b>{${expr}}</b><Child count={${expr}} /></div> }
          }
        `,
        '/virtual/PrimitiveWrites.tsx',
        ['Child', 'Parent'],
        { Component, store },
      )
      const Parent = m.Parent as new () => { count: number; render(root: Node): void; dispose(): void }
      const parent = new Parent()
      const root = document.createElement('div')
      document.body.appendChild(root)
      try {
        parent.render(root)
        await flushMicrotasks()
        const child = (m.Child as { instance: { props: { count: number } } }).instance
        const owner = source === 'store' ? store : parent
        let expected = initial
        const check = (local: number) => {
          assert.equal(owner.count, expected)
          assert.equal(child.props.count, local)
          assert.equal(root.querySelector('b')?.textContent, String(expected))
          assert.equal(root.querySelector('em')?.textContent, String(local))
        }
        check(initial)
        for (const [who, value] of writes) {
          if (who === 'child') child.props.count = value
          else owner.count = expected = value
          await flushMicrotasks()
          check(value)
        }
      } finally {
        parent.dispose()
      }
    } finally {
      restore()
    }
  }

  it('child reassignment updates its DOM without changing the parent store', () =>
    checkWrites('store', 5, [['child', 99]]))
  it('child reassignment leaves local parent state and DOM unchanged', () => checkWrites('parent', 5, [['child', 42]]))
  it('multiple child reassignments update the DOM each time', () =>
    checkWrites('store', 1, [
      ['child', 2],
      ['child', 3],
      ['child', 1],
    ]))
  it('later store updates replace the local value and allow further child writes', () =>
    checkWrites('store', 1, [
      ['child', 99],
      ['parent', 50],
      ['child', 77],
      ['parent', 100],
    ]))
  it('later parent state updates replace the local value and allow further child writes', () =>
    checkWrites('parent', 0, [
      ['child', 42],
      ['parent', 10],
      ['child', 88],
      ['parent', 20],
    ]))
})

describe('local prop writes through compiled click handlers', { concurrency: false }, () => {
  for (const [kind, definition] of [
    [
      'class',
      'class Child extends Component { template({ count }) { return <button click={() => count++}>{count}</button> } }',
    ],
    ['aliased', 'function Child({ count: current }) { return <button click={() => current += 1}>{current}</button> }'],
    ['computed', 'function Child(p) { return <button click={() => p[p.field]++}>{p.count}</button> }'],
    ['function', 'function Child({ count }) { return <button click={() => count++}>{count}</button> }'],
    [
      'tiny',
      'class Child extends Component { template() { return <button click={() => this.props.count++}>{this.props.count}</button> } }',
    ],
  ]) {
    it(`isolates siblings and restores parent updates for a ${kind} child`, async () => {
      const restore = installDom()
      try {
        const [{ default: Component }] = await loadRuntimeModules('primitive-click')
        const m = await compileJsxModule(
          `import { Component } from '@geajs/core'
          ${definition}
          export default class Parent extends Component {
            count = 1
            template() { return <div><Child field="count" count={this.count}/><Child field="count" count={this.count}/></div> }
          }`,
          '/virtual/PrimitiveClick.tsx',
          ['Parent'],
          { Component },
        )
        const Parent = m.Parent as new () => { count: number; render(root: Node): void; dispose(): void }
        const parent = new Parent()
        try {
          parent.render(document.body)
          await flushMicrotasks()
          const buttons = Array.from(document.querySelectorAll('button'))
          const labels = () => buttons.map((button) => button.textContent)
          assert.deepEqual(labels(), ['1', '1'])
          if (kind === 'tiny' || kind === 'class') {
            const child = (buttons[0] as HTMLButtonElement & { [GEA_DOM_COMPONENT]: { props: object } })[
              GEA_DOM_COMPONENT
            ]
            assert.equal(typeof Object.getOwnPropertyDescriptor(child.props, 'count')?.set, 'function')
            assert.equal(Object.getOwnPropertyDescriptor(child.props, 'field')?.set, undefined)
          }
          buttons[0].click()
          await flushMicrotasks()
          assert.equal(parent.count, 1)
          assert.deepEqual(labels(), ['2', '1'])
          parent.count = 9
          await flushMicrotasks()
          assert.deepEqual(labels(), ['9', '9'])
        } finally {
          parent.dispose()
        }
      } finally {
        restore()
      }
    })
  }
})

it('assigns to defaulted props and increments from the fallback without mutating the parent', async () => {
  const restore = installDom()
  try {
    const [{ default: Component }] = await loadRuntimeModules('primitive-default')
    const m = await compileJsxModule(
      `import { Component } from '@geajs/core'
       function Increment({ count = 3 }) {
         return <button click={() => count++}>{count}</button>
       }
       class Reset extends Component {
         template({ count = 3 }) {
           return <button click={() => count = 8}>{count}</button>
         }
       }
       export default class Parent extends Component {
         count = undefined
         template() { return <div><Increment count={this.count}/><Reset count={this.count}/></div> }
       }`,
      '/virtual/DefaultWrites.tsx',
      ['Parent'],
      { Component },
    )
    const Parent = m.Parent as new () => { count?: number; render(root: Node): void; dispose(): void }
    const parent = new Parent()
    try {
      parent.render(document.body)
      await flushMicrotasks()
      const buttons = Array.from(document.querySelectorAll('button'))
      const labels = () => buttons.map((button) => button.textContent)
      assert.deepEqual(labels(), ['3', '3'])
      for (const button of buttons) button.click()
      await flushMicrotasks()
      assert.deepEqual(labels(), ['4', '8'])
      assert.equal(parent.count, undefined)
      parent.count = 10
      await flushMicrotasks()
      assert.deepEqual(labels(), ['10', '10'])
    } finally {
      parent.dispose()
    }
  } finally {
    restore()
  }
})
