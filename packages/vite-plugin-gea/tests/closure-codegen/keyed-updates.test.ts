import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { flushMicrotasks, installDom } from '../../../../tests/helpers/jsdom-setup'
import {
  buildEvalPrelude,
  mergeEvalBindings,
  compileJsxComponent,
  loadRuntimeModules,
  transformGeaSourceToEvalBody,
} from '../helpers/compile'

test('keyed text patches preserve empty fallbacks, last writes and row identity across rotations', async () => {
  const restore = installDom()
  try {
    const [{ default: Component }] = await loadRuntimeModules('keyed-updates')
    const source = `import { Component } from '@geajs/core'
      export default class App extends Component {
        rows = [{id:1,label:null},{id:2,label:'b'},{id:3,label:'c'}]
        template() {
          return <div>{this.rows.map(r => <span key={r.id}>{r.label ?? ''}</span>)}</div>
        }
      }`
    const code = await transformGeaSourceToEvalBody(source, '/virtual/App.jsx')
    assert.doesNotMatch(code, /reactiveTextValue\(/)
    const App = await compileJsxComponent(source, '/virtual/App.jsx', 'App', { Component })
    const app = new App()
    const root = document.createElement('main')
    app.render(root)
    await flushMicrotasks()
    const first = root.querySelector('span')
    assert.equal(first?.textContent, '')
    app.rows[0] = { id: 1, label: 'discard' }
    app.rows[1] = { id: 2, label: null }
    app.rows[0] = { id: 1, label: 'a' }
    await flushMicrotasks()
    assert.equal(root.textContent, 'ac')
    app.rows = [app.rows[1], app.rows[2], app.rows[0]]
    await flushMicrotasks()
    assert.equal(root.textContent, 'ca')
    assert.equal(root.querySelectorAll('span')[2], first)
    app.dispose()
  } finally {
    restore()
  }
})

test('compiled store patches one dirty row and keeps batched edits on the same list', async () => {
  const restore = installDom()
  try {
    const [{ default: Component }] = await loadRuntimeModules('compact-updates')
    const source = readFileSync(new URL('../../../../benchmark/src/store.ts', import.meta.url), 'utf8')
    const body = await transformGeaSourceToEvalBody(source, '/virtual/store.ts')
    const bindings = mergeEvalBindings({})
    const store = new Function(
      ...Object.keys(bindings),
      buildEvalPrelude() + body.replace('export default __store', 'return __store'),
    )(...Object.values(bindings))
    const App = await compileJsxComponent(
      `import { Component } from '@geajs/core'
      import store from './store'
      export default class App extends Component {
        template() {
          return <div>{store.data.map(r => <span key={r.id} class={store.selected === r.id ? 'on' : ''}>{r.label}</span>)}</div>
        }
      }`,
      '/virtual/App.jsx',
      'App',
      { Component, store },
    )
    store.data = [
      { id: 1, label: 'a' },
      { id: 2, label: 'b' },
    ]
    const app = new App()
    const root = document.createElement('main')
    app.render(root)
    await flushMicrotasks()
    const first = root.querySelector('span')
    store.data[0].label = 'x'
    await flushMicrotasks()
    assert.equal(root.textContent, 'xb')
    store.data[0].label = 'y'
    store.data[1].label = 'z'
    await flushMicrotasks()
    assert.equal(root.textContent, 'yz')
    assert.equal(root.querySelector('span'), first)
    app.dispose()
  } finally {
    restore()
  }
})

test('each list uses its own field order, including computed writes and dynamic reads', async () => {
  const restore = installDom()
  try {
    const [{ default: Component }] = await loadRuntimeModules('mask-consumers')
    const { CompiledStore } = await import('../../../gea/src/runtime/compiled-store')
    const { CompiledLeanStore } = await import('../../../gea/src/runtime/compiled-lean-store')
    const source = `import { Component } from '@geajs/core'
      import store from './store'
      export default class App extends Component {
        template() {
          return <main>
            <div>{store.rows.map(r => <span key={r.id}>{r.label}:{r.price}</span>)}</div>
            <div>{store.rows.map(r => <span key={r.id}>{r.price}:{r.label}</span>)}</div>
            <div>{store.rows.map(r => <span key={r.id}>{r[store.column]}</span>)}</div>
          </main>
        }
      }`
    const code = await transformGeaSourceToEvalBody(source, '/virtual/App.jsx')
    // Two of the lists are handed the fields that were written, as bits.
    assert.equal(code.match(/, __mask\) =>/g)?.length, 2)
    assert.match(code, /readItem\(.*?\)\[store.column\]/)
    for (const Base of [CompiledStore, CompiledLeanStore]) {
      class Model extends Base {
        rows = [
          { id: 1, label: 'a', price: 10, extra: 0 },
          { id: 2, label: 'b', price: 20, extra: 0 },
        ]
        column = 'extra'
      }
      const store = new Model()
      const App = await compileJsxComponent(source, '/virtual/App.jsx', 'App', { Component, store })
      const app = new App()
      const root = document.createElement('section')
      app.render(root)
      await flushMicrotasks()
      const lists = root.querySelectorAll('div')
      const texts = () => Array.from(lists, (el) => el.textContent)
      assert.deepEqual(texts(), ['a:10b:20', '10:a20:b', '00'])
      const records: MutationRecord[] = []
      const observer = new window.MutationObserver((batch) => records.push(...batch))
      for (const list of [lists[0], lists[1]])
        observer.observe(list, { subtree: true, characterData: true, childList: true })
      store.rows[0].extra++
      await flushMicrotasks()
      assert.deepEqual(texts(), ['a:10b:20', '10:a20:b', '10'])
      assert.equal(records.length, 0)
      function write(field: 'label' | 'price', value: string | number) {
        Reflect.set(store.rows[0], field, value)
      }
      write('label', 'x')
      write('label', 'y')
      store.rows[1].price = 21
      await flushMicrotasks()
      assert.deepEqual(texts(), ['y:10b:21', '10:y21:b', '10'])
      assert.equal(records.length, 4)
      write('price', 12)
      write('label', 'z')
      await flushMicrotasks()
      assert.deepEqual(texts(), ['z:12b:21', '12:z21:b', '10'])
      store.rows[0] = { id: 1, label: 'new', price: 99, extra: 3 }
      await flushMicrotasks()
      assert.deepEqual(texts(), ['new:99b:21', '99:new21:b', '30'])
      observer.disconnect()
      app.dispose()
    }
  } finally {
    restore()
  }
})

test('wide rows fall back before a property bit could wrap', async () => {
  for (const count of [30, 31, 33]) {
    const fields = Array.from({ length: count }, (_, i) => `<b>{r.f${i}}</b>`).join('')
    // A list that is written out in place keeps a bit for each field of a row.
    const code = await transformGeaSourceToEvalBody(
      `import { Component } from '@geajs/core'
      import store from './store'
      export default class App extends Component {
        template() {return <div>{store.rows.map(r=><span key={r.id}>${fields}</span>)}</div>}
      }`,
      '/virtual/App.jsx',
    )
    assert.equal(code.includes(', __mask) =>'), count === 30)
    assert.equal(code.includes('.has("f0")'), count > 30)
    // One that the list of the runtime shows goes by the names of the fields.
    const shared = await transformGeaSourceToEvalBody(
      `import { Component } from '@geajs/core'
      export default class App extends Component {
        rows = []
        template() {return <div>{this.rows.map(r=><span key={r.id}>${fields}</span>)}</div>}
      }`,
      '/virtual/App.jsx',
    )
    assert.ok(shared.includes('keyedListSimple('))
    assert.ok(!shared.includes('const __mask ='))
    assert.ok(shared.includes('.has("f0")'))
  }
})

test('indexed list writes retain previous values, metadata and async batching for the handlers of the application', async () => {
  const restore = installDom()
  try {
    const source = `import { Store } from '@geajs/core'
      class Inventory extends Store {
        bins: Array<{ sku: string; stock: number }> = []
        active = ''
        replenish() {
          const inventory = this.bins
          for (let slot = 0; slot < inventory.length; slot += 2) {
            inventory[slot].stock += 3
          }
        }
        take(start: number, count: number) {
          return this.bins.splice(start, count)
        }
        exchange() {
          return this.bins.splice(-1, 1, { sku: 'z', stock: 7 })
        }
        lookup() {
          const entries = this.bins
          return entries[0]
        }
      }
      export default new Inventory()`
    const body = await transformGeaSourceToEvalBody(source, '/virtual/inventory.ts')
    assert.match(body, /__commitRows\(inventory, /)
    const bindings = mergeEvalBindings({})
    const store = new Function(
      ...Object.keys(bindings),
      buildEvalPrelude() + body.replace('export default __store', 'return __store'),
    )(...Object.values(bindings))
    store.bins = ['a', 'b', 'c'].map((sku, stock) => ({ sku, stock }))
    await flushMicrotasks()
    const batches: any[][] = []
    const root: any[][] = []
    store.observe('bins', () => {}, bindings.GEA_PROXY_RAW)
    // A handler hears of what is written after it was passed to `observe`.
    store.observe('bins', (_: unknown, changes: any[]) => batches.push(changes))
    store.observe('', (_: unknown, changes: any[]) => root.push(changes))
    store.replenish()
    assert.equal(batches.length, 0)
    await flushMicrotasks()
    assert.equal(batches.length, 1)
    assert.deepEqual(
      batches[0].map((c) => [c.field, c.previousValue, c.newValue]),
      [
        ['stock', 0, 3],
        ['stock', 2, 5],
      ],
    )
    for (const change of batches[0]) {
      assert.equal(change.target, store)
      assert.deepEqual(change.pathParts, ['bins'])
    }
    assert.deepEqual(root, batches)
    store.lookup().stock++
    await flushMicrotasks()
    assert.equal(batches[1][0].newValue, 4)

    // Scalar and list records must retain first-write order for root observers.
    store.active = 'b'
    assert.equal(store.take(1, 1)[0].sku, 'b')
    store.active = 'a'
    assert.equal(root.length, 2)
    await flushMicrotasks()
    assert.deepEqual(
      root[2].map((c) => c.prop),
      ['active', 'active', 'bins'],
    )
    assert.equal(batches[2][0].type, 'remove')
    assert.equal(batches[2][0].start, 1)
    assert.equal(batches[2][0].count, 1)
    assert.equal(store.exchange()[0].sku, 'c')
    const splice = store.bins.splice
    assert.equal(splice(0, 1)[0].sku, 'a')
    await flushMicrotasks()
    assert.deepEqual(
      root[3].map((c) => c.type),
      ['reorder', 'remove'],
    )
    assert.deepEqual(
      store.bins.map((row: any) => row.sku),
      ['z'],
    )
  } finally {
    restore()
  }
})
